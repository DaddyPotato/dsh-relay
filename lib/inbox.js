/**
 * Inbound mailbox: GitHub notifications wait here until a human admits them
 * into a Session. Nothing in the mailbox ever reaches a model on its own.
 *
 * Entries are process-local and bounded. A restart drops them, which matches
 * the "notification" semantics: GitHub still holds the unread notifications.
 */

/** Upper bound on pending entries; the oldest are dropped first. */
export const INBOX_LIMIT = 50

/**
 * @typedef {object} InboxEntry
 * @property {number} seq
 * @property {string} repo
 * @property {number} number
 * @property {string} title
 * @property {string} reason
 * @property {string} [type]
 * @property {string} [url]
 * @property {string} [updatedAt]
 * @property {{ author: string, body: string }} [preview]  the post that triggered the notification
 * @property {number} receivedAt
 */

export class Inbox {
  /** @type {InboxEntry[]} */
  #entries = []
  #nextSeq = 1
  #onChange = null

  /** Called after the pending set changes. */
  set onChange(fn) {
    this.#onChange = fn
  }

  /** Pending entries, oldest first. */
  list() {
    return [...this.#entries]
  }

  /** Number of pending entries. */
  get size() {
    return this.#entries.length
  }

  /**
   * Park one event. Returns the entry with its assigned sequence number.
   * @param {object} event
   * @returns {InboxEntry}
   */
  push(event) {
    const entry = { ...event, seq: this.#nextSeq++, receivedAt: Date.now() }
    this.#entries.push(entry)
    while (this.#entries.length > INBOX_LIMIT) this.#entries.shift()
    this.#onChange?.()
    return entry
  }

  /** Take an entry out by its sequence number. */
  take(seq) {
    const i = this.#entries.findIndex((e) => e.seq === seq)
    if (i === -1) return null
    const [entry] = this.#entries.splice(i, 1)
    this.#onChange?.()
    return entry
  }

  /** Drop everything (plugin unload). */
  clear() {
    this.#entries = []
    this.#onChange?.()
  }
}

/** One line per entry, as `/relay-inbox` prints it. */
export function formatEntry(entry) {
  const ref = entry.repo ? `${entry.repo}#${entry.number}` : ''
  const title = entry.title ? ` ${entry.title}` : ''
  return `[${entry.seq}] ${ref}${title} (${entry.reason ?? 'notification'})`
}
