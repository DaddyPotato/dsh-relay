// A project's Issue / PR section stays compact like its channel list: four
// rows, then an explicit fold. The open thread must stay visible.
import assert from 'node:assert/strict'
import { loadClientModule } from './load-client.mjs'

globalThis.window = { __ModuleLoader__: { load() {} } }
globalThis.document = {
  createElement: () => ({ setAttribute() {}, remove() {}, style: {} }),
  head: { appendChild() {} },
  addEventListener() {},
  removeEventListener() {},
}
const captured = loadClientModule()

const slots = []
let cursor = 0
const React = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
  useState(init) {
    const i = cursor++
    if (!(i in slots)) slots[i] = typeof init === 'function' ? init() : init
    return [slots[i], (next) => { slots[i] = typeof next === 'function' ? next(slots[i]) : next }]
  },
  useEffect() {},
  useCallback: (fn) => fn,
  useRef: (v) => ({ current: v }),
}
const mod = captured.factory((name) => {
  if (name === 'react') return React
  throw new Error('unexpected require: ' + name)
})

const render = (props) => {
  cursor = 0
  return mod.ThreadList({ loading: false, error: null, onSelect() {}, ...props })
}
const find = (node, pred) => {
  if (!node || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = find(child, pred)
      if (hit) return hit
    }
    return null
  }
  if (pred(node)) return node
  return find(node.children, pred)
}
const rows = (tree) => find(tree, (n) => n.type === 'div' && n.props.className === 'rl-list')
  .children[0].filter((n) => n && n.type === 'button' && n.props.className.startsWith('rl-item'))
const fold = (tree) => find(tree, (n) => n.type === 'button' && n.props.className === 'rl-show-more')

const many = Array.from({ length: 10 }, (_, i) => ({
  number: i + 1, title: 'Thread ' + (i + 1), state: 'open', updatedAt: '2026-12-20T08:00:00Z',
}))

let tree = render({ threads: many, selected: null })
assert.deepEqual(rows(tree).map((r) => r.props.title), ['Thread 1', 'Thread 2', 'Thread 3', 'Thread 4'],
  'ten threads show only the first four')
assert.equal(fold(tree).children[0], '还有 6 个 Issue / PR')
assert.equal(fold(tree).props['aria-expanded'], 'false')

fold(tree).props.onClick()
tree = render({ threads: many, selected: null })
assert.equal(rows(tree).length, 10, 'expanding shows every thread')
assert.equal(fold(tree).children[0], '收起')
assert.equal(fold(tree).props['aria-expanded'], 'true')

fold(tree).props.onClick()
tree = render({ threads: many, selected: null })
assert.equal(rows(tree).length, 4, 'collapsing goes back to four rows')

tree = render({ threads: many, selected: 9 })
assert.deepEqual(rows(tree).map((r) => r.props.title), ['Thread 1', 'Thread 2', 'Thread 3', 'Thread 9'],
  'the open thread takes the last visible slot instead of disappearing behind the fold')
assert.equal(rows(tree)[3].props.className.includes('is-active'), true)
assert.equal(fold(tree).children[0], '还有 6 个 Issue / PR')

tree = render({ threads: many.slice(0, 4), selected: 2 })
assert.equal(rows(tree).length, 4)
assert.equal(fold(tree), null, 'four threads need no fold control')

mod.setLangPref('en')
tree = render({ threads: many, selected: null })
assert.equal(fold(tree).children[0], '6 more Issues & PRs', 'the fold label follows the interface language')
mod.setLangPref('zh')

console.log('thread list fold ok')
