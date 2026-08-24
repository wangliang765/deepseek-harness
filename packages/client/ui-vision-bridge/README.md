# @deepseek-ai/dsh-client-ui-vision-bridge

English | [中文](README.zh.md)

Settings card for the `dsh-vision-bridge` delegation tool: the Plugins settings page renders one card under the tool's own settings namespace (`dsh-vision-bridge`) where a deployment picks which registered route and model `analyze_image` uses as its vision backend, plus the baseline question a call without a specific one receives.

The card claims the `settings.plugin.item` slot key `dsh-vision-bridge` and is dispatched only when the Host serves that namespace — composing the tool plugin is what makes the card appear, and dropping it leaves no trace. Fields stage per keystroke and commit on blur through the bound settings scope, whose writes are revision-fenced; clearing a field removes it so the section falls back to the composition layer's values.

## Model Experience

None, as the section renders a browser configuration UI; nothing here reaches a model request.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **The card edits only the three flat strings** — `backendProvider`, `backendModel`, and `prompt`. The delegation tool itself validates that the chosen backend declares image input at call time; a mis-typed route or model id surfaces as an `analyze_image` error naming the backend, not as a form refusal.
