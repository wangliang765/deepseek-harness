import { describe, expect, it, vi } from 'vitest'
import { VisionBridgeCardController, type VisionBridgeSettings } from '../src/client/vision-bridge-controller.ts'
import type { SettingsScope, SettingsScopeSnapshot } from '@deepseek-ai/dsh-client-runtime/client'

/** A scope fixture over one mutable section, capturing writes. */
function fakeScope(initial: Partial<VisionBridgeSettings> = {}, over: Partial<SettingsScopeSnapshot<VisionBridgeSettings>> = {}) {
  const snapshot: SettingsScopeSnapshot<VisionBridgeSettings> = {
    status: 'ready',
    value: initial,
    base: { backendProvider: 'deepseek-official', backendModel: 'vision-exp', prompt: '默认提问' },
    user: initial,
    revision: 7,
    writable: true,
    mode: 'host',
    ...over,
  }
  const set = vi.fn(async () => {})
  const unset = vi.fn(async () => {})
  const scope: SettingsScope<VisionBridgeSettings> = {
    getSnapshot: () => snapshot,
    subscribe: () => () => {},
    set: set as unknown as SettingsScope<VisionBridgeSettings>['set'],
    unset: unset as unknown as SettingsScope<VisionBridgeSettings>['unset'],
  }
  return { scope, set, unset }
}

function controllerOf(scope: SettingsScope<VisionBridgeSettings>) {
  const controller = new VisionBridgeCardController(scope)
  return { controller, state: () => controller.inject().hooks.visionBridge.getSnapshot() }
}

describe('VisionBridgeCardController', () => {
  it('projects effective values with composition fallback and override flags', () => {
    const { state } = controllerOf(fakeScope({ backendModel: 'my-model' }).scope)
    expect(state().loaded).toBe(true)
    expect(state().writable).toBe(true)
    expect(state().backendProvider).toEqual({ value: 'deepseek-official', overridden: false })
    // Placeholder semantics: an unoverridden row surfaces the composition default as its value.
    expect(state().backendModel).toEqual({ value: 'my-model', overridden: true })
    expect(state().prompt).toEqual({ value: '默认提问', overridden: false })
  })

  it('reports unwritable and memory-mode deployments as read-only', () => {
    const { state } = controllerOf(fakeScope({}, { writable: false, mode: 'memory' }).scope)
    expect(state().writable).toBe(false)
  })

  it('routes a blank commit to unset so the composition default applies again', async () => {
    const fake = fakeScope({ prompt: 'x' })
    const controller = new VisionBridgeCardController(fake.scope)
    controller.inject().actions.commit('prompt', '   ')
    await vi.waitFor(() => expect(fake.unset).toHaveBeenCalledWith('prompt'))
    expect(fake.set).not.toHaveBeenCalled()
  })

  it('commits trimmed text through the scoped write', async () => {
    const fake = fakeScope()
    const controller = new VisionBridgeCardController(fake.scope)
    controller.inject().actions.commit('backendModel', ' my-model ')
    await vi.waitFor(() => expect(fake.set).toHaveBeenCalledWith('backendModel', 'my-model'))
    expect(fake.unset).not.toHaveBeenCalled()
  })
})
