// Interaction check for the message hover bar's popovers. Unlike
// verify-message-row-runtime (structure only), this uses a STATEFUL hook stub
// so clicks change state and re-render: open/close, mutual exclusion,
// outside-press, Escape, and per-message action visibility.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { loadClientModule } from './load-client.mjs'

const listeners = {}
globalThis.window = { __ModuleLoader__: { load() {} } }
globalThis.document = {
  createElement: () => ({ setAttribute() {}, remove() {}, style: {} }),
  head: { appendChild() {} },
  addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn) },
  removeEventListener: (ev, fn) => { listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn) },
}
const captured = loadClientModule()

// ---- stateful React: hook slots persist across renders -----------------------
function makeReact() {
  const root = { slots: [], cursor: 0 }
  const frames = [root]
  let effects = []
  let seededReactions = false
  const cur = () => frames[frames.length - 1]
  const React = {
    createElement: (type, p, ...children) => {
        if (typeof type !== 'function') return { type, props: p || {}, children }
        // A child component's hooks live in their own frame so they never
        // shift the parent's slot order (AuthorButton inside ThreadView).
        frames.push({ slots: [], cursor: 0 })
        try { return type({ ...(p || {}), children }) } finally { frames.pop() }
      },
    useState(init) {
      const v = typeof init === 'function' ? init() : init
      const f = cur(); const slots = f.slots
      const i = f.cursor++
      if (!(i in slots)) {
        // First `{}`-initialised state is `reactions` (declared before
        // collapsedThreads); seed it so pills render without a fetch.
        if (!seededReactions && v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0) {
          seededReactions = true
          slots[i] = { 1: [{ content: 'heart', count: 1 }] }
        } else slots[i] = v
      }
      return [slots[i], (next) => { slots[i] = typeof next === 'function' ? next(slots[i]) : next }]
    },
    useRef: (v) => { const f = cur(); const i = f.cursor++; if (!(i in f.slots)) f.slots[i] = { current: v }; return f.slots[i] },
    useEffect: (fn, deps) => {
      const f = cur(); const i = f.cursor++
      const prev = f.slots[i]
      if (!prev || !deps || deps.some((d, k) => d !== prev.deps[k])) { f.slots[i] = { deps }; effects.push(fn) }
    },
    useCallback: (fn) => fn,
  }
  return {
    React,
    render(Component, props) {
      root.cursor = 0; effects = []; frames.length = 1
      const tree = Component(props)
      const run = effects; effects = []
      run.forEach((fn) => { if (typeof fn === 'function') fn() })
      return tree
    },
  }
}

const R = makeReact()
const mod = captured.factory((n) => { if (n === 'react') return R.React; throw new Error('unexpected require: ' + n) })

// ---- tree helpers -------------------------------------------------------------
const find = (node, pred) => {
  if (!node || typeof node !== 'object') return null
  if (Array.isArray(node)) { for (const c of node) { const r = find(c, pred); if (r) return r } return null }
  if (pred(node)) return node
  return find(node.children, pred)
}
const findAll = (node, pred, out = []) => {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) { node.forEach((c) => findAll(c, pred, out)); return out }
  if (pred(node)) out.push(node)
  findAll(node.children, pred, out)
  return out
}
const byClass = (cls) => (n) => typeof n.props?.className === 'string' && n.props.className.split(' ').includes(cls)
const byLabel = (label) => (n) => n.type === 'button' && n.props['aria-label'] === label
const menuLabels = (tree) => findAll(find(tree, byClass('rl-msg-menu')), (n) => n.props.role === 'menuitem')
  .map((n) => n.children.filter((c) => typeof c === 'string').join(''))

// ---- fixture ------------------------------------------------------------------
const now = Date.now()
const iso = (m) => new Date(now - m * 60000).toISOString()
const props = (comments) => ({
  detail: { number: 7, thread: { number: 7, title: 'T', author: 'octocat', state: 'open', createdAt: iso(600), body: '' }, comments },
  loading: false, error: null, draft: '', setDraft() {}, sending: false,
  onSend: async () => {}, onWake: null, wakeNote: '', channelActions: [], onBack: null,
  repo: 'acme/chat', reactionsEnabled: true, viewerLogin: 'octocat', onRefresh: () => {},
})
const own = props([{ id: 1, author: 'octocat', body: 'i2', createdAt: iso(95) }])
const render = (p = own) => R.render(mod.ThreadView, p)

// ---- 1. rest ------------------------------------------------------------------
let tree = render()
assert.equal(find(tree, byClass('rl-msg-menu')), null, 'more-menu closed at rest')
assert.equal(find(tree, byClass('rl-reaction-picker')), null, 'picker closed at rest')
assert.ok(find(tree, byLabel('添加表情回应')) && find(tree, byLabel('更多操作')), 'both toggles render')
assert.equal((listeners.mousedown || []).length, 0, 'no document listeners while nothing is open')

// ---- 2. open picker -----------------------------------------------------------
find(tree, byLabel('添加表情回应')).props.onClick()
tree = render()
assert.ok(find(tree, byClass('rl-reaction-picker')), 'picker opens')
assert.equal(find(tree, byClass('rl-msg-menu')), null, 'menu stays closed')
assert.equal(find(tree, byLabel('添加表情回应')).props['aria-expanded'], 'true')
assert.equal(find(tree, byLabel('更多操作')).props['aria-expanded'], 'false')
const options = findAll(find(tree, byClass('rl-reaction-picker')), (n) => n.type === 'button' && n.props.className === 'rl-reaction-option')
assert.equal(options.length, 8, 'picker lists all 8 GitHub reactions')

// ---- 3. open menu → picker closes ---------------------------------------------
find(tree, byLabel('更多操作')).props.onClick()
tree = render()
assert.ok(find(tree, byClass('rl-msg-menu')), 'menu opens')
assert.equal(find(tree, byClass('rl-reaction-picker')), null, 'opening the menu closes the picker')

// ---- 4. own message: four actions --------------------------------------------
const ownLabels = menuLabels(tree)
assert.deepEqual(ownLabels, ['复制链接', '编辑', '删除'], 'own message: copy link, then edit/delete behind a separator')

// ---- 5. Escape closes ----------------------------------------------------------
;(listeners.keydown || []).forEach((fn) => fn({ key: 'Escape' }))
tree = render()
assert.equal(find(tree, byClass('rl-msg-menu')), null, 'Escape closes the menu')

// ---- 6. outside press vs inside press -----------------------------------------
find(tree, byLabel('添加表情回应')).props.onClick()
tree = render()
assert.ok(find(tree, byClass('rl-reaction-picker')), 'picker reopened')
const press = (inside) => (listeners.mousedown || []).forEach((fn) => fn({ target: { closest: (sel) => (inside ? sel : null) } }))
press(true)
tree = render()
assert.ok(find(tree, byClass('rl-reaction-picker')), 'press inside the picker leaves it open')
press(false)
tree = render()
assert.equal(find(tree, byClass('rl-reaction-picker')), null, 'outside press closes the picker')

// ---- 7. toggle closes on second click -----------------------------------------
find(tree, byLabel('更多操作')).props.onClick()
tree = render()
assert.ok(find(tree, byClass('rl-msg-menu')), 'menu open')
find(tree, byLabel('更多操作')).props.onClick()
tree = render()
assert.equal(find(tree, byClass('rl-msg-menu')), null, 'clicking the toggle again closes')

// ---- 8. choosing an emoji calls doReact (optimistic pill flip) and closes ----
// doReact hits api() → fetch; stub fetch so it resolves without a server.
let posted = null
globalThis.fetch = async (url, init) => {
  if (init && init.method === 'POST') posted = JSON.parse(init.body)
  return { ok: true, status: 200, json: async () => (String(url).includes('/reactions?') ? { supported: true, reactions: { 1: [{ content: 'heart', count: 0 }] } } : {}), text: async () => '' }
}
find(tree, byLabel('添加表情回应')).props.onClick()
tree = render()
// The existing heart pill is seeded; pick "rocket" (not yet present) → optimistic +1.
const rocket = find(find(tree, byClass('rl-reaction-picker')), (n) => n.type === 'button' && n.props['aria-label'] === '用 🚀 回应')
assert.ok(rocket, 'rocket option present')
rocket.props.onClick()
tree = render()
assert.equal(find(tree, byClass('rl-reaction-picker')), null, 'choosing closes the picker')
assert.deepEqual(posted, { repo: 'acme/chat', commentId: 1, content: 'rocket' }, 'POST carries the REST content name')
const pills = findAll(find(tree, byClass('rl-reactions')), byClass('rl-reaction'))
  .filter((n) => !n.props.className.includes('rl-reaction-add'))
  .map((n) => n.children.filter((c) => c && c.type === 'span').map((c) => c.children[0]).join(''))
assert.ok(pills.some((p) => p.includes('🚀') && p.includes('1')), 'rocket appears optimistically with count 1')

// ---- 9. someone else's message: no edit/delete --------------------------------
const R2 = makeReact()
const mod2 = captured.factory((n) => { if (n === 'react') return R2.React; throw new Error(n) })
const other = props([{ id: 9, author: 'mira', body: 'x', createdAt: iso(5) }])
let t2 = R2.render(mod2.ThreadView, other)
find(t2, byLabel('更多操作')).props.onClick()
t2 = R2.render(mod2.ThreadView, other)
const otherLabels = menuLabels(t2)
assert.deepEqual(otherLabels, ['复制链接'], "someone else's message: only copy link")


// ---- 10. thread-head ⋯ menu: archive vs close --------------------------------------
// Archive is local and always offered; "关闭 Issue" is a GitHub state change and
// only appears when the viewer can write. A channel never offers close.
{
  const R3 = makeReact()
  const mod3 = captured.factory((n) => { if (n === 'react') return R3.React; throw new Error(n) })
  // The ⋯ menu sits on the title row inside the thread head.
  // Pin is a menuitemcheckbox (it carries aria-checked); collect both roles.
  const headLabels = (t) => findAll(find(t, byClass('rl-thread-head')), (n) => n.props.role === 'menuitem' || n.props.role === 'menuitemcheckbox')
    .map((n) => n.children.filter((c) => typeof c === 'string').join(''))
  // The head menu's slot survives across scenarios in this harness; make
  // `open` idempotent so one scenario never starts with the menu half-toggled.
  const open = (t) => {
    const btn = find(find(t, byClass('rl-thread-head')), (n) => n.type === 'button' && n.props['aria-haspopup'] === 'menu')
    if (btn.props['aria-expanded'] !== 'true') btn.props.onClick()
  }
  let archived = []
  const base = {
    loading: false, error: null, draft: '', setDraft() {}, sending: false, onSend: async () => {},
    onWake: null, wakeNote: '', onBack: null, repo: 'acme/chat', reactionsEnabled: true, viewerLogin: 'octocat', onRefresh: () => {},
    detail: { number: 7, thread: { number: 7, title: 'T', author: 'octocat', state: 'open', createdAt: iso(600), body: '' }, comments: [] },
  }
  // threadActions returns the { channel, issue } envelope; ThreadView takes the halves separately.
  const mkActions = (over) => mod3.threadActions('threads', base.detail.thread, {
    archived: archived.includes('acme/chat#7'), onArchive: () => { archived = mod3.toggleArchived(archived, 'acme/chat#7') }, ...over,
  }).issue
  // Viewer can write → both close and archive.
  let t3 = R3.render(mod3.ThreadView, { ...base, issueActions: mkActions({ canWrite: true }) })
  open(t3); t3 = R3.render(mod3.ThreadView, { ...base, issueActions: mkActions({ canWrite: true }) })
  let labels = headLabels(t3)
  assert.ok(labels.includes('关闭 Issue'), 'writer sees 关闭 Issue')
  assert.ok(labels.includes('归档'), 'archive is offered')
  // Archive toggles locally and the item flips to 取消归档.
  find(find(t3, byClass('rl-thread-head')), (n) => n.props.role === 'menuitem' && n.children.join('').includes('归档') && !n.children.join('').includes('取消')).props.onClick()
  assert.deepEqual(archived, ['acme/chat#7'], 'archive key stored')
  t3 = R3.render(mod3.ThreadView, { ...base, issueActions: mkActions({ canWrite: true }) })
  open(t3); t3 = R3.render(mod3.ThreadView, { ...base, issueActions: mkActions({ canWrite: true }) })
  labels = headLabels(t3)
  assert.ok(labels.includes('取消归档'), 'archived thread offers 取消归档')
  // Read-only viewer → archive only, no close. (Still archived from above,
  // so the item reads 取消归档.)
  let t4 = R3.render(mod3.ThreadView, { ...base, issueActions: mkActions({ canWrite: false }) })
  open(t4); t4 = R3.render(mod3.ThreadView, { ...base, issueActions: mkActions({ canWrite: false }) })
  labels = headLabels(t4)
  assert.ok(!labels.includes('关闭 Issue'), 'read-only viewer does not see 关闭 Issue')
  assert.ok(labels.includes('取消归档'), 'read-only viewer still sees the archive item')
  // Channel → archive + edit + pin, never close.
  const chA = mod3.threadActions('channels', { number: 3, state: 'open', title: '#lobby' }, { onEdit() {}, onTogglePin() {}, onArchive() {}, canWrite: true }).channel
  let t5 = R3.render(mod3.ThreadView, { ...base, channelActions: chA })
  open(t5); t5 = R3.render(mod3.ThreadView, { ...base, channelActions: chA })
  labels = headLabels(t5)
  assert.ok(labels.includes('归档') && labels.includes('编辑频道') && labels.includes('置顶'), 'channel menu: archive, edit, pin')
  assert.ok(labels.includes('邀请成员'), 'channel menu offers 邀请成员')
  assert.ok(!labels.some((l) => l.includes('关闭')), 'channel menu never closes the underlying issue')
}

// ---- 13. invite into a channel: menu → panel → one tap on a collaborator ----
// The panel turns "bring someone in" into one click per person: collaborators
// who are not in the channel yet appear as chips; the server does repo
// invitation + channel membership in one call and the panel reports the
// one thing the human cannot see from here — "waiting to accept".
{
  const R8 = makeReact()
  const mod8 = captured.factory((n) => { if (n === 'react') return R8.React; throw new Error(n) })
  const invited = []
  let note = ''
  const fx = props([{ id: 1, author: 'octocat', body: 'i2', createdAt: iso(95) }])
  const mk = () => ({ ...fx, viewerLogin: 'octocat', channelActions: mod8.threadActions('channels', { number: 21, state: 'open', title: '#lobby', assignees: ['octocat', 'bob'] }, {
    onEdit() {}, onArchive() {}, onTogglePin() {},
    onInvite: (login) => { invited.push(login) },
    inviteNote: note, inviting: false,
    collaborators: ['octocat', 'alice', 'bob', 'chen'],
  }).channel })
  let t = R8.render(mod8.ThreadView, mk())
  // Menu → 邀请成员 opens the inline panel.
  find(t, (n) => n.type === 'button' && n.props['aria-label'] === '更多').props.onClick()
  t = R8.render(mod8.ThreadView, mk())
  find(t, (n) => n.type === 'button' && n.props.role === 'menuitem' && JSON.stringify(n).includes('邀请成员')).props.onClick()
  t = R8.render(mod8.ThreadView, mk())
  const panel = find(t, byClass('rl-invite'))
  assert.ok(panel, 'invite panel opens')
  const s = JSON.stringify(panel)
  // Chips: collaborators minus the viewer and minus existing members.
  assert.ok(s.includes('@alice') && s.includes('@chen'), 'non-member collaborators offered as chips')
  assert.ok(!s.includes('"@bob"') && !s.includes('"@octocat"'), 'viewer and existing members not offered as chips')
  assert.ok(!/邮箱|email/i.test(s), 'no email field: GitHub resolves logins only')
  // One tap invites.
  find(panel, (n) => n.type === 'button' && n.children[0] === '@alice').props.onClick()
  assert.deepEqual(invited, ['alice'], 'tapping a chip calls onInvite(login)')
  // A note from the server (waiting to accept) is shown verbatim.
  note = '已邀请 @alice：TA 需要在 GitHub 上接受仓库邀请，然后装上 Relay 就能进这个频道'
  t = R8.render(mod8.ThreadView, mk())
  const noteEl = find(t, (n) => n.props && n.props.role === 'status' && /已邀请 @alice/.test(JSON.stringify(n)))
  assert.ok(noteEl, 'the waiting-to-accept note is surfaced')
  // Typing a login and submitting invites that login (what the form does).
  const form = find(t, (n) => n.type === 'form' && n.props.className === 'rl-invite-form')
  assert.ok(form, 'username form present')
  let prevented = false
  form.props.onSubmit({ preventDefault() { prevented = true }, target: null })
  assert.equal(prevented, true, 'submit does not navigate')
  // Everyone already in → the hint says so instead of an empty chip row.
  const full = mod8.threadActions('channels', { number: 21, state: 'open', title: '#lobby', assignees: ['octocat', 'alice', 'bob', 'chen'] }, {
    onEdit() {}, onArchive() {}, onTogglePin() {}, onInvite() {}, collaborators: ['octocat', 'alice', 'bob', 'chen'],
  }).channel
  // Fresh hook table: the previous scenario left inviteOpen=true, and a
  // panel that is already open has no reason to re-open the menu.
  const R9 = makeReact()
  const mod9 = captured.factory((n) => { if (n === 'react') return R9.React; throw new Error(n) })
  let tf = R9.render(mod9.ThreadView, { ...fx, viewerLogin: 'octocat', channelActions: full })
  find(tf, (n) => n.type === 'button' && n.props['aria-label'] === '更多').props.onClick()
  tf = R9.render(mod9.ThreadView, { ...fx, viewerLogin: 'octocat', channelActions: full })
  find(tf, (n) => n.type === 'button' && n.props.role === 'menuitem' && JSON.stringify(n).includes('邀请成员')).props.onClick()
  tf = R9.render(mod9.ThreadView, { ...fx, viewerLogin: 'octocat', channelActions: full })
  assert.ok(/协作者都在了/.test(JSON.stringify(find(tf, byClass('rl-invite')))), 'full channel: hint instead of empty chips')

  // Organization repo → the form takes an email and routes it to the org invite.
  const R10 = makeReact()
  const mod10 = captured.factory((n) => { if (n === 'react') return R10.React; throw new Error(n) })
  const mailed = [], named = []
  const orgA = mod10.threadActions('channels', { number: 21, state: 'open', title: '#lobby', assignees: ['octocat'] }, {
    onEdit() {}, onArchive() {}, onTogglePin() {},
    onInvite: (l) => named.push(l),
    onInviteEmail: (e) => mailed.push(e), org: 'dsh-relay',
    collaborators: ['octocat'],
  }).channel
  const openInvite = async (R, mod, actions, extra = {}) => {
    let t = R.render(mod.ThreadView, { ...fx, viewerLogin: 'octocat', channelActions: actions, ...extra })
    find(t, (n) => n.type === 'button' && n.props['aria-label'] === '更多').props.onClick()
    t = R.render(mod.ThreadView, { ...fx, viewerLogin: 'octocat', channelActions: actions, ...extra })
    find(t, (n) => n.type === 'button' && n.props.role === 'menuitem' && JSON.stringify(n).includes('邀请成员')).props.onClick()
    return R.render(mod.ThreadView, { ...fx, viewerLogin: 'octocat', channelActions: actions, ...extra })
  }
  let to = await openInvite(R10, mod10, orgA)
  const input = find(to, (n) => n.type === 'input' && /邮箱/.test(n.props.placeholder || ''))
  assert.ok(input, 'org repo: the input advertises email')
  assert.ok(/dsh-relay/.test(JSON.stringify(find(to, byClass('rl-invite')))), 'org repo: the hint names the organization')
  // Type an email → submit → onInviteEmail, not onInvite.
  to = R10.render(mod10.ThreadView, { ...fx, viewerLogin: 'octocat', channelActions: orgA, inviteDraftOverride: undefined })
  input.props.onChange({ target: { value: 'new@example.com' } })
  to = R10.render(mod10.ThreadView, { ...fx, viewerLogin: 'octocat', channelActions: orgA })
  find(to, (n) => n.type === 'form').props.onSubmit({ preventDefault() {} })
  assert.deepEqual(mailed, ['new@example.com'], 'email → org invitation path')
  assert.deepEqual(named, [], 'no username invite for an email')
  // A username on an org repo still goes the username path.
  const inp2 = find(to, (n) => n.type === 'input' && /邮箱/.test(n.props.placeholder || ''))
  inp2.props.onChange({ target: { value: 'alice' } })
  to = R10.render(mod10.ThreadView, { ...fx, viewerLogin: 'octocat', channelActions: orgA })
  find(to, (n) => n.type === 'form').props.onSubmit({ preventDefault() {} })
  assert.deepEqual(named, ['alice'], 'username on an org repo → direct channel add')
  // Personal repo (org: null): no email hint, placeholder says username only.
  const R11 = makeReact()
  const mod11 = captured.factory((n) => { if (n === 'react') return R11.React; throw new Error(n) })
  const persA = mod11.threadActions('channels', { number: 21, state: 'open', title: '#lobby', assignees: ['octocat'] }, {
    onEdit() {}, onArchive() {}, onTogglePin() {}, onInvite() {}, onInviteEmail: null, org: null, collaborators: ['octocat'],
  }).channel
  const tp = await openInvite(R11, mod11, persA)
  const pin = find(tp, (n) => n.type === 'input')
  assert.equal(pin.props.placeholder, 'GitHub 用户名', 'personal repo: username only')
  assert.ok(!/组织/.test(JSON.stringify(find(tp, byClass('rl-invite')))), 'personal repo: no org hint')
}

// ---- 11. reply: passes the answered author so the composer can notify them --
// ThreadView itself does not prefix "@author" — the composer does, using the
// second onSend argument. Here we only check ThreadView hands it over.
{
  const R5 = makeReact()
  const mod5 = captured.factory((n) => { if (n === 'react') return R5.React; throw new Error(n) })
  const sent = []
  const fx = props([
    { id: 1, author: 'sergey', body: 'huh', createdAt: iso(95) },
    { id: 2, author: 'octocat', body: 'mine', createdAt: iso(50) },
  ])
  let t = R5.render(mod5.ThreadView, { ...fx, draft: '这个不对', onSend: async (rid, author) => { sent.push([rid, author]) } })
  // Reply to sergey's message (the first 回复 button belongs to message 1).
  find(t, byClass('rl-msg-act-reply')).props.onClick()
  t = R5.render(mod5.ThreadView, { ...fx, draft: '这个不对', onSend: async (rid, author) => { sent.push([rid, author]) } })
  assert.ok(find(t, byClass('rl-reply-banner')), 'reply banner appears')
  assert.ok(JSON.stringify(find(t, byClass('rl-reply-banner'))).includes('sergey'), 'banner names the answered author')
  // Send (⌘/Ctrl+Enter on the textarea).
  find(t, (n) => n.type === 'textarea').props.onKeyDown({ key: 'Enter', metaKey: true, preventDefault() {} })
  await new Promise((r) => setTimeout(r, 0))
  assert.deepEqual(sent, [[1, 'sergey']], 'onSend receives (rootId, answeredAuthor)')
  // A plain message (no reply target) passes no author.
  t = R5.render(mod5.ThreadView, { ...fx, draft: 'plain', onSend: async (rid, author) => { sent.push([rid, author]) } })
  find(t, (n) => n.type === 'textarea').props.onKeyDown({ key: 'Enter', metaKey: true, preventDefault() {} })
  await new Promise((r) => setTimeout(r, 0))
  assert.deepEqual(sent.at(-1), [undefined, undefined], 'a non-reply passes no target/author')
}

// ---- 12. "引用原文" toggle seeds the draft with a Markdown quote -------------
{
  const R6 = makeReact()
  const mod6 = captured.factory((n) => { if (n === 'react') return R6.React; throw new Error(n) })
  const fx = props([{ id: 1, author: 'sergey', body: 'line one\nline two', createdAt: iso(95) }])
  let draft = ''
  const setDraft = (v) => { draft = typeof v === 'function' ? v(draft) : v }
  let t = R6.render(mod6.ThreadView, { ...fx, draft, setDraft })
  find(t, byClass('rl-msg-act-reply')).props.onClick()
  t = R6.render(mod6.ThreadView, { ...fx, draft, setDraft })
  const toggle = find(t, byClass('rl-reply-quote-toggle'))
  assert.ok(toggle, 'quote-original toggle is on the banner')
  assert.equal(toggle.props['aria-pressed'], 'false', 'off by default')
  assert.equal(draft, '', 'draft untouched until toggled')
  toggle.props.onClick()
  t = R6.render(mod6.ThreadView, { ...fx, draft, setDraft })
  assert.equal(draft, '> line one\n> line two\n\n', 'toggling on seeds a Markdown quote of the answered message')
  assert.equal(find(t, byClass('rl-reply-quote-toggle')).props['aria-pressed'], 'true', 'reports pressed')
  // Toggling off does not strip what the user may already have edited around.
  find(t, byClass('rl-reply-quote-toggle')).props.onClick()
  assert.equal(draft, '> line one\n> line two\n\n', 'toggling off leaves the draft alone')
  // Toggling on with a non-empty draft never clobbers it.
  const R7 = makeReact()
  const mod7 = captured.factory((n) => { if (n === 'react') return R7.React; throw new Error(n) })
  let d2 = 'already typing'
  let u = R7.render(mod7.ThreadView, { ...fx, draft: d2, setDraft: (v) => { d2 = typeof v === 'function' ? v(d2) : v } })
  find(u, byClass('rl-msg-act-reply')).props.onClick()
  u = R7.render(mod7.ThreadView, { ...fx, draft: d2, setDraft: (v) => { d2 = typeof v === 'function' ? v(d2) : v } })
  find(u, byClass('rl-reply-quote-toggle')).props.onClick()
  assert.equal(d2, 'already typing', 'non-empty draft is never overwritten')
}

console.log('popover interactions: ok')
console.log('  own message menu    :', ownLabels.join(' · '))
console.log("  other's message menu:", otherLabels.join(' · '))
console.log('  posted reaction     :', JSON.stringify(posted))
