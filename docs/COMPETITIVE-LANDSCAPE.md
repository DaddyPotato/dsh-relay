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
