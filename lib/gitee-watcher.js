/**
 * Gitee mention watcher.
 *
 * Gitee has no notifications API (`GET /notifications` is 404 on gitee.com),
 * so the GitHub Notifications polling cannot be reused. This watcher polls the
 * configured Gitee repositories' issue lists and looks for NEW comments that
 * @-mention the signed-in user. The first time it sees a thread it records a
 * baseline and emits nothing (no flood on start); afterwards each unseen
 * comment id is inspected once.
 *
 * Events have the same shape as the GitHub Watcher's so they flow through the
 * same inbox / wake path: { reason: 'mention', repo, number, title, url, ... }.
 */

/** Does `body` mention `login`? Mirrors lib/mentions.js: not part of a longer handle. */
export function mentionsLogin(body, login) {
  const who = String(login || '').trim()
  if (!who) return false
  const esc = who.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp('(^|[^A-Za-z0-9_-])@' + esc + '(?![A-Za-z0-9_-])', 'i').test(String(body ?? ''))
}

export class GiteeWatcher {
  #gitee
  #repos
  #viewer
  #onEvent
  #logger
  #pollMs
  #timer = null
  /** key `${repo}#${number}` → { updatedAt } */
  #threads = new Map()
  /** key → Set of comment ids already inspected */
  #commentIds = new Map()

  constructor({ gitee, repos = [], viewerLogin = '', onEvent, logger, pollSeconds = 30 }) {
    this.#gitee = gitee
    this.#repos = [...new Set((repos ?? []).map((r) => String(r || '').trim()).filter(Boolean))]
    this.#viewer = String(viewerLogin || '').trim()
    this.#onEvent = onEvent
    this.#logger = logger
    const seconds = Number(pollSeconds)
    this.#pollMs = Math.max(15, (Number.isFinite(seconds) && seconds > 0 ? seconds : 30) * 1000)
  }

  /** Number of threads whose baseline has been recorded (diagnostics/tests). */
  get seenCount() {
    return this.#threads.size
  }

  start() {
    if (this.#timer) return () => this.stop()
    this.#timer = setInterval(() => { void this.pollOnce() }, this.#pollMs)
    this.#timer.unref?.()
    void this.pollOnce()
    return () => this.stop()
  }

  stop() {
    if (this.#timer) {
      clearInterval(this.#timer)
      this.#timer = null
    }
  }

  /** One poll. Never throws: failures are logged and reported in the result. */
  async pollOnce() {
    let fetched = 0
    let emitted = 0
    const errors = []
    for (const repo of this.#repos) {
      let threads
      try {
        threads = await this.#gitee.listThreads(repo, { state: 'all', perPage: 20 })
      } catch (err) {
        errors.push(String(err?.message ?? err))
        this.#logger?.warn?.(`relay: Gitee mention poll failed for ${repo}: ${err?.message ?? err}`)
        continue
      }
      // Newest activity first so the 20 fetched are the ones that can change.
      const list = [...(Array.isArray(threads) ? threads : [])]
        .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))
      fetched += list.length
      for (const t of list) {
        const key = `${repo}#${t.number}`
        const prev = this.#threads.get(key)
        if (prev && prev.updatedAt === t.updatedAt) continue
        let comments
        try {
          comments = await this.#gitee.listComments(repo, t.number, { perPage: 100 })
        } catch (err) {
          errors.push(String(err?.message ?? err))
          continue
        }
        const known = this.#commentIds.get(key) || new Set()
        const baseline = !prev
        for (const c of comments) {
          const id = String(c.id)
          if (known.has(id)) continue
          known.add(id)
          if (baseline) continue // first sighting: record only, never flood the inbox
          if (this.#viewer && c.author === this.#viewer) continue // my own comment
          if (!mentionsLogin(c.body, this.#viewer)) continue
          emitted++
          try {
            await this.#onEvent?.({
              key: `${key}:${id}`,
              notificationId: `${key}:${id}`,
              reason: 'mention',
              repo,
              number: t.number,
              type: t.isPull ? 'PullRequest' : 'Issue',
              title: t.title,
              updatedAt: c.createdAt || t.updatedAt,
              url: t.url,
            })
          } catch (err) {
            this.#logger?.warn?.(`relay Gitee event handler failed: ${err?.message ?? err}`)
          }
        }
        this.#commentIds.set(key, known)
        this.#threads.set(key, { updatedAt: t.updatedAt })
      }
    }
    // Bound memory: drop the stalest half when the map gets large.
    if (this.#threads.size > 2000) {
      const it = this.#threads.keys()
      for (let i = 0; i < 1000; i++) {
        const k = it.next().value
        this.#threads.delete(k)
        this.#commentIds.delete(k)
      }
    }
    return { fetched, emitted, errors }
  }
}
