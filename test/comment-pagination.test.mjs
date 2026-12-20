// Long threads: the latest page still loads by default; earlier pages are
// fetched on demand so a reply to an older parent is not misread as deleted.
import assert from 'node:assert/strict'
import { GitHubClient } from '../lib/github.js'
import { ChatService } from '../lib/chat-service.js'

const links = { '1': '<https://api.example/repos/o/r/issues/1/comments?per_page=100&page=3>; rel="last"' }
const pages = {
  '1': [{ id: 1, user: { login: 'old' }, body: 'oldest', created_at: '2026-12-19T00:00:01Z', updated_at: '2026-12-19T00:00:01Z' }],
  '2': [
    { id: 202, user: { login: 'mid' }, body: 'middle-2', created_at: '2026-12-19T00:00:03Z', updated_at: '2026-12-19T00:00:03Z' },
    { id: 201, user: { login: 'mid' }, body: 'middle-1', created_at: '2026-12-19T00:00:02Z', updated_at: '2026-12-19T00:00:02Z' },
  ],
  '3': [{ id: 300, user: { login: 'new' }, body: 'latest', created_at: '2026-12-19T00:00:04Z', updated_at: '2026-12-19T00:00:04Z' }],
}
let calls = []
const client = new GitHubClient({ token: 't', apiBase: 'https://api.example', fetchImpl: async (url) => {
  calls.push(String(url))
  const page = new URL(url).searchParams.get('page')
  return new Response(JSON.stringify(pages[page] || []), { status: 200, headers: { 'content-type': 'application/json', ...(links[page] ? { link: links[page] } : {}) } })
} })
let latest = await client.listCommentsPage('o/r', 1)
assert.deepEqual(latest, { comments: [{ id: 300, author: 'new', body: 'latest', createdAt: '2026-12-19T00:00:04Z', url: '' }], page: 3, hasEarlier: true })
assert.equal(calls.length, 2, 'latest page: first page for Link + last page once')
assert(calls[0].includes('page=1') && calls[1].includes('page=3'))
calls = []
let older = await client.listCommentsPage('o/r', 1, { page: 2 })
assert.deepEqual(older.comments.map((c) => c.id), [201, 202], 'older page is chronological for display')
assert.equal(older.page, 2)
assert.equal(older.hasEarlier, true)
assert.equal(calls.length, 1, 'a requested page is a single request')

// ChatService preserves pagination metadata and parses reply markers on old pages.
const rawComment = (id, body) => ({ id, author: 'a', body, createdAt: `2026-12-19T00:00:0${id % 10}Z`, url: `u${id}` })
const stub = {
  getThread: async () => ({ number: 1, title: 'long thread', body: '', author: 'a', state: 'open', url: 'u' }),
  listCommentsPage: async (repo, number, { page } = {}) => page === 1
    ? { comments: [rawComment(401, 'parent')], page: 1, hasEarlier: false }
    : { comments: [rawComment(501, 'reply\n\n<!-- dsh-reply-to:401 -->')], page: 2, hasEarlier: true },
}
const svc = new ChatService({ github: stub, config: { repos: ['o/r'] } })
const detail = await svc.getThread({ repo: 'o/r', number: 1 })
assert.equal(detail.commentsPage, 2)
assert.equal(detail.hasEarlier, true)
assert.equal(detail.comments[0].replyTo, 401)
const old = await svc.listOlderComments({ repo: 'o/r', number: 1, page: 1 })
assert.equal(old.page, 1)
assert.equal(old.hasEarlier, false)
assert.deepEqual(old.comments.map((c) => c.id), [401])
await assert.rejects(() => svc.listOlderComments({ repo: 'o/r', number: 1, page: 0 }), /positive integer/)

console.log('comment pagination: ok')
