/**
 * Serialize harness messages into OpenAI-compatible chat completions with
 * multimodal content. Text-only user messages stay plain strings; messages
 * carrying image blocks become `content` part arrays with `image_url` data
 * URIs resolved through the durable attachment service. Tool results become
 * standalone `{role: 'tool'}` messages (text-flattened); images inside tool
 * results ride one trailing user message after them, because tool-role image
 * parts are not portable across OpenAI-compatible endpoints. Assistant
 * reasoning blocks are dropped: generic gateways have no thinking-passback
 * field, and replaying one would risk strict-server rejection.
 *
 * @module dsh-vision-gateway/serialize
 */

import { contentHasImage, LlmError } from '@deepseek-ai/dsh-llm'

/**
 * @typedef {{type: 'text', text: string}} TextPart
 * @typedef {{type: 'image_url', image_url: {url: string}}} ImageUrlPart
 * @typedef {TextPart | ImageUrlPart} ContentPart
 */

/**
 * One request message. `content` is a plain string whenever no image is
 * involved (maximum endpoint compatibility) and a part array otherwise.
 * @typedef {{
 *   role: 'system' | 'user' | 'assistant' | 'tool',
 *   content: string | ContentPart[],
 *   tool_call_id?: string,
 *   tool_calls?: Array<{ id: string, type: 'function', function: { name: string, arguments: string } }>
 * }} WireMessage
 */

/** Join the text blocks of a block list. */
function flattenText(blocks) {
  return blocks
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join('')
}

/**
 * Collect every image attachment reference in a block list, recursing into
 * nested tool-result content (the shape a `read_image` result carries).
 * @param {readonly import('@deepseek-ai/dsh-llm').ContentBlock[]} blocks
 * @param {import('@deepseek-ai/dsh-llm').ImageBlock['attachment'][]} [out]
 * @returns {import('@deepseek-ai/dsh-llm').ImageBlock['attachment'][]}
 */
function collectImageRefs(blocks, out = []) {
  for (const block of blocks) {
    if (block.type === 'image') out.push(block.attachment)
    else if (block.type === 'tool-result') collectImageRefs(block.content, out)
  }
  return out
}

/**
 * Encode image references as `image_url` data-URI parts by reading durable
 * bytes through the attachment service.
 * @param {import('@deepseek-ai/dsh-llm').ImageBlock['attachment'][]} refs
 * @param {import('@deepseek-ai/dsh-attachment').AttachmentStore} attachments - durable byte resolver; required whenever `refs` is non-empty.
 * @returns {Promise<ImageUrlPart[]>}
 */
async function imageDataUriParts(refs, attachments) {
  if (attachments === undefined) {
    throw new LlmError('vision-gateway image serialization requires the durable attachment service', 'UNSUPPORTED_CONTENT')
  }
  /** @type {ImageUrlPart[]} */
  const parts = []
  for (const ref of refs) {
    const stored = await attachments.readImage(ref)
    const base64 = Buffer.from(stored.data).toString('base64')
    parts.push({ type: 'image_url', image_url: { url: `data:${stored.ref.mediaType};base64,${base64}` } })
  }
  return parts
}

/**
 * Encode non-tool-result blocks as wire content: a plain string when only
 * text is present, otherwise a part array with text first and images after.
 * @param {readonly import('@deepseek-ai/dsh-llm').ContentBlock[]} blocks
 * @param {import('@deepseek-ai/dsh-attachment').AttachmentStore} attachments
 * @returns {Promise<string | ContentPart[]>}
 */
async function regularContent(blocks, attachments) {
  const text = flattenText(blocks)
  const refs = collectImageRefs(blocks)
  if (refs.length === 0) return text
  /** @type {ContentPart[]} */
  const parts = []
  if (text.length > 0) parts.push({ type: 'text', text })
  parts.push(...await imageDataUriParts(refs, attachments))
  return parts
}

/** Serialize one assistant history message (text + tool calls; reasoning dropped). */
function serializeAssistant(message) {
  const text = flattenText(message.content)
  const toolCalls = message.content
    .filter(block => block.type === 'tool-call')
    .map(block => ({
      id: block.id,
      type: 'function',
      function: { name: block.name, arguments: block.arguments },
    }))
  return {
    role: 'assistant',
    // Text-less turns send "" — NEVER null. Pure tool-call turns replay an
    // empty content string; some gateways reject null outright, and the
    // message sits durably in the session log either way.
    content: text,
    ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
  }
}

/**
 * Serialize the conversation. Tool-result images are deferred to ONE trailing
 * user message per harness message so every `role: 'tool'` entry keeps its
 * position directly after the assistant `tool_calls` it answers.
 * @param {import('@deepseek-ai/dsh-llm').Message[]} messages - the harness conversation, in order.
 * @param {import('@deepseek-ai/dsh-attachment').AttachmentStore} [attachments] - durable byte resolver; required once any image is present.
 * @returns {Promise<WireMessage[]>} order preserved; each tool result expanded into its own entry.
 */
export async function serializeMessages(messages, attachments) {
  /** @type {WireMessage[]} */
  const wire = []
  for (const message of messages) {
    if (message.role === 'system') {
      if (contentHasImage(message.content)) {
        throw new LlmError('vision-gateway cannot represent an image in an in-history system message', 'UNSUPPORTED_CONTENT')
      }
      wire.push({ role: 'system', content: flattenText(message.content) })
      continue
    }
    if (message.role === 'assistant') {
      wire.push(serializeAssistant(message))
      continue
    }
    // user role: text/images ride the user message; tool results become
    // role:'tool' entries; their images trail as one user message after them.
    const regular = message.content.filter(block => block.type !== 'tool-result')
    const results = message.content.filter(block => block.type === 'tool-result')
    const content = await regularContent(regular, attachments)
    const hasContent = typeof content === 'string' ? content.length > 0 : content.length > 0
    if (hasContent || results.length === 0) {
      wire.push({ role: 'user', content })
    }
    /** @type {import('@deepseek-ai/dsh-llm').ImageBlock['attachment'][]} */
    const resultImages = []
    for (const result of results) {
      resultImages.push(...collectImageRefs(result.content))
      wire.push({
        role: 'tool',
        tool_call_id: result.toolCallId,
        // Empty tool output still needs SOME content on the wire.
        content: flattenText(result.content) || '(no output)',
      })
    }
    if (resultImages.length > 0) {
      wire.push({ role: 'user', content: await imageDataUriParts(resultImages, attachments) })
    }
  }
  return wire
}

/**
 * Build the full wire request. Always streaming (`stream: true`, usage
 * reporting on); optional fields are omitted rather than sent as null, so
 * provider defaults apply. No DeepSeek-specific thinking fields go on this
 * wire — the gateway targets generic OpenAI-compatible endpoints.
 * @param {import('@deepseek-ai/dsh-llm').GenerateOptions} options - the harness request (model, history, system, tools, sampling).
 * @param {import('@deepseek-ai/dsh-attachment').AttachmentStore} [attachments] - durable byte resolver; required once any image is present.
 * @returns {Promise<Record<string, unknown>>} the chat-completions request body.
 */
export async function serializeRequest(options, attachments) {
  /** @type {WireMessage[]} */
  const messages = []
  if (options.system !== undefined) {
    messages.push({ role: 'system', content: options.system })
  }
  messages.push(...await serializeMessages(options.messages, attachments))

  const tools = options.tools?.map(tool => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }))

  return {
    model: options.model,
    messages,
    stream: true,
    stream_options: { include_usage: true },
    ...(tools !== undefined && tools.length > 0 ? { tools } : {}),
    ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
    ...(options.maxTokens === undefined ? {} : { max_tokens: options.maxTokens }),
    ...(options.stop !== undefined ? { stop: options.stop } : {}),
  }
}
