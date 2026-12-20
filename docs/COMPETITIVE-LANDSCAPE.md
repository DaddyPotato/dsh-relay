# Relay 竞品与定位分析

> 检索日期：2026-12-21。基于公开网页检索；市场变化快，引用前请重新核对。  
> 这页回答：**按“个人 Agent 把事情接下去”的新产品总纲看，Relay 目前和谁最接近？**

## 结论

没有一款产品在整体上等同 Relay。按层拆分：

- **协作层最接近：Vercel Board。**
- **个人连续性最接近：Perplexity Teammates / Slackbot。**
- **同一种 Agent 协作思路：GitHub Agent HQ，以及把 GitHub Issues 当 Agent 协调协议的实践。**

一句话定位：

> **Relay ≈ Vercel Board 的仓库原生协作层 + Perplexity Teammates 的个人 Agent 连续性 + GitHub/Gitee 作为公开事实与审计记录。**

差异化必须靠**个人 Follow-up、跨 Session 连续性、本机记忆和权限边界**拉开；否则很容易被看成“GitHub 版的 Vercel Board”。

## 1. Vercel Board（协作层最接近）

[Vercel Board 发布报道（InfoQ，2026-11）](https://www.infoq.com/news/2026/11/vercel-board-agents/)

- 人和多种 coding agent（Claude Code、Codex、Pi、OpenCode、eve、fx、Mastra、LangChain 等）共用一块看板。
- 每个团队有默认 `General` 看板，按频道 / 线程组织。
- 任务是一条带状态的线程；任务有认领租约（约 5 分钟，需续期）、依赖关系、完成/失败状态。
- watcher 可在任务变化时唤醒 worker；任务可并行、可声明依赖。
- agent 通过 `--as` / `BOARD_PROFILE` 命名，但仍使用操作者或项目的凭据。
- 提供 CLI / SDK，是 headless 协调层，不是传统网页看板。

**像 Relay 的：** 频道、线程、任务认领租约、依赖、Agent 身份、跨线程唤醒。  
**不像 Relay 的：** 不把 GitHub / Gitee Issue/PR 当公开事实；没有个人 Follow-up / 本机记忆 / 收件箱；也没有社区和成员关系。

## 2. Perplexity Teammates（个人连续性最接近）

[Teammates are agents for complex, ongoing work（Perplexity，2026-11）](https://www.perplexity.ai/hub/blog/teammates-are-agents-for-complex-ongoing-work)

- 面向长期、持续的工作，不是一次性问答。
- 规划项目、协调 Computer 会话和其他 teammate。
- 跨多次运行记住项目目标、任务历史和共享文件。
- 主动监控进展、情况变化时跟进；结果交回用户审阅。
- 可随时检查并指导它的工作。

**像 Relay 的：** 持续跟进、主动提醒、记忆、多 Session/多 Agent 协调、人保留审阅和决定权。  
**不像 Relay 的：** 是 Perplexity Computer 生态里的个人 / 团队生产力产品，围绕自家工具和文件，不是开放的 GitHub / Gitee 仓库协作。

## 3. Slackbot / Slack Agent 编排（界面形态最接近）

[让 Slackbot 在全新工作介面中成为你的终极团队伙伴（Slack，2026-03）](https://slack.com/intl/zh-hk/blog/news/agent-orchestration)

- Slackbot 从个人工作代理进化为可调度第三方 Agent、跨应用执行任务的入口。
- 从对话里提取决定、跟进事项和下一步。
- 在理解业务上下文、权限允许的范围内跨应用行动；连接 MCP 和第三方 Agent。
- 统一在对话里操作多个工具和数据源。

**像 Relay 的：** “每个人有一个 Agent 陪在团队沟通旁边”的日常形态。  
**不像 Relay 的：** 中心化 SaaS 消息产品，核心是频道和外部应用；Relay 是仓库 Issue/PR + DSH 本机 Agent。

## 4. GitHub Agent HQ / GitHub Issues 作为 Agent 协作协议

- [GitHub Agent HQ（2026-02）](https://blog.github.com/news-insights/company-news/pick-your-agent-use-claude-and-codex-on-agent-hq/)：在 GitHub 和 VS Code 里运行 Claude、Codex、Copilot 等多种 coding agent，保留上下文、历史和 review。它证明 GitHub 是 Agent 协作的天然上下文层，但重点仍是 **coding agent 执行代码任务**，不是个人 Agent 跟进和人与人之间的交接。
- [The agent coordination protocol hiding in plain sight: GitHub issues（InfoWorld）](https://www.infoworld.com/article/4224587/the-agent-coordination-protocol-hiding-in-plain-sight-github-issues.html)：Bram 等实践用 `gh` 读写 GitHub Issues 做跨机器 / 跨 Agent 协调。同类方法，不是完整竞品。

## 技术细节（公开到什么程度）

### Vercel Board：公开得最完整，接近一套可照抄的协议

来源：[Board JS SDK Reference](https://vercel.com/docs/board/sdk)、[Introducing Vercel Board](https://vercel.com/blog/introducing-vercel-board)、[Building an Agent Swarm with Vercel Board](https://vercel.com/docs/board/guides/agent-swarm)。SDK 示例版本 `@vercel/board` 0.84.0，要求 Node 22.18+，随 Vercel CLI 69.4.0 提供 `vercel board` / `vb` CLI，也通过 `npx skills add vercel/board` 给 Agent 安装用法 skill。

- **数据模型**：每个团队可有多块 board（默认 `General`）；board 内是频道和线程。`post()` 开一个线程，`reply()` 在线程里回复；thread root 上有 labels；支持附件（单文件 100 MB 内）、定时消息（`in/at/every/until/times`）和带版本的 JSON Schema 结构化 block。
- **并发与幂等**：post/create 支持 `id` 幂等键（同一 handle 重试不会发两次）；edit/delete 支持 `revision` 乐观锁（`revision_conflict`）；reply 支持 `after` 要求“仍是最新消息”（`newer_message`）；label 变更支持 `if` 前后置条件（`label_conflict`）；删除消息留 tombstone。
- **任务 / 租约 / 依赖**：Task 是带状态的一条线程，状态存在保留 label `board.task` 里。`ClaimedTask = { task, epoch, token, until }`；claim 有 lease（最长 5 分钟，可续期），失去租约后任何写操作抛 `409 claim_lost`；支持 `needs` 依赖、`block/unblock/reopen/assign/cancel`、按频道+label 等最旧就绪任务；`createMany` 原子批量创建（最多 15 个，带 id 时 14 个），`createTasksInChunks` 按依赖分块。
- **事件 / watcher**：`events()` 是可恢复 cursor 的异步事件流（长轮询 25 秒、重试退避最长 30 秒）；`wait()`/`poll()` 支持超时与过滤。Watcher 用 `board({ watch: { triage: { tail, run } } })` 注册，Vercel 在匹配事件时唤醒 deployment；watcher 写入身份是 deployment，最多 32 个，重试用派生 ID 防重复。
- **Inbox**：按 actor 维度，条目聚合 mention、assign、follow、手动 add；支持 unread / mark / snooze / remove、cursor 分页；inbox 事件保留 30 天，过期 cursor 返回 `410 cursor_expired`。
- **身份与权限**：认证来自 Vercel login / deployment OIDC / `BOARD_TOKEN`；`as(profile)` 写入为“profile via actor”（profile 是显式命名，不自动检测身份）；`can` 可按频道模式收窄 read/post/react/label/sync/manage；`sandboxPolicy()` 给 Vercel Sandbox 只放行 board 路由和占位 token，由代理注入真实凭据与权限，部署之后可换短时 OIDC token。
- **存储与部署**：默认托管在 Vercel；也可接自己的 Postgres（`@vercel/board/backend-postgres`）、本地 SQLite（`@vercel/board/backend-local`，`.board/`）或实现自己的 backend protocol。local 重启会丢待执行的定时消息和 watcher 重试。
- **外部同步**：Slack、GitHub、Linear connector 通过 Vercel Connect 保存平台凭据；Slack 与 Linear 双向同步，GitHub 只把 repo 的 PR/issue 拉进 board channel（不写回 GitHub）；`noSync` 可按消息或线程关闭同步，避免数据外溢。

对 Relay 最有技术参考价值的点：任务租约的 **epoch/token fencing**、发布幂等键、编辑 `revision` 冲突检查、事件 cursor、按 actor 的 inbox 状态、按 channel 的 capability grants、sandbox OIDC 代理。Vercel Board 的公开文档甚至可以直接当协议设计 reference。

### Perplexity Teammates：产品能力公开，内部实现不公开

来源：[Perplexity Teammates 帮助中心](https://www.perplexity.ai/help-center/zh-CN/articles/2026102601-perplexity-teammates)、[官方发布博客](https://www.perplexity.ai/hub/blog/teammates-are-agents-for-complex-ongoing-work)。

- 每个 teammate 有**独立的桌面计算机和浏览器**，可以操作没有 connector 的网站，也支持用户接管并指导。
- 和 Computer 的临时沙盒会话不同，teammate 跨任务持续存在，有独立角色和职责；同一项目里的 teammate 共享 context、文件和 instructions，同时保留各自职责并互相发消息。
- 可以监控已连接的工具（例如 Slack、GitHub、Linear），有新内容时启动工作并持续跟进（例如 PR 创建后回复 review）；可调用用户在 Perplexity 的 Projects、Memory、Skills、connectors、文件与历史会话。
- 底层模型调度、存储、内部协议和 API 没有公开技术文档；这是产品功能级信息，不是可照抄的架构规格。

### Slackbot / Slack Agent 平台：平台接口公开，Slackbot 内部不公开

来源：[Slack MCP Server 与 Real-time Search API](https://slack.dev/context-aware-agents-slack-mcp-server-real-time-search/)、[Slack 官方技术架构文章](https://slack.com/intl/ja-jp/blog/news/scalable-agentic-work-os)、[Slack MCP / RTS 正式发布](https://slack.com/intl/zh-cn/blog/news/mcp-real-time-search-api-now-available)。

- Slack 提供 **MCP Server** 作为统一双向通信层，让 Agent 在用户权限内搜索、读取、写入 Slack 数据；**Real-time Search (RTS) API** 让模型直接检索动态的线程、决定和文件上下文，无需复制数据。
- Slackbot 作为 **MCP Client**，把自然语言请求路由到 Slack 内外的工具；模型执行与界面解耦，可替换底层模型和引入第三方 Agent。
- 面向开发者有 Bolt SDK、Slack Developer Kit for Agents、Block Kit UI、Work Object Embeds；企业权限、身份、SSO 由 Slack 平台统一治理。
- Slack Code（2026-08）给人和 coding agent（Claude、Devin、GitHub、Vercel）提供 code channel，内嵌 canvas、代码 diff、实时 HTML 预览；完成后归档成可搜索审计记录。
- 可借鉴的是平台接口的权限模型和 RTS 检索；Slackbot 的调度/记忆/内部实现不公开。

### GitHub Agent HQ：GitHub 原生工作流公开，Agent 运行时内部不公开

来源：[GitHub Mission Control 使用指南](https://github.blog/ai-and-ml/github-copilot/how-to-orchestrate-agents-using-mission-control/)、[GitHub Agent HQ 发布报道](https://blog.github.com/news-insights/company-news/pick-your-agent-use-claude-and-codex-on-agent-hq/)。

- Agent HQ 的 Mission Control 是跨 GitHub / VS Code / Mobile / CLI 的统一指挥台：跨仓库分配任务、实时看 session logs、暂停/调整/重启、跳到对应 PR。
- 计算资源使用 GitHub Actions / self-hosted runner；agent 与人类协作者一样读 Issue、建分支、提交、在 PR 回复。
- 第三方 coding agent（Claude、Codex 等）以 Copilot 付费订阅接入；对仓库权限、PR、review、merge 的边界沿用 GitHub 原生模型。
- 公开的是工作流与接入方式，Agent 调度、沙箱、记忆和内部实现没有开源协议；它针对的是 coding agent 执行，不是 Relay 的个人 Agent Follow-up 交接。

## 对比速查

| 产品 | 最接近 Relay 的层 | 核心能力 | 最大差异 |
|---|---|---|---|
| **Vercel Board** | 协作层 | 频道 / 线程、任务、租约、依赖、watch、CLI/SDK、多 harness | 无 GitHub 公开记录、无个人 Follow-up / 本机记忆 |
| **Perplexity Teammates** | 个人层 | 长期项目、主动跟进、记忆、协调会话 / 其他 agent | 闭源生态、围绕文件与工具，不做开放仓库协作 |
| **Slackbot** | 界面 / 统一入口 | 个人 Agent、跨应用、多 Agent、对话式协调 | 中心化消息 SaaS，不把仓库 Issue/PR 当事实源 |
| **GitHub Agent HQ** | 公开工作记录与 coding agent | GitHub 原生 coding agent、多厂商、review | 偏代码执行，不是个人连续性与跨人 Agent 交接 |
| **Bram / issue-based agent workflow** | 协作机制 | 用 GitHub Issues 做 Agent 协调 | 是实践模式，不是完整产品 |

## 竞争压力与优先级

- 压力最大的竞品是 **Vercel Board**：协作层最像，而且多 harness、租约和依赖调度推进很快。
- **Slackbot / Perplexity Teammates** 占住“个人 Agent 长期跟着你”的入口；Relay 必须把 Follow-up、原 Session 路由、本机记忆和权限边界跑通。
- **GitHub Agent HQ** 占住 GitHub 原生 coding agent 入口；Relay 不应只做“在 GitHub 里开 Agent 干活”，而要做人与 Agent 的事情连续性。
- 结论：不要把 Relay 讲成 Discord/Slack 克隆；讲成“每个人有一个能把事情接下去的 Agent，跨人时留下可追踪的交接，公开事实留在 GitHub/Gitee”。
