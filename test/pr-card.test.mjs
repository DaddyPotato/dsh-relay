// PR intent card: the one human decision in a pull request thread — read the
// intent, then merge. No diff text; file names stay behind «看细节».
import assert from 'node:assert/strict'
import { loadClientModule } from './load-client.mjs'

globalThis.window = { __ModuleLoader__: { load() {} } }
globalThis.document = { createElement: () => ({ setAttribute() {}, remove() {}, style: {} }), head: { appendChild() {} }, addEventListener() {}, removeEventListener() {} }
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }
const captured = loadClientModule()

let pr = {
  number: 7, title: '把消息行收一收', body: '这次把消息行的身份写清楚。', state: 'open', draft: false, merged: false,
  additions: 10, deletions: 3, changedFiles: 2, mergeable: true, mergeableState: 'clean', author: 'mira', headRef: 'feat/x', baseRef: 'main',
}
const calls = []
globalThis.fetch = async (url, init = {}) => {
  const u = String(url)
  const j = (b) => ({ ok: true, status: 200, json: async () => b, text: async () => JSON.stringify(b) })
  if (u.includes('/api/relay/pr?')) return j({ repo: 'acme/chat', number: 7, pr, files: [{ filename: 'client.js', status: 'modified', additions: 10, deletions: 3 }] })
  if (u.includes('/api/relay/pr/merge')) {
    calls.push({ method: init.method, body: JSON.parse(init.body) })
    pr = { ...pr, state: 'merged', merged: true }
    return j({ repo: 'acme/chat', number: 7, merged: true, message: 'ok' })
  }
  if (u.includes('/reactions')) return j({ supported: true, reactions: {} })
  return j({})
}

let hooks = [], cursor = 0, pending = []
const React = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
  useState(init) {
    const i = cursor++
    if (!(i in hooks)) hooks[i] = { value: typeof init === 'function' ? init() : init }
    return [hooks[i].value, (v) => { hooks[i].value = typeof v === 'function' ? v(hooks[i].value) : v }]
  },
  useEffect(fn, deps) {
    const i = cursor++
    if (!(i in hooks)) hooks[i] = { first: true, deps: undefined }
    const h = hooks[i]
    const same = !h.first && Array.isArray(deps) && Array.isArray(h.deps) && deps.length === h.deps.length && deps.every((d, k) => Object.is(d, h.deps[k]))
    if (!same) { h.first = false; h.deps = deps; pending.push(fn) }
  },
  useRef(v) { const i = cursor++; if (!(i in hooks)) hooks[i] = { current: v }; return hooks[i] },
}
const mod = captured.factory((name) => { if (name === 'react') return React; throw new Error('unexpected require: ' + name) })

const detail = {
  repo: 'acme/chat', number: 7,
  thread: { number: 7, title: '把消息行收一收', author: 'mira', state: 'open', isPull: true, createdAt: '2026-12-20T08:00:00Z', body: '这次把消息行的身份写清楚。' },
  comments: [],
}
const props = {
  detail, loading: false, error: null, draft: '', setDraft() {}, sending: false, onSend: async () => {}, onWake: null, wakeNote: '',
  channelActions: null, issueActions: null, onBack: null, repo: 'acme/chat', repoInfo: null, reactionsEnabled: false, viewerLogin: 'octocat',
  onRefresh: () => {}, members: [], providerBase: 'https://github.com',
}

async function settle() {
  let tree = null
  for (let i = 0; i < 6; i++) {
    cursor = 0; pending = []
    tree = mod.ThreadView(props)
    const fx = pending.splice(0)
    for (const fn of fx) fn()
    await new Promise((r) => setTimeout(r, 0))
  }
  return tree
}
function text(node) {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(text).join(' ')
  return text(node.children)
}
function find(node, want) {
  if (node == null || typeof node !== 'object') return null
  if (Array.isArray(node)) { for (const n of node) { const hit = find(n, want); if (hit) return hit } return null }
  if (text(node.children).trim() === want) return node
  for (const c of node.children || []) { const hit = find(c, want); if (hit) return hit }
  return null
}

let tree = await settle()
let s = text(tree)
assert.ok(s.includes('意图'), 'the intent card has its eyebrow')
assert.ok(s.includes('这次把消息行的身份写清楚。'), 'the PR description is the intent the human reads')
assert.ok(s.includes('2 个文件 · +10 −3'), 'size is a summary, not a diff')
assert.ok(s.includes('合并') && s.includes('看细节'), 'one action: merge; details stay folded')
assert.ok(!s.includes('client.js'), 'file names are hidden until 看细节 is clicked')

// 看细节 reveals file names only
const more = find(tree, '看细节')
assert.ok(more, '看细节 is a button')
more.props.onClick()
tree = await settle()
s = text(tree)
assert.ok(s.includes('client.js') && s.includes('+10 −3'), 'expanded details list file name + line counts')

// The merge button calls the merge API with repo + number
const merge = find(tree, '合并')
assert.ok(merge && merge.props && typeof merge.props.onClick === 'function', 'merge is a button')
merge.props.onClick()
await new Promise((r) => setTimeout(r, 0))
tree = await settle()
s = text(tree)
assert.deepEqual(calls, [{ method: 'POST', body: { repo: 'acme/chat', number: 7 } }], 'merge posts repo + number')
assert.ok(s.includes('已合并'), 'after merging the card says so')
assert.ok(!find(tree, '合并'), 'no merge button once merged')

// A draft / conflicting PR disables the merge button
pr = { ...pr, state: 'open', draft: false, merged: false, mergeable: false }
hooks = []; cursor = 0; pending = []
tree = await settle()
const blocked = find(tree, '合并')
assert.ok(blocked && blocked.props.disabled === true, 'a conflicting PR cannot be merged from the card')
assert.ok(text(tree).includes('有冲突'), 'and the card says why')

console.log('pr card: ok')
