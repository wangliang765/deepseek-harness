# Agent Note: Hot enable/disable for the plugin list

Status: implemented

English | [中文](2026-08-18-plugin-list-hot-toggle.zh.md)

## Problem

The Web Settings **Plugin list** tab showed each Loader entry's enablement as a read-only tag. Changing it meant editing the profile's `cordis.patch.yml` by hand and restarting, even though the Cordis Loader already exposes a first-class hot-reload primitive — `Entry.update({ disabled })` — that disposes or remounts one entry's fiber without touching its neighbors. The deployment also had no way to guard the entries whose removal would break the very surface performing the toggle.

## Decision

The plugin-inventory gateway grows from a projection into the toggle authority, and each decision persists as a managed composition layer.

**`pluginInventory.setEnabled(entryId, enabled)` applies the transition immediately.** The Remote finds the named non-group Loader entry, refuses unknown ids (`PLUGIN_ENTRY_NOT_FOUND`) and protected entries (`PLUGIN_PROTECTED`), and otherwise calls `Entry.update({ disabled: true })` to disable or `Entry.update({ disabled: null })` to enable — `null` deletes the key, so re-enabling re-imports and restarts the plugin with its composed config intact. A request matching the current enablement skips the Loader call. Loader rejections are wrapped as `PLUGIN_TOGGLE_FAILED`; the runtime transition is the commit point, and the document write that follows reports failure rather than rolling back the running state.

**Protection is validated `Config`, owned by the surface.** `PluginInventoryGateway.Config.protected` lists the row ids or full entry ids the Remote refuses; matching accepts either form because an entry composed under an include carrier carries a tree prefix (`include:webserver`) while patches target the bare row id. The web-app bundle row protects the ten plugins the Web surface needs to serve the settings UI: `webserver`, `web-startup`, `web-runtime`, `api-gateway`, `connection`, `api-remotes`, `modules`, `client-runtime`, `cordis-host-runner`, `cordis-client-runner`. A deployment widens or narrows the list through its own patch layer.

**The decision persists as `plugin-toggles.json`, machine-written beside the profile root config.** The document maps row ids to explicit enablement booleans and is rewritten after each successful toggle; an unreadable document is treated as empty, so a corrupt file cannot strand the gateway, and the next successful toggle rewrites it.

**Boot composes toggles as their own patch layer.** `loadTogglesPatches` in app-boot reads the document into id-targeted `disabled` patches applied after the profile's `cordis.patch.yml` and before the home-level patch file and `--patch` overlays, so recorded toggles outrank the profile patch layer while an explicit user override still wins. Live user-patch recomposition re-reads the same layer, and `--dump-config` renders it. A missing or unreadable document contributes nothing and warns at most once; it must never lock out boot.

**The Plugin list tab renders one switch per entry.** A toggle calls `setEnabled` through the existing Remote assembly, patches the mounted snapshot in place on success, and on failure shows the generic failure state whose retry refetches the list. Protected entries show a localized tag and a disabled switch.

## Alternatives considered

**A settings namespace for enablement.** The [web plugin configuration seam](2026-08-10-web-plugin-configuration.md) edits plugin `config` values; `disabled` is Loader entry metadata that decides whether the plugin mounts at all. A namespace is registered by the plugin's own fiber, which a disabled entry has lost — the plugin cannot own the switch that removes it. Entry state also spans the whole Loader tree, while a namespace is one plugin's document.

**Writing the user's `cordis.patch.yml` directly.** The user layer is user-owned: fail-loud parsing (an empty file throws), HMR recomposition, and whole-config replacement semantics all assume a human author. Machine edits would fight every one of them, and the toggle would sit above an explicit home override only by corrupting the layer order. A separate managed document keeps ownership clean and composes below user overrides by construction.

**Watching `plugin-toggles.json` at runtime.** The gateway already owns the live truth through `Entry.update`; a file watcher would make the document a second lifecycle authority and race the very toggle that wrote it. Manual edits apply at the next boot or user-patch recomposition, which is when composition layers legitimately take effect.

**Deleting the row instead of disabling it.** Disabling keeps the row's identity, config, and position, so re-enabling restores exactly what the deployment composed. Deletion would require re-inserting the original row, which the gateway cannot reconstruct for entries a bundle's `insert` introduced.

## Consequences

A Web Settings user disables or re-enables any unprotected plugin with one switch; the change takes effect immediately, survives restarts, and `--dump-config` shows the toggles layer that carries it.

The wire error codes (`PLUGIN_PROTECTED` and siblings) reach the browser as ordinary carrier failures: the message propagates, but the api-proxy layer does not map the codes into a typed client error, so the tab reports one generic failure state for all of them.

The toggles layer is one more composition source: an entry whose toggle and home override disagree resolves to the override, because the user's explicit file outranks the managed document by layer order, not by timestamp.

## Testing

Gateway specs pin the disable/re-enable roundtrip, idempotence, protected and unknown refusals, persistence keyed by row id, and the error type. App-boot specs pin `loadTogglesPatches`: an absent file, projection into `disabled` patches, non-boolean skipping, and the unreadable-document warning. Component specs pin the switch roundtrip, the protected tag and disabled control, and the failure retry that refetches the list. Assembled-browser verification rides the web e2e lane and the PR's recorded GIF.
