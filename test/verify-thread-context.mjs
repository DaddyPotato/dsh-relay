// ThreadContextPanel visibility: the "任务上下文" popover gets a trigger in
// the thread head only once at least one slot has content (or a read error),
// so an empty shell never sits above the messages.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { loadClientModule } from './load-client.mjs'

globalThis.window = { __ModuleLoader__: { load() {} } }
globalThis.document = { createElement: () => ({ setAttribute() {}, remove() {}, style: {} }), head: { appendChild() {} }, addEventListener() {}, removeEventListener() {} }
const captured = loadClientModule()

function makeReact() {
  const root = { slots: [], cursor: 0 }
  const frames = [root]
  let effects = []
  const cur = () => frames[frames.length - 1]
  return {
    reset() { root.slots.length = 0; root.cursor = 0; effects = []; frames.length = 1 },
    React: {
      createElement: (type, p, ...children) => {
        if (typeof type !== 'function') return { type, props: p || {}, children }
        // A child component's hooks live in their own frame so they never
        // shift the parent's slot order (AuthorButton inside ThreadView).
        frames.push({ slots: [], cursor: 0 })
        try { return type({ ...(p || {}), children }) } finally { frames.pop() }
      },
      useState(init) {
        const v = typeof init === 'function' ? init() : init
        const f = cur(); const i = f.cursor++
        if (!(i in f.slots)) f.slots[i] = v
        // Capture the frame: setters fire from microtasks after render,
        // and must keep writing to the frame they were created in.
        return [f.slots[i], (n) => { f.slots[i] = typeof n === 'function' ? n(f.slots[i]) : n }]
      },
      useRef: (v) => { const f = cur(); const i = f.cursor++; if (!(i in f.slots)) f.slots[i] = { current: v }; return f.slots[i] },
      useEffect: (fn, deps) => { const f = cur(); const i = f.cursor++; const prev = f.slots[i]; if (!prev || !deps || deps.some((d, k) => d !== prev.deps[k])) { f.slots[i] = { deps }; effects.push(fn) } },
      useCallback: (fn) => fn,
    },
    render(Component, props) { root.cursor = 0; effects = []; frames.length = 1; const tree = Component(props); const run = effects; effects = []; run.forEach((f) => f()); return tree },
  }
}

// One React instance per scenario is NOT enough: the module captured a single
// React at factory time, so every scenario must reuse THAT instance's slots.
// Build one React, give it to the factory, and reset its slots per scenario.
const R = makeReact()
const mod = captured.factory((n) => { if (n === 'react') return R.React; throw new Error(n) })

// Stub fetch: resolve the panel's /memory read with the given slot contents.
let nextSlots = []
let resolveGate = null
let lastMemoryUrl = ''
globalThis.fetch = async (url) => ({
  ok: true, status: 200,
  json: async () => {
    if (!String(url).includes('/memory')) return {}
    lastMemoryUrl = String(url)
    if (resolveGate) await new Promise((r) => { resolveGate.push(r) })
    return { slots: nextSlots.map(([slot, content]) => ({ slot, content })), limits: { maxSlotChars: 4000 } }
  },
  text: async () => '',
})

const SLOT_NAMES = ['goal', 'status', 'open_questions', 'next_steps']
// Mount, flush effects (kicks off the fetch), let the promise settle, then
// render once more so the component sees the loaded state.
const mount = async (R, props) => {
  R.render(mod.ThreadContextPanel, { repo: 'acme/chat', number: 7, ...props })
  await new Promise((r) => setTimeout(r, 0))
  return R.render(mod.ThreadContextPanel, { repo: 'acme/chat', number: 7, ...props })
}
const empty = SLOT_NAMES.map((s) => [s, ''])

// 1. Issue/PR, all slots empty → renders nothing (no empty shell on the page).
{
  R.reset()
  nextSlots = empty
  assert.equal(await mount(R, { isChannel: false, rootOptions: [] }), null, 'issue with empty slots renders nothing')
}

// 2. Issue/PR, one slot filled → renders the <details> box.
{
  R.reset()
  nextSlots = [['goal', 'Ship the row redesign'], ...empty.slice(1)]
  const tree = await mount(R, { isChannel: false, rootOptions: [] })
  assert.equal(tree.type, 'div', 'issue with content renders the trigger wrapper')
  assert.ok(JSON.stringify(tree).includes('任务上下文'))
  assert.ok(JSON.stringify(tree).includes('aria-haspopup'), 'the trigger announces a popover, not an inline box')
}

// 3. Channel → it uses channel context, not a task/thread context. Same
//    visibility rule: only once a slot has content; there is no per-root
//    thread selector because a channel has channel-level context.
{
  R.reset()
  nextSlots = empty
  assert.equal(await mount(R, { isChannel: true }), null, 'channel with empty slots renders nothing')
  R.reset()
  nextSlots = [['goal', 'Ship it'], ...empty.slice(1)]
  const tree = await mount(R, { isChannel: true })
  assert.equal(tree.type, 'div', 'channel with content renders the trigger wrapper')
  assert.ok(JSON.stringify(tree).includes('频道上下文'))
  assert.ok(!JSON.stringify(tree).includes('任务上下文'), 'channels never label their context as task context')
  assert.ok(lastMemoryUrl.includes('scope=channel'), 'channel context reads scope=channel, not a per-comment thread')
  const trigger = (function find(n) { if (n == null || typeof n !== 'object') return null; if (Array.isArray(n)) { for (const c of n) { const r = find(c); if (r) return r } return null } if (n.type === 'button' && n.props['aria-label'] === '频道上下文') return n; for (const c of n.children ?? []) { const r = find(c); if (r) return r } return null })(tree)
  assert.ok(trigger, 'trigger button')
  trigger.props.onClick()
  const opened = R.render(mod.ThreadContextPanel, { repo: 'acme/chat', number: 7, isChannel: true })
  assert.ok(JSON.stringify(opened).includes('频道上下文'), 'opened popover uses the same channel label')
  assert.ok(!JSON.stringify(opened).includes('选择消息线程'), 'a channel has no per-root thread selector')
}

// 4. Loading: must not flash an empty box before the fetch resolves.
{
  R.reset()
  nextSlots = empty
  const gate = []
  resolveGate = gate
  // Render + flush: the fetch is now in flight but gated.
  const inFlight = R.render(mod.ThreadContextPanel, { repo: 'acme/chat', number: 7, isChannel: false, rootOptions: [] })
  assert.equal(inFlight, null, 'nothing rendered while loading on an issue')
  resolveGate = null
  gate.forEach((r) => r())
}

// 5. Whitespace-only content counts as empty.
{
  R.reset()
  nextSlots = [['goal', '   \n '], ...empty.slice(1)]
  assert.equal(await mount(R, { isChannel: false, rootOptions: [] }), null, 'whitespace-only slots count as empty')
}

console.log('thread context visibility: ok')
