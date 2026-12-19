import assert from 'node:assert/strict'
import { buildDraftContext, buildDraftUserText, DRAFT_SYSTEM } from '../lib/draft-chat.js'

let passed = 0
const t = async (m, fn) => { try { await fn(); passed++; console.log('  ok  ', m) } catch (e) { console.error('  FAIL', m, '\n', e); process.exitCode = 1 } }
console.log('draft chat')
await t('context contains issue metadata, body and comments with reply relation', () => {
  const s = buildDraftContext({ repo: 'acme/chat', number: 7, thread: { title: '#大厅', body: '主题', state: 'open', author: 'a', url: 'u' }, comments: [
    { id: 1, author: 'a', body: '第一句', createdAt: 't1' },
    { id: 2, author: 'b', body: '回复', createdAt: 't2', replyTo: 1 },
  ] })
  assert.match(s, /仓库：acme\/chat/)
  assert.match(s, /标题：#大厅/)
  assert.match(s, /## 正文\n主题/)
  assert.match(s, /@b · t2 · 回复 #1\n回复/)
  assert.match(DRAFT_SYSTEM, /不要调用工具/)
})
await t('old comments are dropped under the limit and marked as omitted', () => {
  const comments = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, author: 'a', body: 'x'.repeat(400), createdAt: 't' }))
  const s = buildDraftContext({ repo: 'a/b', number: 1, thread: { title: 't', body: '' }, comments, limit: 3000 })
  assert.ok(s.length < 3200)
  assert.match(s, /更早的 \d+ 条评论已省略/)
})
await t('user text carries the transcript and last request', () => {
  const u = buildDraftUserText({ context: 'CTX', messages: [{ role: 'user', text: '怎么说' }, { role: 'assistant', text: '草稿' }, { role: 'user', text: '短一点' }] })
  assert.match(u, /CTX/)
  assert.match(u, /我：怎么说/)
  assert.match(u, /助手：草稿/)
  assert.match(u, /我：短一点/)
})
console.log(`draft chat: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
