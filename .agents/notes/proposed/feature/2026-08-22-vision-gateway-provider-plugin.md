# Agent Note: Vision gateway provider plugin for image-capable routes

English | [中文](2026-08-22-vision-gateway-provider-plugin.zh.md)

Status: proposed

## Problem

Every shipped LLM route refuses images end to end. The DeepSeek adapter declares `inputModalities: ['text']` unconditionally and rejects image blocks in its serializer; the pi-ai routes carry image input only when their catalog models declare it, but composing one requires a pi-ai profile. A deployment whose gateway serves OpenAI-compatible vision models over plain chat completions has no route to select, so `read_image` and the host upload preflight refuse on every session. The [web multimodal input note](../implemented/feature/2026-07-22-web-multimodal-image-input-and-durable-attachments.md) made model modality declaration authoritative and left provider composition as the extension point; no cheap way to exercise that point exists for generic gateways.

Adding an `inputModalities` field to the DeepSeek catalog alone would be dishonest: its serializer would still reject the images the gate would then admit into durable session history, bricking every later turn of those sessions.

## Proposal

Ship `dsh-vision-gateway`, a function plugin that registers a configurable provider `vision-gateway` through the public seams only (`LlmAdapter`, `registerAdapter`, `registerConfigurableProviders`, settings section). Its catalog models each declare accepted input modalities; `'image'` membership is what turns the harness's image paths on for sessions routed to that model. Image bytes resolve through the durable attachment service and ride requests as OpenAI `image_url` data URIs. No package under `packages/` changes; the plugin is deployment-composable today from `dsh-vision-gateway/` at the repository root and can graduate into `packages/llm/llm-openai-vision` when a release audience exists.

A working local implementation exists: `dsh-vision-gateway/` (adapter, multimodal serializer, SSE translator, connection resolver) with 45 passing vitest units covering modality plumbing, gates, wire encoding, and error mapping.

### Wire contract highlights

- Text-only messages stay string `content`; image-bearing user messages become part arrays (`text` parts before `image_url` parts).
- Tool-result images move to one trailing user message after the batch of `role: 'tool'` entries, because tool-role image parts are not portable across compatible endpoints.
- Uncatalogued model ids declare `['text']`; unknown capability never reads as vision.
- An image-bearing request against a text-only declared model fails `UNSUPPORTED_CONTENT` before any I/O, mirroring the pi-ai guard.
- No DeepSeek thinking fields are sent and assistant `reasoning_content` is not replayed; the gateway targets generic endpoints.

## Alternatives considered

**Add `inputModalities` to the DeepSeek catalog config.** Rejected: the transport behind that route is genuinely text-only today, so the declaration would lie while the serializer rejects admitted images — the exact silent-loss shape the [image-block removal note](../implemented/simplification/2026-07-04-drop-image-content-block.md) removed from the vocabulary.

**Extend llm-deepseek with full multimodal serialization.** The honest version of the field-level change, and the right move if DeepSeek's own endpoint ships vision. Larger blast radius (core package, wire tests, snapshot churn) for a capability generic gateways already expose; the plugin delivers the same user outcome without touching shipped packages.

**Compose a vision model through llm-pi-ai profiles.** Works today with zero code and remains the recommendation when a pi-ai profile fits. It loses where the deployment speaks bare OpenAI-compatible chat completions with custom catalog metadata, or when the operator wants the catalog and key handled by one small dedicated settings section rather than a profile.

## Acceptance criteria

- A session routed to a catalog model with `['text', 'image']` passes `read_image`'s route gate and the host upload preflight; routed to a `['text']` model or an uncatalogued id, both still refuse.
- Image-bearing requests serialize `image_url` data URIs resolved from the attachment service; tool-result images land in a trailing user message after their tool entries.
- Invalid configuration (missing baseURL, empty catalog, unknown modality members, missing `'text'`) fails loud at load; a bad live settings snapshot keeps the last good facts and logs once.
- The provider appears in the Models page directory with an editable settings section; endpoint/catalog/key changes reach the next request without restart, and an in-flight stream keeps its starting facts.

## Risks

- Tool-role image relocation changes message adjacency slightly relative to byte-inlined designs; strict validators that forbid a user message between two batches remain untested territory.
- Base64 images replay in every later request and inflate token and KV-cache cost; operators must size `contextWindow` honestly.
- The placeholder default endpoint loads cleanly but every request fails `TRANSPORT` until real connection facts are set; this trades boot safety for configure-after-install ergonomics.
