// Render regression for the "仓库聊天白屏" (blank right-sidebar panel).
// The stub React here actually *expands* the
// tree: function components are invoked, so a throw inside any child (which
// is exactly what blanks a slot in the real app) surfaces with its stack.
// Effects run and the panel re-renders until the tree stops changing.
import fs from 'node:fs'

let captured = null
globalThis.window = { __ModuleLoader__: { load(def) { captured = def } } }
new Function(fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8'))()

const me = { connected: true, viewer: { login: 'me', name: '', avatarUrl: '' }, repos: ['acme/chat'], chatRepo: 'acme/chat', provider: 'github', viewers: { github: { login: 'me' } } }
const channel = { number: 11, title: '#大厅', state: 'open', assignees: ['me'], comments: 2, updatedAt: '2026-12-19T10:00:00Z', url: 'u' }
globalThis.fetch = async (url) => {
  const u = String(url)
  const j = (b) => ({ ok: true, status: 200, json: async () => b, text: async () => JSON.stringify(b) })
  if (u.includes('/me')) return j(me)
  if (u.includes('/channels')) return j({ channels: [channel, { ...channel, number: 12, title: '#设计', assignees: [] }] })
  if (u.includes('/threads')) return j({ threads: [] })
  if (u.includes('/inbox')) return j({ entries: [] })
  if (u.includes('/events')) return { ok: false, status: 503 }
  return j({})
}
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }
globalThis.EventSource = class { constructor() { this.onerror = null } close() {} }

let hooks = [], cursor = 0, pending = []
const React = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
  useState(init) {
    const i = cursor++
    if (!(i in hooks)) hooks[i] = { value: typeof init === 'function' ? init() : init }
    return [hooks[i].value, (v) => { hooks[i].value = typeof v === 'function' ? v(hooks[i].value) : v }]
  },
  useEffect(fn) { const i = cursor++; if (!(i in hooks)) hooks[i] = {}; hooks[i].fn = fn; pending.push(hooks[i]) },
  // useCallback must occupy a hook slot like the real one, otherwise a hook
  // placed after an early return goes unnoticed (that is exactly the blank
  // panel bug: React throws "rendered more hooks than during the previous render").
  useCallback(fn, deps) { const i = cursor++; if (!(i in hooks)) hooks[i] = { deps }; return fn },
  useRef: (v) => { const i = cursor++; if (!(i in hooks)) hooks[i] = { current: v }; return hooks[i] },
}

const mod = captured.factory((name) => {
  if (name === 'react') return React
  if (name === '@deepseek-ai/dsh-client-ui-sidebar' || name === '@deepseek-ai/dsh-client-ui-layout') return {}
  throw new Error('unexpected require: ' + name)
})

const regs = []
const ctx = {
  sidebarRightTabs: { register: () => () => {} },
  sidebarRight: { openTab: () => 'tab', onTabChange: () => () => {} },
  slots: { inject: (_k, fn) => fn(), register: (opts, component) => { regs.push({ opts, component }); return () => {} } },
  effect(fn) { const d = fn(); return typeof d === 'function' ? d : () => {} },
  on: () => () => {},
  get: () => undefined,
}
mod.apply(ctx)
const chat = regs.find((r) => r.opts.name === 'sidebar.right.pane.tab' && r.opts.inject && r.component)
const Panel = chat.component
const props = { sessionId: 'sess-1', ...chat.opts.inject() }

/** Expand a React element tree, invoking function components. */
function expand(node) {
  if (node == null || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(expand)
  if (typeof node.type === 'function') {
    let out
    try { out = node.type(node.props) } catch (e) { throw new Error(`component ${node.type.name || '(anon)'} threw: ${e.message}`, { cause: e }) }
    return expand(out)
  }
  return { ...node, children: (node.children ?? []).map(expand) }
}

let lastHookCount = null
const render = () => {
  cursor = 0; pending = []
  const t = Panel(props)
  // Like React: the hook count must be stable across renders of one component.
  if (lastHookCount !== null && cursor !== lastHookCount) {
    throw new Error(`Rendered ${cursor > lastHookCount ? 'more' : 'fewer'} hooks than during the previous render (${lastHookCount} → ${cursor}); a hook sits after a conditional return`)
  }
  lastHookCount = cursor
  for (const h of pending) h.fn()
  return t
}

let tree
try {
  tree = render()
  for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 40)); tree = render() }
} catch (e) { console.error('PANEL RENDER THREW:', e.message, '\n', e.stack?.split('\n').slice(0, 5).join('\n')); process.exit(1) }
try { tree = expand(tree) } catch (e) { console.error('CHILD RENDER THREW:', e.message, '\n', e.cause?.stack?.split('\n').slice(0, 6).join('\n')); process.exit(1) }

const text = JSON.stringify(tree, (k, v) => typeof v === 'function' ? '[fn]' : v)
const walk = (n, d = 0, out = []) => {
  if (d > 5 || n == null || typeof n !== 'object') return out
  if (Array.isArray(n)) { for (const c of n) walk(c, d, out); return out }
  const cls = n.props?.className; const txt = (n.children ?? []).filter((c) => typeof c === 'string').join(' ').slice(0, 40)
  if (cls || txt) out.push('  '.repeat(d) + (cls ? '.' + cls : '<' + String(n.type) + '>') + (txt ? ' "' + txt + '"' : ''))
  for (const c of n.children ?? []) walk(c, d + 1, out)
  return out
}
// Assertions: the ready-state tree renders and shows the channel list with
// one line per row. The subscription ★ lives on the thread page beside the
// title, not on list rows, so it must be absent here. Regression for the
// blank panel (TDZ on currentViewer + an orphan .sort after useCallback).
const flat = JSON.stringify(tree, (k, v) => typeof v === 'function' ? '[fn]' : v)
let passed = 0
const ok = (m) => { passed++; console.log('  ok  ', m) }
const assert = (c, m) => { if (!c) { console.error('  FAIL', m); process.exitCode = 1 } else ok(m) }
assert(/频道/.test(flat), 'channel section renders in the ready state')
assert(!/ghc-sub/.test(flat), 'no subscription ★ on channel rows (it lives on the thread page)')
assert(!/条消息/.test(flat), 'no message-count / time meta line on channel rows')
assert(!/全部/.test(flat), 'no show-all switch: every visible channel is listed, subscription only orders/tones it')
assert(/#设计/.test(flat), 'an unsubscribed channel stays in the list')
assert(/is-unsubscribed/.test(flat), 'unsubscribed rows are toned down, not hidden')
{ const iSub = flat.indexOf('#大厅'), iUnsub = flat.indexOf('#设计'); assert(iSub !== -1 && iUnsub !== -1 && iSub < iUnsub, 'subscribed channels sort before unsubscribed ones') }
assert(!/正在连接/.test(flat), 'panel left the loading state')
// The workspace switcher is merged into one control in the sidebar head.
{ const n = (flat.match(/aria-label":"工作区"/g) || []).length
  assert(n === 1, `exactly one workspace switcher (found ${n})`)
  assert(/ghc-workspace"/.test(flat) && !/ghc-workspace-note/.test(flat), 'picker has no extra status note (removed by request)')
  const header = flat.slice(0, flat.indexOf('ghc-body'))
  assert(!/aria-label":"工作区"/.test(header), 'the header no longer carries a switcher') }
// Navigation belongs to the host tab strip: the chat header has no overflow
// menu, and the signed-in identity is shown as quiet status.
assert(!/aria-haspopup":"menu"/.test(flat.slice(0, flat.indexOf('ghc-body'))), 'chat header has no ⋯ overflow menu')
assert(!/ghc-menu-note/.test(flat), 'no menu note (identity moved into the header)')
assert(/ghc-identity/.test(flat) && /@me/.test(flat), 'header shows the signed-in identity as quiet status')
console.log(`client render: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
process.exit(process.exitCode ?? 0)
