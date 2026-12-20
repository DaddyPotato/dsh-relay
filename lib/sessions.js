/**
 * Session registry: which Agents on this Host accept plugin mail, under what
 * name, and how an inbound message becomes a durable Session input.
 *
 * Only ordinary top-level Sessions are addressable. Subagent children stay
 * internal to their tree, so a remote GitHub notification can only reach
 * Sessions a human could also open.
 *
 * Adapted from dsh-peer-mesh; the delivery payload is now a GitHub
 * notification-ish message (`headline` + `text`) rather than a peer envelope.
 */
import { createUserMessage } from '@deepseek-ai/dsh-llm'

/**
 * @typedef {{ agent: object, name: string, sessionId: string, lastSeen: number }} RegisteredSession
 */

export class SessionRegistry {
  /** @type {Map<string, RegisteredSession>} sessionId -> entry */
  #byId = new Map()
  /** @type {Map<string, string>} name -> sessionId */
  #byName = new Map()
  #defaultId = null
  #onChange = null

  /** Called after the addressable set changes. */
  set onChange(fn) {
    this.#onChange = fn
  }

  /** Addressable Session names, sorted. */
  names() {
    return [...this.#byName.keys()].sort()
  }

  /** Snapshot for diagnostics. */
  list() {
    return [...this.#byId.values()]
      .map((s) => ({ name: s.name, sessionId: s.sessionId, lastSeen: s.lastSeen, isDefault: s.sessionId === this.#defaultId }))
      .sort((a, b) => b.lastSeen - a.lastSeen)
  }

  /** The Session id addressed by a name; empty name selects the default. */
  resolve(name) {
    if (!name) return this.#defaultId
    return this.#byName.get(name) ?? null
  }

  defaultSessionId() {
    return this.#defaultId
  }

  has(sessionId) {
    return this.#byId.has(sessionId)
  }

  /**
   * Register an Agent created in this Host. Subagent children are skipped.
   * @returns {RegisteredSession | null}
   */
  register(agent, opts = {}) {
    if (agent?.session?.header?.origin === 'subagent') return null
    const sessionId = agent.id
    const existing = this.#byId.get(sessionId)
    const name = existing?.name ?? this.#uniqueName(sessionId)
    const entry = { agent, name, sessionId, lastSeen: opts.lastSeen ?? Date.now() }
    this.#byId.set(sessionId, entry)
    this.#byName.set(name, sessionId)
    // Most recently registered live Agent becomes the default recipient.
    this.#defaultId = sessionId
    this.#onChange?.()
    return entry
  }

  /** Mark an Agent as recently used; makes it the default recipient. */
  touch(sessionId) {
    const entry = this.#byId.get(sessionId)
    if (!entry) return
    entry.lastSeen = Date.now()
    this.#defaultId = sessionId
    this.#onChange?.()
  }

  /** Remove a disposed Agent. */
  unregister(sessionId) {
    const entry = this.#byId.get(sessionId)
    if (!entry) return
    this.#byId.delete(sessionId)
    this.#byName.delete(entry.name)
    if (this.#defaultId === sessionId) {
      this.#defaultId = [...this.#byId.values()].sort((a, b) => b.lastSeen - a.lastSeen)[0]?.sessionId ?? null
    }
    this.#onChange?.()
  }

  #uniqueName(sessionId) {
    // Last 6 chars of the id: short, stable, and practically unique per Host.
    const base = String(sessionId).replace(/[^a-zA-Z0-9]/g, '').slice(-6).toLowerCase() || 'session'
    let name = base
    let n = 2
    while (this.#byName.has(name) && this.#byName.get(name) !== sessionId) name = `${base}-${n++}`
    return name
  }

  /**
   * Deliver one message into a Session's inbox.
   * A running Agent reads it at its next step; an idle one wakes into a turn.
   * @param {string} sessionId
   * @param {{ headline: string, text: string }} msg
   * @returns {{ messageId: string } | { error: string }}
   */
  deliver(sessionId, msg) {
    const entry = this.#byId.get(sessionId)
    if (!entry) return { error: `session "${sessionId}" is not available on this Host` }
    const agent = entry.agent
    if (typeof agent.steer !== 'function') return { error: 'agent does not accept steering input' }
    const message = createUserMessage({
      content: [
        { type: 'text', text: msg.headline },
        { type: 'text', text: msg.text },
      ],
      // Reuse the agent-message kind dsh-subagent declares so the log carries a
      // known source type; the visible headline names GitHub as the origin.
      source: { kind: 'agent-message', form: 'relay', senderSessionId: '' },
    })
    agent.steer(message)
    this.touch(sessionId)
    return { messageId: message.id }
  }
}
