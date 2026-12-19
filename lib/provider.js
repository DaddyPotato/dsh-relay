/**
 * Provider selection: GitHub (REST + GraphQL) or Gitee (OpenAPI v5).
 * Both clients expose the same method surface consumed by ChatService.
 */
import { GitHubClient } from './github.js'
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
