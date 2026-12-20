// normalizeSpaces edge paths: duplicate named Spaces, an empty org list and a
// named Space with no orgs at all must not produce empty/duplicated entries.
import assert from 'node:assert/strict'
import { normalizeSpaces } from '../index.js'

let passed = 0
const t = async (name, fn) => { try { await fn(); passed++; console.log('  ok  ', name) } catch (e) { console.error('  FAIL', name, '\n', e); process.exitCode = 1 } }

console.log('spaces normalize')

await t('named Spaces: duplicates collapse, an empty org list is dropped, a missing orgs array is tolerated', () => {
  const r = normalizeSpaces('a/chat', [
    { name: '团队', orgs: ['o'] },
    { name: '团队', orgs: ['o'] },   // same name + orgs → dropped
    { name: '空', orgs: [] },        // no orgs → dropped
    { name: '无组织' },               // no orgs array → dropped
    { name: '团队', orgs: ['o', 'p'] }, // same name, different orgs → kept
  ])
  assert.deepEqual(r, [
    { name: '团队', orgs: ['o'] },
    { name: '团队', orgs: ['o', 'p'] },
  ])
  // With named Spaces configured the unnamed/legacy Space is not added.
  assert.deepEqual(normalizeSpaces('a/chat', [{ name: 'X', orgs: ['o'] }]), [{ name: 'X', orgs: ['o'] }])
})

await t('non-array spaces and blank org entries are ignored; dedupe is per name+org list', () => {
  assert.deepEqual(normalizeSpaces('a/chat', null), [{ name: '', orgs: ['a'] }])
  assert.deepEqual(normalizeSpaces('', [{ name: 'X', orgs: [' ', 'o', 'o'] }, { name: 'X', orgs: ['o'] }]), [{ name: 'X', orgs: ['o'] }])
  assert.deepEqual(normalizeSpaces('', [{ name: 'X', orgs: ['o'] }, { name: 'Y', orgs: ['o'] }]), [{ name: 'X', orgs: ['o'] }, { name: 'Y', orgs: ['o'] }], 'same org in a differently named Space is fine')
})

console.log(`spaces normalize: ${passed} passed${process.exitCode ? ' (with failures)' : ''}`)
