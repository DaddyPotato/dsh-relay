// Project association unit tests: git remote URL parsing and detection.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { parseGitHubRemote, detectGitHubRepo, parseGiteeRemote, detectGiteeRepo, scanLocalRepos } from '../lib/project.js'

let passed = 0
const ok = (m) => { passed++; console.log('  ok  ', m) }
const t = async (m, fn) => { try { await fn(); ok(m) } catch (e) { console.error('  FAIL', m, '\n', e); process.exitCode = 1 } }

console.log('project association')

await t('parseGitHubRemote handles https / git@ / ssh / git URLs', () => {
  assert.equal(parseGitHubRemote('https://github.com/acme/pair-mesh'), 'acme/pair-mesh')
  assert.equal(parseGitHubRemote('https://github.com/acme/pair-mesh.git'), 'acme/pair-mesh')
  assert.equal(parseGitHubRemote('https://x-access-token:abc@github.com/acme/pair-mesh.git'), 'acme/pair-mesh')
  assert.equal(parseGitHubRemote('git@github.com:acme/pair-mesh.git'), 'acme/pair-mesh')
  assert.equal(parseGitHubRemote('git@github.com:acme/pair-mesh'), 'acme/pair-mesh')
  assert.equal(parseGitHubRemote('ssh://git@github.com/acme/pair-mesh.git'), 'acme/pair-mesh')
  assert.equal(parseGitHubRemote('git://github.com/acme/pair-mesh.git'), 'acme/pair-mesh')
})

await t('parseGitHubRemote rejects non-GitHub hosts and malformed URLs', () => {
  assert.equal(parseGitHubRemote('https://gitlab.com/acme/pair-mesh.git'), null)
  assert.equal(parseGitHubRemote('git@example.com:acme/pair-mesh.git'), null)
  assert.equal(parseGitHubRemote('https://github.com/acme'), null)
  assert.equal(parseGitHubRemote(''), null)
  assert.equal(parseGitHubRemote(null), null)
  assert.equal(parseGitHubRemote('/local/path/repo.git'), null)
})

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gh-chat-proj-'))
const cleanup = (dir) => fs.rmSync(dir, { recursive: true, force: true })
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'ignore' })

await t('detectGitHubRepo reads the origin remote of a git checkout', async () => {
  const dir = tmp()
  try {
    git(dir, 'init', '-q')
    git(dir, 'remote', 'add', 'origin', 'git@github.com:acme/pair-mesh.git')
    assert.equal(await detectGitHubRepo(dir), 'acme/pair-mesh')
  } finally { cleanup(dir) }
})

await t('detectGitHubRepo prefers origin; falls back to another GitHub remote', async () => {
  const dir = tmp()
  try {
    git(dir, 'init', '-q')
    git(dir, 'remote', 'add', 'upstream', 'https://github.com/upstream/repo.git')
    git(dir, 'remote', 'add', 'origin', 'https://gitlab.com/acme/mirror.git')
    // origin is not GitHub, so the first GitHub remote wins
    assert.equal(await detectGitHubRepo(dir), 'upstream/repo')
    git(dir, 'remote', 'set-url', 'origin', 'https://github.com/acme/origin-repo.git')
    assert.equal(await detectGitHubRepo(dir), 'acme/origin-repo')
  } finally { cleanup(dir) }
})

await t('detectGitHubRepo works from a subdirectory of the checkout', async () => {
  const dir = tmp()
  try {
    git(dir, 'init', '-q')
    git(dir, 'remote', 'add', 'origin', 'https://github.com/acme/pair-mesh.git')
    const sub = path.join(dir, 'src', 'deep')
    fs.mkdirSync(sub, { recursive: true })
    assert.equal(await detectGitHubRepo(sub), 'acme/pair-mesh')
  } finally { cleanup(dir) }
})

await t('detectGitHubRepo returns null for a non-git dir or no GitHub remote', async () => {
  const dir = tmp()
  try {
    assert.equal(await detectGitHubRepo(dir), null)
    git(dir, 'init', '-q')
    assert.equal(await detectGitHubRepo(dir), null)
    git(dir, 'remote', 'add', 'origin', 'https://gitlab.com/acme/pair-mesh.git')
    assert.equal(await detectGitHubRepo(dir), null)
    assert.equal(await detectGitHubRepo(''), null)
  } finally { cleanup(dir) }
})

await t('parseGiteeRemote and detectGiteeRepo resolve gitee.com remotes', async () => {
  assert.equal(parseGiteeRemote('https://gitee.com/example-org/project.git'), 'example-org/project')
  assert.equal(parseGiteeRemote('git@gitee.com:example-org/project.git'), 'example-org/project')
  assert.equal(parseGiteeRemote('ssh://git@gitee.com/example-org/project.git'), 'example-org/project')
  assert.equal(parseGiteeRemote('https://github.com/a/b.git'), null)
  const dir = tmp()
  try {
    git(dir, 'init', '-q')
    git(dir, 'remote', 'add', 'origin', 'https://gitee.com/example-org/project.git')
    assert.equal(await detectGiteeRepo(dir), 'example-org/project')
    assert.equal(await detectGitHubRepo(dir), null)
  } finally { cleanup(dir) }
})

function makeTree(spec) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-scan-'))
  for (const [rel, remote] of Object.entries(spec)) {
    const dir = path.join(root, rel)
    fs.mkdirSync(dir, { recursive: true })
    if (remote) {
      execFileSync('git', ['-C', dir, 'init', '-q'])
      execFileSync('git', ['-C', dir, 'remote', 'add', 'origin', 'https://gitee.com/' + remote + '.git'])
    }
  }
  return root
}

await t('scanLocalRepos finds nested checkouts, skips node_modules and dot-dirs, and does not descend into a checkout', async () => {
  const root = makeTree({ 'a': 'acme/a', 'nested/deep/b': 'acme/b', 'skip-me': null, 'plain': null })
  for (const p of ['plain/node_modules/c/.git', 'plain/.hidden/.git', 'skip-me/inner/.git']) {
    fs.mkdirSync(path.join(root, p), { recursive: true })
    const dir = path.join(root, p, '..')
    if (!p.includes('node_modules') && !p.includes('.hidden') && !fs.existsSync(path.join(dir, '.git'))) {
      execFileSync('git', ['-C', dir, 'init', '-q'])
      execFileSync('git', ['-C', dir, 'remote', 'add', 'origin', 'https://gitee.com/acme/inner.git'])
    }
  }
  const found = await scanLocalRepos(root, { defaultProvider: 'gitee', maxDepth: 3 })
  assert.deepEqual(found.map((f) => f.repo), ['acme/a', 'acme/b'])
  assert.ok(found.every((f) => fs.statSync(f.path).isDirectory()))
  assert.equal(found[0].name, 'a')
  fs.rmSync(root, { recursive: true, force: true })
})

await t('scanLocalRepos: maxRepos caps the result; null/empty/missing cwd yields []', async () => {
  const root = makeTree({ 'a': 'acme/a', 'b': 'acme/b', 'c': 'acme/c' })
  assert.equal((await scanLocalRepos(root, { defaultProvider: 'gitee', maxDepth: 1, maxRepos: 1 })).length, 1)
  assert.deepEqual(await scanLocalRepos('', {}), [])
  assert.deepEqual(await scanLocalRepos(null, {}), [])
  assert.deepEqual(await scanLocalRepos(path.join(root, 'does-not-exist'), {}), [])
  fs.rmSync(root, { recursive: true, force: true })
})

console.log(`project association: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
