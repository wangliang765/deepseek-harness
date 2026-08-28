import { defineConfig } from 'tsdown'
import { typertPlugin } from './packages/typert/generator/lib/types/tsdown-plugin.js'

function isBuildFaceClient(value: unknown): boolean {
  if (value === undefined || value === 'host') return false
  if (value === 'client') return true
  throw new Error(`tsdown: --env.DSH_BUILD_FACE must be host or client, received ${String(value)}`)
}

/**
 * The ordinary workspace build consumes JavaScript emitted by the Host
 * TypeScript project and runs Typert. The Client pass selects packages that
 * declare a browser bundle and lets their package-local configs emit both
 * their Node loader entry and browser artifact.
 */
export default defineConfig(({ env }) => {
  const client = isBuildFaceClient(env?.DSH_BUILD_FACE)
  return {
    workspace: {
      include: ['vendor/*', 'packages/*/*', 'apps/cli'],
      // Plain-JS dsh plugins ship runnable `index.js` directly and have no
      // TypeScript project: `tsc -b` emits no `lib/types` for them, so the
      // root host entry glob has nothing to bundle. Excluding them here keeps
      // the workspace build a no-op they can opt into with a package-local
      // tsdown.config when one of them grows a build.
      exclude: ['packages/plugin/dsh-plugin-toggle', 'packages/plugin/dsh-vision-bridge'],
    },
    entry: client ? '' : ['lib/types/{index,invariant,startup}.js'],
    outDir: 'lib',
    format: ['esm'],
    platform: 'node',
    target: 'es2024',
    fixedExtension: false,
    dts: false,
    clean: false,
    plugins: client ? [] : [typertPlugin({ mode: 'workspace', faces: ['host'] })],
  }
})
