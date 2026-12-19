// Client bundle smoke test: the browser module loads under the DSH module
// loader facade, registers the main panel and the sidebar entry, and renders
// its initial state without invoking hooks outside React.
import assert from 'node:assert/strict'
import fs from 'node:fs'

let passed = 0
const ok = (m) => { passed++; console.log('  ok  ', m) }
const t = async (m, fn) => { try { await fn(); ok(m) } catch (e) { console.error('  FAIL', m, '\n', e); process.exitCode = 1 } }

console.log('client module')

let captured = null
globalThis.window = { __ModuleLoader__: { load(def) { captured = def } } }
const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
// Evaluate as a classic script (the browser loads it as a module-loader registration).
new Function(src)()
assert.ok(captured, 'window.__ModuleLoader__.load was called')

await t('loader registration uses the package name as id', () => {
  assert.equal(captured.id, '@local/dsh-github-chat')
  assert.equal(typeof captured.factory, 'function')
})

const makeReact = () => {
  let idx = 0
  const initials = [
    { phase: 'loading' }, '', '', [], false, '', null, null, false, '', '', false, '', // 14 useState in ChatPanel
  ]
  return {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (init) => [idx < initials.length ? initials[idx++] : init, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
  }
}

let mod = null
await t('factory returns a Cordis client plugin with slots injection', () => {
  mod = captured.factory((name) => {
    if (name === 'react') return makeReact()
    throw new Error('unexpected require: ' + name)
  })
  assert.deepEqual([...mod.inject], ['slots'])
  assert.equal(typeof mod.apply, 'function')
})

await t('apply registers main#github-chat and sidebar.panellist#github-chat', () => {
  const regs = []
  mod.apply({ slots: {
    inject(_key, fn) { return fn() },
    register(opts, component) { regs.push({ opts, component }); return () => {} },
  } })
  const main = regs.find((r) => r.opts.name === 'main')
  assert.ok(main)
  assert.equal(main.opts.key, 'github-chat')
  const side = regs.find((r) => r.opts.name === 'sidebar.panellist')
  assert.ok(side)
  assert.equal(side.opts.id, 'github-chat')
  assert.equal(typeof side.component, 'function')
  assert.equal(typeof main.component, 'function')
})

await t('ChatPanel initial render produces a loading element (hooks discipline)', () => {
  const regs = []
  const React = makeReact()
  mod = captured.factory((name) => { if (name === 'react') return React; throw new Error(name) })
  mod.apply({ slots: { inject(_k, fn) { return fn() }, register(opts, component) { regs.push({ opts, component }); return () => {} } } })
  const panel = regs.find((r) => r.opts.name === 'main').component
  const tree = panel({})
  assert.ok(tree && tree.type === 'div')
  const text = JSON.stringify(tree)
  assert.match(text, /正在连接 GitHub/)
})

await t('sidebar icon renders an svg with the requested size', () => {
  const regs = []
  const React = makeReact()
  mod = captured.factory((name) => { if (name === 'react') return React; throw new Error(name) })
  mod.apply({ slots: { inject(_k, fn) { return fn() }, register(opts, component) { regs.push({ opts, component }); return () => {} } } })
  const icon = regs.find((r) => r.opts.name === 'sidebar.panellist').component
  const tree = icon({ size: 32 })
  // h(ChatIcon, …) returns an element whose type is the ChatIcon component;
  // invoke it to get the svg element it renders.
  const svg = tree.type(tree.props)
  assert.equal(svg.type, 'svg')
  assert.equal(svg.props.width, 32)
})

console.log(`client module: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
