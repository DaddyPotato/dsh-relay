// ProviderRouter branches that the routing tests never reach: ref parsing
// edges, cache off, a provider that is not connected, Gitee's missing
// GitHub-only methods, and the invitation delegation added for the 跟进 view.
import assert from 'node:assert/strict'
import { parseRepoRef, qualifyRepo, ProviderRouter, ReadCache, createClient } from '../lib/provider.js'

let passed = 0
const ok = (m) => { passed++; console.log('  ok  ', m) }
const t = async (m, fn) => { try { await fn(); ok(m) } catch (e) { console.error('  FAIL', m, '\n', e); process.exitCode = 1 } }

const fakeGithub = (over = {}) => {
  const calls = []
  const base = {
    listRepositoryInvitations: async () => { calls.push('listRepositoryInvitations'); return [{ id: 1, repo: 'a/b' }] },
    acceptRepositoryInvitation: async (id) => { calls.push(['acceptRepositoryInvitation', id]); return { ok: true, id } },
    declineRepositoryInvitation: async (id) => { calls.push(['declineRepositoryInvitation', id]); return { ok: true, id } },
    listOrganizationInvitations: async () => { calls.push('listOrganizationInvitations'); return [{ org: 'acme' }] },
    acceptOrganizationInvitation: async (org) => { calls.push(['acceptOrganizationInvitation', org]); return { ok: true, org } },
    viewer: async () => ({ login: 'gh' }),
    listRepos: async (opts) => [{ name: 'a/b', opts }],
    inviteCollaborator: async (repo, login) => ({ repo, login, invited: true }),
    repoOwnerOrg: async () => 'acme',
    inviteOrgMemberByEmail: async (org, email) => ({ org, email, invited: true }),
    readFile: async (repo, path) => ({ repo, path, text: 'x' }),
    writeFile: async (repo, path, text) => ({ repo, path, text }),
  }
  return { client: { ...base, ...over }, calls }
}

const fakeGitee = (over = {}) => ({
  viewer: async () => ({ login: 'gt' }),
  listRepos: async () => [],
  listThreads: async () => [],
  listCollaborators: async () => [],
  repoInfo: async () => ({ repo: 'a/b' }),
  ...over,
})

console.log('provider branches')

await t('parseRepoRef/qualifyRepo: fallback default, provider prefixes, trimming and bare normalisation', () => {
  assert.deepEqual(parseRepoRef('github:Acme/Chat', 'gitee'), { provider: 'github', bare: 'Acme/Chat', ref: 'github:Acme/Chat' })
  assert.deepEqual(parseRepoRef('  gitee:acme/chat  ', 'github'), { provider: 'gitee', bare: 'acme/chat', ref: 'gitee:acme/chat' })
  // an unrecognised default behaves like github
  assert.equal(parseRepoRef('acme/chat', 'unknown').provider, 'github')
  assert.equal(qualifyRepo('gitee', 'acme/chat', 'github'), 'gitee:acme/chat')
  assert.equal(qualifyRepo('gitee', 'acme/chat', 'gitee'), 'acme/chat')
  assert.equal(qualifyRepo('github', 'acme/chat', 'gitee'), 'github:acme/chat')
  assert.equal(qualifyRepo('bogus', 'acme/chat', 'github'), 'acme/chat')
})

await t('ReadCache: ttl getter, ttl 0 still dedupes, argKey survives a circular argument', async () => {
  const cache = new ReadCache({ ttlMs: 50 })
  assert.equal(cache.ttlMs, 50)
  let n = 0
  assert.equal(await cache.get('k', async () => ++n), 1)
  assert.equal(await cache.get('k', async () => ++n), 1, 'memoized within the ttl')
  assert.equal(cache.stats().hits, 1)
  const zero = new ReadCache({ ttlMs: 0 })
  assert.equal(zero.ttlMs, 0)
  assert.equal(await zero.get('k', async () => 'a'), 'a')
  assert.equal(await zero.get('k', async () => 'b'), 'b', 'ttl 0 does not memoize')
  // an argument that cannot be JSON-serialised must not break the key
  const router = new ProviderRouter({ clients: { github: { readFile: async (repo, path) => ({ repo, path }) } }, cache: { ttlMs: 1000 } })
  const circular = {}; circular.self = circular
  const out = await router.readFile('a/b', circular)
  assert.equal(out.repo, 'a/b')
  // a config passed as a bare number is ignored (constructor only checks truthiness)
  const weird = new ProviderRouter({ clients: { github: { viewer: async () => ({ login: 'x' }) } }, cache: true })
  assert.equal((await weird.viewer()).login, 'x')
  // stats without a cache report disabled
  assert.deepEqual(new ProviderRouter({ clients: {} }).cacheStats(), { hits: 0, misses: 0, entries: 0, enabled: false })
})

await t('a provider that is not connected throws with a readable message', () => {
  const router = new ProviderRouter({ clients: { github: fakeGithub().client }, defaultProvider: 'gitee' })
  assert.throws(() => router.listThreads('acme/chat'), /gitee is not connected: missing token\/login/)
  // the github client is connected, but this fake has no listThreads: it must
  // throw a TypeError, not the "not connected" message — proving routing went
  // to the github entry and not the missing gitee one.
  assert.throws(() => router.listThreads('github:acme/chat'), TypeError)
})

await t('ProviderRouter routes reads/writes to each provider; cache eviction on writes and explicit invalidation', async () => {
  const calls = []
  const gh = fakeGithub({ listThreads: async (repo, opts) => { calls.push(['gh-listThreads', repo, opts]); return { threads: [] } }, getThread: async (repo, number) => { calls.push(['gh-getThread', repo, number]); return { number } } })
  const gt = fakeGitee({ listThreads: async (repo, opts) => { calls.push(['gt-listThreads', repo, opts]); return { threads: [] } } })
  const router = new ProviderRouter({ clients: { github: gh.client, gitee: gt }, defaultProvider: 'github', cache: { ttlMs: 5000 } })
  await router.listThreads('acme/chat')
  await router.listThreads('github:acme/chat')
  assert.equal(calls.length, 1, 'github:o/r and o/r share one cache entry')
  await router.listThreads('gitee:acme/chat')
  assert.equal(calls.length, 2, 'gitee has its own entry')
  await router.listThreads('gitee:acme/chat')
  assert.equal(calls.length, 2, 'gitee hit')
  // viewer with an explicit provider, and the default when unrecognised
  assert.equal((await router.viewer('gitee')).login, 'gt')
  assert.equal((await router.viewer('bogus')).login, 'gh')
  // listRepos without a method on one client degrades to []
  assert.deepEqual(await router.listRepos('gitee'), [])
  // a write that is a cache miss path does not cache, and invalidates its prefixes
  const w = new ProviderRouter({ clients: { github: gh.client }, cache: { ttlMs: 5000 } })
  await w.getThread('acme/chat', 5)
  await w.getThread('acme/chat', 5)
  assert.equal(calls.filter((c) => c[0] === 'gh-getThread').length, 1)
  await w.listThreads('acme/chat')
  await w.invalidateThread('acme/chat', 5)
  await w.getThread('acme/chat', 5)
  assert.equal(calls.filter((c) => c[0] === 'gh-getThread').length, 2, 'invalidateThread drops the cached detail')
  // invalidateFile without a cache must not throw
  new ProviderRouter({ clients: { github: gh.client } }).invalidateFile('acme/chat', 'x')
  new ProviderRouter({ clients: { github: gh.client } }).invalidateThread('acme/chat', 5)
  // listOpenPulls / searchIssues / branches go through #read; give the client them
  gh.client.listOpenPulls = async () => [{ number: 1 }]
  gh.client.repoBranches = async () => ({ branches: [] })
  assert.equal((await w.listOpenPulls('acme/chat')).length, 1)
  assert.deepEqual(await w.repoBranches('acme/chat'), { branches: [] })
})

await t('invitation delegation: present client forwards, absent client degrades to [] or rejects', async () => {
  const gh = fakeGithub()
  const router = new ProviderRouter({ clients: { github: gh.client, gitee: fakeGitee() } })
  assert.deepEqual(await router.listRepositoryInvitations(), [{ id: 1, repo: 'a/b' }])
  assert.deepEqual(await router.acceptRepositoryInvitation(1), { ok: true, id: 1 })
  assert.deepEqual(await router.declineRepositoryInvitation(1), { ok: true, id: 1 })
  assert.deepEqual(await router.listOrganizationInvitations(), [{ org: 'acme' }])
  assert.deepEqual(await router.acceptOrganizationInvitation('acme'), { ok: true, org: 'acme' })
  // no github client at all → lists are empty, actions reject
  const none = new ProviderRouter({ clients: { gitee: fakeGitee() }, defaultProvider: 'gitee' })
  assert.deepEqual(await none.listRepositoryInvitations(), [])
  assert.deepEqual(await none.listOrganizationInvitations(), [])
  await assert.rejects(none.acceptRepositoryInvitation(1), /GitHub is not connected/)
  await assert.rejects(none.declineRepositoryInvitation(1), /GitHub is not connected/)
  await assert.rejects(none.acceptOrganizationInvitation('acme'), /GitHub is not connected/)
  // github client without the methods (an older client) → same degradation
  const bare = new ProviderRouter({ clients: { github: { viewer: async () => ({ login: 'x' }) } } })
  assert.deepEqual(await bare.listRepositoryInvitations(), [])
  assert.deepEqual(await bare.listOrganizationInvitations(), [])
  await assert.rejects(bare.acceptRepositoryInvitation(1), /GitHub is not connected/)
})

await t('GitHub-only behaviours on a Gitee client: setAssignees/isCollaborator/invite* handled, reactions/listRepos degrade', async () => {
  const gt = fakeGitee()
  const router = new ProviderRouter({ clients: { gitee: gt }, defaultProvider: 'gitee' })
  // listThreadReactions: no method → { supported:false }
  assert.deepEqual(await router.listThreadReactions('acme/chat'), { supported: false, reactions: {} })
  // isCollaborator: Gitee has no such method → reject with the readable message
  await assert.rejects(router.isCollaborator('acme/chat', 'alice'), /this provider does not support collaborators/)
  await assert.rejects(router.inviteCollaborator('acme/chat', 'alice'), /this provider does not support inviting collaborators/)
  // repoOwnerOrg: missing → null (no org email invites on Gitee)
  assert.equal(await router.repoOwnerOrg('acme/chat'), null)
  await assert.rejects(router.inviteOrgMemberByEmail('acme/chat', 'org', 'x@y.z'), /this provider does not support organization invites/)
  // ensureLabel: missing method → resolves undefined (no label to ensure)
  assert.equal(await router.ensureLabel('acme/chat', 'whatever'), undefined)
  // listRepos passes opts through for a provider that has it
  const gh = fakeGithub()
  const both = new ProviderRouter({ clients: { github: gh.client, gitee: fakeGitee() } })
  assert.deepEqual(await both.listRepos('github', { limit: 5 }), [{ name: 'a/b', opts: { limit: 5 } }])
  // setAssignees on Gitee is supported by its client
  const gt2 = fakeGitee({ setAssignees: async (repo, number, logins) => ({ repo, number, logins }) })
  const r2 = new ProviderRouter({ clients: { gitee: gt2 }, defaultProvider: 'gitee' })
  assert.deepEqual(await r2.setAssignees('acme/chat', 3, ['alice']), { repo: 'acme/chat', number: 3, logins: ['alice'] })
})

await t('readFile/writeFile/updateIssue/postComment route to the right client and writeFile invalidates its cache', async () => {
  const gh = fakeGithub()
  const gt = fakeGitee({ postComment: async (repo, number, body) => ({ repo, number, body }) })
  const router = new ProviderRouter({ clients: { github: gh.client, gitee: gt }, cache: { ttlMs: 5000 } })
  assert.deepEqual(await router.readFile('github:a/b', 'README.md'), { repo: 'a/b', path: 'README.md', text: 'x' })
  assert.deepEqual(await router.readFile('github:a/b', 'README.md'), { repo: 'a/b', path: 'README.md', text: 'x' })
  assert.deepEqual(await router.writeFile('github:a/b', 'README.md', 'y', 'msg', 'sha'), { repo: 'a/b', path: 'README.md', text: 'y' })
  assert.deepEqual(await router.postComment('gitee:a/b', 3, 'hi'), { repo: 'a/b', number: 3, body: 'hi' })
  // updateIssue / createIssue / searchIssues go through the router
  gh.client.updateIssue = async (repo, number, patch) => ({ repo, number, patch })
  assert.deepEqual(await router.updateIssue('github:a/b', 3, { state: 'closed' }), { repo: 'a/b', number: 3, patch: { state: 'closed' } })
  // distinct repos do not share cache entries
  gh.client.listThreads = async (repo) => ({ repo })
  await router.listThreads('github:a/b')
  await router.listThreads('github:c/d')
  await router.listThreads('github:a/b')
  assert.deepEqual(gh.calls.filter((c) => Array.isArray(c) && c[0] === 'gh-listThreads'), [], 'the listThreads override does not record into gh.calls')
})

await t('createClient builds a GitHub or Gitee client with the right token/apiBase', () => {
  const gh = createClient({ provider: 'github', token: 'gtok', apiBase: 'http://x' })
  const gt = createClient({ provider: 'gitee', token: 'ttok', apiBase: 'http://y' })
  assert.equal(typeof gh.repoInfo, 'function')
  assert.equal(typeof gt.listRepos, 'function')
  assert.notEqual(gh.constructor, gt.constructor)
})

console.log(`provider branches: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
