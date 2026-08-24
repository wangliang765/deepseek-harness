import { describe, expect, it } from 'vitest'
import { mapFinishReason, mapUsage, translate } from '../translate.js'

/** Feed an array of SSE data payloads through the translator. */
async function collect(payloads) {
  const chunks = []
  for await (const chunk of translate(Array.from(payloads))) {
    chunks.push(chunk)
  }
  return chunks
}

const contentChunk = text => JSON.stringify({ choices: [{ delta: { content: text } }] })
const finishChunk = reason => JSON.stringify({ choices: [{ delta: {}, finish_reason: reason }] })

describe('mapFinishReason', () => {
  it('maps the known vocabulary', () => {
    expect(mapFinishReason('stop')).toEqual({ kind: 'stop' })
    expect(mapFinishReason('tool_calls')).toEqual({ kind: 'tool-calls' })
    expect(mapFinishReason('length')).toEqual({ kind: 'max-tokens' })
  })

  it('maps unrecognized reasons to an error finish with an uppercased code', () => {
    expect(mapFinishReason('content_filter')).toEqual({
      kind: 'error',
      failure: { message: 'model stopped: content_filter', code: 'CONTENT_FILTER' },
    })
  })
})

describe('mapUsage', () => {
  it('subtracts cache hits out of the disjoint input count and keeps optional fields', () => {
    expect(mapUsage({
      prompt_tokens: 100,
      completion_tokens: 20,
      prompt_cache_hit_tokens: 30,
      completion_tokens_details: { reasoning_tokens: 5 },
    })).toEqual({
      inputTokens: 70,
      outputTokens: 20,
      cacheReadTokens: 30,
      reasoningTokens: 5,
    })
  })

  it('prefers the OpenAI-compat cached-tokens spelling', () => {
    expect(mapUsage({
      prompt_tokens: 100,
      completion_tokens: 10,
      prompt_tokens_details: { cached_tokens: 40 },
    }).inputTokens).toBe(60)
  })
})

describe('translate', () => {
  it('streams text deltas and defers block-end/finish to [DONE]', async () => {
    const chunks = await collect([
      contentChunk('he'),
      contentChunk('llo'),
      finishChunk('stop'),
      '[DONE]',
    ])
    expect(chunks.map(chunk => chunk.type)).toEqual([
      'block-start', 'text-delta', 'text-delta', 'block-end', 'finish',
    ])
    expect(chunks.at(-1)).toEqual({ type: 'finish', reason: { kind: 'stop' } })
    const end = chunks.find(chunk => chunk.type === 'block-end')
    expect(end.block).toEqual({ type: 'text', text: 'hello' })
  })

  it('opens a reasoning block on the first non-empty reasoning delta', async () => {
    const chunks = await collect([
      JSON.stringify({ choices: [{ delta: { reasoning_content: '' } }] }),
      JSON.stringify({ choices: [{ delta: { reasoning_content: 'thinking' } }] }),
      finishChunk('stop'),
      '[DONE]',
    ])
    expect(chunks[0]).toMatchObject({ type: 'block-start', blockType: 'reasoning' })
    expect(chunks[1]).toMatchObject({ type: 'reasoning-delta', text: 'thinking' })
  })

  it('concatenates tool-call fragments sharing an index into one call', async () => {
    const chunks = await collect([
      JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'read_image' } }] } }] }),
      JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{"file_' } }] } }] }),
      JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'path":"a.png"}' } }] } }] }),
      finishChunk('tool_calls'),
      '[DONE]',
    ])
    expect(chunks.filter(chunk => chunk.type === 'tool-call-delta')).toHaveLength(3)
    const end = chunks.find(chunk => chunk.type === 'block-end')
    expect(end.block).toEqual({
      type: 'tool-call',
      id: 'c1',
      name: 'read_image',
      arguments: '{"file_path":"a.png"}',
    })
    expect(chunks.at(-1)).toEqual({ type: 'finish', reason: { kind: 'tool-calls' } })
  })

  it('keeps parallel tool calls apart by their indexes', async () => {
    const chunks = await collect([
      JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'a', function: { name: 'one' } }] } }] }),
      JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 1, id: 'b', function: { name: 'two' } }] } }] }),
      finishChunk('tool_calls'),
      '[DONE]',
    ])
    const ends = chunks.filter(chunk => chunk.type === 'block-end')
    expect(ends).toHaveLength(2)
    expect(ends.map(end => end.block.id)).toEqual(['a', 'b'])
  })

  it('emits usage before finish whether attached or trailing', async () => {
    const attached = await collect([
      JSON.stringify({ choices: [{ delta: { content: 'x' }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 1 } }),
      '[DONE]',
    ])
    expect(attached.slice(-2).map(chunk => chunk.type)).toEqual(['usage', 'finish'])

    const trailing = await collect([
      finishChunk('stop'),
      JSON.stringify({ choices: [], usage: { prompt_tokens: 5, completion_tokens: 2 } }),
      '[DONE]',
    ])
    expect(trailing.slice(-2).map(chunk => chunk.type)).toEqual(['usage', 'finish'])
    expect(trailing.at(-2).usage).toEqual({ inputTokens: 5, outputTokens: 2 })
  })

  it('maps an empty stop completion to EMPTY_RESPONSE instead of success', async () => {
    const chunks = await collect([finishChunk('stop'), '[DONE]'])
    expect(chunks.at(-1).reason).toMatchObject({ kind: 'error', failure: { code: 'EMPTY_RESPONSE' } })
  })

  it('aborts malformed JSON payloads with MALFORMED_RESPONSE', async () => {
    await expect(collect(['not-json{'])).rejects.toMatchObject({ code: 'MALFORMED_RESPONSE' })
  })

  it('aborts a payload source that ends without [DONE] with STREAM_CLOSED', async () => {
    await expect(collect([contentChunk('hi')])).rejects.toMatchObject({ code: 'STREAM_CLOSED' })
  })
})
