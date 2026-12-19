import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { UsageStore } from '../lib/usage.js'

const dir = await mkdtemp(join(tmpdir(), 'relay-usage-'))
const file = join(dir, 'usage.json')
let now = Date.parse('2026-12-20T01:00:00Z')
const t = async (name, fn) => { try { await fn(); console.log('  ok  ', name) } catch (e) { console.error('  FAIL', name, '\n', e); process.exitCode = 1 } }
const store = new UsageStore({ file, now: () => now })

await t('record increments actions and daily counts', async () => {
  await store.record('comment.send')
  await store.record('comment.send')
  await store.record('agent.wake')
  const s = await store.summary()
  assert.equal(s.total, 3)
  assert.equal(s.actions[0].action, 'comment.send')
  assert.equal(s.actions[0].count, 2)
  assert.equal(s.actions[1].action, 'agent.wake')
  assert.equal(s.days['2026-12-20']['comment.send'], 2)
  assert.equal(s.days['2026-12-20']['agent.wake'], 1)
  assert.equal(s.actions[0].lastUsedAt, now)
})

await t('invalid actions are rejected', async () => {
  await assert.rejects(() => store.record('Bad Action!'))
  await assert.rejects(() => store.record(''))
  await assert.rejects(() => store.record('has space'))
})

await t('persists to disk and reloads the same counts', async () => {
  const raw = JSON.parse(await readFile(file, 'utf8'))
  assert.equal(raw.actions['comment.send'].count, 2)
  const again = new UsageStore({ file, now: () => now })
  const s = await again.summary()
  assert.equal(s.total, 3)
  assert.equal(s.actions[0].count, 2)
})

await t('prunes days older than maxDays', async () => {
  const s = new UsageStore({ file: join(dir, 'prune.json'), now: () => now, maxDays: 2 })
  await s.record('thread.open')
  now = Date.parse('2026-12-21T01:00:00Z'); await s.record('thread.open')
  now = Date.parse('2026-12-22T01:00:00Z'); await s.record('thread.open')
  now = Date.parse('2026-12-23T01:00:00Z'); await s.record('thread.open')
  const out = await s.summary()
  assert.deepEqual(Object.keys(out.days).sort(), ['2026-12-22', '2026-12-23'])
})

await t('corrupt file falls back to empty instead of throwing', async () => {
  const bad = join(dir, 'bad.json')
  const { writeFile } = await import('node:fs/promises')
  await writeFile(bad, '{not json')
  const s = new UsageStore({ file: bad, now: () => now })
  const out = await s.summary()
  assert.equal(out.total, 0)
  await s.record('thread.open')
  assert.equal((await s.summary()).total, 1)
})

await rm(dir, { recursive: true, force: true })
console.log(`usage store: done${process.exitCode ? ' (with failures)' : ''}`)
