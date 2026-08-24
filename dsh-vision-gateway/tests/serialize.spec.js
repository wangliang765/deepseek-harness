import { describe, expect, it } from 'vitest'
import { serializeMessages, serializeRequest } from '../serialize.js'

const IMAGE_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
const EXPECTED_DATA_URI = `data:image/png;base64,${Buffer.from(IMAGE_BYTES).toString('base64')}`

/** Durable store stand-in returning fixed bytes for every reference. */
function fakeStore() {
  return {
    async readImage(ref) {
      return { ref, data: IMAGE_BYTES }
    },
  }
}

function imageBlock(attachmentId = 'a1') {
  return {
    type: 'image',
    attachment: { attachmentId, mediaType: 'image/png', bytes: IMAGE_BYTES.length, width: 1, height: 1 },
  }
}

const textBlock = text => ({ type: 'text', text })
const toolResult = (toolCallId, blocks) => ({ type: 'tool-result', toolCallId, content: blocks })

describe('serializeMessages', () => {
  it('keeps text-only user messages plain strings', async () => {
    const wire = await serializeMessages(
      [{ role: 'user', content: [textBlock('hello'), textBlock(' world')] }],
      fakeStore(),
    )
    expect(wire).toEqual([{ role: 'user', content: 'hello world' }])
  })

  it('turns an image-bearing user message into a part array with a data URI', async () => {
    const wire = await serializeMessages(
      [{ role: 'user', content: [textBlock('what is this?'), imageBlock()] }],
      fakeStore(),
    )
    expect(wire).toEqual([{
      role: 'user',
      content: [
        { type: 'text', text: 'what is this?' },
        { type: 'image_url', image_url: { url: EXPECTED_DATA_URI } },
      ],
    }])
  })

  it('emits image-only user content when there is no text', async () => {
    const wire = await serializeMessages([{ role: 'user', content: [imageBlock()] }], fakeStore())
    expect(wire[0].content).toEqual([{ type: 'image_url', image_url: { url: EXPECTED_DATA_URI } }])
  })

  it('expands tool results into tool-role entries with a no-output fallback', async () => {
    const wire = await serializeMessages(
      [{
        role: 'user',
        content: [toolResult('call-1', []), toolResult('call-2', [textBlock('file contents here')])],
      }],
      fakeStore(),
    )
    expect(wire).toEqual([
      { role: 'tool', tool_call_id: 'call-1', content: '(no output)' },
      { role: 'tool', tool_call_id: 'call-2', content: 'file contents here' },
    ])
  })

  it('moves images inside tool results to one trailing user message', async () => {
    const wire = await serializeMessages(
      [{
        role: 'user',
        content: [
          toolResult('call-1', [textBlock('<path>a.png</path>'), imageBlock()]),
          toolResult('call-2', [textBlock('plain')]),
        ],
      }],
      fakeStore(),
    )
    expect(wire).toEqual([
      { role: 'tool', tool_call_id: 'call-1', content: '<path>a.png</path>' },
      { role: 'tool', tool_call_id: 'call-2', content: 'plain' },
      { role: 'user', content: [{ type: 'image_url', image_url: { url: EXPECTED_DATA_URI } }] },
    ])
  })

  it('collects images nested inside tool-result-of-tool-result blocks', async () => {
    const wire = await serializeMessages(
      [{
        role: 'user',
        content: [toolResult('outer', [toolResult('inner', [imageBlock('nested')])])],
      }],
      fakeStore(),
    )
    expect(wire.at(-1)).toEqual({
      role: 'user',
      content: [{ type: 'image_url', image_url: { url: EXPECTED_DATA_URI } }],
    })
  })

  it('replays assistant turns as strings plus tool calls and drops reasoning', async () => {
    const wire = await serializeMessages(
      [{
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'secret chain of thought' },
          textBlock('running it'),
          { type: 'tool-call', id: 'c1', name: 'read_image', arguments: '{"file_path":"a.png"}' },
        ],
      }],
      fakeStore(),
    )
    expect(wire).toEqual([{
      role: 'assistant',
      content: 'running it',
      tool_calls: [{
        id: 'c1',
        type: 'function',
        function: { name: 'read_image', arguments: '{"file_path":"a.png"}' },
      }],
    }])
  })

  it('refuses an image inside an in-history system message', async () => {
    await expect(serializeMessages(
      [{ role: 'system', content: [imageBlock()] }],
      fakeStore(),
    )).rejects.toMatchObject({ code: 'UNSUPPORTED_CONTENT' })
  })

  it('refuses image bytes when no attachment service is mounted', async () => {
    await expect(serializeMessages(
      [{ role: 'user', content: [imageBlock()] }],
      undefined,
    )).rejects.toMatchObject({ code: 'UNSUPPORTED_CONTENT' })
  })
})

describe('serializeRequest', () => {
  const baseOptions = {
    provider: 'vision-gateway',
    model: 'qwen-vl',
    messages: [{ role: 'user', content: [textBlock('hi')] }],
  }

  it('always streams with usage reporting and puts system first', async () => {
    const request = await serializeRequest({ ...baseOptions, system: 'be brief' }, fakeStore())
    expect(request.model).toBe('qwen-vl')
    expect(request.stream).toBe(true)
    expect(request.stream_options).toEqual({ include_usage: true })
    expect(request.messages[0]).toEqual({ role: 'system', content: 'be brief' })
    expect(request.messages.at(-1)).toEqual({ role: 'user', content: 'hi' })
    expect(request.tools).toBeUndefined()
  })

  it('maps tools, sampling, caps, and stop sequences', async () => {
    const request = await serializeRequest({
      ...baseOptions,
      tools: [{ name: 't', description: 'd', parameters: { type: 'object' } }],
      temperature: 0.5,
      maxTokens: 100,
      stop: ['END'],
    }, fakeStore())
    expect(request.tools).toEqual([{
      type: 'function',
      function: { name: 't', description: 'd', parameters: { type: 'object' } },
    }])
    expect(request.temperature).toBe(0.5)
    expect(request.max_tokens).toBe(100)
    expect(request.stop).toEqual(['END'])
  })

  it('carries image parts through to the request body', async () => {
    const request = await serializeRequest({
      ...baseOptions,
      messages: [{ role: 'user', content: [textBlock('see attached'), imageBlock()] }],
    }, fakeStore())
    expect(JSON.stringify(request.messages)).toContain('"image_url"')
    expect(JSON.stringify(request.messages)).toContain(EXPECTED_DATA_URI.slice(-12))
  })
})
