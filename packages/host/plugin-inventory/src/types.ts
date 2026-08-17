import type { Branded } from '@deepseek-ai/dsh-brand'

/** Stable Loader-tree identity of one configured plugin entry. */
export type PluginEntryId = Branded<'PluginEntryId'>

/** Lifecycle state of an entry's root Fiber, or null when it has no live root Fiber. */
export type PluginFiberPhase =
  | 'pending'
  | 'loading'
  | 'active'
  | 'failed'
  | 'unloading'
  | null

/** One non-group Loader entry exposed to trusted clients. */
export interface PluginInventoryEntry {
  readonly entryId: PluginEntryId
  /** Exact module specifier imported by the Loader entry. */
  readonly moduleName: string
  /** Effective Loader enablement, including disabled ancestor groups. */
  readonly enabled: boolean
  readonly fiberPhase: PluginFiberPhase
  /** True when the deployment refuses to toggle this entry (see `Config.protected`). */
  readonly protected: boolean
}

/** Point-in-time inventory returned by the plugin inventory Remote. */
export interface PluginInventorySnapshot {
  readonly entries: readonly PluginInventoryEntry[]
}

/** Machine-routable classifications of a rejected {@link PluginInventoryGateway.setEnabled} call. */
export type PluginInventoryErrorCode =
  /** The entryId does not name a current non-group Loader entry. */
  | 'PLUGIN_ENTRY_NOT_FOUND'
  /** The deployment protects the entry from toggling. */
  | 'PLUGIN_PROTECTED'
  /** The Loader rejected the enable/disable transition. */
  | 'PLUGIN_TOGGLE_FAILED'
