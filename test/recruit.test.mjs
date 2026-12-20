// 找搭子入口：列表里点开成都在页内展开（不跳转），并能回到列表。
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
  useEffect() {}, useCallback: (fn) => fn, useRef: (v) => ({ current: v }),
}
const mod = captured.factory((name) => { if (name === 'react') return React; throw new Error('unexpected require: ' + name) })
const render = () => { cursor = 0; return mod.RecruitPanel({ onBack() {} }) }
const json = (t) => JSON.stringify(t, (k, v) => typeof v === 'function' ? '[fn]' : v)
let s = json(render())
assert(s.includes('找搭子'), 'the view has its title')
assert(s.includes('招搭子：一起把「接力」做成 DSH 里的开源协作层'), 'the recruiting post title is listed')
assert(s.includes('2026-12-20'), 'the post date is shown')
const row = (function find(n) {
  if (!n || typeof n !== 'object') return null
  if (Array.isArray(n)) { for (const c of n) { const hit = find(c); if (hit) return hit } return null }
  if (n.type === 'button' && /rl-recruit-row/.test(String(n.props?.className))) return n
  for (const c of n.children ?? []) { const hit = find(c); if (hit) return hit }
  return null
})(render())
assert(row, 'the post row is a button (opens in place, not a link)')
assert.equal(row.props['aria-expanded'], 'false')
row.props.onClick()
s = json(render())
assert(s.includes('想找什么样的搭子'), 'clicking the row expands the post body inline')
assert(s.includes('先安装好 DSH 和接力插件'), 'joining requires installing DSH and the Relay plugin first')
assert(/aria-expanded":"true"/.test(s))
assert(mod.RELAY_VIEWS.recruit, '找搭子 is a registered view')
console.log('recruit list: ok')
