/**
 * Chat service: the single business implementation used by both the panel's
 * HTTP routes and the agent tools. One operation, two callers — no duplicate
 * logic on either side.
 */
import { normalizeRepo, normalizeNumber } from './github.js'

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

  constructor({ github, config = {} }) {
    this.#github = github
    this.#repos = [...(config.repos ?? [])]
  }

  /** Configured repository slugs (owner/name). */
  repos() {
    return [...this.#repos]
  }

  /** Resolve the repo argument; when repos are configured only those are allowed. */
  #resolveRepo(repo) {
    const list = this.#repos
    let r
    if (repo) r = normalizeRepo(repo)
    else if (list.length === 1) r = list[0]
    else throw new Error(`repo is required (configured repositories: ${list.join(', ') || 'none'})`)
    if (list.length && !list.includes(r)) {
      throw new Error(`repository ${r} is not configured (configured repositories: ${list.join(', ')})`)
    }
    return r
  }

  /** The authenticated viewer. */
  async viewer() {
    return this.#github.viewer()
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
    const n = normalizeNumber(number)
    const thread = await this.#github.getThread(r, n)
    const comments = await this.#github.listComments(r, n)
    return { repo: r, number: n, thread, comments }
  }

  /** Post a comment as the viewer. */
  async postComment({ repo, number, body } = {}) {
    const r = this.#resolveRepo(repo)
    const n = normalizeNumber(number)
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
