import assert from 'node:assert/strict'
import { Mem0Memory, mem0Scope } from '../lib/mem0-adapter.js'

let passed = 0
const t = async (m, fn) => { try { await fn(); passed++; console.log('  ok  ', m) } catch (e) { console.error('  FAIL', m, '\n', e); process.exitCode = 1 } }
console.log('mem0 adapter')

function fakeClient() {
  const calls = { add: [], search: [], getAll: [], delete: [] }
  const client = {
    async add(messages, opts) { calls.add.push({ messages, opts }); return { results: [{ id: 'm1', memory: '用户喜欢简洁中文', event: 'ADD' }] } },
    async search(q, opts) { calls.search.push({ q, opts }); return { results: [{ id: 'm1', memory: '用户喜欢简洁中文', score: 0.9 }, { id: 'm2', memory: '项目用 Soft Wave', score: 0.5 }] } },
    async getAll(opts) { calls.getAll.push(opts); return { results: [{ id: 'm1', memory: '用户喜欢简洁中文' }, { id: 'm2', memory: '项目用 Soft Wave' }] } },
    async delete(id) { calls.delete.push(id); return { message: 'deleted' } },
  }
  return { client, calls }
}

await t('disabled unless url is configured', async () => {
  const m = new Mem0Memory({})
  assert.equal(m.enabled, false)
  assert.deepEqual(await m.search({ repo: 'a/b', login: 'me', query: 'x' }), [])
  assert.deepEqual(await m.rememberThread({ repo: 'a/b', login: 'me', comments: [] }), { enabled: false, added: 0, results: [] })
})

await t('scope maps provider/repo/login to Mem0 user_id and agent_id', () => {
  assert.deepEqual(mem0Scope({ repo: 'gitee:acme/chat', provider: 'github', login: 'me' }), { userId: 'github-chat:gitee:me', agentId: 'github-chat:gitee:acme/chat' })
  assert.deepEqual(mem0Scope({ repo: 'acme/chat', login: '' }), { userId: 'github-chat:github:local', agentId: 'github-chat:github:acme/chat' })
})

await t('rememberThread sends messages + scope/metadata and maps roles', async () => {
  const { client, calls } = fakeClient()
  let made = null
  const m = new Mem0Memory({ url: 'http://llm.local/v1', apiKey: 'k', model: 'm', embedModel: 'e', dbPath: '/tmp/x.db', clientFactory: async (cfg) => { made = cfg; return client } })
  assert.equal(m.enabled, true)
  const res = await m.rememberThread({ repo: 'acme/chat', number: 12, rootCommentId: '501', title: '设计讨论', login: 'me', comments: [
    { author: 'me', body: '喜欢简洁' }, { author: 'other', body: '用 Soft Wave' }, { author: 'me', body: '   ' },
  ] })
  assert.equal(res.added, 1)
  assert.equal(calls.add.length, 1)
  assert.deepEqual(calls.add[0].messages, [
    { role: 'assistant', content: '@me: 喜欢简洁' },
    { role: 'user', content: '@other: 用 Soft Wave' },
  ])
  assert.equal(calls.add[0].opts.userId, 'github-chat:github:me')
  assert.equal(calls.add[0].opts.agentId, 'github-chat:github:acme/chat')
  assert.equal(calls.add[0].opts.runId, 'thread:12/501')
  assert.equal(calls.add[0].opts.metadata.title, '设计讨论')
  assert.equal(made.llm.provider, 'openai')
  assert.equal(made.llm.config.baseURL, 'http://llm.local/v1')
  assert.equal(made.llm.config.model, 'm')
  assert.equal(made.embedder.config.baseURL, 'http://llm.local/v1')
  assert.equal(made.vectorStore.provider, 'memory')
  assert.equal(made.vectorStore.config.dbPath, '/tmp/x.db')
  assert.equal(made.disableHistory, true)
})

await t('search/list/remove use workspace filters and ownership check', async () => {
  const { client, calls } = fakeClient()
  const m = new Mem0Memory({ url: 'http://x/v1', clientFactory: async () => client })
  const hits = await m.search({ repo: 'acme/chat', login: 'me', query: '风格', limit: 3 })
  assert.equal(hits.length, 2)
  assert.deepEqual(calls.search[0], { q: '风格', opts: { topK: 3, filters: { user_id: 'github-chat:github:me', agent_id: 'github-chat:github:acme/chat' } } })
  const all = await m.list({ repo: 'acme/chat', login: 'me' })
  assert.equal(all.length, 2)
  assert.equal(calls.getAll[0].topK, 100)
  assert.equal(calls.getAll[0].filters.agent_id, 'github-chat:github:acme/chat')
  await m.remove({ repo: 'acme/chat', login: 'me', id: 'm1' })
  assert.deepEqual(calls.delete, ['m1'])
  await assert.rejects(() => m.remove({ repo: 'acme/chat', login: 'me', id: 'missing' }), /memory not found/)
})

console.log(`mem0 adapter: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
