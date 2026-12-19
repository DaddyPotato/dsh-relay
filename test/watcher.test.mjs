// Watcher unit tests: reason filtering, dedupe, ETag/304, error handling, timer.
import assert from 'node:assert/strict'
import { Watcher, toNotifyEvent, NOTIFY_REASONS } from '../lib/watcher.js'

let passed = 0
const ok = (m) => { passed++; console.log('  ok  ', m) }
const t = async (m, fn) => { try { await fn(); ok(m) } catch (e) { console.error('  FAIL', m, '\n', e); process.exitCode = 1 } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const notif = (over = {}) => ({
  id: 'n1', reason: 'mention', updated_at: '2026-12-19T10:00:00Z',
  subject: { title: 'thread T', url: 'https://api.github.com/repos/acme/x/issues/7', type: 'Issue' },
  repository: { full_name: 'acme/x' },
  ...over,
})

console.log('watcher')

await t('toNotifyEvent: reasons, issue and PR URLs, repo/title fields', () => {
  const ev = toNotifyEvent(notif())
  assert.equal(ev.reason, 'mention')
  assert.equal(ev.repo, 'acme/x')
  assert.equal(ev.number, 7)
  assert.equal(ev.title, 'thread T')
  assert.equal(ev.url, 'https://github.com/acme/x/issues/7')
  assert.equal(ev.type, 'Issue')

  assert.equal(toNotifyEvent(notif({ reason: 'subscribed' })), null)
  assert.equal(toNotifyEvent(notif({ reason: 'state_change' })), null)

  const pr = toNotifyEvent(notif({
    reason: 'review_requested',
    subject: { title: 'PR T', url: 'https://api.github.com/repos/acme/x/pulls/9', type: 'PullRequest' },
  }))
  assert.equal(pr.type, 'PullRequest')
  assert.equal(pr.number, 9)

  assert.equal(toNotifyEvent(notif({ subject: { title: 'x', url: 'https://api.github.com/repos/acme/x/milestones/1' } })), null)
  assert.equal(NOTIFY_REASONS.has('team_mention'), true)
  assert.equal(NOTIFY_REASONS.has('assigned'), true)
})

await t('emits only mention-type reasons, once per notification+updated_at', async () => {
  const items = [
    notif({ id: 'a', reason: 'mention' }),
    notif({ id: 'b', reason: 'subscribed' }),
    notif({ id: 'c', reason: 'assigned' }),
    notif({ id: 'd', reason: 'review_requested' }),
    notif({ id: 'e', reason: 'team_mention' }),
  ]
  const events = []
  let calls = 0
  const github = { async notifications() { calls++; return { notModified: false, etag: '"e1"', items } } }
  const w = new Watcher({ github, onEvent: (ev) => events.push(ev), pollSeconds: 3600 })
  const r1 = await w.pollOnce()
  assert.equal(r1.emitted, 4)
  assert.equal(events.length, 4)
  assert.deepEqual(events.map((e) => e.notificationId).sort(), ['a', 'c', 'd', 'e'])

  const r2 = await w.pollOnce()
  assert.equal(r2.emitted, 0)
  assert.equal(events.length, 4)
  assert.equal(calls, 2)
})

await t('new updated_at on the same notification is a fresh event', async () => {
  const events = []
  let items = [notif({ id: 'a' })]
  const github = { async notifications() { return { notModified: false, etag: null, items } } }
  const w = new Watcher({ github, onEvent: (ev) => events.push(ev), pollSeconds: 3600 })
  await w.pollOnce()
  await w.pollOnce()
  assert.equal(events.length, 1)
  items = [notif({ id: 'a', updated_at: '2026-12-19T11:00:00Z' })]
  const r = await w.pollOnce()
  assert.equal(r.emitted, 1)
  assert.equal(events.length, 2)
})

await t('304 notModified emits nothing', async () => {
  const events = []
  let lastOpts = null
  const github = { async notifications(opts) { lastOpts = opts; return { notModified: true, etag: '"e"', items: [] } } }
  const w = new Watcher({ github, onEvent: (ev) => events.push(ev), pollSeconds: 3600 })
  const r = await w.pollOnce()
  assert.equal(r.notModified, true)
  assert.equal(events.length, 0)
  assert.equal(lastOpts.etag, undefined)
})

await t('a throwing github does not throw out of pollOnce', async () => {
  const warnings = []
  const github = { async notifications() { throw new Error('boom') } }
  const w = new Watcher({ github, onEvent: () => {}, pollSeconds: 3600, logger: { warn: (...a) => warnings.push(a.join(' ')) } })
  const r = await w.pollOnce()
  assert.match(r.error, /boom/)
  assert.equal(warnings.length, 1)
})

await t('start polls immediately, repeats on the interval, stop ends it', async () => {
  let calls = 0
  const github = { async notifications() { calls++; return { notModified: false, etag: null, items: [] } } }
  const w = new Watcher({ github, onEvent: () => {}, pollSeconds: 0.02 })
  const stop = w.start()
  await sleep(70)
  stop()
  const atStop = calls
  assert.ok(atStop >= 2, `expected repeated polls, got ${atStop}`)
  await sleep(60)
  assert.equal(calls, atStop)
})

console.log(`watcher: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
