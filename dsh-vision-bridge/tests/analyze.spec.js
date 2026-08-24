import { describe, expect, it, vi } from 'vitest'
import { analyzeImage, DEFAULT_PROMPT, imageMediaTypeForPath } from '../analyze.js'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
const REF = { attachmentId: 'att-1', mediaType: 'image/png', bytes: 4, width: 1, height: 1 }

/** Wire a services bag with call captures. */
function fakeServices(over = {}) {
  const calls = { readBytes: [], saveImage: [], streamOptions: [] }
  const services = {
    fs: {
      async resolve(path) {
        if (path === 'missing.png') throw new Error('cannot read "missing.png": not found')
        return { displayPath: path }
      },
      async stat() { return {} },
      async readBytes(target, signal, maxBytes) {
        calls.readBytes.push({ target, maxBytes })
        return over.bytes ?? PNG
      },
    },
    attachments: {
      imageLimits: { maxImageBytes: 5_000_000, maxMessageImageBytes: 8_000_000, mediaTypes: ['image/png'] },
      async saveImage(input) {
        calls.saveImage.push(input)
        return REF
      },
    },
    llm: {
      async resolveModelInfo(provider, model) {
        return over.modelInfo ?? { inputModalities: ['text', 'image'] }
      },
      async *stream(options) {
        calls.streamOptions.push(options)
        yield { type: 'block-end', index: 0, block: { type: 'text', text: 'a red square' } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  return { services, calls }
}

const CONFIG = { provider: 'deepseek-official', model: 'vision-exp', prompt: DEFAULT_PROMPT }
const run = (services, args, config = CONFIG) => analyzeImage(services, config, args, { signal: undefined })

describe('analyzeImage', () => {
  it('rejects non-image paths before any I/O', async () => {
    await expect(run(fakeServices().services, { file_path: 'notes.txt' }))
      .rejects.toThrow(/only PNG\/JPEG\/WebP\/GIF/)
  })

  it('requires a non-empty path', async () => {
    await expect(run(fakeServices().services, { file_path: '   ' })).rejects.toThrow(/non-empty string/)
  })

  it('refuses a backend that does not declare image input', async () => {
    const { services } = fakeServices({ modelInfo: { inputModalities: ['text'] } })
    await expect(run(services, { file_path: 'shot.png' }))
      .rejects.toMatchObject({ code: 'UNSUPPORTED_CONTENT' })
  })

  it('returns the backend text with provenance on the happy path', async () => {
    const { services, calls } = fakeServices()
    const result = await run(services, { file_path: 'shot.png' })
    expect(result).toEqual({
      file_path: 'shot.png',
      backend: 'deepseek-official/vision-exp',
      analysis: 'a red square',
    })
    expect(calls.readBytes[0].maxBytes).toBe(5_000_000)
    expect(calls.saveImage[0].mediaType).toBe('image/png')
  })

  it('sends one user message carrying the prompt text and the durable image reference', async () => {
    const { services, calls } = fakeServices()
    await run(services, { file_path: 'shot.png' })
    const options = calls.streamOptions[0]
    expect(options.provider).toBe('deepseek-official')
    expect(options.model).toBe('vision-exp')
    expect(options.messages).toHaveLength(1)
    expect(options.messages[0].role).toBe('user')
    expect(options.messages[0].content[0]).toEqual({ type: 'text', text: DEFAULT_PROMPT })
    expect(options.messages[0].content[1]).toEqual({ type: 'image', attachment: REF })
  })

  it('honors a caller question over the baseline prompt', async () => {
    const { services, calls } = fakeServices()
    await run(services, { file_path: 'shot.png', prompt: '报了什么错？' })
    expect(calls.streamOptions[0].messages[0].content[0].text).toBe('报了什么错？')
  })

  it('surfaces an error finish as a thrown LlmError', async () => {
    const failing = fakeServices()
    failing.services.llm.stream = async function* () {
      yield { type: 'finish', reason: { kind: 'error', failure: { message: 'quota gone', code: 'QUOTA' } } }
    }
    await expect(run(failing.services, { file_path: 'shot.png' }))
      .rejects.toMatchObject({ code: 'QUOTA', message: 'quota gone' })
  })

  it('reports a missing file from the fs layer', async () => {
    const { services } = fakeServices()
    await expect(run(services, { file_path: 'missing.png' })).rejects.toThrow(/not found/)
  })
})

describe('imageMediaTypeForPath', () => {
  it('maps case-insensitively and rejects unknown extensions', () => {
    expect(imageMediaTypeForPath('A.PNG')).toBe('image/png')
    expect(imageMediaTypeForPath('photo.jpeg')).toBe('image/jpeg')
    expect(imageMediaTypeForPath('notes.txt')).toBeUndefined()
    expect(imageMediaTypeForPath('noext')).toBeUndefined()
  })
})
