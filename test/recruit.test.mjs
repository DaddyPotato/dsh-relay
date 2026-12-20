// 找搭子入口：列出我们公开发过的招募贴（标题 + 链接）。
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
const React = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
  useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
  useEffect() {}, useCallback: (fn) => fn, useRef: (v) => ({ current: v }),
}
const mod = captured.factory((name) => { if (name === 'react') return React; throw new Error('unexpected require: ' + name) })
const s = JSON.stringify(mod.RecruitPanel({ onBack() {} }), (k, v) => typeof v === 'function' ? '[fn]' : v)
assert(s.includes('找搭子'), 'the view has its title')
assert(s.includes('招搭子：一起把「接力」做成 DSH 里的开源协作层'), 'the recruiting post title is listed')
assert(s.includes('https://github.com/dsh-relay/dsh-relay/issues/42'), 'the post links to the GitHub issue')
assert(s.includes('2026-12-20'), 'the post date is shown')
assert(mod.RELAY_VIEWS.recruit, '找搭子 is a registered view')
console.log('recruit list: ok')
