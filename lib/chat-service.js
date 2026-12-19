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

  /**
   * Resolve the repo argument. `repos` is the default/pick list, not an
   * allow-list: any `owner/name` the signed-in token can read may be used, so
   * a project's git remote can be followed without editing the config first.
   */
  #resolveRepo(repo) {
    const list = this.#repos
    if (repo) return normalizeRepo(repo)
    if (list.length === 1) return list[0]
    throw new Error(`repo is required (configured repositories: ${list.join(', ') || 'none'})`)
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
