/**
 * Cloning a Relay repository into a brand-new DSH project (workspace).
 *
 * A workspace is a local directory; "create a project for this repo" means
 * choosing a folder, cloning the repo into it, and registering it. This only
 * happens after the human agreed to the prompt — see index.js
 * createProjectForRepo(). Everything here is pure apart from the injected
 * git runner, so the path suggestion and the credential handling are testable
 * without network or disk.
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { parseRepoRef } from './provider.js'

const execFileAsync = promisify(execFile)

/** A filesystem-safe folder name for a repository's last path segment. */
export function projectDirName(repo, defaultProvider = 'github') {
  const parsed = parseRepoRef(repo, defaultProvider)
  const last = String(parsed.bare || '').split('/').pop() || ''
  const safe = last.replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '')
  return safe || 'project'
}

/**
 * Where a new project for `repo` would be cloned: <baseDir>/<name>, with
 * -2, -3 … appended when that path already exists. Nothing is created here.
 * @param {string} repo
 * @param {{defaultProvider?: string, baseDir?: string, exists?: (p: string) => boolean}} [options]
 */
export function suggestProjectPath(repo, { defaultProvider = 'github', baseDir, exists = existsSync } = {}) {
  const docs = join(homedir(), 'Documents')
  const base = baseDir || (exists(docs) ? docs : homedir())
  const name = projectDirName(repo, defaultProvider)
  let candidate = join(base, name)
  for (let i = 2; exists(candidate); i++) candidate = join(base, name + '-' + i)
  return candidate
}

/** The clean, credential-free HTTPS URL a clone's origin remote should keep. */
export function cleanCloneUrl(repo, defaultProvider = 'github') {
  const parsed = parseRepoRef(repo, defaultProvider)
  const host = parsed.provider === 'gitee' ? 'https://gitee.com' : 'https://github.com'
  return host + '/' + parsed.bare + '.git'
}

/**
 * The URL git is given for the initial clone: embeds the provider token we
 * already hold (gh login / GITEE_TOKEN) so private repos clone without a
 * prompt. Never persisted: the caller resets origin to the clean URL after
 * the clone, and errors are redacted before they reach a response.
 */
export function authenticatedCloneUrl(repo, { defaultProvider = 'github', tokens = {}, giteeLogin = '' } = {}) {
  const parsed = parseRepoRef(repo, defaultProvider)
  const clean = cleanCloneUrl(repo, defaultProvider)
  const token = parsed.provider === 'gitee' ? tokens.gitee : tokens.github
  if (!token) return clean
  const user = parsed.provider === 'gitee'
    ? (giteeLogin ? encodeURIComponent(giteeLogin) : 'oauth2')
    : 'x-access-token'
  return clean.replace('https://', 'https://' + user + ':' + encodeURIComponent(String(token)) + '@')
}

/** Hide a token (raw or URI-encoded) from text that may be shown to a person. */
export function redactToken(text, token) {
  let out = String(text ?? '')
  if (!token) return out
  const raw = String(token)
  out = out.split(raw).join('***')
  const enc = encodeURIComponent(raw)
  if (enc !== raw) out = out.split(enc).join('***')
  return out
}

/**
 * Clone `repo` into `target` and point origin at the clean URL.
 * @param {{repo: string, target: string, defaultProvider?: string, tokens?: object, giteeLogin?: string, runGit?: (args: string[], options: object) => Promise<unknown>}} options
 * @returns {Promise<{path: string, url: string}>}
 */
export async function cloneRepo({ repo, target, defaultProvider = 'github', tokens = {}, giteeLogin = '', runGit }) {
  const run = runGit || ((args, options) => execFileAsync('git', args, options))
  const authUrl = authenticatedCloneUrl(repo, { defaultProvider, tokens, giteeLogin })
  const clean = cleanCloneUrl(repo, defaultProvider)
  const token = (parseRepoRef(repo, defaultProvider).provider === 'gitee' ? tokens.gitee : tokens.github) || ''
  await mkdir(dirname(target), { recursive: true })
  try {
    await run(['clone', '--', authUrl, target], { timeout: 300000, maxBuffer: 4_000_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
  } catch (err) {
    const detail = redactToken(err?.stderr || err?.message || String(err), token).trim().slice(0, 500)
    throw new Error('git clone failed: ' + detail)
  }
  try {
    await run(['-C', target, 'remote', 'set-url', 'origin', clean], { timeout: 10000 })
  } catch { /* best effort: origin already points at the clone URL without our helper's rewrite */ }
  return { path: target, url: clean }
}
