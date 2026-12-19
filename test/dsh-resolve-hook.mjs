// Test-only ESM resolve hook: routes @deepseek-ai/* to the running DSH
// installation, mirroring what the Host's runtime resolver does for an
// out-of-tree plugin that declares them as peerDependencies.
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const dshNodeModules = join(process.env.DSH_INSTALL_DIR, '..', '..')

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@deepseek-ai/')) {
    const scoped = specifier.slice('@deepseek-ai/'.length)
    const [pkg, ...rest] = scoped.split('/')
    const base = join(dshNodeModules, '@deepseek-ai', pkg)
    // Resolve through the package's own "exports" by delegating with the
    // package directory as the parent, so subpaths like /pool work too.
    try {
      return await nextResolve(specifier, { ...context, parentURL: pathToFileURL(join(base, 'package.json')).href })
    } catch {
      return await nextResolve(pathToFileURL(join(base, ...rest)).href, context)
    }
  }
  return nextResolve(specifier, context)
}
