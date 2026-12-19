/**
 * Browser half of dsh-github-chat.
 *
 * Contributes a right-sidebar tab (sidebarRightTabs kind `github-chat`, body
 * keyed `@local/dsh-github-chat` in `sidebar.right.pane.tab`) opened from a
 * Session-header action button or the right-bar guide. It sits BESIDE the
 * conversation, so the DSH chat input stays visible. The tab is a plain GitHub
 * chat client: repository picker, issue/PR thread list, the conversation, and
 * a composer that posts a comment directly as the signed-in user. Data comes
 * from the Host's /api/github-chat routes; the token never reaches the browser.
 *
 * Plain browser JS (no build step): window.__ModuleLoader__.load with a lazy
 * factory whose id equals the package name; React comes from the module table.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-github-chat',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback, useRef } = React

    const API = '/api/github-chat'

    /**
     * Which repository a Session-bound chat panel should show, as a pure
     * decision so the precedence is testable without React.
     *
     * Precedence: a manual pick always wins (it sticks until the user changes
     * it again, for the current Session). Otherwise the Session's own git remote decides the repo (and
     * its channels); chatRepo is the fallback when a Session has no remote.
     * A non-git project resolves to nothing rather than a shared default, so two
     * unrelated projects never look identical; only a panel without any Session
     * falls back to config.repos[0].
     *
     * @returns {{ repo: string, source: '' | 'manual' | 'default' | 'project' }}
     */
    function chooseRepo({ chatRepo, repos, projectRepo, manual, hasSession }) {
      if (manual) return { repo: manual, source: 'manual' }
      // Each project (git remote) gets its own repo — and therefore its own
      // channels. chatRepo is only the fallback for Sessions without a remote.
      if (projectRepo) return { repo: projectRepo, source: 'project' }
      if (chatRepo) return { repo: chatRepo, source: 'default' }
      if (!hasSession) return { repo: (repos && repos[0]) || '', source: repos && repos[0] ? 'default' : '' }
      return { repo: '', source: '' }
    }

    /** Provider of a repo ref: explicit prefix wins, otherwise the configured default. */
    function repoProvider(repo, fallback) {
      const s = String(repo || '')
      if (s.startsWith('gitee:')) return 'gitee'
      if (s.startsWith('github:')) return 'github'
      return fallback === 'gitee' ? 'gitee' : 'github'
    }

    async function api(path, { method = 'GET', body } = {}) {
      const res = await fetch(API + path, {
        method,
        credentials: 'same-origin',
        headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      })
      let data = null
      try { data = await res.json() } catch { /* non-JSON */ }
      if (!res.ok) throw new Error((data && data.error) || `HTTP ${res.status}`)
      return data
    }

    const C = {
      base: 'var(--dsw-alias-bg-base)',
      layer1: 'var(--dsw-alias-bg-layer-1)',
      layer2: 'var(--dsw-alias-bg-layer-2)',
      border: 'var(--dsw-alias-border-l1)',
      border2: 'var(--dsw-alias-border-l2)',
      text: 'var(--dsw-alias-label-primary)',
      text2: 'var(--dsw-alias-label-secondary)',
      brand: 'var(--dsw-alias-brand-primary)',
      error: 'var(--dsw-alias-state-error-primary)',
    }

    function ChatIcon({ size }) {
      const s = size || 18
      return h('svg', {
        width: s, height: s, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true,
      },
        h('path', {
          d: 'M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v7A2.5 2.5 0 0 1 17.5 15H12l-4 3.5V15H6.5A2.5 2.5 0 0 1 4 12.5z',
          stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round',
        }),
        h('circle', { cx: 8.5, cy: 9, r: 1.2, fill: 'currentColor' }),
        h('circle', { cx: 12, cy: 9, r: 1.2, fill: 'currentColor' }),
        h('circle', { cx: 15.5, cy: 9, r: 1.2, fill: 'currentColor' }),
      )
    }

    function when(iso) {
      if (!iso) return ''
      const d = new Date(iso)
      if (Number.isNaN(d.getTime())) return String(iso)
      return d.toLocaleString()
    }

    const CSS = `
.ghc-root {
  --ghc-paper: var(--dsw-alias-bg-base);
  --ghc-panel: var(--dsw-alias-bg-layer-1);
  --ghc-wash: var(--dsw-alias-bg-layer-2);
  --ghc-ink: var(--dsw-alias-label-primary);
  --ghc-muted: var(--dsw-alias-label-secondary);
  --ghc-rule: var(--dsw-alias-border-l1);
  --ghc-rule-strong: var(--dsw-alias-border-l2);
  --ghc-accent: var(--dsw-alias-brand-primary);
  --ghc-on-accent: var(--dsw-alias-label-primary-foreground, #fff);
  --ghc-danger: var(--dsw-alias-state-error-primary);
  --ghc-fill: var(--dsw-alias-button-primary-fill);
  --ghc-fill-hover: var(--dsw-alias-button-primary-hover, var(--dsw-alias-button-primary-fill));
  --ghc-hover: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2));
  --ghc-active: var(--dsw-alias-interactive-bg-active, var(--dsw-alias-bg-layer-2));
  --ghc-mono: ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace;
  container-type: inline-size; container-name: ghc;
  display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0; box-sizing: border-box;
  background: var(--ghc-paper); color: var(--ghc-ink);
  font-size: 13px; line-height: 1.45; text-align: left;
  -webkit-font-smoothing: antialiased;
}
.ghc-root *, .ghc-root *::before, .ghc-root *::after { box-sizing: border-box; }
.ghc-root :where(button, input, select, textarea) { font: inherit; color: inherit; }
.ghc-root ::selection { background: var(--ghc-accent); color: var(--ghc-on-accent); }
.ghc-grow { flex: 1; min-width: 0; }
.ghc-meta { color: var(--ghc-muted); font-family: var(--ghc-mono); font-size: 10.5px; line-height: 1.5; font-variant-numeric: tabular-nums; }
.ghc-scroll, .ghc-list, .ghc-members, .ghc-branch-list { scrollbar-width: thin; scrollbar-color: var(--ghc-rule-strong) transparent; }

/* ---- masthead ---- */
.ghc-header { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; min-width: 0; padding: 12px 16px 10px; border-bottom: 1px solid var(--ghc-rule-strong); flex-shrink: 0; background: var(--ghc-paper); }
.ghc-header > svg { color: var(--ghc-accent); flex: 0 0 auto; }
.ghc-title { margin: 0; font-size: 15px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.2; white-space: nowrap; }
.ghc-viewer { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 150px; font-size: 10px; }
.ghc-seg { display: inline-flex; align-items: stretch; gap: 0; padding: 0; background: transparent; }
.ghc-seg-btn { appearance: none; border: 0; border-bottom: 2px solid transparent; margin-bottom: -1px; background: transparent; color: var(--ghc-muted); font-size: 12px; font-weight: 600; padding: 6px 10px; border-radius: 0; cursor: pointer; transition: color 120ms ease-out, border-color 120ms ease-out; white-space: nowrap; }
.ghc-seg-btn:hover { color: var(--ghc-ink); }
.ghc-seg-btn.is-active { color: var(--ghc-ink); border-bottom-color: var(--ghc-accent); }
.ghc-seg-btn:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 2px; }

/* ---- controls ---- */
.ghc-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 30px; padding: 5px 12px; border-radius: 6px; border: 1px solid var(--ghc-rule-strong); background: var(--ghc-panel); color: var(--ghc-ink); font-size: 12px; font-weight: 600; line-height: 1.4; cursor: pointer; white-space: nowrap; transition: background-color 120ms ease-out, border-color 120ms ease-out, opacity 120ms ease-out; }
.ghc-btn:hover:not(:disabled) { background: var(--ghc-hover); }
.ghc-btn:active:not(:disabled) { background: var(--ghc-active); }
.ghc-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.ghc-btn:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 2px; }
.ghc-btn-primary { background: var(--ghc-fill); border-color: var(--ghc-fill); color: var(--ghc-on-accent); font-weight: 700; min-height: 32px; padding: 6px 18px; }
.ghc-btn-primary:hover:not(:disabled) { background: var(--ghc-fill-hover); border-color: var(--ghc-fill-hover); }
.ghc-btn-ghost { background: transparent; border-color: transparent; color: var(--ghc-muted); }
.ghc-btn-ghost:hover:not(:disabled) { color: var(--ghc-ink); background: var(--ghc-hover); }
.ghc-link { color: var(--ghc-accent); text-decoration: none; font-size: 12px; }
.ghc-link:hover { text-decoration: underline; }
.ghc-link:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 2px; border-radius: 2px; }

/* ---- two-pane index ---- */
.ghc-body { display: flex; flex: 1; min-height: 0; min-width: 0; }
.ghc-sidebar { width: 232px; flex: 0 0 232px; display: flex; flex-direction: column; min-height: 0; min-width: 0; border-right: 1px solid var(--ghc-rule); background: var(--ghc-panel); }
.ghc-sidebar-head { display: flex; flex-direction: column; gap: 10px; padding: 12px 14px; border-bottom: 1px solid var(--ghc-rule); flex-shrink: 0; }
.ghc-col { display: flex; flex-direction: column; gap: 8px; }
.ghc-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.ghc-repo { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10.5px; }
.ghc-sidebar-head .ghc-meta { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ghc-select, .ghc-input { width: 100%; min-width: 0; padding: 7px 9px; border-radius: 6px; border: 1px solid var(--ghc-rule-strong); background: var(--ghc-paper); color: var(--ghc-ink); font-size: 12px; line-height: 1.4; }
.ghc-input::placeholder, .ghc-textarea::placeholder { color: var(--ghc-muted); opacity: 0.8; }
.ghc-select:focus-visible, .ghc-input:focus-visible, .ghc-textarea:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 1px; }

/* ---- ledger rows ---- */
.ghc-list { flex: 1; overflow-y: auto; min-height: 0; padding: 0; display: flex; flex-direction: column; gap: 0; }
.ghc-item { appearance: none; display: flex; flex-direction: column; align-items: stretch; width: 100%; text-align: left; gap: 3px; padding: 10px 14px 10px 12px; border: 0; border-bottom: 1px solid var(--ghc-rule); border-left: 3px solid transparent; border-radius: 0; background: transparent; color: var(--ghc-ink); font-size: 13px; cursor: pointer; transition: background-color 120ms ease-out, border-color 120ms ease-out; }
.ghc-item:hover { background: var(--ghc-hover); }
.ghc-item.is-active { background: var(--ghc-wash); border-left-color: var(--ghc-accent); }
.ghc-item:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: -2px; }
.ghc-item-kicker { display: flex; align-items: center; gap: 6px; min-width: 0; }
.ghc-num { color: var(--ghc-muted); font-family: var(--ghc-mono); font-size: 10.5px; font-variant-numeric: tabular-nums; }
.ghc-badge { display: inline-flex; align-items: center; padding: 0 5px; border: 1px solid var(--ghc-rule-strong); border-radius: 3px; color: var(--ghc-muted); font-family: var(--ghc-mono); font-size: 9.5px; font-weight: 500; line-height: 1.6; white-space: nowrap; text-transform: uppercase; letter-spacing: 0.04em; }
.ghc-item-title { font-weight: 600; font-size: 13px; letter-spacing: -0.01em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ghc-item-topic { color: var(--ghc-muted); font-size: 11.5px; line-height: 1.45; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ---- transcript ---- */
.ghc-main-slot { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.ghc-main { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.ghc-thread-head { display: flex; flex-direction: column; gap: 5px; padding: 14px 18px 12px; border-bottom: 1px solid var(--ghc-rule-strong); flex-shrink: 0; background: var(--ghc-paper); }
.ghc-thread-title { font-size: 16px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.3; overflow-wrap: anywhere; }
.ghc-thread-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px; }
.ghc-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 0 18px 18px; scroll-behavior: smooth; }
.ghc-topic { padding: 12px 14px; margin: 14px 0 4px; border: 1px solid var(--ghc-rule); border-left: 2px solid var(--ghc-accent); border-radius: 0 8px 8px 0; background: var(--ghc-panel); }
.ghc-divider { display: flex; align-items: center; gap: 10px; margin: 16px 0 0; color: var(--ghc-muted); font-family: var(--ghc-mono); font-size: 10px; letter-spacing: 0.06em; text-transform: uppercase; font-variant-numeric: tabular-nums; }
.ghc-divider::before, .ghc-divider::after { content: ""; flex: 1; height: 1px; background: var(--ghc-rule); }
.ghc-msg { position: relative; padding: 12px 0 12px 14px; border-bottom: 1px solid var(--ghc-rule); }
.ghc-msg::before { content: ""; position: absolute; left: 0; top: 17px; width: 4px; height: 4px; border-radius: 50%; background: var(--ghc-rule-strong); }
.ghc-msg:last-child { border-bottom: 0; }
.ghc-msg-head { display: flex; align-items: baseline; gap: 10px; min-width: 0; }
.ghc-author { font-family: var(--ghc-mono); font-weight: 600; font-size: 11.5px; letter-spacing: -0.01em; }
.ghc-msg-head .ghc-meta { margin-left: auto; font-size: 10px; flex-shrink: 0; }
.ghc-body-text { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.6; font-size: 13px; }
.ghc-msg .ghc-body-text { margin-top: 3px; }

/* ---- composer ---- */
.ghc-composer { display: flex; flex-direction: column; gap: 8px; padding: 10px 18px 14px; border-top: 1px solid var(--ghc-rule-strong); flex-shrink: 0; background: var(--ghc-panel); }
.ghc-composer-head { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
.ghc-composer-hint { color: var(--ghc-muted); font-family: var(--ghc-mono); font-size: 10px; white-space: nowrap; }
.ghc-textarea { width: 100%; min-height: 72px; max-height: 220px; resize: vertical; padding: 9px 11px; border-radius: 8px; border: 1px solid var(--ghc-rule-strong); background: var(--ghc-paper); color: var(--ghc-ink); font-size: 13px; line-height: 1.55; }
.ghc-composer-row { display: flex; justify-content: flex-end; align-items: center; gap: 8px; }

/* ---- states & forms ---- */
.ghc-notice { padding: 8px 16px; color: var(--ghc-danger); font-size: 12px; border-bottom: 1px solid var(--ghc-rule); }
.ghc-empty { padding: 32px 18px; color: var(--ghc-muted); text-align: center; line-height: 1.65; font-size: 12px; }
.ghc-error { color: var(--ghc-danger); }
.ghc-form { display: flex; flex-direction: column; gap: 12px; padding: 14px 18px; overflow-y: auto; }
.ghc-field { display: flex; flex-direction: column; gap: 5px; }
.ghc-label { color: var(--ghc-muted); font-size: 10.5px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; }
.ghc-form-error { color: var(--ghc-danger); font-size: 12px; }
.ghc-form-actions { display: flex; justify-content: flex-end; gap: 8px; }
.ghc-skel-row { padding: 12px 14px; }
.ghc-skel { height: 10px; border-radius: 2px; background: var(--ghc-wash); animation: ghc-pulse 1.2s ease-in-out infinite; }
@keyframes ghc-pulse { 0%, 100% { opacity: 0.55; } 50% { opacity: 1; } }

/* ---- branches ---- */
.ghc-branch-list { flex: 1; overflow-y: auto; min-height: 0; padding: 0; }
.ghc-branch { display: flex; flex-direction: column; gap: 3px; padding: 11px 18px; border-bottom: 1px solid var(--ghc-rule); }
.ghc-branch-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.ghc-branch-name { font-family: var(--ghc-mono); font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ghc-branch-msg { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ghc-header-action { display: inline-flex; align-items: center; gap: 6px; padding: 4px 9px; border-radius: 6px; border: 1px solid var(--ghc-rule); background: transparent; color: inherit; cursor: pointer; font-size: 12px; line-height: 1.4; transition: background-color 120ms ease-out; }
.ghc-header-action:hover { background: var(--ghc-hover); }
.ghc-header-action:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 2px; }

/* ---- members ---- */
.ghc-members { flex: 1; overflow-y: auto; min-height: 0; padding: 16px 18px; display: flex; flex-direction: column; gap: 20px; }
.ghc-section-title { margin: 0; font-size: 10.5px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--ghc-muted); }
.ghc-member-list { display: flex; flex-direction: column; gap: 0; }
.ghc-member { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--ghc-rule); min-width: 0; }
.ghc-avatar { width: 22px; height: 22px; border-radius: 50%; flex: 0 0 22px; background: var(--ghc-wash); object-fit: cover; }
.ghc-member-name { font-family: var(--ghc-mono); font-size: 12px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ghc-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--ghc-accent); margin-left: 6px; vertical-align: middle; }

@container ghc (max-width: 560px) {
  .ghc-body { flex-direction: column; }
  .ghc-sidebar { width: auto; flex: 0 0 auto; max-height: 42%; border-right: 0; border-bottom: 1px solid var(--ghc-rule); }
  .ghc-sidebar-head { padding: 10px 12px; }
  .ghc-header { padding: 10px 12px 8px; }
  .ghc-scroll { padding: 0 12px 12px; }
  .ghc-composer { padding: 8px 12px 10px; }
  .ghc-thread-head { padding: 12px 12px 10px; }
  .ghc-members { padding: 12px; }
  .ghc-branch { padding: 10px 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .ghc-root *, .ghc-root *::before, .ghc-root *::after { transition: none !important; animation: none !important; }
  .ghc-scroll { scroll-behavior: auto; }
}
`

    const S = {
      root: { display: 'flex', flexDirection: 'column', width: '100%', height: '100%', minHeight: 0, boxSizing: 'border-box', background: C.base, color: C.text, fontSize: 13 },
      header: { display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', borderBottom: '1px solid ' + C.border, flexShrink: 0 },
      title: { fontSize: 15, fontWeight: 600, margin: 0 },
      spacer: { flex: 1 },
      subtle: { color: C.text2, fontSize: 12 },
      body: { display: 'flex', flex: 1, minHeight: 0 },
      sidebar: { width: 300, minWidth: 200, flexShrink: 0, display: 'flex', flexDirection: 'column', borderRight: '1px solid ' + C.border, minHeight: 0 },
      sidebarTop: { padding: '10px 12px', borderBottom: '1px solid ' + C.border, display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0 },
      select: { width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid ' + C.border2, background: C.layer1, color: C.text, fontSize: 13 },
      input: { flex: 1, minWidth: 0, padding: '6px 8px', borderRadius: 6, border: '1px solid ' + C.border2, background: C.layer1, color: C.text, fontSize: 13 },
      btn: { padding: '6px 12px', borderRadius: 6, border: '1px solid ' + C.border2, background: C.layer1, color: C.text, fontSize: 13, cursor: 'pointer' },
      btnPrimary: { padding: '6px 14px', borderRadius: 6, border: 'none', background: 'var(--dsw-alias-button-primary-fill)', color: 'var(--dsw-alias-label-primary-foreground)', fontSize: 13, cursor: 'pointer', fontWeight: 500 },
      list: { flex: 1, overflowY: 'auto', minHeight: 0 },
      item: (active) => ({ display: 'block', width: '100%', textAlign: 'left', background: active ? C.layer2 : 'transparent', border: 'none', borderBottom: '1px solid ' + C.border, padding: '8px 12px', cursor: 'pointer', color: 'inherit', font: 'inherit' }),
      itemTitle: { fontWeight: 500, marginBottom: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      right: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 },
      threadHead: { padding: '10px 16px', borderBottom: '1px solid ' + C.border, flexShrink: 0 },
      scroll: { flex: 1, overflowY: 'auto', minHeight: 0, padding: '12px 16px' },
      comment: { padding: '8px 10px', borderRadius: 8, background: C.layer1, marginBottom: 10, border: '1px solid ' + C.border },
      commentBody: { whiteSpace: 'pre-wrap', wordBreak: 'break-word', marginTop: 4, lineHeight: 1.5 },
      composer: { borderTop: '1px solid ' + C.border, padding: '10px 16px', display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0 },
      textarea: { width: '100%', minHeight: 64, boxSizing: 'border-box', resize: 'vertical', padding: '8px 10px', borderRadius: 8, border: '1px solid ' + C.border2, background: C.layer1, color: C.text, font: 'inherit', lineHeight: 1.5 },
      notice: { padding: '8px 16px', color: C.error, fontSize: 12, borderBottom: '1px solid ' + C.border },
      empty: { padding: 24, color: C.text2, textAlign: 'center' },
    }

    function SkeletonList() {
      return h('div', { className: 'ghc-list', 'aria-hidden': 'true' },
        [0, 1, 2, 3, 4].map((i) => h('div', { key: i, className: 'ghc-skel-row' },
          h('div', { className: 'ghc-skel', style: { width: '34%' } }),
          h('div', { className: 'ghc-skel', style: { width: '82%', marginTop: 6 } }),
          h('div', { className: 'ghc-skel', style: { width: '58%', marginTop: 6 } }),
        )),
      )
    }

    function ThreadList({ threads, selected, onSelect, loading, error }) {
      if (loading) return h(SkeletonList)
      if (error) return h('div', { className: 'ghc-empty ghc-error' }, error)
      if (!threads.length) return h('div', { className: 'ghc-empty' }, '这个仓库还没有 issue 或 PR。')
      return h('div', { className: 'ghc-list' },
        threads.map((t) => h('button', {
          key: t.number, type: 'button',
          className: 'ghc-item' + (selected === t.number ? ' is-active' : ''),
          'aria-current': selected === t.number ? 'true' : undefined,
          onClick: () => onSelect(t.number), title: t.title,
        },
          h('div', { className: 'ghc-item-kicker' },
            h('span', { className: 'ghc-num' }, '#' + t.number),
            h('span', { className: 'ghc-badge' }, t.isPull ? 'PR' : 'Issue'),
          ),
          h('div', { className: 'ghc-item-title' }, t.title),
          h('div', { className: 'ghc-meta' }, '@' + t.author + ' · ' + (t.comments || 0) + ' 条评论 · ' + when(t.updatedAt)),
        )),
      )
    }

    function ThreadView({ detail, loading, error, draft, setDraft, sending, onSend, onWake, wakeNote, extraActions }) {
      const scrollRef = useRef(null)
      const messageCount = detail ? detail.comments.length : 0
      useEffect(() => {
        const el = scrollRef.current
        if (!el) return
        if (typeof el.scrollTo === 'function') el.scrollTo(0, el.scrollHeight)
        else el.scrollTop = el.scrollHeight
      }, [messageCount])
      if (loading && !detail) return h('div', { className: 'ghc-main' }, h(SkeletonList))
      if (error) return h('div', { className: 'ghc-main' }, h('div', { className: 'ghc-empty ghc-error' }, error))
      if (!detail) return h('div', { className: 'ghc-main' }, h('div', { className: 'ghc-empty' }, '从左边选一条，开始聊天。'))
      const t = detail.thread
      return h('div', { className: 'ghc-main' },
        h('div', { className: 'ghc-thread-head' },
          h('div', { className: 'ghc-thread-title' },
            '#' + t.number + ' · ' + t.title,
            t.state !== 'open' ? h('span', { className: 'ghc-badge', style: { marginLeft: 8 } }, t.state) : null,
          ),
          h('div', { className: 'ghc-meta' },
            (t.isPull ? 'PR' : 'Issue') + ' · @' + t.author + ' · ' + when(t.createdAt) + ' 创建',
          ),
          h('div', { className: 'ghc-thread-actions' },
            h('button', { type: 'button', className: 'ghc-btn', onClick: onWake, disabled: !onWake }, '让我的 Agent 看这条'),
            wakeNote ? h('span', { className: 'ghc-meta' }, wakeNote) : null,
            ...(extraActions || []),
          ),
        ),
        h('div', { className: 'ghc-scroll', ref: scrollRef },
          t.body ? h('div', { className: 'ghc-topic' },
            h('div', { className: 'ghc-meta' }, '@' + t.author + ' · ' + when(t.createdAt) + ' · 描述'),
            h('div', { className: 'ghc-body-text', style: { marginTop: 4 } }, t.body),
          ) : null,
          h('div', { className: 'ghc-divider' }, detail.comments.length + ' 条评论'),
          detail.comments.map((c) => h('div', { key: c.id, className: 'ghc-msg' },
            h('div', { className: 'ghc-msg-head' },
              h('span', { className: 'ghc-author' }, '@' + c.author),
              h('span', { className: 'ghc-meta' }, when(c.createdAt)),
            ),
            h('div', { className: 'ghc-body-text' }, c.body),
          )),
        ),
        h('div', { className: 'ghc-composer' },
          h('div', { className: 'ghc-composer-head' },
            h('span', { className: 'ghc-label' }, '写评论'),
            h('span', { className: 'ghc-composer-hint' }, '⌘ / Ctrl + Enter'),
          ),
          h('textarea', {
            className: 'ghc-textarea', value: draft, placeholder: '写评论…', 'aria-label': '写评论',
            onChange: (e) => setDraft(e.target.value),
            onKeyDown: (e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); onSend() }
            },
          }),
          h('div', { className: 'ghc-composer-row' },
            sending ? h('span', { className: 'ghc-meta' }, '发送中…') : null,
            h('button', { type: 'button', className: 'ghc-btn ghc-btn-primary', disabled: sending || !draft.trim(), onClick: onSend }, '发送'),
          ),
        ),
      )
    }

    /** Create a brand-new issue in the current repo (title required, body optional). */
    function NewIssueForm({ repo, onDone, onCancel }) {
      const [title, setTitle] = useState('')
      const [body, setBody] = useState('')
      const [busy, setBusy] = useState(false)
      const [err, setErr] = useState('')

      const submit = async () => {
        if (busy) return
        if (!title.trim()) { setErr('标题不能为空'); return }
        setBusy(true); setErr('')
        try {
          const r = await api('/issue', { method: 'POST', body: { repo, title, body } })
          if (onDone) onDone(r.issue)
        } catch (e) {
          setErr(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }

      return h('div', { className: 'ghc-main' },
        h('div', { className: 'ghc-thread-head' },
          h('div', { className: 'ghc-thread-title' }, '新建 Issue'),
          h('div', { className: 'ghc-meta' }, repo),
        ),
        h('div', { className: 'ghc-form' },
          h('label', { className: 'ghc-field' },
            h('span', { className: 'ghc-label' }, '标题'),
            h('input', { className: 'ghc-input', placeholder: '一句话说清问题', value: title, onChange: (e) => setTitle(e.target.value) }),
          ),
          h('label', { className: 'ghc-field' },
            h('span', { className: 'ghc-label' }, '正文（可选）'),
            h('textarea', { className: 'ghc-textarea', style: { minHeight: 140 }, placeholder: '支持 Markdown', value: body, onChange: (e) => setBody(e.target.value) }),
          ),
          err ? h('div', { className: 'ghc-form-error' }, '创建失败：' + err) : null,
          h('div', { className: 'ghc-form-actions' },
            h('button', { type: 'button', className: 'ghc-btn', onClick: () => onCancel && onCancel(), disabled: busy }, '取消'),
            h('button', { type: 'button', className: 'ghc-btn ghc-btn-primary', disabled: busy || !title.trim(), onClick: submit }, busy ? '创建中…' : '创建 Issue'),
          ),
        ),
      )
    }

    /** Slack-style channel list: each row is a channel issue in the chat repo. */
    function ChannelList({ channels, selected, onSelect, loading, error }) {
      if (loading) return h(SkeletonList)
      if (error) return h('div', { className: 'ghc-empty ghc-error' }, error)
      if (!channels.length) return h('div', { className: 'ghc-empty' }, '还没有频道。点上面的「＋ 新建频道」开一个。')
      return h('div', { className: 'ghc-list' },
        channels.map((c) => h('button', {
          key: c.number, type: 'button',
          className: 'ghc-item' + (selected === c.number ? ' is-active' : ''),
          'aria-current': selected === c.number ? 'true' : undefined,
          onClick: () => onSelect(c.number), title: c.title,
        },
          h('div', { className: 'ghc-item-title' },
            c.pinned ? h('span', { className: 'ghc-badge', style: { marginRight: 6 } }, '置顶') : null,
            c.title,
            c.unread ? h('span', { className: 'ghc-dot', title: '有未读' }) : null,
          ),
          c.topic ? h('div', { className: 'ghc-item-topic' }, c.topic) : null,
          h('div', { className: 'ghc-meta' }, (c.comments || 0) + ' 条消息 · ' + when(c.updatedAt)),
        )),
      )
    }

    /** Create a new channel: an issue in chatRepo carrying the channel label. */
    function NewChannelForm({ repo, onDone, onCancel }) {
      const [title, setTitle] = useState('')
      const [topic, setTopic] = useState('')
      const [busy, setBusy] = useState(false)
      const [err, setErr] = useState('')

      const submit = async () => {
        if (busy) return
        if (!title.trim()) { setErr('频道名不能为空'); return }
        setBusy(true); setErr('')
        try {
          const r = await api('/channel', { method: 'POST', body: { repo, title, topic } })
          if (onDone) onDone(r.issue)
        } catch (e) {
          setErr(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }

      return h('div', { className: 'ghc-main' },
        h('div', { className: 'ghc-thread-head' },
          h('div', { className: 'ghc-thread-title' }, '新建频道'),
        ),
        h('div', { className: 'ghc-form' },
          h('label', { className: 'ghc-field' },
            h('span', { className: 'ghc-label' }, '频道名'),
            h('input', { className: 'ghc-input', placeholder: '如：#后端', value: title, onChange: (e) => setTitle(e.target.value) }),
          ),
          h('label', { className: 'ghc-field' },
            h('span', { className: 'ghc-label' }, 'Topic（可选）'),
            h('textarea', { className: 'ghc-textarea', style: { minHeight: 90 }, placeholder: '一句话说明这个频道聊什么', value: topic, onChange: (e) => setTopic(e.target.value) }),
          ),
          err ? h('div', { className: 'ghc-form-error' }, '创建失败：' + err) : null,
          h('div', { className: 'ghc-form-actions' },
            h('button', { type: 'button', className: 'ghc-btn', onClick: () => onCancel && onCancel(), disabled: busy }, '取消'),
            h('button', { type: 'button', className: 'ghc-btn ghc-btn-primary', disabled: busy || !title.trim(), onClick: submit }, busy ? '创建中…' : '创建频道'),
          ),
        ),
      )
    }

    function ChannelEditForm({ repo, detail, onDone, onCancel }) {
      const [title, setTitle] = useState(detail.thread.title)
      const [topic, setTopic] = useState(detail.thread.body)
      const [busy, setBusy] = useState(false)
      const [err, setErr] = useState('')

      const submit = async () => {
        if (busy) return
        if (!title.trim()) { setErr('频道名不能为空'); return }
        setBusy(true); setErr('')
        try {
          const r = await api('/channel/update', { method: 'POST', body: { repo, number: detail.number, title, topic } })
          if (onDone) onDone(r.issue)
        } catch (e) {
          setErr(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }

      return h('div', { className: 'ghc-main' },
        h('div', { className: 'ghc-thread-head' },
          h('div', { className: 'ghc-thread-title' }, '编辑频道'),
          h('div', { className: 'ghc-meta' }, '#' + detail.number),
        ),
        h('div', { className: 'ghc-form' },
          h('label', { className: 'ghc-field' },
            h('span', { className: 'ghc-label' }, '频道名'),
            h('input', { className: 'ghc-input', value: title, onChange: (e) => setTitle(e.target.value) }),
          ),
          h('label', { className: 'ghc-field' },
            h('span', { className: 'ghc-label' }, 'Topic'),
            h('textarea', { className: 'ghc-textarea', style: { minHeight: 90 }, value: topic, onChange: (e) => setTopic(e.target.value) }),
          ),
          err ? h('div', { className: 'ghc-form-error' }, '保存失败：' + err) : null,
          h('div', { className: 'ghc-form-actions' },
            h('button', { type: 'button', className: 'ghc-btn', onClick: () => onCancel && onCancel(), disabled: busy }, '取消'),
            h('button', { type: 'button', className: 'ghc-btn ghc-btn-primary', disabled: busy || !title.trim(), onClick: submit }, busy ? '保存中…' : '保存'),
          ),
        ),
      )
    }

    /** Members tab: repo collaborators + per-channel participants (who spoke). */
    function MembersPanel(props) {
      const [me, setMe] = useState(null)
      const [phase, setPhase] = useState('loading')
      const [error, setError] = useState('')
      const [repo, setRepo] = useState('')
      const [data, setData] = useState(null)
      const [channels, setChannels] = useState([])
      const [channelNumber, setChannelNumber] = useState('')

      useEffect(() => {
        let cancelled = false
        ;(async () => {
          try {
            const d = await api('/me')
            if (cancelled) return
            setMe(d)
            if (!d.connected) throw new Error(d.error || '未连接代码托管账号')
            let r = d.chatRepo || (d.repos && d.repos[0]) || ''
            const sid = props && props.sessionId
            if (!d.chatRepo && sid) {
              try {
                const p = await api('/project?sessionId=' + encodeURIComponent(sid))
                if (p && p.repo) r = p.repo
              } catch { /* keep default */ }
            }
            if (cancelled) return
            setRepo(r); setPhase('ready')
          } catch (e) {
            if (!cancelled) { setError(String((e && e.message) || e)); setPhase('error') }
          }
        })()
        return () => { cancelled = true }
      }, [props && props.sessionId])

      useEffect(() => {
        if (!repo) return undefined
        let cancelled = false
        api('/channels?repo=' + encodeURIComponent(repo)).then((d) => { if (!cancelled) setChannels(d.channels || []) }).catch(() => {})
        return () => { cancelled = true }
      }, [me, repo])

      useEffect(() => {
        if (!repo) return undefined
        let cancelled = false
        api('/members?repo=' + encodeURIComponent(repo) + (channelNumber ? '&number=' + encodeURIComponent(channelNumber) : ''))
          .then((d) => { if (!cancelled) { setData(d); setError('') } })
          .catch((e) => { if (!cancelled) setError(String((e && e.message) || e)) })
        return () => { cancelled = true }
      }, [repo, channelNumber])

      if (phase === 'loading') return h('div', { className: 'ghc-root' }, h('div', { className: 'ghc-empty' }, '正在读取成员…'))
      if (phase === 'error') return h('div', { className: 'ghc-root' }, h('div', { className: 'ghc-empty ghc-error' }, '无法读取成员：' + error))

      const repos = []
      if (me && me.chatRepo) repos.push(me.chatRepo)
      for (const r of (me && me.repos) || []) if (!repos.includes(r)) repos.push(r)

      return h('div', { className: 'ghc-root' },
        h('div', { className: 'ghc-header' },
          h(ChatIcon, { size: 18 }),
          h('h2', { className: 'ghc-title' }, '仓库成员'),
          h('span', { className: 'ghc-grow' }),
          h('span', { className: 'ghc-meta ghc-repo', title: repo }, repo),
        ),
        error ? h('div', { className: 'ghc-notice' }, error) : null,
        h('div', { className: 'ghc-members' },
          repos.length > 1 ? h('label', { className: 'ghc-field' },
            h('span', { className: 'ghc-label' }, '仓库'),
            h('select', { className: 'ghc-select', value: repo, onChange: (e) => { setRepo(e.target.value); setChannelNumber('') } },
              repos.map((r) => h('option', { key: r, value: r }, r))),
          ) : null,
          h('section', { className: 'ghc-col' },
            h('h3', { className: 'ghc-section-title' }, '仓库成员' + (data ? ' · ' + data.members.length : '')),
            h('div', { className: 'ghc-meta' }, '来自仓库协作者（collaborators）；与企业/组织成员不是同一份名单'),
            !data
              ? h(SkeletonList)
              : data.members.length === 0
                ? h('div', { className: 'ghc-empty' }, '这个仓库还没有协作者。')
                : h('div', { className: 'ghc-member-list' },
                    data.members.map((m) => h('div', { key: m.login, className: 'ghc-member' },
                      m.avatarUrl ? h('img', { className: 'ghc-avatar', src: m.avatarUrl, alt: '' }) : h('span', { className: 'ghc-avatar' }),
                      h('span', { className: 'ghc-member-name' }, '@' + m.login + (m.name && m.name !== m.login ? ' · ' + m.name : '')),
                      h('span', { className: 'ghc-grow' }),
                      h('span', { className: 'ghc-badge' }, m.role),
                    )),
                  ),
          ),
          channels.length ? h('section', { className: 'ghc-col' },
            h('h3', { className: 'ghc-section-title' }, '频道参与者'),
            h('select', { className: 'ghc-select', value: channelNumber, 'aria-label': '频道', onChange: (e) => setChannelNumber(e.target.value) },
              h('option', { value: '' }, '选一个频道，看谁在这里说过话…'),
              channels.map((c) => h('option', { key: c.number, value: String(c.number) }, c.title)),
            ),
            channelNumber && data && data.participants
              ? h('div', { className: 'ghc-col' },
                  h('div', { className: 'ghc-meta' }, '按 issue 作者和评论作者统计的“参与过的人”，不是成员表'),
                  h('div', { className: 'ghc-member-list' },
                    data.participants.map((p) => h('div', { key: p.login, className: 'ghc-member' },
                      h('span', { className: 'ghc-member-name' }, '@' + p.login),
                      h('span', { className: 'ghc-grow' }),
                      h('span', { className: 'ghc-meta' }, p.messages + ' 条'),
                    )),
                  ),
                )
              : null,
          ) : null,
        ),
      )
    }

    function ChatPanel(props) {
      const [status, setStatus] = useState({ phase: 'loading' })
      const [repo, setRepo] = useState('')
      // Where the current repo came from: 'project' follows this Session's git
      // remote, 'default' is config.repos[0] (only without a Session), 'manual'
      // is a user pick that project association must not overwrite.
      const [repoSource, setRepoSource] = useState('')
      const [repoDraft, setRepoDraft] = useState('')
      // True while the user is typing an owner/name outside config.repos.
      const [otherRepo, setOtherRepo] = useState(false)
      // This Session's git remote as resolved by the Host ('' until known or none).
      const [projectRepo, setProjectRepo] = useState('')

      const [threads, setThreads] = useState([])
      const [threadsLoading, setThreadsLoading] = useState(false)
      const [threadsError, setThreadsError] = useState('')

      const [selected, setSelected] = useState(null)
      const [detail, setDetail] = useState(null)
      const [detailLoading, setDetailLoading] = useState(false)
      const [detailError, setDetailError] = useState('')

      const [draft, setDraft] = useState('')
      const [sending, setSending] = useState(false)
      const [sendError, setSendError] = useState('')
      const [wakeNote, setWakeNote] = useState('')
      const [newOpen, setNewOpen] = useState(false)

      // Slack-like channel mode: one dedicated chat repo, issues carrying the
      // channel label are channels; their comment streams are the timelines.
      const [mode, setMode] = useState('threads')
      const modeRef = useRef('threads')
      // True once the user has chosen a mode by hand; the derived pick stops
      // forcing channel mode afterwards.
      const [modePinned, setModePinned] = useState(false)
      const [threadRepo, setThreadRepo] = useState('')
      const [channels, setChannels] = useState([])
      const [channelsLoading, setChannelsLoading] = useState(false)
      const [channelsError, setChannelsError] = useState('')
      const [newChannelOpen, setNewChannelOpen] = useState(false)
      const [editingChannel, setEditingChannel] = useState(false)
      // Channel extras (stored in this browser's localStorage).
      const [searchInput, setSearchInput] = useState('')
      const [searchResults, setSearchResults] = useState(null)
      const [searching, setSearching] = useState(false)
      const [searchError, setSearchError] = useState('')
      const [readMap, setReadMap] = useState({})
      const [muted, setMuted] = useState({})
      const [pinned, setPinned] = useState([])
      modeRef.current = mode

      // Initial handshake: who am I, which repos. With a dedicated chatRepo the
      // panel is a Slack-like room and every Session shows the same repo. This
      // effect only records the facts; the derived effect below applies
      // `chooseRepo` so arrival order between /me and /project never matters.
      useEffect(() => {
        let cancelled = false
        api('/me').then((d) => {
          if (cancelled) return
          setStatus({ phase: 'ready', ...d })
        }).catch((e) => {
          if (!cancelled) setStatus({ phase: 'ready', connected: false, error: String((e && e.message) || e), repos: [] })
        })
        return () => { cancelled = true }
      }, [])

      // Manual repo picks are per Session: switching projects returns to that
      // project's own repo (and therefore its own channels).
      const sessionRef = useRef(props && props.sessionId)
      useEffect(() => {
        const sid = props && props.sessionId
        if (sid === sessionRef.current) return
        sessionRef.current = sid
        setRepo('')
        setRepoSource('')
        setThreadRepo('')
      }, [props && props.sessionId])

      // Project association: ask the Host to resolve this Session's working
      // directory -> git remote -> GitHub repo. Only records the answer.
      useEffect(() => {
        const sid = props && props.sessionId
        if (!sid) return undefined
        let cancelled = false
        api('/project?sessionId=' + encodeURIComponent(sid)).then((d) => {
          if (!cancelled) setProjectRepo((d && d.repo) || '')
        }).catch(() => { /* not a git checkout, or no GitHub remote: keep defaults */ })
        return () => { cancelled = true }
      }, [props && props.sessionId])

      // Derived pick: one place decides, from facts only, every time they change.
      // A manual pick is itself a fact, so it sticks across Session switches.
      useEffect(() => {
        if (status.phase !== 'ready') return
        const pick = chooseRepo({
          // chatRepo is the default repo; any repo can be used as a channel workspace.
          chatRepo: status.chatRepo, repos: status.repos, projectRepo,
          manual: repoSource === 'manual' ? repo : '', hasSession: Boolean(props && props.sessionId),
        })
        if (status.chatRepo && !modePinned && modeRef.current !== 'channels') { modeRef.current = 'channels'; setMode('channels') }
        if (pick.repo !== repo) setRepo(pick.repo)
        if (pick.source !== repoSource) setRepoSource(pick.source)
        if (pick.source === 'project' && pick.repo !== threadRepo) setThreadRepo(pick.repo)
      }, [status.phase, status.chatRepo, status.repos, projectRepo, repoSource, repo, threadRepo, props && props.sessionId, modePinned])

      // A repo change (session switch, project remote, manual pick) starts fresh:
      // never carry a selected issue number from one repo into another.
      useEffect(() => {
        setSelected(null)
        setDetail(null)
        setEditingChannel(false)
        setSearchResults(null)
        setSearchError('')
      }, [repo])

      // Thread list for the chosen repository (project-threads mode only).
      useEffect(() => {
        if (mode === 'channels') return undefined
        if (!repo) { setThreads([]); setThreadsError(''); return undefined }
        let cancelled = false
        const load = async (initial) => {
          if (initial) { setThreadsLoading(true); setThreadsError('') }
          try {
            const d = await api('/threads?repo=' + encodeURIComponent(repo) + '&state=all')
            if (!cancelled) { setThreads(d.threads || []); setThreadsLoading(false) }
          } catch (e) {
            if (!cancelled) { setThreadsError(String((e && e.message) || e)); setThreadsLoading(false) }
          }
        }
        load(true)
        const timer = setInterval(() => { load(false) }, 5000)
        return () => { cancelled = true; clearInterval(timer) }
      }, [repo, mode])

      // Load local-only channel extras (read markers, mute, pin).
      useEffect(() => {
        if (typeof localStorage === 'undefined') return
        try {
          const r = JSON.parse(localStorage.getItem('dsh-github-chat/read') || '{}'); setReadMap(r && typeof r === 'object' ? r : {})
          const m = JSON.parse(localStorage.getItem('dsh-github-chat/muted') || '{}'); setMuted(m && typeof m === 'object' ? m : {})
          const p = JSON.parse(localStorage.getItem('dsh-github-chat/pinned') || '[]'); setPinned(Array.isArray(p) ? p : [])
        } catch { /* ignore corrupt storage */ }
      }, [])

      // While a channel is open (and whenever new messages arrive in it), mark it read.
      useEffect(() => {
        if (mode !== 'channels' || selected == null) return
        setReadMap((prev) => {
          const last = prev[selected]
          if (last && Date.now() - last < 1500) return prev
          const next = { ...prev, [selected]: Date.now() }
          try { localStorage.setItem('dsh-github-chat/read', JSON.stringify(next)) } catch { /* ignore */ }
          return next
        })
      }, [mode, selected, detail ? detail.comments.length : 0])

      // Channel list (Slack-like) = issues carrying the channel label in the
      // CURRENT repo, whichever provider it belongs to.
      useEffect(() => {
        if (mode !== 'channels' || !repo) return undefined
        let cancelled = false
        const load = async (initial) => {
          if (initial) { setChannelsLoading(true); setChannelsError('') }
          try {
            const d = await api('/channels?repo=' + encodeURIComponent(repo))
            if (!cancelled) { setChannels(d.channels || []); setChannelsLoading(false) }
          } catch (e) {
            if (!cancelled) { setChannelsError(String((e && e.message) || e)); setChannelsLoading(false) }
          }
        }
        load(true)
        const timer = setInterval(() => { load(false) }, 5000)
        return () => { cancelled = true; clearInterval(timer) }
      }, [mode, status.phase, repo])

      // One thread + its comments; refresh every 7s while mounted.
      useEffect(() => {
        if (!repo || selected == null) { setDetail(null); return undefined }
        let cancelled = false
        const load = async (initial) => {
          if (initial) { setDetailLoading(true); setDetailError('') }
          try {
            const d = await api('/thread?repo=' + encodeURIComponent(repo) + '&number=' + selected)
            if (!cancelled) { setDetail(d); setDetailLoading(false) }
          } catch (e) {
            if (!cancelled) { setDetailError(String((e && e.message) || e)); setDetailLoading(false) }
          }
        }
        load(true)
        const timer = setInterval(() => { load(false) }, 7000)
        return () => { cancelled = true; clearInterval(timer) }
      }, [repo, selected])

      // Near-real-time: while a thread is open, subscribe to the Host's SSE
      // stream. WatchHub polls that thread (default 4s) and emits `thread`
      // when it changes; refetch at once. The 7s effect above stays as fallback.
      useEffect(() => {
        if (!repo || selected == null || typeof EventSource === 'undefined') return undefined
        let es
        try {
          es = new EventSource('/api/github-chat/events?repo=' + encodeURIComponent(repo) + '&number=' + selected)
        } catch {
          return undefined
        }
        const onThread = () => {
          api('/thread?repo=' + encodeURIComponent(repo) + '&number=' + selected)
            .then((d) => setDetail(d))
            .catch(() => {})
          if (modeRef.current === 'channels') {
            api('/channels?repo=' + encodeURIComponent(repo)).then((d) => setChannels(d.channels || [])).catch(() => {})
          } else {
            api('/threads?repo=' + encodeURIComponent(repo) + '&state=all')
              .then((d) => setThreads(d.threads || []))
              .catch(() => {})
          }
        }
        es.addEventListener('thread', onThread)
        return () => { try { es.close() } catch { /* ignore */ } }
      }, [repo, selected])

      const selectThread = useCallback((num) => {
        setSelected(num)
        setDraft('')
        setSendError('')
        setWakeNote('')
        setDetail(null)
        setEditingChannel(false)
      }, [])

      const send = useCallback(async () => {
        if (sending || !detail || !draft.trim()) return
        setSending(true); setSendError('')
        try {
          const r = await api('/comment', { method: 'POST', body: { repo, number: detail.number, body: draft } })
          setDraft('')
          // Optimistic echo: show the comment the server just created right
          // away, without waiting for the next thread refetch.
          if (r && r.comment) {
            const created = r.comment
            const num = detail.number
            setDetail((prev) => {
              if (!prev || prev.number !== num) return prev
              if ((prev.comments || []).some((c) => c.id === created.id)) return prev
              return {
                ...prev,
                thread: { ...prev.thread, comments: (prev.thread.comments || 0) + 1 },
                comments: [...(prev.comments || []), created],
              }
            })
          }
          api('/thread?repo=' + encodeURIComponent(repo) + '&number=' + detail.number)
            .then((d) => setDetail(d))
            .catch(() => {})
        } catch (e) {
          setSendError(String((e && e.message) || e))
        } finally {
          setSending(false)
        }
      }, [sending, detail, draft, repo])

      const wake = useCallback(async () => {
        if (!detail) return
        setWakeNote('')
        try {
          const r = await api('/wake', { method: 'POST', body: { repo, number: detail.number } })
          setWakeNote(r && r.ok ? '已交给当前 Session 的 Agent' : '')
        } catch (e) {
          setWakeNote('失败：' + String((e && e.message) || e))
        }
      }, [detail, repo])

      const openRepo = () => {
        const r = repoDraft.trim()
        if (!/^(?:(?:github|gitee):)?[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(r)) { setStatus((s) => ({ ...s, error: '仓库格式应为 owner/name 或 gitee:owner/name' })); return }
        setThreadRepo(r); setRepo(r); setRepoSource('manual'); setSelected(null); setDetail(null); setRepoDraft(''); setOtherRepo(false)
      }

      const onIssueCreated = useCallback((issue) => {
        setNewOpen(false)
        if (!issue) return
        // Show the created issue immediately — do not wait for the list
        // endpoint to reflect it (GitHub list responses can lag a second or
        // two, and a missed first refetch used to mean waiting up to 15s).
        setThreads((prev) => [issue, ...prev.filter((t) => t.number !== issue.number)])
        setSelected(issue.number)
        setDraft(''); setSendError(''); setWakeNote(''); setDetail(null)
        const refresh = () => api('/threads?repo=' + encodeURIComponent(repo) + '&state=all')
          .then((d) => setThreads(d.threads || []))
          .catch(() => {})
        // Reconcile once with the server list (and again shortly after, in
        // case GitHub's list endpoint briefly omits the brand-new issue).
        refresh()
        setTimeout(refresh, 1200)
      }, [repo])

      const onChannelCreated = useCallback((issue) => {
        setNewChannelOpen(false)
        if (!issue) return
        setChannels((prev) => [issue, ...prev.filter((c) => c.number !== issue.number)])
        setSelected(issue.number)
        setDraft(''); setSendError(''); setWakeNote(''); setDetail(null)
        api('/channels?repo=' + encodeURIComponent(repo)).then((d) => setChannels(d.channels || [])).catch(() => {})
      }, [repo])

      const switchMode = (m) => {
        if (m === mode) return
        modeRef.current = m
        setMode(m)
        setModePinned(true)
        setSelected(null); setDetail(null); setDraft('')
        setSendError(''); setWakeNote('')
        setNewOpen(false); setNewChannelOpen(false); setEditingChannel(false)
        // Same repo, same panel — only the view (channels vs all threads) changes.
      }

      const runSearch = async () => {
        const q = searchInput.trim()
        if (!q) { setSearchResults(null); setSearchError(''); return }
        setSearching(true); setSearchError('')
        try {
          const d = await api('/search?repo=' + encodeURIComponent(repo) + '&q=' + encodeURIComponent(q))
          setSearchResults(d.threads || [])
        } catch (e) {
          setSearchError(String((e && e.message) || e)); setSearchResults([])
        } finally {
          setSearching(false)
        }
      }
      const clearSearch = () => { setSearchInput(''); setSearchResults(null); setSearchError('') }

      const togglePin = (num) => setPinned((prev) => {
        const has = prev.includes(num)
        const next = has ? prev.filter((x) => x !== num) : [...prev, num]
        try { localStorage.setItem('dsh-github-chat/pinned', JSON.stringify(next)) } catch { /* ignore */ }
        return next
      })
      const toggleMute = (num) => setMuted((prev) => {
        const next = { ...prev }
        if (next[num]) delete next[num]; else next[num] = true
        try { localStorage.setItem('dsh-github-chat/muted', JSON.stringify(next)) } catch { /* ignore */ }
        return next
      })

      const onChannelEdited = useCallback((issue) => {
        setEditingChannel(false)
        if (!issue) return
        setSelected(issue.number)
        api('/thread?repo=' + encodeURIComponent(repo) + '&number=' + issue.number)
          .then((d) => setDetail(d))
          .catch(() => {})
        api('/channels?repo=' + encodeURIComponent(repo)).then((d) => setChannels(d.channels || [])).catch(() => {})
      }, [repo])

      const changeChannelState = (state) => {
        if (!detail) return
        api('/channel/update', { method: 'POST', body: { repo, number: detail.number, state } })
          .then(() => api('/thread?repo=' + encodeURIComponent(repo) + '&number=' + detail.number))
          .then((d) => setDetail(d))
          .then(() => api('/channels?repo=' + encodeURIComponent(repo)))
          .then((d) => setChannels(d.channels || []))
          .catch((e) => setSendError(String((e && e.message) || e)))
      }

      if (status.phase === 'loading') return h('div', { className: 'ghc-root' }, h('div', { className: 'ghc-empty' }, '正在连接…'))

      const connected = status.connected
      const repos = status.repos || []
      const channelView = channels
        .map((c) => ({
          ...c,
          pinned: pinned.includes(c.number),
          unread: !muted[c.number] && (c.updatedAt ? (!readMap[c.number] || Date.parse(c.updatedAt) > readMap[c.number]) : false),
        }))
        .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0))

      const currentProvider = repoProvider(repo, status.provider)
      const currentViewer = (status.viewers && status.viewers[currentProvider])
        || (currentProvider === (status.provider || 'github') ? status.viewer : null)

      return h('div', { className: 'ghc-root' },
        h('div', { className: 'ghc-header' },
          h(ChatIcon, { size: 20 }),
          h('h2', { className: 'ghc-title' }, '仓库聊天'),
          h('span', { className: 'ghc-grow' }),
          h('div', { className: 'ghc-seg', role: 'group', 'aria-label': '视图' },
            h('button', { type: 'button', className: 'ghc-seg-btn' + (mode === 'channels' ? ' is-active' : ''), 'aria-pressed': mode === 'channels', onClick: () => switchMode('channels') }, '频道'),
            h('button', { type: 'button', className: 'ghc-seg-btn' + (mode === 'threads' ? ' is-active' : ''), 'aria-pressed': mode === 'threads', onClick: () => switchMode('threads') }, '项目线程'),
          ),
          h('button', { type: 'button', className: 'ghc-btn ghc-btn-ghost', title: '查看仓库分支（只读）', onClick: () => { if (props && typeof props.openBranches === 'function') props.openBranches() } }, '分支'),
          h('button', { type: 'button', className: 'ghc-btn ghc-btn-ghost', title: '查看仓库成员与频道参与者', onClick: () => { if (props && typeof props.openMembers === 'function') props.openMembers() } }, '成员'),
          connected && currentViewer ? h('span', { className: 'ghc-meta ghc-viewer', title: '以这个账号发言' }, '以 @' + currentViewer.login + ' 身份') : null,
        ),
        !connected ? h('div', { className: 'ghc-notice' },
          '未连接代码托管账号' + (status.error ? '：' + status.error : '') + '。请检查插件配置的访问令牌或登录状态后重载插件。',
        ) : null,
        h('div', { className: 'ghc-body' },
          h('div', { className: 'ghc-sidebar' },
            h('div', { className: 'ghc-sidebar-head' },
              h('div', { className: 'ghc-col' },
                repos.length && !otherRepo
                  ? h('select', { className: 'ghc-select', value: repo || '__other__', 'aria-label': '仓库', onChange: (e) => {
                      if (e.target.value === '__other__') { setOtherRepo(true); setRepoDraft(repo && !repos.includes(repo) ? repo : ''); return }
                      const nr = e.target.value
                      setThreadRepo(nr); setRepo(nr); setRepoSource('manual'); setSelected(null); setDetail(null); setEditingChannel(false); setSearchResults(null)
                    } },
                      // The project repo may not be in config.repos; keep it selectable.
                      repo && !repos.includes(repo) ? h('option', { key: repo, value: repo }, repo + '（当前项目）') : null,
                      repos.map((r) => h('option', { key: r, value: r }, r)),
                      // repos is a default list, not an allow-list: any owner/name works (prefix to pick provider).
                      h('option', { key: '__other__', value: '__other__' }, '其他仓库…'),
                    )
                  : h('div', { className: 'ghc-row' },
                      h('input', { className: 'ghc-input', placeholder: 'owner/name 或 gitee:owner/name', 'aria-label': '仓库', value: repoDraft, onChange: (e) => setRepoDraft(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') openRepo() } }),
                      h('button', { type: 'button', className: 'ghc-btn', onClick: openRepo }, '打开'),
                      repos.length ? h('button', { type: 'button', className: 'ghc-btn', onClick: () => { setOtherRepo(false); setRepoDraft('') } }, '取消') : null,
                    ),
                repo ? h('div', { className: 'ghc-row' },
                  // Say where this repo came from so a wrong pick is explainable.
                  h('span', { className: 'ghc-meta ghc-grow', title: repoSource === 'project' ? '按此会话工作目录的 git remote 自动选中' : repoSource === 'manual' ? '你手动选择的仓库' : '配置里的默认仓库' },
                    (repoSource === 'project' ? '跟随当前项目 · ' : repoSource === 'manual' ? '' : '默认 · ') + (mode === 'channels' ? '频道' : '项目线程')),
                  mode === 'channels'
                    ? h('button', { type: 'button', className: 'ghc-btn', 'aria-expanded': newChannelOpen, onClick: () => setNewChannelOpen((v) => !v) }, '＋ 新建频道')
                    : h('button', { type: 'button', className: 'ghc-btn', 'aria-expanded': newOpen, onClick: () => setNewOpen((v) => !v) }, '＋ 新建 Issue'),
                ) : null,
                mode === 'channels' ? h('div', { className: 'ghc-row' },
                  h('input', {
                    className: 'ghc-input', placeholder: '搜索频道 / 消息…', 'aria-label': '搜索频道或消息',
                    value: searchInput,
                    onChange: (e) => { setSearchInput(e.target.value); if (!e.target.value) setSearchResults(null) },
                    onKeyDown: (e) => { if (e.key === 'Enter') runSearch(); if (e.key === 'Escape') clearSearch() },
                  }),
                  searchResults !== null ? h('button', { type: 'button', className: 'ghc-btn', title: '清除搜索', onClick: clearSearch }, '×') : null,
                ) : null,
                mode === 'channels' && searching ? h('div', { className: 'ghc-meta' }, '搜索中…') : null,
                mode === 'channels' && searchError ? h('div', { className: 'ghc-meta ghc-error' }, searchError) : null,
              ),
            ),
            mode === 'channels'
              ? searchResults !== null
                ? (searchResults.length
                    ? h(ThreadList, { threads: searchResults, selected: null, onSelect: selectThread, loading: false, error: '' })
                    : h('div', { className: 'ghc-empty' }, '没有匹配的频道或消息。'))
                : h(ChannelList, { channels: channelView, selected, onSelect: selectThread, loading: channelsLoading, error: channelsError })
              : h(ThreadList, { threads, selected, onSelect: selectThread, loading: threadsLoading, error: threadsError }),
          ),
          h('div', { className: 'ghc-main-slot' },
            sendError ? h('div', { className: 'ghc-notice' }, '发送失败：' + sendError) : null,
            mode === 'channels' && newChannelOpen
              ? h(NewChannelForm, { repo, onDone: onChannelCreated, onCancel: () => setNewChannelOpen(false) })
              : mode === 'channels' && editingChannel && detail
                ? h(ChannelEditForm, { repo, detail, onDone: onChannelEdited, onCancel: () => setEditingChannel(false) })
                : mode !== 'channels' && newOpen
                  ? h(NewIssueForm, { repo, onDone: onIssueCreated, onCancel: () => setNewOpen(false) })
                  : h(ThreadView, {
                      detail, loading: detailLoading, error: detailError, draft, setDraft, sending, onSend: send, onWake: wake, wakeNote,
                      extraActions: mode === 'channels' && detail ? [
                        h('button', { key: 'edit', type: 'button', className: 'ghc-btn', onClick: () => setEditingChannel(true) }, '编辑频道'),
                        h('button', { key: 'archive', type: 'button', className: 'ghc-btn', onClick: () => changeChannelState(detail.thread.state === 'open' ? 'closed' : 'open') }, detail.thread.state === 'open' ? '归档' : '重新打开'),
                        h('button', { key: 'pin', type: 'button', className: 'ghc-btn', onClick: () => togglePin(detail.number) }, pinned.includes(detail.number) ? '取消置顶' : '置顶'),
                        h('button', { key: 'mute', type: 'button', className: 'ghc-btn', onClick: () => toggleMute(detail.number) }, muted[detail.number] ? '取消静音' : '静音'),
                      ] : null,
                    }),
          ),
        ),
      )
    }

    /** Read-only branch list for the current project's repository. */
    function BranchesPanel(props) {
      const [repo, setRepo] = useState('')
      const [ready, setReady] = useState(false)
      const [error, setError] = useState('')
      const [data, setData] = useState(null)

      useEffect(() => {
        let cancelled = false
        ;(async () => {
          try {
            const me = await api('/me')
            if (!me.connected) throw new Error(me.error || '未连接代码托管账号')
            let r = (me.repos && me.repos[0]) || ''
            const sid = props && props.sessionId
            if (sid) {
              try {
                const p = await api('/project?sessionId=' + encodeURIComponent(sid))
                if (p && p.repo) r = p.repo
              } catch { /* keep the configured default */ }
            }
            if (cancelled) return
            if (!r) { setError('没有可用的仓库：先在聊天面板选一个仓库'); setReady(true); return }
            setRepo(r); setReady(true)
          } catch (e) {
            if (!cancelled) { setError(String((e && e.message) || e)); setReady(true) }
          }
        })()
        return () => { cancelled = true }
      }, [props && props.sessionId])

      useEffect(() => {
        if (!repo) return undefined
        let cancelled = false
        const load = async () => {
          try {
            const d = await api('/branches?repo=' + encodeURIComponent(repo))
            if (!cancelled) { setData(d); setError('') }
          } catch (e) {
            if (!cancelled) setError(String((e && e.message) || e))
          }
        }
        load()
        const timer = setInterval(load, 30000)
        return () => { cancelled = true; clearInterval(timer) }
      }, [repo])

      if (!ready) return h('div', { className: 'ghc-root' }, h('div', { className: 'ghc-empty' }, '加载分支…'))
      if (error && !data) return h('div', { className: 'ghc-root' }, h('div', { className: 'ghc-empty ghc-error' }, '无法读取分支：' + error))

      return h('div', { className: 'ghc-root' },
        h('div', { className: 'ghc-header' },
          h(ChatIcon, { size: 18 }),
          h('h2', { className: 'ghc-title' }, '仓库分支'),
          h('span', { className: 'ghc-grow' }),
          h('span', { className: 'ghc-meta ghc-repo', title: repo }, repo),
        ),
        error ? h('div', { className: 'ghc-notice' }, error) : null,
        !data
          ? h(SkeletonList)
          : h('div', { className: 'ghc-branch-list' },
              data.branches.length === 0
                ? h('div', { className: 'ghc-empty' }, '这个仓库没有分支。')
                : data.branches.map((b) => h('div', { key: b.name, className: 'ghc-branch' },
                    h('div', { className: 'ghc-branch-head' },
                      h('span', { className: 'ghc-branch-name' }, b.name),
                      b.isDefault ? h('span', { className: 'ghc-badge' }, '默认') : null,
                      b.pr ? h('span', { className: 'ghc-meta ghc-repo' }, 'PR #' + b.pr.number + ' · ' + b.pr.title) : null,
                      h('span', { className: 'ghc-grow' }),
                      h('a', { className: 'ghc-link', href: b.url, target: '_blank', rel: 'noreferrer' }, '在网页打开'),
                    ),
                    h('div', { className: 'ghc-branch-msg' }, b.message || '（无提交信息）'),
                    h('div', { className: 'ghc-meta' }, (b.author ? '@' + b.author + ' · ' : '') + (b.date ? when(b.date) : '') + (b.sha ? ' · ' + b.sha.slice(0, 7) : '')),
                  ))
            ),
      )
    }

    const TAB_ID = '@local/dsh-github-chat'
    const TAB_KIND = 'github-chat'
    const BRANCH_ID = '@local/dsh-github-chat/branches'
    const BRANCH_KIND = 'github-branches'
    const MEMBERS_ID = '@local/dsh-github-chat/members'
    const MEMBERS_KIND = 'github-members'

    /** Compact button shown in the Session title row; opens the right-sidebar tab. */
    function HeaderOpenButton(props) {
      return h('button', {
        type: 'button',
        className: 'ghc-header-action',
        title: '在右侧栏打开仓库聊天（对话与输入框保持可见）',
        onClick: () => { if (props && typeof props.open === 'function') props.open() },
      }, h(ChatIcon, { size: 15 }), h('span', null, '仓库聊天'))
    }

    return {
      // Pure decision helpers, exported for tests.
      chooseRepo,
      // The tab itself is contributed through the right-sidebar registry; the
      // body lives in `sidebar.right.pane.tab` keyed by the definition id. The
      // chat then sits BESIDE the conversation instead of replacing it, so the
      // DSH composer stays visible while you read GitHub threads.
      inject: ['slots', 'sidebarRightTabs', 'sidebarRight'],
      apply(ctx) {
        // Scoped stylesheet for this plugin's UI (tokens from the host theme).
        ctx.effect(() => {
          if (typeof document === 'undefined') return () => {}
          const el = document.createElement('style')
          el.setAttribute('data-dsh-github-chat', '')
          el.textContent = CSS
          document.head.appendChild(el)
          return () => { el.remove() }
        })
        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: TAB_ID,
          kind: TAB_KIND,
          title: () => '仓库聊天',
          guide: [{
            id: TAB_KIND,
            order: 50,
            title: () => '仓库聊天',
            description: () => '把 GitHub / Gitee 的 issue / PR 线程当作聊天频道，和当前对话并排看',
          }],
        }))
        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: TAB_ID,
          inject: () => ({ openBranches: () => ctx.sidebarRight.openTab(BRANCH_KIND), openMembers: () => ctx.sidebarRight.openTab(MEMBERS_KIND) }),
        }, ChatPanel)))
        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: BRANCH_ID,
          kind: BRANCH_KIND,
          title: () => '分支',
          guide: [{
            id: BRANCH_KIND,
            order: 51,
            title: () => '分支',
            description: () => '只读查看仓库分支、最近提交和对应的 PR',
          }],
        }))
        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: BRANCH_ID,
        }, BranchesPanel)))
        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: MEMBERS_ID,
          kind: MEMBERS_KIND,
          title: () => '成员',
          guide: [{
            id: MEMBERS_KIND,
            order: 52,
            title: () => '成员',
            description: () => '查看仓库成员（collaborators）和频道的参与者',
          }],
        }))
        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: MEMBERS_ID,
        }, MembersPanel)))
        ctx.effect(() => ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
          name: 'conversation.session.header.actions',
          id: 'github-chat-open',
          order: 50,
          label: '仓库聊天',
          inject: () => ({ open: () => ctx.sidebarRight.openTab(TAB_KIND) }),
        }, HeaderOpenButton)))
      },
    }
  },
})
