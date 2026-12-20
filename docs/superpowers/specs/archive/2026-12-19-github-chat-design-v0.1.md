# GitHub Chat 设计文档

**日期**：2026-12-19（替代同日的 Pair Chat 方案，见 §10）
**状态**：v0.1 已实现，75 个测试通过，已在真实 DSH Host 上激活
**范围**：一个 DSH 插件（Host + Client 两半），**无新服务器、无新身份**。把 GitHub 的 issue / PR 当作聊天频道，在 DSH 里直接看、直接说，并在有人 @ 你时唤醒 Agent。可选的「频道模式」把一个专用仓库变成 Slack 式聊天室。
**代码**：`结对编程/dsh-github-chat/`

## 1. 目标

程序员已经在 GitHub 上和同事讨论问题，但要切出 DSH 去看 issue、回复、再切回来。本插件把这件事搬进 DSH 的右侧栏，并且让 Agent 能读线程、能代你回复、能在你被 @ 到时知道。

```
你（在 DSH 里）：看看 owner/repo#12 大家在争什么
  → Agent 调 gh_chat_read → 读完整线程 → 总结
你：帮我回一句"同意，周五前改"
  → Agent 调 gh_chat_reply → 以你的 GitHub 账号发出真实评论
同事在 GitHub 上 @ 你
  → 15 秒内进入收件箱 → 你 /gh-inbox 看到 → /gh-accept 1 → Agent 读线程
```

### 非目标

- 不做 PR diff / 正式 review / CI 状态（DSH 自带「变更请求与工作树」插件覆盖）
- 不做群聊、私聊、DSH 之间的消息（那是 `dsh-peer-mesh` 的事）
- 不做消息持久化——GitHub 持有数据，插件只是视图
- 不做 Markdown 渲染，评论按纯文本 `pre-wrap` 显示
- 不做 webhook 推送（需要公网 HTTPS 入口），v1 用轮询
- 分支视图只读：不 checkout、不计算 ahead/behind

## 2. 核心原则

### 2.1 GitHub 持有一切

没有中继、没有数据库、没有账号体系。仓库是频道，issue/PR 是线程，评论是消息。权限就是 GitHub 权限：你能看的仓库就能聊，不能看的就 404。插件不做任何鉴权——**它根本没有自己的鉴权层可被攻击**。

### 2.2 复用 `gh` 登录，token 不进浏览器

Host 启动时执行 `gh auth token` 拿到本机 GitHub CLI 的登录凭据（也可用 `config.token` 覆盖）。所有 GitHub 请求都在 **Host 进程**里发出。浏览器面板只调同源的 `/api/github-chat/*`，靠 DSH 自带的登录 cookie 鉴权；它**永远看不到 token**。

### 2.3 外部内容默认进收件箱

GitHub 上的评论是**不可信输入**——任何能评论的人都能写。默认不让它直接唤醒 Agent（见 §5）。

## 3. 架构

```
┌─ 浏览器（client.js, React）─────────────────────────────┐
│  右侧栏 tab「GitHub 聊天」 / 「GitHub 分支」              │
│  仓库选择 · 线程列表 · 评论流 · 输入框 · 新建 Issue      │
│  EventSource(/events) ← SSE 推 thread 变更              │
└──────────────────────┬──────────────────────────────────┘
                       │ fetch 同源 /api/github-chat/*（cookie 鉴权）
┌──────────────────────▼──────────────────────────────────┐
│  Host（index.js）                                        │
│    ChatService ──── GitHubClient（token, apiBase）       │
│       ▲               ▲                                 │
│  HTTP API │        Agent 工具 gh_chat_*                   │
│           │                                             │
│    Watcher（轮询 Notifications）→ inbox → /gh-accept   │
│    WatchHub（轮询当前线程）→ SSE                         │
│    SessionRegistry（哪些 Session 可投递）               │
└──────────────────────────────────────────────────────────┘
```

两个调用方（面板、Agent 工具）共用**同一个** `ChatService`，业务逻辑只写一遍（DSH 的 "one operation, two callers" 原则）。

## 4. 数据面

### 4.1 线程与评论

| 操作 | GitHub API | 备注 |
|---|---|---|
| 列线程 | `GET /repos/{o}/{r}/issues?state=…` | issue 和 PR 同一端点，`pull_request` 字段区分；按 `updated` 倒序；可按 label 过滤 |
| 读线程 | `GET /repos/{o}/{r}/issues/{n}` + `/comments` | 描述 + 全部对话评论 |
| 发评论 | `POST /repos/{o}/{r}/issues/{n}/comments` | 以登录用户身份；≤ 60,000 字符 |
| 新建 issue | `POST /repos/{o}/{r}/issues` | 面板按钮 |
| 分支 | GraphQL 一次取 ≤100 个分支头 + 对应 open PR | 本地按提交时间排序后截取 30（`repoBranches` 的 `limit`，上限 100） |
| 通知 | `GET /notifications` + ETag | 见 §5 |

### 4.2 项目关联

打开面板时带当前 Session id，Host 查该 Session 的 `cwd`（`agent.session.header.cwd`），解析 git remote：`origin` 优先，其次任何指向 `github.com` 的 remote。支持 `https://github.com/o/r.git`、`git@github.com:o/r.git`、`ssh://` 三种写法。命中则面板自动选中该仓库；否则回退到 `config.repos` 或手输。

`repos` **只是默认列表，不是白名单**——gh 账号能访问的任何 `owner/name` 都能用。

### 4.3 准实时：三层轮询

| 层 | 间隔 | 作用 |
|---|---|---|
| `WatchHub` | `watchSeconds`，默认 4 s | 只轮询面板**当前打开**的那一个线程；`threadSignature`（标题/状态/评论数/updated_at）变了就推 SSE `event: thread`，面板立刻重拉。同一线程多个订阅者共享一个轮询器 |
| 线程列表 | 5 s | 面板兜底 |
| `Watcher` | `pollSeconds`，默认 15 s | 轮询 Notifications，用 ETag 省 quota |

发送是即时的（请求返回就插入）。新建 issue 成功后立即插入列表并选中，不等刷新。

**代价**：看着一个线程约 2 个请求 / 2 秒，持续消耗 GitHub API 配额（认证后 5000/h）。未变化的轮询走 ETag 返回 304，GitHub 对 304 不计费。

### 4.4 频道模式（Slack 式）

配置 `chatRepo: owner/name` 后，插件进入**频道模式**：这个专用仓库里带 `channelLabel`（默认 `channel`）的 issue 就是一个频道，它的评论流就是频道时间线。

- `listChannels()` = `listThreads(chatRepo, { labels: channelLabel })`，每个频道的 `topic` 取 issue 正文
- `createChannel({ title, topic })` = 在 `chatRepo` 新建一个带该 label 的 issue；标题去掉首尾 `#` 和空白
- 面板打开时若 `/me` 返回了 `chatRepo`，直接进入频道模式；项目关联（§4.2）在频道模式下**不生效**，仓库固定为 `chatRepo`
- 未配置 `chatRepo` 时此模式完全不出现，退回普通的 issue/PR 线程视图

这让一群人**不必挂在某个代码仓库下**也能聊——只需要一个空的 GitHub 仓库当聊天室。

## 5. 唤醒：从 GitHub 到 Agent

### 5.1 哪些通知会进来

`Watcher.toNotifyEvent` 只放行四种 reason：`mention`、`team_mention`、`review_requested`、`assigned`。其余（ subscribed、ci_activity、…）直接忽略。去重键 = `notification.id + updated_at`：同一条未读只投一次；线程有新评论会 bump `updated_at`，作为新事件到达。

### 5.2 生命周期

```
GitHub Notifications（15s）
  → Watcher：reason 过滤 + 去重
  → onEvent(ev)
       │
       ├─ config.inbound === 'steer' ─→ 默认 Session.agent.steer()   ← 直接唤醒
       │
       └─ 默认 'inbox' ─→ Inbox.push(ev)                               ← 停在这里
                              │
            /gh-inbox           列出：「[1] mention in o/r#12: 标题」
            /gh-accept N        → 输命令的那个 Session.agent.steer()
            /gh-dismiss N       → 丢弃
            面板「让我的 Agent 看这条」 → POST /wake → 默认 Session
```

**不变量**：默认配置下，GitHub 上的内容**永远不会**在没有人类命令的情况下进入模型上下文。

Agent 收到的消息格式：`GitHub mention in owner/repo#12: <标题>\n<url>\nUse gh_chat_read to read the thread, then gh_chat_reply to reply if the user asks.`，`source.kind = 'agent-message'`（复用 DSH 已有的 kind，不造新事件类型）。

### 5.3 Session 寻址

`SessionRegistry` 只登记顶层 Session（跳过 `origin: 'subagent'`），插件启动时接管已存在的 Agent。默认 Session = 最近活跃的。`/gh-accept` 投到**输命令的那个 Session**——由人决定进哪个项目。

## 6. 用户接口

### 6.1 面板（Client）

三个 slot 注册，全部在右侧栏，不碰主对话区：

| slot | 作用 |
|---|---|
| `sidebar.right.pane.tab` ×2 | 「GitHub 聊天」「GitHub 分支」两个 tab |
| `conversation.session.header.actions` | Session 标题栏的「GitHub 聊天」按钮 |

聊天 tab 布局：仓库选择 → 左栏线程列表（含「＋ 新建 Issue」）→ 右侧评论流 + 底部输入框（⌘/Ctrl+Enter 发送）。Inbox 条目旁有「让我的 Agent 看这条」。

### 6.2 Agent 工具（3 个）

| 工具 | 作用 | 约束 |
|---|---|---|
| `gh_chat_list(repo?, state?)` | 列 issue/PR：编号、标题、状态、作者、评论数、URL | `repo` 可省略当且仅当只配了一个仓库 |
| `gh_chat_read(repo?, number)` | 读描述 + 全部评论 | — |
| `gh_chat_reply(repo?, number, body)` | **发真实评论** | 工具描述明确要求"仅当用户要求时"；≤ 60,000 字符 |

### 6.3 人类命令（3 个）

`ctx.inject(['commands'], …)` 可选注册，无交互 UI 的 profile 不报错。

| 命令 | 行为 |
|---|---|
| `/gh-inbox` | 列出待处理通知 |
| `/gh-accept <n>` | 投递到当前 Session 的 Agent |
| `/gh-dismiss <n>` | 丢弃 |

### 6.4 HTTP API（Host 注册在 DSH web server）

```
GET  /api/github-chat/me                      登录用户 + 默认仓库
GET  /api/github-chat/project?sessionId=       Session cwd → git remote → repo
GET  /api/github-chat/threads?repo=&state=     线程列表
GET  /api/github-chat/thread?repo=&number=     线程详情
GET  /api/github-chat/branches?repo=           分支视图
GET  /api/github-chat/events?repo=&number=     SSE：thread 变更
GET  /api/github-chat/inbox                    待处理通知
GET  /api/github-chat/channels                 频道列表（需 chatRepo）
POST /api/github-chat/channel {title, topic}   新建频道
POST /api/github-chat/comment {repo,number,body}
POST /api/github-chat/issue   {repo,title,body}
POST /api/github-chat/wake    {repo,number}    人工让 Agent 看某线程
```

请求体上限 1 MB。错误映射：`GitHubError` → 502，参数/配置问题 → 400，其余 → 500。

## 7. 配置

```yaml
- id: github-chat
  name: '@local/dsh-github-chat'
  config:
    repos: []                      # 默认仓库列表（owner/name），不是白名单
    pollSeconds: 15                # Notifications 轮询
    watchSeconds: 2                # 当前线程轮询（SSE），未变化走 ETag 304
    chatRepo: ''                   # 频道模式专用仓库；空 = 关闭频道模式
    channelLabel: channel          # 频道 issue 的 label
    inbound: inbox                 # inbox（默认）| steer
    apiBase: https://api.github.com # GitHub Enterprise / mock 可改
    token: ''                      # 空 = 用 gh auth token
    httpApi: true                  # 是否注册面板 API
```

`repos` 格式在启动时校验，写错直接让插件加载失败。

## 8. 代码结构

```
index.js            Host 入口：Config、工具、命令、HTTP 路由、生命周期、ctx.provide('githubChat')
client.js           浏览器入口：React 面板，565 行，三个 slot
lib/github.js       GitHub REST 子集（fetch），GitHubError
lib/chat-service.js 唯一业务实现，面板与工具共用；MAX_COMMENT_CHARS
lib/http-api.js     /api/github-chat 处理器，含 SSE
lib/project.js      Session cwd → git remote → owner/name
lib/watcher.js      Notifications 轮询 + reason 过滤 + 去重
lib/watch-hub.js    共享的按线程轮询器，threadSignature
lib/inbox.js        待处理队列（进程内，上限 50）
lib/sessions.js     可寻址 Session + steer 投递
test/               8 个套件，mock GitHub API，无需真实 token
```

依赖：只有 DSH 包（peerDependencies，由 runtime resolver 供给）。**零第三方运行时依赖**。

## 9. 已验证

| 项 | 方式 | 结果 |
|---|---|---|
| GitHub 客户端错误处理 | `github-client.test.mjs` 14 项 | ✅ |
| reason 过滤 + 去重 | `watcher.test.mjs` 6 项 | ✅ |
| 业务层（含频道） | `chat-service.test.mjs` 11 项 | ✅ |
| git remote 三种写法解析 | `project.test.mjs` 6 项 | ✅ |
| 共享轮询器 | `watch-hub.test.mjs` 4 项 | ✅ |
| inbox 默认不唤醒 | `inbox-sessions.test.mjs` 4 项 | ✅ |
| 入口装配、工具、命令 | `plugin-entry.test.mjs` 20 项 | ✅ |
| Client 模块 | `client.test.mjs` 10 项 | ✅ |
| 真实 Host 激活 | `plugin_manager` → `fiberPhase: active` | ✅ |
| 工具进入 Agent 工具表 | `cordis_inspect Tool.listTools` | ✅ 三个 `gh_chat_*` 可见 |

未在真实 GitHub 上人工走通：面板发评论、SSE 实时刷新、Notifications → inbox 的完整链路。测试用 mock 服务器覆盖了逻辑，但真实 API 的边缘行为（权限、rate limit、Enterprise 差异）未验证。

## 10. 与 Pair Chat 的关系

同一天先写了 Pair Chat spec（WebSocket 中继，两个程序员在 DSH 里互发消息），随后**放弃**，转向本方案。原因：

| | Pair Chat | GitHub Chat |
|---|---|---|
| 需要自建服务器 | 是（中继） | **否** |
| 身份 | 自报用户名，无鉴权 | GitHub 账号 |
| 消息存哪 | 中继内存，重启即丢 | GitHub，永久 |
| 别人不用 DSH 能参与吗 | 不能 | **能**——他们就用 GitHub |
| 工程量 | 中继 + 插件 | 插件 |

关键洞察：**程序员本来就住在 GitHub 上**。再做一个聊天系统是重复建设；把已有的讨论接进来，价值更大、风险更小。

"人 ↔ 人通过 DSH 互发消息"这个需求没有被丢弃——它演变成了 `dsh-peer-mesh`（无服务器 P2P），和本插件是互补关系：GitHub Chat 面向**已有 GitHub 的协作者**，peer-mesh 面向**没有共同仓库的 DSH 用户**。

## 11. 已知限制

- **轮询消耗 API 配额**：盯着一个线程约 2 请求 / 4 秒；长时间开着面板会明显消耗 5000/h。真正的推送要 webhook（需公网 HTTPS 入口 + 验签），未实现。
- **通知去重只在内存**：重启后可能重复收到最近的未读通知；inbox 上限 50，旧的先掉。
- **「默认 Session」不等于「正在看的 Session」**：面板的「让我的 Agent 看这条」和 `steer` 模式投到最近活跃的顶层 Session。
- **`steer` 模式无人工闸门**：任何能评论仓库的人 @ 你，就能让你的 Agent 读到那段内容。只建议在私有仓库、完全信任协作者时启用。
- **评论纯文本展示**，不渲染 Markdown；代码块、图片链接都按原样显示。
- **只支持 github.com 和 GitHub Enterprise**（改 `apiBase`），不支持 GitLab 等。
- **一个 Host 一个 gh 账号**：切换账号要重新 `gh auth login`。

## 12. 未来的扩展（未实现）

按优先级：

1. **GitHub webhook**：真正的秒级推送，替代 `WatchHub` 轮询。需要公网 HTTPS 入口和签名校验，可部署为 Cloudflare Worker 转发到 Host 的 `/api/github-chat/webhook`。
2. **Markdown 渲染**评论（复用 DSH 的 Markdown 组件）。
3. **PR review 正式提交**（approve / request changes），目前只有对话评论。
4. **分支 ahead/behind** 和 checkout 操作（当前只读）。
5. **按仓库的 `inbound` 策略**：私有仓库 `steer`、公开仓库 `inbox`。
6. **跨重启持久化 inbox 与去重游标**（`ctx.storageDomain`）。

## 13. 决策记录

| 决策 | 理由 |
|---|---|
| 不做中继，直接用 GitHub | 数据、权限、身份、持久化全已在 GitHub；自建任何一层都是重复且是新的攻击面 |
| token 只在 Host，浏览器走同源 cookie | DSH web server 已有登录态；把 token 送进浏览器等于把它暴露给任何 XSS |
| 默认 `inbox` 而非 `steer` | GitHub 评论是公开可写的不可信输入；远程内容绕过了"人"这一授权层，必须把人放回执行层——与 peer-mesh 同一原则 |
| 一个 `ChatService` 服务两个调用方 | DSH 实践："Do not maintain separate operation logic in the UI and tool paths" |
| 复用 `agent-message` source kind | 不造新日志事件类型，reader 不会拒绝 |
| 轮询而非 webhook（v1） | webhook 需要公网入口，大多数开发者本机没有；轮询今天就能用 |
| `repos` 不是白名单 | 权限由 GitHub 决定，插件再拦一层只会妨碍用户 |
| 复用 DSH 右侧栏而非弹窗 | 面板要长期开着、和对话并排；右栏 slot 本来就分配了空间 |
