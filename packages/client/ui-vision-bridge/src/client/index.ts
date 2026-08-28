/**
 * Browser half of the vision-bridge settings card: contributes one card into
 * the Plugins section's configurable tab, claiming the `dsh-vision-bridge`
 * namespace the delegation tool's Host plugin registers. The tab pairs served
 * namespaces with registered cards, so when the tool plugin is not composed
 * this card is never dispatched and leaves no trace.
 *
 * @module dsh-client-ui-vision-bridge/client
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: the settings shell's ctx.settingsScope Context merge.
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
// Type-only: the Plugins tab's SlotMap row for `settings.plugin.item`.
import type {} from '@deepseek-ai/dsh-client-ui-settings-plugins/client'
// Type-only: the renderer's ctx.slots Context merge.
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { VisionBridgeCard } from './VisionBridgeCard.tsx'
import { VISION_BRIDGE_NS, VisionBridgeCardController } from './vision-bridge-controller.ts'
import { en, zh, type VisionBridgeLocaleKey } from './locales.ts'

export { VISION_BRIDGE_NS } from './vision-bridge-controller.ts'
export type {
  VisionBridgeCardProps,
} from './VisionBridgeCard.tsx'
export type {
  VisionBridgeCardState,
  VisionBridgeFieldState,
  VisionBridgeInjectFace,
  VisionBridgeSettings,
} from './vision-bridge-controller.ts'
export type { VisionBridgeLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The vision-bridge card's copy. */
    'dsh-vision-bridge': VisionBridgeLocaleKey
  }
}

/** Dictionary namespace owned by this plugin. */
const NS = 'dsh-vision-bridge'

/** Required services (cordis fiber inject). */
export const inject = ['slots', 'locale', 'settingsScope']

/**
 * Client plugin body: register the section dictionaries and contribute the
 * backend card into the configurable-plugins tab under this plugin's own
 * namespace key.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-vision-bridge: dictionaries')

  const controller = new VisionBridgeCardController(
    ctx.settingsScope.bind({ namespace: VISION_BRIDGE_NS }),
  )
  ctx.effect(() => () => { controller.dispose() }, 'ui-vision-bridge: card scope')

  ctx.slots.inject('settings.plugin.item', () => ctx.slots.register(
    {
      name: 'settings.plugin.item',
      key: VISION_BRIDGE_NS,
      locale: NS,
      inject: () => controller.inject(),
    },
    VisionBridgeCard,
  ))
}
