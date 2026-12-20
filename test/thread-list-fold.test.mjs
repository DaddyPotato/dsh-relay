// The Issue / PR list shows everything that is open — no four-row fold, no 收起.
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
assert.equal(rows(tree).length, 10, 'every thread is listed — no fold')
assert.equal(fold(tree), null, 'no 还有 N 个 Issue / PR fold control')

tree = render({ threads: many, selected: 9 })
assert.equal(rows(tree).length, 10)
assert.equal(rows(tree)[8].props.className.includes('is-active'), true, 'the selected thread is highlighted in place')

tree = render({ threads: [], selected: null })
assert.ok(JSON.stringify(tree).includes('这个仓库还没有 issue 或 PR'))

console.log('thread list: shows all (no fold)')
