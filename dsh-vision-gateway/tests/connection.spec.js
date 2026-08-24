import { describe, expect, it } from 'vitest'
import { modelInfo, resolveConnection } from '../connection.js'

describe('resolveConnection', () => {
  const valid = { baseURL: 'https://gw.example.com/v1/', models: [{ id: 'vl-model' }] }

  it('fills defaults and strips trailing slashes from baseURL', () => {
    const facts = resolveConnection(valid)
    expect(facts.baseURL).toBe('https://gw.example.com/v1')
    expect(facts.models[0].inputModalities).toEqual(['text', 'image'])
    expect(facts.maxTokens).toBe(16_384)
    expect(facts.defaultContextWindow).toBe(131_072)
    expect(typeof facts.streamIdleTimeoutMs).toBe('number')
    expect(facts.retryPolicy).toBeDefined()
    expect(facts.apiKeyEnv).toBe('VISION_GATEWAY_API_KEY')
  })

  it('requires a baseURL', () => {
    expect(() => resolveConnection({ models: [{ id: 'm' }] }))
      .toThrow(/baseURL is required/)
    expect(() => resolveConnection({ baseURL: '', models: [{ id: 'm' }] }))
      .toThrow(/baseURL is required/)
  })

  it('rejects non-URL and non-http(s) baseURL values', () => {
    expect(() => resolveConnection({ baseURL: 'not a url', models: [{ id: 'm' }] }))
      .toThrow(/not a valid URL/)
    expect(() => resolveConnection({ baseURL: 'ftp://gw.example.com', models: [{ id: 'm' }] }))
      .toThrow(/must be http\(s\)/)
  })

  it('requires a non-empty catalog', () => {
    expect(() => resolveConnection({ baseURL: 'https://gw.test', models: [] }))
      .toThrow(/non-empty catalog/)
    expect(() => resolveConnection({ baseURL: 'https://gw.test' }))
      .toThrow(/non-empty catalog/)
  })

  it('fails loud on duplicate ids and empty names', () => {
    expect(() => resolveConnection({
      baseURL: 'https://gw.test',
      models: [{ id: 'm' }, { id: 'm' }],
    })).toThrow(/duplicate catalog model "m"/)
    expect(() => resolveConnection({
      baseURL: 'https://gw.test',
      models: [{ id: 'm', name: '' }],
    })).toThrow(/empty name/)
  })

  it('validates modalities: closed vocabulary, non-empty, must include text', () => {
    const base = { baseURL: 'https://gw.test' }
    expect(() => resolveConnection({ ...base, models: [{ id: 'm', inputModalities: [] }] }))
      .toThrow(/non-empty array/)
    expect(() => resolveConnection({ ...base, models: [{ id: 'm', inputModalities: ['audio'] }] }))
      .toThrow(/only "text" and "image"/)
    expect(() => resolveConnection({ ...base, models: [{ id: 'm', inputModalities: ['image'] }] }))
      .toThrow(/must include "text"/)
    expect(resolveConnection({ ...base, models: [{ id: 'm', inputModalities: ['text'] }] }))
      .toMatchObject({ models: [{ inputModalities: ['text'] }] })
  })

  it('validates positive-integer bounds on model and connection numbers', () => {
    const base = { baseURL: 'https://gw.test' }
    expect(() => resolveConnection({ ...base, models: [{ id: 'm', contextWindow: -1 }] }))
      .toThrow(/contextWindow must be a positive integer/)
    expect(() => resolveConnection({ ...base, models: [{ id: 'm', maxTokens: 0 }] }))
      .toThrow(/maxTokens must be a positive integer/)
    expect(() => resolveConnection({ ...base, models: [{ id: 'm' }], maxTokens: 1.5 }))
      .toThrow(/maxTokens must be a positive safe integer/)
    expect(() => resolveConnection({ ...base, models: [{ id: 'm' }], streamIdleTimeoutMs: 0 }))
      .toThrow(/streamIdleTimeoutMs/)
  })

  it('detaches model arrays so later config edits cannot reach served facts', () => {
    const raw = { baseURL: 'https://gw.test', models: [{ id: 'm', inputModalities: ['text'] }] }
    const facts = resolveConnection(raw)
    facts.models[0].inputModalities.push('image')
    facts.models.push({ id: 'intruder', inputModalities: [] })
    expect(raw.models[0].inputModalities).toEqual(['text'])
    expect(raw.models).toHaveLength(1)
  })
})

describe('modelInfo', () => {
  it('projects discovery metadata with vision defaulting', () => {
    expect(modelInfo('vision-gateway', { id: 'm' })).toEqual({
      provider: 'vision-gateway',
      id: 'm',
      name: 'm',
      inputModalities: ['text', 'image'],
    })
    expect(modelInfo('vision-gateway', {
      id: 'v',
      name: 'Vision',
      description: 'sees things',
      inputModalities: ['text'],
    })).toEqual({
      provider: 'vision-gateway',
      id: 'v',
      name: 'Vision',
      description: 'sees things',
      inputModalities: ['text'],
    })
  })
})
