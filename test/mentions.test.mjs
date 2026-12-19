import assert from 'node:assert/strict'
import { mentionRoute } from '../lib/mentions.js'

let passed = 0
const t = async (m, fn) => { try { await fn(); passed++; console.log('  ok  ', m) } catch (e) { console.error('  FAIL', m, '\n', e); process.exitCode = 1 } }
console.log('mention routing')

await t('plain @me is for the human', () => {
  assert.equal(mentionRoute('@tester 看一下这个', 'tester'), 'human')
})
await t('@me /agent is for the Agent', () => {
  assert.equal(mentionRoute('@tester /agent 帮我看一下', 'tester'), 'agent')
  assert.equal(mentionRoute('/agent @tester 帮我看一下', 'tester'), 'agent')
  assert.equal(mentionRoute('@tester\n/agent 帮我看一下', 'tester'), 'agent')
})
await t('case-insensitive login and directive', () => {
  assert.equal(mentionRoute('@Tester /AGENT help', 'tester'), 'agent')
})
await t('robot emoji and :robot: are equivalent to /agent', () => {
  assert.equal(mentionRoute('@tester 🤖 帮我看一下', 'tester'), 'agent')
  assert.equal(mentionRoute('@tester :robot: 帮我看一下', 'tester'), 'agent')
  assert.equal(mentionRoute('🤖 @tester 帮我看一下', 'tester'), 'agent')
  assert.equal(mentionRoute('@tester 帮我看一下', 'tester'), 'human')
})
await t('mentions inside code are ignored', () => {
  assert.equal(mentionRoute('`@tester /agent`', 'tester'), null)
  assert.equal(mentionRoute('```\n@tester /agent\n```', 'tester'), null)
})
await t('a different login is not addressed to me', () => {
  assert.equal(mentionRoute('@tester2 /agent hi', 'tester'), null)
  assert.equal(mentionRoute('@tester2 hi', 'tester'), null)
})
await t('no login means no route', () => {
  assert.equal(mentionRoute('@tester /agent hi', ''), null)
})

console.log(`mention routing: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
