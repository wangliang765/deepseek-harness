import { afterEach, describe, expect, it, vi } from 'vitest'
import { VisionGatewayAdapter } from '../adapter.js'
import { resolveConnection } from '../connection.js'

const IMAGE_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
const EXPECTED_DATA_URI = `data:image/png;base64,${Buffer.from(IMAGE_BYTES).toString('base64')}`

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

function facts(over) {
  return resolveConnection({
    baseURL: 'https://gw.test/v1',
    models: [
      { id: 'vl', name: 'Vision Model' },
      { id: 'txt', name: 'Text Model', inputModalities: ['text'] },
    ],
    ...over,
  })
}

function adapter(over = {}) {
  let attachmentReads = 0
  const store = over.attachments === null
    ? undefined
    : (over.attachments ?? {
        async readImage(ref) {
          attachmentReads++
          return { ref, data: IMAGE_BYTES }
        },
      })
  return {
    adapter: new VisionGatewayAdapter({
      options: () => over.facts ?? facts(),
      resolveApiKey: async () => 'sk-test-key',
      resolveAttachments: () => store,
    }),
    readCount: () => attachmentReads,
  }
}

/** Build a streaming SSE Response whose events are JSON-encoded chunks. */
function sseResponse(events, init) {
  const encoder = new TextEncoder()
  const body = new ReadableStream({
    start(controller) {
      for (const event of events) controller.enqueue(encoder.encode(`data: ${event}\n\n`))
      controller.close()
    },
  })
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' }, ...init })
}

async function collect(iterable) {
  const chunks = []
  for await (const chunk of iterable) chunks.push(chunk)
  return chunks
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('catalog plumbing', () => {
  it('exposes each catalog model with its declared modalities', async () => {
    const { adapter: subject } = adapter()
    const models = await subject.listModels('vision-gateway')
    expect(models.map(model => [model.id, model.inputModalities])).toEqual([
      ['vl', ['text', 'image']],
      ['txt', ['text']],
    ])
  })

  it('declares uncatalogued models text-only so unknown never reads as vision', async () => {
    const { adapter: subject } = adapter()
    await expect(subject.resolveModel('vision-gateway', 'mystery')).resolves.toMatchObject({
      id: 'mystery',
      inputModalities: ['text'],
      context: { contextWindow: 131_072 },
      defaultMaxTokens: 16_384,
    })
    await expect(subject.resolveModel('vision-gateway', 'vl')).resolves.toMatchObject({
      inputModalities: ['text', 'image'],
    })
  })

  it('describes the provider for selectors', () => {
    const { adapter: subject } = adapter()
    expect(subject.providerInfo('vision-gateway')).toEqual({ id: 'vision-gateway', name: 'Vision Gateway' })
  })
})

describe('image gates', () => {
  const imageMessage = { role: 'user', content: [textBlock('see this'), imageBlock()] }

  it('refuses image content on a model that declares text-only, before any I/O', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const { adapter: subject } = adapter()
    await expect(collect(subject.stream({
      provider: 'vision-gateway',
      model: 'txt',
      messages: [imageMessage],
    }))).rejects.toMatchObject({ code: 'UNSUPPORTED_CONTENT' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('refuses image content when no attachment service is mounted, before any I/O', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const { adapter: subject } = adapter({ attachments: null })
    await expect(collect(subject.stream({
      provider: 'vision-gateway',
      model: 'vl',
      messages: [imageMessage],
    }))).rejects.toMatchObject({ code: 'UNSUPPORTED_CONTENT' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('allows text-only requests through the gates untouched', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([
      JSON.stringify({ choices: [{ delta: { content: 'hi' }, finish_reason: null }] }),
      JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }),
      '[DONE]',
    ])))
    const { adapter: subject } = adapter({ attachments: null })
    const chunks = await collect(subject.stream({
      provider: 'vision-gateway',
      model: 'vl',
      messages: [{ role: 'user', content: [textBlock('hello')] }],
    }))
    expect(chunks.at(-1)).toEqual({ type: 'finish', reason: { kind: 'stop' } })
  })
})

describe('wire behavior', () => {
  it('sends bearer + attribution headers to the chat-completions route and translates the stream', async () => {
    const fetchSpy = vi.fn(async () => sseResponse([
      JSON.stringify({ choices: [{ delta: { role: 'assistant' } }] }),
      JSON.stringify({ choices: [{ delta: { content: 'a pict' }, finish_reason: null }] }),
      JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c9', function: { name: 't' } }] }, finish_reason: null }] }),
      JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 7, completion_tokens: 3 } }),
      '[DONE]',
    ]))
    vi.stubGlobal('fetch', fetchSpy)
    const { adapter: subject } = adapter()

    const chunks = await collect(subject.stream({
      provider: 'vision-gateway',
      model: 'txt',
      messages: [{ role: 'user', content: [textBlock('go')] }],
      tools: [{ name: 't', description: 'd', parameters: {} }],
    }))

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const [url, init] = fetchSpy.mock.calls[0]
    expect(url).toBe('https://gw.test/v1/chat/completions')
    expect(init.method).toBe('POST')
    expect(init.headers.authorization).toBe('Bearer sk-test-key')
    // The attribution contract: every provider request identifies the harness.
    expect(init.headers['user-agent']).toContain('deepseek-harness/')
    expect(init.headers.accept).toBe('text/event-stream')

    const body = JSON.parse(init.body)
    expect(body.model).toBe('txt')
    expect(body.stream).toBe(true)
    expect(body.tools).toHaveLength(1)

    expect(chunks.filter(chunk => chunk.type === 'block-end')).toHaveLength(2)
    expect(chunks.find(chunk => chunk.type === 'usage')).toMatchObject({
      usage: { inputTokens: 7, outputTokens: 3 },
    })
    expect(chunks.at(-1)).toEqual({ type: 'finish', reason: { kind: 'tool-calls' } })
  })

  it('carries image parts on an image-bearing request through the vision gate', async () => {
    const fetchSpy = vi.fn(async () => sseResponse([
      JSON.stringify({ choices: [{ delta: { content: 'a red square' }, finish_reason: null }] }),
      JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }),
      '[DONE]',
    ]))
    vi.stubGlobal('fetch', fetchSpy)
    const { adapter: subject, readCount } = adapter()

    const chunks = await collect(subject.stream({
      provider: 'vision-gateway',
      model: 'vl',
      messages: [{ role: 'user', content: [textBlock('what is this?'), imageBlock()] }],
    }))

    expect(readCount()).toBe(1)
    const body = JSON.parse(fetchSpy.mock.calls[0][1].body)
    const userMessage = body.messages[0]
    expect(userMessage.role).toBe('user')
    expect(userMessage.content[0]).toEqual({ type: 'text', text: 'what is this?' })
    expect(userMessage.content[1]).toEqual({ type: 'image_url', image_url: { url: EXPECTED_DATA_URI } })
    expect(chunks.find(chunk => chunk.type === 'text-delta').text).toBe('a red square')
  })

  it('maps non-2xx bodies onto stable error codes with the provider message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ error: { message: 'bad gateway key', type: 'auth_error' } }),
      { status: 401, headers: { 'content-type': 'application/json' } },
    )))
    const { adapter: subject } = adapter()
    await expect(collect(subject.stream({
      provider: 'vision-gateway',
      model: 'vl',
      messages: [{ role: 'user', content: [textBlock('hi')] }],
    }))).rejects.toMatchObject({ code: 'AUTH', message: 'bad gateway key' })
  })

  it('wraps transport failures in TRANSPORT with the endpoint named', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('fetch failed')
    }))
    const { adapter: subject } = adapter()
    await expect(collect(subject.stream({
      provider: 'vision-gateway',
      model: 'vl',
      messages: [{ role: 'user', content: [textBlock('hi')] }],
    }))).rejects.toMatchObject({ code: 'TRANSPORT' })
  })

  it('aborts cleanly when the caller signal is already aborted', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      throw new DOMException('This operation was aborted', 'AbortError')
    }))
    const { adapter: subject } = adapter()
    const controller = new AbortController()
    controller.abort()
    await expect(collect(subject.stream({
      provider: 'vision-gateway',
      model: 'vl',
      messages: [{ role: 'user', content: [textBlock('hi')] }],
      signal: controller.signal,
    }))).rejects.toMatchObject({ code: 'ABORTED' })
  })

  it('surfaces a truncated stream (no [DONE]) as STREAM_CLOSED', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([
      JSON.stringify({ choices: [{ delta: { content: 'partial' } }] }),
    ])))
    const { adapter: subject } = adapter()
    await expect(collect(subject.stream({
      provider: 'vision-gateway',
      model: 'vl',
      messages: [{ role: 'user', content: [textBlock('hi')] }],
    }))).rejects.toMatchObject({ code: 'STREAM_CLOSED' })
  })
})
