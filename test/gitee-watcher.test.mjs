// Gitee mention watcher: Gitee has no notifications API, so the watcher polls
// configured repos and emits an event for each NEW comment that @-mentions the
// viewer. First sighting is a baseline (no flood).
import assert from 'node:assert/strict'
import { GiteeWatcher, mentionsLogin } from '../lib/gitee-watcher.js'

let passed = 0
const t = async (name, fn) => { try { await fn(); passed++; console.log('  ok  ', name) } catch (e) { console.error('  FAIL', name, '\n', e); process.exitCode = 1 } }

function makeGitee() {
  const state = { threads: [], comments: {} }
  const gitee = {
    async listThreads() { return state.threads.map((x) => ({ ...x })) },
    async listComments(repo, number) { return (state.comments[number] || []).map((c) => ({ ...c })) },
  }
  return { gitee, state }
}

console.log('gitee watcher')

await t('mentionsLogin: @name matches, longer handles do not', () => {
  assert.equal(mentionsLogin('hey @me /agent', 'me'), true)
  assert.equal(mentionsLogin('hey @meow', 'me'), false)
  assert.equal(mentionsLogin('@me', 'me'), true)
  assert.equal(mentionsLogin('', 'me'), false)
})

await t('first poll records a baseline and emits nothing', async () => {
  const { gitee, state } = makeGitee()
  state.threads = [{ number: 'IL1', title: 'T', updatedAt: '2026-12-19T10:00:00Z', url: 'u', isPull: false }]
  state.comments.IL1 = [{ id: 1, author: 'alice', body: '@me please /agent', createdAt: '2026-12-19T10:00:00Z' }]
  const events = []
  const w = new GiteeWatcher({ gitee, repos: ['o/r'], viewerLogin: 'me', onEvent: (e) => events.push(e) })
  const res = await w.pollOnce()
  assert.equal(events.length, 0)
  assert.equal(res.emitted, 0)
  assert.equal(w.seenCount, 1)
})

await t('a new comment mentioning the viewer emits exactly one mention event', async () => {
  const { gitee, state } = makeGitee()
  state.threads = [{ number: 'IL1', title: 'T', updatedAt: '2026-12-19T10:00:00Z', url: 'https://gitee.com/o/r/issues/IL1', isPull: false }]
  state.comments.IL1 = [{ id: 1, author: 'alice', body: 'hello', createdAt: '2026-12-19T10:00:00Z' }]
  const events = []
  const w = new GiteeWatcher({ gitee, repos: ['o/r'], viewerLogin: 'me', onEvent: (e) => events.push(e) })
  await w.pollOnce()
  state.threads[0].updatedAt = '2026-12-19T11:00:00Z'
  state.comments.IL1.push({ id: 2, author: 'alice', body: 'ping @me /agent look', createdAt: '2026-12-19T11:00:00Z' })
  const res = await w.pollOnce()
  assert.equal(res.emitted, 1)
  assert.equal(events.length, 1)
  assert.equal(events[0].reason, 'mention')
  assert.equal(events[0].number, 'IL1')
  assert.equal(events[0].repo, 'o/r')
  assert.equal(events[0].title, 'T')
})

await t('the same comment is never emitted twice', async () => {
  const { gitee, state } = makeGitee()
  state.threads = [{ number: 'IL1', title: 'T', updatedAt: 'a', url: 'u' }]
  state.comments.IL1 = [{ id: 1, author: 'a', body: 'x', createdAt: 'a' }]
  const events = []
  const w = new GiteeWatcher({ gitee, repos: ['o/r'], viewerLogin: 'me', onEvent: (e) => events.push(e) })
  await w.pollOnce()
  state.threads[0].updatedAt = 'b'
  state.comments.IL1.push({ id: 2, author: 'alice', body: '@me', createdAt: 'b' })
  await w.pollOnce()
  await w.pollOnce()
  assert.equal(events.length, 1)
})

await t('a comment without a mention, or one the viewer wrote, emits nothing', async () => {
  const { gitee, state } = makeGitee()
  state.threads = [{ number: 'IL1', title: 'T', updatedAt: 'a', url: 'u' }]
  state.comments.IL1 = [{ id: 1, author: 'a', body: 'x', createdAt: 'a' }]
  const events = []
  const w = new GiteeWatcher({ gitee, repos: ['o/r'], viewerLogin: 'me', onEvent: (e) => events.push(e) })
  await w.pollOnce()
  state.threads[0].updatedAt = 'b'
  state.comments.IL1.push({ id: 2, author: 'alice', body: 'no mention here', createdAt: 'b' })
  state.comments.IL1.push({ id: 3, author: 'me', body: 'note to self @me', createdAt: 'b' })
  await w.pollOnce()
  assert.equal(events.length, 0)
})

await t('a failing repo is skipped without stopping the others', async () => {
  const good = makeGitee()
  good.state.threads = [{ number: 'IL1', title: 'T', updatedAt: 'a', url: 'u' }]
  good.state.comments.IL1 = [{ id: 1, author: 'a', body: 'x', createdAt: 'a' }]
  const flaky = { async listThreads() { throw new Error('boom') }, async listComments() { return [] } }
  const calls = []
  const events = []
  // GiteeWatcher takes one client; simulate per-repo failure with a client that throws for one repo.
  const gitee = {
    async listThreads(repo, opts) { if (repo === 'bad/r') throw new Error('boom'); return good.gitee.listThreads(repo, opts) },
    async listComments(repo, n, o) { return good.gitee.listComments(repo, n, o) },
  }
  const w = new GiteeWatcher({ gitee, repos: ['bad/r', 'o/r'], viewerLogin: 'me', onEvent: (e) => events.push(e), logger: { warn: (m) => calls.push(m) } })
  const res = await w.pollOnce()
  assert.equal(res.emitted, 0)
  assert.equal(w.seenCount, 1)
  assert.equal(res.errors.length, 1)
  assert.ok(calls.length >= 1)
})

console.log(`gitee watcher: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
