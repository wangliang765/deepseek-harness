# Agent Note: Per-model thinking levels in the model editor

Status: implemented

English | [中文](2026-08-24-pi-ai-model-thinking-level-editor.zh.md)

## Problem

[[2026-08-08-pi-ai-per-model-reasoning-declarations]] gave every custom-provider model a full reasoning capability — but only through hand-written `settings.yaml`: `reasoningEfforts` had no browser surface, and neither did a per-model default. A deployment that saved its catalog from the Models page could not reach the composer's effort picker at all, which read as "custom providers do not support thinking intensity" next to the official DeepSeek routes whose catalogs ship it.

The host schema also had no per-model default: the only default knob was the route-level `reasoning`, the exact altitude [[2026-08-08-pi-ai-per-model-reasoning-declarations]] documented as wrong (#1860 — one provider's models disagree about which levels they accept).

## Decision

**Host: an entry-scoped default level.** A `models` entry or `modelOverrides` value may name `reasoning`, the same value set as the route field. Resolution collects explicitly configured entries into a per-route `configuredReasoning` map — the same shape as `configuredMaxTokens`, for the same reason: a default is a deployment choice, not a capability inherited from the catalog. Precedence is request → model → route, mirroring how `compat` resolves model over route. Describing reports the level as `defaultEffort` only when the exact model supports it (the existing `describableReasoningLevel` contract), so a default left behind by an efforts edit degrades to no default instead of failing the catalog; the request path still refuses with `UNSUPPORTED_REASONING_EFFORT`.

**Client: one field group on the row.** `ReasoningEffortField` renders in `ModelListEditor`'s advanced disclosure beside `VisionToggle`: seven canonical-level checkboxes write the row's `reasoningEfforts` (a checked level keys to itself; `off` keys to the valueless send-nothing spelling), and a **default level** select offered only the checked levels writes the row's `reasoning`. Hand-written wire spellings survive until their level is unchecked; unchecking the last level removes the whole field, because resolution refuses an empty declaration; unchecking the default clears it in the same patch. The editor stays curated and structurally open — fields it does not show still survive a save.

## Alternatives considered

**A provider-scoped default control on the card.** Wrong altitude twice over: upstream's own card comment documents why (effort is a per-MODEL capability; one value must fit models that disagree), and it restates the #1860 failure mode where a route default some model cannot take fails those requests.

**A browser-grafting plugin** in the dsh-plugin-toggle mold. Rejected for the reasons [[2026-08-24-model-catalog-vision-toggle]] records: the slot system gives external plugins no hole inside another package's component, grafting anchors on fragile localized text, and direct writes race the editor's staged save.

**Leaving it to `settings.yaml`.** The motivating gap is discoverability: nothing on any page said the capability existed, and it surfaced only as a picker that never appeared.

## Consequences

Thinking intensity is now completable end to end from the Models page: declare levels, pick a default, and the composer's effort picker follows on the next load with no host changes beyond the schema extension. Stale defaults are silent by design — describing degrades, requesting refuses — so an edit to the level list can never strand a route. [[2026-08-12-pi-ai-route-default-input-modalities]]' "no configuration surface edits profile extras" stance is further narrowed: `input`, `reasoningEfforts`, and `reasoning` now all have curated editors, and [[2026-08-25-models-page-gateway-compat-switches]] curates the two thinking-related `compat` switches, leaving the rest of `compat`, `thinkingBudgets`, and `headers` as settings-document territory.
