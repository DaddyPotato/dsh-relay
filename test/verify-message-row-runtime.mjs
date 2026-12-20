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
const timeShown = [...json.matchAll(/rl-msg-time"[^}]*\},"children":\[*"?([^"\],]+)/g)].map((m) => String(m[1]))
assert.ok(timeShown.length > 0 && timeShown.every((t) => /刚刚|分钟前|小时前|^\d{2}:\d{2}$/.test(t)), 'relative time is rendered: ' + timeShown.join('|'))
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
    // children is [null, login] (the optional agent mark is a leading null)
    const ai = s.indexOf('"className":"rl-author"')
    const author = ai >= 0 ? ((s.slice(ai).match(/"children":\[(?:null,)?\s*"([^"]+)"/) || [])[1]) : undefined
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
assert.equal((toolSvgs.match(/"type":"svg"/g) || []).length, 2, 'composer toolbar has two svgs (image + 提及); the format tools now live behind the Aa menu')
// Count may be a bare number in the tree, so capture any primitive.
const texts = (re) => [...json.matchAll(re)].map((m) => String(m[1]))
// Message head: the login is a name label, not a mention — no leading @ (the
// avatar already carries the identity). Mention chips in the body keep their
// @, and an agent mention is marked by a spark instead of a second avatar.
assert.equal(flat[0].author, 'octocat', 'message header shows the bare login without @')
const mentioned = mod.ThreadView({
  detail: { number: 9, thread: { number: 9, title: 'T', author: 'octocat', state: 'open', createdAt: iso(600), body: '' },
    comments: [{ id: 1, author: 'mira', body: '在的 @octocat /agent 看看', createdAt: iso(5) }] },
  loading: false, error: null, draft: '', setDraft() {}, sending: false, onSend: async () => {}, onWake: null, wakeNote: '',
  channelActions: [], onBack: null, repo: 'acme/chat', reactionsEnabled: false, viewerLogin: 'octocat', onRefresh: () => {},
})
const mj = JSON.stringify(mentioned)
assert.ok(mj.includes('rl-mention-wrap'), 'the mention is wrapped as a chip')
assert.ok(mj.includes('rl-author is-agent'), 'agent mention chip keeps its accent style')
assert.ok(mj.includes('octocat 的 Agent'), 'the agent mention chip names its owner')
assert.ok(!mj.includes('"@octocat"'), 'the agent mention chip no longer repeats the human login')
assert.ok(!mj.includes('rl-agent-avatar'), 'no repeated avatar inside the mention chip')
assert.ok(mj.includes('M12 3l1.9 5.1L19 10'), 'a spark marks the agent mention')
// Two Agent replies in one thread, 7 minutes apart: one name, the second
// reply shows body + time only. Someone else's Agent names its owner.
{
  const agentThread = {
    number: 10, thread: { number: 10, title: 'T', author: 'octocat', state: 'open', createdAt: iso(600), body: '' },
    comments: [
      { id: 1, author: 'octocat', body: '@octocat /agent 看看', createdAt: iso(20) },
      { id: 2, author: 'octocat', agent: true, body: '收到，线程里聊。', createdAt: iso(19), replyTo: 1 },
      { id: 3, author: 'octocat', agent: true, body: '这条也收到了。', createdAt: iso(12), replyTo: 1 },
      { id: 4, author: 'mira', agent: true, body: '我是 mira 的 Agent。', createdAt: iso(11), replyTo: 1 },
    ],
  }
  const view = mod.ThreadView({
    detail: agentThread, loading: false, error: null, draft: '', setDraft() {}, sending: false, onSend: async () => {}, onWake: null, wakeNote: '',
    channelActions: [], onBack: null, repo: 'acme/chat', reactionsEnabled: false, viewerLogin: 'octocat', onRefresh: () => {},
  })
  // The replies live in the thread's `.rl-thread-replies` container; take
  // them from there (the root's body contains an agent mention chip too).
  const rows = []
  let inReplies = false
  ;(function walk(n) {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) { n.forEach(walk); return }
    const cls = typeof n.props?.className === 'string' ? n.props.className : ''
    if (/^rl-thread-replies( |$)/.test(cls)) inReplies = true
    if (inReplies && n.type === 'div' && /^rl-msg( |$)/.test(cls)) {
      const sj = JSON.stringify(n)
      rows.push({ cls, label: (sj.match(/"className":"rl-author[^"]*","aria-expanded"[^}]*\},"children":\[(?:null,)?\s*"([^"]+)"/) || [])[1] })
      return
    }
    walk(n.children)
  })(view)
  const replies = rows
  assert.equal(replies.length, 3, 'three replies')
  assert.equal(replies[0].cls.includes('is-grouped'), false, 'first agent reply carries the head')
  assert.equal(replies[0].label, 'octocat', 'an Agent reply keeps its owner login as the name — the spark-marked avatar says Agent')
  assert.equal(replies[1].cls.includes('is-grouped'), true, '7 minutes later by the same agent still groups')
  assert.equal(replies[1].label, undefined, 'the grouped agent reply repeats no name — one Agent head covers both')
  assert.equal(replies[2].label, 'mira', "someone else's agent also shows its owner login + spark-marked avatar")
  assert.equal(replies.filter((r) => !r.cls.includes('is-grouped')).length, 2, 'only two heads: my agent and mira\'s')
  // An agent mention in prose names its owner the same way a message head does.
  const mentionView = mod.ThreadView({
    detail: { number: 11, thread: { number: 11, title: 'T', author: 'octocat', state: 'open', createdAt: iso(600), body: '' },
      comments: [{ id: 1, author: 'octocat', body: '请 @mira /agent 看一下', createdAt: iso(5) }] },
    loading: false, error: null, draft: '', setDraft() {}, sending: false, onSend: async () => {}, onWake: null, wakeNote: '',
    channelActions: [], onBack: null, repo: 'acme/chat', reactionsEnabled: false, viewerLogin: 'octocat', onRefresh: () => {},
  })
  assert.ok(JSON.stringify(mentionView).includes('mira 的 Agent'), "another person's agent mention reads 'mira 的 Agent'")
}
console.log('runtime mount: ok')
console.log('  time examples:', texts(/rl-msg-time"[^}]*\},"children":\[*"?([^"\],]+)/g).join(' | '))
console.log('  reactions   :', texts(/rl-reaction-emoji"[^}]*\},"children":\[*"?([^"\],]+)/g).join(' '), '/', texts(/rl-reaction-count"\},"children":\[*"?([^"\],]+)/g).join(' '))
console.log('  day pills   :', texts(/rl-day-pill"\},"children":\[*"?([^"\],]+)/g).join(' | '))
console.log('  thread link :', texts(/rl-thread-when"\},"children":\[*"?([^"\],]+)/g).join(' | '))
