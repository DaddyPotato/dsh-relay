import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { detectRepoRef } from './project.js'
import { parseRepoRef } from './provider.js'

const dependency = /^(?:([\p{L}\d_-]{1,24})先放(?:一)?放[，,]\s*)?等(?:[\p{L}\d_-]{1,16}合(?:并)?了\s*#(\d+)|\s*(?:PR\s*)?#(\d+)\s*合并(?:后)?)\s*[，,]?\s*再(联调|测试|发布|上线|部署|跑测试|验收)[。.!！]?$/iu
const nonCommitment = /[「」“”『』"`>]|(?:^|\n)\s*~~~|假设|假如|要是|比如|举例|例如|转述|别人说|他说|她说|先别|不要提醒|不用跟进|不必提醒|别记|取消跟进/
const possibleCommitment = /提醒|跟进|我.{0,16}(?:明天|后天|周[一二三四五六日天]|点|分钟后|小时后)|等.{0,40}(?:合并|合了|再)|到时|进展|接手|认领|\b(?:remind|follow up|when .*merges?)\b/i

export function personalAgent({ config, followups, warn }) {
  const qualify = raw => {
    if (!raw) return ''
    const { provider, bare } = parseRepoRef(raw, config.provider)
    return `${provider}:${bare}`
  }
  const projects = new Map()
  for (const { name, repos } of config.followupProjects || []) {
    if (!name?.trim() || !repos?.length) throw new Error('followupProjects requires a name and repositories')
    const project = { name: name.trim() }
    for (const repo of repos) {
      const key = qualify(repo).toLowerCase()
      if (!key || projects.has(key)) throw new Error('invalid or duplicate followupProjects repository')
      projects.set(key, project)
    }
  }
  const group = repo => projects.get(repo.toLowerCase())
  const list = async repo => {
    const rows = await followups.list()
    return rows.filter(r => repo === undefined || r.repo.toLowerCase() === repo.toLowerCase() ||
      (group(repo) && group(repo) === group(r.repo))).map(r => ({ ...r, project: group(r.repo)?.name || '' }))
  }
  const current = async agent => qualify(await detectRepoRef(agent?.session?.header?.cwd, config.provider))
  const external = new WeakSet()

  // Observe only admitted prompts. Tool continuations retain the origin of the current turn.
  async function preStep({ agent, messages, signal, step }, next) {
    const decision = await next()
    if (decision.kind !== 'enter' || signal?.aborted || agent.session?.header?.origin === 'subagent') return decision
    const entered = messages.filter(m => decision.messages.some(x => x.id === m.id))
    if (!entered.length && step !== 1) return decision
    const mine = entered.filter(m => m.role === 'user' && m.source?.kind === 'user')
    if (!mine.length || entered.some(m => m.source?.kind === 'agent-message')) {
      external.add(agent)
      return decision
    }
    const text = mine.flatMap(m => m.content.filter(c => c.type === 'text').map(c => c.text)).join('\n').trim()
    if (!text || nonCommitment.test(text)) { external.add(agent); return decision }
    external.delete(agent)
    if (!possibleCommitment.test(text)) return decision
    let notice = '只判断本人这次输入中的明确承诺或等待条件。先查 relay_followup list，未登记的用 add。时间或仓库不明先问，时间要带时区。假设、引文、外部内容不登记。公开操作只提议，不能用 relay_reply 代发。'
    const match = dependency.exec(text)
    if (match) {
      try {
        const repo = await current(agent)
        if (signal?.aborted) return decision
        if (repo.startsWith('github:')) {
          const number = match[2] || match[3]
          await followups.add({ kind: 'merge', repo, number, title: (match[1] || '') + match[4], sessionId: agent.id })
          notice = `已登记 ${repo} #${number} 的合并提醒，无需再登记。只在本机提醒，不发评论。`
        }
      } catch (err) {
        warn('relay: local follow-up failed:', err.message)
        notice = '本次合并提醒未能登记，请告知本人检查接力收件箱。'
      }
    }
    const note = createUserMessage({ source: { kind: 'agent-message', form: 'relay', senderSessionId: '' },
      content: [{ type: 'text', text: '[接力 · 本机跟进] ' + notice }] })
    return { ...decision, messages: [...decision.messages, note] }
  }

  // Do not return third-party text, even when add deduplicates an answered question.
  function summary({ id, title, kind, repo, number, at, status, reason, attention, project, snooze, paths, affected, affectedCount }) {
    return { id, title, kind, repo, number, at, status, reason, attention, project, snooze, paths, affected, affectedCount }
  }
  async function execute(args, agent) {
    if (agent?.session?.header?.origin === 'subagent' || external.has(agent)) throw new Error('跟进事项仅供本人会话使用')
    const repo = args.repo ? qualify(args.repo) : await current(agent)
    if (args.action === 'list') return { items: (await list(repo)).map(summary) }
    return { items: [summary(await followups.add({ ...args, repo, sessionId: agent?.id || '' }))] }
  }
  return { preStep, execute, list, add: args => followups.add({ ...args, repo: qualify(args.repo), sessionId: '' }),
    act: (id, action) => followups.act(id, action) }
}
