// First-run setup wizard: renders when no provider is connected, probes the
// Host for provider status, posts a typed token to /setup/token (never keeps
// it), and calls onDone after a successful connect so the panel re-handshakes.
// Own stub React tree so it never touches the main render test's hook state.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { loadClientModule } from './load-client.mjs'

globalThis.window = { __ModuleLoader__: { load() {} } }
const captured = loadClientModule()

const calls = []
let status = { github: false, gitee: false, connected: false, repos: [], viewers: {} }
globalThis.fetch = async (url, init = {}) => {
  const u = String(url)
  calls.push({ u, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : undefined })
  const j = (b) => ({ ok: true, status: 200, json: async () => b, text: async () => JSON.stringify(b) })
  if (u.includes('/setup/status')) return j(status)
  if (u.includes('/setup/token')) {
    status = { ...status, github: true, connected: true, viewers: { github: { login: 'me' } } }
    return j({ provider: 'github', connected: true, viewer: { login: 'me' } })
  }
  return j({})
}
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }

let hooks = [], cursor = 0, pending = []
const React = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
  useState(init) {
    const i = cursor++
    if (!(i in hooks)) hooks[i] = { value: typeof init === 'function' ? init() : init }
    const slot = hooks[i] // capture the slot, not the array, so a reset cannot dangle
    return [slot.value, (v) => { slot.value = typeof v === 'function' ? v(slot.value) : v }]
  },
  useEffect(fn) { const i = cursor++; if (!(i in hooks)) hooks[i] = {}; hooks[i].fn = fn; pending.push(hooks[i]) },
  useCallback: (fn) => fn,
  useRef: (v) => { const i = cursor++; if (!(i in hooks)) hooks[i] = { current: v }; return hooks[i] },
}
const mod = captured.factory((name) => {
  if (name === 'react') return React
  if (name === '@deepseek-ai/dsh-client-ui-sidebar' || name === '@deepseek-ai/dsh-client-ui-layout') return {}
  throw new Error('unexpected require: ' + name)
})

const api = async (path, init) => {
  const r = await fetch('/api/relay' + path, init?.body ? { ...init, body: JSON.stringify(init.body) } : init)
  const d = await r.json()
  if (!r.ok) throw new Error(d.error)
  return d
}
let doneCount = 0, opened = 0
const render = () => { cursor = 0; pending = []; const t = mod.SetupWizard({ api, openInbox: () => { opened++ }, onDone: () => { doneCount++ } }); for (const h of pending) h.fn(); return t }
const expand = (n) => {
  if (n == null || typeof n !== 'object') return n
  if (Array.isArray(n)) return n.map(expand)
  if (typeof n.type === 'function') return expand(n.type(n.props))
  return { ...n, children: (n.children ?? []).map(expand) }
}
const find = (n, pred) => {
  if (n == null || typeof n !== 'object') return null
  if (Array.isArray(n)) { for (const c of n) { const r = find(c, pred); if (r) return r } return null }
  if (pred(n)) return n
  for (const c of n.children ?? []) { const r = find(c, pred); if (r) return r }
  return null
}
const flatOf = (t) => JSON.stringify(expand(t), (k, v) => typeof v === 'function' ? '[fn]' : v)

let passed = 0
const assert_ = (c, m) => { if (!c) { console.error('  FAIL', m); process.exitCode = 1 } else { passed++; console.log('  ok  ', m) } }
console.log('setup wizard')

let tree = render()
await new Promise((r) => setTimeout(r, 30))
tree = render()
let flat = flatOf(tree)
assert_(/欢迎使用接力/.test(flat), 'wizard renders its title')
assert_(/连接账号/.test(flat) && /选择仓库/.test(flat), 'wizard shows both steps')
assert_(calls.some((c) => c.u.includes('/setup/status')), 'wizard probes provider status on mount')
assert_(!/已检测到本机 gh 登录/.test(flat), 'GitHub token field is shown while gh login is not detected')
const local = find(tree, n => n.type === 'button' && n.children.includes('直接打开收件箱'))
local?.props.onClick()
assert_(opened === 1 && !calls.some(c => c.method === 'POST'), 'local reminders are reachable before setup without posting anything')

// GitHub already detected → the token field disappears for that tab.
status = { ...status, github: true }
tree = render(); await new Promise((r) => setTimeout(r, 30)); tree = render()
assert_(/已检测到本机 gh 登录/.test(flatOf(tree)), 'detected gh login replaces the token field with a note')
status = { ...status, github: false }
tree = render(); await new Promise((r) => setTimeout(r, 30)); tree = render()

// Type a token and save.
const tokenInput = find(tree, (n) => n.type === 'input' && n.props?.type === 'password')
assert_(tokenInput, 'a password input for the token exists')
tokenInput.props.onChange({ target: { value: 'ghp_test' } })
tree = render()
const saveBtn = find(tree, (n) => n.type === 'button' && (n.children ?? []).includes('保存'))
assert_(saveBtn, 'a save button exists')
await saveBtn.props.onClick()
await new Promise((r) => setTimeout(r, 30))
tree = render()
const post = calls.find((c) => c.u.includes('/setup/token'))
assert_(post && post.body?.provider === 'github' && post.body?.token === 'ghp_test', 'save posts the token to the Host')
assert_(doneCount === 1, 'onDone fires once after a successful connect')
assert_(!/ghp_test/.test(flatOf(tree)), 'the typed token is cleared from the form after saving')

// Gitee tab: hint about where to get a token.
const giteeTab = find(expand(tree), (n) => n.type === 'button' && (n.children ?? []).includes('Gitee'))
assert_(giteeTab, 'Gitee tab exists')
giteeTab.props.onClick(); tree = render()
assert_(/私人令牌/.test(flatOf(tree)), 'Gitee tab explains where to create the token')

console.log(`setup wizard: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
process.exit(process.exitCode ?? 0)
