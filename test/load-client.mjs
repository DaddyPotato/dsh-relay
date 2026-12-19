// Load client.js exactly as the browser does (a classic script that calls
// window.__ModuleLoader__.load), but tagged with a sourceURL so V8 coverage
// attributes the executed lines to client.js instead of an anonymous script.
//
// Every client-side test loads the module through this helper so that
// `bash test/coverage.sh` can see client.js. Keep the loader contract the
// browser uses: a `window.__ModuleLoader__.load` sink must already exist.
//
//   import { loadClientModule } from './load-client.mjs'
//   const mod = loadClientModule()           // returns what load() captured
//
// The caller owns the window/document doubles; this only reads the file and
// evaluates it.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

export const CLIENT_PATH = fileURLToPath(new URL('../client.js', import.meta.url))

export function clientSource() {
  return fs.readFileSync(CLIENT_PATH, 'utf8')
}

/** Evaluate client.js; returns whatever window.__ModuleLoader__.load received. */
export function loadClientModule() {
  if (typeof window === 'undefined' || !window.__ModuleLoader__) {
    throw new Error('install a window.__ModuleLoader__ double before loadClientModule()')
  }
  let captured = null
  const sink = window.__ModuleLoader__.load
  window.__ModuleLoader__.load = (def) => { captured = def; return sink ? sink(def) : undefined }
  try {
    // Trailing sourceURL: V8 coverage keys on it for code created by Function.
    new Function(clientSource() + '\n//# sourceURL=' + CLIENT_PATH + '\n')()
  } finally {
    window.__ModuleLoader__.load = sink
  }
  if (!captured) throw new Error('client.js did not call window.__ModuleLoader__.load')
  return captured
}
