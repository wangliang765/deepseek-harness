/**
 * Package-owned invariant companion for the plain-JS `dsh-vision-bridge` tool
 * plugin. Its runtime lives in `index.js` at the package root; this companion
 * exists so the repository package inventory can register the name.
 * @module dsh-vision-bridge/invariant
 */

import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-vision-bridge'

/** Cordis companion plugin name. */
export const name = 'dsh-vision-bridge-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: the analyze_image tool owns no events or shared
 * mutable state — its per-call behavior is fully captured by the tool seam it
 * consumes, and companion records only register the package's place in the
 * inventory.
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
