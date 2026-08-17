import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context, type Plugin } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { remoteMethods } from '@deepseek-ai/dsh-typert-protocol'
import PluginInventoryGateway, { PluginInventoryError, PLUGIN_TOGGLES_FILENAME } from '../src/index.ts'
import type { PluginEntryId } from '../src/types.ts'

const contexts: Context[] = []
const scratchDirs: string[] = []

afterEach(async () => {
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
  for (const dir of scratchDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const activePlugin: Plugin.Function = () => {}
const pendingPlugin: Plugin.Object = {
  inject: ['neverReady'],
  apply() {},
}

async function harness(): Promise<{
  ctx: Context
  inventory: PluginInventoryGateway
}> {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(Loader)
  ctx.loader.builtins.active = activePlugin
  ctx.loader.builtins.pending = pendingPlugin
  await ctx.plugin(PluginInventoryGateway)
  const inventory = ctx.get('pluginInventory') as PluginInventoryGateway
  return { ctx, inventory }
}

describe('PluginInventoryGateway', () => {
  it('publishes one direct list method under the pluginInventory namespace', async () => {
    const { inventory } = await harness()
    expect(inventory.typertRemote).toMatchObject({
      serviceKey: 'pluginInventory',
      namespace: 'pluginInventory',
    })
    expect(remoteMethods(inventory)).toEqual([
      { method: 'list', invocation: { kind: 'direct' } },
      { method: 'setEnabled', invocation: { kind: 'direct' } },
    ])
  })

  it('projects current non-group Loader entries without a second cache', async () => {
    const { ctx, inventory } = await harness()
    const activeId = await ctx.loader.create({ name: 'cordis:active' })
    const pendingId = await ctx.loader.create({ name: 'cordis:pending' })
    const disabledId = await ctx.loader.create({
      name: 'cordis:not-installed',
      disabled: true,
    })
    await ctx.loader.create({ name: 'cordis:active', group: true })

    const snapshot = inventory.list()
    expect(snapshot.entries).toHaveLength(3)
    expect(snapshot.entries).toEqual(expect.arrayContaining([
      {
        entryId: activeId,
        moduleName: 'cordis:active',
        enabled: true,
        fiberPhase: 'active',
        protected: false,
      },
      {
        entryId: pendingId,
        moduleName: 'cordis:pending',
        enabled: true,
        fiberPhase: 'pending',
        protected: false,
      },
      {
        entryId: disabledId,
        moduleName: 'cordis:not-installed',
        enabled: false,
        fiberPhase: null,
        protected: false,
      },
    ]))

    await ctx.loader.update(activeId, { disabled: true })
    expect(inventory.list().entries.find(entry => entry.entryId === activeId)).toEqual({
      entryId: activeId,
      moduleName: 'cordis:active',
      enabled: false,
      fiberPhase: null,
      protected: false,
    })

    await ctx.loader.remove(pendingId)
    expect(inventory.list().entries.some(entry => entry.entryId === pendingId)).toBe(false)
  })
})

describe('PluginInventoryGateway.setEnabled', () => {
  /** Brand a Loader-generated id at the Remote boundary, as a client would. */
  const entryId = (value: string): PluginEntryId => value as PluginEntryId

  async function togglesHarness(options: {
    protected?: string[]
    profileDir?: boolean
  } = {}): Promise<{
    ctx: Context
    inventory: PluginInventoryGateway
    profileDir: string | undefined
  }> {
    const ctx = new Context()
    contexts.push(ctx)
    let profileDir: string | undefined
    if (options.profileDir === true) {
      profileDir = mkdtempSync(join(tmpdir(), 'dsh-plugin-inventory-'))
      scratchDirs.push(profileDir)
      ctx.baseUrl = pathToFileURL(profileDir).href + '/'
    }
    await ctx.plugin(Loader)
    ctx.loader.builtins.active = activePlugin
    await ctx.plugin(PluginInventoryGateway, { protected: options.protected ?? [] })
    const inventory = ctx.get('pluginInventory') as PluginInventoryGateway
    return { ctx, inventory, profileDir }
  }

  it('disables and re-enables an entry, reporting the post-toggle state', async () => {
    const { ctx, inventory } = await togglesHarness()
    const id = entryId(await ctx.loader.create({ name: 'cordis:active' }))

    const disabled = await inventory.setEnabled(id, false)
    expect(disabled.enabled).toBe(false)
    expect(inventory.list().entries.find(entry => entry.entryId === id)?.enabled).toBe(false)

    const enabled = await inventory.setEnabled(id, true)
    expect(enabled.enabled).toBe(true)
    expect(inventory.list().entries.find(entry => entry.entryId === id)?.enabled).toBe(true)
  })

  it('is idempotent for the current state', async () => {
    const { ctx, inventory } = await togglesHarness()
    const id = entryId(await ctx.loader.create({ name: 'cordis:active' }))
    await inventory.setEnabled(id, false)
    const again = await inventory.setEnabled(id, false)
    expect(again.enabled).toBe(false)
  })

  it('refuses a protected entry', async () => {
    const ctx = new Context()
    contexts.push(ctx)
    await ctx.plugin(Loader)
    ctx.loader.builtins.active = activePlugin
    // Create the entry first so its generated id can name the guard.
    const id = entryId(await ctx.loader.create({ name: 'cordis:active' }))
    await ctx.plugin(PluginInventoryGateway, { protected: [id] })
    const inventory = ctx.get('pluginInventory') as PluginInventoryGateway
    await expect(inventory.setEnabled(id, false)).rejects.toMatchObject({ code: 'PLUGIN_PROTECTED' })
    expect(inventory.list().entries.find(entry => entry.entryId === id)?.protected).toBe(true)
  })

  it('refuses an unknown entry', async () => {
    const { inventory } = await togglesHarness()
    await expect(inventory.setEnabled(entryId('missing'), false)).rejects.toMatchObject({ code: 'PLUGIN_ENTRY_NOT_FOUND' })
  })

  it('persists toggles to the profile document keyed by row id', async () => {
    const { ctx, inventory, profileDir } = await togglesHarness({ profileDir: true })
    const id = entryId(await ctx.loader.create({ name: 'cordis:active' }))
    await inventory.setEnabled(id, false)
    const document = JSON.parse(readFileSync(join(profileDir!, PLUGIN_TOGGLES_FILENAME), 'utf8'))
    expect(document.entries).toEqual({ [id]: false })

    await inventory.setEnabled(id, true)
    const updated = JSON.parse(readFileSync(join(profileDir!, PLUGIN_TOGGLES_FILENAME), 'utf8'))
    expect(updated.entries).toEqual({ [id]: true })
  })

  it('throws a PluginInventoryError instance', async () => {
    const { inventory } = await togglesHarness()
    await expect(inventory.setEnabled(entryId('missing'), false)).rejects.toBeInstanceOf(PluginInventoryError)
  })
})
