// Reproduces the browser's exact load path for client.js (classic script →
// window.__ModuleLoader__.load → factory(require)) and mounts ThreadView
// through the same shape ChatPanel uses, with hooks stubbed. Surfaces any
// runtime error that a blank panel body would hide in the host.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { loadClientModule } from './load-client.mjs'

globalThis.window = { __ModuleLoader__: { load() {} } }
globalThis.document = { createElement: () => ({ setAttribute() {}, remove() {}, style: {} }), head: { appendChild() {} }, addEventListener() {}, removeEventListener() {} }
const captured = loadClientModule()

// In the browser `reactions` is filled by a fetch in useEffect, which this
// harness stubs out. Seed the FIRST useState whose initial value is `{}` —
// `reactions` is declared before `collapsedThreads`, so that is always it,
// regardless of how many other hooks get added above it.
const REACTIONS_SEED = { 1: [{ content: 'heart', count: 1 }] }
let seededEmptyObject = false
const React = {
  createElement: (type, props, ...children) => (typeof type === 'function' ? type({ ...(props || {}), children }) : { type, props: props || {}, children }),
  useState: (init) => {
    const v = typeof init === 'function' ? init() : init
    if (!seededEmptyObject && v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0) {
      seededEmptyObject = true
      return [REACTIONS_SEED, () => {}]
    }
    return [v, () => {}]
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
assert.ok(mod.CSS.includes('.rl-msg-actions'))

// A thread with: a root with a heart reaction, a grouped follow-up (same author <5min),
// a reply from someone else, and a bot.
// Keep the single-day fixture on one local date even just after midnight.
const now = new Date().setHours(12, 0, 0, 0)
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
assert.ok(json.includes('"className":"rl-msg-time"'), 'author row carries a <time>')
assert.ok(json.includes('刚刚') || json.includes('分钟前'), 'relative time is rendered')
assert.ok(json.includes('"role":"toolbar"'), 'action bar is a toolbar')
// Hover bar is ONE level: add-reaction icon, reply, separator, "more". No
// inline emoji list, no long tail of text actions in the bar itself.
assert.ok(json.includes('rl-msg-act-icon'), 'bar has icon-only actions')
assert.ok(json.includes('rl-msg-act-reply'), 'reply is the one text action kept on the bar')
assert.ok(json.includes('rl-msg-actions-sep'), 'reply is separated from "more"')
assert.ok(!json.includes('rl-react-btn'), 'no inline quick-emoji buttons remain in the bar')
const bar = (json.match(/className":"rl-msg-actions"[\s\S]*?className":"rl-reactions/) || [''])[0]
assert.ok(!bar.includes('引用') && !bar.includes('复制链接') && !bar.includes('编辑') && !bar.includes('删除'), 'long-tail actions are not in the bar')
assert.ok(json.includes('"aria-haspopup":"menu"'), '"more" announces its menu')
assert.ok(!json.includes('rl-msg-menu'), 'more-menu stays closed until clicked')
assert.ok(!json.includes('HEART'), 'reaction label is not the content name')
assert.ok(json.includes('rl-reaction-emoji') && json.includes('rl-reaction-count'), 'pill = emoji + count')
assert.ok(json.includes('rl-sr'), 'pill has a screen-reader label')
assert.ok(json.includes('is-grouped'), 'grouped follow-up is marked')

const collect = (n, out = []) => {
  if (!n || typeof n !== 'object') return out
  if (Array.isArray(n)) { n.forEach((x) => collect(x, out)); return out }
  if (n.type === 'div' && typeof n.props.className === 'string' && /^rl-msg( |$)/.test(n.props.className) && !n.props.className.includes('rl-thread-replies')) {
    const s = JSON.stringify(n)
    const author = (s.match(/rl-author","children":"([^"]+)"/) || [])[1]
    // Body is renderMarkdown output: p → ["text"], nested arrays deep.
    const body = (s.match(/rl-md-p"\},.*?"children":\[*"([^"]+)"/) || [])[1]
    out.push({ cls: n.props.className, author, body })
    return out
  }
  collect(n.children, out)
  return out
}
const flat = collect(tree).filter((m) => m.body !== 'reply')
assert.equal(flat.length, 3, 'three root rows (reply is nested, not a root)')
assert.ok(/^rl-msg( |$)/.test(flat[0].cls) && !/is-grouped/.test(flat[0].cls), 'first root is not grouped')
assert.ok(/^rl-msg is-grouped( |$)/.test(flat[1].cls), 'follow-up 4 min later by same author groups')
assert.equal(flat[1].author, undefined, 'grouped row hides the author row')
assert.ok(/^rl-msg( |$)/.test(flat[2].cls) && !/is-grouped/.test(flat[2].cls), "a different author's message never groups")

const tree2 = mod.ThreadView({
  detail: interleaved, loading: false, error: null, draft: '', setDraft() {}, sending: false,
  onSend: async () => {}, onWake: null, wakeNote: '', channelActions: [], onBack: null,
  repo: 'acme/chat', reactionsEnabled: false, viewerLogin: 'octocat', onRefresh: () => {},
})
const flat2 = collect(tree2)
assert.deepEqual(flat2.map((m) => m.body), ['root', 'followup'], 'reply is nested under its root, not a root row')
assert.ok(/^rl-msg is-grouped( |$)/.test(flat2[1].cls), 'interleaved reply does not break grouping against the previous root')

// ---- the four Slack-borrowed additions --------------------------------------
// Day pills: no pill before the very first root (single-day fixture → none).
assert.equal((json.match(/className":"rl-day"/g) || []).length, 0, 'no day pill for a single-day fixture')
assert.ok(!json.includes('rl-day-pill'), 'no day pill on the first day / single-day fixture')
// Thread link: svg icon, count label, last replier's avatar + relative time, caret.
assert.ok(json.includes('rl-thread-toggle-collapse') && json.includes('收起 1 条回复'), 'expanded thread carries a quiet footer collapse link')
assert.ok(!json.includes('rl-thread-avatar') && !json.includes('rl-thread-when'), 'expanded replies do not duplicate the last-replier preview')
assert.ok(!/[▸▾] "\s*,\s*"children"\s*:\s*"\d+ 条回复/.test(json), 'reply count is no longer a text-arrow string')
// No standing "＋" reaction pill at rest — the smile toggle in the hover bar
// opens the same picker. Only the message that actually has a reaction gets a
// reactions row (the fixture seeds one heart on message 1).
assert.equal((json.match(/rl-reaction-add"/g) || []).length, 0, 'no standing add-reaction pill on any message')
assert.equal((json.match(/className":"rl-reactions"/g) || []).length, 1, 'only the message with a reaction renders a reactions row')
assert.ok(json.includes('"aria-expanded":false') || json.includes('"aria-expanded":"false"'), 'hover-bar toggles report their collapsed state')
assert.ok(!json.includes('rl-reaction-picker'), 'picker stays closed at rest')
// Composer tools are icons from the one linear set, not letters.
assert.ok(json.includes('rl-composer-tools'), 'composer toolbar is rendered')
assert.ok(!/className":"rl-tool-b"|className":"rl-tool-i"|className":"rl-tool-code"/.test(json), 'no letter-as-icon tool classes remain')
const toolSvgs = (json.match(/rl-composer-tools"[\s\S]*?rl-composer-actions"/) || [''])[0]
assert.equal((toolSvgs.match(/"type":"svg"/g) || []).length, 4, 'four composer tools, each an svg')
// Count may be a bare number in the tree, so capture any primitive.
const texts = (re) => [...json.matchAll(re)].map((m) => String(m[1]))
console.log('runtime mount: ok')
console.log('  time examples:', texts(/rl-msg-time"[^}]*\},"children":\[*"?([^"\],]+)/g).join(' | '))
console.log('  reactions   :', texts(/rl-reaction-emoji"[^}]*\},"children":\[*"?([^"\],]+)/g).join(' '), '/', texts(/rl-reaction-count"\},"children":\[*"?([^"\],]+)/g).join(' '))
console.log('  day pills   :', texts(/rl-day-pill"\},"children":\[*"?([^"\],]+)/g).join(' | '))
console.log('  thread link :', texts(/rl-thread-when"\},"children":\[*"?([^"\],]+)/g).join(' | '))
