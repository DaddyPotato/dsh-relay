/**
 * Chat service: the single business implementation used by both the panel's
 * HTTP routes and the agent tools. One operation, two callers — no duplicate
 * logic on either side.
 */
import { normalizeRepo, normalizeIssueNumber } from './github.js'

/** GitHub issue comments are capped at 65536 characters; stay well below it. */
export const MAX_COMMENT_CHARS = 60_000

/** Public summary of a thread (no body — use getThread for that). */
export function threadSummary(t) {
  return {
    number: t.number,
    title: t.title,
    state: t.state,
    isPull: t.isPull,
    author: t.author,
    updatedAt: t.updatedAt,
    comments: t.comments,
    url: t.url,
  }
}

export class ChatService {
  #github
  #repos
  #chatRepo
  #channelLabel

  constructor({ github, config = {} }) {
    this.#github = github
    this.#repos = [...(config.repos ?? [])]
    this.#chatRepo = String(config.chatRepo ?? '').trim()
    this.#channelLabel = String(config.channelLabel ?? 'channel').trim() || 'channel'
  }

  /** Normalize a repo reference; keeps a `github:` / `gitee:` prefix when given. */
  #ref(repo) {
    const s = String(repo ?? '').trim()
    const m = /^(github|gitee):(.+)$/i.exec(s)
    if (m) return m[1].toLowerCase() + ':' + normalizeRepo(m[2])
    return normalizeRepo(s)
  }

  /** Configured repository slugs (owner/name, optionally provider-prefixed). */
  repos() {
    return [...this.#repos]
  }

  /** The dedicated chat workspace repo, if configured. */
  chatRepo() {
    return this.#chatRepo
  }

  /** Label marking channel issues in the chat repo. */
  channelLabel() {
    return this.#channelLabel
  }

  /**
   * Resolve the repo argument. `repos` is the default/pick list, not an
   * allow-list: any `owner/name` the signed-in token can read may be used, so
   * a project's git remote can be followed without editing the config first.
   */
  #resolveRepo(repo) {
    const list = this.#repos
    if (repo) return this.#ref(repo)
    if (list.length === 1) return list[0]
    throw new Error(`repo is required (configured repositories: ${list.join(', ') || 'none'})`)
  }

  /** The authenticated viewer (optionally for a named provider). */
  async viewer({ provider } = {}) {
    return this.#github.viewer(provider)
  }

  /** Threads of a repo (issues and PRs), newest activity first. */
  async listThreads({ repo, state = 'all' } = {}) {
    const r = this.#resolveRepo(repo)
    const threads = await this.#github.listThreads(r, { state })
    return { repo: r, threads: threads.map(threadSummary) }
  }

  /** One thread with its conversation comments. */
  async getThread({ repo, number } = {}) {
    const r = this.#resolveRepo(repo)
    const n = normalizeIssueNumber(number)
    const thread = await this.#github.getThread(r, n)
    const comments = await this.#github.listComments(r, n)
    return { repo: r, number: n, thread, comments }
  }

  /**
   * Read-only branch list: branches (newest commit first) with latest commit
   * info and the matching open pull request, when one exists.
   */
  async listBranches({ repo } = {}) {
    const r = this.#resolveRepo(repo)
    const [{ defaultBranch, branches }, pulls] = await Promise.all([
      this.#github.repoBranches(r),
      this.#github.listOpenPulls(r).catch(() => []),
    ])
    const byHead = new Map(pulls.map((p) => [p.head, p]))
    return {
      repo: r,
      defaultBranch,
      branches: branches.map((b) => {
        const pr = byHead.get(b.name)
        return { ...b, pr: pr ? { number: pr.number, title: pr.title, url: pr.url } : null }
      }),
    }
  }

  /**
   * Slack-like channels: issues in the chat repo carrying the channel label.
   * Each channel is a long-lived issue whose comments are its timeline.
   */
  async listChannels({ repo: repoArg } = {}) {
    const repo = repoArg ? this.#ref(repoArg) : this.#chatRepo
    if (!repo) return { repo: '', label: this.#channelLabel, channels: [] }
    const threads = await this.#github.listThreads(repo, { state: 'all', perPage: 50, labels: this.#channelLabel })
    return {
      repo,
      label: this.#channelLabel,
      channels: threads.map((t) => ({
        ...threadSummary(t),
        topic: String(t.body ?? '').replace(/\s+/g, ' ').trim().slice(0, 140),
      })),
    }
  }

  /** Create a new channel: an issue in the chat repo with the channel label. */
  async createChannel({ repo: repoArg, title, topic } = {}) {
    const repo = repoArg ? this.#ref(repoArg) : this.#chatRepo
    if (!repo) throw new Error('chatRepo is not configured')
    if (typeof title !== 'string' || title.trim().length === 0) {
      throw new Error('channel name must contain non-whitespace text')
    }
    if (title.trim().length > 100) throw new Error('channel name is too long (max 100 characters)')
    const b = typeof topic === 'string' ? topic : ''
    if (b.length > MAX_COMMENT_CHARS) throw new Error('channel topic is too long')
    if (typeof this.#github.ensureLabel === 'function') await this.#github.ensureLabel(repo, this.#channelLabel)
    const issue = await this.#github.createIssue(repo, title.trim(), b, [this.#channelLabel])
    return { repo, issue: threadSummary(issue) }
  }

  /**
   * WatchHub poll: conditional GETs with the stored ETags so an unchanged
   * thread costs 304 responses (not counted against the GitHub rate limit).
   * `state` is owned by the caller and mutated with the latest ETags/signature.
   * @returns {Promise<{ changed: boolean, state: object }>}
   */
  async pollThread({ repo, number, state } = {}) {
    const r = this.#resolveRepo(repo)
    const n = normalizeIssueNumber(number)
    const s = state && typeof state === 'object' ? state : {}
    const t = await this.#github.getThreadConditional(r, n, s.threadEtag)
    const c = await this.#github.listCommentsConditional(r, n, s.commentsEtag)
    const sig = `${t.etag ?? ''}|${c.etag ?? ''}`
    const changed = s.sig !== undefined && s.sig !== sig
    s.sig = sig
    s.threadEtag = t.etag ?? s.threadEtag ?? null
    s.commentsEtag = c.etag ?? s.commentsEtag ?? null
    return { changed, state: s }
  }

  /**
   * Members of a repository + (optionally) participants of one channel issue.
   * Participants are derived from the issue author and comment authors —
   * GitHub has no per-issue membership, so this means "who spoke here".
   */
  async listMembers({ repo, number } = {}) {
    const r = repo ? this.#ref(repo) : (this.#chatRepo || this.#resolveRepo(undefined))
    const members = await this.#github.listCollaborators(r)
    let participants = null
    if (number !== undefined && number !== null && number !== '') {
      const n = normalizeIssueNumber(number)
      const thread = await this.#github.getThread(r, n)
      const comments = await this.#github.listComments(r, n)
      const counts = new Map()
      const add = (login) => counts.set(login, (counts.get(login) || 0) + 1)
      add(thread.author)
      for (const c of comments) add(c.author)
      participants = [...counts.entries()]
        .map(([login, messages]) => ({ login, messages }))
        .sort((a, b) => b.messages - a.messages)
    }
    return { repo: r, members, participants }
  }

  /** Edit a channel (title = name, body = topic) and/or open/close it. */
  async updateChannel({ repo: repoArg, number, title, topic, state } = {}) {
    const repo = repoArg ? this.#ref(repoArg) : this.#chatRepo
    if (!repo) throw new Error('chatRepo is not configured')
    const n = normalizeIssueNumber(number)
    const patch = {}
    if (title !== undefined) {
      if (typeof title !== 'string' || title.trim().length === 0) {
        throw new Error('channel name must contain non-whitespace text')
      }
      if (title.trim().length > 100) throw new Error('channel name is too long (max 100 characters)')
      patch.title = title.trim()
    }
    if (topic !== undefined) {
      if (typeof topic !== 'string') throw new Error('channel topic must be a string')
      if (topic.length > MAX_COMMENT_CHARS) throw new Error('channel topic is too long')
      patch.body = topic
    }
    if (state !== undefined) {
      if (state !== 'open' && state !== 'closed') throw new Error('state must be open or closed')
      patch.state = state
    }
    const issue = await this.#github.updateIssue(repo, n, patch)
    return { repo, issue: threadSummary(issue) }
  }

  /** Search issues of a repo (GitHub search API). */
  async searchThreads({ repo, q } = {}) {
    const r = repo ? this.#ref(repo) : (this.#chatRepo || this.#resolveRepo(undefined))
    const query = String(q ?? '').trim()
    if (!query) throw new Error('search query is required')
    if (query.length > 200) throw new Error('search query is too long')
    const threads = await this.#github.searchIssues(r, query)
    return { repo: r, query, threads: threads.map(threadSummary) }
  }

  /** Create a new issue in the repository (as the viewer). */
  async createIssue({ repo, title, body } = {}) {
    const r = this.#resolveRepo(repo)
    if (typeof title !== 'string' || title.trim().length === 0) {
      throw new Error('issue title must contain non-whitespace text')
    }
    if (title.length > 256) throw new Error('issue title is too long (max 256 characters)')
    const b = typeof body === 'string' ? body : ''
    if (b.length > MAX_COMMENT_CHARS) {
      throw new Error(`issue body is too long (${b.length} characters; max ${MAX_COMMENT_CHARS})`)
    }
    const issue = await this.#github.createIssue(r, title.trim(), b)
    return { repo: r, issue: threadSummary(issue) }
  }

  /** Edit a comment (must be the viewer's own comment; API enforces it). */
  async updateComment({ repo, commentId, body } = {}) {
    const r = this.#resolveRepo(repo)
    if (typeof body !== 'string' || body.trim().length === 0) throw new Error('comment body must contain non-whitespace text')
    if (body.length > MAX_COMMENT_CHARS) throw new Error(`comment is too long (${body.length} characters; max ${MAX_COMMENT_CHARS})`)
    const comment = await this.#github.updateComment(r, commentId, body)
    return { repo: r, comment }
  }

  /** Delete a comment (must be the viewer's own comment; API enforces it). */
  async deleteComment({ repo, commentId } = {}) {
    const r = this.#resolveRepo(repo)
    await this.#github.deleteComment(r, commentId)
    return { repo: r, commentId, deleted: true }
  }

  /**
   * Reactions for the latest comments (GitHub reactions API). We fetch them
   * lazily for the last 30 comments only, so long threads don't fan out.
   */
  async listReactions({ repo, number } = {}) {
    const r = this.#resolveRepo(repo)
    const n = normalizeIssueNumber(number)
    const comments = await this.#github.listComments(r, n)
    const recent = comments.slice(-30)
    const pairs = await Promise.all(recent.map(async (c) => [c.id, await this.#github.listCommentReactions(r, c.id)]))
    const reactions = {}
    for (const [id, raw] of pairs) {
      const counts = new Map()
      for (const x of raw) counts.set(x.content, (counts.get(x.content) || 0) + 1)
      reactions[id] = [...counts.entries()].map(([content, count]) => ({ content, count }))
    }
    return { repo: r, number: n, supported: true, reactions }
  }

  /** Toggle one reaction on a comment as the viewer. */
  async toggleReaction({ repo, commentId, content } = {}) {
    const r = this.#resolveRepo(repo)
    const allowed = ['+1', '-1', 'laugh', 'hooray', 'confused', 'heart', 'rocket', 'eyes']
    if (!allowed.includes(content)) throw new Error('unsupported reaction content')
    const viewer = await this.#github.viewer()
    const raw = await this.#github.listCommentReactions(r, commentId)
    const mine = raw.find((x) => x.content === content && x.author === viewer.login)
    if (mine) {
      await this.#github.deleteCommentReaction(r, commentId, mine.id)
      return { repo: r, commentId, content, toggled: 'removed' }
    }
    await this.#github.createCommentReaction(r, commentId, content)
    return { repo: r, commentId, content, toggled: 'added' }
  }

  /** Post a comment as the viewer. */
  async postComment({ repo, number, body } = {}) {
    const r = this.#resolveRepo(repo)
    const n = normalizeIssueNumber(number)
    if (typeof body !== 'string' || body.trim().length === 0) {
      throw new Error('comment body must contain non-whitespace text')
    }
    if (body.length > MAX_COMMENT_CHARS) {
      throw new Error(`comment is too long (${body.length} characters; max ${MAX_COMMENT_CHARS})`)
    }
    const comment = await this.#github.postComment(r, n, body)
    return { repo: r, number: n, comment }
  }
}
