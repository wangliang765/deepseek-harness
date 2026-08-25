# Agent Note: Gateway compatibility switches on the Models page

Status: implemented

English | [中文](2026-08-25-models-page-gateway-compat-switches.zh.md)

## Problem

[[2026-08-24-pi-ai-model-thinking-level-editor]] made declaring per-model thinking levels a checkbox away — and the first deployment that did so against an OpenAI-compatible gateway failed every subsequent request with `400: developer is not one of ['system', 'assistant', 'user', 'tool', 'function']`. The chain: declared levels materialize the model as reasoning-capable, pi-ai's openai-completions adapter answers an unrecognized baseURL as though it were OpenAI itself (`supportsDeveloperRole` defaults true), so the system prompt went out as role `developer`, which the gateway's role validator rejects. The fix existed all along — `compat.supportsDeveloperRole: false`, plus `compat.supportsReasoningEffort: false` for the effort field — but both lived only in `settings.yaml`, discoverable from the error text alone.

## Decision

**Surface exactly the two thinking-related switches, as disabling overrides.** The pi-ai editor fold and the creation card render one checkbox each for `supportsDeveloperRole` and `supportsReasoningEffort`; checked stores `false`, unchecked deletes the key (an emptied `compat` dict is dropped whole, since absence and emptiness state the same request). The page never offers the affirmative claim: for endpoints pi-ai recognizes, detection already answers correctly, and a hand-checked "yes" would only restate it. Applicability mirrors llm-pi-ai's own gate table — the role switch on completions and the three Responses protocols, the effort switch on completions alone, and on a route naming no protocol (a catalog route) only the role switch, whose readers are the OpenAI-family models. Both cards derive visibility from the protocol currently chosen, so switching protocol away can never write a field the adapter would skip.

Editor writes stay path ops: `compat` travels as one set when anything inside changes and one unset when the last override is withdrawn, matching how the `models` array already moves. A stored hand-written `true` renders unchecked rather than masquerading as this page's checked state.

## Alternatives considered

**Exposing the full compat table.** Twenty fields of wire vocabulary (`thinkingFormat`, `maxTokensField`, cache conventions) belong to operators reading provider docs, not to a settings page; curating them all would restate llm-pi-ai's schema in browser copy with nothing to disambiguate. The two surfaced switches are precisely the ones declaring thinking levels can activate.

**Changing the detection default for unknown gateways to `false`.** Rejected at the documented altitude: [[2026-08-18-pi-ai-wire-compat-surface]] settled that these switches must be statable because nothing can infer them; silently flipping the default would trade one wrong guess (OpenAI-shaped) for another (non-developer-shaped) and break real OpenAI-shaped proxies that prefer the role.

**Docs only.** The failure names no field — a 400 about message roles does not point at `compat.supportsDeveloperRole` — so documentation alone leaves the discovery cost where it was.

## Consequences

The gateway interaction is now handled where it is discovered: declare levels, hit the rejecting gateway, check the named switch, Apply — no yaml round trip. The stale-fact sentences in [[2026-08-24-pi-ai-model-thinking-level-editor]] and [[2026-08-12-pi-ai-route-default-input-modalities]] ("leaving `compat` ... as settings-document territory") were corrected in place; the remaining compat fields, `thinkingBudgets`, and `headers` stay hand-written.
