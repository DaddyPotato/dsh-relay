/**
 * Project association: a Session's working directory usually is a git checkout;
 * its GitHub remote tells us which repository the GitHub chat should follow.
 */
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/**
 * Parse a GitHub remote URL into `owner/name`.
 * Accepts https://github.com/o/r(.git), git@github.com:o/r(.git),
 * ssh://git@github.com/o/r and git://github.com/o/r.
 * @returns {string | null}
 */
/** Parse a gitee.com remote URL into owner/name. */
export function parseGiteeRemote(url) {
  const s = String(url ?? '').trim()
  if (!s) return null
  const strip = (name) => name.replace(/\.git$/i, '').replace(/\/+$/, '')
  let m = /^(?:https?|ssh|git):\/\/(?:[^@/\s]+@)?gitee\.com(?::\d+)?\/([^\s/]+)\/([^\s/]+?)\/?$/.exec(s)
  if (m) return `${m[1]}/${strip(m[2])}`
  m = /^(?:[^@/\s]+@)?gitee\.com:([^\s/]+)\/([^\s/]+?)\/?$/.exec(s)
  if (m) return `${m[1]}/${strip(m[2])}`
  return null
}

export function parseGitHubRemote(url) {
  const s = String(url ?? '').trim()
  if (!s) return null
  const strip = (name) => name.replace(/\.git$/i, '').replace(/\/+$/, '')

  let m = /^(?:https?|ssh|git):\/\/(?:[^@/\s]+@)?github\.com(?::\d+)?\/([^\s/]+)\/([^\s/]+?)\/?$/.exec(s)
  if (m) return `${m[1]}/${strip(m[2])}`
  m = /^(?:[^@/\s]+@)?github\.com:([^\s/]+)\/([^\s/]+?)\/?$/.exec(s)
  if (m) return `${m[1]}/${strip(m[2])}`
  return null
}

/**
 * Resolve the GitHub repository of a local git checkout (or any directory
 * inside it). Prefers the `origin` remote, then the first GitHub remote.
 * Never throws: returns null when git is unavailable or no GitHub remote exists.
 * @param {string} cwd
 * @returns {Promise<string | null>}
 */
export async function detectGitHubRepo(cwd) {
  if (typeof cwd !== 'string' || !cwd) return null
  let stdout
  try {
    const r = await execFileAsync('git', ['-C', cwd, 'remote', '-v'], { timeout: 5000, maxBuffer: 200_000 })
    stdout = r.stdout
  } catch {
    return null
  }
  const entries = []
  for (const line of String(stdout).split('\n')) {
    const m = /^(\S+)\s+(\S+)\s+\((fetch)\)\s*$/.exec(line.trim())
    if (m) entries.push({ name: m[1], url: m[2] })
  }
  const ordered = [...entries.filter((e) => e.name === 'origin'), ...entries.filter((e) => e.name !== 'origin')]
  for (const e of ordered) {
    const repo = parseGitHubRemote(e.url)
    if (repo) return repo
  }
  return null
}

async function remotesOf(cwd) {
  if (typeof cwd !== 'string' || !cwd) return []
  let stdout
  try {
    const r = await execFileAsync('git', ['-C', cwd, 'remote', '-v'], { timeout: 5000, maxBuffer: 200_000 })
    stdout = r.stdout
  } catch {
    return []
  }
  const entries = []
  for (const line of String(stdout).split('\n')) {
    const m = /^(\S+)\s+(\S+)\s+\((fetch)\)\s*$/.exec(line.trim())
    if (m) entries.push({ name: m[1], url: m[2] })
  }
  return [...entries.filter((e) => e.name === 'origin'), ...entries.filter((e) => e.name !== 'origin')]
}

/** Gitee counterpart of detectGitHubRepo: origin first, then other gitee.com remotes. */
export async function detectGiteeRepo(cwd) {
  for (const e of await remotesOf(cwd)) {
    const repo = parseGiteeRemote(e.url)
    if (repo) return repo
  }
  return null
}


/**
 * Detect a project's git remote for either provider. Returns a provider-
 * qualified repo when the found provider differs from the default provider.
 */
export async function detectRepoRef(cwd, defaultProvider = 'github') {
  const fallback = defaultProvider === 'gitee' ? 'gitee' : 'github'
  const gh = await detectGitHubRepo(cwd)
  if (gh) return fallback === 'github' ? gh : `github:${gh}`
  const ge = await detectGiteeRepo(cwd)
  if (ge) return fallback === 'gitee' ? ge : `gitee:${ge}`
  return null
}


const LOCAL_SCAN_SKIP = new Set([
  'node_modules', 'vendor', 'dist', 'build', 'out', 'coverage', 'target',
  '.next', '.nuxt', '.cache', '.venv', 'venv', '__pycache__', 'Library',
])

/**
 * Scan a Session's working directory (depth 2 by default) for local git
 * checkouts whose origin has a GitHub / Gitee remote. Read-only; skips
 * node_modules and other heavy/generated directories and never follows
 * symlinks. Subdirectories of a git checkout are not descended into.
 */
export async function scanLocalRepos(cwd, { defaultProvider = 'github', maxDepth = 2, maxRepos = 30 } = {}) {
  if (typeof cwd !== 'string' || !cwd) return []
  const found = []
  const seen = new Set()
  let visited = 0

  async function hasGit(dir) {
    try { await fs.stat(join(dir, '.git')); return true } catch { return false }
  }
  async function consider(dir) {
    const repo = await detectRepoRef(dir, defaultProvider)
    if (!repo) return
    const key = repo.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    found.push({ repo, path: dir, name: basename(dir) })
  }
  async function walk(dir, depth) {
    if (found.length >= maxRepos || visited > 300) return
    visited++
    if (await hasGit(dir)) {
      await consider(dir)
      return
    }
    if (depth <= 0) return
    let entries
    try { entries = await fs.readdir(dir, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue
      if (entry.name.startsWith('.') || LOCAL_SCAN_SKIP.has(entry.name)) continue
      await walk(join(dir, entry.name), depth - 1)
      if (found.length >= maxRepos) return
    }
  }
  await walk(cwd, Math.max(0, Number(maxDepth) || 0))
  return found.sort((a, b) => a.repo.localeCompare(b.repo) || a.path.localeCompare(b.path))
}


/**
 * Check that a local checkout's origin is reachable over the git protocol
 * (read-only `ls-remote`). Used as an online-existence fallback when the
 * provider's REST repo lookup rejects a repository the token can still
 * clone/fetch/push. Runs without a prompt; public repos need no credentials.
 */
export async function gitRemoteReachable(cwd, { timeoutMs = 8000 } = {}) {
  if (typeof cwd !== 'string' || !cwd) return false
  try {
    await execFileAsync('git', ['-C', cwd, 'ls-remote', 'origin'], {
      timeout: timeoutMs, maxBuffer: 100_000,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    })
    return true
  } catch { return false }
}
