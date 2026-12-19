// WatchHub unit tests: shared poller, change detection, unsubscribe, dispose.
import assert from 'node:assert/strict'
import { WatchHub, threadSignature } from '../lib/watch-hub.js'

let passed = 0
const ok = (m) => { passed++; console.log('  ok  ', m) }
const t = async (m, fn) => { try { await fn(); ok(m) } catch (e) { console.error('  FAIL', m, '\n', e); process.exitCode = 1 } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const waitFor = async (fn, ms = 1500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(10) } return false }

console.log('watch hub')

const snapOf = (id) => ({
  thread: { state: 'open', title: 'T', updatedAt: 'u' + id, comments: 1 },
  comments: [{ id }],
})

await t('threadSignature changes when the last comment id, updatedAt or state changes', () => {
  const a = threadSignature(snapOf(1))
  assert.equal(a, threadSignature(snapOf(1)))
  assert.notEqual(a, threadSignature(snapOf(2)))
  assert.notEqual(a, threadSignature({ thread: { state: 'closed', title: 'T', updatedAt: 'u1', comments: 1 }, comments: [{ id: 1 }] }))
  assert.notEqual(a, threadSignature({ thread: { state: 'open', title: 'T2', updatedAt: 'u1', comments: 1 }, comments: [{ id: 1 }] }))
})

await t('first poll records a baseline; a change notifies every subscriber once', async () => {
  let snap = snapOf(1)
  let calls = 0
  const hub = new WatchHub({ getService: () => ({ async getThread() { calls++; return snap } }), intervalMs: 20 })
  const a = []
  const b = []
  const offA = hub.watch('acme/x#12', (ev) => a.push(ev))
  const offB = hub.watch('acme/x#12', (ev) => b.push(ev))
  assert.equal(hub.size, 1, 'one shared poller for the same thread')
  assert.ok(await waitFor(() => calls >= 1))
  await sleep(50)
  assert.equal(a.length, 0, 'baseline emits nothing')

  snap = snapOf(2)
  assert.ok(await waitFor(() => a.length >= 1 && b.length >= 1))
  assert.equal(a[0].repo, 'acme/x')
  assert.equal(a[0].number, 12)
  await sleep(60)
  assert.equal(a.length, 1, 'unchanged snapshot does not re-emit')

  offA()
  offB()
  assert.equal(hub.size, 0)
  const after = calls
  await sleep(60)
  assert.equal(calls, after, 'no polling after the last subscriber left')
  hub.dispose()
})

await t('getThread errors are logged, not thrown, and polling continues', async () => {
  let fail = true
  let calls = 0
  const warnings = []
  const hub = new WatchHub({
    getService: () => ({ async getThread() { calls++; if (fail) throw new Error('boom'); return snapOf(1) } }),
    logger: { warn: (m) => warnings.push(m) },
    intervalMs: 20,
  })
  const off = hub.watch('acme/x#1', () => {})
  assert.ok(await waitFor(() => warnings.length >= 1))
  assert.match(warnings[0], /boom/)
  fail = false
  const before = calls
  assert.ok(await waitFor(() => calls > before + 1))
  off()
  hub.dispose()
})

await t('dispose stops all pollers', async () => {
  let calls = 0
  const hub = new WatchHub({ getService: () => ({ async getThread() { calls++; return snapOf(1) } }), intervalMs: 20 })
  hub.watch('acme/x#1', () => {})
  await waitFor(() => calls >= 1)
  hub.dispose()
  assert.equal(hub.size, 0)
  const after = calls
  await sleep(60)
  assert.equal(calls, after)
})

await t('a Gitee issue key like "gitee:acme/x#IL4DX2" keeps its string number (no NaN)', async () => {
  const seen = []
  let snap = snapOf(1)
  const hub = new WatchHub({
    getService: () => ({
      async getThread({ repo, number }) { seen.push({ repo, number }); return snap },
    }),
    intervalMs: 20,
  })
  const events = []
  const off = hub.watch('gitee:acme/x#IL4DX2', (ev) => events.push(ev))
  assert.ok(await waitFor(() => seen.length >= 1))
  assert.deepEqual(seen[0], { repo: 'gitee:acme/x', number: 'IL4DX2' }, 'number must stay the string ident, never NaN')
  snap = snapOf(2)
  assert.ok(await waitFor(() => events.length >= 1))
  assert.equal(events[0].number, 'IL4DX2')
  off()
  hub.dispose()
})

console.log(`watch hub: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
