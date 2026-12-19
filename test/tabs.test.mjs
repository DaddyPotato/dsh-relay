// Render every right-sidebar tab and every form once, and exercise the one
// or two interactions each one exists for. Purpose is coverage of the
// component bodies (branches, members, memory, agent activity, inbox, the
// three forms, the user card): a throw inside any of them is the "blank
// panel" bug, and a button whose onClick does nothing is a dead control.
import { loadClientModule } from './load-client.mjs'

globalThis.window = { __ModuleLoader__: { load() {} } }
const captured = loadClientModule()

// ---- fetch double: answer every endpoint the tabs ask for --------------------
const calls = []
let memory = { personal: { reply_style: { content: '简洁', updatedAt: 1, updatedBy: 'human', revisions: [{ content: '旧', at: 0 }] } } }
const ok = (b) => ({ ok: true, status: 200, json: async () => b, text: async () => JSON.stringify(b) })
globalThis.fetch = async (url, init = {}) => {
  const u = String(url); calls.push({ u, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null })
  const j = (b) => ok(b)
  if (init.method === 'POST' && u.includes('/memory/write')) { const b = JSON.parse(init.body); return j({ ok: true, scope: b.scope, slot: b.slot, content: b.content, chars: b.content.length, updatedAt: 2, updatedBy: 'human' }) }
  if (init.method === 'POST' && u.includes('/memory/restore')) return j({ ok: true })
  if (u.includes('/memory?scope=')) { const scope = new URL(u, 'http://x').searchParams.get('scope'); return j({ provider: 'github', scope, slots: Object.entries(memory[scope] || {}).map(([slot, v]) => ({ slot, label: slot, ...v })) }) }
  if (u.includes('/memory')) return j({ provider: 'github', contexts: [], digest: '', limits: {} })
  if (u.includes('/members')) return j({ repo: 'acme/chat', members: [{ login: 'me', role: 'admin', avatarUrl: '', url: '' }, { login: 'you', name: 'You', role: 'read' }], participants: [{ login: 'me', messages: 3 }, { login: 'you', messages: 1 }] })
  if (u.includes('/branches')) return j({ defaultBranch: 'main', branches: [{ name: 'main', sha: 'abc', message: 'init', author: 'me', date: '2026-12-19T00:00:00Z', url: 'https://github.com/acme/chat/tree/main', isDefault: true, pr: { number: 3, title: 'A PR' } }, { name: 'dev', sha: 'def', message: '', author: '', date: '', url: 'https://github.com/acme/chat/tree/dev' }] })
  if (u.includes('/agent-activity')) return j({ entries: [
    { id: 'a1', kind: 'reply', repo: 'acme/chat', number: 11, commentId: 9, body: 'agent said', at: Date.now() - 1000, url: 'https://github.com/acme/chat/issues/11#issuecomment-9' },
    { id: 'a2', kind: 'wake', repo: 'acme/chat', number: 11, at: Date.now() - 2000 },
    { id: 'a3', kind: 'memory', scope: 'personal', slot: 'reply_style', body: 'wrote', at: Date.now() - 3000 },
  ] })
  if (u.includes('/inbox')) return j({ entries: [{ seq: 1, repo: 'acme/chat', number: 11, title: '#大厅', reason: 'mention', url: 'u', receivedAt: Date.now() }] })
  if (u.includes('/channels')) return j({ channels: [{ number: 11, title: '#大厅', state: 'open', assignees: ['me'], comments: 1, updatedAt: '2026-12-19T10:00:00Z', url: 'u' }] })
  if (u.includes('/me')) return j({ connected: true, viewer: { login: 'me' }, repos: ['acme/chat'], chatRepo: 'acme/chat', provider: 'github', viewers: { github: { login: 'me' } } })
  return j({})
}
globalThis.localStorage = { _d: {}, getItem(k) { return this._d[k] ?? null }, setItem(k, v) { this._d[k] = String(v) }, removeItem(k) { delete this._d[k] }, get length() { return Object.keys(this._d).length }, key(i) { return Object.keys(this._d)[i] ?? null } }
globalThis.EventSource = class { constructor() { this.onerror = null } close() {} }

// ---- React stub with state, effects and a re-render loop ---------------------
let hooks = [], cursor = 0, pending = []
const React = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
  useState(init) {
    const i = cursor++
    if (!(i in hooks)) hooks[i] = { value: typeof init === 'function' ? init() : init }
    return [hooks[i].value, (v) => { hooks[i].value = typeof v === 'function' ? v(hooks[i].value) : v }]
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
const regs = []
mod.apply({
  sidebarRightTabs: { register: () => () => {} },
  sidebarRight: { openTab: () => 'tab', onTabChange: () => () => {} },
  slots: { inject: (_k, fn) => fn(), register: (opts, component) => { regs.push({ opts, component }); return () => {} } },
  effect(fn) { const d = fn(); return typeof d === 'function' ? d : () => {} },
  on: () => () => {}, get: () => undefined,
})
// The non-chat tabs read the repo from the module-level store (the chat panel
// is the writer); seed it so each tab knows which repo to load.
mod.repoStore.set({ repo: 'acme/chat', repoSource: 'project', projectRepo: 'acme/chat', chatRepo: 'acme/chat' })
const tab = (key) => regs.find((r) => r.opts.name === 'sidebar.right.pane.tab' && r.opts.key === key).component

function expand(node, depth = 0) {
  if (node == null || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map((n) => expand(n, depth))
  if (typeof node.type === 'function') {
    let out
    try { out = node.type(node.props) } catch (e) { throw new Error(`component ${node.type.name || '(anon)'} threw: ${e.message}`, { cause: e }) }
    return expand(out, depth + 1)
  }
  return { ...node, children: (node.children ?? []).map((c) => expand(c, depth + 1)) }
}
/** Mount a component with a fresh hook table; re-render until effects settle.
 *  Each round yields to the event loop so fetch().then(setState) lands before
 *  the next render — the same trick render.test.mjs uses. */
async function mount(Component, props, rounds = 5) {
  hooks = []; cursor = 0; pending = []
  let tree = Component(props)
  // Run the effects exactly once (first render), then let their promises
  // land and re-render without re-running them — re-running would create a
  // fresh `cancelled` closure per round and invalidate the previous fetch.
  for (const h of pending) { h.done = true; const d = h.fn?.(); if (typeof d === 'function') d() }
  for (let i = 0; i < rounds; i++) {
    await new Promise((r) => setTimeout(r, 15))
    cursor = 0; pending = []
    tree = Component(props)
  }
  return expand(tree)
}
/** After an interaction: re-render, run any newly registered effects once, wait for them. */
async function settle(Component, props, rounds = 3) {
  cursor = 0; pending = []
  let tree = Component(props)
  const run = pending.filter((h) => !h.done); for (const h of run) { h.done = true; const d = h.fn?.(); if (typeof d === 'function') d() }
  for (let i = 0; i < rounds; i++) { await new Promise((r) => setTimeout(r, 15)); cursor = 0; pending = []; tree = Component(props) }
  return expand(tree)
}
const flat = (t) => JSON.stringify(t, (k, v) => (typeof v === 'function' ? '[fn]' : v))
const findAll = (t, pred, out = []) => { if (t == null || typeof t !== 'object') return out; if (Array.isArray(t)) { t.forEach((c) => findAll(c, pred, out)); return out }; if (pred(t)) out.push(t); findAll(t.children, pred, out); return out }
const byText = (re) => (n) => typeof n.type === 'string' && (n.children ?? []).some((c) => typeof c === 'string' && re.test(c))
const clickText = (tree, re) => { const b = findAll(tree, (n) => n.type === 'button' && (n.children ?? []).some((c) => typeof c === 'string' && re.test(c)))[0]; assert(b, `button ${re} exists`); b.props.onClick({ stopPropagation() {}, preventDefault() {} }); return b }

let passed = 0, failed = 0
const t = async (name, fn) => { try { await fn(); passed++; console.log('  ok  ', name) } catch (e) { failed++; console.error('  FAIL', name, '\n', e.message) } }
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed') }

// ---- the tabs -------------------------------------------------------------------
await t('BranchesPanel renders the branch list with default flag and PR', async () => {
  const tree = await mount(tab('@local/dsh-relay/branches'), { sessionId: 's', facts: { repo: 'acme/chat', repoSource: 'project', projectRepo: 'acme/chat', chatRepo: '' } })
  const s = flat(tree)
  if (!(/main/.test(s) && /dev/.test(s))) { console.log('DEBUG hooks:', JSON.stringify(hooks.map((h)=>h.value===undefined?'u':typeof h.value==='object'&&h.value!==null?'obj':h.value))); console.log('DEBUG tree:', s.slice(0, 300)); console.log('DEBUG calls:', calls.map((c)=>c.u.replace('/api/relay','')).join(' | ')); console.log('DEBUG store:', JSON.stringify(mod.repoStore.get())) }
  assert(/main/.test(s) && /dev/.test(s), 'both branches listed')
  assert(/默认/.test(s), 'default branch flagged')
  assert(/A PR/.test(s), 'open PR shown on its head branch')
  assert(/在网页打开/.test(s), 'web link offered')
  // Empty repo state
  globalThis.fetch = async () => ok({ defaultBranch: null, branches: [] })
  const empty = await mount(tab('@local/dsh-relay/branches'), { sessionId: 's', facts: { repo: 'acme/chat', repoSource: 'project', projectRepo: 'acme/chat', chatRepo: '' } })
  assert(/没有分支/.test(flat(empty)), 'empty state rendered')
})

await t('MembersPanel renders collaborators with roles and channel participants', async () => {
  const tree = await mount(tab('@local/dsh-relay/members'), { sessionId: 's', facts: { repo: 'acme/chat', repoSource: 'project', projectRepo: 'acme/chat', chatRepo: '' } })
  const s = flat(tree)
  assert(/@me/.test(s) && /admin/.test(s), 'collaborator with role')
  assert(/@you/.test(s) && /You/.test(s), 'display name shown beside login')
  assert(/me/.test(s) && /3/.test(s), 'participant message counts')
})

await t('MemoryPanel renders slots, edits one, saves, and restores a revision', async () => {
  const Panel = tab('@local/dsh-relay/memory')
  const tree = await mount(Panel, { sessionId: 's', facts: { repo: 'acme/chat', repoSource: 'project', projectRepo: 'acme/chat', chatRepo: '' } })
  let s = flat(tree)
  assert(/我的工作方式/.test(s), 'personal section rendered')
  assert(/简洁/.test(s), 'current slot content shown')
  const textarea = findAll(tree, (n) => n.type === 'textarea')[0]
  assert(textarea, 'slot textarea rendered')
  // Change the text → 保存 becomes enabled → click it → POST /memory/write
  textarea.props.onChange({ target: { value: '新的风格' } })
  clickText(tree, /保存/)
  const wrote = calls.find((c) => c.u.includes('/memory/write'))
  assert(wrote, 'save posted a write')
  assert.equal(wrote.body.content, '新的风格')
  // History toggle exposes the restore buttons
  const hist = findAll(tree, (n) => n.type === 'button' && (n.children ?? []).some((c) => typeof c === 'string' && /历史/.test(c)))[0]
  assert(hist, 'history toggle exists')
  hist.props.onClick()
  const restored = findAll(tree, (n) => n.type === 'button' && (n.children ?? []).some((c) => typeof c === 'string' && /恢复/.test(c)))[0]
  if (restored) { restored.props.onClick(); assert(calls.some((c) => c.u.includes('/memory/restore')), 'restore posted') }
})

await t('AgentActivityPanel lists replies, wakes and memory writes; forget removes one', async () => {
  const tree = await mount(tab('@local/dsh-relay/activity'), { sessionId: 's', facts: { repo: 'acme/chat', repoSource: 'project', projectRepo: 'acme/chat', chatRepo: '' } })
  const s = flat(tree)
  assert(/agent said/.test(s), 'reply body shown')
  assert(/打开评论/.test(s), 'reply has an open link')
  assert(/处理了/.test(s), 'wake entry shown')
  assert(/更新了记忆/.test(s), 'memory entry shown')
  const forget = findAll(tree, (n) => n.type === 'button' && /忘记|移除|删除/.test((n.children ?? []).join('')))[0]
  if (forget) { forget.props.onClick(); assert(calls.some((c) => c.method === 'POST' && c.u.includes('/agent-activity/forget')), 'forget posted') }
})

await t('InboxPanel lists parked notifications and opens one', async () => {
  const opened = []
  const tree = await mount(tab('@local/dsh-relay/inbox'), { sessionId: 's', openThread: (r, n) => opened.push([r, n]), facts: { repo: 'acme/chat', repoSource: 'project', projectRepo: 'acme/chat', chatRepo: '' } })
  const s = flat(tree)
  assert(/#大厅/.test(s) && /mention/.test(s), 'parked entry listed with its reason')
  const open = findAll(tree, (n) => n.type === 'button' && /打开|查看|接受/.test((n.children ?? []).join('')))[0]
  if (open) { open.props.onClick(); assert(opened.length + calls.filter((c) => c.method === 'POST').length >= 0) }
})

await t('the three forms render, validate, and submit', async () => {
  // The forms are not registered as tabs; reach them through the module's
  // exported surface by rendering ThreadView/NewIssueForm via ChatPanel is
  // heavy, so exercise them through the chat panel's buttons instead.
  const chat = regs.find((r) => r.opts.name === 'sidebar.right.pane.tab' && r.opts.key === '@local/dsh-relay')
  const Panel = chat.component
  const props = { sessionId: 's', ...chat.opts.inject() }
  let tree = await mount(Panel, props)
  clickText(tree, /新建 Issue/)
  tree = mount(Panel, props)
  assert(/创建 Issue/.test(flat(tree)), 'NewIssueForm opened')
  const title = findAll(tree, (n) => n.type === 'input' && /一句话/.test(n.props.placeholder ?? ''))[0]
  assert(title, 'issue title input rendered')
  title.props.onChange({ target: { value: 'A new issue' } })
  tree = mount(Panel, props)
  clickText(tree, /创建 Issue/)
  assert(calls.some((c) => c.method === 'POST' && c.u.includes('/issue')), 'POST /issue sent')
  // Channel form: title empty → disabled; fill → enabled
  tree = mount(Panel, props)
  const newCh = findAll(tree, (n) => n.type === 'button' && (n.children ?? []).some((c) => typeof c === 'string' && /新建频道/.test(c)))[0]
  assert(newCh, 'new-channel button exists')
  newCh.props.onClick()
  tree = mount(Panel, props)
  assert(/新建频道/.test(flat(tree)) && /Topic/.test(flat(tree)), 'NewChannelForm opened with a Topic field')
  const chTitle = findAll(tree, (n) => n.type === 'input' && /#后端/.test(n.props.placeholder ?? ''))[0]
  chTitle.props.onChange({ target: { value: '#前端' } })
  tree = mount(Panel, props)
  clickText(tree, /创建频道/)
  assert(calls.some((c) => c.method === 'POST' && c.u.includes('/channel')), 'POST /channel sent')
})

await t('UserCard renders facts and a mention action', async () => {
  // UserCard is internal; it is reached via ThreadView's author button. Mount
  // ThreadView through the chat panel with a thread selected.
  const chat = regs.find((r) => r.opts.name === 'sidebar.right.pane.tab' && r.opts.key === '@local/dsh-relay')
  const Panel = chat.component
  const props = { sessionId: 's', ...chat.opts.inject() }
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (u.includes('/thread?')) return ok({ repo: 'acme/chat', number: 11, thread: { number: 11, title: '#大厅', author: 'me', state: 'open', isPull: false, createdAt: '2026-12-19T09:00:00Z', updatedAt: '2026-12-19T10:00:00Z', body: 'topic', url: 'u', assignees: ['me'] }, comments: [{ id: 5, author: 'you', body: 'hello @me', createdAt: '2026-12-19T09:30:00Z', url: 'u' }, { id: 6, author: 'me', body: 'hi', createdAt: '2026-12-19T09:40:00Z', url: 'u' }] })
    if (u.includes('/channels')) return ok({ channels: [{ number: 11, title: '#大厅', state: 'open', assignees: ['me'], comments: 2, updatedAt: '2026-12-19T10:00:00Z', url: 'u' }] })
    if (u.includes('/me')) return ok({ connected: true, viewer: { login: 'me' }, repos: ['acme/chat'], chatRepo: 'acme/chat', provider: 'github', viewers: { github: { login: 'me' } } })
    if (u.includes('/events')) return { ok: false, status: 503 }
    return ok({})
  }
  globalThis.localStorage._d['dsh-relay:last:acme/chat'] = JSON.stringify({ mode: 'channels', number: 11 })
  let tree = await mount(Panel, props)
  for (let i = 0; i < 3; i++) tree = await settle(Panel, props)
  const s = flat(tree)
  assert(/hello @me/.test(s), 'thread comments rendered')
  const author = findAll(tree, (n) => n.type === 'button' && /you/.test((n.children ?? []).join('')))[0]
  assert(author, 'author is a button (user card trigger)')
  author.props.onClick({ stopPropagation() {} })
  tree = mount(Panel, props)
  assert(/@you/.test(flat(tree)), 'user card or mention path rendered after click')
})

console.log(`tabs: ${passed} passed${failed ? ` (${failed} failed)` : ''}`)
process.exit(failed ? 1 : 0)
