/**
 * dsh-vision-gateway — an OpenAI-compatible VISION provider route.
 *
 * Registers a `vision-gateway` provider whose catalog models declare their
 * accepted input modalities. A model configured with
 * `inputModalities: ["text", "image"]` is what makes the harness's image
 * paths pass for sessions routed to it: the `read_image` tool gate and the
 * host upload preflight both consult exactly this declaration. Image bytes
 * ride requests as OpenAI `image_url` data URIs resolved through the durable
 * attachment service. Connection facts (base URL, catalog, key reference)
 * layer the cordis entry config under the `vision-gateway` user-settings
 * section, so a changed endpoint or catalog reaches the very next request
 * without restarting anything, while an in-flight stream keeps the facts it
 * started with. The one registration-captured fact — the retry policy —
 * re-registers the route in place when it changes.
 *
 * @module dsh-vision-gateway
 */

import z from '@deepseek-ai/schemastery'
import {
  assertUsableApiKey,
  LlmError,
  resolveRetryPolicy,
  RetryPolicySchema,
} from '@deepseek-ai/dsh-llm'
import { deepEqualJson, installSettingsSection, settingsNamespace } from '@deepseek-ai/dsh-settings'
import { MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'
import { VisionGatewayAdapter } from './adapter.js'
import { DEFAULT_CONTEXT_WINDOW, DEFAULT_MAX_TOKENS, DEFAULT_STREAM_IDLE_TIMEOUT_MS, resolveConnection } from './connection.js'

export { VisionGatewayAdapter } from './adapter.js'
export { modelInfo, resolveConnection } from './connection.js'
export { serializeMessages, serializeRequest } from './serialize.js'
export { translate, mapFinishReason, mapUsage } from './translate.js'
export { parseSse, DONE } from './sse.js'

export const name = 'dsh-vision-gateway'
export const inject = ['llm']

const NS = settingsNamespace('vision-gateway')
/** The single provider route this plugin owns. */
export const PROVIDER = 'vision-gateway'

/**
 * Plugin config, validated by the same-named schemastery schema and doubling
 * as the `vision-gateway` settings-section shape. Every field is optional in
 * yml: {@link resolveConnection} re-judges every requirement and bound so a
 * bad value fails loud at load (composition time) instead of leaking into a
 * request. `baseURL` and a non-empty `models` catalog have no defaults on
 * purpose — there is no sensible implicit gateway.
 */
export const Config = z.object({
  /** Credential reference (environment-variable name) resolved per request; defaults to `VISION_GATEWAY_API_KEY`. */
  apiKeyEnv: z.string().role('credential-ref').default('VISION_GATEWAY_API_KEY'),
  /**
   * OpenAI-compatible endpoint base; `/chat/completions` is appended. The
   * placeholder default keeps a bare composition loadable (same pattern as
   * llm-deepseek's public-endpoint fallback): requests fail TRANSPORT until
   * the real gateway is set on the Models page or in composition config.
   */
  baseURL: z.string().default('https://vision-gateway.invalid/v1'),
  /** Models the gateway can serve; declare `inputModalities: ["text","image"]` for vision models. */
  models: z.array(z.object({
    id: z.string().required(),
    name: z.string(),
    description: z.string(),
    contextWindow: z.number().step(1).min(1),
    maxTokens: z.number().step(1).min(1),
    // The field-level default matters: schemastery materializes an absent
    // optional array as [], which the resolver rightly rejects.
    inputModalities: z.array(z.union(['text', 'image'])).default(['text', 'image']),
  })).default([{ id: 'example-vision-model', name: 'Example Vision Model' }]),
  /** Default per-request output cap (default 16,384); a model's own cap and explicit request values win. */
  maxTokens: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_MAX_TOKENS),
  /** Positive context capacity used when the selected model has no exact value (default 131,072). */
  defaultContextWindow: z.number().step(1).min(1).default(DEFAULT_CONTEXT_WINDOW),
  /** Maximum provider idle time while one stream read is outstanding (default five minutes). */
  streamIdleTimeoutMs: z.number().min(Number.MIN_VALUE).max(MAX_TIMER_DELAY_MS).default(DEFAULT_STREAM_IDLE_TIMEOUT_MS),
  /** Provider-owned model-request retry policy; omission uses normal defaults. */
  retryPolicy: RetryPolicySchema,
})

export function apply(ctx, config) {
  let current = () => config
  let lastRaw
  let lastGood
  const options = () => {
    const raw = current()
    if (raw === lastRaw && lastGood !== undefined) return lastGood
    try {
      const next = resolveConnection(raw)
      lastRaw = raw
      lastGood = next
      return next
    } catch (error) {
      // Static composition resolves before anything registers, so this branch
      // only sees a live settings snapshot failing a beyond-schema bound:
      // keep serving the last good facts and say so once per bad snapshot.
      if (lastGood === undefined) throw error
      lastRaw = raw
      ctx.logger.error('vision-gateway: keeping the last good configuration after an invalid settings section')
      ctx.logger.error(error)
      return lastGood
    }
  }
  options()

  /**
   * The durable image-byte resolver. Optional on purpose: text-only routes
   * never need it, and image-bearing requests fail loud through the adapter
   * gate when no attachments plugin is mounted.
   */
  const resolveAttachments = () => ctx.get('attachments')

  const resolveApiKey = async (connection) => {
    const credentials = ctx.get('credentials')
    if (credentials === undefined) {
      throw new LlmError(
        `vision-gateway: no credentials service is mounted; cannot resolve credential reference "${connection.apiKeyEnv}"`,
        'MISSING_CREDENTIAL',
      )
    }
    const hit = await credentials.resolve(connection.apiKeyEnv)
    if (hit === undefined) {
      throw new LlmError(
        `vision-gateway: no API key stored for provider route "${PROVIDER}"; store ${connection.apiKeyEnv}`
        + ' through the credentials service (the web Models page writes it under the "Vision Gateway" provider)',
        'MISSING_CREDENTIAL',
      )
    }
    return assertUsableApiKey(hit.value, 'dsh-vision-gateway', connection.apiKeyEnv)
  }

  const adapter = new VisionGatewayAdapter({ options, resolveApiKey, resolveAttachments })
  ctx.llm.registerConfigurableProviders([
    { provider: PROVIDER, displayName: 'Vision Gateway', settingsNs: NS, settingsPath: [] },
  ])
  // Route effects bind to this apply fiber via the stable `ctx` reference,
  // even when a swap runs inside the scoped settings callback below.
  const registration = ctx.llm.registerAdapter([PROVIDER], adapter)
  let registeredPolicy = options().retryPolicy
  const ensureRegistrationFacts = () => {
    const policy = options().retryPolicy
    if (deepEqualJson(policy, registeredPolicy)) return
    // The registry captures the retry policy at registration, so it is the one
    // fact per-request resolution cannot refresh. `replace` re-reads it in one
    // synchronous registry section: disposing and re-registering instead would
    // publish an empty route set between the two, and an observer that reacted
    // to it would see this provider disappear and come back.
    registration.replace([PROVIDER])
    registeredPolicy = policy
  }

  installSettingsSection(ctx, NS, Config, config, {
    setSource: (source) => {
      current = source
    },
    onChange: ensureRegistrationFacts,
  })
}
