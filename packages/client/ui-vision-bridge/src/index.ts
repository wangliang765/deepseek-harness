/**
 * Browser-only companion of the root-local `dsh-vision-bridge` tool plugin:
 * this node half is deliberately empty. The tool itself lives beside the
 * deployment that composes it; what ships here is the settings card that lets
 * the deployment pick the analysis backend from the Plugins page.
 */

/** Host plugin body — the delegation tool is owned by `dsh-vision-bridge`. */
export function apply(): void {}
