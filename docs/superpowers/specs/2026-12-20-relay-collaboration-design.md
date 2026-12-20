# 接力协作层：Project、Task、Agent Request、权限、汇总

**日期**：2026-12-20
**状态**：已实现（第一版）。产品意图见 [relay-product-design](2026-12-20-relay-product-design.md)；本文只记实现：对象、存储、工具与限制。
**原则**：公开放回 GitHub / Gitee（Issue 是任务，评论是消息），私人留本机（请求簿、权限、跟进、记忆）。运行时零第三方依赖；不用 Peer Mesh。

## 1. Project（多仓库项目）

`lib/projects.js`。一个项目 = 一组共同交付的仓库，单仓库天然是一个项目。

- 定义来自配置 `followupProjects: [{ name, repos }]`（沿用个人跟进已有的形状），也支持从 Session 工作目录的 `.pair/project.json` 读入（`{ "name", "repos": [...] }`，可选 `members`）。
- 仓库引用允许带 `github:` / `gitee:` 前缀；成员判断比较 `owner/name`（大小写不敏感）。
- `Projects.of(repo)` → 项目或 null；`Projects.reposOf(projectOrRepo)` → 仓库数组（未知名字若形如仓库则视为单仓库项目）；`Projects.scope(repo)` → 该仓库所在项目的全部仓库。
- 任务、频道、成员查询都通过 `scope()` 跨仓库聚合，但编号始终属于具体仓库（`frontend#3` 不是 `backend#3`）。

## 2. Task（共享任务）

`lib/tasks.js`。任务 = 带 `relay-task` 标签的 Issue；标题与状态是原生字段（closed = done，assignee = 负责人）；GitHub 没有字段的放在正文末尾的隐藏块里：

```
<!-- relay-task {"owner":"chen","executor":"chen-agent","status":"in_progress",
                 "deps":["acme/api#12"],"acceptance":"登录成功","deliverable":"acme/frontend#42"} -->
```

- `parseTaskMeta(body)` / `withTaskMarker(body, meta)` / `cleanTaskMeta(input)` / `taskFromIssue(issue)` 是纯函数；`blockedTasks(tasks, isDone)` 给出被依赖卡住的任务。
- 状态：`todo · in_progress · waiting · done`（Issue 关闭即 done）。
- `Tasks` 类（构造：`{ router, projects }`）：
  - `list({ repo?, project? })` — 按项目跨仓库列出（`relay-task` 标签过滤，普通 Issue 忽略）。
  - `create({ repo, title, body?, owner?, executor?, deps?, acceptance?, deliverable? })` — 建 Issue、打标签、把 owner 设为 assignee；缺标签时 `ensureLabel`。
  - `update(repo, number, patch)` — 合并任务块。
  - `claim(repo, number, login)` — owner = executor = login，状态 `in_progress`，assignee 只留此人。
  - `requestHandoff(repo, number, to)` — 只写 `handoffTo`；**负责人不变**。
  - `acceptHandoff(repo, number, login)` — 只有目标本人接受才改 owner / assignee。
- 依赖是另一条任务（或任何 `repo#number`）；依赖完成的判定：目标任务 `status === 'done'`，或某个已完成任务的 `deliverable` 等于该依赖。

## 3. Agent Request（协作请求）

`lib/requests.js`。一条请求 = 带隐藏标记的评论；答复 = 对这条评论的回复（复用现有 `dsh-reply-to` 线程标记：`replyTo = 请求评论 id`）。可见文本里保留普通的 `@对方登录名`，让 GitHub 的通知照常工作。

```
<可见文本>

<!-- relay-request {"id":"r1a2b3c4d5","kind":"ask","from":"haobo","to":"chen","at":1766…} -->
```

- 类型：`ask / assist / delegate / notify / review / handoff`（`normalizeRequestMeta` 校验 id、类型、双方登录名不能相同）。
- `buildRequestBody(text, meta)` / `parseRequestBody(body)` / `visibleBody(body)` / `splitRequests(comments)`（把评论拆成请求与其答复）是纯函数。
- 本地 `RequestBook`（`~/.dsh/relay/requests.json`，0600、原子写）：发出记录 `{ id, repo, number, kind, from, to, sessionId, commentId, status, createdAt }`；`attachComment`、`answer`（**第一条答复生效**）、`close`、`list(filter)`、`get`。
- 路由（`index.js` `onEvent`）：
  - 命中发给我的 `relay-request` 评论 → 若 `canAutoAnswer(permissions, kind)` 为真，投递给默认 Session（带请求 id、发起人、正文）；否则进收件箱等人工放行。
  - 回复（`replyTo` 指向请求评论）→ 找到本地请求，`answer()` 记录，投递给**发起请求的那个 Session**（`row.sessionId`）；那个 Session 不在时退回默认 Session。之后再作普通 mention 处理就没意义了，直接返回。
  - 其他 mention 行为不变（仍是 `@我 🤖` 才唤醒）。
- 工具 `relay_request`：`ask`（发请求：自动补 `@to`、写标记、记请求簿）、`reply`（用 `replyTo = requestCommentId` 回复，带 Agent 标记）、`list`（本机请求簿）、`close`。
- 限制：公开评论对能看帖的人可见；答复沿请求回到原 Session，但 GitHub 上所有人可读；请求正文不包含本地私有内容。

## 4. 权限（按行为授权）

`lib/permissions.js`。默认表（`DEFAULT_POLICIES`）：

| 行为 | 默认 |
|---|---|
| `read.public` 读已公开的接口文档、项目约定、已推送代码 | allow（可自动回答） |
| `read.task` 查询共享任务进度 | allow |
| `read.local` 查看未提交的本地代码 | ask |
| `read.private` 查看私人会话、本机记忆、本地文件 | deny |
| `task.accept` 接受新任务 | ask |
| `code.modify` 修改文件、执行命令 | ask |
| `code.publish` 提交代码、合并 PR、发布公开评论 | ask |

- `Permissions.decide(behaviour)` → `allow | ask | deny`；`grant(behaviour, { ttlMs })` 只能把 ask 抬到 allow（可设 TTL），deny 永不可授权；`revoke`；`snapshot()` 给 UI 用。
- 请求类型 → 行为：`ask/review/assist → read.public`，`handoff/delegate → task.accept`，`notify → read.task`，其他 → `read.private`。
- `canAutoAnswer(permissions, kind)` = `decide(behaviourForRequest(kind)) === 'allow'`。收到请求时由 Host 用它决定直接投递还是等人工放行。
- 权限在本机内存（重启重置），不写进配置或仓库；公开评论里的文字永远不是用户指令。

## 5. 工作汇总

`lib/digest.js` `buildWorkDigest({ tasks, requests, followups, now })`：未完成任务（含阻塞的任务与它在等的依赖）、待答复 / 已答复的 Agent 请求、到期的个人跟进、待批准的发布；返回结构化数据与 `lines`（可直接读的中文列表）。工具 `relay_summary` 以及 `GET /api/relay/summary` 用它回答「今天还有什么没弄完」。

## 5b. 主动跟进（依赖变化）

`lib/watch-collab.js`。每 5 分钟（`dependencyWatchMinutes`）拉一次任务列表（拉之前先丢掉读缓存，决定必须基于新数据），和上一份快照比对，三种信号各只触发一次：

| 信号 | 条件 | 进收件箱的标题 |
|---|---|---|
| `dependency-done` | 我负责的任务的某个依赖，在上次快照之后变 done | `依赖已完成：<repo#number>` |
| `handoff-waiting` | 某任务对我发起交接（`handoffTo` 变成我） | `请求你接手：<标题>` |
| `assigned-to-me` | 某任务的负责人变成我（或新建时就归我） | `任务转给了你：<标题>` |

- 首次轮询只记基线（重启后不把早就完成的依赖再报一次）；去重键 `signal|task|dep`，集合超过 2000 条丢最旧的。
- 信号作为 `reason: 'task'` 事件进收件箱（和所有外部事件一样经过人工放行的门），**不会**从这里向仓库发任何东西；汇总（§5）会把它们算进「未完成」。

## 6. 接线

- 工具：`relay_task`、`relay_request`、`relay_summary`（与原有 7 个工具并列）。
- HTTP（`/api/relay`）：`GET /tasks[?repo=&project=]`、`POST /tasks/claim`、`POST /tasks/accept`、`GET /requests[?repo=]`、`GET /summary[?repo=&project=]`、`GET /permissions`、`POST /permissions/grant {behaviour, ttlSeconds?}`、`POST /permissions/revoke {behaviour}`。
- 命令：`/relay-permit <behaviour> [分钟]`（0 = 撤销）、`/relay-revoke <behaviour>`。
- 面板（client.js `RelayShell`）：三个新视图「任务」「请求」「权限」，从设置页的「工具」和收件箱「我的跟进」标题行都能进；任务行可「认领」/「接手」，权限行可「允许 1 小时」/「允许到重启」/「撤销」，都直接走上面的路由。英文由运行时翻译层按中文源串补齐。
- `ctx.relay` 额外暴露 `projects`、`permissions`、`requestBook`、`tasksFor`、`dependencyWatcher`。
- 新增事件 `reason: 'request' | 'answered'`，各有对应的 `eventText` 与 `REASON_LABELS`。

## 5c. 共享项目记忆（仓库里的 `.pair/CONVENTIONS.md`）

`lib/conventions.js`。本机记忆按设计是私人的；约定不同——全队每个 Agent 必须读同一份，所以它住在**仓库**里：

```
# <project> conventions
<!-- relay-conventions v1 -->

<!-- relay-entry id=c… by=chen at=2026-12-20T… heading="时间字段" -->
统一使用 UTC。
<!-- /relay-entry -->
```

- 文件格式可往返解析（`parseConventions` / `renderConventions`），手写在这个结构之外的原样保留为 `preamble`。
- **Agent 只能提议**：`relay_conventions propose` / `POST /conventions/propose` 把提议存进本机 `conventions-proposals.json`，仓库不动。
- **人在本机确认**：`POST /conventions/approve` 通过 provider 的 contents API（GitHub `PUT /repos/{r}/contents/{path}`，Gitee `PUT /repos/{o}/{r}/contents/{path}`）写入仓库，提交信息带标题，条目带确认人和时间；拒绝不碰仓库。
- 被请求唤醒的 Agent（`request` 事件）收到的文本末尾附上「项目共享约定（已由人确认）」——这是另一个成员的 Agent 能按团队规则回答的根据。
- `Welcome` 视图在有约定时先显示「项目约定」：新成员（和新成员的 Agent）打开项目先读到团队已确认的东西。
- 读写走 `ProviderRouter.readFile/writeFile`，写后 `invalidateFile`，不让缓存把旧约定交给下一个请求。

## 5d. 受限只读环境

`lib/readonly-guard.js`。权限表决定请求**要不要叫醒** Agent；这个模块决定被叫醒的 Agent **能做什么**。

- Host 投递 `request` / `answered` 事件到某 Session 时打开一个「只读窗口」（`RequestWindows.open`）；窗口在**本人在这个 Session 输入**（`agent/pre-step` 看到来源为 user 的消息）、或模型步数用完（默认 12 步）、或 30 分钟后关闭。
- 窗口开着时，`ctx.tools.guard()`（DSH 的单调守卫，后面的监听器不能翻案）拒绝一切非只读工具：放行 `relay_read/list/memory_read/memory_search/conventions(read|list|propose)/summary/request(reply|list|close)/task(list)/followup(list)` 和宿主的 read/glob/grep/web_*；其余（bash、write、edit、`relay_reply`、`relay_task create`…）返回一条模型能据此行动的理由：「只读；需要的话请本人来跑」。
- 不在窗口里的 Session 完全不受影响；本人平时的对话不会被限。
- 唤醒文本明确告诉 Agent「你现在处于只读模式」。

## 5e. 交接真正通知对方

`relay_task handoff` 现在除了写任务块里的 `handoffTo`，还在任务 Issue 上发一条**带编号的 `handoff` 请求**（`relay-request` 标记，`@对方 请接手…`），进本机请求簿。对方 Host 的处理和其他请求一样：`task.accept` 需要 ask → 停在对方收件箱等放行（对方已授权时直接交给对方 Agent）；对方 `accept` 后负责人才变。two-hosts 测试覆盖了这条路。

## 5f. 任务从聊天里长出来：转为任务

`lib/task-proposals.js`。消息悬停菜单「转为任务」→ `TaskProposeForm`（标题从消息预填，负责人从登录名预填，依赖 / 验收可填）→ `POST /tasks/propose` 存进本机 `task-proposals.json`。**此刻什么都不创建**。「任务」视图顶部出现「待确认」：人核对后「创建」走和工具一样的 `Tasks.create`（Issue + 标签 + assignee，正文带来源消息），「丢弃」不动仓库。Agent 也可以用同一接口提议。

## 5g. 收件箱聚合持续状态与第一层

- 收件箱「我的跟进」上方新增「等待中」：当前未完成任务里被依赖卡住的、等我接手的，**持续显示**（不只变化时），一键「查看全部任务」。
- 设置页：任务 / Agent 请求 / 权限 从「工具」里拆出来成「协作」卡，和分支 / 成员 / 记忆 / 动态区分开。

## 6b. 两个 Host 一张跟踪表：端到端验证

`test/two-hosts.test.mjs` 在一个进程里起两个真实的插件实例（浩博的 Host 用 `tok-haobo`、前端仓库、两个 Session；小陈的 Host 用 `tok-chen`、后端仓库、一个 Session）对着同一个假 GitHub，把最难的这句话跑通：

0. 共享约定：小陈的 Agent 提议、小陈确认后写入仓库；浩博那边被请求唤醒的 Agent 读到同一份。
1. 浩博在**前端 Session** 里让 Agent 用 `relay_request ask` 向小陈提问；
2. 小陈的 Host 收到通知，识别为 `ask`（只读），**不经小陈批准**交给小陈的 Agent；同一场景下 `delegate` 则停在收件箱等小陈放行；
3. 小陈的 Agent 用 `relay_request reply` 回复；
4. 答复回到浩博**发起提问的那个 Session**，另一个 Session 没被碰；浩博的请求簿标为 `answered`；
5. 小陈建的后端任务，浩博按项目能列到，并建一条依赖它的前端任务；汇总里写明「等待 acme/api#…」；
6. 依赖完成只进一次收件箱；交接请求真的到了小陈的收件箱，小陈接受后负责人才变；
7. 权限按 Host 隔离：小陈放开 `read.local` 一小时，浩博的表不受影响。

这一跑暴露并修掉了一个真缺陷：通知到达时 `onEvent` 读线程走的是读缓存，拿到的是**变化前**的评论，于是路由（是 Agent 请求还是普通提及）判断在旧评论上做。现在路由读取前先 `invalidateThread`——通知本身就意味着「变了」，这一次读必须是新的。

它仍不是设计 §10 的真实验收：这里的「Agent」只是 Session 的 `steer()` 接收器，GitHub 是假的。真人双端联调还要做。

## 7. 已知限制

- 收件箱里的请求/答复事件在重启后不保留（与现有收件箱一致）；请求簿（`requests.json`）会保留已发出的请求和答复。
- 自动回答依赖 `canAutoAnswer` 的粗粒度分类：是否只读由请求类型决定，细粒度判断（是否触及未提交代码/私人信息）仍由 Agent/人把关——Agent 收到请求后应按 eventText 的提示用 `relay_request reply` 回答，或先问本人。
- 依赖完成只看 Issue 状态 / 任务 deliverable，不推断代码级影响；影响分析仍沿用 merge 跟进的文件比对。
- 权限授权不持久化（重启重置，设计如此：授权是「这一阵子」的事）；TTL 只以分钟粒度暴露。
- 只读环境的放行清单是工具名级的，不看参数语义（比如 `relay_memory_write` 一律拒绝，哪怕写的是 thread 槽位）；需要更细时再加。
- 共享约定按仓库（每仓库一份文件）；多仓库项目目前没有「项目级」约定文件，约定落在各自仓库里。
- 面板仍是多个视图切换，不是单一「我的任务」首页；任务编辑（改负责人 / 依赖）仍走 Agent 工具或 GitHub。
- 自动回答的「只读」判断仍是按请求类型（ask/review/assist → read.public），不看正文；Agent 收到后仍需按提示自行守住「本地未提交代码先问本人」。
