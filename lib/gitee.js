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
    // Gitee returns `assignees` on issues too; same subscription semantics as GitHub.
    assignees: Array.isArray(i?.assignees) ? i.assignees.map((u) => String(u?.login ?? u?.name ?? '')).filter(Boolean) : [],
    labels: Array.isArray(i?.labels) ? i.labels.map((l) => String(typeof l === 'string' ? l : (l?.name ?? ''))).filter(Boolean) : [],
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

  async #json(method, path, { query = {}, form } = {}) {
    // Gitee v5 write endpoints take formData (application/x-www-form-urlencoded),
    // not a JSON body (per the official OpenAPI doc).
    const res = await this.#fetch(this.#url(path, query), {
      method,
      headers: { Accept: 'application/json', ...(form !== undefined ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
      body: form !== undefined ? new URLSearchParams(form).toString() : undefined,
    })
    if (!res.ok) {
      let detail = ''
      try { const j = await res.json(); detail = j?.message ?? j?.error ?? '' } catch { /* not JSON */ }
      const err = new Error(`Gitee ${res.status}: ${detail || res.statusText || 'request failed'}`)
      err.status = res.status
      throw err
    }
    if (res.status === 204) return null
    const text = await res.text()
    return text ? JSON.parse(text) : null
  }

  async viewer() {
    const u = await this.#json('GET', '/user')
    return { login: String(u.login ?? u.name ?? ''), name: String(u.name ?? ''), avatarUrl: String(u.avatar_url ?? '') }
  }

  /** Repositories the token can see. Gitee has no server-side push sort; order as returned. */
  async listRepos({ limit = 30 } = {}) {
    const list = await this.#json('GET', '/user/repos', { query: { per_page: Math.min(100, Math.max(1, limit)) } })
    return (Array.isArray(list) ? list : []).map((r) => ({
      name: String(r.full_name ?? ''),
      private: Boolean(r.private),
      pushedAt: String(r.pushed_at ?? r.updated_at ?? ''),
      description: String(r.description ?? ''),
      fork: false,
      url: String(r.html_url ?? '').replace(/\.git$/, ''),
    }))
  }

  async listThreads(repo, { state = 'all', perPage = 30, labels } = {}) {
    const { r, owner, name } = this.#pair(repo)
    // Gitee defaults to state=open when omitted, so send `all` explicitly.
    const query = { per_page: perPage, page: 1, state: state || 'all' }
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
    // order=desc gets the LATEST comments first; reverse for oldest-first display.
    const list = await this.#json('GET', `/repos/${owner}/${name}/issues/${this.#id(number)}/comments`, { query: { per_page: perPage, order: 'desc' } })
    // Gitee's comment payload has no html_url; its web UI anchors a comment at
    // `#note_<id>` on the issue page, so compose that from what we do have.
    const base = `https://gitee.com/${owner}/${name}/issues/${encodeURIComponent(String(number))}`
    return (Array.isArray(list) ? list : []).map(asComment).reverse()
      .map((c) => (c.url ? c : { ...c, url: `${base}#note_${c.id}` }))
  }

  async postComment(repo, number, body) {
    const { owner, name } = this.#pair(repo)
    const c = await this.#json('POST', `/repos/${owner}/${name}/issues/${this.#id(number)}/comments`, { form: { body } })
    return asComment(c)
  }

  #commentId(id) {
    const s = String(id ?? '').trim()
    if (!/^\d+$/.test(s)) throw new Error(`invalid comment id "${id}"`)
    return s
  }

  async updateComment(repo, commentId, body) {
    const { owner, name } = this.#pair(repo)
    const id = this.#commentId(commentId)
    const c = await this.#json('PATCH', `/repos/${owner}/${name}/issues/comments/${id}`, { form: { body } })
    return asComment(c)
  }

  async deleteComment(repo, commentId) {
    const { owner, name } = this.#pair(repo)
    const id = this.#commentId(commentId)
    await this.#json('DELETE', `/repos/${owner}/${name}/issues/comments/${id}`)
    return true
  }

  /** Gitee: POST /repos/{owner}/issues with repo as a form field. */
  async createIssue(repo, title, body = '', labels = undefined) {
    const { r, owner, name } = this.#pair(repo)
    const form = { repo: name, title, body }
    if (Array.isArray(labels) && labels.length) form.labels = labels.join(',')
    return asThread(await this.#json('POST', `/repos/${owner}/issues`, { form }), r)
  }

  /** Gitee: PATCH /repos/{owner}/issues/{number} with repo as a form field. */
  async updateIssue(repo, number, patch = {}) {
    const { r, owner, name } = this.#pair(repo)
    const form = { repo: name }
    if (typeof patch.title === 'string') form.title = patch.title
    if (typeof patch.body === 'string') form.body = patch.body
    if (patch.state === 'open' || patch.state === 'closed') form.state = patch.state
    if (Array.isArray(patch.assignees)) form.assignees = patch.assignees.join(',')
    return asThread(await this.#json('PATCH', `/repos/${owner}/issues/${this.#id(number)}`, { form }), r)
  }

  /** Replace the issue's assignee list (logins). Used for channel subscriptions. */
  async setAssignees(repo, number, logins) {
    return this.updateIssue(repo, number, { assignees: logins })
  }

  /** Gitee counterpart of repoInfo: `private` flag, web URL, viewer push permission. */
  async repoInfo(repo) {
    const { r, owner, name } = this.#pair(repo)
    const j = await this.#json('GET', `/repos/${owner}/${name}`)
    // Gitee: `private: true` or `public: false` both mean not public; the
    // viewer's ability is in `permission` (push/admin) or `$permissions`.
    const perm = j?.permission ?? j?.$permissions ?? {}
    return {
      repo: r,
      private: Boolean(j?.private) || j?.public === false,
      url: String(j?.html_url ?? `https://gitee.com/${r}`).replace(/\.git$/, ''),
      viewerCanWrite: Boolean(perm.push || perm.admin),
    }
  }

  async listCollaborators(repo) {
    const { owner, name } = this.#pair(repo)
    const list = await this.#json('GET', `/repos/${owner}/${name}/collaborators`, { query: { per_page: 100 } })
    return (Array.isArray(list) ? list : []).map((u) => {
      // Gitee v5 returns a `permissions` object ({ pull, push, admin }) — not
      // `permission`/`role_name` like GitHub. Map it to our role vocabulary.
      const perms = u.permissions ?? {}
      const role = perms.admin ? 'admin' : perms.push ? 'write' : perms.pull ? 'read'
        : String(u.permission ?? u.role_name ?? 'member')
      return {
        login: String(u.login ?? u.name ?? ''),
        name: String(u.name ?? ''),
        avatarUrl: String(u.avatar_url ?? ''),
        role,
        url: String(u.html_url ?? ''),
      }
    })
  }

  /** Make sure a label exists in a repo (Gitee labels API, form-urlencoded). */
  async ensureLabel(repo, name) {
    const { owner, name: repoName } = this.#pair(repo)
    const label = String(name ?? '').trim()
    if (!label) throw new Error('label name is required')
    try {
      await this.#json('GET', `/repos/${owner}/${repoName}/labels/${encodeURIComponent(label)}`)
      return
    } catch (err) {
      if (err?.status !== 404) throw err
    }
    try {
      // Gitee wants a 6-digit hex without '#' (with '#' -> 400 Color请输入正确的16进制颜色值).
      await this.#json('POST', `/repos/${owner}/${repoName}/labels`, { form: { name: label, color: '1d76db' } })
    } catch (err) {
      if (err?.status !== 422) throw err
    }
  }

  /** Open pull requests for the branch list (same shape as the GitHub client). */
  async listOpenPulls(repo, { perPage = 50 } = {}) {
    const { owner, name } = this.#pair(repo)
    const list = await this.#json('GET', `/repos/${owner}/${name}/pulls`, { query: { state: 'open', per_page: perPage } })
    return (Array.isArray(list) ? list : []).map((p) => ({
      number: p.number,
      title: String(p.title ?? ''),
      head: String(p.head?.ref ?? ''),
      url: String(p.html_url ?? ''),
    }))
  }

  /**
   * Gitee's global /search/issues requires an extra token scope (we saw 403 with
   * a repo-level token). The repository issue list has a `q` keyword filter and
   * works with the normal projects scope, so use that instead.
   */
  async searchIssues(repo, query, { perPage = 20 } = {}) {
    const { r, owner, name } = this.#pair(repo)
    const list = await this.#json('GET', `/repos/${owner}/${name}/issues`, {
      query: { q: query, state: 'all', per_page: perPage },
    })
    return (Array.isArray(list) ? list : []).map((i) => asThread(i, r))
  }

  /**
   * REST only (Gitee has no GraphQL): the branch list carries just a sha, so
   * each branch's detail endpoint supplies its last commit. The repo object
   * names the default branch, which the branch list does not mark.
   */
  async repoBranches(repo, { limit = 30 } = {}) {
    const { r, owner, name } = this.#pair(repo)
    const [list, info] = await Promise.all([
      this.#json('GET', `/repos/${owner}/${name}/branches`, { query: { per_page: 100 } }),
      this.#json('GET', `/repos/${owner}/${name}`).catch(() => null),
    ])
    const defaultBranch = info?.default_branch ? String(info.default_branch) : null
    const raw = (Array.isArray(list) ? list : []).slice(0, limit)
    const branches = await Promise.all(raw.map(async (b) => {
      const branch = String(b.name ?? '')
      let detail = null
      try { detail = await this.#json('GET', `/repos/${owner}/${name}/branches/${encodeURIComponent(branch)}`) } catch { /* list data is enough */ }
      const c = detail?.commit ?? b.commit ?? {}
      const meta = c.commit ?? {}
      return {
        name: branch,
        sha: String(c.sha ?? ''),
        message: String(meta.message ?? '').split('\n')[0].slice(0, 200),
        author: String(meta.author?.name ?? c.author?.login ?? ''),
        date: String(meta.author?.date ?? ''),
        url: `https://gitee.com/${r}/tree/${encodeURIComponent(branch)}`,
        isDefault: Boolean(defaultBranch) && branch === defaultBranch,
      }
    }))
    branches.sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
    return { defaultBranch, branches }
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
