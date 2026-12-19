// GiteeClient adapter tests with a fake fetch (OpenAPI v5 shapes).
import assert from 'node:assert/strict'
import { GiteeClient } from '../lib/gitee.js'
import { createClient, defaultApiBase, GITHUB_DEFAULT_BASE } from '../lib/provider.js'
import { GitHubClient } from '../lib/github.js'

let passed = 0
const ok = (m) => { passed++; console.log('  ok  ', m) }
const t = async (m, fn) => { try { await fn(); ok(m) } catch (e) { console.error('  FAIL', m, '\n', e); process.exitCode = 1 } }

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
const user = { login: 'giteeuser', name: 'G', avatar_url: 'http://a' }
const issue = { number: 'I9ABCD', title: 'Gitee issue', state: 'open', body: 'hello', user, comments: 2,
  created_at: '2026-12-18T00:00:00Z', updated_at: '2026-12-19T00:00:00Z', html_url: 'https://gitee.com/o/r/issues/I9ABCD' }
const comment = { id: 501, body: 'hi', user, created_at: '2026-12-19T01:00:00Z' }

function makeGitee(handler) {
  const calls = []
  const fetchImpl = async (url, init) => {
    const u = new URL(url)
    calls.push({ url, path: u.pathname.replace(/^\/api\/v5/, ''), query: u.searchParams, init })
    return handler(u, init)
  }
  const client = new GiteeClient({ token: 'gitee-token', apiBase: 'https://gitee.example/api/v5', fetchImpl })
  return { client, calls }
}

console.log('gitee adapter')

await t('provider factory picks the client and defaults per provider', () => {
  assert.equal(defaultApiBase('gitee'), 'https://gitee.com/api/v5')
  assert.equal(defaultApiBase('github'), GITHUB_DEFAULT_BASE)
  assert.ok(createClient({ provider: 'gitee', token: 'x' }) instanceof GiteeClient)
  assert.ok(createClient({ provider: 'github', token: 'x' }) instanceof GitHubClient)
  assert.throws(() => new GiteeClient({}), /access token is required/)
})

await t('viewer + access_token query param', async () => {
  const { client, calls } = makeGitee(() => json(user))
  const v = await client.viewer()
  assert.deepEqual(v, { login: 'giteeuser', name: 'G', avatarUrl: 'http://a' })
  assert.equal(calls[0].path, '/user')
  assert.equal(calls[0].query.get('access_token'), 'gitee-token')
})

await t('listThreads maps Gitee string issue numbers and state/labels params', async () => {
  const { client, calls } = makeGitee(() => json([issue]))
  const list = await client.listThreads('o/r', { state: 'all', labels: 'channel' })
  assert.equal(list.length, 1)
  assert.equal(list[0].number, 'I9ABCD')
  assert.equal(list[0].title, 'Gitee issue')
  assert.equal(list[0].author, 'giteeuser')
  assert.equal(list[0].comments, 2)
  assert.equal(list[0].isPull, false)
  assert.equal(calls[0].path, '/repos/o/r/issues')
  assert.equal(calls[0].query.get('state'), 'all')
  assert.equal(calls[0].query.get('labels'), 'channel')
  await client.listThreads('o/r', { state: 'open' })
  assert.equal(calls[1].query.get('state'), 'open')
})

await t('get/listComments/postComment/createIssue/updateIssue use the issue key in the path', async () => {
  const { client, calls } = makeGitee((u, init) => {
    if (init.method === 'GET' && u.pathname.endsWith('/comments')) return json([comment])
    if (init.method === 'POST' && u.pathname.endsWith('/comments')) return json({ ...comment, id: 900 })
    if (init.method === 'POST') return json(issue)
    if (init.method === 'PATCH') return json({ ...issue, title: 'renamed', state: 'closed' })
    return json(issue)
  })
  const th = await client.getThread('o/r', 'I9ABCD')
  assert.equal(th.number, 'I9ABCD')
  assert.equal(calls[0].path, '/repos/o/r/issues/I9ABCD')

  const cs = await client.listComments('o/r', 'I9ABCD')
  assert.equal(cs[0].id, 501)
  assert.equal(cs[0].author, 'giteeuser')

  const posted = await client.postComment('o/r', 'I9ABCD', 'reply')
  assert.equal(posted.id, 900)
  assert.equal(calls[2].init.method, 'POST')
  assert.match(calls[2].init.headers['Content-Type'], /x-www-form-urlencoded/)
  assert.equal(new URLSearchParams(calls[2].init.body).get('body'), 'reply')

  const created = await client.createIssue('o/r', '#新频道', 'topic', ['channel'])
  assert.equal(created.number, 'I9ABCD')
  assert.equal(calls[3].path, '/repos/o/issues')
  const cf = new URLSearchParams(calls[3].init.body)
  assert.equal(cf.get('repo'), 'r')
  assert.equal(cf.get('title'), '#新频道')
  assert.equal(cf.get('body'), 'topic')
  assert.equal(cf.get('labels'), 'channel')

  const updated = await client.updateIssue('o/r', 'I9ABCD', { title: 'renamed', state: 'closed' })
  assert.equal(updated.title, 'renamed')
  assert.equal(updated.state, 'closed')
  assert.equal(calls[4].init.method, 'PATCH')
  assert.equal(calls[4].path, '/repos/o/issues/I9ABCD')
  const uf = new URLSearchParams(calls[4].init.body)
  assert.equal(uf.get('repo'), 'r')
  assert.equal(uf.get('title'), 'renamed')
  assert.equal(uf.get('state'), 'closed')
})

await t('collaborators / search / branches map to the shared shapes', async () => {
  const { client, calls } = makeGitee((u) => {
    if (u.pathname.endsWith('/collaborators')) return json([
      { ...user, permissions: { pull: true, push: true, admin: true } },
      { ...user, login: 'writer', name: 'Writer', permissions: { pull: true, push: true, admin: false } },
      { ...user, login: 'reader', name: 'Reader', permissions: { pull: true, push: false, admin: false } },
    ])
    if (u.pathname.endsWith('/repos/o/r/issues')) return json([issue])
    if (u.pathname.endsWith('/branches')) return json([{ name: 'master', commit: { sha: 'aaa' } }])
    return json(issue)
  })
  const ms = await client.listCollaborators('o/r')
  assert.equal(ms[0].login, 'giteeuser')
  assert.equal(ms[0].role, 'admin')
  assert.equal(ms[1].role, 'write')
  assert.equal(ms[2].role, 'read')
  assert.equal(ms[0].name, 'G')
  assert.equal(calls[0].query.get('per_page'), '100')

  const sr = await client.searchIssues('o/r', '部署')
  assert.equal(sr.length, 1)
  assert.equal(sr[0].number, 'I9ABCD')
  const sc = calls[1]
  assert.equal(sc.path, '/repos/o/r/issues')
  assert.equal(sc.query.get('q'), '部署')
  assert.equal(sc.query.get('state'), 'all')
  assert.equal(sc.query.get('per_page'), '20')

  const br = await client.repoBranches('o/r')
  assert.equal(br.branches[0].name, 'master')
  assert.equal(br.branches[0].sha, 'aaa')
  assert.equal((await client.listOpenPulls('o/r')).length, 0)
})

await t('repoBranches reads default_branch from the repo and flags that branch (Gitee leaves it off the branch list)', async () => {
  const { client } = makeGitee((u) => {
    if (u.pathname.endsWith('/branches')) return json([{ name: 'dev', commit: { sha: 'b' } }, { name: 'main', commit: { sha: 'a' } }])
    if (u.pathname.endsWith('/repos/o/r')) return json({ default_branch: 'main' })
    return json(issue)
  })
  const br = await client.repoBranches('o/r')
  assert.equal(br.defaultBranch, 'main')
  assert.deepEqual(br.branches.map((b) => [b.name, b.isDefault]), [['dev', false], ['main', true]])
})

await t('listComments synthesizes #note_<id> URLs because the Gitee API sends no html_url', async () => {
  const { client } = makeGitee(() => json([comment]))
  const cs = await client.listComments('o/r', 'I9ABCD')
  assert.equal(cs[0].url, 'https://gitee.com/o/r/issues/I9ABCD#note_501')
})

await t('listOpenPulls maps Gitee pulls to the shared branch-list shape', async () => {
  const { client, calls } = makeGitee(() => json([{ number: 3, title: 'Fix it', html_url: 'https://gitee.com/o/r/pulls/3', head: { ref: 'dev' } }]))
  const ps = await client.listOpenPulls('o/r')
  assert.equal(calls[0].path, '/repos/o/r/pulls')
  assert.equal(calls[0].query.get('state'), 'open')
  assert.deepEqual(ps, [{ number: 3, title: 'Fix it', head: 'dev', url: 'https://gitee.com/o/r/pulls/3' }])
})

await t('repoBranches enriches each branch with its commit from the branch detail endpoint', async () => {
  const { client } = makeGitee((u) => {
    if (u.pathname.endsWith('/branches')) return json([{ name: 'main', commit: { sha: 'aaa' } }])
    if (u.pathname.endsWith('/branches/main')) return json({ name: 'main', commit: { sha: 'aaa', commit: { message: 'first line\nsecond', author: { name: 'Li', date: '2026-06-08T10:24:41+08:00' } } } })
    if (u.pathname.endsWith('/repos/o/r')) return json({ default_branch: 'main' })
    return json(issue)
  })
  const br = await client.repoBranches('o/r')
  assert.equal(br.branches[0].message, 'first line')
  assert.equal(br.branches[0].author, 'Li')
  assert.equal(br.branches[0].date, '2026-06-08T10:24:41+08:00')
  assert.equal(br.branches[0].isDefault, true)
})

await t('conditional helpers synthesize an ETag from the payload', async () => {
  const { client } = makeGitee((u) => u.pathname.endsWith('/comments') ? json([comment]) : json(issue))
  const a = await client.getThreadConditional('o/r', 'I9ABCD', undefined)
  assert.equal(a.notModified, false)
  assert.ok(a.etag)
  const b = await client.getThreadConditional('o/r', 'I9ABCD', a.etag)
  assert.equal(b.notModified, true)
  assert.equal(b.thread, null)
  const c = await client.listCommentsConditional('o/r', 'I9ABCD', undefined)
  assert.equal(c.notModified, false)
  assert.equal((await client.listCommentsConditional('o/r', 'I9ABCD', c.etag)).notModified, true)
})

await t('non-OK responses throw with status and Gitee message', async () => {
  const { client } = makeGitee(() => json({ message: 'Not Found' }, 404))
  await assert.rejects(() => client.getThread('o/r', 'I9ABCD'), /Gitee 404: Not Found/)
})

await t('ensureLabel checks then creates the Gitee label via form-urlencoded POST', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    const u = new URL(url)
    calls.push({ method: init.method, path: u.pathname.replace(/^\/api\/v5/, ''), body: init.body })
    if (init.method === 'GET') return json({ message: 'Not Found' }, 404)
    return json({ name: 'channel', color: '#1d76db' })
  }
  const c = new GiteeClient({ token: 't', apiBase: 'https://gitee.example/api/v5', fetchImpl })
  await c.ensureLabel('o/r', 'channel')
  assert.equal(calls.length, 2)
  assert.equal(calls[0].method, 'GET')
  assert.equal(calls[0].path, '/repos/o/r/labels/channel')
  assert.equal(calls[1].method, 'POST')
  assert.equal(calls[1].path, '/repos/o/r/labels')
  const f = new URLSearchParams(calls[1].body)
  assert.equal(f.get('name'), 'channel')
  assert.ok(f.get('color'))
})

await t('ensureLabel returns early when the Gitee label exists', async () => {
  let n = 0
  const fetchImpl = async () => { n++; return json({ name: 'channel' }) }
  const c = new GiteeClient({ token: 't', apiBase: 'https://gitee.example/api/v5', fetchImpl })
  await c.ensureLabel('o/r', 'channel')
  assert.equal(n, 1)
})

await t('updateComment / deleteComment use the Gitee issue-comment endpoints', async () => {
  const { client, calls } = makeGitee((u, init) => init.method === 'DELETE' ? new Response(null, { status: 204 }) : json({ ...comment, body: 'edited' }))
  const updated = await client.updateComment('o/r', 501, 'edited')
  assert.equal(updated.body, 'edited')
  await client.deleteComment('o/r', 501)
  assert.equal(calls[0].init.method, 'PATCH')
  assert.equal(calls[0].path, '/repos/o/r/issues/comments/501')
  assert.equal(new URLSearchParams(calls[0].init.body).get('body'), 'edited')
  assert.equal(calls[1].init.method, 'DELETE')
  assert.equal(calls[1].path, '/repos/o/r/issues/comments/501')
})

await t('setAssignees sends logins as a comma-joined form field; threads report assignees', async () => {
  const { client, calls } = makeGitee((u, init) => init.method === 'PATCH'
    ? json({ ...issue, assignees: [{ login: 'alice' }, { name: 'me' }] })
    : json(issue))
  const th = await client.setAssignees('o/r', 'I9ABCD', ['alice', 'me'])
  const patch = calls.find((c) => c.init.method === 'PATCH')
  assert.ok(patch, 'a PATCH was sent')
  assert.match(patch.init.body, /(^|&)assignees=alice%2Cme(&|$)/)
  assert.deepEqual(th.assignees, ['alice', 'me'])
})


await t('listRepos reads /user/repos with per_page only (Gitee rejects sort) and maps the same shape', async () => {
  const { client, calls } = makeGitee((u) => json([{ full_name: 'org/r', private: true, pushed_at: '2026-06-23T19:02:29+08:00', description: 'd', html_url: 'https://gitee.com/org/r.git' }]))
  const list = await client.listRepos({ limit: 5 })
  assert.equal(calls[0].path, '/user/repos')
  assert.equal(calls[0].query.get('per_page'), '5')
  assert.equal(calls[0].query.get('sort'), null, 'no sort param: Gitee answers 400 to it')
  assert.deepEqual(list, [{ name: 'org/r', private: true, pushedAt: '2026-06-23T19:02:29+08:00', description: 'd', fork: false, url: 'https://gitee.com/org/r' }])
})
console.log(`gitee adapter: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
