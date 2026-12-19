/**
 * Read-only sandbox for an Agent that is serving a collaboration request.
 *
 * The permission table (lib/permissions.js) decides whether a request reaches
 * the Agent at all. This module decides what that Agent may DO once woken by
 * one: while a Session is answering a request, only read-only tools run;
 * anything that changes the world is refused with a reason the model can act
 * on ("ask the human"). The mask is enforced per call through DSH's
 * monotonic `ctx.tools.guard()`, so no later listener can undo it.
 *
 * The window opens when the Host delivers a request/answer event into a
 * Session and closes when the human types in that Session again, or after
 * `maxSteps` model steps — whichever comes first. Normal human-initiated
 * work in the same Session is never affected.
 */

/** Tools an Agent may call while serving a request. Anything not listed is refused. */
export const READONLY_TOOLS = new Set([
  // relay read faces + the one write a request legitimately needs (its answer)
  'relay_read', 'relay_list', 'relay_memory_read', 'relay_memory_search', 'relay_conventions',
  'relay_request', 'relay_summary', 'relay_task', 'relay_followup',
  // host read-only tools
  'read', 'glob', 'grep', 'web_search', 'web_fetch', 'list_agents', 'wait_agent',
])

/** relay tools whose *action* is read-only even though the tool can write. */
const READONLY_ACTIONS = {
  relay_request: new Set(['list', 'reply', 'close']),
  relay_task: new Set(['list']),
  relay_followup: new Set(['list']),
  relay_conventions: new Set(['read', 'list', 'propose']),
}

/** Is this call read-only under the sandbox? Returns null to allow, or a reason string. */
export function readOnlyVerdict(name, args = {}) {
  if (!READONLY_TOOLS.has(name)) {
    return `read-only: "${name}" changes state. While answering a collaboration request, only read-only tools are allowed; ask the human to run ${name} if it is really needed.`
  }
  const actions = READONLY_ACTIONS[name]
  if (actions && !actions.has(String(args?.action ?? ''))) {
    return `read-only: ${name} action "${args?.action}" changes state. Only ${[...actions].join('/')} are allowed while answering a request; ask the human for the rest.`
  }
  return null
}

/** Tracks which Sessions are serving a request and for how much longer. */
export class RequestWindows {
  #open = new Map() // sessionId -> { until: number, steps: number, reason }
  #maxSteps
  #maxMs
  #now
  #changed = null

  constructor({ maxSteps = 12, maxMs = 30 * 60000, now = Date.now } = {}) {
    this.#maxSteps = maxSteps
    this.#maxMs = maxMs
    this.#now = now
  }

  /** Called by the Host when it delivers a request/answer into a Session. */
  open(sessionId, { reason = 'request' } = {}) {
    if (!sessionId) return
    const cur = this.#open.get(sessionId)
    this.#open.set(sessionId, { until: this.#now() + this.#maxMs, steps: cur ? cur.steps : 0, reason })
    this.#changed?.()
  }

  /** A human message in this Session ends the window: the human is back in charge. */
  close(sessionId) {
    if (this.#open.delete(sessionId)) this.#changed?.()
  }

  /** One model step consumed; the window closes when the budget is spent. */
  step(sessionId) {
    const w = this.#open.get(sessionId)
    if (!w) return false
    w.steps++
    if (w.steps >= this.#maxSteps || this.#now() >= w.until) { this.#open.delete(sessionId); this.#changed?.(); return false }
    return true
  }

  isOpen(sessionId) {
    const w = this.#open.get(sessionId)
    return Boolean(w) && this.#now() < w.until
  }

  get(sessionId) { return this.#open.get(sessionId) ?? null }

  list() { return [...this.#open.entries()].map(([sessionId, w]) => ({ sessionId, ...w })) }

  set onChange(fn) { this.#changed = fn }

  /**
   * The guard for `ctx.tools.guard()`: deny state-changing calls while the
   * calling agent's Session has an open window. Agents without a window are
   * not touched.
   */
  /** The `ctx.tools.guard()` callback: `exec.name`, `exec.arguments`, `exec.agent?.id`. */
  guard() {
    return (exec) => {
      const agentId = exec?.agent?.id
      if (!agentId || !this.isOpen(agentId)) return undefined
      return readOnlyVerdict(exec.name, exec.arguments) ?? undefined
    }
  }
}
