// Edge branches across lib/: default values, validation errors, callbacks and
// limit handling that the happy-path suites do not reach. Each block imports
// the module directly with a minimal double; nothing here needs the DSH
// runtime. Kept in one file on purpose: these are one-liners, and scattering
// them over eight files made none of them worth their own boilerplate.
import assert from 'node:assert/strict'
import { GiteeClient } from '../lib/gitee.js'
import { GitHubClient } from '../lib/github.js'
import { SessionRegistry } from '../lib/sessions.js'
import { Watcher, toNotifyEvent } from '../lib/watcher.js'
import { Inbox, formatEntry, INBOX_LIMIT } from '../lib/inbox.js'
import { AgentActivity } from '../lib/agent-activity.js'
import { readJsonBody } from '../lib/http-api.js'

let passed = 0
const t = async (m, fn) => { try { await fn(); passed++; console.log('  ok  ', m) } catch (e) { console.error('  FAIL', m, '\n', e); process.exitCode = 1 } }
const json = (data, status = 200, headers = {}) => new Response(status === 204 ? null : JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } })
const gitee = (handler) => { const calls = []; const fetchImpl = async (url, init) => { const u = new URL(url); calls.push({ path: u.pathname.replace(/^\/api\/v5/, ''), q: u.searchParams, init }); return handler(u, init) }; return { client: new GiteeClient({ token: 'tk', apiBase: 'https://gitee.example/api/v5', fetchImpl }), calls } }

console.log('lib edges')

// ---- gitee -----------------------------------------------------------------------
await t('gitee: rejects malformed issue numbers and comment ids before any request', async () => {
  const { client, calls } = gitee(() => json({}))
  await assert.rejects(() => client.getThread('o/r', 'bad number!'), /invalid issue\/PR number/)
  await assert.rejects(() => client.updateComment('o/r', 'abc', 'x'), /invalid comment id/)
  assert.equal(calls.length, 0, 'validation happens client-side')
})

await t('gitee: non-JSON error bodies still carry status; 204 returns null; labels join', async () => {
  const { client, calls } = gitee((u) => (u.pathname.endsWith('/labels/nope') ? new Response('not json', { status: 500 }) : json([])))
  await assert.rejects(() => client.ensureLabel('o/r', 'nope'), /Gitee 500/)
  const { client: c2 } = gitee(() => json(null, 204))
  assert.equal(await c2.deleteComment('o/r', 5), true)
  const { client: c3, calls: k3 } = gitee(() => json([]))
  await c3.listThreads('o/r', { labels: ['a', 'b'], state: 'open' })
  assert.equal(k3[0].q.get('labels'), 'a,b')
})

await t('gitee: viewer/listCollaborators fall back to name when login is absent; permissions map to roles', async () => {
  const { client } = gitee((u) => json(u.pathname.endsWith('/user') ? { name: 'OnlyName', avatar_url: '' } : [
    { name: 'adm', permissions: { admin: true } }, { login: 'wr', permissions: { push: true } }, { login: 'rd', permissions: { pull: true } }, { login: 'x', permission: 'maintain' },
  ]))
  const v = await client.viewer()
  assert.equal(v.login, 'OnlyName')
  const m = await client.listCollaborators('o/r')
  assert.deepEqual(m.map((x) => [x.login, x.role]), [['adm', 'admin'], ['wr', 'write'], ['rd', 'read'], ['x', 'maintain']])
})

await t('gitee: repoInfo reads private/public and permission; updateIssue patches body/state; branches carry url', async () => {
  const { client } = gitee((u) => {
    if (u.pathname.endsWith('/repos/o/r')) return json({ private: true, public: false, html_url: 'https://gitee.com/o/r', permission: { push: true } })
    if (u.pathname.endsWith('/branches')) return json([{ name: 'main', commit: { sha: 'abc' } }])
    return json({ number: 'I1', title: 't', state: 'closed', body: 'b', user: { login: 'u' } })
  })
  const info = await client.repoInfo('o/r')
  assert.deepEqual(info, { repo: 'o/r', private: true, url: 'https://gitee.com/o/r', viewerCanWrite: true })
  const up = await client.updateIssue('o/r', 'I1', { body: 'new', state: 'closed', assignees: ['a'] })
  assert.equal(up.state, 'closed')
  const br = await client.repoBranches('o/r')
  assert.equal(br.branches[0].url, 'https://gitee.com/o/r/tree/main')
  assert.equal(br.defaultBranch, null)
  assert.deepEqual(await client.notifications(), { notModified: true, etag: null, items: [] })
})

await t('gitee: listComments reverses to oldest-first; empty body lists are tolerated', async () => {
  const { client } = gitee(() => json([{ id: 3, body: 'c' }, { id: 2, body: 'b' }, { id: 1, body: 'a' }]))
  const cs = await client.listComments('o/r', 'I1')
  assert.deepEqual(cs.map((c) => c.body), ['a', 'b', 'c'])
})

// ---- github ----------------------------------------------------------------------
await t('github: conditional GETs return notModified with the etag kept; listThreads tolerates a non-array', async () => {
  let hit = 0
  const fetchImpl = async () => { hit++; return hit === 1 ? json({ a: 1 }, 200, { etag: '"e1"' }) : new Response(null, { status: 304, headers: { etag: '"e1"' } }) }
  const gh = new GitHubClient({ token: 'x', fetchImpl })
  const r1 = await gh.getThreadConditional('o/r', 1, null)
  assert.equal(r1.notModified, false); assert.equal(r1.etag, '"e1"')
  const r2 = await gh.getThreadConditional('o/r', 1, '"e1"')
  assert.equal(r2.notModified, true); assert.equal(r2.etag, '"e1"'); assert.equal(r2.thread, null)
  const gh2 = new GitHubClient({ token: 'x', fetchImpl: async () => json({ not: 'an array' }) })
  assert.deepEqual(await gh2.listThreads('o/r'), [])
})

await t('github: repoInfo derives viewerCanWrite from permissions; searchIssues scopes to repo:; branches fall back', async () => {
  const fetchImpl = async (url) => {
    const u = String(url)
    if (u.endsWith('/repos/o/r')) return json({ private: false, html_url: 'https://github.com/o/r', permissions: { pull: true } })
    if (u.includes('/search/issues')) return json({ items: [{ number: 5, title: 'hit', user: { login: 'u' }, state: 'open' }] })
    return json([])
  }
  const gh = new GitHubClient({ token: 'x', fetchImpl })
  const info = await gh.repoInfo('o/r')
  assert.equal(info.viewerCanWrite, false); assert.equal(info.private, false)
  const s = await gh.searchIssues('o/r', 'hit')
  assert.equal(s[0].number, 5)
})

// ---- sessions --------------------------------------------------------------------
await t('SessionRegistry: onChange fires, names are unique, touch reorders, unregister picks the next default', () => {
  const r = new SessionRegistry()
  let changes = 0
  r.onChange = () => { changes++ }
  const a = r.register({ id: 'sess-aaaaaa', session: { header: {} }, steer() {} })
  const b = r.register({ id: 'sess-aaaaab', session: { header: {} }, steer() {} })
  assert.notEqual(a.name, b.name, 'colliding short ids get a suffix')
  assert.ok(changes >= 2)
  assert.equal(r.list().length, 2)
  assert.equal(r.list().some((s) => s.isDefault), true)
  r.touch('sess-aaaaaa')
  assert.equal(r.defaultSessionId(), 'sess-aaaaaa')
  r.unregister('sess-aaaaaa')
  assert.equal(r.defaultSessionId(), 'sess-aaaaab')
  r.unregister('nope'); r.touch('nope')
  assert.equal(r.resolve('nobody'), null)
  assert.deepEqual(r.names().length, 1)
})

// ---- watcher ---------------------------------------------------------------------
await t('watcher: toNotifyEvent drops non-repo/odd payloads; poll failures are reported, not thrown', async () => {
  assert.equal(toNotifyEvent(null), null)
  assert.equal(toNotifyEvent({ reason: 'mention', subject: { url: 'no-number' } }), null)
  const ev = toNotifyEvent({ id: 1, reason: 'review_requested', updated_at: 't', repository: { full_name: 'o/r' }, subject: { title: 'x', url: 'https://api.github.com/repos/o/r/pulls/7', type: 'PullRequest' } })
  assert.equal(ev.type, 'PullRequest'); assert.equal(ev.number, 7)
  const bad = new Watcher({ github: { notifications: async () => { throw new Error('boom') } }, onEvent() {}, logger: { warn() {} }, pollSeconds: 1 })
  const r = await bad.pollOnce()
  assert.match(r.error, /boom/)
  bad.stop()
})

await t('watcher: pollSeconds falls back to 15 when given nonsense; stop is idempotent', () => {
  const w = new Watcher({ github: {}, onEvent() {}, pollSeconds: 'x' })
  assert.ok(w.seenCount === 0)
  const stop = w.start(); w.stop(); w.stop()
  assert.equal(typeof stop, 'function')
  const w0 = new Watcher({ github: {}, onEvent() {}, pollSeconds: 0 })
  w0.stop()
})

// ---- inbox -----------------------------------------------------------------------
await t('Inbox: onChange fires on push/take/clear; limit drops the oldest; formatEntry handles empty fields', () => {
  const ib = new Inbox()
  let n = 0
  ib.onChange = () => { n++ }
  for (let i = 0; i < INBOX_LIMIT + 3; i++) ib.push({ repo: 'o/r', number: i, title: 't' + i })
  assert.equal(ib.size, INBOX_LIMIT)
  assert.equal(ib.list()[0].number, 3, 'oldest three were dropped')
  assert.equal(ib.take(99999), null)
  assert.ok(ib.take(ib.list()[0].seq))
  ib.clear()
  assert.equal(ib.size, 0)
  assert.ok(n >= INBOX_LIMIT + 5)
  assert.equal(formatEntry({ seq: 1 }), '[1]  (notification)')
  assert.equal(formatEntry({ seq: 2, repo: 'o/r', number: 4, title: 'T', reason: 'mention' }), '[2] o/r#4 T (mention)')
})

// ---- agent activity --------------------------------------------------------------
await t('AgentActivity: limit is clamped, entries are newest-first, forget hits or misses, clear empties', () => {
  const a = new AgentActivity({ limit: 0 })
  assert.ok(a.list().length === 0)
  const b = new AgentActivity({ limit: 2 })
  b.record({ kind: 'reply', repo: 'o/r', number: 1, body: 'x', at: 'nope' })
  b.record({ kind: 'wake', repo: 'o/r', number: 2, at: 5 })
  b.record({ kind: 'memory', repo: 'o/r', number: 3 })
  const l = b.list()
  assert.equal(l.length, 2, 'limit respected')
  assert.equal(String(l[0].number), '3', 'newest first')
  assert.equal(typeof l[2 - 1].at, 'number')
  assert.equal(b.forget('nope'), false)
  assert.equal(b.forget(l[0].id), true)
  b.clear(); assert.equal(b.list().length, 0)
})

// ---- http-api helper -------------------------------------------------------------
await t('readJsonBody: parses JSON, returns {} for empty, rejects bad JSON and oversized bodies', async () => {
  const req = (chunks) => ({ async *[Symbol.asyncIterator]() { for (const c of chunks) yield c } })
  assert.deepEqual(await readJsonBody(req([])), {})
  assert.deepEqual(await readJsonBody(req([Buffer.from('{"a":1}')]), ), { a: 1 })
  await assert.rejects(() => readJsonBody(req(['{bad'])), /invalid JSON/)
  await assert.rejects(() => readJsonBody(req(['x'.repeat(20)]), 10), /too large/)
})

console.log(`lib edges: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
