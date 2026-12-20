import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtemp, rm } from 'node:fs/promises'
import { MemoryStore, scopeKey, SCOPE_SLOTS, MAX_SLOT_CHARS, REVISION_LIMIT } from '../lib/memory-store.js'
import { mirrorPath } from '../lib/memory-store.js'
import { buildDigest, resolveScopes, searchMemory, DIGEST_BUDGETS, DIGEST_PREFIX, TRUNCATED_SUFFIX } from '../lib/memory-context.js'

let passed = 0
const t = async (m, fn) => { try { await fn(); passed++; console.log('  ok  ', m) } catch (e) { console.error('  FAIL', m, '\n', e); process.exitCode = 1 } }
const tmpFile = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rl-memory-'))
  return { dir, file: join(dir, 'memory.json') }
}
console.log('memory store')

await t('scopeKey builds personal/workspace/channel/thread keys and routes provider prefixes', () => {
  assert.equal(scopeKey({ scope: 'personal', provider: 'github', login: 'me' }), 'personal:github:me')
  assert.equal(scopeKey({ scope: 'workspace', repo: 'acme/chat' }), 'workspace:github:acme/chat')
  assert.equal(scopeKey({ scope: 'workspace', provider: 'gitee', repo: 'a/b' }), 'workspace:gitee:a/b')
  assert.equal(scopeKey({ scope: 'workspace', repo: 'gitee:a/b' }), 'workspace:gitee:a/b')
  assert.equal(scopeKey({ scope: 'channel', repo: 'acme/chat', number: 11 }), 'channel:github:acme/chat#11')
  assert.equal(scopeKey({ scope: 'thread', repo: 'acme/chat', number: 11 }), 'thread:github:acme/chat#11')
  assert.equal(scopeKey({ scope: 'thread', repo: 'acme/chat', number: 11, rootCommentId: 501 }), 'thread:github:acme/chat#11/501')
  assert.throws(() => scopeKey({ scope: 'workspace' }), /repo is required/)
  assert.throws(() => scopeKey({ scope: 'channel', repo: 'a/b' }), /number is required/)
  assert.throws(() => scopeKey({ scope: 'personal' }), /login is required/)
  assert.throws(() => scopeKey({ scope: 'nope', repo: 'a/b' }), /unknown memory scope/)
})

await t('writes/reads fixed slots, persists, and survives reload', async () => {
  const { dir, file } = await tmpFile()
  try {
    const s = new MemoryStore({ file }); await s.load()
    const key = scopeKey({ scope: 'workspace', repo: 'acme/chat' })
    assert.equal(SCOPE_SLOTS.workspace.conventions, '约定')
    assert.equal(SCOPE_SLOTS.workspace.design_style, '设计风格与思路')
    assert.equal(SCOPE_SLOTS.workspace.requirements, '需求与边界')
    const w = await s.write({ key, slot: 'conventions', content: '用中文', by: 'agent' })
    assert.equal(w.updatedBy, 'agent')
    assert.equal(w.chars, 3)
    const again = new MemoryStore({ file }); await again.load()
    assert.equal(again.getSlot(key, 'conventions').content, '用中文')
    assert.equal(again.listScope(key).find((x) => x.slot === 'conventions').label, '约定')
    assert.equal(again.listScope(key).find((x) => x.slot === 'design_style').content, '')
    assert.equal((await fs.stat(file)).mode & 0o777, 0o600)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

await t('rejects unknown slots, overlong content and missing params', async () => {
  const { dir, file } = await tmpFile()
  try {
    const s = new MemoryStore({ file }); await s.load()
    const key = scopeKey({ scope: 'workspace', repo: 'acme/chat' })
    await assert.rejects(() => s.write({ key, slot: 'nope', content: 'x' }), /unknown memory slot/)
    await assert.rejects(() => s.write({ key: 'channel:github:a/b#1', slot: 'background', content: 'x' }), /unknown memory slot/)
    await assert.rejects(() => s.write({ key, slot: 'conventions', content: 'x'.repeat(MAX_SLOT_CHARS + 1) }), /too long/)
    await assert.rejects(() => s.write({ key, slot: 'conventions', content: 1 }), /must be a string/)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

await t('writes reject a stale baseUpdatedAt instead of overwriting newer memory', async () => {
  const { dir, file } = await tmpFile()
  try {
    const s = new MemoryStore({ file }); await s.load()
    const key = scopeKey({ scope: 'workspace', repo: 'acme/chat' })
    const first = await s.write({ key, slot: 'conventions', content: 'v1' })
    await assert.rejects(
      () => s.write({ key, slot: 'conventions', content: 'stale overwrite', baseUpdatedAt: first.updatedAt - 1 }),
      /changed since/,
    )
    assert.equal(s.getSlot(key, 'conventions').content, 'v1')
    const second = await s.write({ key, slot: 'conventions', content: 'v2', baseUpdatedAt: first.updatedAt })
    assert.equal(second.content, 'v2')
    assert.equal(s.getSlot(key, 'conventions').content, 'v2')
  } finally { await rm(dir, { recursive: true, force: true }) }
})

await t('empty content clears the slot; revisions are capped and restorable', async () => {
  const { dir, file } = await tmpFile()
  try {
    const s = new MemoryStore({ file }); await s.load()
    const key = scopeKey({ scope: 'thread', repo: 'acme/chat', number: 7 })
    await s.write({ key, slot: 'status', content: 'v0' })
    for (let i = 1; i <= REVISION_LIMIT + 5; i++) await s.write({ key, slot: 'status', content: 'v' + i, by: 'agent' })
    const rec = s.getSlot(key, 'status')
    assert.equal(rec.revisions.length, REVISION_LIMIT)
    assert.equal(rec.content, 'v' + (REVISION_LIMIT + 5))
    const lastRev = rec.revisions[rec.revisions.length - 1]
    assert.equal(lastRev.content, 'v' + (REVISION_LIMIT + 4))
    await s.restore({ key, slot: 'status', index: rec.revisions.length - 1 })
    assert.equal(s.getSlot(key, 'status').content, 'v' + (REVISION_LIMIT + 4))
    await s.write({ key, slot: 'status', content: '' })
    assert.equal(s.getSlot(key, 'status').content, '')
    assert.equal(s.listScope(key).find((x) => x.slot === 'status').content, '')
  } finally { await rm(dir, { recursive: true, force: true }) }
})

await t('old workspace background slot migrates to requirements on load', async () => {
  const { dir, file } = await tmpFile()
  try {
    await fs.writeFile(file, JSON.stringify({ version: 1, scopes: {
      'workspace:github:a/b': { slots: { background: { content: '旧背景', updatedAt: 1, updatedBy: 'human', revisions: [] } } },
    } }))
    const s = new MemoryStore({ file }); await s.load()
    const req = s.getSlot('workspace:github:a/b', 'requirements')
    assert.equal(req.content, '旧背景')
    assert.equal(s.snapshot().scopes['workspace:github:a/b'].slots.background, undefined)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

await t('corrupt JSON is parked aside and the store starts empty', async () => {
  const { dir, file } = await tmpFile()
  try {
    await fs.writeFile(file, '{not json')
    const s = new MemoryStore({ file }); await s.load()
    assert.deepEqual(s.snapshot().scopes, {})
    const files = await fs.readdir(dir)
    assert.ok(files.some((f) => f.startsWith('memory.json.corrupt-')))
    await s.write({ key: scopeKey({ scope: 'workspace', repo: 'a/b' }), slot: 'conventions', content: 'ok' })
  } finally { await rm(dir, { recursive: true, force: true }) }
})

await t('unknown store version becomes read-only instead of overwriting', async () => {
  const { dir, file } = await tmpFile()
  try {
    await fs.writeFile(file, JSON.stringify({ version: 99, scopes: {} }))
    const s = new MemoryStore({ file }); await s.load()
    assert.match(s.readOnlyReason, /version/)
    await assert.rejects(() => s.write({ key: scopeKey({ scope: 'workspace', repo: 'a/b' }), slot: 'conventions', content: 'x' }), /read-only/)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

await t('concurrent writes are serialized and all persisted', async () => {
  const { dir, file } = await tmpFile()
  try {
    const s = new MemoryStore({ file }); await s.load()
    const key = scopeKey({ scope: 'channel', repo: 'acme/chat', number: 11 })
    await Promise.all(['purpose', 'standing_context', 'decisions'].map((slot, i) => s.write({ key, slot, content: 'c' + i })))
    const again = new MemoryStore({ file }); await again.load()
    assert.deepEqual(again.listScope(key).filter((x) => x.content).map((x) => x.content), ['c0', 'c1', 'c2'])
  } finally { await rm(dir, { recursive: true, force: true }) }
})

await t('MemoryContext resolves four scopes in order and omits empty ones', async () => {
  const { dir, file } = await tmpFile()
  try {
    const s = new MemoryStore({ file }); await s.load()
    const base = { repo: 'gitee:acme/chat', number: 9, login: 'me' }
    await s.write({ key: scopeKey({ scope: 'personal', provider: 'gitee', login: 'me' }), slot: 'reply_style', content: '简短' })
    await s.write({ key: scopeKey({ scope: 'workspace', repo: 'gitee:acme/chat' }), slot: 'conventions', content: '中文' })
    await s.write({ key: scopeKey({ scope: 'channel', provider: 'gitee', repo: 'acme/chat', number: 9 }), slot: 'standing_context', content: '频道背景' })
    await s.write({ key: scopeKey({ scope: 'thread', provider: 'gitee', repo: 'acme/chat', number: 9, rootCommentId: 55 }), slot: 'status', content: '线程进展' })
    const layers = resolveScopes({ store: s, provider: 'gitee', login: 'me', repo: 'acme/chat', number: 9, rootCommentId: 55 })
    assert.deepEqual(layers.map((x) => x.scope), ['personal', 'workspace', 'channel', 'thread'])
    assert.equal(layers[3].key, 'thread:gitee:acme/chat#9/55')
    const d = buildDigest({ store: s, provider: 'gitee', login: 'me', repo: 'acme/chat', number: 9, rootCommentId: 55 })
    assert.ok(d.startsWith(DIGEST_PREFIX))
    assert.ok(d.indexOf('我的工作方式') < d.indexOf('项目上下文') && d.indexOf('项目上下文') < d.indexOf('频道上下文') && d.indexOf('频道上下文') < d.indexOf('任务上下文'))
    assert.ok(d.includes('[记忆 · 任务上下文 · 当前状态]\n线程进展'))
    assert.equal(buildDigest({ store: s }), '')
  } finally { await rm(dir, { recursive: true, force: true }) }
})

await t('a channel resolves channel context only — no task/thread context for a persistent topic', async () => {
  const { dir, file } = await tmpFile()
  try {
    const s = new MemoryStore({ file }); await s.load()
    await s.write({ key: scopeKey({ scope: 'channel', repo: 'acme/chat', number: 2 }), slot: 'purpose', content: '常驻社区话题' })
    await s.write({ key: scopeKey({ scope: 'thread', repo: 'acme/chat', number: 2 }), slot: 'status', content: '旧的误写任务上下文' })
    await s.write({ key: scopeKey({ scope: 'thread', repo: 'acme/chat', number: 2, rootCommentId: 55 }), slot: 'goal', content: '频道消息的任务上下文' })
    const layers = resolveScopes({ store: s, provider: 'github', login: 'me', repo: 'acme/chat', number: 2, isChannel: true })
    assert.deepEqual(layers.map((x) => x.scope), ['personal', 'workspace', 'channel'].filter((x) => layers.some((l) => l.scope === x)))
    assert.ok(layers.some((x) => x.scope === 'channel'))
    assert.ok(!layers.some((x) => x.scope === 'thread'), 'channel gets no thread/task scope')
    const d = buildDigest({ store: s, provider: 'github', login: 'me', repo: 'acme/chat', number: 2, rootCommentId: 55, isChannel: true })
    assert.ok(d.includes('常驻社区话题'))
    assert.ok(!d.includes('任务上下文') && !d.includes('旧的误写任务上下文') && !d.includes('频道消息的任务上下文'))
    // an ordinary issue thread at the same number still gets thread scope
    const issue = resolveScopes({ store: s, provider: 'github', login: 'me', repo: 'acme/chat', number: 2 })
    assert.ok(issue.some((x) => x.scope === 'thread'))
  } finally { await rm(dir, { recursive: true, force: true }) }
})

await t('MemoryContext truncates over-budget slots and skips missing scopes', async () => {
  const { dir, file } = await tmpFile()
  try {
    const s = new MemoryStore({ file }); await s.load()
    await s.write({ key: scopeKey({ scope: 'workspace', repo: 'a/b' }), slot: 'requirements', content: 'x'.repeat(DIGEST_BUDGETS.workspace + 50) })
    const d = buildDigest({ store: s, repo: 'a/b' })
    assert.ok(d.includes('[记忆 · 项目上下文 · 需求与边界]'))
    assert.ok(d.includes(TRUNCATED_SUFFIX))
    assert.ok(d.length < DIGEST_BUDGETS.workspace + 200)
    assert.ok(!d.includes('我的工作方式'))
  } finally { await rm(dir, { recursive: true, force: true }) }
})

await t('temporary channel and thread context expires from the digest after its retention window', async () => {
  const { dir, file } = await tmpFile()
  try {
    const s = new MemoryStore({ file }); await s.load()
    const now = Date.now()
    await s.write({ key: scopeKey({ scope: 'personal', provider: 'github', login: 'me' }), slot: 'reply_style', content: '简洁' })
    await s.write({ key: scopeKey({ scope: 'workspace', repo: 'acme/chat' }), slot: 'conventions', content: '中文' })
    await s.write({ key: scopeKey({ scope: 'channel', repo: 'acme/chat', number: 2 }), slot: 'purpose', content: '频道背景' })
    await s.write({ key: scopeKey({ scope: 'thread', repo: 'acme/chat', number: 3 }), slot: 'status', content: '线程进展' })
    const query = { store: s, provider: 'github', login: 'me', repo: 'acme/chat', number: 2 }
    assert.ok(buildDigest({ ...query, now }).includes('频道背景'))
    const threadInput = { ...query, number: 3, now }
    assert.ok(buildDigest(threadInput).includes('线程进展'))
    assert.ok(s.listScope('channel:github:acme/chat#2').find((x) => x.slot === 'purpose').expiresAt > now)
    assert.ok(s.listScope('thread:github:acme/chat#3').find((x) => x.slot === 'status').expiresAt > now)

    const day = 24 * 60 * 60 * 1000
    const afterThread = now + 15 * day
    assert.ok(!buildDigest({ ...threadInput, now: afterThread }).includes('线程进展'))
    assert.equal(searchMemory({ store: s, provider: 'github', login: 'me', repo: 'acme/chat', query: '线程进展', now: afterThread }).length, 0, 'expired thread context is not searchable')
    assert.ok(buildDigest({ ...query, now: afterThread }).includes('频道背景'))
    const afterChannel = now + 31 * day
    const late = buildDigest({ ...query, now: afterChannel })
    assert.ok(!late.includes('频道背景'))
    assert.ok(late.includes('中文') && late.includes('简洁'), 'long-term memory never expires')
  } finally { await rm(dir, { recursive: true, force: true }) }
})

await t('Markdown mirror files are written per scope with readable headings', async () => {
  const { dir, file } = await tmpFile()
  try {
    const mirror = join(dir, 'mirror')
    const s = new MemoryStore({ file, mirrorDir: mirror }); await s.load()
    await s.write({ key: scopeKey({ scope: 'workspace', repo: 'acme/chat' }), slot: 'design_style', content: 'Soft Wave' })
    const wsText = await fs.readFile(mirrorPath(mirror, 'workspace:github:acme/chat').file, 'utf8')
    assert.match(wsText, /# 项目上下文/)
    assert.match(wsText, /## 设计风格与思路/)
    assert.match(wsText, /Soft Wave/)
    await s.write({ key: scopeKey({ scope: 'thread', repo: 'acme/chat', number: 9, rootCommentId: '55' }), slot: 'status', content: '进行中' })
    const thText = await fs.readFile(mirrorPath(mirror, 'thread:github:acme/chat#9/55').file, 'utf8')
    assert.match(thText, /# 任务上下文/)
    assert.match(thText, /进行中/)
    await s.write({ key: scopeKey({ scope: 'personal', provider: 'github', login: 'me' }), slot: 'reply_style', content: '简洁' })
    const pText = await fs.readFile(mirrorPath(mirror, 'personal:github:me').file, 'utf8')
    assert.match(pText, /# 我的工作方式/)
    assert.match(pText, /简洁/)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

await t('searchMemory does a local keyword search (no embeddings) scoped to personal + workspace', async () => {
  const { dir, file } = await tmpFile()
  try {
    const s = new MemoryStore({ file }); await s.load()
    await s.write({ key: scopeKey({ scope: 'personal', provider: 'github', login: 'me' }), slot: 'reply_style', content: '简洁中文' })
    await s.write({ key: scopeKey({ scope: 'workspace', repo: 'acme/chat' }), slot: 'conventions', content: '用中文回复' })
    await s.write({ key: scopeKey({ scope: 'thread', repo: 'acme/chat', number: 9 }), slot: 'status', content: '正在用中文调查' })
    await s.write({ key: scopeKey({ scope: 'workspace', repo: 'acme/other' }), slot: 'conventions', content: '中文 不应出现' })
    await s.write({ key: 'workspace:github:acme/chat-old', slot: 'conventions', content: '中文 旧仓库' })
    await s.write({ key: 'personal:github:me2', slot: 'reply_style', content: '中文 另一个人' })
    const hits = searchMemory({ store: s, provider: 'github', login: 'me', repo: 'acme/chat', query: '中文' })
    assert.equal(hits.length, 3)
    assert.ok(hits.every((h) => h.key.includes('acme/chat') || h.key === 'personal:github:me'))
    assert.ok(hits.some((h) => h.scope === 'workspace' && h.label === '约定'))
    assert.ok(hits.some((h) => h.scope === 'thread' && h.slot === 'status'))
    assert.deepEqual(searchMemory({ store: s, repo: 'acme/chat', query: '不存在' }), [])
    assert.deepEqual(searchMemory({ store: s, repo: 'acme/chat', query: '   ' }), [])
  } finally { await rm(dir, { recursive: true, force: true }) }
})

console.log(`memory store: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
