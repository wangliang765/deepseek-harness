# Agent Note: Model catalog vision toggle

English | [中文](2026-08-24-model-catalog-vision-toggle.zh.md)

Status: implemented

## Problem

Upstream shipped per-model input-modality declarations for both provider families — `inputModalities` on the DeepSeek direct catalog, `input` plus a route-level `defaultInput` on pi-ai profiles — and every image path (`read_image`, the host upload preflight) gates on that declaration. But both catalog editors wrote only id, display name, and two capacity fields: a deployment that saved a custom catalog had no way to declare vision, and entries copied from the defaults lost their declaration silently. After the 0.1.1 upgrade, this profile's stored section carried `deepseek-v4-flash-vision-exp` without a modality field, and `read_image` kept refusing until the line was hand-added to `settings.yaml`.

## Decision

One shared `VisionToggle` renders in both editors' advanced disclosure — `DeepSeekModelsEditor` writes `inputModalities`, `ModelListEditor` (every custom pi-ai profile) writes `input`. Checking stores `['text', 'image']`; unchecking removes the field so the row falls back to its adapter default. The toggle flows through each card's existing draft-and-save channel; no new write path exists.

## Alternatives considered

**A browser-grafting plugin in the dsh-plugin-toggle mold** — an injected script appending checkboxes to the rendered rows, talking to new host routes over the settings service. Rejected as the long-term shape: the slot system gives external plugins no hole inside another package's component, so grafting could only anchor on localized `aria-label` text (upstream copy changes break it) and would race the editor's staged save — a later card save rewrites the direct write from the snapshot taken when the card opened.

**Leaving it to hand-editing `settings.yaml`.** Workable, but the motivating failure is invisible there: the model shows up in selectors with no marker that its declaration is missing, and surfaces only as refusals once images are involved.

## Consequences

Vision declaration is now completable on the page that owns the rest of the row, uniformly across the official route and every custom provider. The structurally-open drafts keep modality values written by other tools alive through later edits. The anchor fragility and staged-save race do not exist here, because the control is part of the component's own state flow.
