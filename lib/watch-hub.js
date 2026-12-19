/**
 * WatchHub: one poller per watched GitHub thread, shared by every SSE
 * subscriber looking at the same thread. When the thread's snapshot
 * signature changes (new comment, state/title/updated_at change) each
 * subscriber is called so the browser can refetch immediately.
 */
import { normalizeIssueNumber } from './github.js'

/** Compact signature of a { thread, comments } snapshot. */
export function threadSignature(snap) {
  const t = snap.thread
  const cs = snap.comments ?? []
  const last = cs.length ? cs[cs.length - 1] : null
  return JSON.stringify([t.state, t.title, t.updatedAt, t.comments, cs.length, last ? last.id : 0])
}

export class WatchHub {
  #getService
  #logger
  #intervalMs
  #onChanged
  #watches = new Map()

  constructor({ getService, logger, intervalMs = 4000, onChanged } = {}) {
    this.#getService = getService
    this.#logger = logger
    this.#onChanged = typeof onChanged === 'function' ? onChanged : null
    const n = Number(intervalMs)
    this.#intervalMs = Math.max(10, Number.isFinite(n) && n > 0 ? n : 4000)
  }

  /** Number of currently watched threads (diagnostics/tests). */
  get size() {
    return this.#watches.size
  }

  /**
   * Subscribe to changes of one thread, identified by `repo#number`.
   * Returns an idempotent unsubscribe function.
   */
  watch(key, listener) {
    let w = this.#watches.get(key)
    if (!w) {
      w = { subs: new Set(), sig: undefined, state: {}, timer: null, busy: false }
      this.#watches.set(key, w)
      w.timer = setInterval(() => { void this.#tick(key) }, this.#intervalMs)
      w.timer.unref?.()
      void this.#tick(key)
    }
    w.subs.add(listener)
    let active = true
    return () => {
      if (!active) return
      active = false
      const current = this.#watches.get(key)
      if (!current) return
      current.subs.delete(listener)
      if (current.subs.size === 0) {
        clearInterval(current.timer)
        this.#watches.delete(key)
      }
    }
  }

  /** Stop every poller (plugin unload). */
  dispose() {
    for (const w of this.#watches.values()) clearInterval(w.timer)
    this.#watches.clear()
  }

  async #tick(key) {
    const w = this.#watches.get(key)
    if (!w || w.busy) return
    w.busy = true
    try {
      const i = key.lastIndexOf('#')
      const repo = key.slice(0, i)
      // GitHub numbers are integers; Gitee idents are strings like "IL4DX2".
      // Number() would turn the latter into NaN and 404 on the next poll.
      const number = normalizeIssueNumber(key.slice(i + 1))
      const svc = this.#getService()
      let changed = false
      if (typeof svc.pollThread === 'function') {
        // ETag conditional GETs: unchanged polls are 304s (free against quota).
        const r = await svc.pollThread({ repo, number, state: w.state })
        changed = r?.changed === true
      } else {
        // Fallback for simple stubs without conditional requests.
        const snap = await svc.getThread({ repo, number })
        const sig = threadSignature(snap)
        changed = w.sig !== undefined && w.sig !== sig
        w.sig = sig
      }
      if (!changed) return
      const current = this.#watches.get(key)
      if (!current) return
      // The thread moved: drop any memoized copy before listeners refetch, so
      // a cache hit can never hand back the pre-change snapshot.
      this.#onChanged?.({ repo, number })
      for (const fn of [...current.subs]) {
        try { fn({ repo, number }) } catch { /* listener errors are contained */ }
      }
    } catch (err) {
      this.#logger?.warn?.(`github-chat watch failed for ${key}: ${err?.message ?? err}`)
    } finally {
      const current = this.#watches.get(key)
      if (current) current.busy = false
    }
  }
}
