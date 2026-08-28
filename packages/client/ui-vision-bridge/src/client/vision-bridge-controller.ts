/**
 * The vision-bridge card's state over the `dsh-vision-bridge` settings
 * namespace: three string fields whose effective value falls back to the
 * composition layer and whose override presence is what the checkbox-free
 * form writes through the scope's own revision-fenced set/unset.
 *
 * @module dsh-client-ui-vision-bridge/vision-bridge-controller
 */

import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SettingsScope } from '@deepseek-ai/dsh-client-ui-settings/client'

/** Namespace of the delegation tool's settings section. */
export const VISION_BRIDGE_NS = 'dsh-vision-bridge'

/** The delegation backend fields this card edits. */
export interface VisionBridgeSettings {
  /** Registered provider route of the analysis backend. */
  backendProvider?: string
  /** Vision-capable model id on that route. */
  backendModel?: string
  /** Baseline question used when a call carries no specific one. */
  prompt?: string
}

/** One editable row: its effective text and whether the user layer owns it. */
export interface VisionBridgeFieldState {
  /** Effective text; empty means the composition default applies. */
  value: string
  /** Whether the user layer stores this field at all. */
  overridden: boolean
}

/** What the vision-bridge card renders. */
export interface VisionBridgeCardState {
  /** Whether the Host has answered once for this namespace. */
  loaded: boolean
  /** Whether the Host document accepts writes; memory mode never does. */
  writable: boolean
  backendProvider: VisionBridgeFieldState
  backendModel: VisionBridgeFieldState
  prompt: VisionBridgeFieldState
}

type FieldName = keyof Omit<VisionBridgeSettings, never>

const FIELDS: readonly FieldName[] = ['backendProvider', 'backendModel', 'prompt']

function emptyState(): VisionBridgeCardState {
  return {
    loaded: false,
    writable: true,
    backendProvider: { value: '', overridden: false },
    backendModel: { value: '', overridden: false },
    prompt: { value: '', overridden: false },
  }
}

/**
 * Projects the `dsh-vision-bridge` scope onto the card.
 * Bridges one settings scope onto the card's snapshot store; every write goes
 * through the scope's own revision-fenced contract.
 */
export class VisionBridgeCardController {
  private readonly store: SnapshotStore<VisionBridgeCardState>
  private readonly unsubscribe: () => void

  /**
   * @param scope - the bound settings scope for the delegation tool's namespace.
   */
  constructor(private readonly scope: SettingsScope<VisionBridgeSettings>) {
    this.store = createSnapshotStore(emptyState())
    this.unsubscribe = scope.subscribe(() => { this.publish() })
    this.publish()
  }

  /**
   * Build the face the card's slot registration injects.
   * @returns the card's snapshot and its field commit action.
   */
  inject(): VisionBridgeInjectFace {
    return {
      hooks: { visionBridge: this.store },
      actions: {
        commit: (field, text) => { void this.commit(field, text) },
      },
    }
  }

  /** Stop following the scope. */
  dispose(): void {
    this.unsubscribe()
  }

  private publish(): void {
    const snapshot = this.scope.getSnapshot()
    const user = (snapshot.user ?? {}) as Record<string, unknown>
    const base = (snapshot.base ?? {}) as Record<string, unknown>
    const next = emptyState()
    next.loaded = snapshot.status !== 'loading'
    next.writable = snapshot.writable && snapshot.mode === 'host'
    for (const field of FIELDS) {
      const raw = user[field]
      const effective = raw !== undefined ? raw : base[field]
      next[field] = {
        value: typeof effective === 'string' ? effective : '',
        overridden: raw !== undefined,
      }
    }
    this.store.set(next)
  }

  private async commit(field: FieldName, text: string): Promise<void> {
    const trimmed = text.trim()
    if (trimmed.length === 0) await this.scope.unset(field)
    else await this.scope.set(field, trimmed)
  }
}

/** The registration-side face a vision-bridge card slot entry injects. */
export interface VisionBridgeInjectFace {
  hooks: {
    /** Card snapshot bound by the renderer as useVisionBridge. */
    visionBridge: SnapshotStore<VisionBridgeCardState>
  }
  actions: {
    /** Commit one field: blank unsets so the composition default applies again. */
    commit(field: FieldName, text: string): void
  }
}
