/**
 * Which DSH workspace (project) does a Relay repository belong to?
 *
 * DSH groups conversations by Workspace: a session joins the project whose
 * directory equals its recorded cwd. Relay repositories are git checkouts,
 * often inside a broader workspace directory (e.g. `结对编程/dsh-relay` lives
 * under the workspace `结对编程`), so a repo is matched against each
 * workspace's own checkout and the checkouts one level or two below it.
 *
 * Pure apart from the injected scanner, so the matching rules are testable
 * without git or a DSH host.
 */

/** Canonical comparison key for a repo ref: `provider:owner/name`, lower-case. */
export function qualifyRepoRef(ref, defaultProvider = 'github') {
  const s = String(ref ?? '').trim()
  if (!s) return ''
  const m = /^(github|gitee):(.+)$/i.exec(s)
  const provider = (m ? m[1] : (defaultProvider === 'gitee' ? 'gitee' : 'github')).toLowerCase()
  const bare = (m ? m[2] : s).replace(/^\/+|\/+$/g, '').toLowerCase()
  return provider + ':' + bare
}

/**
 * Find the workspace that owns `repo`. Returns `{ id, path, title, checkout }`
 * or null. `scanRepo(directory, defaultProvider)` gives `[{ repo, path }]`:
 * the workspace directory itself or a checkout inside it.
 */
export async function findWorkspaceForRepo(repo, { workspaces = [], scanRepo, defaultProvider = 'github' } = {}) {
  const target = qualifyRepoRef(repo, defaultProvider)
  if (!target || typeof scanRepo !== 'function') return null
  for (const ws of Array.isArray(workspaces) ? workspaces : []) {
    if (!ws || !ws.path) continue
    let found = []
    try { found = await scanRepo(ws.path, defaultProvider) } catch { found = [] }
    const hit = (Array.isArray(found) ? found : []).find((x) => x && qualifyRepoRef(x.repo, defaultProvider) === target)
    if (hit) return { id: ws.id ?? null, path: ws.path, title: ws.title ?? '', checkout: hit.path || ws.path }
  }
  return null
}

/** Same directory spelling after resolving `..` and trailing slashes. */
export function sameDirectory(a, b) {
  const norm = (p) => String(p ?? '').replace(/\/+$/, '') || '/'
  return Boolean(a) && Boolean(b) && norm(a) === norm(b)
}
