// Shared browser harness for the pages in docs/preview.
// A tiny real-DOM React (state, effects, callbacks, refs) that renders the REAL
// client.js components. Both views.html and message-row.html load this file;
// do not copy it into a page — edit it here.
// Exposes: window.PreviewHarness = { React, h, turn }
(function () {
  // ---- a small real-DOM React: the parts of the API client.js uses (state,
  // effects, callbacks, refs), re-rendering a frame from its root on each change. ----
  const React = (() => {
    const SVG = 'http://www.w3.org/2000/svg', HTML = 'http://www.w3.org/1999/xhtml'
    const same = (a, b) => (!a || !b || a.length !== b.length) ? false : a.every((x, i) => Object.is(x, b[i]))
    const kebab = (k) => k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())
    let cur = null   // the component instance being rendered
    const typeIds = new WeakMap()
    let typeCount = 0
    const typeId = (t) => { if (!typeIds.has(t)) typeIds.set(t, String(typeCount++)); return typeIds.get(t) }

    function el(type, props, ...kids) {
      const p = props || {}
      if (kids.length) p.children = kids.length === 1 ? kids[0] : kids
      return { type, props: p, kids }
    }
    const slot = (i) => { if (!(i in cur.hooks)) cur.hooks[i] = {}; return cur.hooks[i] }
    function useState(init) {
      const s = slot(cur.cursor++), inst = cur
      if (!('v' in s)) s.v = typeof init === 'function' ? init() : init
      return [s.v, (nv) => {
        const next = typeof nv === 'function' ? nv(s.v) : nv
        if (inst.root.frozen || Object.is(next, s.v)) return
        s.v = next
        schedule(inst.root)
      }]
    }
    function useRef(v) { const s = slot(cur.cursor++); if (!('current' in s)) s.current = v; return s }
    function useMemo(fn, deps) { const s = slot(cur.cursor++); if (!same(s.deps, deps)) { s.deps = deps; s.v = fn() } return s.v }
    function useCallback(fn, deps) { return useMemo(() => fn, deps) }
    function useEffect(fn, deps) {
      const s = slot(cur.cursor++), inst = cur
      if (same(s.deps, deps)) return
      s.deps = deps; s.next = fn
      inst.root.effects.push(s)
    }
    // A macrotask that a hidden webview does not clamp the way it clamps timers.
    const turn = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0) })
    function schedule(root) {
      if (root.queued || root.frozen) return
      root.queued = true
      turn().then(() => { root.queued = false; if (!root.frozen) render(root) })
    }
    function build(node, path, root, inSvg) {
      if (node == null || node === false || node === true) return document.createDocumentFragment()
      if (typeof node === 'string' || typeof node === 'number') return document.createTextNode(String(node))
      if (Array.isArray(node)) {
        const f = document.createDocumentFragment()
        node.flat(Infinity).forEach((c, i) => f.appendChild(build(c, path + '/' + i, root, inSvg)))
        return f
      }
      if (typeof node.type === 'function') {
        // State belongs to (position, component): a different component taking
        // the same slot starts fresh, as it does in React (keyed by type).
        const key = path + '#' + typeId(node.type)
        let inst = root.instances.get(key)
        if (!inst) { inst = { hooks: [], cursor: 0, root }; root.instances.set(key, inst) }
        inst.cursor = 0
        const prev = cur; cur = inst
        let out
        try { out = node.type(node.props) } finally { cur = prev }
        return build(out, path + '()', root, inSvg)
      }
      const svg = inSvg || node.type === 'svg'
      const dom = document.createElementNS(svg ? SVG : HTML, node.type)
      for (const [k, v] of Object.entries(node.props)) {
        if (v == null || (v === false && k.indexOf('aria-') !== 0) || k === 'key' || k === 'children') continue
        if (k === 'className') { dom.setAttribute('class', v); continue }
        if (k === 'style' && typeof v === 'object') { Object.assign(dom.style, v); continue }
        if (k === 'ref') { v.current = dom; continue }
        if (k[0] === 'o' && k[1] === 'n' && typeof v === 'function') {
          const ev = k.slice(2).toLowerCase()
          dom.addEventListener(ev, v)
          // React's onChange on a text field is the native input event.
          if (ev === 'change' && (dom.tagName === 'INPUT' || dom.tagName === 'TEXTAREA') && !/^(checkbox|radio)$/.test(dom.type)) dom.addEventListener('input', v)
          continue
        }
        if (k === 'value' || k === 'checked' || k === 'autoFocus') continue   // set after the children, below
        if (!svg && k in dom && k.indexOf('-') < 0) { dom[k] = v; continue }
        // SVG keeps a few attributes camel-cased (viewBox); the rest are kebab-cased.
        const name = svg && k !== 'viewBox' && k !== 'preserveAspectRatio' ? kebab(k) : k
        dom.setAttribute(name, v === true && k.indexOf('aria-') !== 0 ? '' : String(v))
      }
      node.kids.flat(Infinity).forEach((c, i) => dom.appendChild(build(c, path + '>' + i, root, svg)))
      if (node.props.autoFocus) dom.focus({ preventScroll: true })
      if ('value' in node.props && node.props.value != null) dom.value = node.props.value
      if ('checked' in node.props) dom.checked = Boolean(node.props.checked)
      return dom
    }
    function render(root) {
      // A guard, not a behaviour: an effect whose deps change every render would
      // spin forever. Past the cap the frame simply stops updating.
      if (++root.passes > 400) {
        root.frozen = true
        const top = [...root.instances.values()].flatMap((i) => i.hooks).filter((s) => s && s.runs).sort((a, b) => b.runs - a.runs).slice(0, 3)
        window.__previewErrors.push('render cap reached; most-run effects: ' + top.map((s) => s.runs + '× ' + s.label).join(' | '))
        return
      }
      root.effects = []
      root.container.replaceChildren(build(el(root.Component, root.props), root.path, root, false))
      for (const s of root.effects) {
        const fn = s.next; s.next = null
        s.runs = (s.runs || 0) + 1; s.label = String(fn).replace(/\s+/g, ' ').slice(0, 110)
        try { if (typeof s.cleanup === 'function') s.cleanup() } catch { /* ignore */ }
        try { s.cleanup = fn() } catch (e) { window.__previewErrors.push('effect threw: ' + (e && e.message)) }
      }
    }
    function mount(Component, props, container) {
      const root = { Component, props, container, path: 'r' + Math.random().toString(36).slice(2) + ':', instances: new Map(), effects: [], queued: false, frozen: false, passes: 0 }
      render(root)
      return root
    }
    return { createElement: el, useState, useEffect, useCallback, useRef, useMemo, mount, turn }
  })()
  const h = React.createElement
  const turn = React.turn

  window.PreviewHarness = { React, h: React.createElement, turn: React.turn }
})()
