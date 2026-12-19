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

    function ThreadList({ threads, selected, onSelect, loading, error }) {
      if (loading) return h('div', { style: S.empty }, '加载中…')
      if (error) return h('div', { style: { ...S.empty, color: C.error } }, error)
      if (!threads.length) return h('div', { style: S.empty }, '这个仓库还没有 issue 或 PR。')
      return h('div', { style: S.list },
        threads.map((t) => h('button', {
          key: t.number, type: 'button', style: S.item(selected === t.number),
          onClick: () => onSelect(t.number), title: t.title,
        },
          h('div', { style: { display: 'flex', gap: 6, alignItems: 'center' } },
            h('span', { style: { ...S.subtle, fontVariantNumeric: 'tabular-nums' } }, '#' + t.number),
            t.isPull ? h('span', { style: { ...S.subtle, border: '1px solid ' + C.border2, borderRadius: 4, padding: '0 4px' } }, 'PR') : null,
            h('span', { style: { fontStyle: t.isPull ? 'normal' : 'normal' } }, t.isPull ? '合并请求' : 'Issue'),
          ),
          h('div', { style: S.itemTitle }, t.title),
          h('div', { style: S.subtle }, '@' + t.author + ' · ' + (t.comments || 0) + ' 条评论 · ' + when(t.updatedAt)),
        )),
      )
    }

    function ThreadView({ detail, loading, error, draft, setDraft, sending, onSend, onWake, wakeNote }) {
      const scrollRef = useRef(null)
      const messageCount = detail ? detail.comments.length : 0
      // Auto-scroll to the newest message when the count changes.
      useEffect(() => {
        const el = scrollRef.current
        if (el && typeof el.scrollTo === 'function') el.scrollTo(0, el.scrollHeight)
      }, [messageCount])
      if (loading && !detail) return h('div', { style: S.empty }, '加载线程…')
      if (error) return h('div', { style: { ...S.empty, color: C.error } }, error)
      if (!detail) return h('div', { style: S.empty }, '从左边选一条，开始聊天。')
      const t = detail.thread
      return h('div', { style: S.right },
        h('div', { style: S.threadHead },
          h('div', { style: { fontWeight: 600, fontSize: 14, marginBottom: 4 } },
            '#' + t.number + ' · ' + t.title,
            t.state !== 'open' ? h('span', { style: { ...S.subtle, marginLeft: 8, border: '1px solid ' + C.border2, borderRadius: 4, padding: '0 4px' } }, t.state) : null,
          ),
          h('div', { style: S.subtle },
            (t.isPull ? 'PR' : 'Issue') + ' · @' + t.author + ' · ' + when(t.createdAt) + ' 创建' +
            (t.url ? ' · ' + t.url : ''),
          ),
          h('div', { style: { marginTop: 6, display: 'flex', gap: 8, alignItems: 'center' } },
            h('button', { type: 'button', style: S.btn, onClick: onWake, disabled: !onWake }, '让我的 Agent 看这条'),
            wakeNote ? h('span', { style: S.subtle }, wakeNote) : null,
          ),
        ),
        h('div', { style: S.scroll, ref: scrollRef },
          t.body ? h('div', { style: S.comment },
            h('div', { style: S.subtle }, '@' + t.author + ' · ' + when(t.createdAt) + ' · 描述'),
            h('div', { style: S.commentBody }, t.body),
          ) : null,
          h('div', { style: { ...S.subtle, margin: '8px 0 10px' } }, '— ' + (detail.comments.length) + ' 条评论 —'),
          detail.comments.map((c) => h('div', { key: c.id, style: S.comment },
            h('div', { style: S.subtle }, '@' + c.author + ' · ' + when(c.createdAt)),
            h('div', { style: S.commentBody }, c.body),
          )),
        ),
        h('div', { style: S.composer },
          h('textarea', {
            style: S.textarea, value: draft, placeholder: '写评论…（⌘/Ctrl + Enter 发送）',
            onChange: (e) => setDraft(e.target.value),
            onKeyDown: (e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); onSend() }
            },
          }),
          h('div', { style: { display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8 } },
            sending ? h('span', { style: S.subtle }, '发送中…') : null,
            h('button', { type: 'button', style: { ...S.btnPrimary, opacity: (sending || !draft.trim()) ? 0.4 : 1 }, disabled: sending || !draft.trim(), onClick: onSend }, '发送'),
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

      return h('div', { style: S.right },
        h('div', { style: S.threadHead },
          h('div', { style: { fontWeight: 600, fontSize: 14 } }, '新建 Issue · ' + repo),
        ),
        h('div', { style: { padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto' } },
          h('input', {
            style: { ...S.input, width: '100%', boxSizing: 'border-box' },
            placeholder: '标题', value: title,
            onChange: (e) => setTitle(e.target.value),
          }),
          h('textarea', {
            style: { ...S.textarea, minHeight: 160 },
            placeholder: '正文（可选，支持 Markdown）', value: body,
            onChange: (e) => setBody(e.target.value),
          }),
          err ? h('div', { style: { color: C.error, fontSize: 12 } }, '创建失败：' + err) : null,
          h('div', { style: { display: 'flex', gap: 8, justifyContent: 'flex-end' } },
            h('button', { type: 'button', style: S.btn, onClick: () => onCancel && onCancel(), disabled: busy }, '取消'),
            h('button', { type: 'button', style: { ...S.btnPrimary, opacity: (busy || !title.trim()) ? 0.4 : 1 }, disabled: busy || !title.trim(), onClick: submit }, busy ? '创建中…' : '创建 Issue'),
          ),
        ),
      )
    }

    /** Slack-style channel list: each row is a channel issue in the chat repo. */
    function ChannelList({ channels, selected, onSelect, loading, error }) {
      if (loading) return h('div', { style: S.empty }, '加载频道…')
      if (error) return h('div', { style: { ...S.empty, color: C.error } }, error)
      if (!channels.length) return h('div', { style: S.empty }, '还没有频道。点上面的「＋ 新建频道」开一个。')
      return h('div', { style: S.list },
        channels.map((c) => h('button', {
          key: c.number, type: 'button', style: S.item(selected === c.number),
          onClick: () => onSelect(c.number), title: c.title,
        },
          h('div', { style: { fontWeight: 600 } }, c.title),
          c.topic ? h('div', { style: { ...S.subtle, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 2 } }, c.topic) : null,
          h('div', { style: S.subtle }, (c.comments || 0) + ' 条消息 · ' + when(c.updatedAt)),
        )),
      )
    }

    /** Create a new channel: an issue in chatRepo carrying the channel label. */
    function NewChannelForm({ onDone, onCancel }) {
      const [title, setTitle] = useState('')
      const [topic, setTopic] = useState('')
      const [busy, setBusy] = useState(false)
      const [err, setErr] = useState('')

      const submit = async () => {
        if (busy) return
        if (!title.trim()) { setErr('频道名不能为空'); return }
        setBusy(true); setErr('')
        try {
          const r = await api('/channel', { method: 'POST', body: { title, topic } })
          if (onDone) onDone(r.issue)
        } catch (e) {
          setErr(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }

      return h('div', { style: S.right },
        h('div', { style: S.threadHead },
          h('div', { style: { fontWeight: 600, fontSize: 14 } }, '新建频道'),
        ),
        h('div', { style: { padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto' } },
          h('input', {
            style: { ...S.input, width: '100%', boxSizing: 'border-box' },
            placeholder: '频道名（如：#后端）', value: title,
            onChange: (e) => setTitle(e.target.value),
          }),
          h('textarea', {
            style: { ...S.textarea, minHeight: 100 },
            placeholder: '频道 topic（可选，一句话说明这个频道聊什么）', value: topic,
            onChange: (e) => setTopic(e.target.value),
          }),
          err ? h('div', { style: { color: C.error, fontSize: 12 } }, '创建失败：' + err) : null,
          h('div', { style: { display: 'flex', gap: 8, justifyContent: 'flex-end' } },
            h('button', { type: 'button', style: S.btn, onClick: () => onCancel && onCancel(), disabled: busy }, '取消'),
            h('button', { type: 'button', style: { ...S.btnPrimary, opacity: (busy || !title.trim()) ? 0.4 : 1 }, disabled: busy || !title.trim(), onClick: submit }, busy ? '创建中…' : '创建频道'),
          ),
        ),
      )
    }

    function ChatPanel(props) {
      const [status, setStatus] = useState({ phase: 'loading' })
      const [repo, setRepo] = useState('')
      const [repoDraft, setRepoDraft] = useState('')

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
      const [threadRepo, setThreadRepo] = useState('')
      const [channels, setChannels] = useState([])
      const [channelsLoading, setChannelsLoading] = useState(false)
      const [channelsError, setChannelsError] = useState('')
      const [newChannelOpen, setNewChannelOpen] = useState(false)
      modeRef.current = mode

      // Initial handshake: who am I, which repos.
      useEffect(() => {
        let cancelled = false
        api('/me').then((d) => {
          if (cancelled) return
          setStatus({ phase: 'ready', ...d })
          if (d.chatRepo) {
            // A dedicated chat repo is configured: open in Slack-like channel mode.
            modeRef.current = 'channels'
            setMode('channels')
            setRepo(d.chatRepo)
          } else {
            const first = (d.repos && d.repos[0]) || ''
            // Do not overwrite a project repo that resolved first.
            if (first) setRepo((prev) => prev || first)
          }
        }).catch((e) => {
          if (!cancelled) setStatus({ phase: 'ready', connected: false, error: String((e && e.message) || e), repos: [] })
        })
        return () => { cancelled = true }
      }, [])

      // Project association: ask the Host to resolve this Session's working
      // directory -> git remote -> GitHub repo, then preselect it in the picker.
      // Runs before the initial /me pick can win because /me uses a guarded update.
      useEffect(() => {
        const sid = props && props.sessionId
        if (!sid) return undefined
        let cancelled = false
        api('/project?sessionId=' + encodeURIComponent(sid)).then((d) => {
          if (cancelled || !d || !d.repo) return
          setThreadRepo(d.repo)
          if (modeRef.current === 'threads') setRepo(d.repo)
        }).catch(() => { /* not a git checkout, or no GitHub remote: keep defaults */ })
        return () => { cancelled = true }
      }, [props && props.sessionId])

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

      // Channel list (Slack-like) for the configured chat repo.
      useEffect(() => {
        if (mode !== 'channels' || !status.chatRepo) return undefined
        let cancelled = false
        const load = async (initial) => {
          if (initial) { setChannelsLoading(true); setChannelsError('') }
          try {
            const d = await api('/channels')
            if (!cancelled) { setChannels(d.channels || []); setChannelsLoading(false) }
          } catch (e) {
            if (!cancelled) { setChannelsError(String((e && e.message) || e)); setChannelsLoading(false) }
          }
        }
        load(true)
        const timer = setInterval(() => { load(false) }, 5000)
        return () => { cancelled = true; clearInterval(timer) }
      }, [mode, status.phase, status.chatRepo])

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
            api('/channels').then((d) => setChannels(d.channels || [])).catch(() => {})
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
        if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(r)) { setStatus((s) => ({ ...s, error: '仓库格式应为 owner/name' })); return }
        setThreadRepo(r); setRepo(r); setSelected(null); setDetail(null); setRepoDraft('')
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
        api('/channels').then((d) => setChannels(d.channels || [])).catch(() => {})
      }, [])

      const switchMode = (m) => {
        if (m === mode) return
        modeRef.current = m
        setMode(m)
        setSelected(null); setDetail(null); setDraft('')
        setSendError(''); setWakeNote('')
        setNewOpen(false); setNewChannelOpen(false)
        if (m === 'channels') {
          setRepo(status.chatRepo || '')
        } else {
          setRepo(threadRepo || ((status.repos && status.repos[0]) || ''))
        }
      }

      if (status.phase === 'loading') return h('div', { style: S.root }, h('div', { style: S.empty }, '正在连接 GitHub…'))

      const connected = status.connected
      const repos = status.repos || []

      return h('div', { style: S.root },
        h('div', { style: S.header },
          h(ChatIcon, { size: 20 }),
          h('h2', { style: S.title }, 'GitHub 聊天'),
          h('span', { style: S.spacer }),
          status.chatRepo ? h('button', { type: 'button', style: { ...S.btn, ...(mode === 'channels' ? { background: C.layer2, fontWeight: 600 } : {}) }, onClick: () => switchMode('channels') }, '频道') : null,
          h('button', { type: 'button', style: { ...S.btn, ...(mode === 'threads' ? { background: C.layer2, fontWeight: 600 } : {}) }, onClick: () => switchMode('threads') }, '项目线程'),
          h('button', { type: 'button', style: S.btn, title: '查看仓库分支（只读）', onClick: () => { if (props && typeof props.openBranches === 'function') props.openBranches() } }, '分支'),
          connected && status.viewer ? h('span', { style: S.subtle }, '以 @' + status.viewer.login + ' 身份发言') : null,
        ),
        !connected ? h('div', { style: S.notice },
          '未连接 GitHub' + (status.error ? '：' + status.error : '') + '。请在终端运行 gh auth login 后重载插件。',
        ) : null,
        h('div', { style: S.body },
          h('div', { style: S.sidebar },
            h('div', { style: S.sidebarTop },
              mode === 'channels'
                ? h('div', { style: { display: 'flex', gap: 6, alignItems: 'center' } },
                    h('span', { style: S.subtle }, status.chatRepo || '未配置 chatRepo'),
                    h('span', { style: S.spacer }),
                    h('button', { type: 'button', style: S.btn, onClick: () => setNewChannelOpen((v) => !v) }, '＋ 新建频道'),
                  )
                : h('div', null,
                    repos.length
                      ? h('select', { style: S.select, value: repo, onChange: (e) => { setThreadRepo(e.target.value); setRepo(e.target.value); setSelected(null); setDetail(null) } },
                          repos.map((r) => h('option', { key: r, value: r }, r)))
                      : h('div', { style: { display: 'flex', gap: 6 } },
                          h('input', { style: S.input, placeholder: 'owner/name', value: repoDraft, onChange: (e) => setRepoDraft(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') openRepo() } }),
                          h('button', { type: 'button', style: S.btn, onClick: openRepo }, '打开'),
                        ),
                    repo ? h('div', { style: { display: 'flex', gap: 6, alignItems: 'center', marginTop: 6 } },
                      h('span', { style: S.subtle }, 'Issue / PR 线程'),
                      h('span', { style: S.spacer }),
                      h('button', { type: 'button', style: S.btn, onClick: () => setNewOpen((v) => !v) }, '＋ 新建 Issue'),
                    ) : null,
                  ),
            ),
            mode === 'channels'
              ? h(ChannelList, { channels, selected, onSelect: selectThread, loading: channelsLoading, error: channelsError })
              : h(ThreadList, { threads, selected, onSelect: selectThread, loading: threadsLoading, error: threadsError }),
          ),
          h('div', { style: S.right },
            sendError ? h('div', { style: S.notice }, '发送失败：' + sendError) : null,
            mode === 'channels' && newChannelOpen
              ? h(NewChannelForm, { onDone: onChannelCreated, onCancel: () => setNewChannelOpen(false) })
              : mode !== 'channels' && newOpen
                ? h(NewIssueForm, { repo, onDone: onIssueCreated, onCancel: () => setNewOpen(false) })
                : h(ThreadView, { detail, loading: detailLoading, error: detailError, draft, setDraft, sending, onSend: send, onWake: wake, wakeNote }),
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
            if (!me.connected) throw new Error(me.error || '未连接 GitHub')
            let r = (me.repos && me.repos[0]) || ''
            const sid = props && props.sessionId
            if (sid) {
              try {
                const p = await api('/project?sessionId=' + encodeURIComponent(sid))
                if (p && p.repo) r = p.repo
              } catch { /* keep the configured default */ }
            }
            if (cancelled) return
            if (!r) { setError('没有可用的仓库：先用 GitHub 聊天面板选一个仓库'); setReady(true); return }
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

      if (!ready) return h('div', { style: { ...S.root, padding: 16 } }, '加载分支…')
      if (error && !data) return h('div', { style: { ...S.root, padding: 16, color: C.error } }, '无法读取分支：' + error)

      return h('div', { style: S.root },
        h('div', { style: S.header },
          h(ChatIcon, { size: 18 }),
          h('h2', { style: S.title }, 'GitHub 分支'),
          h('span', { style: S.spacer }),
          h('span', { style: S.subtle }, repo),
        ),
        error ? h('div', { style: S.notice }, error) : null,
        !data
          ? h('div', { style: S.empty }, '正在加载分支…')
          : h('div', { style: { flex: 1, overflowY: 'auto', minHeight: 0, padding: '4px 0' } },
              data.branches.length === 0
                ? h('div', { style: S.empty }, '这个仓库没有分支。')
                : data.branches.map((b) => h('div', { key: b.name, style: { padding: '8px 16px', borderBottom: '1px solid ' + C.border } },
                    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                      h('span', { style: { fontWeight: 600 } }, b.name),
                      b.isDefault ? h('span', { style: { ...S.subtle, border: '1px solid ' + C.border2, borderRadius: 4, padding: '0 4px' } }, '默认') : null,
                      b.pr ? h('span', { style: { ...S.subtle } }, 'PR #' + b.pr.number + ' · ' + b.pr.title) : null,
                      h('span', { style: S.spacer }),
                      h('a', { href: b.url, target: '_blank', rel: 'noreferrer', style: { ...S.subtle, color: C.brand } }, '在 GitHub 打开'),
                    ),
                    h('div', { style: { marginTop: 2 } }, b.message || '（无提交信息）'),
                    h('div', { style: S.subtle }, (b.author ? '@' + b.author + ' · ' : '') + (b.date ? when(b.date) : '') + (b.sha ? ' · ' + b.sha.slice(0, 7) : '')),
                  ))
            ),
      )
    }

    const TAB_ID = '@local/dsh-github-chat'
    const TAB_KIND = 'github-chat'
    const BRANCH_ID = '@local/dsh-github-chat/branches'
    const BRANCH_KIND = 'github-branches'

    /** Compact button shown in the Session title row; opens the right-sidebar tab. */
    function HeaderOpenButton(props) {
      return h('button', {
        type: 'button',
        title: '在右侧栏打开 GitHub 聊天（对话与输入框保持可见）',
        onClick: () => { if (props && typeof props.open === 'function') props.open() },
        style: {
          display: 'inline-flex', alignItems: 'center', gap: 6,
          padding: '4px 8px', borderRadius: 6, border: '1px solid ' + C.border,
          background: 'transparent', color: 'inherit', cursor: 'pointer',
          fontSize: 12, lineHeight: 1.4,
        },
      }, h(ChatIcon, { size: 15 }), h('span', null, 'GitHub 聊天'))
    }

    return {
      // The tab itself is contributed through the right-sidebar registry; the
      // body lives in `sidebar.right.pane.tab` keyed by the definition id. The
      // chat then sits BESIDE the conversation instead of replacing it, so the
      // DSH composer stays visible while you read GitHub threads.
      inject: ['slots', 'sidebarRightTabs', 'sidebarRight'],
      apply(ctx) {
        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: TAB_ID,
          kind: TAB_KIND,
          title: () => 'GitHub 聊天',
          guide: [{
            id: TAB_KIND,
            order: 50,
            title: () => 'GitHub 聊天',
            description: () => '把 GitHub 的 issue / PR 线程当作聊天频道，和当前对话并排看',
          }],
        }))
        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: TAB_ID,
          inject: () => ({ openBranches: () => ctx.sidebarRight.openTab(BRANCH_KIND) }),
        }, ChatPanel)))
        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: BRANCH_ID,
          kind: BRANCH_KIND,
          title: () => 'GitHub 分支',
          guide: [{
            id: BRANCH_KIND,
            order: 51,
            title: () => 'GitHub 分支',
            description: () => '只读查看仓库分支、最近提交和对应的 PR',
          }],
        }))
        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: BRANCH_ID,
        }, BranchesPanel)))
        ctx.effect(() => ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
          name: 'conversation.session.header.actions',
          id: 'github-chat-open',
          order: 50,
          label: 'GitHub 聊天',
          inject: () => ({ open: () => ctx.sidebarRight.openTab(TAB_KIND) }),
        }, HeaderOpenButton)))
      },
    }
  },
})
