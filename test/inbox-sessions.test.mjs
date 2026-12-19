// Inbox + SessionRegistry unit tests (needs the DSH runtime resolve hook).
import assert from 'node:assert/strict'
import { Inbox, formatEntry, INBOX_LIMIT } from '../lib/inbox.js'
import { SessionRegistry } from '../lib/sessions.js'

let passed = 0
const ok = (m) => { passed++; console.log('  ok  ', m) }
const t = async (m, fn) => { try { await fn(); ok(m) } catch (e) { console.error('  FAIL', m, '\n', e); process.exitCode = 1 } }

const ev = (i = 1) => ({ key: 'k' + i, repo: 'acme/x', number: 7, title: 'T' + i, reason: 'mention', url: 'https://github.com/acme/x/issues/7' })

console.log('inbox + sessions')

await t('Inbox push assigns seq, list/take work, formatEntry prints one line', () => {
  const inbox = new Inbox()
  const a = inbox.push(ev(1))
  const b = inbox.push(ev(2))
  assert.equal(a.seq, 1)
  assert.equal(b.seq, 2)
  assert.equal(inbox.size, 2)
  assert.equal(formatEntry(a), '[1] acme/x#7 T1 (mention)')
  const taken = inbox.take(1)
  assert.equal(taken.title, 'T1')
  assert.equal(inbox.size, 1)
  assert.equal(inbox.take(99), null)
  inbox.clear()
  assert.equal(inbox.size, 0)
})

await t('Inbox is bounded: oldest entries drop past the limit', () => {
  const inbox = new Inbox()
  for (let i = 0; i < INBOX_LIMIT + 5; i++) inbox.push(ev(i))
  assert.equal(inbox.size, INBOX_LIMIT)
  const list = inbox.list()
  assert.equal(list[0].title, 'T5')
  assert.equal(list[list.length - 1].title, 'T' + (INBOX_LIMIT + 4))
})

await t('SessionRegistry: register, subagent skipped, resolve default and names', () => {
  const reg = new SessionRegistry()
  const a = { id: 'sess-abcdef123456', session: { header: {} }, steer() {} }
  const sub = { id: 'child-1', session: { header: { origin: 'subagent' } }, steer() {} }
  assert.ok(reg.register(a))
  assert.equal(reg.register(sub), null)
  assert.equal(reg.defaultSessionId(), a.id)
  assert.equal(reg.resolve(''), a.id)
  assert.equal(reg.names().length, 1)
  assert.equal(reg.resolve(reg.names()[0]), a.id)
  reg.unregister(a.id)
  assert.equal(reg.defaultSessionId(), null)
})

await t('deliver steers a user message built from headline + text', () => {
  const reg = new SessionRegistry()
  const steered = []
  const agent = { id: 'sess-abcdef123456', session: { header: {} }, steer: (m) => steered.push(m) }
  reg.register(agent)
  const r = reg.deliver(agent.id, { headline: 'GitHub mention in acme/x#7: ', text: 'T\nhttps://…' })
  assert.ok(r.messageId)
  assert.equal(steered.length, 1)
  const m = steered[0]
  assert.equal(m.content[0].text, 'GitHub mention in acme/x#7: ')
  assert.equal(m.content[1].text, 'T\nhttps://…')
  assert.equal(m.source.kind, 'agent-message')
  assert.equal(m.source.form, 'relay')

  const missing = reg.deliver('nope', { headline: 'h', text: 't' })
  assert.match(missing.error, /not available/)
})

console.log(`inbox + sessions: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
