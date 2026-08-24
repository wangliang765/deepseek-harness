/**
 * Translate OpenAI-compatible chat-completions SSE payloads into the harness
 * `StreamChunk` protocol, with one stateful harness block per content,
 * reasoning, or tool-call index. An empty initial reasoning delta does not
 * open a block. Finish reason and the latest usage are deferred until
 * `[DONE]`, covering both finish-attached and trailing usage-only shapes
 * while ensuring no chunk follows `finish`.
 *
 * @module dsh-vision-gateway/translate
 */

import { CallId, EMPTY_RESPONSE_CODE, LlmError } from '@deepseek-ai/dsh-llm'
import { DONE } from './sse.js'

/**
 * One parsed SSE `data:` payload (a chat.completion.chunk).
 * @typedef {{
 *   choices?: Array<{
 *     delta?: {
 *       role?: string
 *       content?: string | null
 *       reasoning_content?: string | null
 *       tool_calls?: Array<{
 *         index: number
 *         id?: string
 *         type?: 'function'
 *         function?: { name?: string, arguments?: string }
 *       }>
 *     },
 *     finish_reason?: string | null
 *   }>,
 *   usage?: {
 *     prompt_tokens: number
 *     completion_tokens: number
 *     prompt_cache_hit_tokens?: number
 *     prompt_cache_miss_tokens?: number
 *     prompt_tokens_details?: { cached_tokens?: number }
 *     completion_tokens_details?: { reasoning_tokens?: number }
 *   } | null
 * }} WireChunk
 */

/** One open block under assembly. */
class OpenBlock {
  /**
   * @param {number} index - harness block index.
   * @param {'text' | 'reasoning' | 'tool-call'} kind - assembled block kind.
   */
  constructor(index, kind) {
    this.index = index
    this.kind = kind
    this.text = ''
    /** @type {string | undefined} tool-call only */
    this.callId = undefined
    /** @type {string | undefined} tool-call only */
    this.name = undefined
  }
}

/**
 * Map the wire finish_reason vocabulary to the harness FinishReason.
 * @param {string} reason - the wire `finish_reason` string.
 * @returns the mapped reason; unrecognized values (content_filter, …) become `{kind: 'error'}` with the uppercased value as `code`.
 */
export function mapFinishReason(reason) {
  switch (reason) {
    case 'stop': return { kind: 'stop' }
    case 'tool_calls': return { kind: 'tool-calls' }
    case 'length': return { kind: 'max-tokens' }
    default:
      // content_filter, insufficient_system_resource, future additions.
      return {
        kind: 'error',
        failure: { message: `model stopped: ${reason}`, code: reason.toUpperCase() },
      }
  }
}

/**
 * Map wire usage fields onto the harness TokenUsage convention of DISJOINT
 * counts: cache hits reported inside `prompt_tokens` are subtracted out of
 * `inputTokens`.
 * @param {NonNullable<WireChunk['usage']>} usage - wire usage from the finish chunk or the trailing usage-only chunk.
 * @returns disjoint harness counts; cache/reasoning fields present only when the wire reported them.
 */
export function mapUsage(usage) {
  const cacheRead = usage.prompt_tokens_details?.cached_tokens ?? usage.prompt_cache_hit_tokens
  const reasoning = usage.completion_tokens_details?.reasoning_tokens
  return {
    inputTokens: usage.prompt_tokens - (cacheRead ?? 0),
    outputTokens: usage.completion_tokens,
    ...(cacheRead !== undefined ? { cacheReadTokens: cacheRead } : {}),
    ...(reasoning !== undefined ? { reasoningTokens: reasoning } : {}),
  }
}

/** Assemble the final ContentBlock for one open block. */
function closeBlock(block) {
  switch (block.kind) {
    case 'text': return { type: 'text', text: block.text }
    case 'reasoning': return { type: 'reasoning', text: block.text }
    case 'tool-call': return {
      type: 'tool-call',
      id: CallId(block.callId ?? ''),
      name: block.name ?? '',
      arguments: block.text,
    }
  }
}

/**
 * Consume SSE data payloads (ending with `[DONE]`) and yield StreamChunks.
 * Malformed JSON payloads abort the stream with `MALFORMED_RESPONSE`.
 * @param {AsyncIterable<string>} payloads - SSE data payloads from {@link parseSse}, `[DONE]`-terminated.
 * @returns {AsyncGenerator<import('@deepseek-ai/dsh-llm').StreamChunk>} deltas as they arrive;
 *   `block-end`s, `usage`, and `finish` are all deferred to the `[DONE]` sentinel.
 *   A `stop` (or absent) finish with no opened blocks is a degenerate provider completion and maps to an
 *   `EMPTY_RESPONSE` error finish instead of a successful empty message.
 */
export async function* translate(payloads) {
  let nextIndex = 0
  /** @type {OpenBlock | undefined} */
  let textBlock
  /** @type {OpenBlock | undefined} */
  let reasoningBlock
  /** @type {Map<number, OpenBlock>} */
  const toolBlocks = new Map()
  /** @type {OpenBlock[]} */
  const order = []
  let pendingFinish
  let pendingUsage

  /**
   * @param {OpenBlock['kind']} kind
   * @returns {OpenBlock}
   */
  function open(kind) {
    const block = new OpenBlock(nextIndex++, kind)
    order.push(block)
    return block
  }

  for await (const payload of payloads) {
    if (payload === DONE) {
      for (const block of order) {
        yield { type: 'block-end', index: block.index, block: closeBlock(block) }
      }
      if (pendingUsage) yield { type: 'usage', usage: pendingUsage }
      const reason = pendingFinish ?? { kind: 'stop' }
      yield {
        type: 'finish',
        reason: reason.kind === 'stop' && order.length === 0
          ? {
              kind: 'error',
              failure: { message: 'model returned a completed response with no content', code: EMPTY_RESPONSE_CODE },
            }
          : reason,
      }
      return
    }

    /** @type {WireChunk} */
    let chunk
    try {
      chunk = JSON.parse(payload)
    } catch {
      throw new LlmError(`malformed SSE payload: ${String(payload).slice(0, 120)}`, 'MALFORMED_RESPONSE')
    }

    for (const choice of chunk.choices ?? []) {
      const delta = choice.delta

      // Reasoning first: thinking-capable backends interleave it before text.
      // The empty-string first chunk must not open a block.
      const reasoning = delta?.reasoning_content
      if (typeof reasoning === 'string' && reasoning.length > 0) {
        if (reasoningBlock === undefined) {
          reasoningBlock = open('reasoning')
          yield { type: 'block-start', index: reasoningBlock.index, blockType: 'reasoning' }
        }
        reasoningBlock.text += reasoning
        yield { type: 'reasoning-delta', index: reasoningBlock.index, text: reasoning }
      }

      const content = delta?.content
      if (typeof content === 'string' && content.length > 0) {
        if (textBlock === undefined) {
          textBlock = open('text')
          yield { type: 'block-start', index: textBlock.index, blockType: 'text' }
        }
        textBlock.text += content
        yield { type: 'text-delta', index: textBlock.index, text: content }
      }

      for (const call of delta?.tool_calls ?? []) {
        let block = toolBlocks.get(call.index)
        if (block === undefined) {
          block = open('tool-call')
          toolBlocks.set(call.index, block)
          yield { type: 'block-start', index: block.index, blockType: 'tool-call' }
        }
        if (call.id !== undefined) block.callId = call.id
        if (call.function?.name !== undefined) block.name = call.function.name
        const fragment = call.function?.arguments ?? ''
        block.text += fragment
        yield {
          type: 'tool-call-delta',
          index: block.index,
          id: CallId(block.callId ?? ''),
          ...(block.name !== undefined ? { name: block.name } : {}),
          argumentsDelta: fragment,
        }
      }

      if (typeof choice.finish_reason === 'string') {
        pendingFinish = mapFinishReason(choice.finish_reason)
      }
    }

    // Usage may arrive attached to the finish chunk or as a trailing
    // usage-only chunk — keep the latest.
    if (chunk.usage) pendingUsage = mapUsage(chunk.usage)
  }

  // parseSse guarantees the [DONE] sentinel (or throws); reaching here means
  // the payload source violated that contract.
  throw new LlmError('SSE payload stream ended without [DONE]', 'STREAM_CLOSED')
}
