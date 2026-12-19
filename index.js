/**
 * GitHub chat: turn GitHub issues and pull requests into chat channels inside
 * DeepSeek Harness. See docs/DETAIL.md for the user-facing model.
 *
 * Host half (this file):
 *   - reads a GitHub token from the `gh` CLI login (or config.token), wraps
 *     the GitHub REST API (lib/github.js)
 *   - watches notifications and parks mentions/review requests/assignments
 *     in an inbox until a human admits them (lib/watcher.js, lib/inbox.js)
 *   - exposes one ChatService to both the agent tools and the panel's HTTP
 *     routes (lib/chat-service.js, lib/http-api.js)
 *   - registers the panel's JSON API on DSH's own web server
 * The browser half lives in client.js.
 *
 * @module @local/dsh-github-chat
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { homedir } from 'node:os'
import { join } from 'node:path'
import Schema from '@deepseek-ai/schemastery'
import { defineTool, ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { createClient, defaultApiBase, ProviderRouter, qualifyRepo } from './lib/provider.js'
import { Watcher } from './lib/watcher.js'
import { ChatService, MAX_COMMENT_CHARS } from './lib/chat-service.js'
import { SessionRegistry } from './lib/sessions.js'
import { Inbox, formatEntry } from './lib/inbox.js'
import { AgentActivity } from './lib/agent-activity.js'
import { mentionRoute } from './lib/mentions.js'
import { createApiHandler } from './lib/http-api.js'
import { detectRepoRef } from './lib/project.js'
import { WatchHub } from './lib/watch-hub.js'
import { MemoryStore, SCOPE_SLOTS, SCOPE_LABELS, scopeKey, MAX_SLOT_CHARS } from './lib/memory-store.js'
import { buildDigest, resolveScopes, searchMemory, DIGEST_BUDGETS } from './lib/memory-context.js'
import { DRAFT_SYSTEM, buildDraftContext, buildDraftUserText } from './lib/draft-chat.js'

const execFileAsync = promisify(execFile)

export const name = 'github-chat'
export const inject = ['tools', 'agents']

export const Config = Schema.object({
  /**
   * Repositories to chat in: `owner/name` (uses the default provider) or
   * provider-qualified `github:owner/name` / `gitee:owner/name` so GitHub and
   * Gitee repos can be listed side by side. Empty lets the panel ask for one.
   */
  repos: Schema.array(Schema.string()).default([]),
  /** How often the Host polls GitHub notifications, in seconds. */
  pollSeconds: Schema.number().default(15),
  /** How often the Host polls the thread the panel is looking at (SSE push), in seconds. Unchanged polls are ETag 304s. */
  watchSeconds: Schema.number().default(2),
  /**
   * How long the Host serves repeated reads (thread lists, channel lists,
   * thread details) from memory before asking GitHub/Gitee again. Every
   * upstream call costs ~0.8s; tab switches and the panel's periodic
   * refetches reuse the same data, so a short TTL turns them into ~0ms.
   * Writes and detected thread changes evict immediately. 0 disables.
   */
  cacheSeconds: Schema.number().default(30),
  /** Dedicated chat repo for Slack-like channels (issues carrying channelLabel). Empty disables channels. */
  chatRepo: Schema.string().default(''),
  /** Label that marks a channel issue in chatRepo. */
  channelLabel: Schema.string().default('channel'),
  /**
   * What happens to a new mention/review request/assignment. `inbox` (default)
   * parks it until a human runs /gh-accept; `steer` delivers straight into the
   * default Session and wakes the Agent.
   */
  inbound: Schema.union(['inbox', 'steer']).default('inbox'),
  /** Default provider for unprefixed `owner/name` repo refs: github or gitee. */
  provider: Schema.union(['github', 'gitee']).default('github'),
  /** API base URL for the default provider. Empty = provider's public default. */
  apiBase: Schema.string().default(''),
  /**
   * Optional GitHub token override. Empty = use `gh auth login` (`gh auth token`).
   * (When `provider: gitee`, this field is kept as a legacy fallback for the
   * Gitee token too; prefer `giteeToken`.)
   */
  token: Schema.string().default(''),
  /** Gitee personal access token for Gitee (also used for `gitee:` repo refs). Empty = env GITEE_TOKEN. */
  giteeToken: Schema.string().default(''),
  /** Register the panel's JSON API on DSH's web server. */
  httpApi: Schema.boolean().default(true),
  /** Local Agent memory file. Empty = ~/.dsh/github-chat/memory.json. */
  memoryFile: Schema.string().default(''),
  /** Directory for human-readable Markdown mirrors of memory slots. Empty = ~/.dsh/github-chat/memory. */
  memoryFilesDir: Schema.string().default(''),
})

const jsonOut = (schema) => ({ schema, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] })

/**
 * Get a GitHub token from the local `gh` CLI login. Tries the usual locations
 * because a GUI-launched DSH process can have a minimal PATH.
 */
export async function readGhToken() {
  const candidates = [
    process.env.DSH_GH_BIN,
    'gh',
    '/opt/homebrew/bin/gh',
    '/usr/local/bin/gh',
    join(homedir(), '.homebrew/bin/gh'),
    join(homedir(), '.local/bin/gh'),
  ].filter(Boolean)
  let lastErr
  for (const bin of candidates) {
    try {
      const { stdout } = await execFileAsync(bin, ['auth', 'token'], { timeout: 8000 })
      const token = String(stdout ?? '').trim()
      if (token) return token
    } catch (err) {
      lastErr = err
    }
  }
  throw new Error(`no GitHub token: run \`gh auth login\` first (${lastErr?.message ?? 'gh not found'})`)
}

/**
 * Read a secret by environment-variable name: the Harness credential store
 * first (`refs:` in ~/.dsh/.credentials.yaml, owner-only), then the process
 * environment (launch env, project .env, harness-home .env). Returns '' when
 * neither has it. The store is optional so the plugin still loads without it.
 */
export async function resolveSecret(ctx, name) {
  try {
    const credentials = ctx.get?.('credentials')
    if (credentials && typeof credentials.resolve === 'function') {
      const hit = await credentials.resolve(credentialRef(name))
      if (hit && typeof hit.value === 'string' && hit.value.trim()) return hit.value.trim()
    }
  } catch { /* fall through to the environment */ }
  return String(process.env[name] ?? '').trim()
}

/** Validate the config's repo list at start so a typo fails loudly. */
function checkRepos(repos) {
  for (const r of repos) {
    if (!/^(?:(?:github|gitee):)?[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(r)) {
      throw new Error(`invalid repository "${r}" in config.repos — expected owner/name or github:owner/name / gitee:owner/name`)
    }
  }
}

const threadOutProps = {
  number: { type: 'string', required: true },
  title: { type: 'string', required: true },
  state: { type: 'string', required: true },
  isPull: { type: 'boolean', required: true },
  author: { type: 'string', required: true },
  updatedAt: { type: 'string', required: true },
  comments: { type: 'integer', required: true },
  url: { type: 'string', required: true },
}

const commentOutProps = {
  id: { type: 'integer', required: true },
  author: { type: 'string', required: true },
  body: { type: 'string', required: true },
  createdAt: { type: 'string', required: true },
  url: { type: 'string', required: true },
}

export function apply(ctx, config) {
  const log = (...a) => ctx.logger?.info?.(...a)
  const warn = (...a) => ctx.logger?.warn?.(...a)
  const registry = new SessionRegistry()
  const inbox = new Inbox()
  const activity = new AgentActivity()
  const memoryStore = new MemoryStore({
    file: String(config.memoryFile ?? '').trim() || join(homedir(), '.dsh', 'github-chat', 'memory.json'),
    mirrorDir: String(config.memoryFilesDir ?? '').trim() || join(homedir(), '.dsh', 'github-chat', 'memory'),
  })
  const state = {
    ready: null,
    error: null,
    github: null,
    service: null,
    watcher: null,
    viewer: null,
  }

  // ---- local memory helpers ------------------------------------------------

  const memoryProvider = (repo) => {
    const ref = String(repo || '')
    if (/^gitee:/i.test(ref)) return 'gitee'
    if (/^github:/i.test(ref)) return 'github'
    return state.provider || 'github'
  }
  const memoryLogin = (repo) => {
    const p = memoryProvider(repo)
    return (state.viewers && state.viewers[p] && state.viewers[p].login)
      || (state.viewer && state.viewer.login) || ''
  }
  const memoryDigest = (args = {}) => {
    try {
      const repo = String(args.repo ?? '')
      const provider = args.provider || memoryProvider(repo)
      const login = args.login != null ? args.login : (repo ? memoryLogin(repo) : ((state.viewers && state.viewers[provider] && state.viewers[provider].login) || (state.viewer && state.viewer.login) || ''))
      return buildDigest({
        store: memoryStore, provider, login, repo,
        number: args.number == null ? '' : String(args.number),
        rootCommentId: args.rootCommentId == null ? '' : String(args.rootCommentId),
      })
    } catch (err) {
      warn('github-chat: memory digest failed', String(err?.message ?? err))
      return ''
    }
  }

  /** Resolve the MemoryStore key for one scope from tool/HTTP args. */
  const memoryTarget = (args = {}, { repoArg } = {}) => {
    const scope = String(args.scope ?? '')
    if (!Object.prototype.hasOwnProperty.call(SCOPE_SLOTS, scope)) throw new Error('unknown memory scope: ' + scope)
    let repo = ''
    if (scope === 'personal') {
      repo = args.repo ? resolveRepoArg(args.repo) : ''
    } else {
      repo = resolveRepoArg(repoArg !== undefined ? repoArg : args.repo)
    }
    const provider = scope === 'personal' && !repo ? ((state.provider || 'github')) : memoryProvider(repo)
    const login = scope === 'personal'
      ? ((state.viewers && state.viewers[provider] && state.viewers[provider].login) || (state.viewer && state.viewer.login) || '')
      : memoryLogin(repo)
    const number = args.number == null ? '' : String(args.number)
    const rootCommentId = args.rootCommentId == null ? '' : String(args.rootCommentId)
    const key = scopeKey({ scope, provider, login, repo, number, rootCommentId })
    return { scope, key, provider, login, repo, number, rootCommentId }
  }

  const memorySlotOut = (slot) => ({
    slot: slot.slot, label: slot.label, content: slot.content,
    updatedAt: slot.updatedAt, updatedBy: slot.updatedBy,
  })

  const memorySearchPayload = (args = {}) => {
    const query = String(args.query ?? '')
    if (!query.trim()) throw new Error('query is required')
    let repo = ''
    if (args.repo) repo = resolveRepoArg(args.repo)
    else if ((config.repos ?? []).length === 1) repo = String((config.repos ?? [])[0])
    else repo = String(config.chatRepo ?? '').trim()
    const provider = repo ? memoryProvider(repo) : (state.provider || 'github')
    const login = repo ? memoryLogin(repo) : ((state.viewers && state.viewers[provider] && state.viewers[provider].login) || (state.viewer && state.viewer.login) || '')
    return { hits: searchMemory({ store: memoryStore, provider, login, repo, query, limit: args.limit ? Number(args.limit) : 8 }) }
  }

  const memoryReadPayload = (args = {}) => {
    const scope = args.scope
    if (!scope) {
      let repo = ''
      if (args.repo) repo = resolveRepoArg(args.repo)
      else if ((config.repos ?? []).length === 1) repo = String((config.repos ?? [])[0])
      else repo = String(config.chatRepo ?? '').trim()
      const provider = repo ? memoryProvider(repo) : (state.provider || 'github')
      const login = repo ? memoryLogin(repo) : ((state.viewers && state.viewers[provider] && state.viewers[provider].login) || (state.viewer && state.viewer.login) || '')
      const number = args.number == null ? '' : String(args.number)
      const rootCommentId = args.rootCommentId == null ? '' : String(args.rootCommentId)
      const scopes = resolveScopes({ store: memoryStore, provider, login, repo, number, rootCommentId })
      let context = scopes.map((ctx) => ({ scope: ctx.scope, key: ctx.key, slots: ctx.slots.filter((s) => !args.slot || s.slot === args.slot).map(memorySlotOut) }))
        .filter((ctx) => ctx.slots.length)
      const digest = memoryDigest({ repo, provider, login, number, rootCommentId })
      return { provider, context, digest }
    }
    const target = memoryTarget(args)
    const slots = memoryStore.listScope(target.key).filter((s) => (!args.slot || s.slot === args.slot) && s.content && s.content.trim())
    const context = slots.length ? [{ scope: target.scope, key: target.key, slots: slots.map(memorySlotOut) }] : []
    const digest = memoryDigest({ repo: target.repo, provider: target.provider, login: target.login, number: target.number, rootCommentId: target.rootCommentId })
    return { provider: target.provider, context, digest }
  }

  const MEMORY_LIMITS = { maxSlotChars: MAX_SLOT_CHARS, budgets: DIGEST_BUDGETS }

  const memoryHttpGet = (args = {}) => {
    const scope = String(args.scope ?? '')
    if (scope) {
      const target = memoryTarget(args)
      return {
        provider: target.provider, scope: target.scope, key: target.key,
        slots: memoryStore.listScope(target.key),
        digest: memoryDigest({ repo: target.repo, provider: target.provider, login: target.login, number: target.number, rootCommentId: target.rootCommentId }),
        limits: MEMORY_LIMITS,
      }
    }
    let repo = ''
    if (args.repo) repo = resolveRepoArg(args.repo)
    else if ((config.repos ?? []).length === 1) repo = String((config.repos ?? [])[0])
    else repo = String(config.chatRepo ?? '').trim()
    const provider = repo ? memoryProvider(repo) : (state.provider || 'github')
    const login = repo ? memoryLogin(repo) : ((state.viewers && state.viewers[provider] && state.viewers[provider].login) || (state.viewer && state.viewer.login) || '')
    const number = args.number == null ? '' : String(args.number)
    const rootCommentId = args.rootCommentId == null ? '' : String(args.rootCommentId)
    const keys = []
    if (login) keys.push({ scope: 'personal', key: scopeKey({ scope: 'personal', provider, login }) })
    if (repo) keys.push({ scope: 'workspace', key: scopeKey({ scope: 'workspace', provider, repo }) })
    if (repo && number) {
      keys.push({ scope: 'channel', key: scopeKey({ scope: 'channel', provider, repo, number }) })
      keys.push({ scope: 'thread', key: scopeKey({ scope: 'thread', provider, repo, number, rootCommentId }) })
    }
    return {
      provider, repo, number, rootCommentId,
      contexts: keys.map(({ scope: s, key }) => ({ scope: s, key, label: SCOPE_LABELS[s], slots: memoryStore.listScope(key) })),
      digest: memoryDigest({ repo, provider, login, number, rootCommentId }),
      limits: MEMORY_LIMITS,
    }
  }

  const memoryHttpWrite = async (args = {}) => {
    const target = memoryTarget(args)
    const slot = String(args.slot ?? '')
    if (!Object.prototype.hasOwnProperty.call(SCOPE_SLOTS[target.scope], slot)) throw new Error('unknown memory slot: ' + slot)
    if (typeof args.content !== 'string') throw new Error('memory content must be a string')
    const res = await memoryStore.write({ key: target.key, slot, content: args.content, by: 'human' })
    return { ok: true, scope: target.scope, key: target.key, slot, label: SCOPE_SLOTS[target.scope][slot], updatedAt: res.updatedAt, updatedBy: res.updatedBy, chars: res.chars, slots: memoryStore.listScope(target.key) }
  }

  const memoryHttpRestore = async (args = {}) => {
    const target = memoryTarget(args)
    const slot = String(args.slot ?? '')
    if (!Object.prototype.hasOwnProperty.call(SCOPE_SLOTS[target.scope], slot)) throw new Error('unknown memory slot: ' + slot)
    const index = Number(args.index)
    if (!Number.isInteger(index) || index < 0) throw new Error('revision index must be a non-negative integer')
    const res = await memoryStore.restore({ key: target.key, slot, index, by: 'human' })
    return { ok: true, scope: target.scope, key: target.key, slot, label: SCOPE_SLOTS[target.scope][slot], updatedAt: res.updatedAt, updatedBy: res.updatedBy, chars: res.chars, slots: memoryStore.listScope(target.key) }
  }

  /** Right-sidebar temp draft chat: current DSH default model, thread-only context, no tools/files. */
  const draftChat = async (body = {}, { onDelta } = {}) => {
    const llm = typeof ctx.get === 'function' ? ctx.get('llm') : null
    if (!llm || typeof llm.stream !== 'function') throw new Error('DSH LLM service is unavailable')
    const pick = ctx.get?.('agentDefaultModel')?.currentSelection?.()
    if (!pick || !pick.provider || !pick.model) throw new Error('No default DSH model is selected')
    const repo = resolveRepoArg(body.repo)
    if (body.number == null || String(body.number).trim() === '') throw new Error('number is required')
    const { thread, comments } = await state.service.getThread({ repo, number: body.number })
    const context = buildDraftContext({ repo, number: body.number, thread, comments })
    const history = Array.isArray(body.messages) ? body.messages.slice(-20).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', text: String(m.text || '') })).filter((m) => m.text.trim()) : []
    if (!history.length) throw new Error('messages are required')
    const userText = buildDraftUserText({ context, messages: history })
    const options = {
      provider: pick.provider, model: pick.model,
      system: DRAFT_SYSTEM,
      messages: [{ role: 'user', content: [{ type: 'text', text: userText }] }],
    }
    if (pick.reasoningEffort) options.reasoningEffort = pick.reasoningEffort
    let text = ''
    for await (const chunk of llm.stream(options)) {
      if (!chunk) continue
      if (chunk.type === 'reasoning-delta') {
        const d = String(chunk.text || '')
        if (d) onDelta?.('reasoning', d)
      } else if (chunk.type === 'text-delta') {
        const d = String(chunk.text || '')
        text += d
        if (d) onDelta?.('text', d)
      } else if (chunk.type === 'finish') {
        const kind = chunk.reason && chunk.reason.kind
        if (kind === 'error' || kind === 'aborted') throw new Error(chunk.reason.failure?.message || (kind === 'aborted' ? 'aborted' : 'model call failed'))
      }
    }
    return { text }
  }

  // ---- inbound: GitHub event -> inbox or default Session -------------------


  /** Text an Agent sees for one notification event. */
  const eventText = (ev) => {
    const head = `${ev.title}\n${ev.url}\n`
    const base = (ev.reason === 'mention' || ev.reason === 'manual')
      ? head + 'The user explicitly asked for you (@you /agent or a manual wake). Use gh_chat_read to read the thread, then gh_chat_reply to reply; do not stay silent.'
      : head + 'Use gh_chat_read to read the thread, then gh_chat_reply to reply if the user asks.'
    const digest = memoryDigest({ repo: ev.repo, number: ev.number, rootCommentId: ev.rootCommentId })
    if (!digest) return base
    return base + '\n\n' + digest
      + '\n\nAfter handling this thread, update memory with gh_memory_write: at least the thread slots status / open_questions / next_steps; you may update channel / workspace / personal memory when something stable is worth remembering.'
  }

  /** Deliver one event into a Session by id; returns { messageId } or { error }. */
  const deliverTo = (sessionId, ev) => {
    const result = registry.deliver(sessionId, {
      headline: `GitHub ${String(ev.reason).replace(/_/g, ' ')} in ${ev.repo}#${ev.number}: `,
      text: eventText(ev),
    })
    if ('error' in result) return result
    activity.record({
      kind: 'wake', repo: ev.repo, number: ev.number, title: ev.title || '', reason: ev.reason || '',
      url: ev.url || '', at: Date.now(),
    })
    log('github-chat: delivered to Session', sessionId, `${ev.repo}#${ev.number}`)
    return result
  }

  /** Deliver an event to the current default Session (used by the panel's Wake button). */
  const deliverEvent = async (ev) => {
    const sid = registry.defaultSessionId()
    if (!sid) return { error: 'no addressable Session on this Host' }
    return deliverTo(sid, ev)
  }

  /** One new GitHub notification, after the watcher's dedupe. */
  const onEvent = async (ev) => {
    // Plain @me mentions are for the human; only @me /agent reaches the Agent.
    if (ev.reason === 'mention' && ev.repo && ev.number != null) {
      const viewerLogin = state.viewer?.login || state.viewers?.github?.login || ''
      try {
        const { thread, comments } = await state.service.getThread({ repo: ev.repo, number: ev.number })
        const latest = comments.length ? comments[comments.length - 1] : null
        const text = latest ? latest.body : (thread?.body || '')
        const route = mentionRoute(text, viewerLogin)
        if (route !== 'agent') {
          log('github-chat: mention is for the human, not the Agent (add “/agent” after @you to wake the Agent)', `${ev.repo}#${ev.number}`)
          return
        }
        const channelLabel = String(config.channelLabel ?? 'channel').trim() || 'channel'
        const isChannel = Array.isArray(thread?.labels) && thread.labels.includes(channelLabel)
        if (isChannel && latest) {
          const byId = new Map(comments.map((c) => [String(c.id), c]))
          let cur = latest; const seen = new Set()
          while (cur && cur.replyTo && byId.has(String(cur.replyTo)) && !seen.has(String(cur.id))) {
            seen.add(String(cur.id)); cur = byId.get(String(cur.replyTo))
          }
          if (cur && cur.id != null) ev = { ...ev, rootCommentId: String(cur.id) }
        }
      } catch (err) {
        warn('github-chat: mention routing failed; not delivering to the Agent', String(err?.message ?? err))
        return
      }
    }
    if (config.inbound === 'steer') {
      const sid = registry.defaultSessionId()
      if (!sid) {
        warn('github-chat: notification dropped — no addressable Session; it remains unread on GitHub')
        return
      }
      deliverTo(sid, ev)
      return
    }
    const entry = inbox.push(ev)
    log('github-chat: new notification parked in inbox', `#${entry.seq}`, `${ev.repo}#${ev.number}`, ev.reason, '— run /gh-inbox to review')
  }

  /** Deliver one parked event into the Agent whose composer ran /gh-accept. */
  const acceptInto = (agent, entry) => {
    const message = createUserMessage({
      content: [
        { type: 'text', text: `GitHub ${String(entry.reason).replace(/_/g, ' ')} in ${entry.repo}#${entry.number}: ` },
        { type: 'text', text: eventText(entry) },
      ],
      source: { kind: 'agent-message', form: 'relay', senderSessionId: '' },
    })
    agent.steer(message)
    registry.touch(agent.id)
    return message.id
  }

  const parseSeq = (raw) => {
    const n = Number.parseInt(String(raw ?? '').trim(), 10)
    return Number.isInteger(n) && n > 0 ? n : null
  }

  // ---- slash commands: the human's gate into the mailbox -------------------

  ctx.inject(['commands'], (scope) => {
    scope.commands.register({
      name: 'gh-inbox',
      description: 'List GitHub notifications waiting for your decision',
      handler: () => {
        const entries = inbox.list()
        if (!entries.length) return { kind: 'success', text: 'GitHub inbox is empty.' }
        return { kind: 'success', text: entries.map(formatEntry).join('\n') }
      },
    })
    scope.commands.register({
      name: 'gh-accept',
      description: 'Deliver a parked GitHub notification into this Session',
      input: { hint: '<number>' },
      handler: ({ agent, rawInput }) => {
        const seq = parseSeq(rawInput)
        if (seq === null) return { kind: 'error', text: 'Usage: /gh-accept <number>  (see /gh-inbox)' }
        const entry = inbox.take(seq)
        if (!entry) return { kind: 'error', text: `No parked GitHub notification #${seq}.` }
        const id = acceptInto(agent, entry)
        return { kind: 'success', text: `Delivered #${seq} (${entry.repo}#${entry.number}) into this Session (${id}).` }
      },
    })
    scope.commands.register({
      name: 'gh-dismiss',
      description: 'Discard a parked GitHub notification without delivering it',
      input: { hint: '<number>' },
      handler: ({ rawInput }) => {
        const seq = parseSeq(rawInput)
        if (seq === null) return { kind: 'error', text: 'Usage: /gh-dismiss <number>' }
        const entry = inbox.take(seq)
        return entry
          ? { kind: 'success', text: `Discarded #${seq} (${entry.repo}#${entry.number}).` }
          : { kind: 'error', text: `No parked GitHub notification #${seq}.` }
      },
    })
  })

  // ---- agent tools ---------------------------------------------------------

  const resolveRepoArg = (repo) => {
    const list = config.repos ?? []
    if (repo) return String(repo).trim()
    if (list.length === 1) return list[0]
    throw new ToolArgsError([`repo is required (configured repositories: ${list.join(', ') || 'none'})`])
  }

  ctx.tools.register(defineTool({
    name: 'gh_chat_list',
    host: 'independent',
    description: 'List issues and pull requests of a configured repository as chat threads, newest activity first. Returns number, title, state, author, comment count and URL. Use gh_chat_read for one thread.',
    parameters: {
      repo: { type: 'string', description: 'Repository as owner/name, optionally provider-qualified (github:owner/name or gitee:owner/name). May be omitted when exactly one repository is configured.' },
      state: { type: 'string', description: 'Filter by state: open, closed or all (default all).' },
    },
    output: jsonOut({
      type: 'object',
      additionalProperties: false,
      properties: {
        repo: { type: 'string', required: true },
        threads: {
          type: 'array', required: true,
          items: { type: 'object', additionalProperties: false, properties: threadOutProps },
        },
      },
    }),
    presentCall: (args) => ({ card: 'generic', kind: 'other', title: 'Issue threads', rawInput: String(args.repo ?? ''), content: [] }),
    async execute(args, exec) {
      await state.ready
      if (state.error) throw new ToolContextUnavailableError(`Chat is not connected: ${state.error}`)
      exec?.signal?.throwIfAborted?.()
      const repo = resolveRepoArg(args.repo)
      const res = await state.service.listThreads({ repo, state: args.state || 'all' })
      return { repo: res.repo, threads: res.threads.map((t) => ({ ...t, number: String(t.number) })) }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'gh_chat_read',
    host: 'independent',
    description: 'Read one issue or pull request thread: its description, every conversation comment (author, body, time, URL), and the local memory digest for that thread.',
    parameters: {
      repo: { type: 'string', description: 'Repository as owner/name, optionally provider-qualified (github:owner/name or gitee:owner/name). May be omitted when exactly one repository is configured.' },
      number: { type: 'string', required: true, description: 'Issue or pull request number/key (GitHub: digits; Gitee: alphanumeric like I9ABCD).' },
    },
    output: jsonOut({
      type: 'object',
      additionalProperties: false,
      properties: {
        repo: { type: 'string', required: true },
        number: { type: 'string', required: true },
        title: { type: 'string', required: true },
        state: { type: 'string', required: true },
        isPull: { type: 'boolean', required: true },
        author: { type: 'string', required: true },
        body: { type: 'string', required: true },
        url: { type: 'string', required: true },
        createdAt: { type: 'string', required: true },
        updatedAt: { type: 'string', required: true },
        memory: { type: 'string', required: true },
        comments: {
          type: 'array', required: true,
          items: { type: 'object', additionalProperties: false, properties: commentOutProps },
        },
      },
    }),
    presentCall: (args) => ({ card: 'generic', kind: 'other', title: 'Read issue/PR thread', rawInput: `${args.repo ?? ''}#${args.number ?? ''}`, content: [] }),
    async execute(args, exec) {
      await state.ready
      if (state.error) throw new ToolContextUnavailableError(`Chat is not connected: ${state.error}`)
      exec?.signal?.throwIfAborted?.()
      const repo = resolveRepoArg(args.repo)
      const { number, thread, comments } = await state.service.getThread({ repo, number: args.number })
      return {
        repo, number: String(number),
        title: thread.title, state: thread.state, isPull: thread.isPull,
        author: thread.author, body: thread.body, url: thread.url,
        createdAt: thread.createdAt, updatedAt: thread.updatedAt,
        memory: memoryDigest({ repo, number }),
        comments,
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'gh_memory_read',
    host: 'independent',
    description: 'Read local Agent memory slots (我的工作方式 / 项目上下文 / 频道上下文 / 任务上下文). Omit scope to get the digest and all non-empty slots that apply to the current thread; pass scope (and slot) for full detail. Memory is local-only background notes and may be stale.',
    parameters: {
      repo: { type: 'string', description: 'Repository as owner/name, optionally provider-qualified. May be omitted when exactly one repository is configured; personal scope needs no repo.' },
      number: { type: 'string', description: 'Issue or pull request number/key (channel/thread scopes need it).' },
      rootCommentId: { type: 'string', description: 'Root comment id for a channel message thread.' },
      scope: { type: 'string', description: 'personal | workspace | channel | thread. Omit to read all applicable scopes.' },
      slot: { type: 'string', description: 'Optional single slot key.' },
    },
    output: jsonOut({
      type: 'object',
      additionalProperties: false,
      properties: {
        provider: { type: 'string', required: true },
        context: {
          type: 'array', required: true,
          items: {
            type: 'object', additionalProperties: false,
            properties: {
              scope: { type: 'string', required: true },
              key: { type: 'string', required: true },
              slots: {
                type: 'array', required: true,
                items: {
                  type: 'object', additionalProperties: false,
                  properties: {
                    slot: { type: 'string', required: true },
                    label: { type: 'string', required: true },
                    content: { type: 'string', required: true },
                    updatedAt: { type: 'number', required: true },
                    updatedBy: { type: 'string', required: true },
                  },
                },
              },
            },
          },
        },
        digest: { type: 'string', required: true },
      },
    }),
    presentCall: (args) => ({ card: 'generic', kind: 'other', title: 'Read Agent memory', rawInput: String(args.scope ?? 'all'), content: [] }),
    async execute(args, exec) {
      await state.ready
      if (state.error) throw new ToolContextUnavailableError(`Chat is not connected: ${state.error}`)
      exec?.signal?.throwIfAborted?.()
      return memoryReadPayload(args)
    },
  }))

  ctx.tools.register(defineTool({
    name: 'gh_memory_write',
    host: 'independent',
    description: 'Write one fixed memory slot (scope + slot + Markdown content). Empty content clears the slot. Agent may write all four scopes: personal (reply_style/collab_rules/common_background), workspace (design_style/requirements/conventions/decisions), channel (purpose/standing_context/decisions), thread (goal/status/open_questions/next_steps). Local-only, revisioned; the human can edit/restore it in the 记忆 panel.',
    parameters: {
      repo: { type: 'string', description: 'Repository as owner/name, optionally provider-qualified. Needed for workspace/channel/thread; personal needs none.' },
      number: { type: 'string', description: 'Issue or pull request number/key (required for channel/thread).' },
      rootCommentId: { type: 'string', description: 'Root comment id for a channel message thread.' },
      scope: { type: 'string', required: true, description: 'personal | workspace | channel | thread' },
      slot: { type: 'string', required: true, description: 'Slot key for that scope.' },
      content: { type: 'string', required: true, description: 'Markdown content (max 4000 chars); empty string clears the slot.' },
    },
    output: jsonOut({
      type: 'object',
      additionalProperties: false,
      properties: {
        ok: { type: 'boolean', required: true },
        scope: { type: 'string', required: true },
        key: { type: 'string', required: true },
        slot: { type: 'string', required: true },
        label: { type: 'string', required: true },
        updatedAt: { type: 'number', required: true },
        updatedBy: { type: 'string', required: true },
        chars: { type: 'integer', required: true },
      },
    }),
    presentCall: (args) => ({ card: 'generic', kind: 'other', title: 'Write Agent memory', rawInput: `${args.scope ?? ''}/${args.slot ?? ''}`, content: [{ type: 'text', text: String(args.content ?? '') }] }),
    async execute(args, exec) {
      await state.ready
      if (state.error) throw new ToolContextUnavailableError(`Chat is not connected: ${state.error}`)
      exec?.signal?.throwIfAborted?.()
      if (typeof args.slot !== 'string' || !args.slot) throw new ToolArgsError(['slot is required'])
      const target = memoryTarget(args)
      const label = SCOPE_SLOTS[target.scope][args.slot]
      if (!label) throw new ToolArgsError([`unknown slot "${args.slot}" for ${target.scope}; valid: ${Object.keys(SCOPE_SLOTS[target.scope]).join(', ')}`])
      const res = await memoryStore.write({ key: target.key, slot: args.slot, content: String(args.content ?? ''), by: 'agent' })
      activity.record({
        kind: 'memory', repo: target.repo, number: target.number, scope: target.scope, slot: args.slot,
        body: String(args.content ?? '').slice(0, 300), at: Date.now(),
      })
      return { ok: true, scope: target.scope, key: target.key, slot: args.slot, label, updatedAt: res.updatedAt, updatedBy: res.updatedBy, chars: res.chars }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'gh_memory_search',
    host: 'independent',
    description: 'Keyword search (no embeddings) over local memory slots for the current workspace and personal memory. Returns matching scope/slot labels and short excerpts; use gh_memory_read for full content.',
    parameters: {
      query: { type: 'string', required: true, description: 'Keywords to look for (all tokens must appear, case-insensitive).' },
      repo: { type: 'string', description: 'Repository as owner/name; may be omitted when one repo is configured.' },
      limit: { type: 'integer', description: 'Maximum number of hits (default 8).' },
    },
    output: jsonOut({
      type: 'object',
      additionalProperties: false,
      properties: {
        hits: {
          type: 'array', required: true,
          items: {
            type: 'object', additionalProperties: false,
            properties: {
              scope: { type: 'string', required: true },
              key: { type: 'string', required: true },
              slot: { type: 'string', required: true },
              label: { type: 'string', required: true },
              excerpt: { type: 'string', required: true },
              updatedAt: { type: 'number', required: true },
            },
          },
        },
      },
    }),
    presentCall: (args) => ({ card: 'generic', kind: 'other', title: 'Search Agent memory', rawInput: String(args.query ?? ''), content: [] }),
    async execute(args, exec) {
      await state.ready
      if (state.error) throw new ToolContextUnavailableError(`Chat is not connected: ${state.error}`)
      exec?.signal?.throwIfAborted?.()
      return memorySearchPayload(args)
    },
  }))

  ctx.tools.register(defineTool({
    name: 'gh_chat_reply',
    host: 'independent',
    description: 'Post a comment on an issue or pull request as the signed-in account. This publishes a real comment visible to everyone with access to the repository — use it only when the user asks you to reply.',
    parameters: {
      repo: { type: 'string', description: 'Repository as owner/name, optionally provider-qualified (github:owner/name or gitee:owner/name). May be omitted when exactly one repository is configured.' },
      number: { type: 'string', required: true, description: 'Issue or pull request number/key (GitHub: digits; Gitee: alphanumeric like I9ABCD).' },
      body: { type: 'string', required: true, description: 'Comment text (Markdown).' },
      replyTo: { type: 'string', description: 'Optional parent comment id — attach this reply to that comment\'s Slack-like thread (visible as a nested reply in the panel).' },
    },
    output: jsonOut({
      type: 'object',
      additionalProperties: false,
      properties: {
        repo: { type: 'string', required: true },
        number: { type: 'string', required: true },
        comment: { type: 'object', required: true, additionalProperties: false, properties: commentOutProps },
      },
    }),
    presentCall: (args) => ({ card: 'generic', kind: 'other', title: 'Issue reply', rawInput: `${args.repo ?? ''}#${args.number ?? ''}`, content: [{ type: 'text', text: String(args.body ?? '') }] }),
    async execute(args, exec) {
      await state.ready
      if (state.error) throw new ToolContextUnavailableError(`Chat is not connected: ${state.error}`)
      exec?.signal?.throwIfAborted?.()
      if (typeof args.body !== 'string' || args.body.trim().length === 0) throw new ToolArgsError(['body must contain non-whitespace text'])
      if (args.body.length > MAX_COMMENT_CHARS) throw new ToolArgsError([`comment is too long (${args.body.length} characters; max ${MAX_COMMENT_CHARS})`])
      const repo = resolveRepoArg(args.repo)
      const res = await state.service.postComment({ repo, number: args.number, body: args.body, replyTo: args.replyTo, agent: true })
      activity.record({
        kind: 'reply', repo: res.repo, number: res.number, commentId: res.comment?.id ?? null,
        replyTo: args.replyTo || null, author: res.comment?.author || '', body: args.body,
        url: res.comment?.url || '', at: Date.now(),
      })
      return { ...res, number: String(res.number) }
    },
  }))

  // ---- panel JSON API on the DSH web server --------------------------------

  /**
   * Project association: a Session's working directory is usually a git
   * checkout; resolve its GitHub remote so the panel can follow the project.
   */
  const resolveProject = async (sessionId) => {
    if (typeof sessionId !== 'string' || !sessionId) throw new Error('sessionId is required')
    const agent = typeof ctx.agents?.get === 'function' ? ctx.agents.get(sessionId) : undefined
    if (!agent) throw new Error('unknown or inactive Session')
    const cwd = agent.session?.header?.cwd ?? null
    if (!cwd) return { sessionId, cwd: null, repo: null }
    const repo = await detectRepoRef(cwd, state.provider || 'github')
    return { sessionId, cwd, repo }
  }

  const watchHub = new WatchHub({
    getService: () => {
      if (!state.service) throw new Error(state.error ?? 'Chat is still starting')
      return state.service
    },
    logger: ctx.logger,
    intervalMs: Number(config.watchSeconds) * 1000,
  })
  ctx.effect(() => () => watchHub.dispose())

  if (config.httpApi !== false) {
    const handler = createApiHandler({
      getService: () => {
        if (!state.service) throw new Error(state.error ?? 'Chat is still starting')
        return state.service
      },
      getRepos: () => [...(config.repos ?? [])],
      inbox,
      activity,
      memoryGet: memoryHttpGet,
      memoryWrite: memoryHttpWrite,
      memoryRestore: memoryHttpRestore,
      draftChat,
      deliverEvent,
      getProject: resolveProject,
      watchHub,
      getChatConfig: () => ({ chatRepo: String(config.chatRepo ?? '').trim(), channelLabel: String(config.channelLabel ?? 'channel').trim() || 'channel', provider: state.provider || 'github', viewers: state.viewers || {} }),
    })
    ctx.inject(['webServer'], (scope) => {
      scope.effect(() => scope.webServer.register({
        kind: 'prefix',
        path: '/api/github-chat',
        handler,
      }))
    })
  }

  // ---- lifecycle -----------------------------------------------------------

  ctx.on('agent/created', ({ agent }) => {
    const entry = registry.register(agent)
    if (entry) log('github-chat: session addressable', entry.name, entry.sessionId)
  })
  ctx.on('agent/disposed', ({ agent }) => {
    registry.unregister(agent.id)
  })

  async function start() {
    checkRepos(config.repos ?? [])
    try { await memoryStore.load() } catch (err) { warn('github-chat: memory store load failed:', String(err?.message ?? err)) }

    const existing = typeof ctx.agents?.list === 'function' ? ctx.agents.list() : []
    let adopted = 0
    for (const agent of existing) if (registry.register(agent)) adopted++
    if (adopted) log('github-chat: adopted', adopted, 'existing session(s)')

    const provider = config.provider === 'gitee' ? 'gitee' : 'github'
    const configToken = typeof config.token === 'string' ? config.token.trim() : ''
    // Secrets live outside the project: the Harness credential store first
    // (refs are owner-only and never appear in config), then the process
    // environment. A config field is still honoured for compatibility but
    // should stay empty so nothing sensitive sits in cordis.patch.yml.
    const giteeToken = String(config.giteeToken ?? '').trim()
      || await resolveSecret(ctx, 'GITEE_TOKEN')
      || (provider === 'gitee' ? configToken : '')
    let githubToken = provider === 'github' ? configToken : ''
      || await resolveSecret(ctx, 'GITHUB_TOKEN')
    if (!githubToken) {
      try {
        githubToken = await readGhToken()
      } catch (err) {
        warn(`github-chat: GitHub not connected: ${err?.message ?? err}`)
      }
    }

    // Both providers may be configured at once. Repo refs route per-provider;
    // unprefixed owner/name uses `provider` (state.provider).
    const clients = {}
    if (githubToken) {
      clients.github = createClient({
        provider: 'github',
        token: githubToken,
        apiBase: provider === 'github' ? (config.apiBase || defaultApiBase('github')) : defaultApiBase('github'),
      })
    }
    if (giteeToken) {
      clients.gitee = createClient({
        provider: 'gitee',
        token: giteeToken,
        apiBase: provider === 'gitee' ? (config.apiBase || defaultApiBase('gitee')) : defaultApiBase('gitee'),
      })
    }
    if (!clients.github && !clients.gitee) {
      throw new Error('no provider credentials: log in with `gh` for GitHub and/or store GITEE_TOKEN in the Harness credential store (or GITEE_TOKEN env)')
    }

    state.provider = provider
    state.clients = clients
    state.github = clients.github || null
    const router = new ProviderRouter({
      clients, defaultProvider: provider,
      cache: Number(config.cacheSeconds) > 0 ? { ttlMs: Number(config.cacheSeconds) * 1000 } : undefined,
    })
    state.service = new ChatService({ github: router, config })

    state.viewers = {}
    for (const [name, client] of Object.entries(clients)) {
      try {
        state.viewers[name] = await client.viewer()
        log(`github-chat: connected to ${name} as`, state.viewers[name].login)
      } catch (err) {
        warn(`github-chat: ${name} connection check failed: ${err?.message ?? err}`)
      }
    }
    state.viewer = state.viewers[provider] || Object.values(state.viewers)[0] || null

    if (clients.github) {
      const watcher = new Watcher({
        github: clients.github,
        // GitHub notifications carry a bare owner/name; qualify so tools route
        // to GitHub even when the default provider is gitee.
        onEvent: (ev) => onEvent({ ...ev, repo: qualifyRepo('github', ev.repo, provider) }),
        logger: ctx.logger,
        pollSeconds: config.pollSeconds,
      })
      state.watcher = watcher
      const stop = watcher.start()
      ctx.effect(() => () => stop())
      if (provider !== 'github' && clients.gitee) log('github-chat: GitHub watcher active alongside Gitee (default provider is Gitee)')
    } else {
      log('github-chat: no GitHub client — notification watcher is disabled')
    }
  }

  state.ready = start().catch((err) => {
    state.error = String(err?.message ?? err)
    warn(`github-chat startup failed: ${state.error}`)
  })

  // Handle for other code (and tests) to inspect the plugin.
  ctx.effect(() => ctx.provide('githubChat', { inbox, activity, memoryStore, state, onEvent, deliverEvent, formatEntry }))

  ctx.effect(() => () => {
    inbox.clear()
  })
}
