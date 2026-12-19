// GitHub REST client unit tests with a fake fetch.
import assert from 'node:assert/strict'
import { GitHubClient, GitHubError, normalizeRepo, normalizeNumber, normalizeReactionContent, threadFromIssue, commentFromApi } from '../lib/github.js'

let passed = 0
const ok = (m) => { passed++; console.log('  ok  ', m) }
const t = async (m, fn) => { try { await fn(); ok(m) } catch (e) { console.error('  FAIL', m, '\n', e); process.exitCode = 1 } }

const json = (data, init = {}) => new Response(JSON.stringify(data), {
  status: 200,
  headers: { 'content-type': 'application/json', ...(init.headers || {}) },
  ...init,
})

function makeClient(handler) {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    return handler(url, init, calls.length)
  }
  const client = new GitHubClient({ token: 'test-token', apiBase: 'https://api.example/', fetchImpl })
  return { client, calls }
}

const issue = (over = {}) => ({
  number: 12, title: 'thread title', state: 'open',
  user: { login: 'xiaoli' }, comments: 2,
  created_at: '2026-12-18T10:00:00Z', updated_at: '2026-12-19T10:00:00Z',
  html_url: 'https://github.com/acme/pair-mesh/issues/12', body: 'hello body',
  ...over,
})

console.log('github client')

await t('follow-ups read all pages since approval and verify the current issue, not its cached state', async () => {
  const { client, calls } = makeClient((url) => {
    const { pathname, searchParams } = new URL(url)
    if (pathname === '/user') return json({ login: 'alice', id: 81 })
    if (pathname.endsWith('/12')) return json(issue({ state: 'closed' }))
    assert.equal(pathname, '/repos/acme/pair-mesh/issues/12/comments')
    assert.ok(searchParams.get('since').startsWith('2026-12-19T'))
    const page = Number(searchParams.get('page'))
    return json([{ id: page, user: { login: 'chen' }, body: 'comment ' + page }],
      page === 1 ? { headers: { link: '<https://api.example/x?page=2>; rel="next"' } } : {})
  })
  assert.equal((await client.viewer()).id, 81)
  const result = await client.followupThread('acme/pair-mesh', 12, { comments: true, since: Date.parse('2026-12-19T10:00:00Z') })
  assert.equal(result.thread.state, 'closed')
  assert.deepEqual(result.comments.map(x => x.id), [1, 2])
  assert.equal(calls.length, 4)
})

await t('never assumes missing issue state is open and never follows a transferred issue', async () => {
  for (const data of [issue({ state: undefined }), issue({ number: 9 }), issue({ repository_url: 'https://api.example/repos/other/name' })]) {
    const { client } = makeClient(() => json(data))
    await assert.rejects(client.followupThread('acme/pair-mesh', 12, {}))
  }
})

await t('impact includes renamed paths from every page and never returns patches', async () => {
  const { client } = makeClient((url, _, count) => {
    assert.ok(url.includes('/repos/acme/api/pulls/42/files?'))
    return count === 1 ? json([{ filename: 'src/new', previous_filename: 'src/old', patch: 'secret' }], { headers: { link: '<https://api.example/x?page=2>; rel="next"' } })
      : json([{ filename: 'docs/api' }])
  })
  assert.deepEqual(await client.pullFiles('acme/api', 42), ['src/new', 'src/old', 'docs/api'])
})

// ---- reaction content names (GraphQL vs REST) -----------------------------
// GitHub's GraphQL `ReactionContent` enum is UPPERCASE (`HEART`, `THUMBS_UP`)
// while REST uses lowercase / symbol names (`heart`, `+1`). The UI keys its
// emoji table by the REST name, so GraphQL values must be normalised here —
// otherwise a pill renders the enum text "HEART 1" instead of "❤️ 1".
await t('normalizeReactionContent maps GraphQL enum names to REST names and passes REST names through', () => {
  assert.equal(normalizeReactionContent('HEART'), 'heart')
  assert.equal(normalizeReactionContent('THUMBS_UP'), '+1')
  assert.equal(normalizeReactionContent('THUMBS_DOWN'), '-1')
  assert.equal(normalizeReactionContent('LAUGH'), 'laugh')
  assert.equal(normalizeReactionContent('HOORAY'), 'hooray')
  assert.equal(normalizeReactionContent('CONFUSED'), 'confused')
  assert.equal(normalizeReactionContent('ROCKET'), 'rocket')
  assert.equal(normalizeReactionContent('EYES'), 'eyes')
  assert.equal(normalizeReactionContent('heart'), 'heart', 'REST name is already canonical')
  assert.equal(normalizeReactionContent('+1'), '+1')
  assert.equal(normalizeReactionContent('UNKNOWN_FUTURE'), 'UNKNOWN_FUTURE', 'unknown values pass through untouched')
  assert.equal(normalizeReactionContent(undefined), '', 'missing → empty string')
})
await t('listThreadReactions normalises GraphQL enum content so every pill has a REST name', async () => {
  const graphql = {
    data: { repository: { issueOrPullRequest: { comments: { nodes: [
      { databaseId: 1, reactions: { nodes: [{ content: 'HEART' }, { content: 'HEART' }, { content: 'THUMBS_UP' }] } },
      { databaseId: 2, reactions: { nodes: [] } },
    ] } } } },
  }
  const { client, calls } = makeClient(() => json(graphql))
  const out = await client.listThreadReactions('acme/chat', 7)
  assert.equal(out.supported, true)
  assert.equal(calls.length, 1)
  assert.ok(String(calls[0].url).endsWith('/graphql'), 'one GraphQL round trip')
  assert.deepEqual(out.reactions, {
    1: [{ content: 'heart', count: 2 }, { content: '+1', count: 1 }],
    2: [],
  })
})

await t('normalizeRepo accepts owner/name and rejects junk', () => {
  assert.equal(normalizeRepo('acme/pair-mesh'), 'acme/pair-mesh')
  assert.equal(normalizeRepo('  a.b/c_d-e  '), 'a.b/c_d-e')
  assert.throws(() => normalizeRepo('acme'), /expected owner\/name/)
  assert.throws(() => normalizeRepo('acme/a/b'), /expected owner\/name/)
  assert.throws(() => normalizeRepo(''), /expected owner\/name/)
})

await t('normalizeNumber accepts positive integers only', () => {
  assert.equal(normalizeNumber('12'), 12)
  assert.throws(() => normalizeNumber('0'), /invalid/)
  assert.throws(() => normalizeNumber('abc'), /invalid/)
  assert.throws(() => normalizeNumber(1.5), /invalid/)
})

await t('threadFromIssue maps fields and detects pull requests', () => {
  const a = threadFromIssue(issue())
  assert.equal(a.number, 12)
  assert.equal(a.isPull, false)
  assert.equal(a.author, 'xiaoli')
  assert.equal(a.body, 'hello body')
  const p = threadFromIssue(issue({ number: 5, pull_request: { url: 'x' } }))
  assert.equal(p.isPull, true)
})

await t('commentFromApi maps fields', () => {
  const c = commentFromApi({ id: 9, user: { login: 'me' }, body: 'hi', created_at: 't', html_url: 'u' })
  assert.deepEqual(c, { id: 9, author: 'me', body: 'hi', createdAt: 't', url: 'u' })
})

await t('viewer sends bearer token and reads /user', async () => {
  const { client, calls } = makeClient(() => json({ login: 'me', name: 'Me', avatar_url: 'http://a' }))
  const v = await client.viewer()
  assert.deepEqual(v, { login: 'me', name: 'Me', avatarUrl: 'http://a' })
  assert.equal(calls[0].url, 'https://api.example/user')
  assert.equal(calls[0].init.headers.Authorization, 'Bearer test-token')
  assert.equal(calls[0].init.headers.Accept, 'application/vnd.github+json')
})

await t('notifications: ETag is stored and sent as If-None-Match; 304 short-circuits', async () => {
  const { client, calls } = makeClient((_url, init, n) => {
    if (n === 1) return new Response(JSON.stringify([{ id: 'n1' }]), { status: 200, headers: { etag: '"e1"' } })
    return new Response(null, { status: 304 })
  })
  const r1 = await client.notifications()
  assert.equal(r1.notModified, false)
  assert.equal(r1.etag, '"e1"')
  assert.equal(r1.items.length, 1)
  assert.match(calls[0].url, /\/notifications\?all=false&per_page=50/)

  const r2 = await client.notifications({ etag: r1.etag })
  assert.equal(r2.notModified, true)
  assert.equal(calls[1].init.headers['If-None-Match'], '"e1"')
})

await t('listThreads queries issues and returns PRs too', async () => {
  const { client, calls } = makeClient(() => json([issue(), issue({ number: 5, pull_request: {} })]))
  const list = await client.listThreads('acme/pair-mesh', { state: 'open' })
  assert.equal(list.length, 2)
  assert.equal(list[0].isPull, false)
  assert.equal(list[1].isPull, true)
  assert.match(calls[0].url, /\/repos\/acme\/pair-mesh\/issues\?state=open&sort=updated&direction=desc&per_page=30/)
})

await t('getThread, listComments and postComment hit the right endpoints', async () => {
  const { client, calls } = makeClient((_url, init) => {
    if (init.method === 'POST') {
      const body = JSON.parse(init.body)
      return new Response(JSON.stringify({ id: 900, user: { login: 'me' }, body: body.body, created_at: 't', html_url: 'u' }), { status: 201 })
    }
    if (String(calls.length) && calls[calls.length - 1].url.includes('/comments')) {
      return json([{ id: 501, user: { login: 'xiaoli' }, body: 'hi', created_at: 't', html_url: 'u' }])
    }
    return json(issue())
  })
  const th = await client.getThread('acme/pair-mesh', 12)
  assert.equal(th.title, 'thread title')
  assert.equal(th.body, 'hello body')
  assert.equal(calls[0].url, 'https://api.example/repos/acme/pair-mesh/issues/12')

  const cs = await client.listComments('acme/pair-mesh', 12)
  assert.equal(cs.length, 1)
  assert.equal(cs[0].author, 'xiaoli')
  assert.match(calls[1].url, /\/repos\/acme\/pair-mesh\/issues\/12\/comments\?per_page=100&page=1/)

  const posted = await client.postComment('acme/pair-mesh', 12, 'a reply')
  assert.equal(posted.id, 900)
  assert.equal(posted.body, 'a reply')
  assert.equal(calls[2].url, 'https://api.example/repos/acme/pair-mesh/issues/12/comments')
  assert.equal(calls[2].init.method, 'POST')
  assert.deepEqual(JSON.parse(calls[2].init.body), { body: 'a reply' })
})

await t('createIssue POSTs title and body to the issues endpoint', async () => {
  const { client, calls } = makeClient((_url, init) => new Response(JSON.stringify({
    number: 13, title: 'New issue', state: 'open', user: { login: 'me' }, comments: 0,
    created_at: 't', updated_at: 't', html_url: 'https://github.com/acme/pair-mesh/issues/13',
    body: 'hello body',
  }), { status: 201 }))
  const th = await client.createIssue('acme/pair-mesh', 'New issue', 'hello body')
  assert.equal(th.number, 13)
  assert.equal(th.title, 'New issue')
  assert.equal(th.body, 'hello body')
  assert.equal(calls[0].init.method, 'POST')
  assert.equal(calls[0].url, 'https://api.example/repos/acme/pair-mesh/issues')
  assert.deepEqual(JSON.parse(calls[0].init.body), { title: 'New issue', body: 'hello body' })
})

await t('repoBranches parses GraphQL branch heads, last commits and the default flag', async () => {
  const { client, calls } = makeClient(() => json({
    data: { repository: {
      defaultBranchRef: { name: 'main' },
      refs: { nodes: [
        { name: 'main', target: { oid: 'aaa', messageHeadline: 'init', committedDate: '2026-12-18T00:00:00Z', author: { name: 'X', user: { login: 'xiaoli' } } } },
        { name: 'feat/x', target: { oid: 'bbb', messageHeadline: 'feat', committedDate: '2026-12-19T00:00:00Z', author: { name: 'Y', user: null } } },
      ] },
    } },
  }))
  const r = await client.repoBranches('acme/pair-mesh')
  assert.equal(r.defaultBranch, 'main')
  assert.equal(r.branches.length, 2)
  // sorted newest commit first, regardless of the connection's node order
  assert.equal(r.branches[0].name, 'feat/x')
  assert.equal(r.branches[0].author, 'Y')
  assert.equal(r.branches[0].isDefault, false)
  assert.equal(r.branches[0].url, 'https://github.com/acme/pair-mesh/tree/feat%2Fx')
  const main = r.branches.find((b) => b.name === 'main')
  assert.equal(main.isDefault, true)
  assert.equal(main.sha, 'aaa')
  assert.equal(main.author, 'xiaoli')
  assert.equal(calls[0].url, 'https://api.example/graphql')
  assert.equal(calls[0].init.method, 'POST')
  assert.ok(JSON.parse(calls[0].init.body).query.includes('refs'))
})

await t('repoBranches surfaces GraphQL errors', async () => {
  const { client } = makeClient(() => json({ errors: [{ message: 'Could not resolve to a Repository' }] }))
  await assert.rejects(() => client.repoBranches('acme/missing'), /GraphQL: Could not resolve/)
})

await t('listOpenPulls returns number, title, head branch and url', async () => {
  const { client, calls } = makeClient(() => json([
    { number: 5, title: 'feature PR', html_url: 'https://github.com/acme/pair-mesh/pull/5', head: { ref: 'feat/x' } },
  ]))
  const list = await client.listOpenPulls('acme/pair-mesh')
  assert.deepEqual(list, [{ number: 5, title: 'feature PR', head: 'feat/x', url: 'https://github.com/acme/pair-mesh/pull/5' }])
  assert.match(calls[0].url, /\/repos\/acme\/pair-mesh\/pulls\?state=open&per_page=50/)
})

await t('listThreads passes a labels filter; createIssue can send labels', async () => {
  const { client, calls } = makeClient((url, init) => {
    if (init.method === 'POST') return new Response(JSON.stringify({
      number: 21, title: '#产品', state: 'open', user: { login: 'me' }, comments: 0,
      created_at: 't', updated_at: 't', html_url: 'u', body: 'topic',
    }), { status: 201 })
    return json([issue()])
  })
  await client.listThreads('acme/chat', { labels: 'channel' })
  assert.match(calls[0].url, /labels=channel/)
  await client.createIssue('acme/chat', '#产品', 'topic', ['channel'])
  assert.deepEqual(JSON.parse(calls[1].init.body).labels, ['channel'])
})

await t('listCollaborators maps login/avatar/role', async () => {
  const { client, calls } = makeClient(() => json([
    { login: 'alice', avatar_url: 'http://a', role_name: 'admin', html_url: 'u-a' },
    { login: 'bob', avatar_url: 'http://b', permissions: { push: true } },
  ]))
  const ms = await client.listCollaborators('acme/chat')
  assert.equal(ms.length, 2)
  assert.equal(ms[0].role, 'admin')
  assert.equal(ms[0].avatarUrl, 'http://a')
  assert.equal(ms[1].role, 'write')
  assert.match(calls[0].url, /\/repos\/acme\/chat\/collaborators\?per_page=100/)
})

await t('updateIssue PATCHes title/body/state and returns the normalized thread', async () => {
  const { client, calls } = makeClient(() => json(issue({ title: 'renamed', state: 'closed' })))
  const th = await client.updateIssue('acme/chat', 11, { title: 'renamed', body: 'topic', state: 'closed' })
  assert.equal(th.title, 'renamed')
  assert.equal(th.state, 'closed')
  assert.equal(calls[0].init.method, 'PATCH')
  assert.equal(calls[0].url, 'https://api.example/repos/acme/chat/issues/11')
  assert.deepEqual(JSON.parse(calls[0].init.body), { title: 'renamed', body: 'topic', state: 'closed' })
})

await t('setAssignees PATCHes the login list and the thread reports assignees', async () => {
  const { client, calls } = makeClient(() => json(issue({ assignees: [{ login: 'alice' }, { login: 'me' }] })))
  const th = await client.setAssignees('acme/chat', 11, ['alice', 'me'])
  assert.equal(calls[0].init.method, 'PATCH')
  assert.deepEqual(JSON.parse(calls[0].init.body), { assignees: ['alice', 'me'] })
  assert.deepEqual(th.assignees, ['alice', 'me'])
})

await t('searchIssues queries /search/issues with repo + is:issue and maps items', async () => {
  const { client, calls } = makeClient(() => json({ items: [issue()] }))
  const list = await client.searchIssues('acme/chat', '部署 问题')
  assert.equal(list.length, 1)
  assert.equal(list[0].title, 'thread title')
  assert.match(calls[0].url, /\/search\/issues\?/)
  assert.equal(new URL(calls[0].url).searchParams.get('q'), 'repo:acme/chat is:issue 部署 问题')
})

await t('non-OK responses throw GitHubError with status and message', async () => {
  const { client } = makeClient(() => json({ message: 'Not Found' }, { status: 404 }))
  await assert.rejects(() => client.getThread('acme/pair-mesh', 999), (e) => {
    assert.ok(e instanceof GitHubError)
    assert.equal(e.status, 404)
    assert.match(e.message, /Not Found/)
    return true
  })
})

await t('ensureLabel GETs the label and POSTs it when missing', async () => {
  const { client, calls } = makeClient((url, init) => {
    if (init.method === 'GET') return json({ message: 'Not Found' }, { status: 404 })
    return json({ name: 'channel', color: '1d76db' })
  })
  await client.ensureLabel('acme/chat', 'channel')
  assert.equal(calls.length, 2)
  assert.equal(calls[0].init.method, 'GET')
  assert.match(calls[0].url, /\/repos\/acme\/chat\/labels\/channel$/)
  assert.equal(calls[1].init.method, 'POST')
  assert.match(calls[1].url, /\/repos\/acme\/chat\/labels$/)
  assert.deepEqual(JSON.parse(calls[1].init.body), { name: 'channel', color: '1d76db' })
})

await t('ensureLabel returns early when the label already exists', async () => {
  const { client, calls } = makeClient(() => json({ name: 'channel' }))
  await client.ensureLabel('acme/chat', 'channel')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].init.method, 'GET')
})

await t('updateComment / deleteComment / reactions use per-comment endpoints', async () => {
  const calls = []
  const { client } = makeClient((url, init) => {
    calls.push({ url, method: init.method, body: init.body })
    if (init.method === 'DELETE') return new Response(null, { status: 204 })
    if (url.includes('/reactions')) {
      if (init.method === 'POST') return json({ id: 9, content: 'heart', user: { login: 'me' } })
      return json([{ id: 7, content: '+1', user: { login: 'me' } }, { id: 8, content: '+1', user: { login: 'x' } }])
    }
    if (init.method === 'PATCH') return json({ id: 5, body: 'edited', user: { login: 'me' }, created_at: 't', updated_at: 't2', html_url: 'u' })
    return json({})
  })
  const updated = await client.updateComment('acme/chat', 5, 'edited')
  assert.equal(updated.body, 'edited')
  await client.deleteComment('acme/chat', 5)
  const rs = await client.listCommentReactions('acme/chat', 5)
  assert.deepEqual(rs, [{ id: 7, content: '+1', author: 'me' }, { id: 8, content: '+1', author: 'x' }])
  const added = await client.createCommentReaction('acme/chat', 5, 'heart')
  assert.equal(added.id, 9)
  await client.deleteCommentReaction('acme/chat', 5, 7)
  assert.ok(calls.some((c) => c.method === 'PATCH' && c.url.endsWith('/repos/acme/chat/issues/comments/5')))
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.url.includes('/repos/acme/chat/issues/comments/5')))
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/repos/acme/chat/issues/comments/5/reactions/7')))
  assert.deepEqual(JSON.parse(calls.find((c) => c.url.includes('/reactions') && c.method === 'POST').body), { content: 'heart' })
})


await t('listRepos maps /user/repos to {name, private, pushedAt, description, url} newest-pushed first', async () => {
  const { client, calls } = makeClient(() => json([
    { full_name: 'me/b', private: true, pushed_at: '2026-12-19T10:00:00Z', updated_at: '2026-12-19T10:00:00Z', description: 'B', html_url: 'https://github.com/me/b', fork: false },
    { full_name: 'me/a', private: false, pushed_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-02T10:00:00Z', description: null, html_url: 'https://github.com/me/a', fork: true },
  ]))
  const list = await client.listRepos({ limit: 10 })
  assert.equal(calls[0].url, 'https://api.example/user/repos?sort=pushed&per_page=10&affiliation=owner,collaborator,organization_member')
  assert.deepEqual(list, [
    { name: 'me/b', private: true, pushedAt: '2026-12-19T10:00:00Z', description: 'B', fork: false, url: 'https://github.com/me/b' },
    { name: 'me/a', private: false, pushedAt: '2026-12-01T10:00:00Z', description: '', fork: true, url: 'https://github.com/me/a' },
  ])
})
console.log(`github client: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
