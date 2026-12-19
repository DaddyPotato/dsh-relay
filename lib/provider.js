/**
 * Provider selection: GitHub (REST + GraphQL) or Gitee (OpenAPI v5).
 * Both clients expose the same method surface consumed by ChatService.
 */
import { GitHubClient, normalizeRepo } from './github.js'
import { GiteeClient, GITEE_DEFAULT_BASE } from './gitee.js'

export const GITHUB_DEFAULT_BASE = 'https://api.github.com'
export const PROVIDERS = ['github', 'gitee']

export function defaultApiBase(provider) {
  return provider === 'gitee' ? GITEE_DEFAULT_BASE : GITHUB_DEFAULT_BASE
}

export function createClient({ provider = 'github', token, apiBase, fetchImpl } = {}) {
  const base = apiBase || defaultApiBase(provider)
  return provider === 'gitee'
    ? new GiteeClient({ token, apiBase: base, fetchImpl })
    : new GitHubClient({ token, apiBase: base, fetchImpl })
}


/**
 * Repository references can be provider-qualified so both providers can be
 * used in one install: `github:owner/repo` / `gitee:owner/repo`. A bare
 * `owner/repo` uses the default provider (`config.provider`).
 */
export function parseRepoRef(ref, defaultProvider = 'github') {
  const fallback = defaultProvider === 'gitee' ? 'gitee' : 'github'
  const s = String(ref ?? '').trim()
  const m = /^(github|gitee):(.+)$/i.exec(s)
  if (m) {
    const provider = m[1].toLowerCase()
    const bare = normalizeRepo(m[2])
    return { provider, bare, ref: `${provider}:${bare}` }
  }
  const bare = normalizeRepo(s)
  return { provider: fallback, bare, ref: bare }
}

/** Turn (provider, owner/name) into the ref used by the UI/config for this default provider. */
export function qualifyRepo(provider, bare, defaultProvider = 'github') {
  const p = provider === 'gitee' ? 'gitee' : 'github'
  const b = normalizeRepo(bare)
  return p === (defaultProvider === 'gitee' ? 'gitee' : 'github') ? b : `${p}:${b}`
}

/**
 * Routes the shared ChatService client surface to the GitHub or Gitee client
 * based on the repo reference. The viewer call can name a provider explicitly.
 */
export class ProviderRouter {
  constructor({ clients = {}, defaultProvider = 'github' } = {}) {
    this.clients = clients
    this.defaultProvider = defaultProvider === 'gitee' ? 'gitee' : 'github'
  }

  providerOf(repo) {
    return parseRepoRef(repo, this.defaultProvider).provider
  }

  #entry(repo) {
    const parsed = parseRepoRef(repo, this.defaultProvider)
    const client = this.clients[parsed.provider]
    if (!client) throw new Error(`${parsed.provider} is not connected: missing token/login for this provider`)
    return { client, bare: parsed.bare }
  }

  #call(repo, method, ...args) {
    const e = this.#entry(repo)
    return e.client[method](e.bare, ...args)
  }

  async viewer(provider) {
    const p = provider === 'github' || provider === 'gitee' ? provider : this.defaultProvider
    const client = this.clients[p]
    if (!client) throw new Error(`${p} is not connected: missing token/login for this provider`)
    return client.viewer()
  }

  listThreads(repo, opts) { return this.#call(repo, 'listThreads', opts) }
  getThread(repo, number) { return this.#call(repo, 'getThread', number) }
  listComments(repo, number, opts) { return this.#call(repo, 'listComments', number, opts) }
  postComment(repo, number, body) { return this.#call(repo, 'postComment', number, body) }
  updateComment(repo, commentId, body) { return this.#call(repo, 'updateComment', commentId, body) }
  deleteComment(repo, commentId) { return this.#call(repo, 'deleteComment', commentId) }
  listThreadReactions(repo, number) {
    const e = this.#entry(repo)
    if (typeof e.client.listThreadReactions !== 'function') return Promise.resolve({ supported: false, reactions: {} })
    return e.client.listThreadReactions(e.bare, number)
  }
  listCommentReactions(repo, commentId) { return this.#call(repo, 'listCommentReactions', commentId) }
  createCommentReaction(repo, commentId, content) { return this.#call(repo, 'createCommentReaction', commentId, content) }
  deleteCommentReaction(repo, commentId, reactionId) { return this.#call(repo, 'deleteCommentReaction', commentId, reactionId) }
  createIssue(repo, title, body, labels) { return this.#call(repo, 'createIssue', title, body, labels) }
  updateIssue(repo, number, patch) { return this.#call(repo, 'updateIssue', number, patch) }
  setAssignees(repo, number, logins) {
    const e = this.#entry(repo)
    if (typeof e.client.setAssignees !== 'function') return Promise.reject(new Error('this provider does not support assignees'))
    return e.client.setAssignees(e.bare, number, logins)
  }
  listCollaborators(repo) { return this.#call(repo, 'listCollaborators') }
  listOpenPulls(repo) { return this.#call(repo, 'listOpenPulls') }
  searchIssues(repo, query, opts) { return this.#call(repo, 'searchIssues', query, opts) }
  repoBranches(repo, opts) { return this.#call(repo, 'repoBranches', opts) }
  ensureLabel(repo, name) {
    const e = this.#entry(repo)
    if (typeof e.client.ensureLabel !== 'function') return Promise.resolve()
    return e.client.ensureLabel(e.bare, name)
  }
  getThreadConditional(repo, number, etag) { return this.#call(repo, 'getThreadConditional', number, etag) }
  listCommentsConditional(repo, number, etag, opts) { return this.#call(repo, 'listCommentsConditional', number, etag, opts) }
}
