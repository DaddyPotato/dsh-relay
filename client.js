/**
 * Browser half of dsh-relay.
 *
 * Contributes a right-sidebar tab (sidebarRightTabs kind `relay`, body
 * keyed `@local/dsh-relay` in `sidebar.right.pane.tab`) opened from a
 * Session-header action button or the right-bar guide. It sits BESIDE the
 * conversation, so the DSH chat input stays visible. The tab is a plain GitHub
 * chat client: repository picker, issue/PR thread list, the conversation, and
 * a composer that posts a comment directly as the signed-in user. Data comes
 * from the Host's /api/relay routes; the token never reaches the browser.
 *
 * Plain browser JS (no build step): window.__ModuleLoader__.load with a lazy
 * factory whose id equals the package name; React comes from the module table.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-relay',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback, useRef } = React

    const API = '/api/relay'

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

    /**
     * What the repo status strip should say about the current pick — pure,
     * so the three visual weights are testable without React.
     *
     * The expected states are anchors: following the Session's own project is
     * THE default and reads at full weight; the configured default is an
     * anchor too, just labelled differently. Only a manual pick is a
     * deviation, and it is quiet — but never a trap: when there is a project
     * to return to, the strip offers the way back in one step.
     *
     * The anchor is the Session's own project repo when it has one; in a
     * non-git Session the configured default (chatRepo) is the anchor instead.
     * Either way, re-picking the anchor from the picker must restore the
     * anchor look, not land on a false "已切换".
     *
     * @returns {{
     *   tone: 'none' | 'anchor' | 'deviated',
     *   label: '' | '当前项目' | '默认' | '已切换',
     *   showBack: boolean,
     *   backTo: string,
     *   backLabel: string,
     *   anchor: null | { repo: string, source: 'project' | 'default' },
     * }}
     */
    function repoStatus({ repo, repoSource, projectRepo, chatRepo }) {
      const project = projectRepo || ''
      const fallback = chatRepo || ''
      const current = repo || ''
      // Project beats default as the thing to return to.
      const anchor = project
        ? { repo: project, source: 'project' }
        : fallback ? { repo: fallback, source: 'default' } : null
      const none = { tone: 'none', label: '', showBack: false, backTo: '', backLabel: '', anchor }
      if (!current) return none
      if (repoSource === 'project') {
        return { ...none, tone: 'anchor', label: '当前项目' }
      }
      if (repoSource === 'default') {
        return { ...none, tone: 'anchor', label: '默认' }
      }
      // manual: a deviation, with the way back when an anchor exists
      const canGoBack = Boolean(anchor) && anchor.repo !== current
      return {
        ...none,
        tone: 'deviated',
        label: '已切换',
        showBack: canGoBack,
        backTo: canGoBack ? anchor.repo : '',
        backLabel: canGoBack ? (anchor.source === 'project' ? '← 回到当前项目' : '← 回到默认') : '',
      }
    }

    /**
     * The composer text for "draft a reply to this thread". Written as an
     * instruction from the user to the Agent in THIS Session, so the Agent
     * answers with everything the two of them have discussed here — that is
     * the whole point: the other side's question is isolated, this Agent is
     * not. The text itself bounds the task: draft only, no file edits, the
     * human sends. Nothing is relayed or woken; the user presses Enter.
     */
    /**
     * Shared repo facts for the three tabs (chat, branches, members). The
     * chat panel is the only writer; the other two subscribe so a deviation
     * made in the chat reads the same everywhere. Module-level so it survives
     * tab switches (each tab is its own React tree).
     */
    /**
     * Pinned-channel list toggle. Pure: takes the current list and a key,
     * returns the next list. Keys are `owner/repo#number`, scoped per repo so
     * the same number in two repos never collides.
     */
    function togglePinned(list, key) {
      const current = normalizePinned(list)
      return current.includes(key) ? current.filter((k) => k !== key) : [...current, key]
    }

    /** Keep only unique strings, in order — whatever localStorage or a caller hands us. */
    function normalizePinned(list) {
      if (!Array.isArray(list)) return []
      return [...new Set(list.filter((k) => typeof k === 'string' && k))]
    }

    /** Read/write the pinned list in localStorage; silently a no-op without a window. */
    function pinnedStore() {
      const KEY = 'dsh-relay/pinned'
      const read = () => {
        try { return normalizePinned(JSON.parse(localStorage.getItem(KEY) || '[]')) } catch { return [] }
      }
      const write = (list) => {
        try { localStorage.setItem(KEY, JSON.stringify(normalizePinned(list))) } catch { /* private mode, quota: keep in memory */ }
      }
      return { read, write }
    }

    /** Same list mechanics as pinned, for the archive: `owner/repo#number` keys. */
    function toggleArchived(list, key) {
      return togglePinned(list, key)
    }

    /** Read/write the archived list in localStorage; its own key, separate from pinned. */
    function archivedStore() {
      const KEY = 'dsh-relay/archived'
      const read = () => {
        try { return normalizePinned(JSON.parse(localStorage.getItem(KEY) || '[]')) } catch { return [] }
      }
      const write = (list) => {
        try { localStorage.setItem(KEY, JSON.stringify(normalizePinned(list))) } catch { /* private mode, quota: keep in memory */ }
      }
      return { read, write }
    }

    /**
     * List order: pinned first, then subscribed, then everything else, then
     * archived last (when the archive is shown at all). Stable within a tier.
     */
    function sortForList(rows, isPinned, isArchived) {
      const tier = (r) => (isArchived(r.number) ? 3 : isPinned(r.number) ? 0 : r.subscribed ? 1 : 2)
      return rows.map((r, i) => [r, i]).sort((a, b) => tier(a[0]) - tier(b[0]) || a[1] - b[1]).map(([r]) => r)
    }

    /** Split rows into what the list shows now and what the "已归档 · N" toggle hides. */
    function partitionByArchive(rows, isArchived) {
      const visible = []
      const archived = []
      for (const r of rows) (isArchived(r.number) ? archived : visible).push(r)
      return { visible, archived }
    }

    const repoStore = (() => {
      let facts = { repo: '', repoSource: '', projectRepo: '', chatRepo: '' }
      const listeners = new Set()
      // The chat panel registers the real "back to project" action here so the
      // branches / members tabs can offer the same one-step return without
      // knowing the chat panel's state setters.
      let backHandler = null
      const same = (a, b) => a.repo === b.repo && a.repoSource === b.repoSource && a.projectRepo === b.projectRepo && a.chatRepo === b.chatRepo
      return {
        get: () => facts,
        set(next) {
          const merged = { ...facts, ...next }
          if (same(merged, facts)) return
          facts = merged
          for (const l of listeners) l(facts)
        },
        subscribe(l) {
          listeners.add(l)
          return () => { listeners.delete(l) }
        },
        onBack(fn) {
          backHandler = typeof fn === 'function' ? fn : null
          return () => { if (backHandler === fn) backHandler = null }
        },
        back() {
          if (backHandler) backHandler()
          else {
            // No chat panel mounted: publish the anchor pick directly.
            const anchor = facts.projectRepo
              ? { repo: facts.projectRepo, source: 'project' }
              : facts.chatRepo ? { repo: facts.chatRepo, source: 'default' } : null
            if (!anchor) return
            facts = { ...facts, repo: anchor.repo, repoSource: anchor.source }
            for (const l of listeners) l(facts)
          }
        },
      }
    })()

    /** Cross-view jump channel: the left-panel inbox asks the chat panel to open a repo#number. */
    const inboxJumpStore = (() => {
      let target = null
      const listeners = new Set()
      return {
        get: () => target,
        set(next) {
          target = next || null
          for (const l of listeners) { try { l(target) } catch { /* ignore */ } }
        },
        subscribe(l) { listeners.add(l); return () => { listeners.delete(l) } },
      }
    })()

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

    // Deterministic pastel avatar per author (name -> colour pair).
    const AVATAR_TONES = [
      ['#e0edff', '#1d4ed8'], ['#ede9fe', '#6d28d9'], ['#fce7f3', '#be185d'],
      ['#d1fae5', '#047857'], ['#fef3c7', '#b45309'], ['#ffe4e6', '#be123c'],
      ['#e0f2fe', '#0369a1'], ['#ecfccb', '#4d7c0f'],
    ]
    function avatarTone(name) {
      let h = 0
      for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0
      return AVATAR_TONES[h % AVATAR_TONES.length]
    }

    const SAFE_URL = /^https?:\/\//i
    const REACTION_EMOJI = { '+1': '👍', '-1': '👎', laugh: '😄', hooray: '🎉', confused: '😕', heart: '❤️', rocket: '🚀', eyes: '👀' }
    const QUICK_REACTIONS = ['+1', 'heart', 'hooray', 'rocket', 'eyes']

    /** Parse inline Markdown to React nodes (safe: no innerHTML). */
    function renderInline(text, keyPrefix, mention) {
      const s = String(text ?? '')
      const out = []
      const re = /(`[^`]+`)|(\[([^\]]+)\]\(([^)\s]+)\))|(\*\*[^*]+\*\*)|(__[^_]+__)|(~~[^~]+~~)|(\*[^*\n]+\*)|(_[^_\n]+_)|(@[A-Za-z0-9][A-Za-z0-9_.-]*)|(https?:\/\/[^\s<>()]+)/g
      let last = 0
      let m
      let i = 0
      while ((m = re.exec(s)) !== null) {
        if (m.index > last) out.push(s.slice(last, m.index))
        const tok = m[0]
        if (m[1]) out.push(h('code', { key: keyPrefix + '-c' + i, className: 'ghc-inline-code' }, tok.slice(1, -1)))
        else if (m[2]) {
          const href = SAFE_URL.test(m[4]) ? m[4] : null
          out.push(href
            ? h('a', { key: keyPrefix + '-l' + i, className: 'ghc-md-link', href, target: '_blank', rel: 'noreferrer' }, m[3])
            : m[3])
        } else if (m[5] || m[6]) out.push(h('strong', { key: keyPrefix + '-b' + i }, tok.slice(2, -2)))
        else if (m[7]) out.push(h('del', { key: keyPrefix + '-s' + i }, tok.slice(2, -2)))
        else if (m[8] || m[9]) out.push(h('em', { key: keyPrefix + '-i' + i }, tok.slice(1, -1)))
        else if (m[10]) {
          const login = tok.slice(1)
          out.push(mention
            ? h('span', { key: keyPrefix + '-m' + i, className: 'ghc-mention-wrap' }, mention(login, keyPrefix + '-m' + i))
            : h('span', { key: keyPrefix + '-m' + i, className: 'ghc-mention' }, tok))
        }
        else if (m[11]) {
          out.push(h('a', { key: keyPrefix + '-u' + i, className: 'ghc-md-link', href: tok, target: '_blank', rel: 'noreferrer' }, tok))
        }
        last = m.index + tok.length
        i++
      }
      if (last < s.length) out.push(s.slice(last))
      return out
    }

    /** Block-level Markdown: fenced code, quotes, lists, headings, paragraphs. */
    function renderMarkdown(text, prefix = 'md', { mention } = {}) {
      const src = String(text ?? '').replace(/\r\n?/g, '\n')
      const lines = src.split('\n')
      const out = []
      let i = 0
      let bk = 0
      while (i < lines.length) {
        const line = lines[i]
        if (/^\s*```/.test(line)) {
          const code = []
          i++
          while (i < lines.length && !/^\s*```/.test(lines[i])) { code.push(lines[i]); i++ }
          if (i < lines.length) i++
          out.push(h('pre', { key: prefix + 'code' + bk++, className: 'ghc-codeblock' }, h('code', null, code.join('\n'))))
          continue
        }
        if (/^\s*>\s?/.test(line)) {
          const quote = []
          while (i < lines.length && /^\s*>\s?/.test(lines[i])) { quote.push(lines[i].replace(/^\s*>\s?/, '')); i++ }
          out.push(h('blockquote', { key: prefix + 'quote' + bk++, className: 'ghc-md-quote' },
            quote.map((l, idx) => h('div', { key: idx }, renderInline(l, prefix + 'q' + bk + '-' + idx, mention)))))
          continue
        }
        if (/^\s*[-*+]\s+/.test(line)) {
          const items = []
          while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*[-*+]\s+/, '')); i++ }
          out.push(h('ul', { key: prefix + 'ul' + bk++, className: 'ghc-md-list' },
            items.map((it, idx) => h('li', { key: idx }, renderInline(it, prefix + 'u' + bk + '-' + idx, mention)))))
          continue
        }
        if (/^\s*\d+\.\s+/.test(line)) {
          const items = []
          while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*\d+\.\s+/, '')); i++ }
          out.push(h('ol', { key: prefix + 'ol' + bk++, className: 'ghc-md-list' },
            items.map((it, idx) => h('li', { key: idx }, renderInline(it, prefix + 'o' + bk + '-' + idx, mention)))))
          continue
        }
        if (/^\s*#{1,4}\s+/.test(line)) {
          const txt = line.replace(/^\s*#{1,4}\s+/, '')
          out.push(h('div', { key: prefix + 'h' + bk++, className: 'ghc-md-heading' }, renderInline(txt, prefix + 'h' + bk, mention)))
          i++
          continue
        }
        if (!line.trim()) { i++; continue }
        const para = []
        while (i < lines.length && lines[i].trim()
          && !/^\s*(```|>|[-*+]\s+|\d+\.\s+|#{1,4}\s+)/.test(lines[i])) { para.push(lines[i]); i++ }
        if (para.length === 0) { out.push(lines[i]); i++; continue }
        const children = []
        para.forEach((l, idx) => {
          if (idx > 0) children.push(h('br', { key: 'br' + idx }))
          children.push(...renderInline(l, prefix + 'p' + bk + '-' + idx, mention))
        })
        out.push(h('p', { key: prefix + 'p' + bk++, className: 'ghc-md-p' }, children))
      }
      return out.length ? out : ['']
    }

    function SendIcon({ size }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
        h('path', { d: 'M22 2 11 13' }),
        h('path', { d: 'M22 2 15 22l-4-9-9-4Z' }),
      )
    }

    /** Four-point spark: "let the Agent write this". */
    function SparkIcon({ size }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
        h('path', { d: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z' }),
        h('path', { d: 'M19 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7Z' }),
      )
    }

    function PinIcon({ size = 15 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
        h('path', { d: 'M12 17v5' }),
        h('path', { d: 'M9 10.76V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v5.76a4 4 0 0 0 1.47 3.11l.53.38V16H5v-1.75l.53-.38A4 4 0 0 0 9 10.76Z' }),
      )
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

    /** Shared svg shell for the 1.8-stroke linear set (SendIcon's family). */
    function LineIcon({ size, className, children }) {
      return h('svg', {
        width: size || 15, height: size || 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', focusable: 'false',
        className,
      }, children)
    }
    /** Thread/replies glyph: a speech bubble with a nested reply tail. */
    function ThreadIcon({ size, className }) {
      return h(LineIcon, { size: size || 14, className },
        h('path', { d: 'M4 5.5A2.5 2.5 0 0 1 6.5 3h8A2.5 2.5 0 0 1 17 5.5v5a2.5 2.5 0 0 1-2.5 2.5H10l-3.5 3v-3h0A2.5 2.5 0 0 1 4 10.5z' }),
        h('path', { d: 'M20.5 9.5v4a2.5 2.5 0 0 1-2.5 2.5h-1.5l-2.5 2v-2' }),
      )
    }
    function BoldIcon() {
      return h(LineIcon, null, h('path', { d: 'M7 4h6a3.5 3.5 0 0 1 0 7H7zM7 11h7a3.5 3.5 0 0 1 0 7H7z' }))
    }
    function ItalicIcon() {
      return h(LineIcon, null, h('path', { d: 'M10 4h8M6 20h8M14 4l-4 16' }))
    }
    function CodeIcon() {
      return h(LineIcon, null, h('path', { d: 'M8 6l-5 6 5 6M16 6l5 6-5 6' }))
    }
    function AtIcon() {
      return h(LineIcon, null,
        h('circle', { cx: 12, cy: 12, r: 3.5 }),
        h('path', { d: 'M15.5 12v1.5a2.5 2.5 0 0 0 5 0V12a8.5 8.5 0 1 0-3.3 6.7' }),
      )
    }
    /** Message-action set (same 1.8 linear family). */
    function ReplyIcon() {
      return h(LineIcon, null, h('path', { d: 'M9 10 4 15l5 5' }), h('path', { d: 'M4 15h9a7 7 0 0 0 7-7V4' }))
    }
    function QuoteIcon() {
      return h(LineIcon, null, h('path', { d: 'M9 7H5v4h4v3a3 3 0 0 1-3 3' }), h('path', { d: 'M19 7h-4v4h4v3a3 3 0 0 1-3 3' }))
    }
    function LinkIcon() {
      return h(LineIcon, null, h('path', { d: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1' }), h('path', { d: 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1' }))
    }
    function EditIcon() {
      return h(LineIcon, null, h('path', { d: 'M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z' }), h('path', { d: 'M13.5 6.5l3 3' }))
    }
    function TrashIcon() {
      return h(LineIcon, null, h('path', { d: 'M5 7h14M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2' }))
    }
    function MoreIcon() {
      return h(LineIcon, null,
        h('circle', { cx: 5, cy: 12, r: 1.4, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 12, cy: 12, r: 1.4, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 19, cy: 12, r: 1.4, fill: 'currentColor', stroke: 'none' }),
      )
    }
    function SmilePlusIcon() {
      return h(LineIcon, null,
        h('circle', { cx: 10.5, cy: 11.5, r: 7 }),
        h('path', { d: 'M7.5 13a3.5 3.5 0 0 0 6 0M8 9.5h.01M13 9.5h.01' }),
        h('path', { d: 'M19 3v5M16.5 5.5h5' }),
      )
    }

    function when(iso) {
      if (!iso) return ''
      const d = new Date(iso)
      if (Number.isNaN(d.getTime())) return String(iso)
      return d.toLocaleString()
    }

    /**
     * Compact time for the message author row. Under an hour reads relative
     * ("刚刚" / "N 分钟前"); earlier today reads as clock time; yesterday or
     * older within 24h reads "N 小时前"; beyond that adds the date (year
     * only when it differs). Calendar day wins over the hour bucket, as in
     * Slack — a 13-hour-old 08:05 this morning still reads "08:05".
     * Invalid or missing input renders as empty — never "Invalid Date".
     */
    function relativeWhen(iso, now = Date.now()) {
      if (!iso) return ''
      const d = new Date(iso)
      const t = d.getTime()
      if (Number.isNaN(t)) return ''
      const diff = Math.max(0, now - t)
      const min = Math.floor(diff / 60000)
      if (min < 1) return '刚刚'
      if (min < 60) return min + ' 分钟前'
      const pad = (n) => String(n).padStart(2, '0')
      const n = new Date(now)
      if (d.toDateString() === n.toDateString()) return pad(d.getHours()) + ':' + pad(d.getMinutes())
      const hr = Math.floor(min / 60)
      if (hr < 24) return hr + ' 小时前'
      const clock = pad(d.getHours()) + ':' + pad(d.getMinutes())
      const md = pad(d.getMonth() + 1) + '-' + pad(d.getDate())
      if (d.getFullYear() === n.getFullYear()) return md + ' ' + clock
      return d.getFullYear() + '-' + md + ' ' + clock
    }

    const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六']

    /**
     * Where day pills go in the root-message list: Map<rootIndex, label> for
     * the first root of each calendar day. Labels: 今天 / 昨天 / M月D日 周X,
     * with the year only when it differs from now. Roots with an unusable
     * date are skipped (no pill) rather than crashing the timeline.
     */
    /**
     * The provider web URL for a repo reference. Repo refs are `owner/name`
     * optionally prefixed `github:` or `gitee:`; the prefix picks the host
     * and is not part of the path. Empty repo → no URL.
     */
    function repoWebUrl(repo) {
      const r = String(repo || '').trim()
      if (!r) return ''
      let host = 'https://github.com'
      let path = r
      if (r.startsWith('gitee:')) { host = 'https://gitee.com'; path = r.slice('gitee:'.length) }
      else if (r.startsWith('github:')) { path = r.slice('github:'.length) }
      return host + '/' + path.replace(/^\/+/, '')
    }

    /**
     * What the user card shows for one author. Pure. A collaborator resolves
     * to their profile (avatar, display name, URL) from the members list; a
     * non-collaborator gets a profile URL from the provider base and no
     * avatar — the UI falls back to the initial disc.
     */
    function userCardFacts(login, comments, members, providerBase) {
      const who = String(login || '').trim()
      if (!who) return null
      const list = Array.isArray(comments) ? comments : []
      const messageCount = list.filter((c) => c && c.author === who).length
      const m = (Array.isArray(members) ? members : []).find((x) => x && x.login === who)
      const base = String(providerBase || 'https://github.com').replace(/\/+$/, '')
      return {
        login: who,
        displayName: (m && m.name) || who,
        avatarUrl: (m && m.avatarUrl) || '',
        profileUrl: (m && m.url) || base + '/' + who,
        isMember: Boolean(m),
        messageCount,
      }
    }

    /**
     * Which per-thread actions a ThreadView gets. Pure: the mode and the
     * thread decide, the panel only supplies the handlers.
     *
     * Two different things, deliberately separate:
     *   archive (local) — "I am done looking at this". A personal list
     *     preference in this browser's localStorage; exists for channels and
     *     issues alike, needs no permission on the repo.
     *   close (GitHub) — the issue/PR's real state, visible to everyone, needs
     *     push on the repo (`canWrite`). Never offered for a channel, where
     *     closing the underlying issue would just make it vanish for everyone.
     */
    /**
     * Tooltip for the thread's "open on the provider" link. A private repo
     * 404s in a browser that is not signed in (GitHub hides private repos
     * behind 404, not 403) — say so up front instead of letting the user
     * think the plugin produced a broken link.
     */
    function openLinkTitle({ provider = 'github', private: isPrivate, login } = {}) {
      const name = provider === 'gitee' ? 'Gitee' : 'GitHub'
      if (!isPrivate) return '在 ' + name + ' 打开'
      const who = login ? '（登录 ' + login + '）' : ''
      return '在 ' + name + ' 打开 — 私有仓库，浏览器需已登录' + who
    }

    function threadActions(mode, thread, h) {
      const t = thread || {}
      const arch = { onArchive: h.onArchive || (() => {}), archived: Boolean(h.archived) }
      if (mode === 'channels') {
        return {
          channel: {
            onEdit: h.onEdit || (() => {}),
            pinned: Boolean(h.pinned),
            onTogglePin: h.onTogglePin || (() => {}),
            subscribed: Boolean(h.subscribed),
            onToggleSub: h.onToggleSub || null,
            ...arch,
            canClose: false,
          },
          issue: null,
        }
      }
      return {
        channel: null,
        issue: {
          closed: t.state === 'closed' || t.state === 'rejected',
          isPull: Boolean(t.isPull),
          onToggle: h.onToggleState || (() => {}),
          canClose: h.canWrite !== false,
          ...arch,
        },
      }
    }

    /**
     * Text for the composer's reply banner. A channel has many messages per
     * author, so the author alone does not say what is being answered — show
     * the message itself (one line, clipped), like Slack quotes the parent.
     */
    function replyBannerLabel(target) {
      const author = String((target && target.author) || '').trim()
      const body = String((target && target.body) || '').replace(/\s+/g, ' ').trim()
      if (!body) return author ? '回复 ' + author : '回复'
      const MAX = 80
      const clipped = body.length > MAX ? body.slice(0, MAX - 1).trimEnd() + '…' : body
      return (author ? author + '：' : '') + clipped
    }

    /**
     * Body to POST for a message. A reply starts with "@author" so GitHub
     * notifies the person being answered — the hidden reply marker alone
     * never triggers a notice. parseReplyMarker drops this prefix on read.
     * Non-replies, replies without a known author, and drafts that already
     * open with that mention are returned untouched.
     */
    function replyBody(draft, replyTo, replyAuthor) {
      const text = String(draft ?? '')
      const author = String(replyAuthor || '').trim()
      if (replyTo == null || !author || text.startsWith('@' + author)) return text
      return '@' + author + ' ' + text
    }

    /**
     * Day separators between root messages. Like Slack, a pill only marks a
     * transition: never before the first message, and never between two
     * messages on the same calendar day.
     */
    function dayDividers(roots, now = Date.now()) {
       const out = new Map()
       const n = new Date(now)
       const today = new Date(n.getFullYear(), n.getMonth(), n.getDate())
       let prevKey = null
       for (let i = 0; i < (roots ? roots.length : 0); i++) {
         const d = new Date(roots[i] && roots[i].createdAt)
         if (Number.isNaN(d.getTime())) continue
         const key = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate()
         if (key === prevKey) continue
         const isFirst = prevKey === null
         prevKey = key
         if (isFirst) continue
         const day = new Date(d.getFullYear(), d.getMonth(), d.getDate())
        const diffDays = Math.round((today - day) / 86400000)
         if (diffDays === 0) { out.set(i, '今天'); continue }
         if (diffDays === 1) { out.set(i, '昨天'); continue }
         const md = (d.getMonth() + 1) + '月' + d.getDate() + '日'
         const wd = '周' + WEEKDAY[d.getDay()]
         out.set(i, d.getFullYear() === n.getFullYear() ? md + ' ' + wd : d.getFullYear() + '年' + md + ' ' + wd)
       }
       return out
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
  /* Soft Wave aliases */
  --ghc-bg: var(--ghc-paper);
  --ghc-surface: var(--ghc-panel);
  --ghc-surface-2: var(--ghc-wash);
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
/* Signed-in identity: quiet status text, deliberately not a control (no hover). */
.ghc-identity { flex: 0 1 auto; min-width: 0; max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ghc-muted); font-size: 11.5px; font-weight: 500; letter-spacing: 0; }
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

/* ---- repo status strip: anchor vs deviation ----
   Structure here; surface/radius in the Soft Wave layer below. Anchor = solid
   dot + ink name; deviation = hollow dot + muted name. */
.ghc-repo-strip { display: flex; align-items: center; gap: 8px; min-width: 0; transition: background-color 120ms ease-out; }
.ghc-repo-dot { flex: 0 0 auto; width: 6px; height: 6px; border-radius: 50%; background: var(--ghc-accent); box-shadow: none; }
.ghc-repo-line { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.ghc-repo-name { font-family: var(--ghc-mono); font-size: 12px; font-weight: 600; line-height: 1.35; color: var(--ghc-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; transition: color 120ms ease-out; }
a.ghc-repo-name { text-decoration: none; cursor: pointer; }
a.ghc-repo-name:hover { color: var(--ghc-accent); text-decoration: underline; text-underline-offset: 2px; }
a.ghc-repo-name:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 2px; border-radius: 3px; }
.ghc-repo-tag { flex: 0 0 auto; }
.ghc-repo-src { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ghc-repo-back { flex: 0 0 auto; min-height: 24px; padding: 2px 8px; font-size: 11px; color: var(--ghc-accent); }
.ghc-repo-back:hover:not(:disabled) { color: var(--ghc-ink); }
/* deviation: drop every cue one step — hollow dot, muted name, hairline instead of accent */
.ghc-repo-strip.is-deviated .ghc-repo-dot { background: transparent; box-shadow: inset 0 0 0 1.5px var(--ghc-muted); }
.ghc-repo-strip.is-deviated .ghc-repo-name { color: var(--ghc-muted); font-weight: 500; }
/* the header variant (branches / members tabs) is a single quiet line */
.ghc-repo-strip.ghc-repo-strip--inline { flex: 0 1 auto; min-width: 0; max-width: 50%; }
.ghc-repo-strip--inline .ghc-repo-name { font-size: 11px; font-weight: 500; }

/* ---- workspace picker (the single switcher in the chat sidebar) ----
   Select carries the strip's look: solid dot = anchor, hollow = manual. */
.ghc-workspace { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.ghc-workspace .ghc-row { gap: 8px; }
.ghc-workspace .ghc-repo-dot { margin-left: 2px; }
.ghc-workspace-select { flex: 1 1 auto; width: auto; min-width: 0; max-width: 100%; padding: 6px 9px; font-family: var(--ghc-mono); font-size: 11.5px; font-weight: 600; }
.ghc-workspace.is-deviated .ghc-repo-dot { background: transparent; box-shadow: inset 0 0 0 1.5px var(--ghc-muted); }
.ghc-workspace.is-deviated .ghc-workspace-select { color: var(--ghc-muted); font-weight: 500; }
.ghc-workspace-note { padding-left: 16px; display: flex; align-items: center; gap: 4px; min-height: 16px; }
.ghc-workspace-note .ghc-repo-back { padding: 0 4px; min-height: 0; font-size: inherit; }
.ghc-workspace-manual .ghc-input { flex: 1 1 auto; min-width: 0; font-family: var(--ghc-mono); font-size: 11px; }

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

/* ---- transcript ---- */
.ghc-main-slot { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.ghc-main { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.ghc-thread-head { display: flex; flex-direction: column; gap: 5px; padding: 14px 18px 12px; border-bottom: 1px solid var(--ghc-rule-strong); flex-shrink: 0; background: var(--ghc-paper); }
.ghc-thread-title { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 16px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.3; overflow-wrap: anywhere; }
.ghc-thread-title .ghc-grow { min-width: 0; }
.ghc-title-link { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 6px; color: var(--ghc-muted); font-size: 13px; line-height: 1; text-decoration: none; }
.ghc-title-link:hover { color: var(--ghc-ink); background: var(--ghc-hover); }
.ghc-title-link:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 1px; }
.ghc-thread-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px; }
.ghc-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 0 18px 18px; scroll-behavior: smooth; }
.ghc-topic { color: var(--ghc-muted); font-size: 12.5px; line-height: 1.5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.ghc-topic-body { margin: 14px 0 4px; padding: 12px 14px; border: 1px solid var(--ghc-rule); border-left: 2px solid var(--ghc-accent); border-radius: 0 8px 8px 0; background: var(--ghc-panel); color: inherit; font-size: inherit; white-space: normal; }
.ghc-divider { display: flex; align-items: center; gap: 10px; margin: 16px 0 0; color: var(--ghc-muted); font-family: var(--ghc-mono); font-size: 10px; letter-spacing: 0.06em; text-transform: uppercase; font-variant-numeric: tabular-nums; }
.ghc-divider::before, .ghc-divider::after { content: ""; flex: 1; height: 1px; background: var(--ghc-rule); }
.ghc-msg { position: relative; padding: 12px 0 12px 14px; border-bottom: 1px solid var(--ghc-rule); }
.ghc-msg::before { content: ""; position: absolute; left: 0; top: 17px; width: 4px; height: 4px; border-radius: 50%; background: var(--ghc-rule-strong); }
.ghc-msg-head { display: flex; align-items: baseline; gap: 10px; min-width: 0; }
.ghc-author { font-family: var(--ghc-mono); font-weight: 600; font-size: 11.5px; letter-spacing: -0.01em; }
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
.ghc-sub { flex: 0 0 auto; appearance: none; border: 0; background: transparent; margin: 0 2px 0 -4px; cursor: pointer; color: var(--ghc-muted); font-size: 15px; line-height: 1; width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; border-radius: 6px; transition: color 120ms ease-out, background-color 120ms ease-out; }
.ghc-sub:hover, .ghc-sub:focus-visible { color: var(--ghc-ink); outline: none; background: var(--ghc-hover); }
.ghc-sub:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 1px; }
.ghc-sub.is-on { color: var(--ghc-accent); }
/* Channels the viewer has not subscribed to stay visible but recede. */
.ghc-item.is-unsubscribed .ghc-item-title { color: var(--ghc-muted); }
/* Archived rows (shown only under "已归档 · N") read one step quieter than
   unsubscribed: muted title at reduced weight, faded kicker. */
.ghc-item.is-archived .ghc-item-title { color: var(--ghc-muted); font-weight: 500; }
.ghc-item.is-archived .ghc-item-kicker { opacity: 0.6; }

/* ---- workspace header ---- */
.ghc-header .ghc-title { flex: 0 0 auto; }
.ghc-menu-wrap { position: relative; flex: 0 0 auto; }
.ghc-menu-btn { min-width: 28px; padding: 2px 8px; font-size: 16px; font-weight: 600; line-height: 1.1; }
.ghc-menu { position: absolute; right: 0; top: calc(100% + 4px); z-index: 30; min-width: 176px; display: flex; flex-direction: column; gap: 2px; padding: 5px; background: var(--ghc-panel); border: 1px solid var(--ghc-rule-strong); border-radius: 8px; }
.ghc-menu-item { appearance: none; width: 100%; text-align: left; border: 0; background: transparent; color: var(--ghc-ink); padding: 7px 9px; border-radius: 5px; font-size: 12px; font-weight: 500; cursor: pointer; }
.ghc-menu-item { display: flex; align-items: center; gap: 8px; }
.ghc-menu-sep { height: 1px; margin: 4px 6px; background: var(--ghc-rule); }
.ghc-menu-item:hover { background: var(--ghc-hover); }
.ghc-menu-item:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: -2px; }
.ghc-menu-check { width: 14px; flex: 0 0 14px; text-align: center; color: var(--ghc-accent); font-weight: 700; font-size: 12px; }
.ghc-menu-note { margin-top: 3px; padding: 7px 9px 5px; border-top: 1px solid var(--ghc-rule); color: var(--ghc-muted); font-family: var(--ghc-mono); font-size: 10.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* ---- sectioned sidebar: channels + threads ---- */
.ghc-sidebar-scroll { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--ghc-rule-strong) transparent; }
.ghc-section { display: flex; flex-direction: column; padding: 2px 0 6px; }
.ghc-section + .ghc-section { border-top: 1px solid var(--ghc-rule); margin-top: 2px; padding-top: 6px; }
.ghc-section-head { display: flex; align-items: center; gap: 8px; padding: 8px 14px 6px; }
.ghc-section-head .ghc-section-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ghc-section .ghc-list { flex: none; overflow: visible; }
.ghc-section .ghc-empty { padding: 12px 14px; text-align: left; }
.ghc-btn-mini { min-height: 24px; padding: 2px 8px; border-radius: 5px; font-size: 11px; font-weight: 600; }

/* ---- narrow: one pane at a time (list ↔ conversation) ---- */
.ghc-back { display: none; appearance: none; align-self: flex-start; border: 0; background: transparent; color: var(--ghc-accent); padding: 2px 0; font-size: 12px; font-weight: 600; cursor: pointer; }
.ghc-back:hover { text-decoration: underline; }
.ghc-back:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 2px; }

/* =====================================================================
   Soft Wave — replaces the Dispatch Ledger look
   ===================================================================== */
.ghc-root {
  /* The host brand token is monochrome here; Soft Wave brings its own vivid accent. */
  --ghc-accent: #3f66f0;
  --ghc-accent-hover: #2f50d8;
  --ghc-tint: color-mix(in srgb, var(--ghc-accent) 13%, var(--ghc-bg));
  --ghc-tint-strong: color-mix(in srgb, var(--ghc-accent) 22%, var(--ghc-bg));
  font-size: 13.5px; line-height: 1.5;
}
.ghc-meta { font-family: inherit; font-size: 11.5px; }
.ghc-header { padding: 12px 16px; border-bottom: 0; gap: 8px; }
.ghc-header > svg { width: 26px; height: 26px; padding: 4px; border-radius: 9px; background: var(--ghc-tint); color: var(--ghc-accent); box-sizing: border-box; flex: 0 0 auto; }
.ghc-title { font-size: 16px; font-weight: 700; letter-spacing: -0.01em; }
/* The picker is an action, so it stays neutral: the brand tint belongs to the
   anchor strip alone, otherwise a deviation shows a LOUDER blue pill than the
   strip that says you have switched away. */
.ghc-menu-btn { border-radius: 999px; min-height: 30px; padding: 0 9px; font-size: 18px; color: var(--ghc-muted); }
.ghc-menu-btn:hover { color: var(--ghc-ink); }
.ghc-menu { border-radius: 14px; padding: 6px; border: 1px solid var(--ghc-rule); box-shadow: 0 10px 28px rgba(0, 0, 0, 0.12); }
.ghc-menu-item { border-radius: 8px; padding: 8px 10px; font-size: 12.5px; }
.ghc-menu-note { font-family: inherit; font-size: 11px; }

/* sidebar */
.ghc-sidebar { width: 252px; flex: 0 0 252px; background: var(--ghc-panel); border-right: 1px solid var(--ghc-rule); }
.ghc-sidebar-head { padding: 12px 12px 10px; gap: 10px; border-bottom: 1px solid var(--ghc-rule); }
.ghc-repo-strip { border: 0; border-radius: 12px; background: var(--ghc-tint); padding: 9px 10px; }
/* Deviated: no fill at all — dot shape + muted name carry it. A filled block
   here read as a second search field sitting right above the real one. */
.ghc-repo-strip.is-deviated { border-left: 0; background: transparent; padding-left: 10px; }
.ghc-repo-name { font-family: inherit; font-size: 12.5px; font-weight: 600; }
.ghc-repo-tag { font-family: inherit; }
.ghc-repo-back { border-radius: 999px; }
/* Two classes so the header variant keeps its compact padding in both tones. */
.ghc-repo-strip.ghc-repo-strip--inline { background: transparent; padding: 2px 8px; }
.ghc-input, .ghc-select, .ghc-textarea { border-radius: 10px; border: 1px solid transparent; background: var(--ghc-surface-2); color: var(--ghc-ink); font-size: 12.5px; }
.ghc-input, .ghc-select { padding: 8px 11px; }
.ghc-input::placeholder, .ghc-textarea::placeholder { color: var(--ghc-muted); opacity: 0.9; }
.ghc-select:focus-visible, .ghc-input:focus-visible, .ghc-textarea:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 1px; background: var(--ghc-bg); }

/* sections & channel rows */
.ghc-sidebar-scroll { padding: 8px 8px 14px; }
.ghc-section { padding: 0; }
.ghc-section + .ghc-section { border-top: 0; margin-top: 14px; padding-top: 0; }
.ghc-section-head { padding: 6px 10px 6px; }
.ghc-section-title { font-family: inherit; font-size: 11.5px; font-weight: 700; letter-spacing: 0.01em; text-transform: none; color: var(--ghc-muted); }
.ghc-btn-mini { border: 0; border-radius: 999px; min-height: 26px; padding: 3px 10px; background: var(--ghc-tint); color: var(--ghc-accent); font-size: 11px; font-weight: 600; }
.ghc-btn-mini:hover:not(:disabled) { background: var(--ghc-tint-strong); }
.ghc-icon-btn { width: 26px; padding: 0; background: transparent; color: var(--ghc-muted); font-size: 16px; font-weight: 500; line-height: 1; }
.ghc-icon-btn:hover:not(:disabled) { background: var(--ghc-hover); color: var(--ghc-ink); }
.ghc-section .ghc-list { padding: 0 2px; gap: 2px; display: flex; flex-direction: column; }
.ghc-item { border: 0; border-left: 0; border-radius: 10px; padding: 9px 10px; margin-bottom: 2px; gap: 2px; background: transparent; transition: background-color 140ms ease-out; }
.ghc-item:hover { background: var(--ghc-hover); }
.ghc-item.is-active { background: var(--ghc-tint); border-left: 0; }
.ghc-item.is-active .ghc-item-title { color: var(--ghc-accent); }
.ghc-item:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: -2px; border-radius: 10px; }
.ghc-item-title { font-size: 13.5px; font-weight: 600; letter-spacing: -0.005em; }
.ghc-item .ghc-meta { font-size: 11px; }
.ghc-num { font-family: inherit; font-size: 11px; font-weight: 600; color: var(--ghc-accent); }
.ghc-badge { border: 0; border-radius: 999px; padding: 2px 7px; background: var(--ghc-surface-2); color: var(--ghc-muted); font-family: inherit; font-size: 10px; font-weight: 700; line-height: 1.2; letter-spacing: 0.02em; }
.ghc-item.is-active .ghc-badge { background: var(--ghc-bg); }
.ghc-dot { background: var(--ghc-accent); }

/* conversation */
.ghc-main-slot { background: var(--ghc-bg); }
.ghc-thread-head { padding: 16px 20px 10px; border-bottom: 0; gap: 6px; background: var(--ghc-bg); }
.ghc-thread-title { font-size: 18px; font-weight: 700; letter-spacing: -0.015em; }
.ghc-thread-actions { gap: 6px; margin-top: 4px; }
.ghc-btn { border-radius: 10px; border: 1px solid var(--ghc-rule); background: var(--ghc-surface); min-height: 30px; padding: 5px 12px; font-weight: 600; }
.ghc-btn:hover:not(:disabled) { background: var(--ghc-hover); border-color: var(--ghc-rule-strong); }
.ghc-btn-ghost { border-color: transparent; background: transparent; }
.ghc-btn-primary { border: 0; border-radius: 999px; background: var(--ghc-accent); color: #fff; font-weight: 700; box-shadow: 0 3px 10px rgba(63, 102, 240, 0.32); }
.ghc-btn-primary:hover:not(:disabled) { background: var(--ghc-accent-hover); border-color: transparent; }
/* 14px top room: the floating action bar of the first message overhangs its
   row by 12px and must not be clipped by the scroll container's top edge. */
.ghc-scroll { padding: 14px 20px 16px; }
.ghc-topic-body { padding: 12px 14px; border: 0; border-radius: 14px; background: var(--ghc-tint); }
.ghc-thread-head.is-channel { padding-bottom: 10px; }
.ghc-thread-head.is-channel .ghc-thread-title { font-size: 17px; }
.ghc-divider { justify-content: center; margin: 16px 0 4px; border: 0; font-family: inherit; font-size: 10.5px; letter-spacing: 0.02em; text-transform: none; color: var(--ghc-muted); }
.ghc-divider::before, .ghc-divider::after { display: none; }
.ghc-msg { position: relative; display: flex; gap: 10px; padding: 8px 6px; margin: 0 -6px; border-radius: 12px; transition: background-color 140ms ease-out; }
.ghc-msg:hover, .ghc-msg:focus-within { background: var(--ghc-surface); }
.ghc-msg::before { display: none; }
.ghc-msg-avatar { flex: 0 0 28px; width: 28px; height: 28px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700; }
.ghc-msg-body { flex: 1; min-width: 0; }
.ghc-msg-head { display: flex; align-items: center; gap: 6px; min-width: 0; min-height: 28px; padding-right: 36px; }
.ghc-author { font-family: inherit; font-size: 12.5px; font-weight: 700; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* Author name is a button so the user card opens on focus too; looks like plain text. */
.ghc-author-wrap { position: relative; display: inline-flex; min-width: 0; }
button.ghc-author { appearance: none; border: 0; background: transparent; padding: 0; margin: 0; color: inherit; cursor: pointer; text-align: left; }
button.ghc-author:hover { color: var(--ghc-accent); }
button.ghc-author:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 2px; border-radius: 3px; }
/* Hover card */
.ghc-usercard { position: fixed; z-index: 1000; width: 280px; padding: 12px; display: flex; flex-direction: column; gap: 8px; background: var(--ghc-bg); border: 1px solid var(--ghc-rule-strong); border-radius: 14px; box-shadow: 0 10px 28px rgba(15, 23, 42, 0.14); }
.ghc-usercard-head { display: flex; align-items: center; gap: 10px; min-width: 0; }
.ghc-usercard-avatar { width: 40px; height: 40px; border-radius: 999px; flex: 0 0 40px; object-fit: cover; }
.ghc-usercard-avatar-fallback { display: inline-flex; align-items: center; justify-content: center; font-size: 16px; font-weight: 700; }
.ghc-usercard-id { min-width: 0; }
.ghc-usercard-name { font-size: 14px; font-weight: 700; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ghc-usercard-actions { display: flex; gap: 6px; }
.ghc-usercard-actions .ghc-btn-mini { text-decoration: none; }
.ghc-usercard-actions a.ghc-btn-mini { display: inline-flex; align-items: center; color: var(--ghc-muted); background: var(--ghc-hover); }
.ghc-msg-time { flex-shrink: 0; font-family: inherit; font-size: 11px; color: var(--ghc-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.ghc-msg .ghc-body-text { margin-top: 1px; font-size: 13px; line-height: 1.55; }
.ghc-composer { padding: 12px 20px 16px; gap: 6px; border-top: 1px solid var(--ghc-rule); background: var(--ghc-bg); }
.ghc-composer-head { padding: 0 2px; }
.ghc-label { font-family: inherit; text-transform: none; letter-spacing: 0.01em; font-size: 11.5px; font-weight: 600; }
.ghc-composer-hint { font-family: inherit; font-size: 10.5px; }
.ghc-textarea { border-radius: 14px; border-color: var(--ghc-rule); background: var(--ghc-surface); padding: 10px 12px; font-size: 13px; min-height: 70px; }
.ghc-composer-row { gap: 8px; }
.ghc-form { padding: 16px 20px; gap: 14px; }
.ghc-notice { margin: 8px 12px 0; padding: 9px 12px; border: 0; border-radius: 12px; background: var(--ghc-tint); }
.ghc-empty { padding: 28px 18px; font-size: 12.5px; }
.ghc-back { color: var(--ghc-accent); font-size: 12.5px; }

/* members & branches */
.ghc-members { padding: 16px 20px; gap: 20px; }
.ghc-member { border-bottom: 0; border-radius: 10px; padding: 6px; margin: 0 -6px; }
.ghc-member:hover { background: var(--ghc-surface); }
.ghc-member-name { font-family: inherit; font-size: 12.5px; font-weight: 600; }
.ghc-avatar { width: 26px; height: 26px; flex-basis: 26px; }
.ghc-branch-list { padding: 8px 8px; }
.ghc-branch { border-bottom: 0; border-radius: 10px; padding: 12px 12px; }
.ghc-branch:hover { background: var(--ghc-surface); }
.ghc-branch-name { font-family: inherit; font-size: 12.5px; font-weight: 600; }
.ghc-branch-msg { font-size: 12px; }
.ghc-header-action { border-radius: 999px; }

/* ---- Slack-like composer ---- */
.ghc-composer { padding: 10px 20px 12px; gap: 6px; border-top: 1px solid var(--ghc-rule); background: var(--ghc-bg); }
.ghc-composer-box { display: flex; flex-direction: column; gap: 2px; padding: 8px 8px 6px 10px; border: 1px solid var(--ghc-rule-strong); border-radius: 14px; background: var(--ghc-surface); transition: border-color 140ms ease-out, box-shadow 140ms ease-out; }
.ghc-composer-box:focus-within { border-color: var(--ghc-accent); box-shadow: 0 0 0 3px var(--ghc-tint); }
.ghc-composer .ghc-textarea { width: 100%; min-height: 44px; max-height: 200px; height: 44px; resize: none; padding: 4px 2px; border: 0; border-radius: 0; background: transparent; color: var(--ghc-ink); font-size: 13px; line-height: 1.5; outline: none; box-shadow: none; }
.ghc-composer .ghc-textarea:focus-visible { outline: none; background: transparent; }
.ghc-composer-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding-top: 2px; }
.ghc-composer-tools { display: inline-flex; align-items: center; gap: 2px; }
.ghc-tool { appearance: none; display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; border: 0; border-radius: 7px; background: transparent; color: var(--ghc-muted); font-family: inherit; font-size: 12px; font-weight: 700; cursor: pointer; transition: background-color 120ms ease-out, color 120ms ease-out; }
.ghc-tool:hover { background: var(--ghc-hover); color: var(--ghc-ink); }
.ghc-tool:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 1px; }
.ghc-tool svg { display: block; }
.ghc-composer-actions { display: inline-flex; align-items: center; gap: 8px; }
.ghc-draft-btn { width: 32px; height: 32px; border-radius: 999px; color: var(--ghc-accent); }
.ghc-draft-btn:hover:not(:disabled) { background: var(--ghc-tint); }
.ghc-send { appearance: none; display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 999px; background: var(--ghc-accent); color: #fff; cursor: pointer; box-shadow: 0 3px 10px rgba(63, 102, 240, 0.3); transition: background-color 120ms ease-out, opacity 120ms ease-out; }
.ghc-send:hover:not(:disabled) { background: var(--ghc-accent-hover); }
.ghc-send:active:not(:disabled) { transform: translateY(1px); }
.ghc-send:disabled { opacity: 0.3; background: var(--ghc-muted); box-shadow: none; cursor: not-allowed; }
.ghc-send:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 2px; }
.ghc-composer-foot { padding: 0 4px; color: var(--ghc-muted); font-size: 10.5px; }

/* ---- Slack-like message extras ---- */
.ghc-md { white-space: normal; }
.ghc-md p { margin: 0 0 5px; }
.ghc-md p:last-child { margin-bottom: 0; }
.ghc-md .ghc-inline-code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; background: var(--ghc-surface-2); border-radius: 5px; padding: 1px 5px; }
.ghc-md-link { color: var(--ghc-accent); text-decoration: underline; text-underline-offset: 2px; overflow-wrap: anywhere; }
.ghc-md-link:hover { color: var(--ghc-accent-hover); }
.ghc-md .ghc-mention { color: var(--ghc-accent); background: var(--ghc-tint); border-radius: 5px; padding: 0 4px; font-weight: 600; }
/* A @mention inside a message is the same clickable AuthorButton as the message head. */
.ghc-md .ghc-mention-wrap { display: inline; }
.ghc-md .ghc-mention-wrap .ghc-author-wrap { display: inline-flex; vertical-align: baseline; }
.ghc-md .ghc-mention-wrap button.ghc-author { font-size: inherit; font-weight: 600; color: var(--ghc-accent); background: var(--ghc-tint); border-radius: 5px; padding: 0 4px; }
.ghc-md .ghc-mention-wrap button.ghc-author:hover { background: var(--ghc-tint-strong); }
.ghc-codeblock { margin: 6px 0; padding: 10px 12px; border-radius: 10px; background: #1f2330; color: #e7eaf5; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; line-height: 1.55; overflow-x: auto; white-space: pre; }
.ghc-md-quote { margin: 4px 0; padding: 4px 10px; border-left: 3px solid var(--ghc-accent); background: var(--ghc-surface-2); border-radius: 0 8px 8px 0; color: var(--ghc-muted); }
.ghc-md-list { margin: 4px 0; padding-left: 20px; }
.ghc-md-list li { margin: 2px 0; }
.ghc-md-heading { margin: 6px 0 2px; font-weight: 700; font-size: 14px; }
/* Action bar floats over the message's top-right corner when the row is
   hovered or focused (Slack/Linear pattern), so the resting row carries
   only author + body + reactions. Emoji quick-reactions and text actions
   sit in one grouped pill separated by a hairline. */
.ghc-msg-actions { position: absolute; top: -12px; right: 0; z-index: 5; display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 2px; max-width: 100%; padding: 3px 4px; border: 1px solid var(--ghc-rule-strong); border-radius: 10px; background: var(--ghc-bg); box-shadow: 0 4px 14px rgba(15, 23, 42, 0.12); opacity: 0; transform: translateY(3px); pointer-events: none; transition: opacity 140ms ease-out, transform 140ms ease-out; }
.ghc-msg:hover .ghc-msg-actions, .ghc-msg:focus-within .ghc-msg-actions { opacity: 1; transform: translateY(0); pointer-events: auto; }
.ghc-msg-act, .ghc-react-btn { appearance: none; border: 0; background: transparent; color: var(--ghc-muted); font-family: inherit; line-height: 1; cursor: pointer; white-space: nowrap; transition: background-color 120ms ease-out, color 120ms ease-out; }
.ghc-msg-act { font-size: 11px; font-weight: 600; padding: 5px 7px; border-radius: 6px; }
.ghc-react-btn { font-size: 13px; padding: 4px 5px; border-radius: 6px; }
.ghc-msg-act:hover, .ghc-react-btn:hover { background: var(--ghc-hover); color: var(--ghc-ink); }
.ghc-msg-act:active, .ghc-react-btn:active { background: var(--ghc-active); }
.ghc-msg-act:disabled, .ghc-react-btn:disabled { opacity: 0.45; cursor: default; }
.ghc-msg-act-danger:hover { background: color-mix(in srgb, var(--ghc-danger) 12%, var(--ghc-bg)); color: var(--ghc-danger); }
.ghc-msg-actions-sep { width: 1px; height: 14px; margin: 0 3px; background: var(--ghc-rule); flex: 0 0 1px; }
/* Icon-only actions: square hit area, svg centred, no text metrics. */
.ghc-msg-act.ghc-msg-act-icon { width: 26px; height: 26px; padding: 0; display: inline-flex; align-items: center; justify-content: center; }
.ghc-msg-act-icon svg { display: block; }
.ghc-msg-act-reply { display: inline-flex; align-items: center; gap: 4px; padding: 5px 8px 5px 6px; }
.ghc-msg-act-reply svg { display: block; }
/* "More" menu hangs off the floating bar. The bar is the positioning context
   (it is already position:absolute), so the wrap is static and the menu
   anchors to the bar's right edge and drops just below it. */
.ghc-msg-actions .ghc-menu-wrap { position: static; }
.ghc-msg-menu { top: calc(100% + 6px); right: 0; left: auto; min-width: 150px; }
.ghc-menu-item svg { flex: 0 0 auto; color: var(--ghc-muted); }
.ghc-menu-item:hover svg { color: inherit; }
.ghc-menu-item-danger { color: var(--ghc-danger); }
.ghc-menu-item-danger svg { color: var(--ghc-danger); }
.ghc-menu-item-danger:hover { background: color-mix(in srgb, var(--ghc-danger) 12%, var(--ghc-bg)); }
.ghc-menu-item:disabled { opacity: 0.5; cursor: default; }
.ghc-msg-act:focus-visible, .ghc-react-btn:focus-visible, .ghc-reaction:focus-visible, .ghc-mention-item:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 1px; }
/* Reaction pills: emoji is the signal, count is tabular. */
.ghc-reactions { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
.ghc-reaction { appearance: none; display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--ghc-rule); background: var(--ghc-surface); color: var(--ghc-ink); border-radius: 999px; padding: 2px 8px 2px 6px; font-family: inherit; font-size: 11px; line-height: 1.4; cursor: pointer; transition: border-color 120ms ease-out, background-color 120ms ease-out; }
.ghc-reaction:hover { border-color: var(--ghc-accent); background: var(--ghc-tint); }
.ghc-reaction:active { background: var(--ghc-tint-strong); }
.ghc-reaction:disabled { opacity: 0.6; cursor: default; }
.ghc-reaction-emoji { font-size: 13px; line-height: 1; }
.ghc-reaction-count { font-weight: 600; font-variant-numeric: tabular-nums; color: var(--ghc-muted); }
.ghc-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.ghc-msg-avatar-empty { visibility: hidden; }
.ghc-bot-badge { font-size: 9px; font-weight: 700; letter-spacing: 0.04em; background: var(--ghc-tint); color: var(--ghc-accent); padding: 1px 5px; border-radius: 999px; }
.ghc-msg.is-grouped { padding-top: 2px; }
.ghc-msg-edit { margin-top: 4px; display: flex; flex-direction: column; gap: 6px; }
.ghc-edit-textarea { min-height: 64px; border: 1px solid var(--ghc-rule-strong); background: var(--ghc-bg); border-radius: 10px; padding: 8px 10px; resize: vertical; }
.ghc-msg-edit-actions { display: flex; justify-content: flex-end; gap: 6px; }
.ghc-send-text { width: auto; height: 26px; padding: 0 12px; border-radius: 999px; font-size: 11px; font-weight: 600; box-shadow: none; }
.ghc-mentions { display: flex; flex-wrap: wrap; gap: 4px; padding: 2px 2px 4px; }
.ghc-mention-item { appearance: none; border: 0; border-radius: 999px; background: var(--ghc-tint); color: var(--ghc-accent); font-size: 11px; font-weight: 600; padding: 3px 8px; cursor: pointer; }
.ghc-mention-item:hover { background: var(--ghc-tint-strong); }
.ghc-mention-agent { box-shadow: inset 0 0 0 1px var(--ghc-accent); }
.ghc-composer-flash { align-self: flex-start; font-size: 11.5px; color: var(--ghc-accent); background: var(--ghc-tint); border-radius: 999px; padding: 3px 10px; }
/* Touch devices have no hover: the bar rests open in flow beneath the body,
   so it never covers text and can wrap at narrow widths. */
@media (hover: none) { .ghc-msg-actions { position: static; opacity: 1; transform: none; pointer-events: auto; margin-top: 4px; justify-content: flex-start; padding: 0; border-color: transparent; background: transparent; box-shadow: none; } }
@media (prefers-reduced-motion: reduce) { .ghc-msg-actions, .ghc-msg, .ghc-msg-act, .ghc-react-btn, .ghc-reaction { transition: none; } }

/* ---- Slack-like threads ---- */
.ghc-thread-replies { margin-top: 8px; padding-left: 10px; border-left: 2px solid var(--ghc-rule); display: flex; flex-direction: column; gap: 2px; }
.ghc-thread-toggle { align-self: flex-start; appearance: none; border: 0; background: transparent; color: var(--ghc-accent); padding: 2px 4px; border-radius: 6px; font-size: 11.5px; font-weight: 700; cursor: pointer; }
.ghc-thread-toggle:hover { background: var(--ghc-tint); }
.ghc-thread-toggle:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 1px; }
.ghc-thread-replies .ghc-msg { padding: 6px 4px; margin: 0; border-radius: 10px; }
.ghc-thread-replies .ghc-msg-avatar { flex-basis: 24px; width: 24px; height: 24px; font-size: 11px; }
.ghc-thread-replies .ghc-author { font-size: 12px; }
.ghc-thread-replies .ghc-msg-actions { top: -10px; right: 0; }
.ghc-reply-banner { display: inline-flex; align-items: center; gap: 8px; align-self: flex-start; padding: 4px 10px; border-radius: 999px; background: var(--ghc-tint); color: var(--ghc-accent); font-size: 11.5px; font-weight: 600; }
.ghc-reply-banner { max-width: 100%; color: var(--ghc-ink); font-weight: 500; }
.ghc-reply-banner > svg { flex: 0 0 auto; color: var(--ghc-accent); }
.ghc-reply-banner-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ghc-reply-quote-toggle { display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto; margin-left: 2px; }
.ghc-reply-quote-toggle svg { display: block; }
.ghc-reply-quote-toggle[aria-pressed="true"] { background: var(--ghc-tint); color: var(--ghc-accent); }
/* "回复 @name" tag on a thread reply's author row. */
.ghc-reply-to { display: inline-flex; align-items: baseline; gap: 3px; font-size: 11px; color: var(--ghc-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ghc-reply-to-name { color: var(--ghc-accent); font-weight: 600; }
.ghc-reply-banner .ghc-msg-act { color: inherit; padding: 1px 6px; opacity: 0.85; flex: 0 0 auto; }
.ghc-reply-banner .ghc-msg-act:hover { background: var(--ghc-bg); color: var(--ghc-accent); }

/* ---- day dividers (Slack-style floating pill) ---- */
.ghc-day { position: sticky; top: 0; z-index: 4; display: flex; justify-content: center; margin: 14px 0 6px; pointer-events: none; }
.ghc-day-pill { pointer-events: auto; padding: 3px 12px; border: 1px solid var(--ghc-rule); border-radius: 999px; background: var(--ghc-bg); color: var(--ghc-ink); font-family: inherit; font-size: 11.5px; font-weight: 600; line-height: 1.5; box-shadow: 0 1px 4px rgba(15, 23, 42, 0.08); }
.ghc-scroll > .ghc-day:first-child { margin-top: -6px; }
.ghc-scroll > .ghc-topic + .ghc-day { margin-top: 10px; }

/* ---- thread reply link: icon + count + last replier ---- */
.ghc-thread-toggle { display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px 3px 6px; border-radius: 8px; font-size: 12px; font-weight: 600; }
.ghc-thread-toggle:hover { background: var(--ghc-tint); }
.ghc-thread-icon { flex: 0 0 auto; }
.ghc-thread-label { line-height: 1; }
.ghc-thread-last { display: inline-flex; align-items: center; gap: 4px; margin-left: 4px; padding-left: 8px; border-left: 1px solid var(--ghc-rule); }
.ghc-thread-avatar { width: 16px; height: 16px; flex-basis: 16px; font-size: 9px; font-weight: 700; }
.ghc-thread-when { color: var(--ghc-muted); font-size: 11px; font-weight: 500; font-variant-numeric: tabular-nums; }
.ghc-thread-caret { margin-left: 2px; color: var(--ghc-muted); font-size: 10px; line-height: 1; }

/* ---- reaction pills + picker (opened from the hover-bar smile toggle) ---- */
.ghc-reaction-picker { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; flex-basis: 100%; margin-top: 4px; padding: 4px; border: 1px solid var(--ghc-rule-strong); border-radius: 10px; background: var(--ghc-bg); box-shadow: 0 4px 14px rgba(15, 23, 42, 0.12); }
.ghc-reaction-option { appearance: none; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 7px; background: transparent; font-size: 16px; line-height: 1; cursor: pointer; transition: background-color 120ms ease-out, transform 120ms ease-out; }
.ghc-reaction-option:hover { background: var(--ghc-hover); transform: scale(1.12); }
.ghc-reaction-option:active { background: var(--ghc-active); transform: scale(0.96); }
.ghc-reaction-option:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 1px; }
.ghc-reaction-option-close { margin-left: auto; color: var(--ghc-muted); font-size: 14px; font-weight: 600; }
@media (prefers-reduced-motion: reduce) { .ghc-reaction-option, .ghc-day-pill { transition: none; } }

/* ---- centered form card (new issue / channel / edit) ---- */
.ghc-form-screen { flex: 1; min-height: 0; overflow-y: auto; display: flex; justify-content: center; align-items: flex-start; padding: 28px 24px 32px; background: var(--ghc-bg); }
.ghc-form-card { width: 100%; max-width: 620px; display: flex; flex-direction: column; gap: 20px; padding: 24px 26px; border: 1px solid var(--ghc-rule); border-radius: 18px; background: var(--ghc-surface); box-shadow: 0 8px 24px rgba(25, 32, 60, 0.06); }
.ghc-form-head { display: flex; flex-direction: column; gap: 6px; }
.ghc-form-kicker { font-size: 11.5px; color: var(--ghc-muted); overflow-wrap: anywhere; }
.ghc-form-title { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.015em; color: var(--ghc-ink); }
.ghc-form-sub { margin: 0; font-size: 12.5px; line-height: 1.55; color: var(--ghc-muted); }
.ghc-form-body { display: flex; flex-direction: column; gap: 16px; }
.ghc-form-body .ghc-field { gap: 6px; }
.ghc-form-body .ghc-label { font-size: 11.5px; font-weight: 600; }
.ghc-optional { margin-left: 4px; font-weight: 500; letter-spacing: 0; text-transform: none; font-size: 11px; color: var(--ghc-muted); }
.ghc-form-body .ghc-input, .ghc-form-body .ghc-textarea { background: var(--ghc-bg); border: 1px solid var(--ghc-rule); border-radius: 12px; }
.ghc-input-title { padding: 11px 12px; font-size: 16px !important; font-weight: 600; }
.ghc-form-textarea { min-height: 180px; resize: vertical; padding: 12px; line-height: 1.55; }
.ghc-form-textarea-sm { min-height: 96px; resize: vertical; padding: 12px; line-height: 1.55; }
.ghc-form-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 4px; }
.ghc-form-hint { font-size: 11px; color: var(--ghc-muted); }
.ghc-form-card .ghc-form-actions { display: flex; justify-content: flex-end; gap: 8px; margin-left: auto; }
.ghc-form-card .ghc-btn { min-height: 34px; padding: 7px 18px; border-radius: 999px; }

.ghc-show-closed { align-self: flex-start; margin: 4px 10px 0; appearance: none; border: 0; background: transparent; color: var(--ghc-muted); font-size: 11px; font-weight: 600; padding: 2px 4px; border-radius: 6px; cursor: pointer; }
.ghc-show-closed:hover { color: var(--ghc-accent); background: var(--ghc-tint); }
.ghc-show-closed:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 1px; }

.ghc-item-title { display: flex; align-items: center; gap: 4px; }
.ghc-item-title > .ghc-grow { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ghc-row-act { flex: 0 0 auto; width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; border-radius: 6px; color: var(--ghc-muted); cursor: pointer; opacity: 0; transition: opacity 120ms ease-out, background-color 120ms ease-out, color 120ms ease-out; }
.ghc-item:hover .ghc-row-act, .ghc-item:focus-within .ghc-row-act { opacity: 1; }
.ghc-row-act:hover { background: var(--ghc-bg); color: var(--ghc-accent); }
.ghc-row-act.is-on { color: var(--ghc-accent); }
.ghc-row-act:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 1px; }
@media (hover: none) { .ghc-row-act { opacity: 1; } }

.ghc-main.ghc-welcome { flex: 1; min-height: 0; align-items: center; justify-content: center; padding: 32px 24px; }
.ghc-welcome-inner { display: flex; flex-direction: column; align-items: center; gap: 16px; padding: 28px 32px; border-radius: 16px; background: var(--ghc-wash); border: 1px solid var(--ghc-rule); }
.ghc-welcome-mark { width: 48px; height: 48px; display: flex; align-items: center; justify-content: center; border-radius: 14px; background: var(--ghc-tint); color: var(--ghc-accent); }
.ghc-welcome-actions { display: flex; align-items: center; justify-content: center; gap: 14px; }
.ghc-welcome-btn { min-height: 34px; padding: 7px 16px; border-radius: 999px; }
.ghc-welcome-link { appearance: none; border: 0; background: transparent; color: var(--ghc-muted); font: inherit; font-size: 12.5px; font-weight: 600; padding: 6px 2px; border-radius: 6px; cursor: pointer; }
.ghc-welcome-link:hover { color: var(--ghc-accent); }
.ghc-welcome-link:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 2px; }

.ghc-agent-badge { font-size: 9px; font-weight: 700; letter-spacing: 0.04em; background: color-mix(in srgb, var(--ghc-accent) 16%, transparent); color: var(--ghc-accent); padding: 1px 5px; border-radius: 999px; }
.ghc-activity { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 16px 24px; display: flex; flex-direction: column; gap: 10px; }
.ghc-activity-item { display: flex; flex-direction: column; gap: 8px; padding: 12px 14px; border-radius: 14px; border: 1px solid var(--ghc-rule); background: var(--ghc-surface); }
.ghc-activity-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.ghc-activity-title { font-size: 12.5px; font-weight: 600; color: var(--ghc-ink); overflow-wrap: anywhere; }
.ghc-activity-body { max-height: 320px; overflow-y: auto; }
.ghc-activity-actions { display: flex; align-items: center; gap: 8px; }
.ghc-activity-link { color: var(--ghc-accent); font-size: 12px; font-weight: 600; text-decoration: none; border-radius: 6px; padding: 3px 4px; }
.ghc-activity-link:hover { text-decoration: underline; }
.ghc-activity-link:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 2px; }

.ghc-memory { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 16px 24px; display: flex; flex-direction: column; gap: 12px; }
.ghc-memory-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
.ghc-memory-tab { appearance: none; border: 0; background: transparent; color: var(--ghc-muted); font: inherit; font-size: 12px; font-weight: 600; padding: 5px 10px; border-radius: 999px; cursor: pointer; }
.ghc-memory-tab:hover { color: var(--ghc-ink); background: var(--ghc-hover); }
.ghc-memory-tab.is-active { color: var(--ghc-accent); background: var(--ghc-tint); }
.ghc-memory-tab:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 1px; }
.ghc-memory-slot { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; border: 1px solid var(--ghc-rule); border-radius: 14px; background: var(--ghc-surface); }
.ghc-memory-slot-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.ghc-memory-slot-label { font-size: 12.5px; font-weight: 700; color: var(--ghc-ink); }
.ghc-memory-slot-meta { margin-left: auto; font-size: 11px; color: var(--ghc-muted); }
.ghc-memory-textarea { width: 100%; box-sizing: border-box; min-height: 92px; resize: vertical; background: var(--ghc-bg); border: 1px solid var(--ghc-rule); border-radius: 10px; padding: 10px 12px; font: inherit; font-size: 12.5px; line-height: 1.55; color: var(--ghc-ink); }
.ghc-memory-textarea:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 1px; }
.ghc-memory-slot-foot { display: flex; align-items: center; gap: 8px; }
.ghc-memory-history { display: flex; flex-direction: column; gap: 4px; }
.ghc-memory-history summary { cursor: pointer; color: var(--ghc-muted); font-size: 11.5px; font-weight: 600; }
.ghc-memory-history-list { display: flex; flex-direction: column; gap: 4px; margin-top: 6px; }
.ghc-memory-rev { display: flex; align-items: flex-start; gap: 8px; padding: 6px 8px; border-radius: 8px; background: var(--ghc-bg); }
.ghc-memory-rev-text { flex: 1; min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 11.5px; color: var(--ghc-ink); max-height: 80px; overflow-y: auto; }

.ghc-memory-scope { display: flex; flex-direction: column; gap: 10px; }
.ghc-thread-context { margin: 8px 20px 0; border: 1px solid var(--ghc-rule); border-radius: 12px; background: var(--ghc-surface); flex-shrink: 0; }
.ghc-thread-context > summary { cursor: pointer; padding: 8px 12px; font-size: 11.5px; font-weight: 600; color: var(--ghc-muted); list-style: none; }
.ghc-thread-context > summary::-webkit-details-marker { display: none; }
.ghc-thread-context[open] > summary { color: var(--ghc-ink); border-bottom: 1px solid var(--ghc-rule); }
.ghc-thread-context-body { padding: 10px 12px 12px; display: flex; flex-direction: column; gap: 8px; }
.ghc-thread-context .ghc-memory-slot { padding: 10px 12px; border-radius: 12px; }



.ghc-inbox-page { height: 100%; min-height: 0; display: flex; flex-direction: column; background: var(--ghc-bg); }
.ghc-inbox-body { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 18px 24px; display: flex; flex-direction: column; gap: 18px; }
.ghc-inbox-section { display: flex; flex-direction: column; gap: 8px; }
.ghc-inbox-list { display: flex; flex-direction: column; gap: 6px; }
.ghc-inbox-row { display: flex; align-items: center; gap: 10px; padding: 9px 12px; border: 1px solid var(--ghc-rule); border-radius: 12px; background: var(--ghc-surface); }
.ghc-inbox-kind { flex: 0 0 auto; font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 999px; background: var(--ghc-tint); color: var(--ghc-accent); }
.ghc-inbox-main { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 2px; appearance: none; border: 0; background: transparent; padding: 0; text-align: left; color: inherit; font: inherit; border-radius: 6px; }
.ghc-inbox-main-button { cursor: pointer; }
.ghc-inbox-main-button:hover .ghc-inbox-title { color: var(--ghc-accent); }
.ghc-inbox-title { font-size: 12.5px; font-weight: 600; color: var(--ghc-ink); overflow-wrap: anywhere; }
.ghc-inbox-meta { font-size: 11px; color: var(--ghc-muted); }
.ghc-inbox-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 999px; background: var(--dsw-alias-brand-primary, #3f66f0); color: var(--dsw-alias-label-primary-foreground, #fff); font-size: 10px; font-weight: 700; line-height: 1; font-variant-numeric: tabular-nums; }

.ghc-inbox-entry { display: flex; align-items: center; gap: 8px; width: 100%; margin: 0 0 6px; padding: 7px 10px; appearance: none; border: 0; border-radius: 10px; background: transparent; color: var(--ghc-ink); font: inherit; font-size: 12.5px; font-weight: 600; text-align: left; cursor: pointer; }
.ghc-inbox-entry:hover { background: var(--ghc-hover); }
.ghc-inbox-entry:focus-visible { outline: 2px solid var(--ghc-accent); outline-offset: 1px; }
.ghc-inbox-entry-label { flex: 1; min-width: 0; }

@container ghc (max-width: 560px) {
  .ghc-body { flex-direction: column; }
  .ghc-body:not(.has-selection) .ghc-main-slot { display: none; }
  .ghc-body.has-selection .ghc-sidebar { display: none; }
  .ghc-sidebar { width: auto; flex: 1 1 auto; max-height: none; border-right: 0; border-bottom: 0; }
  .ghc-back { display: inline-flex; }
  .ghc-header { gap: 6px; padding: 10px 10px 8px; }
  .ghc-workspace-select { max-width: 150px; }
  .ghc-workspace-manual { flex-basis: 100%; }
  .ghc-sidebar-head { padding: 10px 12px; }
  .ghc-scroll { padding: 0 12px 12px; }
  .ghc-composer { padding: 8px 12px 10px; }
  .ghc-thread-head { padding: 10px 12px 10px; }
  .ghc-members { padding: 12px; }
  .ghc-branch { padding: 10px 12px; }
  .ghc-form-screen { padding: 16px 12px 20px; }
  .ghc-form-card { padding: 18px 16px; border-radius: 14px; gap: 16px; }
  .ghc-form-foot { flex-wrap: wrap; }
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
          className: 'ghc-item'
            + (selected === t.number ? ' is-active' : '')
            + (t.archived ? ' is-archived' : ''),
          'aria-current': selected === t.number ? 'true' : undefined,
          onClick: () => onSelect(t.number), title: t.title,
        },
          h('div', { className: 'ghc-item-kicker' },
            h('span', { className: 'ghc-num' }, '#' + t.number),
            h('span', { className: 'ghc-badge' }, t.isPull ? 'PR' : 'Issue'),
            t.state && t.state !== 'open' ? h('span', { className: 'ghc-badge' }, t.state) : null,
          ),
          h('div', { className: 'ghc-item-title' }, t.title),
          // Author + relative time, nothing else: the comment count is only
          // interesting once you are inside, and a wall-clock timestamp is the
          // noisiest way to say "recent". Full time stays on hover.
          h('div', { className: 'ghc-meta', title: t.updatedAt ? when(t.updatedAt) : undefined },
            '@' + t.author + (t.updatedAt ? ' · ' + relativeWhen(t.updatedAt) : '')),
        )),
      )
    }

    /**
     * Hover card for a message author. Shows what the panel itself knows:
     * avatar (collaborators only), @login, message count in this thread, and
     * two actions — mention them here, or open their profile on the provider.
     * No bio, no follow: that is the provider's job, not a chat panel's.
     */
    function UserCard({ facts, onMention, anchor }) {
      const [imgFailed, setImgFailed] = useState(false)
      const tone = avatarTone(facts.login)
      const avatar = facts.avatarUrl && !imgFailed
        ? h('img', { className: 'ghc-usercard-avatar', src: facts.avatarUrl, alt: '', onError: () => setImgFailed(true) })
        : h('span', { className: 'ghc-usercard-avatar ghc-usercard-avatar-fallback', 'aria-hidden': 'true', style: { background: tone[0], color: tone[1] } }, facts.login.slice(0, 1).toUpperCase())
      return h('div', { className: 'ghc-usercard', role: 'dialog', 'aria-label': '@' + facts.login, style: { top: anchor.top + 'px', left: anchor.left + 'px' } },
        h('div', { className: 'ghc-usercard-head' },
          avatar,
          h('div', { className: 'ghc-usercard-id', minWidth: 0 },
            h('div', { className: 'ghc-usercard-name' }, facts.displayName),
            h('div', { className: 'ghc-meta' }, '@' + facts.login),
          ),
        ),
        h('div', { className: 'ghc-meta' }, facts.messageCount + ' 条消息' + (facts.isMember ? ' · 成员' : '')),
        h('div', { className: 'ghc-usercard-actions' },
          h('button', { type: 'button', className: 'ghc-btn ghc-btn-mini', onClick: () => onMention(facts.login) }, '@ 提及'),
          h('a', { className: 'ghc-btn ghc-btn-mini', href: facts.profileUrl, target: '_blank', rel: 'noopener noreferrer' }, '主页 ↗'),
        ),
      )
    }

    /**
     * An author name that reveals its UserCard on hover (300 ms in, 200 ms
     * out) and on keyboard focus. Escape or an outside press closes it.
     */
    /**
     * Place the card in viewport coordinates from the button's rect: below it
     * by default, above when fewer than CARD_H px remain underneath, and
     * nudged left so it never runs off the right edge. Pure.
     */
    const USER_CARD_H = 150
    function userCardAnchor(rect, vw, vh) {
      const below = rect.bottom + 6
      const flip = below + USER_CARD_H > vh && rect.top - 6 - USER_CARD_H > 0
      const left = Math.max(8, Math.min(rect.left, vw - 288 - 8))
      return { top: flip ? rect.top - 6 - USER_CARD_H : below, left, flip }
    }

    function AuthorButton({ id, login, facts, onMention, cardId, setCardId }) {
      // Each button owns its card slot. Two buttons for the same person (the
      // message head and an @mention in the body, or two grouped messages)
      // must not share one open state, or every card pops at once.
      const key = id || 'a:' + login
      const open = cardId === key
      const btnRef = useRef(null)
      const [anchor, setAnchor] = useState(null)
      const enterTimer = useRef(null)
      const leaveTimer = useRef(null)
      const place = () => setAnchor(userCardAnchor(btnRef.current.getBoundingClientRect(), window.innerWidth, window.innerHeight))
      const show = () => { clearTimeout(leaveTimer.current); clearTimeout(enterTimer.current); enterTimer.current = setTimeout(() => { place(); setCardId(key) }, 300) }
      const hide = () => { clearTimeout(enterTimer.current); leaveTimer.current = setTimeout(() => setCardId(null), 200) }
      useEffect(() => () => { clearTimeout(enterTimer.current); clearTimeout(leaveTimer.current) }, [])
      // While open, follow the button as the list scrolls or the panel resizes.
      useEffect(() => {
        if (!open) return undefined
        const follow = () => place()
        window.addEventListener('scroll', follow, true)
        window.addEventListener('resize', follow)
        return () => { window.removeEventListener('scroll', follow, true); window.removeEventListener('resize', follow) }
      }, [open])
      return h('span', { className: 'ghc-author-wrap', onMouseEnter: show, onMouseLeave: hide },
        h('button', {
          ref: btnRef,
          type: 'button', className: 'ghc-author', 'aria-expanded': open ? 'true' : 'false',
          'data-ghc-popover-toggle': '',
          // Keyboard focus opens the card; a mouse click also focuses, and
          // must not re-open what the click just toggled.
          onFocus: (e) => { try { if (e.target.matches(':focus-visible')) show() } catch { show() } },
          onClick: () => { if (open) setCardId(null); else { place(); setCardId(key) } },
        }, '@' + login),
        open && facts && anchor ? h(UserCard, { facts, onMention, anchor }) : null,
      )
    }

    function ThreadView({ detail, loading, error, draft, setDraft, sending, onSend, onWake, wakeNote, onDraftReply, draftNote, channelActions, issueActions, onBack, repo, repoInfo, reactionsEnabled, viewerLogin, onRefresh, members, providerBase }) {
      const scrollRef = useRef(null)
      const draftRef = useRef(null)
      const menuRef = useRef(null)
      const [reactions, setReactions] = useState({})
      const [editingId, setEditingId] = useState(null)
      const [editDraft, setEditDraft] = useState('')
      const [busyId, setBusyId] = useState(null)
      const [flash, setFlash] = useState('')
      const [replyTarget, setReplyTarget] = useState(null)
      // "引用原文" on the reply banner: when on, the composer seeds the draft
      // with the answered message as a Markdown quote. Off by default — the
      // banner already shows what is being answered.
      const [quoteOriginal, setQuoteOriginal] = useState(false)
      const [collapsedThreads, setCollapsedThreads] = useState({})
      // Which message's reaction picker is open (one at a time). The standing
      // "＋" pill opens this; choosing an emoji calls doReact and closes it.
      const [pickerId, setPickerId] = useState(null)
      // Which message's "more" menu is open (one at a time). Opening one
      // closes the other; both close on outside press and Escape.
      const [menuId, setMenuId] = useState(null)
      useEffect(() => {
        if (menuId === null && pickerId === null) return undefined
        const onDown = (e) => {
          if (e.target && e.target.closest && e.target.closest('.ghc-msg-menu, .ghc-reaction-picker, .ghc-usercard, [data-ghc-popover-toggle]')) return
          setMenuId(null)
          setPickerId(null)
        }
        const onKey = (e) => { if (e.key === 'Escape') { setMenuId(null); setPickerId(null); setCardId(null) } }
        document.addEventListener('mousedown', onDown)
        document.addEventListener('keydown', onKey)
        return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
      }, [menuId, pickerId])
      const [cardId, setCardId] = useState(null)
      const [channelMenuOpen, setChannelMenuOpen] = useState(false)
      // Close the channel menu on outside click or Escape, like a native menu.
      useEffect(() => {
        if (!channelMenuOpen) return undefined
        const onDown = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setChannelMenuOpen(false) }
        const onKey = (e) => { if (e.key === 'Escape') setChannelMenuOpen(false) }
        document.addEventListener('mousedown', onDown)
        document.addEventListener('keydown', onKey)
        return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
      }, [channelMenuOpen])
      // Close it when switching to another thread too.
      useEffect(() => { setChannelMenuOpen(false) }, [detail ? detail.number : null])
      const messageCount = detail ? detail.comments.length : 0
      useEffect(() => {
        const el = scrollRef.current
        if (!el) return
        if (typeof el.scrollTo === 'function') el.scrollTo(0, el.scrollHeight)
        else el.scrollTop = el.scrollHeight
      }, [messageCount, detail ? detail.number : null, repo])
      // Grow the composer textarea like Slack's.
      useEffect(() => {
        const el = draftRef.current
        if (!el || !el.style) return
        el.style.height = 'auto'
        el.style.height = Math.min(200, Math.max(44, el.scrollHeight || 44)) + 'px'
      }, [draft])

      const say = (msg) => {
        setFlash(msg)
        if (typeof setTimeout === 'function') setTimeout(() => setFlash(''), 2600)
      }

      // Reactions are GitHub-only (Gitee has no reactions API).
      useEffect(() => {
        if (!detail || !reactionsEnabled || !repo) { setReactions({}); return undefined }
        let cancelled = false
        api('/reactions?repo=' + encodeURIComponent(repo) + '&number=' + encodeURIComponent(detail.number))
          .then((d) => { if (!cancelled) setReactions((d && d.reactions) || {}) })
          .catch(() => { if (!cancelled) setReactions({}) })
        return () => { cancelled = true }
      }, [repo, reactionsEnabled, detail ? detail.number : null, detail ? detail.comments.map((c) => c.id + ':' + c.body).join('|') : ''])

      const doReact = (commentId, content) => {
        if (!repo || !detail || busyId) return
        setBusyId('react:' + commentId)
        // Optimistic: flip the chip immediately, reconcile with the server result.
        setReactions((prev) => {
          const cur = prev[commentId] || []
          const existing = cur.find((x) => x.content === content)
          const next = existing
            ? cur.map((x) => x.content === content ? { ...x, count: x.count - 1 } : x).filter((x) => x.count > 0)
            : [...cur, { content, count: 1 }]
          return { ...prev, [commentId]: next }
        })
        api('/reaction', { method: 'POST', body: { repo, commentId, content } })
          .then((res) => {
            if (res && Array.isArray(res.reactions)) return res
            return api('/reactions?repo=' + encodeURIComponent(repo) + '&number=' + encodeURIComponent(detail.number))
          })
          .then((res) => {
            if (res && res.reactions && !Array.isArray(res.reactions)) setReactions(res.reactions)
            else if (res && Array.isArray(res.reactions)) setReactions((prev) => ({ ...prev, [commentId]: res.reactions }))
          })
          .catch((e) => {
            say(String((e && e.message) || e))
            api('/reactions?repo=' + encodeURIComponent(repo) + '&number=' + encodeURIComponent(detail.number))
              .then((d) => setReactions((d && d.reactions) || {}))
              .catch(() => {})
          })
          .then(() => setBusyId(null))
      }
      const copyLink = (c) => {
        const url = c.url || (detail && detail.thread ? detail.thread.url : '')
        if (!url) { say('没有可复制的链接'); return }
        const clip = typeof navigator !== 'undefined' && navigator.clipboard ? navigator.clipboard : null
        if (!clip || typeof clip.writeText !== 'function') { say('当前环境不支持复制'); return }
        clip.writeText(url).then(() => say('链接已复制')).catch(() => say('复制失败'))
      }
      const startEdit = (c) => { setEditingId(c.id); setEditDraft(c.body || '') }
      const saveEdit = (c) => {
        if (!repo || busyId || !editDraft.trim()) return
        setBusyId('edit:' + c.id)
        api('/comment/update', { method: 'POST', body: { repo, id: c.id, body: editDraft, replyTo: c.replyTo, agent: c.agent } })
          .then(() => { setEditingId(null); setEditDraft(''); if (typeof onRefresh === 'function') return onRefresh() })
          .catch((e) => say(String((e && e.message) || e)))
          .then(() => setBusyId(null))
      }
      const removeComment = (c) => {
        if (!repo || busyId) return
        const ok = typeof window !== 'undefined' && typeof window.confirm === 'function' ? window.confirm('删除这条评论？') : true
        if (!ok) return
        setBusyId('del:' + c.id)
        api('/comment/delete', { method: 'POST', body: { repo, id: c.id } })
          .then(() => { if (typeof onRefresh === 'function') return onRefresh() })
          .catch((e) => say(String((e && e.message) || e)))
          .then(() => setBusyId(null))
      }

      const wrapSelection = (marker) => {
        const el = draftRef.current
        const value = draft || ''
        const start = el && typeof el.selectionStart === 'number' ? el.selectionStart : value.length
        const end = el && typeof el.selectionEnd === 'number' ? Math.max(start, el.selectionEnd) : value.length
        const picked = value.slice(start, end) || '文本'
        const next = value.slice(0, start) + marker + picked + marker + value.slice(end)
        if (typeof setDraft === 'function') setDraft(next)
        if (el && typeof el.focus === 'function') el.focus()
      }

      const sendNow = () => {
        if (sending || !draft.trim()) return
        const target = replyTarget ? replyTarget.id : undefined
        // Pass the answered author along: the composer prefixes "@author" so
        // GitHub notifies them (the hidden reply marker never does). The draft
        // itself stays untouched so a failed send keeps the user's text.
        const targetAuthor = replyTarget ? replyTarget.author : undefined
        Promise.resolve(onSend(target, targetAuthor)).then(() => { setReplyTarget(null); setQuoteOriginal(false) }).catch(() => {})
      }
      const backButton = onBack ? h('button', { type: 'button', className: 'ghc-back', onClick: onBack }, '← 返回') : null
      if (loading && !detail) return h('div', { className: 'ghc-main' }, backButton, h(SkeletonList))
      if (error) return h('div', { className: 'ghc-main' }, backButton, h('div', { className: 'ghc-empty ghc-error' }, error))
      if (!detail) return h('div', { className: 'ghc-main' }, backButton, h('div', { className: 'ghc-empty' }, '选择一个频道'))
      const t = detail.thread
      const mentionMatch = /(?:^|\s)@([A-Za-z0-9_.-]*)$/.exec(draft || '')
      const people = Array.from(new Set([viewerLogin, t.author, ...detail.comments.map((c) => c.author)])).filter(Boolean)
      const mentionCandidates = mentionMatch
        ? people.filter((a) => a.toLowerCase().startsWith(mentionMatch[1].toLowerCase())).slice(0, 8)
        : []
      const addMention = (login) => {
        setDraft(String(draft || '').replace(/@[A-Za-z0-9_.-]*$/, '@' + login + ' '))
        if (draftRef.current && typeof draftRef.current.focus === 'function') draftRef.current.focus()
      }
      /** "@ 提及" from a user card or an inline mention: strip any half-typed @, append, focus. */
      const mentionSomeone = (login) => {
        setCardId(null)
        setDraft(String(draft || '').replace(/@[A-Za-z0-9_.-]*$/, '') + '@' + login + ' ')
        if (draftRef.current && typeof draftRef.current.focus === 'function') draftRef.current.focus()
      }
      /** Render a @login inside a Markdown body as the same interactive AuthorButton as the message head. */
      const mentionNode = (login, where) => h(AuthorButton, {
        id: 'm:' + where + ':' + login,
        login,
        facts: userCardFacts(login, detail.comments, members, providerBase),
        cardId, setCardId,
        onMention: mentionSomeone,
      })
      const addAgentMention = () => {
        if (!viewerLogin) return
        setDraft(String(draft || '').replace(/@[A-Za-z0-9_.-]*$/, '@' + viewerLogin + ' 🤖 '))
        if (draftRef.current && typeof draftRef.current.focus === 'function') draftRef.current.focus()
      }

      // Group flat comments into Slack-like threads using replyTo (hidden marker).
      const byId = new Map(detail.comments.map((c) => [c.id, c]))
      const rootIdOf = new Map()
      const roots = []
      const childrenOf = new Map()
      for (const c of detail.comments) {
        let cur = c
        let guard = 0
        while (cur && cur.replyTo && byId.has(cur.replyTo) && guard++ < 30) cur = byId.get(cur.replyTo)
        rootIdOf.set(c.id, cur.id)
        if (cur.id === c.id) roots.push(c)
        else {
         if (!childrenOf.has(cur.id)) childrenOf.set(cur.id, [])
         childrenOf.get(cur.id).push(c)
       }
     }
      const dividers = dayDividers(roots)

      const renderMessage = (c, idx, depth = 0) => {
        // Group against the previous ROOT, looked up by roots index. Reading
        // detail.comments[idx-1] here silently misattributed `prev` whenever a
        // reply sat in the flat list, since roots and comments then diverge.
        const prev = depth === 0 && idx > 0 ? roots[idx - 1] : null
        const t1 = prev ? Date.parse(prev.createdAt) : NaN
        const t2 = Date.parse(c.createdAt)
        const grouped = Boolean(depth === 0 && prev && prev.author === c.author && Number.isFinite(t1) && Number.isFinite(t2) && (t2 - t1) < 5 * 60 * 1000)
        const tone = avatarTone(c.author)
        const isMine = Boolean(viewerLogin && c.author === viewerLogin)
        const editing = editingId === c.id
        const items = reactions[c.id] || []
        return h('div', { key: c.id, className: 'ghc-msg' + (grouped ? ' is-grouped' : '') },
          grouped
            ? h('span', { className: 'ghc-msg-avatar ghc-msg-avatar-empty', 'aria-hidden': 'true' })
            : h('span', { className: 'ghc-msg-avatar', 'aria-hidden': 'true', style: { background: tone[0], color: tone[1] } }, String(c.author || '?').slice(0, 1).toUpperCase()),
          h('div', { className: 'ghc-msg-body' },
            grouped ? null : h('div', { className: 'ghc-msg-head' },
              h(AuthorButton, {
                id: 'h:' + c.id,
                login: c.author,
                facts: userCardFacts(c.author, detail.comments, members, providerBase),
                cardId, setCardId,
                onMention: mentionSomeone,
              }),
              c.agent ? h('span', { className: 'ghc-agent-badge' }, 'AGENT') : null,
              /\[bot\]$/.test(c.author) ? h('span', { className: 'ghc-bot-badge' }, 'BOT') : null,
              c.createdAt ? h('time', { className: 'ghc-msg-time', dateTime: c.createdAt, title: when(c.createdAt) }, relativeWhen(c.createdAt)) : null,
            ),
            editing
              ? h('div', { className: 'ghc-msg-edit' },
                  h('textarea', { className: 'ghc-textarea ghc-edit-textarea', value: editDraft, onChange: (e) => setEditDraft(e.target.value), 'aria-label': '编辑评论' }),
                  h('div', { className: 'ghc-msg-edit-actions' },
                    h('button', { type: 'button', className: 'ghc-btn ghc-btn-mini', onClick: () => { setEditingId(null); setEditDraft('') } }, '取消'),
                    h('button', { type: 'button', className: 'ghc-send ghc-send-text', disabled: busyId === 'edit:' + c.id || !editDraft.trim(), onClick: () => saveEdit(c) }, busyId === 'edit:' + c.id ? '保存中…' : '保存'),
                  ),
                )
              : h('div', { className: 'ghc-body-text ghc-md' }, renderMarkdown(c.body, 'm' + c.id + '-', { mention: mentionNode })),
            // Hover bar stays at ONE level: add-reaction, reply, and a "more"
            // menu. Quick emojis and the long tail of actions live one click
            // deeper so the bar never covers half a line in a 360px column.
            h('div', { className: 'ghc-msg-actions', role: 'toolbar', 'aria-label': '消息操作' },
              reactionsEnabled ? h('button', {
                type: 'button', className: 'ghc-msg-act ghc-msg-act-icon', title: '表情回应', 'aria-label': '添加表情回应',
                'aria-expanded': pickerId === c.id ? 'true' : 'false', disabled: busyId === 'react:' + c.id,
                'data-ghc-popover-toggle': '',
                onClick: () => { setMenuId(null); setPickerId((cur) => (cur === c.id ? null : c.id)) },
              }, h(SmilePlusIcon)) : null,
              h('button', { type: 'button', className: 'ghc-msg-act ghc-msg-act-reply', onClick: () => {
                const rid = rootIdOf.get(c.id) || c.id
                setReplyTarget({ id: rid, author: c.author, body: String(c.body || '') })
                if (draftRef.current && typeof draftRef.current.focus === 'function') draftRef.current.focus()
              } }, h(ReplyIcon), h('span', null, '回复')),
              h('span', { className: 'ghc-msg-actions-sep', 'aria-hidden': 'true' }),
              h('div', { className: 'ghc-menu-wrap' },
                h('button', {
                  type: 'button', className: 'ghc-msg-act ghc-msg-act-icon', title: '更多', 'aria-label': '更多操作',
                  'aria-haspopup': 'menu', 'aria-expanded': menuId === c.id ? 'true' : 'false',
                  'data-ghc-popover-toggle': '',
                  onClick: () => { setPickerId(null); setMenuId((cur) => (cur === c.id ? null : c.id)) },
                }, h(MoreIcon)),
                menuId === c.id ? h('div', { className: 'ghc-menu ghc-msg-menu', role: 'menu', 'aria-label': '更多操作' },
                  h('button', { type: 'button', className: 'ghc-menu-item', role: 'menuitem', onClick: () => { setMenuId(null); copyLink(c) } }, h(LinkIcon), '复制链接'),
                  isMine ? h('div', { className: 'ghc-menu-sep', role: 'separator' }) : null,
                  isMine ? h('button', { type: 'button', className: 'ghc-menu-item', role: 'menuitem', onClick: () => { setMenuId(null); startEdit(c) } }, h(EditIcon), '编辑') : null,
                  isMine ? h('button', { type: 'button', className: 'ghc-menu-item ghc-menu-item-danger', role: 'menuitem', disabled: busyId === 'del:' + c.id, onClick: () => { setMenuId(null); removeComment(c) } }, h(TrashIcon), '删除') : null,
                ) : null,
              ),
            ),
            // Reactions row: only the pills that exist. Adding one is the
            // smile toggle in the hover bar (same picker); no standing "＋"
            // pill at rest — it duplicated that button and always occupied a row.
            reactionsEnabled && (items.length || pickerId === c.id) ? h('div', { className: 'ghc-reactions' },
              items.map((r) => h('button', {
                key: r.content, type: 'button', className: 'ghc-reaction', title: '切换 ' + (REACTION_EMOJI[r.content] || r.content),
                disabled: busyId === 'react:' + c.id, onClick: () => doReact(c.id, r.content),
              },
                h('span', { className: 'ghc-reaction-emoji', 'aria-hidden': 'true' }, REACTION_EMOJI[r.content] || r.content),
                h('span', { className: 'ghc-reaction-count' }, r.count),
                h('span', { className: 'ghc-sr' }, (REACTION_EMOJI[r.content] || r.content) + ' ' + r.count),
              )),
              pickerId === c.id ? h('div', { className: 'ghc-reaction-picker', role: 'group', 'aria-label': '选择表情' },
                Object.keys(REACTION_EMOJI).map((content) => h('button', {
                  key: content, type: 'button', className: 'ghc-reaction-option', title: '用 ' + REACTION_EMOJI[content] + ' 回应', 'aria-label': '用 ' + REACTION_EMOJI[content] + ' 回应',
                  onClick: () => { setPickerId(null); doReact(c.id, content) },
                }, REACTION_EMOJI[content])),
                h('button', { type: 'button', className: 'ghc-reaction-option ghc-reaction-option-close', 'aria-label': '关闭', onClick: () => setPickerId(null) }, '×'),
              ) : null,
            ) : null,
            depth === 0 && (childrenOf.get(c.id) || []).length ? h('div', { className: 'ghc-thread-replies' },
              h('button', { type: 'button', className: 'ghc-thread-toggle', 'aria-expanded': collapsedThreads[c.id] ? 'false' : 'true', onClick: () => setCollapsedThreads((prev) => ({ ...prev, [c.id]: !prev[c.id] })) },
                h(ThreadIcon, { size: 14, className: 'ghc-thread-icon' }),
                h('span', { className: 'ghc-thread-label' }, (childrenOf.get(c.id) || []).length + ' 条回复'),
                (() => {
                  const kids = childrenOf.get(c.id) || []
                  const last = kids[kids.length - 1]
                  if (!last) return null
                  const tone = avatarTone(last.author)
                  return h('span', { className: 'ghc-thread-last', title: '最后回复 @' + last.author + ' · ' + when(last.createdAt) },
                    h('span', { className: 'ghc-msg-avatar ghc-thread-avatar', 'aria-hidden': 'true', style: { background: tone[0], color: tone[1] } }, String(last.author || '?').slice(0, 1).toUpperCase()),
                    h('span', { className: 'ghc-thread-when' }, relativeWhen(last.createdAt)),
                  )
                })(),
                h('span', { className: 'ghc-thread-caret', 'aria-hidden': 'true' }, collapsedThreads[c.id] ? '▸' : '▾'),
              ),
              collapsedThreads[c.id] ? null : (childrenOf.get(c.id) || []).map((r, ri) => renderMessage(r, ri, 1)),
            ) : null,
          ),
        )
      }


      return h('div', { className: 'ghc-main' },
        h('div', { className: 'ghc-thread-head' + (channelActions ? ' is-channel' : '') },
          backButton,
          // Row 1: star · name · ⋯ on the right. The ⋯ menu lives here, on the
          // title row, so the header never grows an actions row of its own.
          h('div', { className: 'ghc-thread-title' },
            channelActions && channelActions.onToggleSub ? h('button', {
              type: 'button',
              className: 'ghc-sub ' + (channelActions.subscribed ? 'is-on' : ''),
              title: channelActions.subscribed ? '取消订阅' : '订阅',
              'aria-label': (channelActions.subscribed ? '取消订阅 ' : '订阅 ') + t.title,
              'aria-pressed': channelActions.subscribed ? 'true' : 'false',
              onClick: channelActions.onToggleSub,
            }, channelActions.subscribed ? '★' : '☆') : null,
            // A channel's name already reads "#lobby"; the issue number is
            // storage detail, so only issue/PR threads show "#12 · title".
            h('span', { className: 'ghc-grow' }, channelActions ? t.title : '#' + t.number + ' · ' + t.title),
            // The panel only shows the conversation; open the full issue/PR
            // on the provider for diffs, checks and everything else.
            !channelActions && t.url ? h('a', {
              className: 'ghc-title-link', href: t.url, target: '_blank', rel: 'noreferrer noopener',
              title: openLinkTitle({ provider: repoProvider(repo), private: repoInfo && repoInfo.private, login: viewerLogin }),
              'aria-label': '在 ' + (repoProvider(repo) === 'gitee' ? 'Gitee' : 'GitHub') + ' 打开 ' + ('#' + t.number),
            }, '↗') : null,
            t.state !== 'open' ? h('span', { className: 'ghc-badge' }, t.state) : null,
            onWake || channelActions || issueActions ? h('div', { className: 'ghc-menu-wrap', ref: menuRef },
              h('button', {
                type: 'button', className: 'ghc-btn ghc-btn-ghost ghc-menu-btn',
                'aria-haspopup': 'menu', 'aria-expanded': channelMenuOpen ? 'true' : 'false', 'aria-label': '更多',
                onClick: () => setChannelMenuOpen((v) => !v),
              }, '⋯'),
              channelMenuOpen ? h('div', { className: 'ghc-menu', role: 'menu' },
                onWake ? h('button', { type: 'button', role: 'menuitem', className: 'ghc-menu-item', onClick: () => { setChannelMenuOpen(false); onWake() } }, '让 Agent 直接处理（不经审核）') : null,
                issueActions && issueActions.canClose ? h('button', { type: 'button', role: 'menuitem', className: 'ghc-menu-item', onClick: () => { setChannelMenuOpen(false); issueActions.onToggle() } }, issueActions.closed ? '重新打开' : (issueActions.isPull ? '关闭 PR' : '关闭 Issue')) : null,
                onWake && (channelActions || issueActions) ? h('div', { className: 'ghc-menu-sep', role: 'separator' }) : null,
                channelActions ? [
                  h('button', { key: 'edit', type: 'button', role: 'menuitem', className: 'ghc-menu-item', onClick: () => { setChannelMenuOpen(false); channelActions.onEdit() } }, '编辑频道'),
                  h('button', {
                    key: 'pin',
                    type: 'button', role: 'menuitemcheckbox', 'aria-checked': channelActions.pinned ? 'true' : 'false',
                    className: 'ghc-menu-item' + (channelActions.pinned ? ' is-checked' : ''),
                    onClick: () => { setChannelMenuOpen(false); channelActions.onTogglePin() },
                  }, h('span', { className: 'ghc-menu-check', 'aria-hidden': 'true' }, channelActions.pinned ? '✓' : ''), '置顶'),
                ] : null,
                // Archive is personal and local, so it is the one list action
                // every thread has — even where closing is not permitted.
                (channelActions || issueActions) ? h('div', { className: 'ghc-menu-sep', role: 'separator' }) : null,
                (channelActions || issueActions) ? h('button', {
                  type: 'button', role: 'menuitem',
                  className: 'ghc-menu-item',
                  onClick: () => { setChannelMenuOpen(false); (channelActions || issueActions).onArchive() },
                }, (channelActions || issueActions).archived ? '取消归档' : '归档') : null,
              ) : null,
            ) : null,
          ),
          // Row 2: a channel shows its topic as one quiet line (what Slack
          // does); an issue/PR thread shows its author and age. Never both.
          channelActions
            ? (t.body ? h('div', { className: 'ghc-topic', title: t.body }, t.body) : null)
            : h('div', { className: 'ghc-meta' }, (t.isPull ? 'PR' : 'Issue') + ' · @' + t.author + ' · ' + when(t.createdAt)),
        ),
        repo && detail ? h(ThreadContextPanel, {
          repo, number: detail.number,
          isChannel: Boolean(channelActions),
          rootOptions: channelActions
            ? roots.map((c) => ({ id: c.id, label: '@' + c.author + ' · ' + String(c.body || '').replace(/\s+/g, ' ').trim().slice(0, 36) }))
            : [],
        }) : null,
        h('div', { className: 'ghc-scroll', ref: scrollRef },
          // Issues keep the body as a card (it is the report itself); channels
          // already showed their topic in the header.
          !channelActions && t.body ? h('div', { className: 'ghc-topic ghc-topic-body' },
            h('div', { className: 'ghc-body-text ghc-md' }, renderMarkdown(t.body, 'topic-', { mention: mentionNode })),
          ) : null,
          roots.map((c, idx) => [
            dividers.has(idx) ? h('div', { key: 'd' + idx, className: 'ghc-day', role: 'separator', 'aria-label': dividers.get(idx) },
              h('span', { className: 'ghc-day-pill' }, dividers.get(idx)),
            ) : null,
            renderMessage(c, idx, 0),
          ]),
        ),
        h('div', { className: 'ghc-composer' },
          replyTarget ? h('div', { className: 'ghc-reply-banner', title: replyTarget.body },
            h(ReplyIcon),
            h('span', { className: 'ghc-reply-banner-text' }, replyBannerLabel(replyTarget)),
            h('button', {
              type: 'button', className: 'ghc-msg-act ghc-reply-quote-toggle', 'aria-pressed': quoteOriginal ? 'true' : 'false',
              title: quoteOriginal ? '不再引用原文' : '把对方的话以引用形式放进输入框',
              onClick: () => {
                const next = !quoteOriginal
                setQuoteOriginal(next)
                const body = String(replyTarget.body || '').trim()
                if (next && body && !String(draft || '').trim()) {
                  const clipped = body.length > 240 ? body.slice(0, 240).trimEnd() + '…' : body
                  setDraft('> ' + clipped.split('\n').join('\n> ') + '\n\n')
                }
                if (draftRef.current && typeof draftRef.current.focus === 'function') draftRef.current.focus()
              },
            }, h(QuoteIcon), '引用原文'),
            h('button', { type: 'button', className: 'ghc-msg-act', onClick: () => { setReplyTarget(null); setQuoteOriginal(false) } }, '取消'),
          ) : null,
          flash ? h('div', { className: 'ghc-composer-flash' }, flash) : null,
          h('div', { className: 'ghc-composer-box' },
            h('textarea', {
              ref: draftRef, rows: 1,
              className: 'ghc-textarea', value: draft, placeholder: '发消息到 ' + t.title, 'aria-label': '写评论',
              onChange: (e) => setDraft(e.target.value),
              onKeyDown: (e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); sendNow() }
              },
            }),
            mentionCandidates.length ? h('div', { className: 'ghc-mentions' },
              mentionCandidates.map((login) => h('button', {
                key: login, type: 'button', className: 'ghc-mention-item', onClick: () => addMention(login),
              }, '@' + login)),
              viewerLogin ? h('button', {
                key: '__agent__', type: 'button', className: 'ghc-mention-item ghc-mention-agent', onClick: addAgentMention,
              }, '我的 Agent') : null,
            ) : null,
            h('div', { className: 'ghc-composer-toolbar' },
              h('div', { className: 'ghc-composer-tools' },
                h('button', { type: 'button', className: 'ghc-tool', title: '提及成员', 'aria-label': '提及成员', onClick: () => setDraft((draft || '') + '@') }, h(AtIcon)),
                h('button', { type: 'button', className: 'ghc-tool', title: '加粗', 'aria-label': '加粗', onClick: () => wrapSelection('**') }, h(BoldIcon)),
                h('button', { type: 'button', className: 'ghc-tool', title: '斜体', 'aria-label': '斜体', onClick: () => wrapSelection('*') }, h(ItalicIcon)),
                h('button', { type: 'button', className: 'ghc-tool', title: '行内代码', 'aria-label': '行内代码', onClick: () => wrapSelection('`') }, h(CodeIcon)),
              ),
              h('div', { className: 'ghc-composer-actions' },
                draftNote ? h('span', { className: 'ghc-meta', role: 'status' }, draftNote) : null,
                sending ? h('span', { className: 'ghc-meta' }, '发送中…') : null,
                h('button', { type: 'button', className: 'ghc-send', disabled: sending || !draft.trim(), onClick: sendNow, title: '发送（⌘/Ctrl + Enter）', 'aria-label': '发送' }, h(SendIcon, { size: 16 })),
              ),
            ),
          ),
        ),
      )
    }

    /** Create a brand-new issue in the current repo (title required, body optional). */
    function Welcome({ onNewChannel, onNewIssue }) {
      return h('div', { className: 'ghc-main ghc-welcome' },
        h('div', { className: 'ghc-welcome-inner' },
          h('div', { className: 'ghc-welcome-mark' }, h(ChatIcon, { size: 22 })),
          h('div', { className: 'ghc-welcome-actions' },
            h('button', { type: 'button', className: 'ghc-btn ghc-btn-primary ghc-welcome-btn', onClick: onNewChannel }, '新建频道'),
            h('button', { type: 'button', className: 'ghc-welcome-link', onClick: onNewIssue }, '新建 Issue'),
          ),
        ),
      )
    }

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
        h('div', { className: 'ghc-form-screen' },
          h('div', { className: 'ghc-form-card' },
            h('div', { className: 'ghc-form-head' },
              h('h2', { className: 'ghc-form-title' }, '新建 Issue'),
            ),
            h('div', { className: 'ghc-form-body' },
              h('label', { className: 'ghc-field' },
                h('input', { className: 'ghc-input ghc-input-title', placeholder: '标题', 'aria-label': '标题', value: title, onChange: (e) => setTitle(e.target.value), autoFocus: true }),
              ),
              h('label', { className: 'ghc-field' },
                h('textarea', { className: 'ghc-textarea ghc-form-textarea', placeholder: '正文', 'aria-label': '正文', value: body, onChange: (e) => setBody(e.target.value) }),
              ),
              err ? h('div', { className: 'ghc-form-error' }, '创建失败：' + err) : null,
            ),
            h('div', { className: 'ghc-form-foot' },
              h('div', { className: 'ghc-form-actions' },
                h('button', { type: 'button', className: 'ghc-btn ghc-btn-ghost', onClick: () => onCancel && onCancel(), disabled: busy }, '取消'),
                h('button', { type: 'button', className: 'ghc-btn ghc-btn-primary', disabled: busy || !title.trim(), onClick: submit }, busy ? '创建中…' : '创建 Issue'),
              ),
            ),
          ),
        ),
      )
    }

    /** Slack-style channel list: each row is a channel issue in the chat repo. */
    function ChannelList({ channels, selected, onSelect, loading, error, onToggleSub, onPin }) {
      if (loading) return h(SkeletonList)
      if (error) return h('div', { className: 'ghc-empty ghc-error' }, error)
      if (!channels.length) return h('div', { className: 'ghc-empty' }, '还没有频道')
      return h('div', { className: 'ghc-list' },
        channels.map((c) => h('button', {
          key: c.number, type: 'button',
          className: 'ghc-item'
            + (selected === c.number ? ' is-active' : '')
            + (c.subscribed === false ? ' is-unsubscribed' : '')
            + (c.archived ? ' is-archived' : ''),
          'aria-current': selected === c.number ? 'true' : undefined,
          onClick: () => onSelect(c.number), title: c.title,
        },
          h('div', { className: 'ghc-item-title' },
            h('span', { className: 'ghc-grow' },
              c.pinned ? h('span', { className: 'ghc-badge', style: { marginRight: 6 } }, '置顶') : null,
              c.title,
              // A closed channel issue is the repo owner's doing, not this
              // viewer's archive; name it plainly and keep the two apart.
              c.state && c.state !== 'open' ? h('span', { className: 'ghc-badge', style: { marginLeft: 6 } }, '已关闭') : null,
              c.unread ? h('span', { className: 'ghc-dot', title: '有未读' }) : null,
            ),
            // Subscription shortcut on the row; the same action also lives in
            // the channel's ⋯ menu.
            onToggleSub && c.subscribed !== undefined ? h('span', {
              role: 'button', tabIndex: 0,
              className: 'ghc-sub ' + (c.subscribed ? 'is-on' : ''),
              title: c.subscribed ? '取消订阅这个频道' : '订阅这个频道',
              'aria-label': (c.subscribed ? '取消订阅 ' : '订阅 ') + c.title,
              'aria-pressed': c.subscribed ? 'true' : 'false',
              onClick: (e) => { e.stopPropagation(); onToggleSub(c) },
              onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onToggleSub(c) } },
            }, c.subscribed ? '★' : '☆') : null,
            onPin ? h('span', {
              role: 'button', tabIndex: 0,
              className: 'ghc-row-act' + (c.pinned ? ' is-on' : ''),
              title: c.pinned ? '取消置顶' : '置顶',
              'aria-label': (c.pinned ? '取消置顶 ' : '置顶 ') + c.title,
              'aria-pressed': c.pinned ? 'true' : 'false',
              onClick: (e) => { e.stopPropagation(); onPin(c) },
              onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onPin(c) } },
            }, h(PinIcon)) : null,
          ),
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
        h('div', { className: 'ghc-form-screen' },
          h('div', { className: 'ghc-form-card' },
            h('div', { className: 'ghc-form-head' },
              h('h2', { className: 'ghc-form-title' }, '新建频道'),
            ),
            h('div', { className: 'ghc-form-body' },
              h('label', { className: 'ghc-field' },
                h('input', { className: 'ghc-input ghc-input-title', placeholder: '频道名', 'aria-label': '频道名', value: title, onChange: (e) => setTitle(e.target.value), autoFocus: true }),
              ),
              h('label', { className: 'ghc-field' },
                h('textarea', { className: 'ghc-textarea ghc-form-textarea-sm', placeholder: 'Topic', 'aria-label': 'Topic', value: topic, onChange: (e) => setTopic(e.target.value) }),
              ),
              err ? h('div', { className: 'ghc-form-error' }, '创建失败：' + err) : null,
            ),
            h('div', { className: 'ghc-form-foot' },
              h('div', { className: 'ghc-form-actions' },
                h('button', { type: 'button', className: 'ghc-btn ghc-btn-ghost', onClick: () => onCancel && onCancel(), disabled: busy }, '取消'),
                h('button', { type: 'button', className: 'ghc-btn ghc-btn-primary', disabled: busy || !title.trim(), onClick: submit }, busy ? '创建中…' : '创建频道'),
              ),
            ),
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
        h('div', { className: 'ghc-form-screen' },
          h('div', { className: 'ghc-form-card' },
            h('div', { className: 'ghc-form-head' },
              h('h2', { className: 'ghc-form-title' }, '编辑频道'),
            ),
            h('div', { className: 'ghc-form-body' },
              h('label', { className: 'ghc-field' },
                h('input', { className: 'ghc-input ghc-input-title', placeholder: '频道名', 'aria-label': '频道名', value: title, onChange: (e) => setTitle(e.target.value) }),
              ),
              h('label', { className: 'ghc-field' },
                h('textarea', { className: 'ghc-textarea ghc-form-textarea-sm', placeholder: 'Topic', 'aria-label': 'Topic', value: topic, onChange: (e) => setTopic(e.target.value) }),
              ),
              err ? h('div', { className: 'ghc-form-error' }, '保存失败：' + err) : null,
            ),
            h('div', { className: 'ghc-form-foot' },
              h('div', { className: 'ghc-form-actions' },
                h('button', { type: 'button', className: 'ghc-btn ghc-btn-ghost', onClick: () => onCancel && onCancel(), disabled: busy }, '取消'),
                h('button', { type: 'button', className: 'ghc-btn ghc-btn-primary', disabled: busy || !title.trim(), onClick: submit }, busy ? '保存中…' : '保存'),
              ),
            ),
          ),
        ),
      )
    }

    /**
     * The repo status strip. One component, three weights:
     *   anchor    — full weight. Solid dot in accent, repo in ink, source
     *               label under it. This is where you are expected to be.
     *   deviated  — quiet. Hollow dot, repo in muted, "已切换" label, and a
     *               one-step way back when the project is known.
     *   none      — nothing rendered.
     * A wrong-repo comment is the costliest mistake in this panel, so the
     * state is stated, not implied by a select's value.
     */
    function RepoStatusStrip({ tone, label, showBack, backTo, repo, onBack, backLabel, variant }) {
      if (tone === 'none') return null
      const deviated = tone === 'deviated'
      const inline = variant === 'inline'
      return h('div', {
        className: 'ghc-repo-strip' + (inline ? ' ghc-repo-strip--inline' : '') + (deviated ? ' is-deviated' : ''),
        'data-tone': tone,
        role: 'status',
        // Read the visible label, so what a screen reader announces matches
        // what sighted users see (当前项目 / 默认 / 已切换).
        'aria-label': label + ' ' + repo,
      },
        h('span', { className: 'ghc-repo-dot', 'aria-hidden': 'true' }),
        h('div', { className: 'ghc-col ghc-grow' },
          h('div', { className: 'ghc-repo-line' },
            (() => {
              const repoUrl = repoWebUrl(repo)
              return repoUrl
                ? h('a', { className: 'ghc-repo-name', href: repoUrl, target: '_blank', rel: 'noreferrer noopener', title: '在 ' + (repo.startsWith('gitee:') ? 'Gitee' : 'GitHub') + ' 打开 ' + repo }, repo)
                : h('span', { className: 'ghc-repo-name', title: repo }, repo)
            })(),
          ),
          inline
            ? null
            : h('span', { className: 'ghc-meta ghc-repo-src' },
                label,
                deviated && backTo ? h('span', { className: 'ghc-repo-back-hint' }, ' · 项目仓库 ' + backTo) : null,
              ),
        ),
        showBack
          ? h('button', {
              type: 'button', className: 'ghc-btn ghc-btn-ghost ghc-repo-back',
              title: '回到当前项目 ' + backTo, onClick: onBack,
            }, backLabel || (inline ? '回到项目' : '← 回到当前项目'))
          : null,
      )
    }

    /**
     * The one place that answers "which workspace am I in, how did I get
     * here, how do I leave". A native select carrying the status strip's
     * look: a solid dot for the anchor (project / default), a hollow grey dot
     * for a manual pick, with the way back shown as a link beside it.
     */
    function WorkspacePicker({ repo, groups, strip, otherRepo, repoDraft, setRepoDraft, onPick, onOther, onCancelOther, onBack }) {
      const deviated = strip.tone === 'deviated'
      return h('div', { className: 'ghc-workspace' + (deviated ? ' is-deviated' : ''), 'data-tone': strip.tone || 'none' },
        h('div', { className: 'ghc-row' },
          h('span', { className: 'ghc-repo-dot', 'aria-hidden': 'true' }),
          h('select', {
            className: 'ghc-select ghc-workspace-select', 'aria-label': '工作区',
            title: strip.tone === 'anchor' && strip.label === '当前项目' ? '跟随当前项目的 git remote' : '切换工作区',
            value: otherRepo ? '__other__' : (repo || ''),
            onChange: (e) => { const v = e.target.value; if (v === '__other__') onOther(); else if (v) onPick(v) },
          },
            !repo ? h('option', { value: '' }, '选择工作区…') : null,
            groups.github.length ? h('optgroup', { key: 'github', label: 'GitHub' },
              groups.github.map((r) => h('option', { key: r, value: r }, r.replace(/^github:/i, '')))) : null,
            groups.gitee.length ? h('optgroup', { key: 'gitee', label: 'Gitee' },
              groups.gitee.map((r) => h('option', { key: r, value: r }, r.replace(/^gitee:/i, '')))) : null,
            h('option', { key: '__other__', value: '__other__' }, '其他工作区…'),
          ),
        ),
        otherRepo
          ? h('div', { className: 'ghc-row ghc-workspace-manual' },
              h('input', {
                className: 'ghc-input', placeholder: 'owner/name 或 gitee:owner/name', 'aria-label': '工作区', autoFocus: true,
                value: repoDraft, onChange: (e) => setRepoDraft(e.target.value),
                onKeyDown: (e) => { if (e.key === 'Enter') onPick(repoDraft.trim()); if (e.key === 'Escape') onCancelOther() },
              }),
              h('button', { type: 'button', className: 'ghc-btn', onClick: () => onPick(repoDraft.trim()) }, '打开'),
              h('button', { type: 'button', className: 'ghc-btn ghc-btn-ghost', onClick: onCancelOther }, '取消'),
            )
          : null,
      )
    }

    /** Members tab: repo collaborators + per-channel participants (who spoke). */
    function MembersPanel(props) {
      const [me, setMe] = useState(null)
      const [phase, setPhase] = useState('loading')
      const [error, setError] = useState('')
      const [facts, setFacts] = useState(repoStore.get())
      const [data, setData] = useState(null)
      const [channels, setChannels] = useState([])
      const [channelNumber, setChannelNumber] = useState('')

      useEffect(() => repoStore.subscribe(setFacts), [])

      // Same facts as the chat tab (single source of truth for the workspace).
      const repo = facts.repo || (me && (me.chatRepo || (me.repos && me.repos[0]))) || ''

      useEffect(() => {
        let cancelled = false
        ;(async () => {
          try {
            const d = await api('/me')
            if (cancelled) return
            setMe(d)
            if (!d.connected) throw new Error(d.error || '未连接代码托管账号')
            if (cancelled) return
            setPhase('ready')
          } catch (e) {
            if (!cancelled) { setError(String((e && e.message) || e)); setPhase('error') }
          }
        })()
        return () => { cancelled = true }
      }, [])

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

      const strip = repoStatus(facts)

      return h('div', { className: 'ghc-root' },
        h('div', { className: 'ghc-header' },
          h(ChatIcon, { size: 18 }),
          h('h2', { className: 'ghc-title' }, '仓库成员'),
          h('span', { className: 'ghc-grow' }),
          strip.tone === 'none'
            ? h('span', { className: 'ghc-meta ghc-repo', title: repo }, repo)
            : h(RepoStatusStrip, { ...strip, repo, onBack: repoStore.back, variant: 'inline' }),
        ),
        error ? h('div', { className: 'ghc-notice' }, error) : null,
        h('div', { className: 'ghc-members' },
          h('section', { className: 'ghc-col' },
            h('h3', { className: 'ghc-section-title' }, '仓库成员' + (data ? ' · ' + data.members.length : '')),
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
              h('option', { value: '' }, '选择频道'),
              channels.map((c) => h('option', { key: c.number, value: String(c.number) }, c.title)),
            ),
            channelNumber && data && data.participants
              ? h('div', { className: 'ghc-col' },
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

    const MEMORY_SCOPE_NAMES = { personal: '我的工作方式', workspace: '项目上下文', channel: '频道上下文', thread: '任务上下文' }
    const MEMORY_SLOT_NAMES = {
      personal: { reply_style: '回复风格', collab_rules: '协作规则', common_background: '常用背景' },
      workspace: { design_style: '设计风格与思路', requirements: '需求与边界', conventions: '约定', decisions: '关键决策' },
      channel: { purpose: '频道职责', standing_context: '常驻背景', decisions: '已定决议' },
      thread: { goal: '目标', status: '当前状态', open_questions: '未决问题', next_steps: '下一步' },
    }

    /** Long-term memory page: 我的工作方式 + 项目上下文 in one flowing document (no tabs). */
    function MemoryPanel() {
      const [facts, setFacts] = useState(repoStore.get())
      useEffect(() => repoStore.subscribe(setFacts), [])
      const [meRepo, setMeRepo] = useState('')
      const [contexts, setContexts] = useState([])
      const [drafts, setDrafts] = useState({})
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [busyKey, setBusyKey] = useState('')
      const [maxChars, setMaxChars] = useState(4000)
      const repo = facts.repo || meRepo

      useEffect(() => {
        let cancelled = false
        api('/me').then((d) => {
          if (!cancelled) setMeRepo((d && (d.chatRepo || (d.repos && d.repos[0]))) || '')
        }).catch(() => {})
        return () => { cancelled = true }
      }, [])

      useEffect(() => {
        let cancelled = false
        setError('')
        setLoading(true)
        const url = '/memory' + (repo ? '?repo=' + encodeURIComponent(repo) : '')
        api(url).then((d) => {
          if (cancelled) return
          const list = (d && Array.isArray(d.contexts)) ? d.contexts : []
          setContexts(list)
          setMaxChars((d && d.limits && d.limits.maxSlotChars) || 4000)
          const next = {}
          for (const ctx of list) for (const slot of ctx.slots || []) next[ctx.scope + ':' + slot.slot] = slot.content || ''
          setDrafts(next)
          setLoading(false)
        }).catch((e) => { if (!cancelled) { setError(String((e && e.message) || e)); setLoading(false) } })
        return () => { cancelled = true }
      }, [repo])

      const applyResult = (scope, d) => {
        if (!d || !Array.isArray(d.slots)) return
        setContexts((prev) => prev.map((ctx) => ctx.scope === scope ? { ...ctx, slots: d.slots } : ctx))
        setDrafts((prev) => {
          const next = { ...prev }
          for (const slot of d.slots) next[scope + ':' + slot.slot] = slot.content || ''
          return next
        })
      }
      const writeBody = (scope, slot) => ({ repo: scope === 'personal' ? undefined : repo, scope, slot })
      const saveSlot = (scope, slot) => {
        const key = scope + ':' + slot
        if (busyKey) return
        setBusyKey(key); setError('')
        api('/memory/write', { method: 'POST', body: { ...writeBody(scope, slot), content: drafts[key] ?? '' } })
          .then((d) => applyResult(scope, d))
          .catch((e) => setError(String((e && e.message) || e)))
          .finally(() => setBusyKey(''))
      }
      const restoreSlot = (scope, slot, index) => {
        const key = scope + ':' + slot
        if (busyKey) return
        setBusyKey(key); setError('')
        api('/memory/restore', { method: 'POST', body: { ...writeBody(scope, slot), index } })
          .then((d) => applyResult(scope, d))
          .catch((e) => setError(String((e && e.message) || e)))
          .finally(() => setBusyKey(''))
      }
      const strip = repoStatus(facts)

      return h('div', { className: 'ghc-root' },
        h('div', { className: 'ghc-header' },
          h(ChatIcon, { size: 18 }),
          h('h2', { className: 'ghc-title' }, '记忆'),
          h('span', { className: 'ghc-grow' }),
          repo && strip.tone !== 'none'
            ? h(RepoStatusStrip, { ...strip, repo, onBack: repoStore.back, variant: 'inline' })
            : (repo ? h('span', { className: 'ghc-meta ghc-repo', title: repo }, repo) : null),
        ),
        error ? h('div', { className: 'ghc-notice' }, error) : null,
        h('div', { className: 'ghc-memory' },
          loading && !contexts.length ? h('div', { className: 'ghc-empty' }, '正在读取…') : null,
          !loading && !contexts.length ? h('div', { className: 'ghc-empty' }, '还没有可编辑的记忆。') : null,
          contexts.map((ctx) => h('section', { key: ctx.scope, className: 'ghc-memory-scope' },
            h('h3', { className: 'ghc-section-title' }, ctx.label),
            (ctx.slots || []).map((slot) => {
              const key = ctx.scope + ':' + slot.slot
              const draft = drafts[key] ?? ''
              const changed = draft !== (slot.content || '')
              const revs = Array.isArray(slot.revisions) ? slot.revisions : []
              const shown = revs.slice(-5).reverse()
              return h('div', { key: slot.slot, className: 'ghc-memory-slot' },
                h('div', { className: 'ghc-memory-slot-head' },
                  h('span', { className: 'ghc-memory-slot-label' }, slot.label),
                  h('span', { className: 'ghc-memory-slot-meta' },
                    slot.updatedBy ? (slot.updatedBy === 'agent' ? 'Agent' : '你') + (slot.updatedAt ? ' · ' + relativeWhen(new Date(slot.updatedAt).toISOString()) : '') : ''),
                ),
                h('textarea', {
                  className: 'ghc-memory-textarea', value: draft, 'aria-label': slot.label,
                  onChange: (e) => setDrafts((prev) => ({ ...prev, [key]: e.target.value })),
                }),
                h('div', { className: 'ghc-memory-slot-foot' },
                  h('span', { className: 'ghc-meta' }, draft.length + '/' + maxChars),
                  h('span', { className: 'ghc-grow' }),
                  h('button', {
                    type: 'button', className: 'ghc-btn ghc-btn-mini ghc-btn-ghost',
                    disabled: busyKey === key || !changed || draft.length > maxChars,
                    onClick: () => saveSlot(ctx.scope, slot.slot),
                  }, busyKey === key ? '保存中…' : '保存'),
                ),
                revs.length ? h('details', { className: 'ghc-memory-history' },
                  h('summary', null, '历史 · ' + revs.length),
                  h('div', { className: 'ghc-memory-history-list' },
                    shown.map((rev, ri) => h('div', { key: ri, className: 'ghc-memory-rev' },
                      h('span', { className: 'ghc-meta' }, (rev.by === 'agent' ? 'Agent' : '你') + (rev.at ? ' · ' + when(new Date(rev.at).toISOString()) : '')),
                      h('span', { className: 'ghc-memory-rev-text' }, rev.content || '（空）'),
                      h('button', {
                        type: 'button', className: 'ghc-btn ghc-btn-mini ghc-btn-ghost', disabled: busyKey === key,
                        onClick: () => restoreSlot(ctx.scope, slot.slot, revs.length - 1 - ri),
                      }, '恢复'),
                    )),
                  ),
                ) : null,
              )
            }),
          )),
        ),
      )
    }

    /** Task context inline in the thread header: current thread goal/status/open questions/next steps. */
    function ThreadContextPanel({ repo, number, rootCommentId, isChannel, rootOptions }) {
      const [slots, setSlots] = useState([])
      const [drafts, setDrafts] = useState({})
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [busySlot, setBusySlot] = useState('')
      const [maxChars, setMaxChars] = useState(4000)
      const [selectedRoot, setSelectedRoot] = useState(rootCommentId || '')

      useEffect(() => { setSelectedRoot(rootCommentId || '') }, [repo, number, rootCommentId])

      useEffect(() => {
        if (!repo || number == null) return undefined
        let cancelled = false
        let url = '/memory?scope=thread&repo=' + encodeURIComponent(repo) + '&number=' + encodeURIComponent(number)
        if (selectedRoot) url += '&rootCommentId=' + encodeURIComponent(selectedRoot)
        setLoading(true); setError(''); setSlots([])
        api(url).then((d) => {
          if (cancelled) return
          const list = (d && Array.isArray(d.slots)) ? d.slots : []
          setSlots(list)
          const next = {}
          for (const slot of list) next[slot.slot] = slot.content || ''
          setDrafts(next)
          setMaxChars((d && d.limits && d.limits.maxSlotChars) || 4000)
          setLoading(false)
        }).catch((e) => { if (!cancelled) { setError(String((e && e.message) || e)); setLoading(false) } })
        return () => { cancelled = true }
      }, [repo, number, selectedRoot])

      const applyResult = (d) => {
        if (!d || !Array.isArray(d.slots)) return
        setSlots(d.slots)
        const next = {}
        for (const slot of d.slots) next[slot.slot] = slot.content || ''
        setDrafts(next)
      }
      const saveSlot = (slot) => {
        if (busySlot) return
        setBusySlot(slot); setError('')
        const body = { repo, number, scope: 'thread', slot, content: drafts[slot] ?? '' }
        if (selectedRoot) body.rootCommentId = selectedRoot
        api('/memory/write', { method: 'POST', body })
          .then(applyResult)
          .catch((e) => setError(String((e && e.message) || e)))
          .finally(() => setBusySlot(''))
      }

      // The box appears only once a slot has content — on issues AND on
      // channels. An empty "任务上下文" shell above the messages is a
      // placeholder that explains itself; it also sat on top of the first
      // message's hover actions. While loading, render nothing so no empty
      // box flashes.
      const hasContent = slots.some((s) => String((s && s.content) || '').trim())
      if (!hasContent && !error) return null

      return h('details', { className: 'ghc-thread-context' },
        h('summary', null, '任务上下文'),
        h('div', { className: 'ghc-thread-context-body' },
          error ? h('div', { className: 'ghc-notice' }, error) : null,
          isChannel && rootOptions && rootOptions.length ? h('select', {
            className: 'ghc-select', 'aria-label': '选择消息线程', value: selectedRoot,
            onChange: (e) => setSelectedRoot(e.target.value),
          },
            h('option', { value: '' }, '基础线程'),
            rootOptions.map((r) => h('option', { key: r.id, value: String(r.id) }, r.label)),
          ) : null,
          loading && !slots.length
            ? h('div', { className: 'ghc-meta' }, '正在读取…')
            : slots.map((slot) => {
                const draft = drafts[slot.slot] ?? ''
                const changed = draft !== (slot.content || '')
                return h('div', { key: slot.slot, className: 'ghc-memory-slot' },
                  h('div', { className: 'ghc-memory-slot-head' },
                    h('span', { className: 'ghc-memory-slot-label' }, slot.label),
                    h('span', { className: 'ghc-memory-slot-meta' },
                      slot.updatedBy ? (slot.updatedBy === 'agent' ? 'Agent' : '你') + (slot.updatedAt ? ' · ' + relativeWhen(new Date(slot.updatedAt).toISOString()) : '') : ''),
                  ),
                  h('textarea', {
                    className: 'ghc-memory-textarea', value: draft, 'aria-label': slot.label,
                    onChange: (e) => setDrafts((prev) => ({ ...prev, [slot.slot]: e.target.value })),
                  }),
                  h('div', { className: 'ghc-memory-slot-foot' },
                    h('span', { className: 'ghc-meta' }, draft.length + '/' + maxChars),
                    h('span', { className: 'ghc-grow' }),
                    h('button', {
                      type: 'button', className: 'ghc-btn ghc-btn-mini ghc-btn-ghost',
                      disabled: busySlot === slot.slot || !changed || draft.length > maxChars,
                      onClick: () => saveSlot(slot.slot),
                    }, busySlot === slot.slot ? '保存中…' : '保存'),
                  ),
                )
              }),
        ),
      )
    }

    /** Review feed: what the Agent replied / which threads it was woken for. */
    function AgentActivityPanel() {
      const [entries, setEntries] = useState([])
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [busyId, setBusyId] = useState(null)

      const load = () => api('/agent-activity')
        .then((d) => { setEntries((d && d.entries) || []); setError('') })
        .catch((e) => setError(String((e && e.message) || e)))
        .finally(() => setLoading(false))

      useEffect(() => {
        let cancelled = false
        const tick = () => api('/agent-activity')
          .then((d) => { if (!cancelled) { setEntries((d && d.entries) || []); setError(''); setLoading(false) } })
          .catch((e) => { if (!cancelled) { setError(String((e && e.message) || e)); setLoading(false) } })
        tick()
        const timer = setInterval(tick, 6000)
        return () => { cancelled = true; clearInterval(timer) }
      }, [])

      const remove = (e) => {
        if (!e || busyId) return
        if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm('删除这条 Agent 回复？')) return
        setBusyId(e.id)
        const p = Promise.resolve(e.commentId == null ? null : api('/comment/delete', { method: 'POST', body: { repo: e.repo, id: e.commentId } }))
        p.then(() => api('/agent-activity/forget', { method: 'POST', body: { id: e.id } }))
          .then(() => setEntries((prev) => prev.filter((x) => x.id !== e.id)))
          .catch((err) => setError(String((err && err.message) || err)))
          .finally(() => setBusyId(null))
      }

      return h('div', { className: 'ghc-root' },
        h('div', { className: 'ghc-header' },
          h(ChatIcon, { size: 18 }),
          h('h2', { className: 'ghc-title' }, 'Agent 动态' + (entries.length ? ' · ' + entries.length : '')),
          h('span', { className: 'ghc-grow' }),
          h('button', { type: 'button', className: 'ghc-btn ghc-btn-mini ghc-btn-ghost', onClick: load, title: '刷新' }, '刷新'),
        ),
        error ? h('div', { className: 'ghc-notice' }, error) : null,
        loading && !entries.length
          ? h('div', { className: 'ghc-empty' }, '正在读取…')
          : entries.length === 0
            ? h('div', { className: 'ghc-empty' }, '还没有 Agent 动态。')
            : h('div', { className: 'ghc-activity' },
                entries.map((e) => {
                  const iso = new Date(e.at).toISOString()
                  return h('article', { key: e.id, className: 'ghc-activity-item' },
                    h('div', { className: 'ghc-activity-head' },
                      e.kind === 'reply'
                        ? h('span', { className: 'ghc-agent-badge' }, 'AGENT')
                        : e.kind === 'memory'
                          ? h('span', { className: 'ghc-badge' }, '记忆')
                          : h('span', { className: 'ghc-badge' }, '唤醒'),
                      h('span', { className: 'ghc-activity-title ghc-grow' },
                        e.kind === 'memory'
                          ? '更新了记忆 · ' + (MEMORY_SCOPE_NAMES[e.scope] || e.scope) + ' · ' + ((MEMORY_SLOT_NAMES[e.scope] && MEMORY_SLOT_NAMES[e.scope][e.slot]) || e.slot)
                          : (e.kind === 'reply' ? '回复了 ' : '处理了 ') + e.repo + ' #' + e.number),
                      h('time', { className: 'ghc-meta', dateTime: iso, title: when(iso) }, relativeWhen(iso)),
                    ),
                    (e.kind === 'reply' || e.kind === 'memory') && e.body
                      ? h('div', { className: 'ghc-activity-body ghc-body-text ghc-md' }, renderMarkdown(e.body, 'act' + e.id + '-'))
                      : null,
                    e.kind === 'reply'
                      ? h('div', { className: 'ghc-activity-actions' },
                          e.url ? h('a', { className: 'ghc-activity-link', href: e.url, target: '_blank', rel: 'noreferrer' }, '打开评论') : null,
                          h('span', { className: 'ghc-grow' }),
                          e.commentId != null ? h('button', { type: 'button', className: 'ghc-btn ghc-btn-mini ghc-btn-ghost', disabled: busyId === e.id, onClick: () => remove(e) }, busyId === e.id ? '删除中…' : '删除回复') : null,
                        )
                      : null,
                  )
                }),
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
      const [draftNote, setDraftNote] = useState('')
      const [newOpen, setNewOpen] = useState(false)

      // Slack-like channel mode: one dedicated chat repo, issues carrying the
      // channel label are channels; their comment streams are the timelines.
      const [mode, setMode] = useState('threads')
      const modeRef = useRef('threads')
      const restoredRepoRef = useRef('')
      const listsForRef = useRef({ threads: '', channels: '' })
      // True once the user has chosen a mode by hand; the derived pick stops
      // forcing channel mode afterwards.
      const [modePinned, setModePinned] = useState(false)
      const [threadRepo, setThreadRepo] = useState('')
      const [channels, setChannels] = useState([])
      const [channelsLoading, setChannelsLoading] = useState(false)
      const [channelsError, setChannelsError] = useState('')
      const [newChannelOpen, setNewChannelOpen] = useState(false)
      const [editingChannel, setEditingChannel] = useState(false)
      // Collaborators, fetched once per repo: avatars and display names for
      // the user card. Non-collaborators simply fall back to the initial disc.
      const [members, setMembers] = useState([])
      // Repo facts (private? can the viewer push?) — one call per repo, cached Host-side.
      const [repoInfo, setRepoInfo] = useState(null)
      // Channel extras (stored in this browser's localStorage).
      const [searchInput, setSearchInput] = useState('')
      const [searchResults, setSearchResults] = useState(null)
      const [searching, setSearching] = useState(false)
      const [searchError, setSearchError] = useState('')
      const [readMap, setReadMap] = useState({})
      const [pinned, setPinned] = useState(() => pinnedStore().read())
      // Archive: "I am done looking at this" — local, per browser, like pin.
      const [archived, setArchived] = useState(() => archivedStore().read())
      const [showArchivedChannels, setShowArchivedChannels] = useState(false)
      const [showArchivedThreads, setShowArchivedThreads] = useState(false)
      const [showClosedThreads, setShowClosedThreads] = useState(false)
      const [inboxJump, setInboxJump] = useState(null)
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
        if (pick.repo !== repo) setRepo(pick.repo)
        if (pick.source !== repoSource) setRepoSource(pick.source)
        if (pick.source === 'project' && pick.repo !== threadRepo) setThreadRepo(pick.repo)
      }, [status.phase, status.chatRepo, status.repos, projectRepo, repoSource, repo, threadRepo, props && props.sessionId, modePinned])

      // Publish the facts so the branches and members tabs show the same
      // anchor / deviation state (the store dedupes identical updates).
      useEffect(() => {
        repoStore.set({ repo, repoSource, projectRepo, chatRepo: status.chatRepo || '' })
      }, [repo, repoSource, projectRepo, status.chatRepo])

      // A repo change (session switch, project remote, manual pick) starts fresh:
      // never carry a selected issue number from one repo into another.
      useEffect(() => {
        setSelected(null)
        setDetail(null)
        setEditingChannel(false)
        setSearchResults(null)
        setSearchError('')
      }, [repo])

      // Thread list for the chosen repository (always loaded alongside channels).
      useEffect(() => {
        if (!repo) { setThreads([]); setThreadsError(''); return undefined }
        let cancelled = false
        const load = async (initial) => {
          if (initial) { setThreadsLoading(true); setThreadsError('') }
          try {
            const d = await api('/threads?repo=' + encodeURIComponent(repo) + '&state=all')
            if (!cancelled) { listsForRef.current.threads = repo; setThreads(d.threads || []); setThreadsLoading(false) }
          } catch (e) {
            if (!cancelled) { setThreadsError(String((e && e.message) || e)); setThreadsLoading(false) }
          }
        }
        load(true)
        const timer = setInterval(() => { load(false) }, 5000)
        return () => { cancelled = true; clearInterval(timer) }
      }, [repo])

      // Load local-only channel extras (read markers; pins load via pinnedStore).
      useEffect(() => {
        if (typeof localStorage === 'undefined') return
        try {
          const r = JSON.parse(localStorage.getItem('dsh-relay/read') || '{}'); setReadMap(r && typeof r === 'object' ? r : {})
        } catch { /* ignore corrupt storage */ }
      }, [])

      // While a channel is open (and whenever new messages arrive in it), mark it read.
      // Keys are `${repo}#${number}` so different workspaces never collide.
      useEffect(() => {
        if (mode !== 'channels' || selected == null || !repo) return
        const key = repo + '#' + selected
        setReadMap((prev) => {
          const last = prev[key]
          if (last && Date.now() - last < 1500) return prev
          const next = { ...prev, [key]: Date.now() }
          try { localStorage.setItem('dsh-relay/read', JSON.stringify(next)) } catch { /* ignore */ }
          return next
        })
      }, [mode, selected, repo, detail ? detail.comments.length : 0])

      // Channel list (Slack-like) = issues carrying the channel label in the
      // CURRENT repo, whichever provider it belongs to.
      useEffect(() => {
        if (!repo) { setChannels([]); setChannelsError(''); setChannelsLoading(false); return undefined }
        let cancelled = false
        const load = async (initial) => {
          if (initial) { setChannelsLoading(true); setChannelsError('') }
          try {
            const d = await api('/channels?repo=' + encodeURIComponent(repo))
            if (!cancelled) { listsForRef.current.channels = repo; setChannels(d.channels || []); setChannelsLoading(false) }
          } catch (e) {
            if (!cancelled) { setChannelsError(String((e && e.message) || e)); setChannelsLoading(false) }
          }
        }
        load(true)
        const timer = setInterval(() => { load(false) }, 5000)
        return () => { cancelled = true; clearInterval(timer) }
      }, [repo, status.phase])
      useEffect(() => {
        if (!repo) { setMembers([]); setRepoInfo(null); return undefined }
        let cancelled = false
        setRepoInfo(null)
        api('/members?repo=' + encodeURIComponent(repo)).then((d) => { if (!cancelled) setMembers((d && d.members) || []) }).catch(() => {})
        api('/repo?repo=' + encodeURIComponent(repo)).then((d) => { if (!cancelled) setRepoInfo(d && d.repo ? d : null) }).catch(() => { if (!cancelled) setRepoInfo(null) })
        return () => { cancelled = true }
      }, [repo])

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
          es = new EventSource('/api/relay/events?repo=' + encodeURIComponent(repo) + '&number=' + selected)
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
        if (es && typeof es.addEventListener === 'function') es.addEventListener('thread', onThread)
        return () => { try { es.close() } catch { /* ignore */ } }
      }, [repo, selected])

      const selectThread = useCallback((num) => {
        // Re-clicking the row that is already open does nothing: no blank
        // flash, no refetch, no draft reset. Nothing here "deselects" — the
        // only way back to the list is the back button (narrow) or another row.
        if (num === selected) return
        setSelected(num)
        setDraft('')
        setSendError('')
        setWakeNote('')
        setDetail(null)
        setEditingChannel(false)
        try {
          if (num != null && repo && typeof localStorage !== 'undefined') {
            localStorage.setItem('dsh-relay:last:' + repo, JSON.stringify({ mode: modeRef.current, number: num }))
          }
        } catch { /* storage unavailable */ }
      }, [repo, selected])

      const selectChannel = useCallback((num) => {
        modeRef.current = 'channels'
        setMode('channels')
        setNewOpen(false); setNewChannelOpen(false);
        selectThread(num)
      }, [selectThread])

      const selectIssue = useCallback((num) => {
        modeRef.current = 'threads'
        setMode('threads')
        setNewOpen(false); setNewChannelOpen(false);
        selectThread(num)
      }, [selectThread])

      // Remember the last channel/issue per workspace and reopen it on entry.
      // Only once per repo, after both lists for that repo have loaded.
      const restoreKey = 'dsh-relay:last:' + (repo || '')
      useEffect(() => {
        if (!repo || restoredRepoRef.current === repo) return
        if (selected != null || newOpen || newChannelOpen || editingChannel) return
        if (channelsLoading || threadsLoading) return
        if (listsForRef.current.threads !== repo || listsForRef.current.channels !== repo) return
        restoredRepoRef.current = repo
        let last = null
        try {
          const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(restoreKey) : ''
          if (raw) last = JSON.parse(raw)
        } catch { last = null }
        const isOpen = (x) => x && x.state !== 'closed' && x.state !== 'rejected'
        if (last && last.number != null) {
          const numStr = String(last.number)
          if (last.mode === 'channels') {
            const c = channels.find((x) => String(x.number) === numStr)
            if (isOpen(c)) { selectChannel(c.number); return }
          } else {
            const t = threads.find((x) => String(x.number) === numStr)
            const dupChannel = channels.some((c) => String(c.number) === numStr)
            if (t && !dupChannel && isOpen(t)) { selectIssue(t.number); return }
          }
        }
        // No usable history yet: open the first open channel, else first open issue.
        const firstChannel = channels.find(isOpen)
        if (firstChannel) { selectChannel(firstChannel.number); return }
        const channelNums = new Set(channels.map((c) => String(c.number)))
        const firstThread = threads.find((x) => !channelNums.has(String(x.number)) && isOpen(x))
        if (firstThread) selectIssue(firstThread.number)
      }, [repo, selected, newOpen, newChannelOpen, editingChannel, channelsLoading, threadsLoading, channels, threads, selectChannel, selectIssue, restoreKey])

      // Left-sidebar inbox → open the target repo/thread in this panel.
      useEffect(() => {
        setInboxJump(inboxJumpStore.get())
        return inboxJumpStore.subscribe((target) => setInboxJump(target))
      }, [])

      useEffect(() => {
        if (!inboxJump || !inboxJump.repo) return
        if (inboxJump.repo !== repo) {
          if (inboxJump._applied) return
          inboxJumpStore.set({ ...inboxJump, _applied: true })
          setOtherRepo(false)
          setThreadRepo(inboxJump.repo)
          setRepo(inboxJump.repo)
          setRepoSource('manual')
          setSelected(null); setDetail(null); setEditingChannel(false); setNewOpen(false); setNewChannelOpen(false)
          return
        }
        if (channelsLoading || threadsLoading) return
        if (listsForRef.current.threads !== repo || listsForRef.current.channels !== repo) return
        const nstr = String(inboxJump.number)
        const c = channels.find((x) => String(x.number) === nstr)
        const t = threads.find((x) => String(x.number) === nstr)
        if (c) selectChannel(c.number)
        else if (t) selectIssue(t.number)
        inboxJumpStore.set(null)
      }, [inboxJump, repo, channelsLoading, threadsLoading, channels, threads, selectChannel, selectIssue])

      const send = useCallback(async (replyTo, replyAuthor) => {
        if (sending || !detail || !draft.trim()) return
        setSending(true); setSendError('')
        try {
          const body = replyBody(draft, replyTo, replyAuthor)
          const r = await api('/comment', { method: 'POST', body: { repo, number: detail.number, body, replyTo } })
          setDraft('')
          if (r && r.woke === false) setDraftNote('已发送，但没能唤醒 Agent：' + (r.wakeError || '没有活跃的 Session'))
          else if (r && r.woke === true) setDraftNote('已发送，已唤醒 Agent 处理')
          else setDraftNote('')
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

      // One step back to the anchor. Clears the manual pick so the derived
      // effect re-follows the Session's own project (or, in a non-git Session,
      // the configured default) — whichever is the anchor.
      const backToProject = useCallback(() => {
        const anchor = projectRepo
          ? { repo: projectRepo, source: 'project' }
          : status.chatRepo ? { repo: status.chatRepo, source: 'default' } : null
        if (!anchor) return
        setThreadRepo(anchor.repo); setRepo(anchor.repo); setRepoSource(anchor.source)
        setSelected(null); setDetail(null); setEditingChannel(false); setSearchResults(null)
        setOtherRepo(false); setRepoDraft('')
        setNewOpen(false); setNewChannelOpen(false);
      }, [projectRepo, status.chatRepo])

      // Let the branches / members tabs trigger the same action.
      useEffect(() => repoStore.onBack(backToProject), [backToProject])

      const changeIssueState = (state) => {
        if (!detail) return
        api('/issue/state', { method: 'POST', body: { repo, number: detail.number, state } })
          .then(() => api('/thread?repo=' + encodeURIComponent(repo) + '&number=' + selected))
          .then((d) => setDetail(d))
          .then(() => api('/threads?repo=' + encodeURIComponent(repo) + '&state=all'))
          .then((d) => setThreads(d.threads || []))
          .catch((e) => setSendError(String((e && e.message) || e)))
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
        const next = togglePinned(prev, num)
        pinnedStore().write(next)
        return next
      })
      // Archiving from inside a thread also leaves it, so the main slot does
      // not keep showing something the list just hid.
      const toggleArchive = (num) => {
        setArchived((prev) => {
          const next = toggleArchived(prev, num)
          archivedStore().write(next)
          return next
        })
      }
      const archiveAndLeave = (num) => {
        toggleArchive(num)
        if (selected != null && String(selected) === String(num)) { setSelected(null); setDetail(null) }
      }
      const onChannelEdited = useCallback((issue) => {
        setEditingChannel(false)
        if (!issue) return
        setSelected(issue.number)
        api('/thread?repo=' + encodeURIComponent(repo) + '&number=' + issue.number)
          .then((d) => setDetail(d))
          .catch(() => {})
        api('/channels?repo=' + encodeURIComponent(repo)).then((d) => setChannels(d.channels || [])).catch(() => {})
      }, [repo])

      // Hooks must run on every render, so this useCallback stays above the
      // loading-state early return. It only needs repo/status/channels, all of
      // which exist before the panel is ready.
      const myLoginEarly = (() => {
        const p = repoProvider(repo, status.provider)
        const v = (status.viewers && status.viewers[p]) || (p === (status.provider || 'github') ? status.viewer : null)
        return (v && v.login) || ''
      })()
      const toggleSubscription = useCallback((c) => {
        const login = myLoginEarly
        if (!login) return
        const next = !c.subscribed
        // Optimistic: flip locally, roll back on failure.
        setChannels((prev) => prev.map((x) => x.number === c.number
          ? { ...x, assignees: next ? [...new Set([...(x.assignees || []), login])] : (x.assignees || []).filter((l) => l !== login) }
          : x))
        api('/subscribe', { method: 'POST', body: { repo, number: c.number, on: next } })
          .then((d) => { if (d && d.thread) setChannels((prev) => prev.map((x) => x.number === c.number ? { ...x, assignees: d.thread.assignees || [] } : x)) })
          .catch((e) => {
            setChannels((prev) => prev.map((x) => x.number === c.number ? { ...x, assignees: c.assignees || [] } : x))
            setStatus((s) => ({ ...s, error: String((e && e.message) || e) }))
          })
      }, [repo, myLoginEarly])

      if (status.phase === 'loading') return h('div', { className: 'ghc-root' }, h('div', { className: 'ghc-empty' }, '正在连接…'))

      const connected = status.connected
      const repos = status.repos || []
      // Which provider this repo routes to, and who "I" am there. Needed by
      // the subscription view below, so declared before it (TDZ).
      const currentProvider = repoProvider(repo, status.provider)
      const currentViewer = (status.viewers && status.viewers[currentProvider])
        || (currentProvider === (status.provider || 'github') ? status.viewer : null)
      const channelKey = (num) => repo + '#' + num
      // "Subscribed" is server-side (the viewer is an assignee). The list shows
      // every channel the viewer can see; subscription only orders and tones it.
      const myLogin = (currentViewer && currentViewer.login) || ''
      const isSubscribed = (c) => !myLogin || !Array.isArray(c.assignees) || c.assignees.includes(myLogin)
      const isArchivedKey = (num) => archived.includes(channelKey(num))
      const isPinnedKey = (num) => pinned.includes(channelKey(num))
      const channelView = channels
        .map((c) => {
          const key = channelKey(c.number)
          return {
            ...c,
            pinned: pinned.includes(key),
            archived: archived.includes(key),
            unread: c.updatedAt ? (!readMap[key] || Date.parse(c.updatedAt) > readMap[key]) : false,
            subscribed: isSubscribed(c),
          }
        })
        // Pinned first, then subscribed, then the rest; unread within each group.
        .sort((a, b) => ((b.unread ? 1 : 0) - (a.unread ? 1 : 0)))
      const sortedChannels = sortForList(channelView, isPinnedKey, isArchivedKey)

      const strip = repoStatus({ repo, repoSource, projectRepo, chatRepo: status.chatRepo })
      const hasMain = selected != null || newOpen || newChannelOpen || (editingChannel && !!detail)
      // Channels are issues too — keep them out of the Issue/PR section so the
      // same item is never listed twice. (While channels load, show all.)
      const issueThreads = channelsLoading
        ? threads
        : threads.filter((t) => !channels.some((c) => String(c.number) === String(t.number)))
      const isClosedState = (st) => st === 'closed' || st === 'rejected'
      // Two independent hides, deliberately separate:
      //   archived (local) — "I am done looking at this"; channels and issues alike.
      //   closed (GitHub)  — the issue's real state; channels never have it.
      const chParts = partitionByArchive(sortedChannels, isArchivedKey)
      const visibleChannelView = showArchivedChannels ? sortedChannels : chParts.visible
      const archivedChannelCount = chParts.archived.length
      const threadRows = issueThreads.map((t) => ({ ...t, archived: archived.includes(channelKey(t.number)) }))
      const sortedThreads = sortForList(threadRows, isPinnedKey, isArchivedKey)
      const thParts = partitionByArchive(sortedThreads, isArchivedKey)
      const shownThreads = showArchivedThreads ? sortedThreads : thParts.visible
      const openThreads = shownThreads.filter((t) => !isClosedState(t.state))
      const closedThreads = shownThreads.filter((t) => isClosedState(t.state))
      const visibleThreads = showClosedThreads ? [...openThreads, ...closedThreads] : openThreads
      const closedThreadCount = closedThreads.length
      const archivedThreadCount = thParts.archived.length

      // Group workspace options by provider; the current/project repo always included.
      const workspaceList = []
      if (repo) workspaceList.push(repo)
      if (projectRepo && !workspaceList.includes(projectRepo)) workspaceList.push(projectRepo)
      for (const r of repos) if (!workspaceList.includes(r)) workspaceList.push(r)
      const workspaceGroups = { github: [], gitee: [] }
      for (const r of workspaceList) workspaceGroups[repoProvider(r, status.provider)].push(r)

      return h('div', { className: 'ghc-root' },
        h('div', { className: 'ghc-header' },
          h(ChatIcon, { size: 20 }),
          h('h2', { className: 'ghc-title' }, '接力'),
          h('span', { className: 'ghc-grow' }),
          // Navigation lives in the host's right-sidebar tab strip (聊天 / 分支 /
          // 成员 / 动态 / 记忆 are each a registered tab), so the header carries
          // no overflow menu. The signed-in identity is quiet status, not an action.
          connected && currentViewer
            ? h('span', { className: 'ghc-identity', title: '以 @' + currentViewer.login + ' 身份', 'aria-label': '当前身份 @' + currentViewer.login }, '@' + currentViewer.login)
            : null,
        ),
        !connected ? h('div', { className: 'ghc-notice' },
          '未连接代码托管账号' + (status.error ? '：' + status.error : '') + '。请检查插件配置的访问令牌或登录状态后重载插件。',
        ) : null,
        h('div', { className: 'ghc-body' + (hasMain ? ' has-selection' : '') },
          h('div', { className: 'ghc-sidebar' },
            h('div', { className: 'ghc-sidebar-head' },
              h(WorkspacePicker, {
                repo, groups: workspaceGroups, strip, otherRepo, repoDraft, setRepoDraft,
                onOther: () => { setOtherRepo(true); setRepoDraft('') },
                onCancelOther: () => { setOtherRepo(false); setRepoDraft('') },
                onPick: (nr) => {
                  if (!nr) return
                  setOtherRepo(false)
                  // Re-picking the anchor is the same as "back": restore its source.
                  if (strip.anchor && nr === strip.anchor.repo) { backToProject(); return }
                  if (!/^(?:(?:github|gitee):)?[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(nr)) { setStatus((s) => ({ ...s, error: '仓库格式应为 owner/name' })); return }
                  setThreadRepo(nr); setRepo(nr); setRepoSource('manual'); setSelected(null); setDetail(null); setEditingChannel(false); setSearchResults(null); setNewOpen(false); setNewChannelOpen(false);
                },
                onBack: backToProject,
              }),
            ),
            h('div', { className: 'ghc-sidebar-scroll' },
                  h('button', {
                    type: 'button', className: 'ghc-inbox-entry',
                    onClick: () => { if (props && typeof props.openInbox === 'function') props.openInbox() },
                  }, h(InboxIcon, { size: 16 }), h('span', { className: 'ghc-inbox-entry-label' }, '收件箱'), h(InboxBadge)),
                  h('section', { className: 'ghc-section' },
                    h('div', { className: 'ghc-section-head' },
                      h('h3', { className: 'ghc-section-title' }, '频道' + (visibleChannelView.length ? ' · ' + visibleChannelView.length : '')),
                      h('button', { type: 'button', className: 'ghc-btn ghc-btn-mini ghc-icon-btn', 'aria-label': '新建频道', title: '新建频道', 'aria-expanded': newChannelOpen, onClick: () => { modeRef.current = 'channels'; setMode('channels'); setNewChannelOpen(true); setNewOpen(false); selectThread(null) } }, '+'),
                    ),
                    h(ChannelList, { channels: visibleChannelView, selected: mode === 'channels' ? selected : null, onSelect: selectChannel, loading: channelsLoading, error: channelsError, onPin: (c) => togglePin(channelKey(c.number)) }),
                    archivedChannelCount ? h('button', { type: 'button', className: 'ghc-show-closed', onClick: () => setShowArchivedChannels((v) => !v) }, showArchivedChannels ? '隐藏已归档' : '已归档 · ' + archivedChannelCount) : null,
                  ),
                  h('section', { className: 'ghc-section' },
                    h('div', { className: 'ghc-section-head' },
                      h('h3', { className: 'ghc-section-title' }, 'Issue / PR' + (visibleThreads.length ? ' · ' + visibleThreads.length : '')),
                      h('button', { type: 'button', className: 'ghc-btn ghc-btn-mini ghc-icon-btn', 'aria-label': '新建 Issue', title: '新建 Issue', 'aria-expanded': newOpen, onClick: () => { modeRef.current = 'threads'; setMode('threads'); setNewOpen(true); setNewChannelOpen(false); selectThread(null) } }, '+'),
                    ),
                    h(ThreadList, { threads: visibleThreads, selected: mode === 'threads' ? selected : null, onSelect: selectIssue, loading: threadsLoading, error: threadsError }),
                    archivedThreadCount ? h('button', { type: 'button', className: 'ghc-show-closed', onClick: () => setShowArchivedThreads((v) => !v) }, showArchivedThreads ? '隐藏已归档' : '已归档 · ' + archivedThreadCount) : null,
                    closedThreadCount ? h('button', { type: 'button', className: 'ghc-show-closed', onClick: () => setShowClosedThreads((v) => !v) }, showClosedThreads ? '隐藏已关闭' : '已关闭 · ' + closedThreadCount) : null,
                  ),
                ),
          ),
          h('div', { className: 'ghc-main-slot' },
            sendError ? h('div', { className: 'ghc-notice' }, '发送失败：' + sendError) : null,
            mode === 'channels' && newChannelOpen
              ? h(NewChannelForm, { repo, onDone: onChannelCreated, onCancel: () => setNewChannelOpen(false) })
              : mode === 'channels' && editingChannel && detail
                ? h(ChannelEditForm, { repo, detail, onDone: onChannelEdited, onCancel: () => setEditingChannel(false) })
                : mode !== 'channels' && newOpen
                  ? h(NewIssueForm, { repo, onDone: onIssueCreated, onCancel: () => setNewOpen(false) })
                  : selected == null && !detail && !detailLoading && !detailError && !newOpen && !newChannelOpen
                    ? h(Welcome, {
                        onNewChannel: () => { modeRef.current = 'channels'; setMode('channels'); setNewChannelOpen(true); setNewOpen(false); selectThread(null) },
                        onNewIssue: () => { modeRef.current = 'threads'; setMode('threads'); setNewOpen(true); setNewChannelOpen(false); selectThread(null) },
                      })
                    : h(ThreadView, {
                      detail, loading: detailLoading, error: detailError, draft, setDraft, sending, onSend: send, onWake: wake, wakeNote,
                      draftNote,
                      repo, repoInfo, reactionsEnabled: repoProvider(repo, status.provider) === 'github', viewerLogin: currentViewer && currentViewer.login,
                      members, providerBase: repoProvider(repo, status.provider) === 'gitee' ? 'https://gitee.com' : 'https://github.com',
                      onRefresh: () => api('/thread?repo=' + encodeURIComponent(repo) + '&number=' + selected).then((d) => setDetail(d)).catch(() => {}),
                      onBack: () => { setSelected(null); setDetail(null); setEditingChannel(false); setNewOpen(false); setNewChannelOpen(false) },
                      ...(() => {
                        if (!detail) return { issueActions: null, channelActions: null }
                        const th = detail.thread || {}
                        // Can the viewer close this issue? The repo endpoint
                        // answers directly (viewerCanWrite); before it lands,
                        // fall back to the collaborators list already fetched
                        // for the user card. Unknown fails safe — a hidden
                        // button beats one that 403s.
                        const me = myLogin && Array.isArray(members) ? members.find((m) => m.login === myLogin) : null
                        const canWrite = repoInfo && typeof repoInfo.viewerCanWrite === 'boolean'
                          ? repoInfo.viewerCanWrite
                          : Boolean(me && (me.role === 'admin' || me.role === 'write'))
                        const a = threadActions(mode, th, {
                          onEdit: () => setEditingChannel(true),
                          pinned: pinned.includes(channelKey(th.number)),
                          onTogglePin: () => togglePin(channelKey(th.number)),
                          archived: archived.includes(channelKey(th.number)),
                          onArchive: () => archiveAndLeave(th.number),
                          canWrite,
                          // Subscription lives on the channel (assignee); the
                          // thread payload carries it, so no extra lookup.
                          subscribed: isSubscribed(th),
                          onToggleSub: myLogin ? () => toggleSubscription({ number: th.number, subscribed: isSubscribed(th), assignees: th.assignees }) : null,
                          onToggleState: () => changeIssueState(th.state === 'closed' || th.state === 'rejected' ? 'open' : 'closed'),
                        })
                        return { issueActions: a.issue, channelActions: a.channel }
                      })(),
                    }),
          ),
        ),
      )
    }

    /** Read-only branch list for the current project's repository. */
    function BranchesPanel(props) {
      const [ready, setReady] = useState(false)
      const [error, setError] = useState('')
      const [data, setData] = useState(null)
      // Repo facts come from the chat panel; fall back to the configured
      // default only until the chat panel has published its first pick.
      const [facts, setFacts] = useState(repoStore.get())
      const [me, setMe] = useState(null)

      useEffect(() => repoStore.subscribe(setFacts), [])

      useEffect(() => {
        let cancelled = false
        ;(async () => {
          try {
            const d = await api('/me')
            if (!d.connected) throw new Error(d.error || '未连接代码托管账号')
            if (cancelled) return
            setMe(d); setReady(true)
          } catch (e) {
            if (!cancelled) { setError(String((e && e.message) || e)); setReady(true) }
          }
        })()
        return () => { cancelled = true }
      }, [])

      const repo = facts.repo || (me && (me.chatRepo || (me.repos && me.repos[0]))) || ''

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
      if (!repo) return h('div', { className: 'ghc-root' }, h('div', { className: 'ghc-empty' }, '未选择仓库'))

      const strip = repoStatus(facts)
      return h('div', { className: 'ghc-root' },
        h('div', { className: 'ghc-header' },
          h(ChatIcon, { size: 18 }),
          h('h2', { className: 'ghc-title' }, '仓库分支'),
          h('span', { className: 'ghc-grow' }),
          strip.tone === 'none'
            ? h('span', { className: 'ghc-meta ghc-repo', title: repo }, repo)
            : h(RepoStatusStrip, { ...strip, repo, onBack: repoStore.back, variant: 'inline' }),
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

    const INBOX_PANEL_ID = 'relay-inbox'
    const INBOX_REASONS = { mention: '提及', team_mention: '提及团队', review_requested: '请求 review', assigned: '指派' }

    function InboxIcon({ size = 18 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
        h('path', { d: 'M4 13l2.2-6.6A2 2 0 0 1 8.1 5h7.8a2 2 0 0 1 1.9 1.4L20 13' }),
        h('path', { d: 'M4 13h4l1.5 2.5h5L16 13h4v4.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V13Z' }),
      )
    }

    /** Non-interactive unread count shown in the sidebar row (sidebar.panellist.trailing). */
    function InboxBadge() {
      const [count, setCount] = useState(0)
      useEffect(() => {
        let cancelled = false
        const load = () => api('/inbox').then((d) => { if (!cancelled) setCount((d && d.entries && d.entries.length) || 0) }).catch(() => {})
        load()
        const timer = setInterval(load, 12000)
        return () => { cancelled = true; clearInterval(timer) }
      }, [])
      if (!count) return null
      return h('span', { className: 'ghc-inbox-badge', 'aria-label': count + ' 条待处理' }, count > 99 ? '99+' : String(count))
    }

    /** Left-sidebar Agent inbox: pending GitHub notifications + recent Agent activity. */
    function InboxPanel({ openThread }) {
      const [inbox, setInbox] = useState([])
      const [activity, setActivity] = useState([])
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [tick, setTick] = useState(0)
      useEffect(() => {
        let cancelled = false
        Promise.all([api('/inbox'), api('/agent-activity')])
          .then(([ib, act]) => {
            if (cancelled) return
            setInbox((ib && ib.entries) || [])
            setActivity((act && act.entries) || [])
            setError(''); setLoading(false)
          })
          .catch((e) => { if (!cancelled) { setError(String((e && e.message) || e)); setLoading(false) } })
        return () => { cancelled = true }
      }, [tick])
      const openEntry = (e) => {
        if (!e || !e.repo || e.number == null) return
        if (typeof openThread === 'function') openThread({ repo: e.repo, number: e.number, title: e.title || '' })
      }
      const ago = (iso) => relativeWhen(iso)
      const memLabel = (e) => (MEMORY_SLOT_NAMES[e.scope] && MEMORY_SLOT_NAMES[e.scope][e.slot]) || e.slot || ''

      return h('div', { className: 'ghc-root ghc-inbox-page' },
        h('div', { className: 'ghc-header' },
          h(InboxIcon, { size: 20 }),
          h('h2', { className: 'ghc-title' }, '收件箱' + (inbox.length ? ' · ' + inbox.length : '')),
          h('span', { className: 'ghc-grow' }),
          h('button', { type: 'button', className: 'ghc-btn ghc-btn-mini ghc-btn-ghost', onClick: () => setTick((v) => v + 1) }, '刷新'),
        ),
        error ? h('div', { className: 'ghc-notice' }, error) : null,
        h('div', { className: 'ghc-inbox-body' },
          h('section', { className: 'ghc-inbox-section' },
            h('h3', { className: 'ghc-section-title' }, '待处理' + (inbox.length ? ' · ' + inbox.length : '')),
            loading
              ? h('div', { className: 'ghc-empty' }, '正在读取…')
              : inbox.length === 0
                ? h('div', { className: 'ghc-empty' }, '没有待处理的通知。')
                : h('div', { className: 'ghc-inbox-list' }, inbox.map((e) => h('div', { key: e.seq, className: 'ghc-inbox-row' },
                    h('span', { className: 'ghc-inbox-kind' }, INBOX_REASONS[e.reason] || e.reason || '通知'),
                    h('button', { type: 'button', className: 'ghc-inbox-main', onClick: () => openEntry(e) },
                      h('span', { className: 'ghc-inbox-title' }, e.title || (e.repo + '#' + e.number)),
                      h('span', { className: 'ghc-inbox-meta' }, e.repo + ' #' + e.number + (e.receivedAt ? ' · ' + ago(new Date(e.receivedAt).toISOString()) : '')),
                    ),
                  ))),
          ),
          h('section', { className: 'ghc-inbox-section' },
            h('h3', { className: 'ghc-section-title' }, 'Agent 动态' + (activity.length ? ' · ' + activity.length : '')),
            loading
              ? null
              : activity.length === 0
                ? h('div', { className: 'ghc-empty' }, '还没有 Agent 动态。')
                : h('div', { className: 'ghc-inbox-list' }, activity.slice(0, 20).map((e) => {
                    const canOpen = e.repo && e.number && e.kind !== 'memory'
                    const title = e.kind === 'memory'
                      ? '更新了记忆 · ' + (MEMORY_SCOPE_NAMES[e.scope] || e.scope) + ' · ' + memLabel(e)
                      : (e.kind === 'reply' ? '回复了 ' : '处理了 ') + e.repo + ' #' + e.number + (e.title ? '「' + e.title + '」' : '')
                    const body = h('div', { className: 'ghc-inbox-main' },
                      h('span', { className: 'ghc-inbox-title' }, title),
                      h('span', { className: 'ghc-inbox-meta' }, ago(new Date(e.at).toISOString())),
                    )
                    return h('div', { key: e.id, className: 'ghc-inbox-row' },
                      h('span', { className: 'ghc-inbox-kind' }, e.kind === 'memory' ? '记忆' : e.kind === 'reply' ? 'AGENT' : '唤醒'),
                      canOpen ? h('button', { type: 'button', className: 'ghc-inbox-main ghc-inbox-main-button', onClick: () => openEntry(e) }, body.props.children) : body,
                    )
                  })),
          ),
        ),
      )
    }

    const TAB_ID = '@local/dsh-relay'
    const TAB_KIND = 'relay'
    const BRANCH_ID = '@local/dsh-relay/branches'
    const BRANCH_KIND = 'relay-branches'
    const MEMBERS_ID = '@local/dsh-relay/members'
    const MEMBERS_KIND = 'relay-members'
    const ACTIVITY_ID = '@local/dsh-relay/activity'
    const ACTIVITY_KIND = 'github-agent-activity'
    const INBOX_ID = '@local/dsh-relay/inbox'
    const INBOX_KIND = 'github-inbox'
    const MEMORY_ID = '@local/dsh-relay/memory'
    const MEMORY_KIND = 'github-memory'

    /** Compact button shown in the Session title row; opens the right-sidebar tab. */
    function HeaderOpenButton(props) {
      return h('button', {
        type: 'button',
        className: 'ghc-header-action',
        title: '在右侧栏打开接力（对话与输入框保持可见）',
        onClick: () => { if (props && typeof props.open === 'function') props.open() },
      }, h(ChatIcon, { size: 15 }), h('span', null, '接力'))
    }

    return {
      // Pure decision helpers, exported for tests.
      archivedStore,
      chooseRepo,
      dayDividers,
      partitionByArchive,
      relativeWhen,
      renderMarkdown,
      repoStatus,
      repoStore,
      sortForList,
      toggleArchived,
      togglePinned,
      replyBannerLabel,
      replyBody,
      openLinkTitle,
      threadActions,
      userCardFacts,
      userCardAnchor,
      USER_CARD_H,
      repoWebUrl,
      // Exported for the visual harness (docs/preview) so the real component
      // renders against the real stylesheet. Not part of the plugin surface.
      CSS,
      ThreadContextPanel,
      ThreadList,
      ThreadView,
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
          el.setAttribute('data-dsh-relay', '')
          el.textContent = CSS
          document.head.appendChild(el)
          return () => { el.remove() }
        })
        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: TAB_ID,
          kind: TAB_KIND,
          title: () => '接力',
          guide: [{
            id: TAB_KIND,
            order: 50,
            title: () => '接力',
            description: () => '把 GitHub / Gitee 的 issue / PR 线程当作聊天频道，和当前对话并排看',
          }],
        }))
        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: TAB_ID,
          inject: () => ({ openBranches: () => ctx.sidebarRight.openTab(BRANCH_KIND), openMembers: () => ctx.sidebarRight.openTab(MEMBERS_KIND), openActivity: () => ctx.sidebarRight.openTab(ACTIVITY_KIND), openMemory: () => ctx.sidebarRight.openTab(MEMORY_KIND), openInbox: () => ctx.sidebarRight.openTab(INBOX_KIND) }),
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
        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: ACTIVITY_ID,
          kind: ACTIVITY_KIND,
          title: () => 'Agent 动态',
          guide: [{
            id: ACTIVITY_KIND,
            order: 53,
            title: () => 'Agent 动态',
            description: () => '审阅 Agent 代你回复了哪些消息、处理了哪些线程',
          }],
        }))
        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: ACTIVITY_ID,
        }, AgentActivityPanel)))
        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: MEMORY_ID,
          kind: MEMORY_KIND,
          title: () => '记忆',
          guide: [{
            id: MEMORY_KIND,
            order: 54,
            title: () => '记忆',
            description: () => '查看、编辑 Agent 的本机长期记忆（我的偏好 / 工作区 / 频道 / 线程）',
          }],
        }))
        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: MEMORY_ID,
        }, MemoryPanel)))
        ctx.effect(() => ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
          name: 'conversation.session.header.actions',
          id: 'relay-open',
          order: 50,
          label: '接力',
          inject: () => ({ open: () => ctx.sidebarRight.openTab(TAB_KIND) }),
        }, HeaderOpenButton)))
        const openInboxThread = (target) => {
          if (!target || !target.repo) return
          inboxJumpStore.set({ repo: target.repo, number: target.number })
          try { ctx.sidebarRight.openTab(TAB_KIND) } catch { /* ignore */ }
        }
        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: INBOX_ID,
          kind: INBOX_KIND,
          title: () => '收件箱',
          guide: [{
            id: INBOX_KIND,
            order: 46,
            title: () => '收件箱',
            description: () => '待处理的 GitHub 通知与最近的 Agent 动态（不占用主对话）',
          }],
        }))
        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: INBOX_ID,
          inject: () => ({ openThread: openInboxThread }),
        }, InboxPanel)))
      },
    }
  },
})
