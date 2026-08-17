# @deepseek-ai/dsh-host-plugin-inventory

English | [中文](README.zh.md)

Host projection and hot enable/disable control of the current Cordis Loader tree. `PluginInventoryGateway` registers the `pluginInventory` service and publishes two generated direct Remotes, `pluginInventory/list` and `pluginInventory/setEnabled`.

`list` reads `ctx.loader.entries()` directly on every call, skips structural group rows, and returns the remaining entries in Loader order with their Loader entry id, module specifier, effective enablement, current root Fiber phase, and whether the deployment protects the entry from toggling. The phase is `pending`, `loading`, `active`, `failed`, or `unloading`; it is `null` when the entry has no live root Fiber. The snapshot is point-in-time: Loader remains the sole lifecycle authority, and this package owns no cache, history, provenance model, or event stream.

`setEnabled` applies one entry's enablement immediately through the Loader's hot-reload primitive (`Entry.update({ disabled })`), then records the decision in the managed toggles document `plugin-toggles.json`, written beside the profile root config (`ctx.baseUrl`) and keyed by the row id the boot patch layer targets (falling back to the full entry id). The runtime transition is the commit point: the document is rewritten after the update succeeds, and a write failure is reported without rolling back the running state. An unreadable document is treated as empty, so a corrupt file cannot strand the gateway; the next successful toggle rewrites it. A request matching the current enablement skips the Loader call and only persists.

`Config.protected` lists row ids or full entry ids that `setEnabled` refuses to toggle; a profile tree composes under an include carrier, so full entry ids grow a tree prefix (such as `include:webserver`), and matching accepts either form. The web-app bundle protects the plugins its Web surface needs to serve the settings UI. Rejections throw `PluginInventoryError` with a stable code: `PLUGIN_ENTRY_NOT_FOUND`, `PLUGIN_PROTECTED`, or `PLUGIN_TOGGLE_FAILED`.

At boot, [`app-boot`](../../boot/app-boot/README.md) reads the toggles document and composes it as a patch layer after the profile's `cordis.patch.yml` and before the home-level patch file, so recorded toggles survive restarts while an explicit home override still wins.

The public payload types live under `./types`, and Typert generates the Host and Client Remote artifacts exposed by `./typert` and `./remote`. The service is Remote-only and declares no same-process Cordis `Context` merge; client packages consume it through the explicit [`api-remotes`](../../api/remotes/README.md) assembly rather than importing the Host implementation.

## Model Experience

None: this Host-only inventory registers no prompt, tool, message, or provider request.

#### KV Cache effect

None; this package never assembles model input.

## Known Limitations and Deferred Work

- **Point-in-time state only** — the result contains no durable failure history or subscription; a missing root Fiber is reported as `null`, regardless of why no live root exists.
- **No provenance** — the service does not identify which bundle, profile, or override introduced an entry.
- **Boot-time toggle application** — the gateway does not watch `plugin-toggles.json`; manual edits take effect at the next boot or user-patch recomposition.
