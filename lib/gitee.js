/**
 * Gitee OpenAPI v5 adapter. Duck-types the GitHubClient surface used by
 * ChatService: GitHub numbers are integers, Gitee issue keys are strings like
 * "I9ABCD"; auth is an access_token query parameter (not the gh CLI).
 */
import { createHash } from 'node:crypto'
import { normalizeRepo } from './github.js'

export const GITEE_DEFAULT_BASE = 'https://gitee.com/api/v5'

function asThread(i, repo) {
  const number = String(i?.number ?? '')
  return {
    number,
    title: String(i?.title ?? ''),
    state: String(i?.state ?? 'open'),
    isPull: Boolean(i?.pull_request),
    author: i?.user?.login ?? i?.user?.name ?? 'unknown',
    updatedAt: String(i?.updated_at ?? i?.created_at ?? ''),
    createdAt: String(i?.created_at ?? ''),
    comments: Number(i?.comments ?? 0),
    url: String(i?.html_url ?? `https://gitee.com/${repo}/issues/${encodeURIComponent(number)}`),
    body: String(i?.body ?? ''),
  }
}

function asComment(c) {
  return {
    id: Number(c?.id),
    author: c?.user?.login ?? c?.user?.name ?? 'unknown',
    body: String(c?.body ?? ''),
    createdAt: String(c?.created_at ?? ''),
    url: String(c?.html_url ?? ''),
  }
}

export class GiteeClient {
  #token
  #apiBase
  #fetch

  constructor({ token, apiBase = GITEE_DEFAULT_BASE, fetchImpl = globalThis.fetch } = {}) {
    if (!token) throw new Error('Gitee access token is required (config.token or GITEE_TOKEN)')
    if (typeof fetchImpl !== 'function') throw new Error('fetch is not available')
    this.#token = String(token)
    this.#apiBase = String(apiBase).replace(/\/+$/, '')
    this.#fetch = fetchImpl
  }

  #url(path, query = {}) {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v))
    p.set('access_token', this.#token)
    return `${this.#apiBase}${path}?${p}`
  }

  #id(number) {
    const s = String(number ?? '').trim()
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(s)) throw new Error(`invalid issue/PR number "${number}"`)
    return encodeURIComponent(s)
  }

  #pair(repo) {
    const r = normalizeRepo(repo)
    const [owner, name] = r.split('/')
    return { r, owner, name }
  }

  async #json(method, path, { query = {}, body } = {}) {
    const res = await this.#fetch(this.#url(path, query), {
      method,
      headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    if (!res.ok) {
      let detail = ''
      try { const j = await res.json(); detail = j?.message ?? j?.error ?? '' } catch { /* not JSON */ }
      throw new Error(`Gitee ${res.status}: ${detail || res.statusText || 'request failed'}`)
    }
    if (res.status === 204) return null
    const text = await res.text()
    return text ? JSON.parse(text) : null
  }

  async viewer() {
    const u = await this.#json('GET', '/user')
    return { login: String(u.login ?? u.name ?? ''), name: String(u.name ?? ''), avatarUrl: String(u.avatar_url ?? '') }
  }

  async listThreads(repo, { state = 'all', perPage = 30, labels } = {}) {
    const { r, owner, name } = this.#pair(repo)
    const query = { per_page: perPage, page: 1 }
    if (state && state !== 'all') query.state = state
    if (labels) query.labels = Array.isArray(labels) ? labels.join(',') : String(labels)
    const list = await this.#json('GET', `/repos/${owner}/${name}/issues`, { query })
    return (Array.isArray(list) ? list : []).map((i) => asThread(i, r))
  }

  async getThread(repo, number) {
    const { r, owner, name } = this.#pair(repo)
    return asThread(await this.#json('GET', `/repos/${owner}/${name}/issues/${this.#id(number)}`), r)
  }

  async listComments(repo, number, { perPage = 100 } = {}) {
    const { owner, name } = this.#pair(repo)
    const list = await this.#json('GET', `/repos/${owner}/${name}/issues/${this.#id(number)}/comments`, { query: { per_page: perPage } })
    return (Array.isArray(list) ? list : []).map(asComment)
  }

  async postComment(repo, number, body) {
    const { owner, name } = this.#pair(repo)
    const c = await this.#json('POST', `/repos/${owner}/${name}/issues/${this.#id(number)}/comments`, { body: { body } })
    return asComment(c)
  }

  async createIssue(repo, title, body = '', labels = undefined) {
    const { r, owner, name } = this.#pair(repo)
    const payload = { title, body }
    if (Array.isArray(labels) && labels.length) payload.labels = labels.join(',')
    return asThread(await this.#json('POST', `/repos/${owner}/${name}/issues`, { body: payload }), r)
  }

  async updateIssue(repo, number, patch = {}) {
    const { r, owner, name } = this.#pair(repo)
    const payload = {}
    if (typeof patch.title === 'string') payload.title = patch.title
    if (typeof patch.body === 'string') payload.body = patch.body
    if (patch.state === 'open' || patch.state === 'closed') payload.state = patch.state
    return asThread(await this.#json('PATCH', `/repos/${owner}/${name}/issues/${this.#id(number)}`, { body: payload }), r)
  }

  async listCollaborators(repo) {
    const { owner, name } = this.#pair(repo)
    const list = await this.#json('GET', `/repos/${owner}/${name}/collaborators`)
    return (Array.isArray(list) ? list : []).map((u) => ({
      login: String(u.login ?? u.name ?? ''),
      avatarUrl: String(u.avatar_url ?? ''),
      role: String(u.permission ?? u.role_name ?? 'member'),
      url: String(u.html_url ?? ''),
    }))
  }

  async listOpenPulls() { return [] }

  async searchIssues(repo, query, { perPage = 20 } = {}) {
    const { r } = this.#pair(repo)
    const list = await this.#json('GET', '/search/issues', { query: { q: `${query} ${r}`, per_page: perPage } })
    const arr = Array.isArray(list) ? list : (list?.items ?? [])
    return arr
      .filter((i) => {
        const full = i?.repository?.full_name ?? i?.repository?.path
        return !full || full === r
      })
      .map((i) => asThread(i, r))
  }

  /** REST branches only: Gitee has no GraphQL, so no last-commit info for now. */
  async repoBranches(repo, { limit = 30 } = {}) {
    const { r, owner, name } = this.#pair(repo)
    const list = await this.#json('GET', `/repos/${owner}/${name}/branches`, { query: { per_page: 100 } })
    const branches = (Array.isArray(list) ? list : []).slice(0, limit).map((b) => ({
      name: String(b.name ?? ''),
      sha: String(b.commit?.sha ?? ''),
      message: '',
      author: '',
      date: '',
      url: `https://gitee.com/${r}/tree/${encodeURIComponent(String(b.name ?? ''))}`,
      isDefault: false,
    }))
    return { defaultBranch: null, branches }
  }

  /** Gitee notification payloads differ; the polling watcher is disabled for gitee in the Host. */
  async notifications() { return { notModified: true, etag: null, items: [] } }

  #etag(value) { return '"' + createHash('sha1').update(JSON.stringify(value)).digest('hex') + '"' }

  async getThreadConditional(repo, number, etag) {
    const thread = await this.getThread(repo, number)
    const e = this.#etag(thread)
    return { notModified: e === etag, etag: e, thread: e === etag ? null : thread }
  }

  async listCommentsConditional(repo, number, etag, { perPage = 100 } = {}) {
    const comments = await this.listComments(repo, number, { perPage })
    const e = this.#etag(comments)
    return { notModified: e === etag, etag: e, comments: e === etag ? null : comments }
  }
}
