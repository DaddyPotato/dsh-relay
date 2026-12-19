// Reproduces the browser's exact load path for client.js (classic script →
// window.__ModuleLoader__.load → factory(require)) and mounts ThreadView
// through the same shape ChatPanel uses, with hooks stubbed. Surfaces any
// runtime error that a blank panel body would hide in the host.
import assert from 'node:assert/strict'
import fs from 'node:fs'

let captured = null
globalThis.window = { __ModuleLoader__: { load(def) { captured = def } } }
globalThis.document = { createElement: () => ({ setAttribute() {}, remove() {}, style: {} }), head: { appendChild() {} }, addEventListener() {}, removeEventListener() {} }
new Function(fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8'))()

let idx = 0
// ThreadView's 1st useState is `reactions` (its 7th is collapsedThreads); in
// the browser it is filled by a
// fetch in useEffect, which this harness stubs out. Seed it so the pill
// branch renders: one heart on comment 1.
const REACTIONS_SEED = { 1: [{ content: 'heart', count: 1 }] }
const React = {
  createElement: (type, props, ...children) => (typeof type === 'function' ? type({ ...(props || {}), children }) : { type, props: props || {}, children }),
  useState: (init) => {
    const v = typeof init === 'function' ? init() : init
    idx++
    return [idx === 1 && v && typeof v === 'object' ? REACTIONS_SEED : v, () => {}]
  },
  useEffect: () => {},
  useCallback: (fn) => fn,
  useRef: (v) => ({ current: v }),
}
const mod = captured.factory((name) => {
  if (name === 'react') return React
  throw new Error('unexpected require: ' + name)
})
assert.equal(typeof mod.ThreadView, 'function')
assert.equal(typeof mod.CSS, 'string')
assert.ok(mod.CSS.includes('.ghc-msg-actions'))

// A thread with: a root with a heart reaction, a grouped follow-up (same author <5min),
// a reply from someone else, and a bot.
const now = Date.now()
const iso = (m) => new Date(now - m * 60000).toISOString()
const detail = {
  number: 7,
  thread: { number: 7, title: 'T', author: 'octocat', state: 'open', createdAt: iso(600), body: '' },
  comments: [
    { id: 1, author: 'octocat', body: 'i2', createdAt: iso(95) },
    { id: 2, author: 'octocat', body: 'grouped', createdAt: iso(91) },
    { id: 3, author: 'mira', body: 'reply', createdAt: iso(10), replyTo: 1 },
    { id: 4, author: 'octocat[bot]', body: 'bot', createdAt: iso(1) },
  ],
}
// Regression for the roots/comments misattribution: a reply sitting in the
// flat list must not shift which root a follow-up groups against.
const interleaved = {
  number: 8,
  thread: { number: 8, title: 'T', author: 'octocat', state: 'open', createdAt: iso(600), body: '' },
  comments: [
    { id: 1, author: 'octocat', body: 'root', createdAt: iso(95) },
    { id: 3, author: 'mira', body: 'reply→1', createdAt: iso(80), replyTo: 1 },
    { id: 2, author: 'octocat', body: 'followup', createdAt: iso(91) },
  ],
}
const tree = mod.ThreadView({
  detail, loading: false, error: null, draft: '', setDraft() {}, sending: false,
  onSend: async () => {}, onWake: null, wakeNote: '', channelActions: [], onBack: null,
  repo: 'acme/chat', reactionsEnabled: true, viewerLogin: 'octocat', onRefresh: () => {},
})
const json = JSON.stringify(tree)
// Structure the redesign promises.
assert.ok(json.includes('"className":"ghc-msg-time"'), 'author row carries a <time>')
assert.ok(json.includes('刚刚') || json.includes('分钟前'), 'relative time is rendered')
assert.ok(json.includes('"role":"toolbar"'), 'action bar is a toolbar')
assert.ok(json.includes('ghc-msg-actions-sep'), 'emoji and text actions are separated')
assert.ok(!json.includes('HEART'), 'reaction label is not the content name')
assert.ok(json.includes('ghc-reaction-emoji') && json.includes('ghc-reaction-count'), 'pill = emoji + count')
assert.ok(json.includes('ghc-sr'), 'pill has a screen-reader label')
assert.ok(json.includes('is-grouped'), 'grouped follow-up is marked')

const collect = (n, out = []) => {
  if (!n || typeof n !== 'object') return out
  if (Array.isArray(n)) { n.forEach((x) => collect(x, out)); return out }
  if (n.type === 'div' && typeof n.props.className === 'string' && /^ghc-msg( |$)/.test(n.props.className) && !n.props.className.includes('ghc-thread-replies')) {
    const s = JSON.stringify(n)
    const author = (s.match(/ghc-author","children":"([^"]+)"/) || [])[1]
    // Body is renderMarkdown output: p → ["text"], nested arrays deep.
    const body = (s.match(/ghc-md-p"\},.*?"children":\[*"([^"]+)"/) || [])[1]
    out.push({ cls: n.props.className, author, body })
    return out
  }
  collect(n.children, out)
  return out
}
const flat = collect(tree).filter((m) => m.body !== 'reply')
assert.equal(flat.length, 3, 'three root rows (reply is nested, not a root)')
assert.equal(flat[0].cls, 'ghc-msg', 'first root is not grouped')
assert.equal(flat[1].cls, 'ghc-msg is-grouped', 'follow-up 4 min later by same author groups')
assert.equal(flat[1].author, undefined, 'grouped row hides the author row')
assert.equal(flat[2].cls, 'ghc-msg', "a different author's message never groups")

const tree2 = mod.ThreadView({
  detail: interleaved, loading: false, error: null, draft: '', setDraft() {}, sending: false,
  onSend: async () => {}, onWake: null, wakeNote: '', channelActions: [], onBack: null,
  repo: 'acme/chat', reactionsEnabled: false, viewerLogin: 'octocat', onRefresh: () => {},
})
const flat2 = collect(tree2)
assert.deepEqual(flat2.map((m) => m.body), ['root', 'followup'], 'reply is nested under its root, not a root row')
assert.equal(flat2[1].cls, 'ghc-msg is-grouped', 'interleaved reply does not break grouping against the previous root')

// ---- the four Slack-borrowed additions --------------------------------------
// Day pills: one before the first root of each calendar day (all-today → one).
assert.equal((json.match(/className":"ghc-day"/g) || []).length, 1, 'one day pill for a same-day fixture')
assert.ok(json.includes('"role":"separator"') && json.includes('ghc-day-pill'), 'day pill is a labelled separator')
// Thread link: svg icon, count label, last replier's avatar + relative time, caret.
assert.ok(json.includes('ghc-thread-icon') && json.includes('ghc-thread-label') && json.includes('ghc-thread-avatar') && json.includes('ghc-thread-when'), 'thread link carries icon, label, last-replier avatar and time')
assert.ok(!/[▸▾] "\s*,\s*"children"\s*:\s*"\d+ 条回复/.test(json), 'reply count is no longer a text-arrow string')
// Standing "＋" reaction entry is present even when a message has no reactions yet.
const adds = (json.match(/ghc-reaction-add"/g) || []).length
assert.ok(adds >= 3, `every root message shows the standing add-reaction pill (got ${adds})`)
assert.ok(json.includes('"aria-expanded":false') || json.includes('"aria-expanded":"false"'), 'add pill reports its collapsed state')
assert.ok(!json.includes('ghc-reaction-picker'), 'picker stays closed until the pill is clicked')
// Composer tools are icons from the one linear set, not letters.
assert.ok(json.includes('ghc-composer-tools'), 'composer toolbar is rendered')
assert.ok(!/className":"ghc-tool-b"|className":"ghc-tool-i"|className":"ghc-tool-code"/.test(json), 'no letter-as-icon tool classes remain')
const toolSvgs = (json.match(/ghc-composer-tools"[\s\S]*?ghc-composer-actions"/) || [''])[0]
assert.equal((toolSvgs.match(/"type":"svg"/g) || []).length, 4, 'four composer tools, each an svg')
// Count may be a bare number in the tree, so capture any primitive.
const texts = (re) => [...json.matchAll(re)].map((m) => String(m[1]))
console.log('runtime mount: ok')
console.log('  time examples:', texts(/ghc-msg-time"[^}]*\},"children":\[*"?([^"\],]+)/g).join(' | '))
console.log('  reactions   :', texts(/ghc-reaction-emoji"[^}]*\},"children":\[*"?([^"\],]+)/g).join(' '), '/', texts(/ghc-reaction-count"\},"children":\[*"?([^"\],]+)/g).join(' '))
console.log('  day pills   :', texts(/ghc-day-pill"\},"children":\[*"?([^"\],]+)/g).join(' | '))
console.log('  thread link :', texts(/ghc-thread-when"\},"children":\[*"?([^"\],]+)/g).join(' | '))
