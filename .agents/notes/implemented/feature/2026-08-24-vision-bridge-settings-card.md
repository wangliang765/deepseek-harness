# Agent Note: Vision bridge settings card

Status: implemented

English | [中文](2026-08-24-vision-bridge-settings-card.zh.md)

## Problem

The `dsh-vision-bridge` delegation tool's analysis backend — `backendProvider`, `backendModel`, and the baseline `prompt` — lived in a settings namespace with no browser surface: the Plugins page's configurable tab dispatches cards only for namespaces a plugin claims, and the tool shipped no browser half. Changing the backend meant hand-editing `settings.yaml`.

## Decision

`@deepseek-ai/dsh-client-ui-vision-bridge` contributes one card to the Plugins page's configurable tab under the key `dsh-vision-bridge` — a slot contract that explicitly welcomes out-of-repo contributors: register the Host-served namespace and a card claiming it, and the tab pairs the two without learning what the namespace means. Three text fields — backend route, vision model, baseline prompt — stage per keystroke and commit on blur through the bound settings scope; clearing a field unsets it so the section falls back to the composition layer's values.

The card ships as a static web-app bundle row rather than a dynamic client package inside the root-local tool plugin directory: static composition keeps the build inside the repository's standard aggregates, and the tab's served∩claimed intersection rule guarantees deployments without the tool render nothing — no dead card when the plugin is absent.

## Alternatives considered

**A dynamic client package inside the root-local plugin directory.** Rejected: it would move bundling outside the standard package skeleton (aggregates, coverage gate, publication checks) to hand-roll a module-table entry, trading every repository guarantee for one fewer patch line.

**A third curated editor in `ui-settings-models`.** Wrong surface — the delegation tool is not a model provider; its home is the plugins area beside the other host-plane configuration cards.

**Continuing with hand-edited `settings.yaml`.** The original gap was discoverability itself: no surface stated which route the tool currently used, or that it could be changed at all.

## Consequences

Backend selection is now completable on the Plugins page: staged edits, revision-fenced writes, and the next `analyze_image` call picks them up hot. The tab's intersection rule keeps deployments without the tool clean, and the card's field set mirrors exactly what the tool reads — everything else remains `settings.yaml`'s territory.
