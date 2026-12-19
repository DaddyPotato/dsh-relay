// Shared project conventions: file format round trip, the propose → approve
// (write to repo) → reject flow, and that nothing reaches the repo before a
// human on this machine approves.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseConventions, renderConventions, normalizeProposal, SharedConventions, CONVENTIONS_PATH } from '../lib/conventions.js'

let passed = 0
const t = async (m, fn) => { try { await fn(); passed++; console.log('  ok  ', m) } catch (e) { console.error('  FAIL', m, '\n', e); process.exitCode = 1 } }

console.log('conventions')

await t('file format: entries with id/by/at/heading round-trip; text outside entries survives as preamble', () => {
  const text = renderConventions('api', [{ id: 'c1', by: 'chen', at: '2026-12-20T00:00:00Z', heading: '时间字段', body: '统一使用 UTC。' }, { id: 'c2', by: 'haobo', at: '2026-12-20T01:00:00Z', heading: '错误码', body: '- 401 未登录\n- 403 无权限' }], '这里是团队约定，Agent 只能提议，人确认后写入。')
  const parsed = parseConventions(text)
  assert.equal(parsed.entries.length, 2)
  assert.equal(parsed.entries[0].heading, '时间字段'); assert.equal(parsed.entries[0].by, 'chen'); assert.equal(parsed.entries[0].body, '统一使用 UTC。')
  assert.equal(parsed.entries[1].body, '- 401 未登录\n- 403 无权限')
  assert.match(parsed.preamble, /Agent 只能提议/)
  assert.match(text, /# api conventions/)
  // A file without our marker is still readable (preamble = whole text), so a hand-written file degrades gracefully
  const plain = parseConventions('# 我们自己的约定\n\n- 用 pnpm')
  assert.equal(plain.entries.length, 0); assert.match(plain.preamble, /pnpm/)
})

await t('normalizeProposal validates heading, body, markers and repo', () => {
  assert.throws(() => normalizeProposal({ heading: '', body: 'x', repo: 'a/b' }), /heading/)
  assert.throws(() => normalizeProposal({ heading: 'h', body: 'x <!-- y -->', repo: 'a/b' }), /comment/)
  assert.throws(() => normalizeProposal({ heading: 'h', body: 'x', repo: 'nope' }), /repository/)
  assert.deepEqual(normalizeProposal({ heading: ' h ', body: ' b ', repo: 'github:a/b', by: 'me!' }), { repo: 'github:a/b', heading: 'h', body: 'b', source: '', by: 'me' })
})

await t('propose never writes to the repo; approve writes once with attribution and the repo becomes the source of truth', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'relay-conv-'))
  try {
    const files = new Map()
    const writes = []
    const store = new SharedConventions({
      file: join(dir, 'proposals.json'),
      readFile: async (repo) => (files.has(repo) ? { text: files.get(repo).text, sha: files.get(repo).sha } : null),
      writeFile: async (repo, text, message) => { writes.push({ repo, message }); files.set(repo, { text, sha: 'sha' + writes.length }); return { sha: 'sha' + writes.length } },
    })
    const p = await store.propose({ heading: '时间字段', body: '统一使用 UTC。', source: '#12 登录接口讨论', by: 'chen', repo: 'acme/api' })
    assert.equal(p.status, 'proposed'); assert.match(p.id, /^c[0-9a-f]{10}$/)
    assert.equal(writes.length, 0, 'nothing written to the repo yet')
    assert.equal((await store.read('acme/api')).exists, false)
    // Same proposal twice is deduped while still proposed
    const again = await store.propose({ heading: '时间字段', body: '统一使用 UTC。', by: 'chen', repo: 'acme/api' })
    assert.equal(again.id, p.id)
    assert.equal((await store.list('acme/api')).length, 1)
    const approved = await store.approve(p.id, { by: 'chen' })
    assert.equal(approved.status, 'approved'); assert.equal(approved.sha, 'sha1')
    assert.equal(writes.length, 1); assert.match(writes[0].message, /时间字段/)
    const shared = await store.read('acme/api')
    assert.equal(shared.exists, true); assert.equal(shared.entries.length, 1)
    assert.equal(shared.entries[0].by, 'chen'); assert.equal(shared.entries[0].heading, '时间字段')
    assert.equal(shared.entries[0].source, undefined, 'source stays local; the repo carries the text only')
    // A second, different proposal → approving replaces nothing of the first
    const p2 = await store.propose({ heading: '错误码', body: '401 未登录', by: 'haobo', repo: 'acme/api' })
    await store.approve(p2.id, { by: 'haobo' })
    const both = await store.read('acme/api')
    assert.deepEqual(both.entries.map((e) => e.heading), ['时间字段', '错误码'])
    // Approving twice / rejecting an approved one is refused
    await assert.rejects(() => store.approve(p.id), /already approved/)
    await assert.rejects(() => store.reject(p.id), /already approved/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

await t('reject keeps the repo untouched; proposals persist across a restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'relay-conv-'))
  try {
    let writes = 0
    const file = join(dir, 'proposals.json')
    const mk = () => new SharedConventions({ file, readFile: async () => null, writeFile: async () => { writes++; return { sha: 's' } } })
    const a = mk()
    const p = await a.propose({ heading: 'h', body: 'b', repo: 'o/r' })
    await a.reject(p.id)
    assert.equal(writes, 0)
    const b = mk()
    const rows = await b.list()
    assert.equal(rows.length, 1); assert.equal(rows[0].status, 'rejected')
    await assert.rejects(() => b.approve(p.id), /already rejected/)
    assert.equal(CONVENTIONS_PATH, '.pair/CONVENTIONS.md')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

console.log(`conventions: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
