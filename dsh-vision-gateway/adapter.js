/**
 * `VisionGatewayAdapter`: fetch + SSE against any OpenAI-compatible
 * chat-completions endpoint, emitting harness StreamChunks. Unlike the
 * text-only DeepSeek route, catalog models here DECLARE their accepted input
 * modalities, so vision models make `read_image` and host image uploads pass
 * while text-only models keep the negative declaration. Uncatalogued model
 * ids stay text-only: "unknown" would let the host persist images this
 * transport could not carry. The adapter is transport-only — connection facts
 * arrive through a thunk resolved once per operation and the bearer token
 * through a per-request resolver, so the registering plugin owns validation,
 * layering, and credential policy.
 *
 * @module dsh-vision-gateway/adapter
 */

import {
  attributionHeaders,
  contentHasImage,
  CONTEXT_WINDOW_EXCEEDED_CODE,
  isContextWindowExceededError,
  isQuotaExceededError,
  LlmAdapter,
  LlmError,
  ProviderRequestId,
  QUOTA_EXCEEDED_CODE,
} from '@deepseek-ai/dsh-llm'
import { idleWatchdog, timeoutOf } from '@deepseek-ai/dsh-timeout'
import { modelInfo } from './connection.js'
import { serializeRequest } from './serialize.js'
import { parseSse } from './sse.js'
import { translate } from './translate.js'

const STREAM_IDLE_TIMEOUT_CODE = 'LLM_STREAM_IDLE_TIMEOUT'

/**
 * Map an HTTP status to a stable LlmError code.
 * @param {number} status - status of a non-2xx provider response.
 * @param {{message?: string, type?: string, code?: string}} [error] - parsed provider error body, when available.
 * @returns {string} the normalized harness error code.
 */
function httpErrorCode(status, error) {
  if (status === 401 || status === 403) return 'AUTH'
  const detail = [error?.code, error?.type, error?.message].filter(Boolean).join(' ')
  if (isQuotaExceededError(detail)) return QUOTA_EXCEEDED_CODE
  if (status === 429) return 'RATE_LIMIT'
  if (status === 400) {
    if (isContextWindowExceededError(detail)) return CONTEXT_WINDOW_EXCEEDED_CODE
    return 'INVALID_REQUEST'
  }
  if (status >= 500) return 'SERVER'
  return `HTTP_${status}`
}

/**
 * @param {string | null} value - raw `retry-after` header value.
 * @returns {number | undefined} delay in milliseconds when parseable and in the future.
 */
function providerRetryAfterMs(value) {
  if (value === null) return undefined
  if (/^\d+$/.test(value)) {
    const delay = Number(value) * 1_000
    return Number.isFinite(delay) && delay > 0 ? delay : undefined
  }
  const delay = Date.parse(value) - Date.now()
  return Number.isFinite(delay) && delay > 0 ? delay : undefined
}

/**
 * @param {Headers} headers - non-2xx response headers.
 * @returns {string | undefined} the provider request id when present.
 */
function requestId(headers) {
  const value = headers.get('x-request-id')
  return value === null || value.length === 0 ? undefined : ProviderRequestId(value)
}

/**
 * Constructor options for {@link VisionGatewayAdapter}: the operation-local
 * resolution hooks the plugin owns.
 * @typedef {{
 *   options: () => import('./connection.js').ConnectionFacts,
 *   resolveApiKey: (connection: import('./connection.js').ConnectionFacts) => Promise<string>,
 *   resolveAttachments: () => import('@deepseek-ai/dsh-attachment').AttachmentStore | undefined
 * }} VisionGatewayAdapterConfig
 */
export class VisionGatewayAdapter extends LlmAdapter {
  /** @param {VisionGatewayAdapterConfig} config - resolution hooks owned by the registering plugin. */
  constructor(config) {
    super()
    this.config = config
  }

  /** @override */
  providerInfo(provider) {
    return { id: provider, name: 'Vision Gateway' }
  }

  /** @override */
  providerRetryPolicy() {
    return this.config.options().retryPolicy
  }

  /** @override */
  listModels(provider) {
    return Promise.resolve(this.config.options().models.map(model => modelInfo(provider, model)))
  }

  /** @override */
  resolveModel(provider, model, _signal) {
    const connection = this.config.options()
    const configured = connection.models.find(entry => entry.id === model)
    return Promise.resolve({
      // The uncatalogued fallback declares the same negative image capability
      // as the text-only routes: unknown must never read as vision-capable,
      // or the host would accept images this transport cannot carry.
      ...(configured === undefined
        ? { provider, id: model, name: model, inputModalities: ['text'] }
        : modelInfo(provider, configured)),
      context: { contextWindow: configured?.contextWindow ?? connection.defaultContextWindow },
      defaultMaxTokens: configured?.maxTokens ?? connection.maxTokens,
    })
  }

  /** @override */
  async *stream(options) {
    // One resolution per stream call: connection facts and the credential
    // freeze here and hold for this whole request, so an in-flight stream
    // never observes a configuration change and the next call re-resolves.
    const connection = this.config.options()

    // Every gate runs before any I/O so a refusal never leaks a partial
    // request. Image-bearing requests require BOTH an explicit image
    // declaration on the routed model and a mounted attachment service to
    // resolve the durable bytes from.
    const containsImage = options.messages.some(message => contentHasImage(message.content))
    let attachments
    if (containsImage) {
      const info = await this.resolveModel(options.provider, options.model)
      if (info.inputModalities === undefined || !info.inputModalities.includes('image')) {
        throw new LlmError(
          `vision-gateway model "${options.model}" does not declare image input; add `
          + `"inputModalities": ["text", "image"] for it in the gateway catalog settings`,
          'UNSUPPORTED_CONTENT',
        )
      }
      attachments = this.config.resolveAttachments()
      if (attachments === undefined) {
        throw new LlmError('vision-gateway image input requires the durable attachment service', 'UNSUPPORTED_CONTENT')
      }
    }

    const apiKey = await this.config.resolveApiKey(connection)
    const consumer = new AbortController()
    const upstream = options.signal === undefined
      ? consumer.signal
      : AbortSignal.any([options.signal, consumer.signal])
    const watchdog = idleWatchdog(upstream, connection.streamIdleTimeoutMs, STREAM_IDLE_TIMEOUT_CODE)
    const iterator = this.request(
      options,
      watchdog.signal,
      connection,
      apiKey,
      attachments,
      () => { watchdog.pulse() },
    )[Symbol.asyncIterator]()
    let exhausted = false
    try {
      while (true) {
        const result = await watchdog.next(iterator)
        if (result.done) {
          exhausted = true
          return
        }
        yield result.value
      }
    } catch (error) {
      if (timeoutOf(watchdog.signal, STREAM_IDLE_TIMEOUT_CODE) !== undefined) {
        throw new LlmError(
          `vision-gateway stream idle timeout after ${connection.streamIdleTimeoutMs}ms`,
          'TIMEOUT',
          { cause: error },
        )
      }
      if (options.signal?.aborted) {
        throw new LlmError('vision-gateway request aborted by caller', 'ABORTED', { cause: error })
      }
      if (error instanceof LlmError) throw error
      throw new LlmError(`vision-gateway stream from ${connection.baseURL} failed`, 'TRANSPORT', { cause: error })
    } finally {
      consumer.abort('vision-gateway stream consumer stopped')
      watchdog[Symbol.dispose]()
      if (!exhausted && iterator.return !== undefined) {
        try {
          await iterator.return()
        } catch (_abortedTransportTeardown) {
          // The consumer controller already owns termination; a return-time abort cannot add a second outcome.
        }
      }
    }
  }

  /**
   * Issue one chat-completions request and translate its SSE stream.
   * @param {import('@deepseek-ai/dsh-llm').GenerateOptions} options
   * @param {AbortSignal} signal - merged caller + watchdog signal for this attempt.
   * @param {import('./connection.js').ConnectionFacts} connection - frozen connection facts of this request.
   * @param {string} apiKey - bearer token resolved from the same facts generation.
   * @param {import('@deepseek-ai/dsh-attachment').AttachmentStore | undefined} attachments - set only for image-bearing requests.
   * @param {() => void} onComment - transport-activity pulse for the idle watchdog.
   * @returns {AsyncIterable<import('@deepseek-ai/dsh-llm').StreamChunk>}
   */
  async *request(options, signal, connection, apiKey, attachments, onComment) {
    // Prepared outside the fetch try so the TRANSPORT label below covers
    // exactly the transport boundary, never a serialization failure.
    const payload = JSON.stringify(await serializeRequest(options, attachments))
    const headers = {
      'authorization': `Bearer ${apiKey}`,
      'content-type': 'application/json',
      'accept': 'text/event-stream',
      ...attributionHeaders(),
      ...(options.sessionId !== undefined
        ? { 'x-dsh-vision-gateway-session-id': String(options.sessionId) }
        : {}),
    }

    let response
    try {
      response = await fetch(`${connection.baseURL}/chat/completions`, {
        method: 'POST',
        headers,
        body: payload,
        signal,
      })
    } catch (error) {
      // The outer stream distinguishes caller cancellation and watchdog expiry.
      if (signal.aborted) throw error
      // fetch wraps every transport failure (DNS, refused connection, TLS,
      // proxy) in a bare `TypeError: fetch failed` whose actionable detail
      // lives on `cause`. Wrapping with the endpoint and chaining the cause
      // lets `errorChain` render the full diagnosis at every reporting boundary.
      throw new LlmError(
        `vision-gateway request to ${connection.baseURL} failed`,
        'TRANSPORT',
        { cause: error },
      )
    }

    if (!response.ok) {
      let message = `vision-gateway error (HTTP ${response.status})`
      let providerError
      try {
        const parsed = await response.json()
        providerError = parsed.error
        if (providerError?.message) message = providerError.message
      } catch {
        // Only swallow error-body parsing: the HTTP status still identifies the
        // failure, so malformed gateway JSON must not mask it.
      }
      const delay = providerRetryAfterMs(response.headers.get('retry-after'))
      const id = requestId(response.headers)
      throw new LlmError(message, httpErrorCode(response.status, providerError), {
        status: response.status,
        ...(delay === undefined ? {} : { providerRetryAfterMs: delay }),
        ...(id === undefined ? {} : { requestId: id }),
      })
    }
    if (!response.body) {
      throw new LlmError('vision-gateway returned no response body', 'EMPTY_RESPONSE')
    }

    yield* translate(parseSse(response.body, onComment))
  }
}
