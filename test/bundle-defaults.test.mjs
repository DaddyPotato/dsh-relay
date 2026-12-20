// What a fresh npm install opens with. Do not silently import the dsh-relay
// community project into every user's projects; the setup wizard asks them
// to choose their own repositories.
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

assert.deepEqual(repos, [], 'fresh installs do not import the dsh-relay project')
assert.equal(chatRepo, '', 'no default channel repo is imported either')
assert.equal(channelLabel, 'channel', 'the channel label remains configurable')
assert.deepEqual(normalizeSpaces(chatRepo, []), [], 'no default Space is created without repositories')

console.log('bundle defaults: ok')
