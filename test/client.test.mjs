// Client bundle smoke test: the browser module loads under the DSH module
// loader facade, contributes a right-sidebar tab plus a Session-header button
// (NOT a main panel that would hide the DSH conversation), and registers the
// tab body. No React runtime here — hooks are stubbed to check the initial tree.
import assert from 'node:assert/strict'
import fs from 'node:fs'

let passed = 0
const ok = (m) => { passed++; console.log('  ok  ', m) }
const t = async (m, fn) => { try { await fn(); ok(m) } catch (e) { console.error('  FAIL', m, '\n', e); process.exitCode = 1 } }

console.log('client module')

let captured = null
globalThis.window = { __ModuleLoader__: { load(def) { captured = def } } }
const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
// The browser loads it as a module-loader registration (classic script).
new Function(src)()
assert.ok(captured, 'window.__ModuleLoader__.load was called')

await t('loader registration uses the package name as id', () => {
  assert.equal(captured.id, '@local/dsh-github-chat')
  assert.equal(typeof captured.factory, 'function')
})

const makeReact = () => {
  let idx = 0
  const initials = [
    { phase: 'loading' }, '', '', [], false, '', null, null, false, '', '', false, '', false, // 15 useState
    'threads', '', [], false, '', false, false, // mode, threadRepo, channels, channelsLoading, channelsError, newChannelOpen, editingChannel
    '', null, false, '', {}, {}, [], // searchInput, searchResults, searching, searchError, readMap, muted, pinned
    false, // menuOpen
  ]
  return {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (init) => [idx < initials.length ? initials[idx++] : init, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useRef: (v) => ({ current: v }),
  }
}

/** Minimal client ctx double capturing tab definitions, slot registrations, effects and openTab calls. */
function makeClientCtx() {
  const defs = []
  const regs = []
  const effects = []
  const opened = []
  const ctx = {
    sidebarRightTabs: { register(def) { defs.push(def); return () => {} } },
    sidebarRight: { openTab(kind) { opened.push(kind); return 'tab-1' } },
    slots: {
      inject(_key, fn) { return fn() },
      register(opts, component) { regs.push({ opts, component }); return () => {} },
    },
    effect(fn) { const d = fn(); effects.push(d); return d },
  }
  return { ctx, defs, regs, effects, opened }
}

let mod = null
await t('factory returns a Cordis client plugin injecting the right-sidebar services', () => {
  mod = captured.factory((name) => {
    if (name === 'react') return makeReact()
    throw new Error('unexpected require: ' + name)
  })
  assert.deepEqual([...mod.inject].sort(), ['sidebarRight', 'sidebarRightTabs', 'slots'])
  assert.equal(typeof mod.apply, 'function')
})

await t('registers a right-sidebar tab type with a guide entry', () => {
  const c = makeClientCtx()
  mod.apply(c.ctx)
  const def = c.defs.find((d) => d.id === '@local/dsh-github-chat')
  assert.ok(def)
  assert.equal(def.kind, 'github-chat')
  assert.equal(def.title(), '仓库聊天')
  assert.ok(Array.isArray(def.guide) && def.guide.length === 1)
  assert.equal(def.guide[0].title(), '仓库聊天')
  assert.ok(def.guide[0].description().includes('issue'))
})

await t('registers the tab body under sidebar.right.pane.tab keyed by the definition id', () => {
  const c = makeClientCtx()
  mod.apply(c.ctx)
  const body = c.regs.find((r) => r.opts.name === 'sidebar.right.pane.tab')
  assert.ok(body)
  assert.equal(body.opts.key, '@local/dsh-github-chat')
  assert.equal(typeof body.component, 'function')
})

await t('adds a Session-header action button that opens the tab via sidebarRight.openTab', () => {
  const c = makeClientCtx()
  mod.apply(c.ctx)
  const action = c.regs.find((r) => r.opts.name === 'conversation.session.header.actions')
  assert.ok(action)
  assert.equal(action.opts.id, 'github-chat-open')
  assert.equal(typeof action.opts.inject, 'function')
  const face = action.opts.inject()
  face.open()
  assert.deepEqual(c.opened, ['github-chat'])

  // the button itself is a plain <button> whose click calls open()
  let clicks = 0
  const tree = action.component({ open: () => { clicks++ } })
  assert.equal(tree.type, 'button')
  tree.props.onClick()
  assert.equal(clicks, 1)
})

await t('does NOT take over the main panel or the left sidebar (conversation stays visible)', () => {
  const c = makeClientCtx()
  mod.apply(c.ctx)
  assert.equal(c.regs.some((r) => r.opts.name === 'main'), false)
  assert.equal(c.regs.some((r) => r.opts.name === 'sidebar.panellist'), false)
})

await t('ChatPanel initial render produces a loading element (hooks discipline)', () => {
  const c = makeClientCtx()
  mod.apply(c.ctx)
  const panel = c.regs.find((r) => r.opts.name === 'sidebar.right.pane.tab').component
  const tree = panel({})
  assert.ok(tree && tree.type === 'div')
  const text = JSON.stringify(tree)
  assert.match(text, /正在连接/)
})

await t('registers the read-only branches tab type, guide entry and body', () => {
  const c = makeClientCtx()
  mod.apply(c.ctx)
  const def = c.defs.find((d) => d.id === '@local/dsh-github-chat/branches')
  assert.ok(def)
  assert.equal(def.kind, 'github-branches')
  assert.equal(def.title(), '分支')
  assert.ok(Array.isArray(def.guide) && def.guide.length === 1)
  const body = c.regs.find((r) => r.opts.name === 'sidebar.right.pane.tab' && r.opts.key === '@local/dsh-github-chat/branches')
  assert.ok(body)
  assert.equal(typeof body.component, 'function')
})

await t('the chat tab body is injected with an openBranches action', () => {
  const c = makeClientCtx()
  mod.apply(c.ctx)
  const chatBody = c.regs.find((r) => r.opts.name === 'sidebar.right.pane.tab' && r.opts.key === '@local/dsh-github-chat')
  assert.equal(typeof chatBody.opts.inject, 'function')
  chatBody.opts.inject().openBranches()
  assert.deepEqual(c.opened, ['github-branches'])
})

await t('apply injects the scoped stylesheet when a document is available', () => {
  const c = makeClientCtx()
  const appended = []
  const prev = globalThis.document
  globalThis.document = {
    createElement() { return { attrs: {}, setAttribute(k, v) { this.attrs[k] = v }, textContent: '', remove() {} } },
    head: { appendChild(el) { appended.push(el) } },
  }
  try {
    mod.apply(c.ctx)
    assert.equal(appended.length, 1)
    assert.ok(appended[0].textContent.includes('@container ghc'))
    assert.ok(appended[0].textContent.includes('.ghc-sidebar-scroll'))
    assert.ok(appended[0].textContent.includes('.ghc-workspace-select'))
    assert.ok(appended[0].textContent.includes('.ghc-body.has-selection .ghc-sidebar'))
    assert.ok(appended[0].textContent.includes('.ghc-back'))
    assert.ok(appended[0].textContent.includes('prefers-reduced-motion'))
    assert.ok(appended[0].textContent.includes('focus-visible'))
    // regression: the form-control reset must not out-rank .ghc-btn-primary's color
    assert.ok(appended[0].textContent.includes(':where(button, input, select, textarea)'))
    assert.equal(appended[0].textContent.includes('.ghc-root button, .ghc-root input'), false)
  } finally {
    if (prev === undefined) delete globalThis.document
    else globalThis.document = prev
  }
})

await t('registers the members tab type, guide entry and body; chat body gets openMembers', () => {
  const c = makeClientCtx()
  mod.apply(c.ctx)
  const def = c.defs.find((d) => d.id === '@local/dsh-github-chat/members')
  assert.ok(def)
  assert.equal(def.kind, 'github-members')
  assert.equal(def.title(), '成员')
  const body = c.regs.find((r) => r.opts.name === 'sidebar.right.pane.tab' && r.opts.key === '@local/dsh-github-chat/members')
  assert.ok(body)
  assert.equal(typeof body.component, 'function')
  const chatBody = c.regs.find((r) => r.opts.name === 'sidebar.right.pane.tab' && r.opts.key === '@local/dsh-github-chat')
  chatBody.opts.inject().openMembers()
  assert.deepEqual(c.opened, ['github-members'])
})

// ---- repository selection precedence (pure) --------------------------------

await t('chooseRepo: a manual pick wins over everything and sticks', () => {
  const r = mod.chooseRepo({ chatRepo: 'acme/chat', repos: ['a/b'], projectRepo: 'x/y', manual: 'me/picked', hasSession: true })
  assert.deepEqual(r, { repo: 'me/picked', source: 'manual' })
})
await t('chooseRepo: a project remote wins over chatRepo — different projects have different channels', () => {
  const r = mod.chooseRepo({ chatRepo: 'acme/chat', repos: ['a/b'], projectRepo: 'x/y', manual: '', hasSession: true })
  assert.deepEqual(r, { repo: 'x/y', source: 'project' })
  const r2 = mod.chooseRepo({ chatRepo: 'acme/chat', repos: ['a/b'], projectRepo: 'gitee:o/r', manual: '', hasSession: true })
  assert.deepEqual(r2, { repo: 'gitee:o/r', source: 'project' })
})
await t('chooseRepo: chatRepo is the fallback for Sessions without a project remote', () => {
  const r = mod.chooseRepo({ chatRepo: 'acme/chat', repos: ['a/b'], projectRepo: '', manual: '', hasSession: true })
  assert.deepEqual(r, { repo: 'acme/chat', source: 'default' })
})
await t('chooseRepo: otherwise a Session follows its own git remote', () => {
  const r = mod.chooseRepo({ chatRepo: '', repos: ['a/b'], projectRepo: 'x/y', manual: '', hasSession: true })
  assert.deepEqual(r, { repo: 'x/y', source: 'project' })
})
await t('chooseRepo: two unrelated non-git Sessions both resolve to nothing, never to repos[0]', () => {
  const r = mod.chooseRepo({ chatRepo: '', repos: ['a/b'], projectRepo: '', manual: '', hasSession: true })
  assert.deepEqual(r, { repo: '', source: '' })
})
await t('chooseRepo: only a panel with no Session falls back to config.repos[0]', () => {
  assert.deepEqual(mod.chooseRepo({ chatRepo: '', repos: ['a/b', 'c/d'], projectRepo: '', manual: '', hasSession: false }), { repo: 'a/b', source: 'default' })
  assert.deepEqual(mod.chooseRepo({ chatRepo: '', repos: [], projectRepo: '', manual: '', hasSession: false }), { repo: '', source: '' })
})
await t('chooseRepo is exported for the derived effect', () => {
  assert.equal(typeof mod.chooseRepo, 'function')
})

// ---- pinned channels (pure) ------------------------------------------------

await t('togglePinned: adds an unpinned key and keeps existing order', () => {
  assert.deepEqual(mod.togglePinned(['a#1', 'b#2'], 'c#3'), ['a#1', 'b#2', 'c#3'])
})
await t('togglePinned: removes a pinned key', () => {
  assert.deepEqual(mod.togglePinned(['a#1', 'b#2'], 'a#1'), ['b#2'])
})
await t('togglePinned: ignores duplicates and non-strings', () => {
  assert.deepEqual(mod.togglePinned(['a#1', 'a#1', 42, null], 'a#1'), [])
  assert.deepEqual(mod.togglePinned(undefined, 'x#1'), ['x#1'])
})

await t('renderMarkdown: with a mention renderer, @names become whatever it returns (bare login, no @)', () => {
  const made = []
  const tree = mod.renderMarkdown('ping @alice and @bob.x', 'k', { mention: (login) => { made.push(login); return { type: 'AuthorButton', props: { login } } } })
  assert.deepEqual(made, ['alice', 'bob.x'])
  const json = JSON.stringify(tree)
  assert.ok(json.includes('"type":"AuthorButton"'))
  assert.ok(!json.includes('"className":"ghc-mention"'), 'the plain mention span is gone when a renderer is given')
})
await t('renderMarkdown: without a mention renderer, @names stay the plain span (other callers unchanged)', () => {
  const tree = mod.renderMarkdown('hi @alice', 'k')
  assert.ok(JSON.stringify(tree).includes('ghc-mention'))
})

await t('renderMarkdown renders headings, bold, code, lists, fences, quotes and mentions', () => {
  const tree = mod.renderMarkdown('## 标题\n\n**bold** and `code` @bob\n\n- one\n- two\n\n```js\nlet x = 1\n```\n\n> quote')
  const json = JSON.stringify(tree)
  assert.ok(json.includes('strong'))
  assert.ok(json.includes('ghc-codeblock'))
  assert.ok(json.includes('blockquote'))
  assert.ok(json.includes('ul'))
  assert.ok(json.includes('ghc-mention'))
  assert.ok(json.includes('ghc-md-heading'))
  assert.ok(json.includes('标题'))
})

// ---- relative time (pure) -------------------------------------------------

await t('relativeWhen: minutes and hours read as relative, with a full-time fallback', () => {
  const now = Date.parse('2026-12-19T21:30:00+08:00')
  const at = (iso) => mod.relativeWhen(iso, now)
  assert.equal(at('2026-12-19T21:29:40+08:00'), '刚刚')
  assert.equal(at('2026-12-19T21:12:00+08:00'), '18 分钟前')
  assert.equal(at('2026-12-19T21:31:00+08:00'), '刚刚', 'a slightly future timestamp (clock skew) is not negative')
  // Same calendar day → clock time even when hours old (Slack rule) …
  assert.equal(at('2026-12-19T08:05:00+08:00'), '08:05')
  assert.equal(at('2026-12-19T14:30:00+08:00'), '14:30')
  // … yesterday but within 24h → hours, not a bare clock time …
  // (only reachable shortly after midnight, so pivot the clock there)
  assert.equal(mod.relativeWhen('2026-12-18T22:00:00+08:00', Date.parse('2026-12-19T02:00:00+08:00')), '4 小时前')
  // … older → date + clock time, with the year only when it differs.
  assert.equal(at('2026-12-17T08:05:00+08:00'), '12-17 08:05')
  assert.equal(at('2025-12-17T08:05:00+08:00'), '2025-12-17 08:05')
})
await t('relativeWhen: empty and garbage input render as empty, never "Invalid Date"', () => {
  assert.equal(mod.relativeWhen(''), '')
  assert.equal(mod.relativeWhen(null), '')
  assert.equal(mod.relativeWhen('not-a-date'), '')
})

// ---- day dividers (pure) ---------------------------------------------------

// ---- user card placement (pure) -------------------------------------------------

await t('userCardAnchor: opens below the name when there is room', () => {
  const a = mod.userCardAnchor({ top: 100, bottom: 118, left: 40 }, 1000, 800)
  assert.equal(a.flip, false)
  assert.equal(a.top, 124)
  assert.equal(a.left, 40)
})
await t('userCardAnchor: flips above when the card would run off the bottom', () => {
  const a = mod.userCardAnchor({ top: 700, bottom: 718, left: 40 }, 1000, 760)
  assert.equal(a.flip, true)
  assert.equal(a.top, 700 - 6 - mod.USER_CARD_H)
})
await t('userCardAnchor: is nudged left so it never leaves the viewport, and never goes negative', () => {
  assert.equal(mod.userCardAnchor({ top: 10, bottom: 28, left: 950 }, 1000, 800).left, 1000 - 288 - 8)
  assert.equal(mod.userCardAnchor({ top: 10, bottom: 28, left: -50 }, 1000, 800).left, 8)
})

// ---- repo web URL (pure) -------------------------------------------------------

await t('repoWebUrl: bare owner/name goes to github.com', () => {
  assert.equal(mod.repoWebUrl('acme/widget'), 'https://github.com/acme/widget')
})
await t('repoWebUrl: a gitee: prefix goes to gitee.com and is stripped from the path', () => {
  assert.equal(mod.repoWebUrl('gitee:acme/widget'), 'https://gitee.com/acme/widget')
  assert.equal(mod.repoWebUrl('github:acme/widget'), 'https://github.com/acme/widget')
})
await t('repoWebUrl: an empty repo yields no link', () => {
  assert.equal(mod.repoWebUrl(''), '')
  assert.equal(mod.repoWebUrl(null), '')
})

// ---- user card (pure) ---------------------------------------------------------

await t('userCardFacts: counts a member\'s messages in the current thread and resolves their profile', () => {
  const comments = [
    { author: 'octocat', body: 'a' }, { author: 'alice', body: 'b' }, { author: 'octocat', body: 'c' },
  ]
  const members = [{ login: 'octocat', name: 'Octo', avatarUrl: 'https://a/x.png', url: 'https://github.com/octocat' }]
  const f = mod.userCardFacts('octocat', comments, members)
  assert.equal(f.login, 'octocat')
  assert.equal(f.displayName, 'Octo')
  assert.equal(f.avatarUrl, 'https://a/x.png')
  assert.equal(f.profileUrl, 'https://github.com/octocat')
  assert.equal(f.messageCount, 2)
})
await t('userCardFacts: a non-collaborator still gets a profile URL from the provider base, never an avatar', () => {
  const f = mod.userCardFacts('bob', [{ author: 'bob' }], [], 'https://gitee.com')
  assert.equal(f.avatarUrl, '')
  assert.equal(f.displayName, 'bob')
  assert.equal(f.profileUrl, 'https://gitee.com/bob')
  assert.equal(f.messageCount, 1)
})
await t('userCardFacts: an empty or missing login yields null so no card is shown', () => {
  assert.equal(mod.userCardFacts('', [], []), null)
  assert.equal(mod.userCardFacts(null, [], []), null)
})

// ---- thread actions (pure) --------------------------------------------------

await t('threadActions: a channel gets edit/pin/subscribe AND archive (local); still no GitHub close', () => {
  const a = mod.threadActions('channels', { number: 7, state: 'open', title: '#lobby' }, {})
  assert.ok(a.channel)
  assert.equal(typeof a.channel.onEdit, 'function')
  assert.equal(typeof a.channel.onTogglePin, 'function')
  assert.equal(a.channel.pinned, false)
  // Archive is a local, personal list preference — so it exists for channels
  // too, and needs no write permission on the repo.
  assert.equal(typeof a.channel.onArchive, 'function')
  assert.equal(a.channel.archived, false)
  assert.equal(a.channel.canClose, false, 'closing the underlying issue is not offered for a channel')
  assert.equal(a.issue, null)
})
await t('threadActions: an issue gets close/reopen; a PR gets it too', () => {
  const h = {}
  const issue = mod.threadActions('threads', { number: 12, state: 'open', isPull: false }, h)
  assert.ok(issue.issue)
  assert.equal(issue.issue.closed, false)
  assert.equal(typeof issue.issue.onToggle, 'function')
  assert.equal(typeof issue.issue.onArchive, 'function', 'issues can be archived locally as well')
  assert.equal(issue.issue.archived, false)
  assert.equal(issue.channel, null)
  const pr = mod.threadActions('threads', { number: 13, state: 'closed', isPull: true }, h)
  assert.ok(pr.issue)
  assert.equal(pr.issue.closed, true)
})
await t('threadActions: state closed or rejected both read as closed', () => {
  assert.equal(mod.threadActions('threads', { number: 1, state: 'rejected' }, {}).issue.closed, true)
})
await t('threadActions: the GitHub close action is hidden when the viewer cannot write', () => {
  // In someone else's repo (push: false) "关闭 Issue" would 404/403; only the
  // local archive is offered.
  const a = mod.threadActions('threads', { number: 12, state: 'open' }, { canWrite: false })
  assert.equal(a.issue.canClose, false)
  assert.equal(typeof a.issue.onArchive, 'function')
  const w = mod.threadActions('threads', { number: 12, state: 'open' }, { canWrite: true })
  assert.equal(w.issue.canClose, true)
})
await t('threadActions: archived reflects the caller-supplied local state', () => {
  const a = mod.threadActions('threads', { number: 12, state: 'open' }, { archived: true })
  assert.equal(a.issue.archived, true)
  const c = mod.threadActions('channels', { number: 7, state: 'open' }, { archived: true })
  assert.equal(c.channel.archived, true)
})

// ---- archive store (pure + localStorage) -------------------------------------

await t('toggleArchived: adds and removes a repo-scoped key', () => {
  assert.deepEqual(mod.toggleArchived(['a#1'], 'b#2'), ['a#1', 'b#2'])
  assert.deepEqual(mod.toggleArchived(['a#1', 'b#2'], 'a#1'), ['b#2'])
  assert.deepEqual(mod.toggleArchived(undefined, 'x#1'), ['x#1'])
})
await t('archivedStore: persists under its own localStorage key, separate from pinned', () => {
  const store = {}
  const prev = globalThis.localStorage
  globalThis.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v) },
  }
  try {
    const s = mod.archivedStore()
    assert.deepEqual(s.read(), [])
    s.write(['a#1', 'b#2'])
    assert.deepEqual(s.read(), ['a#1', 'b#2'])
    assert.ok('dsh-github-chat/archived' in store, 'its own key')
    assert.equal('dsh-github-chat/pinned' in store, false, 'pinned untouched')
  } finally {
    if (prev === undefined) delete globalThis.localStorage
    else globalThis.localStorage = prev
  }
})
await t('sortForList: pinned first, then subscribed, then the rest; archived last', () => {
  const rows = [
    { number: 1, title: 'plain', subscribed: false },
    { number: 2, title: 'arch', subscribed: true },
    { number: 3, title: 'sub', subscribed: true },
    { number: 4, title: 'pin', subscribed: false },
  ]
  const isPinned = (n) => n === 4
  const isArchived = (n) => n === 2
  const sorted = mod.sortForList(rows, isPinned, isArchived).map((r) => r.number)
  assert.deepEqual(sorted, [4, 3, 1, 2])
})
await t('partitionByArchive: hidden archive count is reported so the list can offer "已归档 · N"', () => {
  const rows = [{ number: 1 }, { number: 2 }, { number: 3 }]
  const isArchived = (n) => n !== 1
  const { visible, archived } = mod.partitionByArchive(rows, isArchived)
  assert.deepEqual(visible.map((r) => r.number), [1])
  assert.equal(archived.length, 2)
})

// ---- reply banner (pure) ---------------------------------------------------

await t('replyBannerLabel: names the author AND the message being answered, not the author alone', () => {
  assert.equal(mod.replyBannerLabel({ author: 'octocat', body: 'i2' }), 'octocat：i2')
})
await t('replyBannerLabel: collapses whitespace and clips long bodies to one line', () => {
  assert.equal(mod.replyBannerLabel({ author: 'a', body: '  first\n  second   line  ' }), 'a：first second line')
  const long = 'x'.repeat(200)
  const label = mod.replyBannerLabel({ author: 'a', body: long })
  assert.ok(label.length < 100, 'clipped: ' + label.length)
  assert.ok(label.endsWith('…'))
})
await t('replyBannerLabel: an empty body still names the author', () => {
  assert.equal(mod.replyBannerLabel({ author: 'a', body: '' }), '回复 a')
  assert.equal(mod.replyBannerLabel({ author: 'a' }), '回复 a')
})

await t('dayDividers: a pill sits before the first root of each new day, but never before the very first root', () => {
  const now = Date.parse('2026-12-19T21:30:00+08:00')
  const roots = [
    { id: 1, createdAt: '2026-12-17T10:00:00+08:00' },
    { id: 2, createdAt: '2026-12-17T18:00:00+08:00' },
    { id: 3, createdAt: '2026-12-18T09:00:00+08:00' },
    { id: 4, createdAt: '2026-12-19T20:00:00+08:00' },
    { id: 5, createdAt: '2026-12-19T21:00:00+08:00' },
  ]
  assert.deepEqual(mod.dayDividers(roots, now), new Map([
    [2, '昨天'],
    [3, '今天'],
  ]))
})
await t('dayDividers: a single day of messages shows no pill at all', () => {
  const now = Date.parse('2026-12-19T21:30:00+08:00')
  assert.deepEqual(mod.dayDividers([{ id: 1, createdAt: '2026-12-19T08:00:00+08:00' }, { id: 2, createdAt: '2026-12-19T09:00:00+08:00' }], now), new Map())
  assert.deepEqual(mod.dayDividers([{ id: 1, createdAt: '2026-12-18T09:00:00+08:00' }], now), new Map())
  assert.deepEqual(mod.dayDividers([{ id: 1, createdAt: '2025-03-05T09:00:00+08:00' }], now), new Map())
})
await t('dayDividers: when the day does change, labels read 昨天 / 今天 / full date with weekday', () => {
  const now = Date.parse('2026-12-19T21:30:00+08:00')
  const two = [{ id: 1, createdAt: '2026-12-18T09:00:00+08:00' }, { id: 2, createdAt: '2026-12-19T09:00:00+08:00' }]
  assert.equal(mod.dayDividers(two, now).get(1), '今天')
  const old = [{ id: 1, createdAt: '2025-03-05T09:00:00+08:00' }, { id: 2, createdAt: '2026-12-19T09:00:00+08:00' }]
  assert.equal(mod.dayDividers(old, now).get(1), '今天')
})
await t('dayDividers: empty, missing and invalid dates never throw and never add a pill', () => {
  assert.deepEqual(mod.dayDividers([], 0), new Map())
  assert.deepEqual(mod.dayDividers([{ id: 1 }, { id: 2, createdAt: 'nope' }], 0), new Map())
})

// ---- repo status strip (pure) ---------------------------------------------

await t('repoStatus: following the project is the anchor — accent tone, project label', () => {
  const s = mod.repoStatus({ repo: 'x/y', repoSource: 'project', projectRepo: 'x/y' })
  assert.equal(s.tone, 'anchor')
  assert.equal(s.label, '当前项目')
  assert.equal(s.showBack, false)
})
await t('repoStatus: the configured default is an anchor too, but labelled default', () => {
  const s = mod.repoStatus({ repo: 'acme/chat', repoSource: 'default', projectRepo: '' })
  assert.equal(s.tone, 'anchor')
  assert.equal(s.label, '默认')
  assert.equal(s.showBack, false)
})
await t('repoStatus: a manual pick with a project to return to is a deviation — quiet tone, back action', () => {
  const s = mod.repoStatus({ repo: 'me/other', repoSource: 'manual', projectRepo: 'x/y' })
  assert.equal(s.tone, 'deviated')
  assert.equal(s.label, '已切换')
  assert.equal(s.showBack, true)
  assert.equal(s.backTo, 'x/y')
})
await t('repoStatus: in a non-git Session the configured default is the anchor to return to', () => {
  // Review P0: the default repo must be a return target, otherwise re-picking
  // it from the select lands on "已切换" with the anchor look unreachable.
  const s = mod.repoStatus({ repo: 'me/other', repoSource: 'manual', projectRepo: '', chatRepo: 'acme/chat' })
  assert.equal(s.tone, 'deviated')
  assert.equal(s.showBack, true)
  assert.equal(s.backTo, 'acme/chat')
  assert.equal(s.backLabel, '← 回到默认')
})
await t('repoStatus: the project wins over the default as the return target', () => {
  const s = mod.repoStatus({ repo: 'me/other', repoSource: 'manual', projectRepo: 'x/y', chatRepo: 'acme/chat' })
  assert.equal(s.backTo, 'x/y')
  assert.equal(s.backLabel, '← 回到当前项目')
})
await t('repoStatus: a manual pick with no project and no default is quiet and offers no dead back action', () => {
  const s = mod.repoStatus({ repo: 'me/other', repoSource: 'manual', projectRepo: '' })
  assert.equal(s.tone, 'deviated')
  assert.equal(s.showBack, false)
})
await t('repoStatus: expose which repo/source the back action restores so the picker can reuse it', () => {
  const s = mod.repoStatus({ repo: 'me/other', repoSource: 'manual', projectRepo: '', chatRepo: 'acme/chat' })
  assert.deepEqual(s.anchor, { repo: 'acme/chat', source: 'default' })
  const p = mod.repoStatus({ repo: 'me/other', repoSource: 'manual', projectRepo: 'x/y', chatRepo: 'acme/chat' })
  assert.deepEqual(p.anchor, { repo: 'x/y', source: 'project' })
  assert.equal(mod.repoStatus({ repo: 'me/other', repoSource: 'manual', projectRepo: '', chatRepo: '' }).anchor, null)
})
await t('repoStatus: an empty repo renders nothing', () => {
  assert.equal(mod.repoStatus({ repo: '', repoSource: '', projectRepo: 'x/y' }).tone, 'none')
})
await t('repoStatus: following the project while the Host has not answered yet is still the anchor', () => {
  // repoSource 'project' is only ever set with projectRepo, but the strip must
  // not crash or flip tone while facts are still arriving.
  const s = mod.repoStatus({ repo: 'x/y', repoSource: 'project', projectRepo: '' })
  assert.equal(s.tone, 'anchor')
  assert.equal(s.label, '当前项目')
})

// ---- shared repo state across the three tabs ---------------------------------

await t('repoStore: ChatPanel publishes repo facts; branches and members tabs receive them', () => {
  const seen = []
  const off = mod.repoStore.subscribe((s) => seen.push(s))
  mod.repoStore.set({ repo: 'a/b', repoSource: 'project', projectRepo: 'a/b', chatRepo: 'acme/chat' })
  off()
  assert.equal(seen.length, 1)
  assert.deepEqual(seen[0], { repo: 'a/b', repoSource: 'project', projectRepo: 'a/b', chatRepo: 'acme/chat' })
  assert.deepEqual(mod.repoStore.get(), { repo: 'a/b', repoSource: 'project', projectRepo: 'a/b', chatRepo: 'acme/chat' })
})
await t('repoStore: an unsubscribed listener is not called again', () => {
  let calls = 0
  const off = mod.repoStore.subscribe(() => { calls++ })
  mod.repoStore.set({ repo: 'c/d', repoSource: 'manual', projectRepo: 'a/b' })
  off()
  mod.repoStore.set({ repo: 'e/f', repoSource: 'manual', projectRepo: 'a/b' })
  assert.equal(calls, 1)
})
await t('repoStore: setting the same facts again does not notify (no refetch storm)', () => {
  let calls = 0
  const off = mod.repoStore.subscribe(() => { calls++ })
  const facts = { repo: 'g/h', repoSource: 'manual', projectRepo: 'a/b' }
  mod.repoStore.set(facts)
  mod.repoStore.set({ ...facts })
  off()
  assert.equal(calls, 1)
})
await t('repoStore: back() returns to the project when no chat panel is mounted', () => {
  let seen = null
  const off = mod.repoStore.subscribe((s) => { seen = s })
  mod.repoStore.set({ repo: 'me/other', repoSource: 'manual', projectRepo: 'x/y', chatRepo: '' })
  mod.repoStore.back()
  off()
  assert.deepEqual(seen, { repo: 'x/y', repoSource: 'project', projectRepo: 'x/y', chatRepo: '' })
})
await t('repoStore: back() falls back to the configured default in a non-git Session', () => {
  let seen = null
  const off = mod.repoStore.subscribe((s) => { seen = s })
  mod.repoStore.set({ repo: 'me/other', repoSource: 'manual', projectRepo: '', chatRepo: 'acme/chat' })
  mod.repoStore.back()
  off()
  assert.deepEqual(seen, { repo: 'acme/chat', repoSource: 'default', projectRepo: '', chatRepo: 'acme/chat' })
})
await t('repoStore: back() prefers the chat panel\'s registered handler', () => {
  let viaHandler = 0
  const offHandler = mod.repoStore.onBack(() => { viaHandler++ })
  mod.repoStore.back()
  offHandler()
  assert.equal(viaHandler, 1)
  // after unmount the store falls back to publishing directly
  const off = mod.repoStore.subscribe(() => {})
  mod.repoStore.set({ repo: 'me/other', repoSource: 'manual', projectRepo: 'x/y', chatRepo: '' })
  off()
  assert.equal(mod.repoStore.get().repoSource, 'manual')
  mod.repoStore.back()
  assert.equal(mod.repoStore.get().repoSource, 'project')
})

// ---- draft-a-reply prompt (pure) ---------------------------------------------

await t('draftPrompt: names the thread, asks for a draft with this Session\'s context, forbids file edits and sending', () => {
  const p = mod.draftPrompt({ repo: 'octocat/dsh-chat', number: '12', title: '幂等键怎么设计', author: 'companion' })
  assert.match(p, /octocat\/dsh-chat#12/)
  assert.match(p, /幂等键怎么设计/)
  assert.match(p, /起草/)
  assert.match(p, /不要改任何文件/)
  assert.match(p, /我确认后再用 gh_chat_reply 发/)
  assert.match(p, /gh_chat_read/)
  // it is written as an instruction to the Agent in THIS Session, not as a relayed notification
  assert.match(p, /我们/)
  assert.doesNotMatch(p, /GitHub mention/)
})
await t('draftPrompt: mentions the author so the Agent knows who it is answering', () => {
  const p = mod.draftPrompt({ repo: 'a/b', number: '1', title: 't', author: 'alice' })
  assert.match(p, /@alice/)
  const anon = mod.draftPrompt({ repo: 'a/b', number: '1', title: 't', author: '' })
  assert.doesNotMatch(anon, /@$/m)
})
await t('draftPrompt: a provider-qualified repo keeps its prefix so the Agent\'s tools route correctly', () => {
  const p = mod.draftPrompt({ repo: 'gitee:example-org/project', number: 'I9ABCD', title: 'x', author: 'bob' })
  assert.match(p, /gitee:example-org\/project#I9ABCD/)
})

await t('draftTarget reads title/author from the thread payload, not from the /thread envelope', () => {
  // Regression: the panel passed detail.title / detail.author, which do not
  // exist on the {repo, number, thread, comments} envelope, so the composer
  // got「undefined」instead of the channel name.
  const detail = {
    repo: 'octocat/dsh-chat', number: 3,
    thread: { number: 3, title: '#产品', author: 'octocat' },
    comments: [{ id: 1, author: 'xiaoli', body: 'hi' }, { id: 2, author: 'zhang', body: '选课接口怎么调？' }],
  }
  const target = mod.draftTarget(detail)
  assert.equal(target.title, '#产品')
  assert.equal(target.author, 'zhang', 'the one asking is the last commenter')
  assert.equal(target.repo, 'octocat/dsh-chat')
  assert.equal(target.number, 3)
  // Without comments, fall back to the issue author.
  assert.equal(mod.draftTarget({ ...detail, comments: [] }).author, 'octocat')
  // Never leak "undefined" into the prompt.
  assert.doesNotMatch(mod.draftPrompt(mod.draftTarget(detail)), /undefined/)
})

await t('effects dispose cleanly', () => {
  const c = makeClientCtx()
  mod.apply(c.ctx)
  assert.equal(c.effects.length, 12)
  for (const d of c.effects) if (typeof d === 'function') d()
})

console.log(`client module: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
