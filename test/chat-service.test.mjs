// ChatService unit tests with a stub GitHub client.
import assert from 'node:assert/strict'
import { ChatService, threadSummary, MAX_COMMENT_CHARS, parseReplyMarker } from '../lib/chat-service.js'

let passed = 0
const ok = (m) => { passed++; console.log('  ok  ', m) }
const t = async (m, fn) => { try { await fn(); ok(m) } catch (e) { console.error('  FAIL', m, '\n', e); process.exitCode = 1 } }

const thread = {
  number: 12, title: 'T', state: 'open', isPull: false, author: 'xiaoli',
  updatedAt: 'u', createdAt: 'c', comments: 1, url: 'url', body: 'BODY',
}

function makeStub({ collaborators = ['alice', 'bob'], org = null } = {}) {
  const calls = []
  const github = {
    async viewer() { return { login: 'me', name: '', avatarUrl: '' } },
    async listThreads(repo, opts) { calls.push(['listThreads', repo, opts]); return [thread] },
    async getThread(repo, n) { calls.push(['getThread', repo, n]); return thread },
    async listComments(repo, n) { calls.push(['listComments', repo, n]); return [{ id: 1, author: 'a', body: 'hi', createdAt: 'c', url: 'u' }] },
    async postComment(repo, n, body) { calls.push(['postComment', repo, n, body]); return { id: 9, author: 'me', body, createdAt: 'c', url: 'u' } },
    async createIssue(repo, title, body) { calls.push(['createIssue', repo, title, body]); return { ...thread, number: 13, title, body, url: 'u13' } },
    async repoBranches(repo) { calls.push(['repoBranches', repo]); return { defaultBranch: 'main', branches: [
      { name: 'main', sha: 'a', message: 'm', author: 'x', date: 'd', url: 'u1', isDefault: true },
      { name: 'feat', sha: 'b', message: 'm2', author: 'y', date: 'd2', url: 'u2', isDefault: false },
    ] } },
    async listOpenPulls(repo) { calls.push(['listOpenPulls', repo]); return [{ number: 5, title: 'feat PR', head: 'feat', url: 'pu5' }] },
    async listCollaborators(repo) { calls.push(['listCollaborators', repo]); return [{ login: 'alice', avatarUrl: '', role: 'admin', url: '' }, { login: 'bob', avatarUrl: '', role: 'write', url: '' }] },
    async updateIssue(repo, n, patch) { calls.push(['updateIssue', repo, n, patch]); return { ...thread, number: n, ...('title' in patch ? { title: patch.title } : {}), ...('body' in patch ? { body: patch.body } : {}), ...('state' in patch ? { state: patch.state } : {}), ...('assignees' in patch ? { assignees: patch.assignees } : {}) } },
    async setAssignees(repo, n, logins) { calls.push(['setAssignees', repo, n, logins]); return { ...thread, number: n, assignees: logins } },
    async isCollaborator(repo, login) { calls.push(['isCollaborator', repo, login]); return collaborators.includes(login) },
    async inviteCollaborator(repo, login, permission) { calls.push(['inviteCollaborator', repo, login, permission]); return { login, invited: true, pending: true } },
    async repoOwnerOrg(repo) { calls.push(['repoOwnerOrg', repo]); return org },
    async inviteOrgMemberByEmail(repo, o, email) { calls.push(['inviteOrgMemberByEmail', o, email]); return { email, invited: true, pending: true } },
  }
  return { github, calls }
}

console.log('chat service')

await t('threadSummary drops the body', () => {
  const s = threadSummary(thread)
  assert.equal(s.number, 12)
  assert.equal('body' in s, false)
  assert.deepEqual(Object.keys(s).sort(), ['assignees', 'author', 'comments', 'isPull', 'labels', 'number', 'state', 'title', 'updatedAt', 'url'])
})

await t('listThreads uses the single configured repo and strips bodies', async () => {
  const { github, calls } = makeStub()
  const svc = new ChatService({ github, config: { repos: ['acme/pair-mesh'] } })
  const r = await svc.listThreads({})
  assert.equal(r.repo, 'acme/pair-mesh')
  assert.equal(r.threads.length, 1)
  assert.equal('body' in r.threads[0], false)
  assert.deepEqual(calls[0], ['listThreads', 'acme/pair-mesh', { state: 'all' }])
})

await t('repo resolution: explicit repo is always allowed (project repo), multiple require explicit, empty allows any', async () => {
  const { github } = makeStub()
  const single = new ChatService({ github, config: { repos: ['acme/pair-mesh'] } })
  // A repo detected from the project's git remote works without editing config.repos.
  const other = await single.listThreads({ repo: 'other/repo' })
  assert.equal(other.repo, 'other/repo')

  const many = new ChatService({ github, config: { repos: ['a/b', 'c/d'] } })
  await assert.rejects(() => many.listThreads({}), /repo is required/)

  const any = new ChatService({ github, config: { repos: [] } })
  const r = await any.listThreads({ repo: 'any/repo' })
  assert.equal(r.repo, 'any/repo')
  await assert.rejects(() => any.listThreads({ repo: 'bad' }), /invalid repository/)
})

await t('getThread combines thread and comments', async () => {
  const { github, calls } = makeStub()
  const svc = new ChatService({ github, config: { repos: ['acme/pair-mesh'] } })
  const r = await svc.getThread({ number: 12 })
  assert.equal(r.repo, 'acme/pair-mesh')
  assert.equal(r.number, 12)
  assert.equal(r.thread.body, 'BODY')
  assert.equal(r.comments.length, 1)
  assert.deepEqual(calls.map((c) => c[0]), ['getThread', 'listComments'])
})

await t('postComment validates the body and returns {repo, number, comment}', async () => {
  const { github, calls } = makeStub()
  const svc = new ChatService({ github, config: { repos: ['acme/pair-mesh'] } })
  await assert.rejects(() => svc.postComment({ number: 12, body: '   ' }), /non-whitespace/)
  await assert.rejects(() => svc.postComment({ number: 12, body: 'x'.repeat(MAX_COMMENT_CHARS + 1) }), /too long/)
  const r = await svc.postComment({ number: 12, body: 'hello' })
  assert.equal(r.comment.id, 9)
  assert.deepEqual(calls[0], ['postComment', 'acme/pair-mesh', 12, 'hello'])
})

await t('createIssue validates the title and returns a thread summary', async () => {
  const { github, calls } = makeStub()
  const svc = new ChatService({ github, config: { repos: ['acme/pair-mesh'] } })
  await assert.rejects(() => svc.createIssue({ title: '   ' }), /title must/)
  await assert.rejects(() => svc.createIssue({ title: 'x'.repeat(257) }), /title is too long/)
  const r = await svc.createIssue({ title: '  新 issue  ', body: '正文' })
  assert.equal(r.repo, 'acme/pair-mesh')
  assert.equal(r.issue.number, 13)
  assert.equal(r.issue.title, '新 issue')
  assert.deepEqual(calls[calls.length - 1], ['createIssue', 'acme/pair-mesh', '  新 issue  '.trim(), '正文'])
})

await t('listBranches merges open PRs by head branch and marks the default', async () => {
  const { github } = makeStub()
  const svc = new ChatService({ github, config: { repos: ['acme/pair-mesh'] } })
  const r = await svc.listBranches({})
  assert.equal(r.repo, 'acme/pair-mesh')
  assert.equal(r.defaultBranch, 'main')
  assert.equal(r.branches.length, 2)
  assert.equal(r.branches[0].isDefault, true)
  assert.equal(r.branches[0].pr, null)
  assert.equal(r.branches[1].pr.number, 5)
  assert.equal(r.branches[1].pr.url, 'pu5')
})

await t('listChannels lists chatRepo issues filtered by the channel label; createChannel sends the label', async () => {
  const { github, calls } = makeStub()
  github.createIssue = async (repo, title, body, labels) => {
    calls.push(['createIssue', repo, title, body, labels])
    return { ...thread, number: 21, title, body, comments: 0 }
  }
  const svc = new ChatService({ github, config: { repos: [], chatRepo: 'acme/chat', channelLabel: 'channel' } })
  assert.equal(svc.chatRepo(), 'acme/chat')
  assert.equal(svc.channelLabel(), 'channel')
  const ch = await svc.listChannels()
  assert.equal(ch.repo, 'acme/chat')
  assert.equal(ch.label, 'channel')
  assert.equal(ch.channels.length, 1)
  assert.equal(ch.channels[0].topic, 'BODY')
  const listCall = calls.find((c) => c[0] === 'listThreads')
  assert.equal(listCall[1], 'acme/chat')
  assert.equal(listCall[2].labels, 'channel')

  const created = await svc.createChannel({ title: ' #产品 ', topic: '产品讨论' })
  assert.equal(created.issue.number, 21)
  const cc = calls.find((c) => c[0] === 'createIssue')
  assert.deepEqual(cc[4], ['channel'])
  assert.equal(cc[2], '#产品')
  await assert.rejects(() => svc.createChannel({ title: '   ' }), /channel name must/)
})

await t('createChannel requires a configured chatRepo', async () => {
  const { github } = makeStub()
  const svc = new ChatService({ github, config: { repos: ['acme/pair-mesh'] } })
  await assert.rejects(() => svc.createChannel({ title: '#x' }), /chatRepo is not configured/)
  assert.deepEqual((await svc.listChannels()).channels, [])
})

await t('pollThread reports changed only when an ETag changes; unchanged polls return 304-style notModified', async () => {
  const { github } = makeStub()
  let tEtag = '"t1"'
  let cEtag = '"c1"'
  github.getThreadConditional = async (_repo, _n, etag) => ({ notModified: etag === tEtag, etag: tEtag, thread: null })
  github.listCommentsConditional = async (_repo, _n, etag) => ({ notModified: etag === cEtag, etag: cEtag, comments: null })
  const svc = new ChatService({ github, config: { repos: ['acme/pair-mesh'] } })
  const state = {}
  let r = await svc.pollThread({ number: 12, state })
  assert.equal(r.changed, false)
  assert.equal(state.threadEtag, '"t1"')
  assert.equal(state.commentsEtag, '"c1"')
  r = await svc.pollThread({ number: 12, state })
  assert.equal(r.changed, false)
  cEtag = '"c2"'
  r = await svc.pollThread({ number: 12, state })
  assert.equal(r.changed, true)
  assert.equal(state.commentsEtag, '"c2"')
  r = await svc.pollThread({ number: 12, state })
  assert.equal(r.changed, false)
})

await t('listMembers returns collaborators and channel participants (issue author + comment authors)', async () => {
  const { github } = makeStub()
  const svc = new ChatService({ github, config: { repos: [], chatRepo: 'acme/chat', channelLabel: 'channel' } })
  const r = await svc.listMembers({})
  assert.equal(r.repo, 'acme/chat')
  assert.equal(r.members.length, 2)
  assert.equal(r.members[0].login, 'alice')
  assert.equal(r.participants, null)
  const r2 = await svc.listMembers({ number: 12 })
  const logins = r2.participants.map((p) => p.login).sort()
  assert.deepEqual(logins, ['a', 'xiaoli'])
  assert.ok(r2.participants.every((p) => p.messages >= 1))
})

await t('updateChannel patches title/topic/state and validates', async () => {
  const { github, calls } = makeStub()
  const svc = new ChatService({ github, config: { chatRepo: 'acme/chat' } })
  const r = await svc.updateChannel({ number: 11, title: ' #新频道 ', topic: '新 topic', state: 'closed' })
  assert.equal(r.issue.title, '#新频道')
  assert.equal(r.issue.state, 'closed')
  const call = calls.find((c) => c[0] === 'updateIssue')
  assert.deepEqual(call, ['updateIssue', 'acme/chat', 11, { title: '#新频道', body: '新 topic', state: 'closed' }])
  await assert.rejects(() => svc.updateChannel({ number: 11, state: 'weird' }), /state must be open or closed/)
  await assert.rejects(() => svc.updateChannel({ number: 11, title: '   ' }), /channel name must/)
  const noChat = new ChatService({ github, config: {} })
  await assert.rejects(() => noChat.updateChannel({ number: 1, title: 'x' }), /chatRepo is not configured/)
})

await t('searchThreads validates the query and maps summaries', async () => {
  const { github } = makeStub()
  github.searchIssues = async (repo, q) => { assert.equal(repo, 'acme/chat'); assert.equal(q, 'hi'); return [thread] }
  const svc = new ChatService({ github, config: { repos: [], chatRepo: 'acme/chat' } })
  const r = await svc.searchThreads({ q: 'hi' })
  assert.equal(r.repo, 'acme/chat')
  assert.equal(r.threads.length, 1)
  assert.equal('body' in r.threads[0], false)
  await assert.rejects(() => svc.searchThreads({ q: '   ' }), /search query is required/)
})

await t('viewer passes through', async () => {
  const { github } = makeStub()
  const svc = new ChatService({ github, config: { repos: [] } })
  assert.equal((await svc.viewer()).login, 'me')
})

// ---- channel subscription = "I am an assignee" ------------------------------

await t('setSubscription(on) adds the viewer to the assignees and keeps the others', async () => {
  const { github, calls } = makeStub()
  github.getThread = async () => ({ ...thread, assignees: ['alice'] })
  const svc = new ChatService({ github, config: { repos: [], chatRepo: 'acme/chat' } })
  const r = await svc.setSubscription({ repo: 'acme/chat', number: 12, on: true })
  assert.deepEqual(calls.find((c) => c[0] === 'setAssignees'), ['setAssignees', 'acme/chat', 12, ['alice', 'me']])
  assert.equal(r.subscribed, true)
  assert.deepEqual(r.thread.assignees, ['alice', 'me'])
})
await t('setSubscription(off) removes only the viewer', async () => {
  const { github, calls } = makeStub()
  github.getThread = async () => ({ ...thread, assignees: ['alice', 'me', 'bob'] })
  const svc = new ChatService({ github, config: { repos: [], chatRepo: 'acme/chat' } })
  const r = await svc.setSubscription({ repo: 'acme/chat', number: 12, on: false })
  assert.deepEqual(calls.find((c) => c[0] === 'setAssignees'), ['setAssignees', 'acme/chat', 12, ['alice', 'bob']])
  assert.equal(r.subscribed, false)
})
await t('setSubscription is idempotent: subscribing when already subscribed writes nothing', async () => {
  const { github, calls } = makeStub()
  github.getThread = async () => ({ ...thread, assignees: ['me', 'alice'] })
  const svc = new ChatService({ github, config: { repos: [], chatRepo: 'acme/chat' } })
  await svc.setSubscription({ repo: 'acme/chat', number: 12, on: true })
  assert.equal(calls.filter((c) => c[0] === 'setAssignees').length, 0, 'no PATCH when membership is unchanged')
})
await t('createChannel subscribes the creator', async () => {
  const { github, calls } = makeStub()
  const svc = new ChatService({ github, config: { repos: [], chatRepo: 'acme/chat' } })
  const r = await svc.createChannel({ repo: 'acme/chat', title: '新频道' })
  assert.deepEqual(r.issue.assignees, ['me'])
  assert.deepEqual(calls.find((c) => c[0] === 'setAssignees'), ['setAssignees', 'acme/chat', 13, ['me']])
})
await t('threadSummary carries assignees', () => {
  assert.deepEqual(threadSummary({ ...thread, assignees: ['x'] }).assignees, ['x'])
  assert.deepEqual(threadSummary(thread).assignees, [])
})

await t('thread replies: postComment appends a hidden reply marker and getThread strips it', async () => {
  const { github, calls } = makeStub()
  const svc = new ChatService({ github, config: { chatRepo: 'acme/chat', repos: [] } })
  const r = await svc.postComment({ repo: 'acme/chat', number: 12, body: 'reply', replyTo: 701 })
  assert.equal(r.comment.replyTo, 701)
  assert.equal(r.comment.body, 'reply')
  assert.deepEqual(calls.at(-1), ['postComment', 'acme/chat', 12, 'reply\n\n<!-- dsh-reply-to:701 -->'])
  github.listComments = async () => [{ id: 9, author: 'me', body: 'reply\n\n<!-- dsh-reply-to:701 -->', createdAt: 'c', url: 'u' }]
  const th = await svc.getThread({ repo: 'acme/chat', number: 12 })
  assert.equal(th.comments[0].replyTo, 701)
  assert.equal(th.comments[0].body, 'reply')
  assert.equal(parseReplyMarker({ body: 'plain' }).replyTo, undefined)
})

await t('parseReplyMarker strips the leading "@author" a reply carries for GitHub notification', () => {
  // The panel prefixes a reply with @author so GitHub notifies them; the
  // thread tree already shows who is being answered, so reading must drop it.
  const a = parseReplyMarker({ id: 1, body: '@sergey 我觉得不对\n\n<!-- dsh-reply-to:9 -->' })
  assert.equal(a.replyTo, 9)
  assert.equal(a.body, '我觉得不对', 'leading mention removed')
  // Agent marker + mention + reply marker all stack in that order.
  const b = parseReplyMarker({ id: 2, body: '<!-- dsh-agent -->\n@octocat 收到\n\n<!-- dsh-reply-to:4 -->' })
  assert.equal(b.agent, true)
  assert.equal(b.replyTo, 4)
  assert.equal(b.body, '收到')
  // Only a mention that is the FIRST token of a reply is stripped — a mention
  // in the middle of the text, or any mention on a non-reply, is the user's.
  const c = parseReplyMarker({ id: 3, body: 'cc @mira 看这个\n\n<!-- dsh-reply-to:9 -->' })
  assert.equal(c.body, 'cc @mira 看这个', 'mid-text mention kept')
  const d = parseReplyMarker({ id: 4, body: '@mira 这不是回复' })
  assert.equal(d.body, '@mira 这不是回复', 'non-reply keeps its leading mention')
  // The mention may be the whole reply ("@sergey 👍").
  const e = parseReplyMarker({ id: 5, body: '@sergey 👍\n\n<!-- dsh-reply-to:9 -->' })
  assert.equal(e.body, '👍')
})


await t('repoChoices merges both providers, prefixes non-default, flags configured, sorts by push', async () => {
  const github = {
    defaultProvider: 'github',
    async listRepos(p) {
      if (p === 'github') return [
        { name: 'me/old', private: false, pushedAt: '2026-01-01T00:00:00Z', description: '', fork: false, url: 'u1' },
        { name: 'me/new', private: true, pushedAt: '2026-12-19T00:00:00Z', description: 'd', fork: false, url: 'u2' },
      ]
      if (p === 'gitee') return [{ name: 'org/r', private: true, pushedAt: '2026-06-01T00:00:00Z', description: '', fork: false, url: 'u3' }]
      return []
    },
  }
  const svc = new ChatService({ github, config: { repos: ['me/new'], chatRepo: 'me/new', channelLabel: 'channel', provider: 'github' } })
  const out = await svc.repoChoices()
  assert.deepEqual(out.map((r) => r.ref), ['me/new', 'gitee:org/r', 'me/old'], 'newest first; gitee keeps its prefix')
  assert.deepEqual(out.map((r) => r.configured), [true, false, false], 'configured flags come from config.repos')
  assert.equal(out[1].provider, 'gitee')
})
await t('repoChoices tolerates a provider that fails or is not connected', async () => {
  const github = { defaultProvider: 'gitee', async listRepos(p) { if (p === 'github') throw new Error('not connected'); return [{ name: 'o/k', private: false, pushedAt: '', description: '', fork: false, url: '' }] } }
  const svc = new ChatService({ github, config: { repos: [], chatRepo: '', channelLabel: 'channel', provider: 'gitee' } })
  const out = await svc.repoChoices()
  assert.deepEqual(out.map((r) => r.ref), ['o/k'], 'default provider gitee needs no prefix; github failure is skipped')
})
await t('inviteToChannel: an existing collaborator is added as assignee without a repo invite', async () => {
  const { github, calls } = makeStub({ collaborators: ['alice', 'me'] })
  const svc = new ChatService({ github, config: { repos: ['acme/pair-mesh'] } })
  const r = await svc.inviteToChannel({ repo: 'acme/pair-mesh', number: 12, login: 'alice' })
  assert.ok(!calls.some((c) => c[0] === 'inviteCollaborator'), 'no repo invite for an existing collaborator')
  const sa = calls.find((c) => c[0] === 'setAssignees')
  assert.ok(sa && sa[2] === 12 && sa[3].includes('alice'), 'added to the channel assignees')
  assert.equal(r.login, 'alice'); assert.equal(r.repoInvite, null); assert.equal(r.inChannel, true)
})
await t('inviteToChannel: a non-collaborator gets a repo invitation AND is added to the channel; pending is reported', async () => {
  const { github, calls } = makeStub({ collaborators: ['me'] })
  const svc = new ChatService({ github, config: { repos: ['acme/pair-mesh'] } })
  const r = await svc.inviteToChannel({ repo: 'acme/pair-mesh', number: 12, login: 'newbie' })
  const inv = calls.find((c) => c[0] === 'inviteCollaborator')
  assert.ok(inv && inv[2] === 'newbie' && inv[3] === 'push', 'repo invite sent with push permission')
  assert.ok(calls.find((c) => c[0] === 'setAssignees')[3].includes('newbie'), 'also added to the channel')
  assert.deepEqual(r.repoInvite, { login: 'newbie', invited: true, pending: true })
  assert.equal(r.inChannel, true)
})
await t('inviteToChannel: the viewer cannot invite themselves; unknown login is rejected before any call', async () => {
  const { github, calls } = makeStub()
  const svc = new ChatService({ github, config: { repos: ['acme/pair-mesh'] } })
  await assert.rejects(() => svc.inviteToChannel({ repo: 'acme/pair-mesh', number: 12, login: 'me' }), /yourself|自己/)
  await assert.rejects(() => svc.inviteToChannel({ repo: 'acme/pair-mesh', number: 12, login: 'not a login!' }), /login/i)
  assert.equal(calls.length, 0, 'nothing called GitHub')
})

await t('inviteToChannel by email: on an org repo it invites to the org; on a personal repo it refuses and names the alternative', async () => {
  const { github, calls } = makeStub({ org: 'dsh-relay' })
  const svc = new ChatService({ github, config: { repos: ['dsh-relay/dsh-chat'] } })
  const r = await svc.inviteToChannel({ repo: 'dsh-relay/dsh-chat', number: 21, email: 'new@example.com' })
  assert.ok(calls.some((c) => c[0] === 'repoOwnerOrg' && c[1] === 'dsh-relay/dsh-chat'), 'asks which org owns the repo')
  assert.ok(calls.some((c) => c[0] === 'inviteOrgMemberByEmail' && c[1] === 'dsh-relay' && c[2] === 'new@example.com'), 'POSTs the org invitation with the org login')
  assert.equal(r.org, 'dsh-relay'); assert.equal(r.inChannel, false, 'not yet a channel member — they must accept the org invite first')
  assert.equal(r.orgInvite.pending, true)
  const personal = new ChatService({ github: makeStub({ org: null }).github, config: { repos: ['octocat/x'] } })
  await assert.rejects(() => personal.inviteToChannel({ repo: 'octocat/x', number: 1, email: 'a@b.c' }), /organization|个人|username/)
  await assert.rejects(() => svc.inviteToChannel({ repo: 'dsh-relay/dsh-chat', number: 21, email: 'a@b.c', login: 'alice' }), /not both/)
})

await t('inviteToSpace: without a channel it only invites to the repository — no channel assignee changes', async () => {
  const { github, calls } = makeStub({ collaborators: ['me'] })
  const svc = new ChatService({ github, config: { repos: ['acme/chat'] } })
  const r = await svc.inviteToSpace({ repo: 'acme/chat', login: 'newbie' })
  const inv = calls.find((c) => c[0] === 'inviteCollaborator')
  assert.ok(inv && inv[2] === 'newbie' && inv[3] === 'push', 'repo collaborator invite with push')
  assert.ok(!calls.some((c) => c[0] === 'setAssignees'), 'no channel touched')
  assert.equal(r.inChannel, false); assert.equal(r.repoInvite.pending, true); assert.equal(r.login, 'newbie')
})
await t('inviteToSpace: an existing collaborator gets no duplicate invite', async () => {
  const { github, calls } = makeStub({ collaborators: ['me', 'alice'] })
  const svc = new ChatService({ github, config: { repos: ['acme/chat'] } })
  const r = await svc.inviteToSpace({ repo: 'acme/chat', login: 'alice' })
  assert.ok(!calls.some((c) => c[0] === 'inviteCollaborator'))
  assert.equal(r.repoInvite, null); assert.equal(r.inChannel, false)
})
await t('inviteToSpace: naming a channel also adds them to that channel assignees', async () => {
  const { github, calls } = makeStub({ collaborators: ['me'] })
  const svc = new ChatService({ github, config: { repos: ['acme/chat'] } })
  const r = await svc.inviteToSpace({ repo: 'acme/chat', login: 'newbie', channel: 7 })
  const sa = calls.find((c) => c[0] === 'setAssignees')
  assert.ok(sa && sa[2] === 7 && sa[3].includes('newbie'), 'assignee of that channel')
  assert.ok(calls.find((c) => c[0] === 'inviteCollaborator'), 'repo invite also sent')
  assert.equal(r.inChannel, true); assert.equal(r.number, 7)
})
await t('inviteToSpace: email goes to the org invitation; personal repos refuse; self and bad login are rejected', async () => {
  const { github, calls } = makeStub({ org: 'dsh-relay' })
  const svc = new ChatService({ github, config: { repos: ['dsh-relay/dsh-chat'] } })
  const r = await svc.inviteToSpace({ repo: 'dsh-relay/dsh-chat', email: 'new@example.com' })
  assert.ok(calls.some((c) => c[0] === 'inviteOrgMemberByEmail' && c[1] === 'dsh-relay'))
  assert.equal(r.org, 'dsh-relay'); assert.equal(r.inChannel, false)
  const personal = new ChatService({ github: makeStub({ org: null }).github, config: { repos: ['octocat/x'] } })
  await assert.rejects(() => personal.inviteToSpace({ repo: 'octocat/x', email: 'a@b.c' }), /organization|个人|username/)
  await assert.rejects(() => svc.inviteToSpace({ repo: 'dsh-relay/dsh-chat', login: 'me' }), /yourself|自己/)
  await assert.rejects(() => svc.inviteToSpace({ repo: 'dsh-relay/dsh-chat', login: 'not a login!' }), /login/i)
})

console.log(`chat service: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
