// Read-only sandbox for an Agent serving a collaboration request.
import assert from 'node:assert/strict'
import { readOnlyVerdict, RequestWindows, READONLY_TOOLS } from '../lib/readonly-guard.js'

let passed = 0
const t = async (m, fn) => { try { await fn(); passed++; console.log('  ok  ', m) } catch (e) { console.error('  FAIL', m, '\n', e); process.exitCode = 1 } }

console.log('read-only guard')

await t('verdict: read faces and the request reply pass; everything else is refused with a reason the model can act on', () => {
  for (const n of ['relay_read', 'relay_list', 'relay_memory_read', 'relay_summary', 'read', 'glob', 'grep']) assert.equal(readOnlyVerdict(n, {}), null, n + ' allowed')
  assert.equal(readOnlyVerdict('relay_conventions', { action: 'read' }), null)
  assert.equal(readOnlyVerdict('relay_request', { action: 'reply' }), null)
  assert.equal(readOnlyVerdict('relay_task', { action: 'list' }), null)
  assert.equal(readOnlyVerdict('relay_conventions', { action: 'propose' }), null, 'a convention proposal is local until a human approves')
  assert.match(readOnlyVerdict('bash', {}), /read-only.*bash/)
  assert.match(readOnlyVerdict('write', {}), /read-only/)
  assert.match(readOnlyVerdict('relay_reply', {}), /read-only/, 'a public comment is a write')
  assert.match(readOnlyVerdict('relay_task', { action: 'create' }), /action "create"/)
  assert.match(readOnlyVerdict('relay_request', { action: 'ask' }), /action "ask"/)
  assert.ok(READONLY_TOOLS.has('relay_read') && !READONLY_TOOLS.has('bash'))
})

await t('windows: open on delivery, closes on human input, on step budget or on timeout; guard only touches open windows', () => {
  let now = 0
  const w = new RequestWindows({ maxSteps: 3, maxMs: 1000, now: () => now })
  const g = w.guard()
  const exec = (name, args, id) => ({ name, arguments: args, agent: { id } })
  assert.equal(g(exec('bash', {}, 's1')), undefined, 'no window: untouched')
  w.open('s1')
  assert.equal(w.isOpen('s1'), true)
  assert.match(g(exec('bash', {}, 's1')), /read-only/)
  assert.equal(g(exec('relay_read', {}, 's1')), undefined)
  assert.equal(g(exec('bash', {}, 's2')), undefined, 'another Session is untouched')
  assert.equal(w.step('s1'), true); assert.equal(w.step('s1'), true)
  assert.equal(w.step('s1'), false, 'third step spends the budget')
  assert.equal(w.isOpen('s1'), false)
  w.open('s1'); w.close('s1'); assert.equal(w.isOpen('s1'), false, 'human input closes it')
  w.open('s1'); now = 5000; assert.equal(w.isOpen('s1'), false, 'timeout closes it')
  assert.equal(g(exec('bash', {}, 's1')), undefined)
  w.list().forEach((x) => w.close(x.sessionId)); w.open(''); assert.equal(w.list().length, 0, 'no Session id: no window')
  assert.equal(g({ name: 'bash', arguments: {} }), undefined, 'no agent: untouched')
})

console.log(`read-only guard: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
