/**
 * Work digest — the answer to "今天还有什么没弄完？" built from the three
 * local views the Host already keeps: shared tasks, Agent Requests, and the
 * personal follow-ups. Pure: every input is passed in, every output is plain.
 */
export function buildWorkDigest({ tasks = [], requests = [], followups = [], now = Date.now() } = {}) {
  const openTasks = tasks.filter((t) => t.status !== 'done')
  const doneTasks = tasks.filter((t) => t.status === 'done')

  // A task is blocked while one of its dependencies is not done. The task
  // list is the source for "done"; an unknown dependency counts as not done.
  const doneIds = new Map()
  for (const t of tasks) {
    if (t.status === 'done') {
      doneIds.set(t.id.toLowerCase(), true)
      if (t.deliverable) doneIds.set(String(t.deliverable).toLowerCase(), true)
    }
  }
  const isDone = (dep) => doneIds.has(String(dep).toLowerCase())
  const blocked = openTasks
    .map((t) => ({ task: t, waitingOn: (t.deps || []).filter((d) => !isDone(d)) }))
    .filter((x) => x.waitingOn.length)

  const waitingRequests = requests.filter((r) => r.status === 'sent')
  const answeredRequests = requests.filter((r) => r.status === 'answered')
  const dueFollowups = followups.filter((f) => f.attention || (f.status === 'ready' && !(f.snooze > now)))
  const approvals = followups.filter((f) => f.status === 'approval')

  const lines = []
  if (openTasks.length) {
    lines.push(`任务 ${openTasks.length} 个未完成（其中 ${doneTasks.length} 个已完成）：`)
    for (const t of openTasks) {
      const waiting = blocked.find((b) => b.task.id === t.id)?.waitingOn
      lines.push(`- ${t.id} ${t.title} · 负责人 ${t.owner || '未定'} · 状态 ${t.status}${waiting ? ' · 等待 ' + waiting.join('、') : ''}`)
    }
  } else {
    lines.push('没有未完成的任务。')
  }
  if (waitingRequests.length) {
    lines.push(`已发出、等回复的 Agent 请求 ${waitingRequests.length} 条：`)
    for (const r of waitingRequests) lines.push(`- ${r.id} ${r.kind} ${r.repo}#${r.number} → @${r.to}`)
  }
  if (answeredRequests.length) {
    lines.push(`已收到答复的 Agent 请求 ${answeredRequests.length} 条：`)
    for (const r of answeredRequests) lines.push(`- ${r.id} ← @${r.to}：${String(r.answer || '').slice(0, 120)}`)
  }
  if (approvals.length) lines.push(`待你批准的发布 ${approvals.length} 条（收件箱 → 我的跟进）。`)
  if (dueFollowups.length) lines.push(`到期的个人跟进 ${dueFollowups.length} 条。`)

  return {
    generatedAt: now,
    tasks: { total: tasks.length, open: openTasks.length, done: doneTasks.length, blocked },
    requests: { waiting: waitingRequests, answered: answeredRequests },
    followups: { due: dueFollowups, approvals },
    lines,
  }
}
