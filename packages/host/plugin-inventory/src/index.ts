/**
 * Remote projection and hot enable/disable control of the current Cordis
 * Loader plugin entries.
 *
 * `list` reads the Loader on every call. `setEnabled` wraps the Loader's
 * first-class hot-reload primitive (`Entry.update({ disabled })`) behind a
 * validated, protected-guarded Remote so trusted clients can toggle entries,
 * and persists each decision to a managed toggles document that the profile
 * boot composes as a patch layer, so toggles survive restarts.
 * @module @deepseek-ai/dsh-host-plugin-inventory
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context, FiberState } from '@deepseek-ai/cordis'
import type { Entry } from '@deepseek-ai/cordis-plugin-loader'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import { TypertRemoteService, Remote } from '@deepseek-ai/dsh-typert-protocol'
import z from '@deepseek-ai/schemastery'
// Typert-generated ./typert and ./remote artifacts import Zod at runtime.
import type {} from 'zod'
import type {
  PluginEntryId,
  PluginFiberPhase,
  PluginInventoryEntry,
  PluginInventoryErrorCode,
  PluginInventorySnapshot,
} from './types.ts'

export type * from './types.ts'

/** Managed toggles document written beside the profile root config. */
export const PLUGIN_TOGGLES_FILENAME = 'plugin-toggles.json'

/** Gateway configuration. */
export interface PluginInventoryConfig {
  /**
   * Row ids (or full entry ids) the setEnabled Remote refuses to toggle. A
   * profile tree composes under an include carrier, so full entry ids grow a
   * tree prefix (such as `include:webserver`); matching accepts either form.
   */
  protected: string[]
}

/** Error returned by the plugin inventory mutation boundary. */
export class PluginInventoryError extends Error {
  /** Stable machine-routable classification; route on this, never by parsing `message`. */
  readonly code: PluginInventoryErrorCode

  /**
   * @param message - human-readable rejection reason.
   * @param code - stable machine-routable classification.
   */
  constructor(message: string, code: PluginInventoryErrorCode) {
    super(message)
    this.code = code
    this.name = 'PluginInventoryError'
  }
}

/** Brand an existing Loader-tree entry id at the owning boundary. */
function pluginEntryId(value: string): PluginEntryId {
  return value as PluginEntryId
}

/** Runtime mirror: FiberState is a cross-package const enum. */
const FIBER_STATE = {
  PENDING: 0 as FiberState.PENDING,
  LOADING: 1 as FiberState.LOADING,
  ACTIVE: 2 as FiberState.ACTIVE,
  FAILED: 3 as FiberState.FAILED,
  DISPOSED: 4 as FiberState.DISPOSED,
  UNLOADING: 5 as FiberState.UNLOADING,
} as const

/** Complete public projection of Cordis Fiber states. */
const FIBER_PHASE = {
  [FIBER_STATE.PENDING]: 'pending',
  [FIBER_STATE.LOADING]: 'loading',
  [FIBER_STATE.ACTIVE]: 'active',
  [FIBER_STATE.FAILED]: 'failed',
  [FIBER_STATE.DISPOSED]: null,
  [FIBER_STATE.UNLOADING]: 'unloading',
} as const satisfies Record<FiberState, PluginFiberPhase>

/** Shape of the managed toggles document on disk. */
interface TogglesDocument {
  /** Row id → explicit enablement the user chose (true = enabled). */
  entries: Record<string, boolean>
}

/** Remote service exposing Loader entry state plus hot enable/disable control. */
export class PluginInventoryGateway extends TypertRemoteService {
  static inject = ['loader']

  static Config = z.object({
    protected: z.array(z.string()).default([]),
  })

  constructor(ctx: Context, private config: PluginInventoryConfig = { protected: [] }) {
    super(ctx, 'pluginInventory')
  }

  /** Absolute toggles-document path, or undefined when no profile dir anchors the tree. */
  private get togglesPath(): string | undefined {
    const baseUrl = this.ctx.baseUrl
    if (typeof baseUrl !== 'string' || baseUrl === '') return undefined
    try {
      return join(fileURLToPath(baseUrl), PLUGIN_TOGGLES_FILENAME)
    } catch {
      // A non-file baseUrl (an in-memory composition) has no profile directory.
      return undefined
    }
  }

  private readToggles(): TogglesDocument {
    const path = this.togglesPath
    if (path === undefined) return { entries: {} }
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<TogglesDocument>
      const entries = parsed.entries
      if (entries === null || typeof entries !== 'object' || Array.isArray(entries)) return { entries: {} }
      const clean: Record<string, boolean> = {}
      for (const [id, enabled] of Object.entries(entries)) {
        if (typeof id === 'string' && typeof enabled === 'boolean') clean[id] = enabled
      }
      return { entries: clean }
    } catch {
      // Absent (first toggle) or unreadable: start from an empty document. A
      // corrupt file must not strand the running gateway; the next successful
      // toggle rewrites it.
      return { entries: {} }
    }
  }

  private writeToggles(document: TogglesDocument): void {
    const path = this.togglesPath
    if (path === undefined) return
    writeFileSync(path, JSON.stringify(document, null, 2) + '\n')
  }

  private isProtected(entry: Entry): boolean {
    return this.config.protected.some(id => id === entry.id || id === entry.options.id)
  }

  private project(entry: Entry): PluginInventoryEntry {
    return {
      entryId: pluginEntryId(entry.id),
      moduleName: entry.options.name,
      enabled: !entry.disabled,
      fiberPhase: entry.fiber === undefined ? null : FIBER_PHASE[entry.fiber.state],
      protected: this.isProtected(entry),
    }
  }

  /**
   * Read the Loader directly on every call. Cordis's internal plugin/status
   * events already maintain Entry.fiber and Fiber.state, so a second cache
   * would only add another lifecycle truth to keep synchronized.
   * @returns Current non-group Loader entries in Loader order.
   */
  @Remote('list')
  list(): PluginInventorySnapshot {
    const entries: PluginInventoryEntry[] = []
    for (const entry of this.ctx.loader.entries()) {
      if (entry.options.group) continue
      entries.push(this.project(entry))
    }
    return { entries }
  }

  /**
   * Hot enable or disable one Loader entry and persist the decision.
   *
   * Applies the transition immediately through the Loader's `Entry.update`
   * primitive, then records it in the managed toggles document so the profile
   * boot recomposes the same state on the next start. The runtime state is the
   * truth: persistence is written after the update commits, and a write
   * failure is reported rather than rolled back.
   * @param entryId - the Loader entry to toggle.
   * @param enabled - the target enablement.
   * @returns the entry's post-toggle projection.
   * @throws {@link PluginInventoryError} `PLUGIN_ENTRY_NOT_FOUND` when entryId
   * names no current non-group entry, `PLUGIN_PROTECTED` when the deployment
   * refuses the entry, `PLUGIN_TOGGLE_FAILED` when the Loader rejects the
   * transition.
   */
  @Remote('setEnabled')
  async setEnabled(entryId: PluginEntryId, enabled: boolean): Promise<PluginInventoryEntry> {
    let target: Entry | undefined
    for (const entry of this.ctx.loader.entries()) {
      if (entry.id === entryId) {
        target = entry
        break
      }
    }
    if (target === undefined || target.options.group) {
      throw new PluginInventoryError(`unknown plugin entry "${entryId}"`, 'PLUGIN_ENTRY_NOT_FOUND')
    }
    if (this.isProtected(target)) {
      throw new PluginInventoryError(
        `"${entryId}" is protected: disabling it would break this surface; edit the pluginInventory protected config to allow it`,
        'PLUGIN_PROTECTED',
      )
    }
    if (!target.disabled !== enabled) {
      try {
        await target.update({ disabled: enabled ? null : true })
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        throw new PluginInventoryError(
          `failed to ${enabled ? 'enable' : 'disable'} "${entryId}": ${detail}`,
          'PLUGIN_TOGGLE_FAILED',
        )
      }
    }
    // Persist after the runtime commit. The document keys by the row id the
    // boot patch layer targets, falling back to the full entry id for rows the
    // carrier exposes only by their prefixed identity.
    const document = this.readToggles()
    document.entries[target.options.id ?? target.id] = enabled
    this.writeToggles(document)
    return this.project(target)
  }
}

export default PluginInventoryGateway
