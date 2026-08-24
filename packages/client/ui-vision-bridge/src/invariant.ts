/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-client-ui-vision-bridge`.
 * @module @deepseek-ai/dsh-client-ui-vision-bridge/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-client-ui-vision-bridge'

/** Cordis companion plugin name. */
export const name = 'client-ui-vision-bridge-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: the card is a pure projection of its settings scope,
 * and every write rides the scope's own revision-fenced set/unset contract,
 * which the runtime suite already covers.
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns The installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
