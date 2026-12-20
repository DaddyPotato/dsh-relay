// What a fresh npm install opens with. The bundle's shipped config is the first
// thing a newcomer sees; it should lead to the public community channels, not
// to example repositories that do not exist for them.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { normalizeSpaces } from '../index.js'

const patch = fs.readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
const relay = /- id: relay\n      name: '@dsh-relay\/relay'\n      config:\n([\s\S]*?)\n    # DSH/.exec(patch)
assert.ok(relay, 'the bundle patch carries the relay config')
const config = relay[1]
const repos = [...config.matchAll(/^          - ([^\s#]+)$/gm)].map((m) => m[1])
const chatRepo = /^        chatRepo: ([^\s#]+)$/m.exec(config)?.[1] || ''
const channelLabel = /^        channelLabel: ([^\s#]+)$/m.exec(config)?.[1] || ''

assert.deepEqual(repos, ['dsh-relay/community'], 'fresh installs start with the public community repository')
assert.equal(chatRepo, 'dsh-relay/community', 'its channel issues are the default channel space')
assert.equal(channelLabel, 'channel', 'the channel label used by #社区 and #入门')
assert.deepEqual(normalizeSpaces(chatRepo, []), [{ name: '', orgs: ['dsh-relay'] }], 'a Space for the dsh-relay org is present without extra config')

console.log('bundle defaults: ok')
