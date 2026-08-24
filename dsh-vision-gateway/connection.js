/**
 * Plugin configuration → validated connection facts. This module is the one
 * explicit resolve step: programmatic construction may bypass Schemastery
 * normalization, so every default and bound is re-judged here — fail loud at
 * load and at each settings snapshot's first use. Never inline defaults.
 *
 * @module dsh-vision-gateway/connection
 */

import { resolveRetryPolicy } from '@deepseek-ai/dsh-llm'
import { MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'

/** Default per-request output cap. */
export const DEFAULT_MAX_TOKENS = 16_384
/** Default combined request/response context capacity. */
export const DEFAULT_CONTEXT_WINDOW = 131_072
/** Default maximum idle interval while one stream read is outstanding. */
export const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 300_000

const MODALITY_VALUES = new Set(['text', 'image'])

/**
 * One catalog model advertised by the gateway. `inputModalities` is THE knob
 * this plugin exists to provide: `'image'` membership is what read_image and
 * the host upload preflight consult before letting an image enter a session.
 * @typedef {{
 *   id: string,
 *   name?: string,
 *   description?: string,
 *   contextWindow?: number,
 *   maxTokens?: number,
 *   inputModalities?: readonly ('text' | 'image')[]
 * }} CatalogModel
 */

/**
 * Validated connection facts for one operation. The plugin resolves this once
 * per configuration generation; the adapter trusts it and re-reads it per
 * operation, which is what makes a settings change reach the next request
 * without re-registration.
 * @typedef {{
 *   baseURL: string,
 *   apiKeyEnv: string,
 *   models: Array<{
 *     id: string,
 *     inputModalities: Array<'text' | 'image'>,
 *     name?: string,
 *     description?: string,
 *     contextWindow?: number,
 *     maxTokens?: number
 *   }>,
 *   maxTokens: number,
 *   defaultContextWindow: number,
 *   streamIdleTimeoutMs: number,
 *   retryPolicy: import('@deepseek-ai/dsh-llm').ResolvedRetryPolicy
 * }} ConnectionFacts
 */

/**
 * Project one catalog model onto its discovery shape with detached modality
 * arrays; omission defaults to full vision capability (this gateway's purpose).
 * @param {string} provider - the owning provider route.
 * @param {CatalogModel} model - a validated catalog entry.
 * @returns {import('@deepseek-ai/dsh-llm').LlmModelInfo}
 */
export function modelInfo(provider, model) {
  const inputModalities = model.inputModalities ?? ['text', 'image']
  return {
    provider,
    id: model.id,
    name: model.name ?? model.id,
    ...(model.description === undefined ? {} : { description: model.description }),
    inputModalities: [...inputModalities],
  }
}

/**
 * Validate one catalog entry's declared modalities: a non-empty array over
 * the closed vocabulary that includes `'text'` — a chat-completions model
 * that cannot read text cannot answer anything.
 * @param {string} id - the catalog model id, named in failures.
 * @param {unknown} mods - raw configured value.
 * @returns {Array<'text' | 'image'>} detached copy.
 */
function resolveModalities(id, mods) {
  if (!Array.isArray(mods) || mods.length === 0) {
    throw new Error(`vision-gateway: catalog model "${id}" inputModalities must be a non-empty array`)
  }
  for (const modality of mods) {
    if (!MODALITY_VALUES.has(modality)) {
      throw new Error(
        `vision-gateway: catalog model "${id}" inputModalities must contain only "text" and "image"`,
      )
    }
  }
  if (!mods.includes('text')) {
    throw new Error(`vision-gateway: catalog model "${id}" inputModalities must include "text"`)
  }
  return [...mods]
}

/**
 * Resolve, validate, and detach the complete connection facts.
 * @param {Record<string, unknown>} config - raw plugin config or resolved settings snapshot.
 * @returns {ConnectionFacts}
 */
export function resolveConnection(config) {
  const baseURLRaw = config.baseURL
  if (typeof baseURLRaw !== 'string' || baseURLRaw.trim().length === 0) {
    throw new Error('vision-gateway: baseURL is required — the OpenAI-compatible endpoint base, e.g. "https://gateway.example.com/v1"')
  }
  let parsedURL
  try {
    parsedURL = new URL(baseURLRaw)
  } catch {
    throw new Error(`vision-gateway: baseURL "${baseURLRaw}" is not a valid URL`)
  }
  if (parsedURL.protocol !== 'https:' && parsedURL.protocol !== 'http:') {
    throw new Error(`vision-gateway: baseURL must be http(s), got "${parsedURL.protocol}"`)
  }

  const apiKeyEnv = typeof config.apiKeyEnv === 'string' && config.apiKeyEnv.length > 0
    ? config.apiKeyEnv
    : 'VISION_GATEWAY_API_KEY'

  const rawModels = config.models
  if (!Array.isArray(rawModels) || rawModels.length === 0) {
    throw new Error('vision-gateway: models must be a non-empty catalog — declare every model the gateway can serve, with inputModalities ["text","image"] for vision models')
  }
  const seen = new Set()
  const models = rawModels.map((model) => {
    if (typeof model?.id !== 'string' || model.id.length === 0) {
      throw new Error('vision-gateway: catalog model ids must be non-empty')
    }
    if (model.name !== undefined && model.name.length === 0) {
      throw new Error(`vision-gateway: catalog model "${model.id}" has an empty name`)
    }
    if (model.contextWindow !== undefined
      && (!Number.isInteger(model.contextWindow) || model.contextWindow <= 0)) {
      throw new Error(`vision-gateway: catalog model "${model.id}" contextWindow must be a positive integer`)
    }
    if (model.maxTokens !== undefined
      && (!Number.isInteger(model.maxTokens) || model.maxTokens <= 0)) {
      throw new Error(`vision-gateway: catalog model "${model.id}" maxTokens must be a positive integer`)
    }
    const inputModalities = resolveModalities(model.id, model.inputModalities ?? ['text', 'image'])
    if (seen.has(model.id)) throw new Error(`vision-gateway: duplicate catalog model "${model.id}"`)
    seen.add(model.id)
    return {
      id: model.id,
      inputModalities,
      ...(model.name === undefined ? {} : { name: model.name }),
      ...(model.description === undefined ? {} : { description: model.description }),
      ...(model.contextWindow === undefined ? {} : { contextWindow: model.contextWindow }),
      ...(model.maxTokens === undefined ? {} : { maxTokens: model.maxTokens }),
    }
  })

  const maxTokens = config.maxTokens ?? DEFAULT_MAX_TOKENS
  if (!Number.isSafeInteger(maxTokens) || maxTokens <= 0) {
    throw new Error('vision-gateway: maxTokens must be a positive safe integer')
  }
  const defaultContextWindow = config.defaultContextWindow ?? DEFAULT_CONTEXT_WINDOW
  if (!Number.isInteger(defaultContextWindow) || defaultContextWindow <= 0) {
    throw new Error('vision-gateway: defaultContextWindow must be a positive integer')
  }
  const streamIdleTimeoutMs = config.streamIdleTimeoutMs ?? DEFAULT_STREAM_IDLE_TIMEOUT_MS
  if (!Number.isFinite(streamIdleTimeoutMs)
    || streamIdleTimeoutMs <= 0
    || streamIdleTimeoutMs > MAX_TIMER_DELAY_MS) {
    throw new Error(
      `vision-gateway: streamIdleTimeoutMs must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`,
    )
  }

  return {
    baseURL: baseURLRaw.replace(/\/+$/, ''),
    apiKeyEnv,
    models,
    maxTokens,
    defaultContextWindow,
    streamIdleTimeoutMs,
    retryPolicy: resolveRetryPolicy(config.retryPolicy, 'vision-gateway: retryPolicy'),
  }
}
