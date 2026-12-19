/**
 * Optional automatic-memory layer backed by Mem0 OSS (`mem0ai/oss`).
 * Disabled unless `url` (an OpenAI-compatible LLM/embedding endpoint) is set.
 * Mem0 extracts semantic facts from thread comments and retrieves them for
 * wake context; the curated fixed slots in MemoryStore stay the source of
 * truth for 我的工作方式 / 项目上下文.
 */
const clone = (v) => JSON.parse(JSON.stringify(v))

function parseScope({ repo = '', provider = 'github', login = '' } = {}) {
  let prov = String(provider || 'github').toLowerCase()
  let ref = String(repo || '').trim()
  const m = /^(github|gitee):/i.exec(ref)
  if (m) { prov = m[1].toLowerCase(); ref = ref.slice(m[0].length) }
  ref = ref.replace(/^\/+|\/+$/g, '')
  const who = String(login || 'local').trim() || 'local'
  return { userId: `github-chat:${prov}:${who}`, agentId: `github-chat:${prov}:${ref}` }
}

export class Mem0Memory {
  #url
  #apiKey
  #model
  #embedModel
  #dbPath
  #topK
  #clientFactory
  #client = null
  #logger

  constructor({ url = '', apiKey = '', model = 'gpt-4o-mini', embedModel = 'text-embedding-3-small', dbPath = '', topK = 5, clientFactory = null, logger = null } = {}) {
    this.#url = String(url || '').trim()
    this.#apiKey = String(apiKey || '').trim() || 'local'
    this.#model = String(model || '').trim() || 'gpt-4o-mini'
    this.#embedModel = String(embedModel || '').trim() || 'text-embedding-3-small'
    this.#dbPath = String(dbPath || '').trim()
    this.#topK = Math.max(1, Number(topK) || 5)
    this.#clientFactory = typeof clientFactory === 'function' ? clientFactory : null
    this.#logger = logger
  }

  get enabled() { return Boolean(this.#url) }

  async #memory() {
    if (this.#client) return this.#client
    const config = {
      embedder: { provider: 'openai', config: { apiKey: this.#apiKey, baseURL: this.#url, model: this.#embedModel } },
      vectorStore: { provider: 'memory', config: { collectionName: 'github_chat_memories', dbPath: this.#dbPath || undefined } },
      llm: { provider: 'openai', config: { apiKey: this.#apiKey, baseURL: this.#url, model: this.#model } },
      disableHistory: true,
    }
    if (this.#clientFactory) {
      this.#client = await this.#clientFactory(config)
    } else {
      const { Memory } = await import('mem0ai/oss')
      this.#client = new Memory(config)
    }
    return this.#client
  }

  /** Extract + store memories from the tail of a thread (best-effort caller). */
  async rememberThread({ repo = '', provider = 'github', login = '', number = '', rootCommentId = '', title = '', comments = [] } = {}) {
    if (!this.enabled) return { enabled: false, added: 0, results: [] }
    const { userId, agentId } = parseScope({ repo, provider, login })
    const who = String(login || '')
    const messages = (Array.isArray(comments) ? comments : [])
      .filter((c) => c && String(c.body ?? c.content ?? '').trim())
      .slice(-12)
      .map((c) => ({
        role: c.author && who && c.author === who ? 'assistant' : 'user',
        content: `@${c.author || 'unknown'}: ${String(c.body ?? c.content ?? '').trim()}`,
      }))
    if (!messages.length) return { enabled: true, added: 0, results: [] }
    const mem = await this.#memory()
    const runId = `thread:${number}` + (rootCommentId ? '/' + rootCommentId : '')
    const res = await mem.add(messages, {
      userId, agentId, runId,
      metadata: { repo: String(repo || ''), provider: String(provider || 'github'), number: String(number ?? ''), rootCommentId: String(rootCommentId || ''), title: String(title || '') },
    })
    const results = Array.isArray(res?.results) ? res.results : []
    return { enabled: true, added: results.length, results }
  }

  async search({ repo = '', provider = 'github', login = '', query = '', limit } = {}) {
    if (!this.enabled) return []
    const text = String(query || '').trim()
    if (!text) return []
    const { userId, agentId } = parseScope({ repo, provider, login })
    const mem = await this.#memory()
    const res = await mem.search(text, { topK: Number(limit) || this.#topK, filters: { user_id: userId, agent_id: agentId } })
    return Array.isArray(res?.results) ? res.results : []
  }

  async list({ repo = '', provider = 'github', login = '' } = {}) {
    if (!this.enabled) return []
    const { userId, agentId } = parseScope({ repo, provider, login })
    const mem = await this.#memory()
    const res = await mem.getAll({ topK: 100, filters: { user_id: userId, agent_id: agentId } })
    return Array.isArray(res?.results) ? res.results : []
  }

  async remove({ repo = '', provider = 'github', login = '', id } = {}) {
    if (!this.enabled) throw new Error('Mem0 is not configured')
    const all = await this.list({ repo, provider, login })
    if (!all.some((x) => String(x.id) === String(id))) throw new Error('memory not found')
    const mem = await this.#memory()
    return mem.delete(String(id))
  }
}

export { parseScope as mem0Scope }
