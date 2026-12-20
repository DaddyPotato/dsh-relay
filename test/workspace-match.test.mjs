// DSH workspace ↔ Relay repo: which registered project a thread's repo belongs to.
import assert from 'node:assert/strict'
import { qualifyRepoRef, findWorkspaceForRepo, sameDirectory } from '../lib/workspace-match.js'

let passed = 0
const t = async (m, fn) => { try { await fn(); passed++; console.log('  ok  ', m) } catch (e) { console.error('  FAIL', m, '\n', e); process.exitCode = 1 } }

console.log('workspace match')

await t('qualifyRepoRef: provider-qualified, lower-case comparison key; bare refs use the default provider', () => {
  assert.equal(qualifyRepoRef('gitee:Levinthal/dsh-relay'), 'gitee:levinthal/dsh-relay')
  assert.equal(qualifyRepoRef('github:acme/Pair-Mesh', 'gitee'), 'github:acme/pair-mesh')
  assert.equal(qualifyRepoRef('acme/pair-mesh'), 'github:acme/pair-mesh')
  assert.equal(qualifyRepoRef('acme/pair-mesh', 'gitee'), 'gitee:acme/pair-mesh')
  assert.equal(qualifyRepoRef(''), '')
  assert.notEqual(qualifyRepoRef('gitee:acme/pair-mesh'), qualifyRepoRef('acme/pair-mesh'))
})

await t('findWorkspaceForRepo: a repo checked out inside a workspace matches that workspace; others do not', async () => {
  const workspaces = [{ id: 'ws-a', path: '/work/a', title: '项目 A' }, { id: 'ws-b', path: '/work/b', title: '项目 B' }]
  const scans = {
    '/work/a': [{ repo: 'gitee:Levinthal/dsh-relay', path: '/work/a/dsh-relay' }],
    '/work/b': [{ repo: 'acme/other', path: '/work/b/other' }, { repo: 'acme/pair-mesh', path: '/work/b/pair-mesh' }],
  }
  const scanRepo = async (dir) => scans[dir] ?? []
  const hit = await findWorkspaceForRepo('gitee:Levinthal/dsh-relay', { workspaces, scanRepo })
  assert.deepEqual(hit, { id: 'ws-a', path: '/work/a', title: '项目 A', checkout: '/work/a/dsh-relay' })
  const hitB = await findWorkspaceForRepo('github:acme/pair-mesh', { workspaces, scanRepo })
  assert.equal(hitB.id, 'ws-b'); assert.equal(hitB.checkout, '/work/b/pair-mesh')
  assert.equal(await findWorkspaceForRepo('acme/missing', { workspaces, scanRepo }), null)
  assert.equal(await findWorkspaceForRepo('acme/pair-mesh', { workspaces: [], scanRepo }), null)
})

await t('findWorkspaceForRepo: a workspace that is itself the git checkout matches at its own path; a failing scan is tolerated', async () => {
  const ws = [{ id: 'w1', path: '/src/repo', title: 'repo' }, { id: 'w2', path: '/src/broken', title: 'broken' }]
  const scanRepo = async (dir) => {
    if (dir === '/src/broken') throw new Error('EACCES')
    return [{ repo: 'acme/pair-mesh', path: '/src/repo' }]
  }
  const hit = await findWorkspaceForRepo('acme/pair-mesh', { workspaces: ws, scanRepo })
  assert.equal(hit.id, 'w1'); assert.equal(hit.checkout, '/src/repo')
  assert.equal(await findWorkspaceForRepo('', { workspaces: ws, scanRepo }), null)
  assert.equal(await findWorkspaceForRepo('acme/pair-mesh', { workspaces: ws }), null, 'no scanner: no match')
})

await t('sameDirectory compares trailing slashes but not unrelated paths', () => {
  assert.equal(sameDirectory('/a/b/', '/a/b'), true)
  assert.equal(sameDirectory('/a/b', '/a/c'), false)
  assert.equal(sameDirectory('', '/a/b'), false)
  assert.equal(sameDirectory('/a/b', ''), false)
})

console.log(`workspace match: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
