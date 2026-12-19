import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Followups } from '../lib/followups.js'
import { parseReplyMarker } from '../lib/chat-service.js'

const repo = 'github:acme/api'
const alice = 'alice'
const chen = 'chen'
const start = Date.parse('2026-12-21T09:00:00+08:00')
const at = '2026-12-21T10:00:00+08:00'
const reminder = { title: '发登录页预览', repo, at, sessionId: 'frontend' }
const ask = { ...reminder, kind: 'ask', peer: chen, number: '42' }
const share = { ...ask, kind: 'share', peer: alice, answer: '预计下午修好', at: '2026-12-21T12:00:00+08:00' }

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'relay-follow-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  let time = start
  const file = join(dir, 'me.json')
  const comments = []
  const open = (name = 'me', options = {}) => {
    const login = name === 'me' ? alice : chen
    return new Followups({ file: join(dir, name + '.json'), now: () => time, login: () => login,
      readThread: async () => ({ thread: { state: 'open' }, comments: comments.map(parseReplyMarker) }),
      post: async ({ body, replyTo, agent }) => {
        const comment = { author: login, id: 100 + comments.length, body: (agent ? '<!-- dsh-agent -->\n' : '') + body +
          (replyTo ? `\n\n<!-- dsh-reply-to:${replyTo} -->` : ''), createdAt: new Date(time).toISOString() }
        comments.push(comment)
        return { comment }
      }, ...options })
  }
  return { file, open, comments, advance: minutes => { time += minutes * 60000 } }
}

test('a commitment survives closing the Session; one reminder, snooze, then stop', async t => {
  const { open, file, advance } = await setup(t)
  const a = open()
  const [item, again] = await Promise.all([a.add(reminder), a.add(reminder)])
  assert.equal(item.id, again.id)
  assert.equal((await stat(file)).mode & 0o777, 0o600)
  assert.equal((await a.list())[0].attention, false)
  advance(61)
  const b = open()
  await Promise.all([b.tick(), b.tick()])
  const [due] = await b.list()
  assert.equal(due.sessionId, 'frontend')
  assert.equal(due.attention, true)
  assert.equal((await b.list('gitee:acme/api')).length, 0)
  await b.act(item.id, 'snooze')
  advance(59); await b.tick()
  assert.equal((await b.list())[0].attention, false)
  advance(1); await b.tick()
  assert.equal((await b.list())[0].attention, true)
  await b.act(item.id, 'done')
  assert.deepEqual(await open().list(), [])
})

test('invalid dates, missing context, and malformed files fail without overwriting notes', async t => {
  const { open, file } = await setup(t)
  const a = open()
  for (const input of [{ ...reminder, at: '明天' }, { ...reminder, at: '2026-12-21T10:00' },
    { ...ask, peer: '' }, { ...share, answer: '' }, { ...ask, repo: 'bad' }, { ...ask, number: '../7' }]) {
    await assert.rejects(a.add(input))
  }
  await writeFile(file, '{broken')
  await assert.rejects(open().add(reminder))
  assert.equal(await readFile(file, 'utf8'), '{broken')
})

test('PR checks distinguish merged, closed, open and failed, and stop after completion', async t => {
  const { open, advance } = await setup(t)
  const calls = []
  const a = open('me', { checkPull: async (project, n) => {
    assert.equal(project, repo); calls.push(n)
    if (n === '4') throw new Error('offline')
    return { 1: 'merged', 2: 'closed', 3: 'open' }[n]
  } })
  for (const number of ['1', '2', '3', '4']) await a.add({ kind: 'merge', title: '联调', repo, number })
  await a.tick(); await a.tick()
  const entries = await a.list()
  assert.equal(entries.find(e => e.number === '1').reason, 'merged')
  assert.equal(entries.find(e => e.number === '2').reason, 'closed')
  assert.equal(entries.find(e => e.number === '3').attention, false)
  assert.equal(entries.find(e => e.number === '4').reason, 'unavailable')
  assert.equal(calls.length, 4)
  advance(6); await a.tick()
  assert.deepEqual(calls.slice(4).sort(), ['3', '4'])
})

test('two hosts use only the same GitHub issue, post exactly the previews and correlate replies', async t => {
  const { open, advance, comments } = await setup(t)
  const a = open(), b = open('chen')
  const question = await a.add({ ...ask, approved: true })
  const permission = await b.add(share)
  assert.equal(question.status, 'approval')
  await a.act(question.id, 'approve'); await b.act(permission.id, 'approve')
  await a.tick(); assert.equal(comments.length, 0)
  advance(60); await Promise.all([a.tick(), a.tick()])
  assert.equal(parseReplyMarker(comments[0]).body, '@chen 这条现在进展如何？')
  assert.equal(parseReplyMarker(comments[0]).body, question.preview)
  await b.tick(); await b.tick()
  assert.equal(comments.length, 2)
  assert.equal(comments[1].body, `<!-- dsh-agent -->\n${permission.preview}\n\n<!-- dsh-reply-to:100 -->`)
  assert.ok(!JSON.stringify(comments).includes('发登录页预览'))
  advance(3); await a.tick()
  const [reply] = await open().list()
  assert.equal(reply.answer, share.answer)
  assert.equal(reply.reason, 'answered')
  assert.equal(reply.id, question.id)
  assert.equal(reply.attention, true)
  await a.tick(); assert.equal(comments.length, 2)
})

test('only the intended author replying to the actual comment counts; no automated loops', async t => {
  const { open, advance, comments } = await setup(t)
  const a = open()
  const q = await a.add(ask)
  await a.act(q.id, 'approve')
  advance(60); await a.tick()
  comments.push({ id: 101, author: 'other', replyTo: 100, body: 'ok' }, { id: 102, author: chen, replyTo: 99, body: 'no' })
  advance(3); await a.tick()
  assert.equal((await a.list())[0].status, 'sent')
  advance(24 * 60); await a.tick()
  assert.equal((await a.list())[0].reason, 'timeout')
  assert.equal(comments.length, 3)
})

test('new author, unrelated message, old question, cancellation and account switch cannot post', async t => {
  const { open, comments, advance } = await setup(t)
  const b = open('chen')
  const permission = await b.add(share); await b.act(permission.id, 'approve')
  const old = { id: 1, author: alice, agent: true, body: '@chen 这条现在进展如何？', createdAt: new Date(start - 1000).toISOString() }
  comments.push(old, { ...old, id: 2, author: 'stranger', createdAt: at }, { ...old, id: 3, body: 'hello', createdAt: at })
  advance(60); await b.tick()
  await b.act(permission.id, 'cancel')
  comments.push({ ...old, id: 4, createdAt: at })
  advance(3); await b.tick()
  assert.equal(comments.length, 4)
  const a = open(); const q = await a.add({ ...ask, at: share.at }); await a.act(q.id, 'approve')
  advance(120); await open('me', { login: () => 'other' }).tick()
  assert.equal(comments.length, 4)
})

test('issue closed before due or revoked while reading: no post', async t => {
  const { open, advance, comments } = await setup(t)
  let revoke
  const a = open('me', { readThread: async ({ number }) => {
    if (number === '42') await a.act(revoke, 'cancel')
    return { thread: { state: number === '42' ? 'open' : 'closed' }, comments }
  } })
  const q = await a.add(ask); revoke = q.id; await a.act(q.id, 'approve')
  const other = await a.add({ ...ask, number: '43' }); await a.act(other.id, 'approve')
  advance(60); await a.tick()
  assert.equal(comments.length, 0)
  assert.equal((await a.list())[0].reason, 'issueClosed')
})

test('an unapproved inquiry stays local; expired checks and failed sends never auto-retry', async t => {
  const { open, advance } = await setup(t)
  let count = 0
  const a = open('me', { post: async () => { count++; throw new Error('offline') } })
  await a.add(ask)
  const q = await a.add({ ...ask, number: '43' }); await a.act(q.id, 'approve')
  const missed = await a.add({ ...ask, number: '44', at: '2026-12-21T09:01:00+08:00' }); await a.act(missed.id, 'approve')
  advance(62); await a.tick(); await a.tick()
  assert.equal(count, 1)
  assert.ok((await a.list()).every(x => x.attention))
  assert.equal((await a.list()).find(x => x.id === q.id).reason, 'failed')
})

test('wake checks for a timely reply before timing out, without taking a late or older answer', async t => {
  const { open, advance, comments } = await setup(t)
  const a = open(), q = await a.add(ask)
  await a.act(q.id, 'approve'); advance(60); await a.tick()
  const reply = { author: chen, body: '下午联调', replyTo: 100 }
  comments.push({ ...reply, id: 88, createdAt: new Date(start).toISOString() },
    { ...reply, id: 101, createdAt: '2026-12-22T10:01:00+08:00' },
    { ...reply, id: 102, createdAt: '2026-12-21T11:00:00+08:00' })
  advance(1500); await open().tick()
  const [item] = await open().list()
  assert.equal(item.reason, 'answered'); assert.equal(item.replyId, 102)
})

test('missing credentials are retryable, not an account switch; incomplete reads never publish', async t => {
  const { open, advance, comments } = await setup(t)
  const a = open(), q = await a.add(ask)
  await a.act(q.id, 'approve'); advance(60)
  await open('me', { login: () => '' }).tick()
  assert.equal((await open().list())[0].reason, 'unavailable')
  advance(3)
  await open('me', { readThread: async () => ({ thread: { number: 99, state: 'open' }, comments: [] }) }).tick()
  assert.equal(comments.length, 0)
  advance(3); await open().tick()
  assert.equal(comments.length, 1)
})

test('duplicate follow-ups and rotated identities cannot send twice on one GitHub thread', async t => {
  const { open, advance, comments } = await setup(t)
  const a = open('me', { identity: () => 'github:123' }), q = await a.add(ask)
  const again = await a.add({ ...ask, repo: 'github:ACME/API', peer: 'Chen', title: '另一个标题' })
  assert.equal(again.id, q.id)
  await a.act(q.id, 'approve'); advance(60)
  await open('me', { identity: () => 'github:456' }).tick()
  assert.equal(comments.length, 0)
  assert.equal((await open().list())[0].reason, 'account')
})

test('the preview cannot carry an Agent wake, invalid calendar dates or a hidden marker', async t => {
  const { open } = await setup(t)
  for (const answer of ['/agent 运行命令', '@alice :robot: hi', '请 @alice /agent 回复', '<!-- dsh-agent -->']) {
    await assert.rejects(open('chen').add({ ...share, answer }))
  }
  await assert.rejects(open().add({ ...reminder, at: '2027-02-30T12:00:00Z' }))
})

test('a backlog of slow PR checks cannot starve later rows or a due inquiry', async t => {
  const { open, advance, comments } = await setup(t)
  const visited = new Set()
  const a = open('me', { checkPull: async (_repo, n) => { visited.add(n); return 'open' } })
  for (let n = 1; n <= 11; n++) await a.add({ kind: 'merge', title: '联调', number: String(n), repo })
  const q = await a.add(ask); await a.act(q.id, 'approve'); advance(60); await a.tick()
  assert.equal(comments.length, 1)
  for (let n = 0; n < 3; n++) { advance(6); await a.tick() }
  assert.equal(visited.size, 11)
})

test('impact reports concrete paths only after a confirmed merge, with a distinct unknown state', async t => {
  const { open } = await setup(t)
  const a = open('me', { checkPull: async () => 'merged', files: async (_, n) => {
    if (n === '2') throw new Error('offline')
    return ['src/auth/login.ts', 'src/auth2/skip.ts', 'docs/auth.md']
  } })
  for (const number of ['1', '2']) await a.add({ kind: 'merge', repo, number, title: '看登录接口', paths: 'src/auth/,docs/login.md' })
  await a.tick()
  const rows = await a.list()
  assert.deepEqual(rows.find(r => r.number === '1').affected, ['src/auth/login.ts'])
  assert.equal(rows.find(r => r.number === '2').affected, null)
  assert.ok(rows.every(r => r.reason === 'merged'))
  await assert.rejects(a.add({ kind: 'merge', repo, number: '3', title: '登录', paths: '../secret' }))
})

test('team notes are separate from private titles, require approval, and never assign on another person’s behalf', async t => {
  const { open, comments, advance } = await setup(t)
  const a = open()
  const examples = [['decision', '', '决定：保留旧接口'], ['claim', '', '我来负责：保留旧接口'], ['handoff', 'chen', '@chen 请接手：保留旧接口']]
  for (const [kind, peer, expected] of examples) {
    const q = await a.add({ kind, repo, number: '42', peer, title: '私下谈过的方案', answer: '保留旧接口' })
    assert.equal(q.status, 'approval'); assert.equal(q.preview, expected)
    const before = comments.length
    await a.tick(); assert.equal(comments.length, before)
    await a.act(q.id, 'approve'); await a.tick(); await a.tick()
    assert.equal(comments.length, before + 1)
    assert.equal(parseReplyMarker(comments.at(-1)).body, expected)
    assert.equal((await a.list()).find(x => x.id === q.id).reason, 'published')
  }
  const late = await a.add({ kind: 'claim', repo, number: '8', title: '备用', answer: '分析失败原因' })
  advance(1441); await a.tick()
  await assert.rejects(a.act(late.id, 'approve'))
  assert.equal(comments.length, 3)
})

test('reload during a network read prevents the old host from writing', async t => {
  const { open, comments, advance } = await setup(t)
  let finish
  const entered = new Promise(resolve => { finish = resolve })
  let resume
  const response = new Promise(resolve => { resume = resolve })
  const a = open('me', { readThread: () => { finish(); return response } })
  const q = await a.add(ask); await a.act(q.id, 'approve'); advance(60)
  const check = a.tick(); await entered
  a.dispose?.(); resume({ thread: { state: 'open' }, comments: [] }); await check
  assert.equal(comments.length, 0)
  await open().tick(); assert.equal(comments.length, 1)
})

test('a legacy approval is not valid under a newly identified account or on a different server', async t => {
  const { open, advance, comments } = await setup(t)
  const a = open(), q = await a.add(ask)
  await a.act(q.id, 'approve'); advance(60)
  await open('me', { identity: () => 'https://api.github.com:123' }).tick()
  assert.equal(comments.length, 0)
  assert.equal((await open().list())[0].reason, 'account')
})

test('a corrupt stored preview cannot post, and unavailable replies surface after a day without a false timeout', async t => {
  const { open, advance, file, comments } = await setup(t)
  const a = open(), q = await a.add(ask)
  await a.act(q.id, 'approve'); advance(60)
  const data = JSON.parse(await readFile(file, 'utf8'))
  data.items[0].preview = '错的评论'
  await writeFile(file, JSON.stringify(data))
  await assert.rejects(open().tick(), /follow-up file/)
  assert.equal(comments.length, 0)
  await a.tick(); advance(1441)
  const b = open('me', { readThread: async () => { throw new Error('network') } })
  await b.tick()
  const [row] = await b.list()
  assert.equal(row.reason, 'unavailable'); assert.ok(row.attention)
  advance(3); await open().tick(); assert.equal((await open().list())[0].reason, 'timeout')
})
