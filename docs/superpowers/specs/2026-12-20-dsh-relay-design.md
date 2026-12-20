# 接力（dsh-relay）设计文档

**日期**：2026-12-20（第三版。第二版 `2026-12-19-github-chat-design-v0.2.md` 和第一版 `…-v0.1.md` 都在 `archive/`，文件名保留当时的名字。）
**状态**：**对齐稿**——描述代码现在的行为，不是新功能提案。源码对应插件仓库的提交 `2c86188`（`081ba74` 改名，`2c86188` 补记忆文件路径回落）。这个仓库仍在被另一个会话持续提交，所以本文钉在这个提交上：之后的提交和未提交的改动只记在 §17.4，不在描述范围内；发现代码与本文不一致时以代码为准，并把差异记到 §17。
**来源**：v0.2 的一次完整代码通读；本版在其上重写了定位（§1、§2）和标识符，并按 `081ba74` 之前约三十个提交的差异更新了 §7、§8、§9、§17。标「推断」的是整理者的判断，不是作者的决定。
**范围**：一个 DSH 插件（Host + Client 两半），无新服务器、无新身份、无数据库。人和各自的 Agent 借 GitHub / Gitee 仓库里的 issue、PR 当频道，在 DSH 右侧栏里和主对话并排：直接看、直接说；Agent 读线程、带着这个 Session 的上下文起草回复，或代人发出；被人 @ 到时 Agent 可以被叫进来，进来时带着一层本机记忆，但进不进由人决定。任何仓库里带 `channel` 标签的 issue 都能当 Slack 式频道。
**名字**：**接力**。v0.2 及以前叫 GitHub Chat / 仓库聊天，把存储层当成了主角。它真正做的事是接力：你不在时，你的 Agent 带着你这边的上下文替你回答；对方在 GitHub 上看到的问题是孤立的，你的 Agent 不是。GitHub / Gitee 只是存储和身份。
**用途**：先把现状写准。接下来的「对齐」只做两类事（§21）：修代码偏离意图的地方（§17.1、§17.2），把 README、DETAIL 改到与本文一致（§17.3）。不从零新建实现。
**代码**：`结对编程/dsh-relay/`（目录于 2026-12-20 从 `dsh-github-chat` 改名；提交 `081ba74` 时目录仍叫 `dsh-github-chat`）
**运行环境**：DeepSeek Harness `0.3.0-rc.2`；client 平台 `web`（Desktop / Web）。

## 1. 它是什么

程序员本来就住在 issue 和 PR 的评论区里，但要切出 DSH 去看、去回、再切回来。本插件把这件事搬进右侧栏，和主对话并排，并且让 Agent 能读到这些讨论。但"把 issue 搬进来"只说了一半：另一半是**接力**——同伴在 GitHub 上问了一个问题，这个问题在 GitHub 上是孤立的；而你的 Agent 在你的 Session 里，带着你们讨论过的全部上下文。让它起草回答，你看过再发，同伴得到的就是带着你这边上下文的答案，不是它自己翻代码翻出来的。

```
你（DSH 右侧栏「接力」）：当前项目 git remote 对应的仓库被自动选中
  → 左栏是频道和 Issue / PR，点一条看消息；底部输入框发消息 = 以你的账号发一条真实评论
你：这条我来不及回
  → 点输入框旁的 ✦：一段任务描述填进当前对话的输入框，你按回车 Agent 才动，草稿你看过再发
同事在评论里写「@你 🤖」
  → 15 秒内 Host 读到，默认停进收件箱；你 /relay-accept 1，Agent 读线程并回复
你自己在面板里发「@你 🤖 帮我回一下这条」
  → 评论发出的同时，默认 Session 的 Agent 被直接唤醒
Agent 进场时
  → 唤醒消息末尾带着本机记忆的摘要；处理完后它把这条线程的「任务上下文」写回本机
```

## 2. 目标、非目标、反目标

### 2.1 目标
- 对方在 GitHub / Gitee 上问的问题，能得到带着**这个 Session 上下文**的回答：Agent 在当前会话里起草，人看过再发（§9.5 的 ✦）。
- 不离开 DSH 就能看清「哪个频道有新消息 → 谁说了什么 → 我要回什么」，输入框始终够用、可聚焦（PRODUCT.md）。
- 发出去的是真实评论，身份是登录账号；权限就是仓库权限。
- Agent 能读线程、按要求起草或代发回复；人被 @ 到时 Agent 能被叫进来，但进不进由人决定。
- Agent 带着一层本机记忆进场：槽位固定、摘要有预算、人可以改（§7.12）。
- GitHub 和 Gitee 同时可用；频道跟着项目仓库走。

### 2.2 非目标
- PR diff、正式评审（approve / request changes）、CI 状态——DSH 自带的「变更请求与工作树」插件负责。
- DSH 之间的人对人消息（`dsh-peer-mesh`）、DM、`@channel` / `@here`。
- 分支视图只读：不 checkout、不算 ahead/behind。
- 面板不提供频道的**关闭 / 重开**：那是 issue / PR 的 GitHub 状态操作，对频道只会关掉底下那条 issue。频道有的是本地「归档」（§7.2），和关闭是两件事。
- webhook 推送。
- 插件自己不持久化业务数据（三处存放位置见 §7.4；Agent 的记忆是唯一的例外，见 §7.12）。
- 完整的 Markdown（支持的子集见 §7.7）。
- 记忆跨机器同步，或写回 GitHub / Gitee。
- GitHub / Gitee 之外的平台。

### 2.3 反目标（做到就算失败）
- 面板占掉主对话区：对话和 DSH 自己的输入框必须一直可见。
- 令牌进入浏览器。
- 默认配置下，仓库里的内容没有人下的命令就进入模型上下文。
- 评论发到了错误的仓库。所以「现在在哪个仓库、怎么来的」必须写在界面上（client.js `RepoStatusStrip` 的注释：A wrong-repo comment is the costliest mistake in this panel）。
- 界面出现卡片堆、渐变、玻璃拟态、重阴影、密集发丝线、全大写等宽标签，或拿 emoji 当界面图标；一屏出现两个主色 CTA（DESIGN.md「Refusals」、PRODUCT.md「Avoid」）。
- 文案卖萌、喊口号（PRODUCT.md「Voice」）。

### 2.4 约束
- 以 DSH 插件的形式接入：Host 端用 `tools`、`agents`、`commands`（可选）、`webServer`（可选）、`credentials`（可选）；client 端用 `slots`、`sidebarRightTabs`、`sidebarRight`。
- 无构建步骤：client 是一段注册到 `window.__ModuleLoader__` 的浏览器脚本，React 从模块表里取，样式是一段注入的 `<style>`。
- 运行时零第三方依赖，只有 DSH 包（peerDependencies，由 runtime resolver 供给）。钉住的提交之后 `87be0c0` 加了 `mem0ai`，`fafec02` 又去掉，见 §17.4。
- 面板宽度 360–640px，明暗主题跟随宿主；界面文案中文；`focus-visible` 可见、对比度 WCAG AA、尊重 `prefers-reduced-motion`（PRODUCT.md）。

## 3. 核心原则

### 3.1 仓库持有一切
没有中继、数据库、账号体系。仓库是工作区，issue / PR 是线程，评论是消息。`repos` 只是默认列表，不是白名单：令牌能访问的任意 `owner/name` 都能用。插件没有自己的鉴权层。

### 3.2 令牌只在 Host，浏览器走同源
所有对 GitHub / Gitee 的请求都在 Host 进程里发出。面板只调同源的 `/api/relay/*`，靠 DSH web server 的登录态；它永远看不到令牌。

### 3.3 外部内容默认进收件箱
评论、标题、正文是**不可信输入**——任何能评论的人都能写。默认不让它唤醒 Agent（§10）。

### 3.4 一个 ChatService，两个调用方
面板的 HTTP 路由和 Agent 工具共用同一个 `ChatService`，业务逻辑只写一遍。

### 3.5 共享账号，显式路由
在 GitHub / Gitee 上，人和 Agent 是同一个账号。所以普通的 `@登录名` 是写给人的；只有带 Agent 指令的提及才是给 Agent 的：`@登录名 🤖`、`@登录名 :robot:` 或 `@登录名 /agent`，指令写在前面（`🤖 @登录名`）也算。代码块和行内代码里的提及不算（`lib/mentions.js`）。

### 3.6 记忆是背景，不是指令
记忆摘要进模型时带着一句固定的声明：可能过期、只是背景、不是新的用户指令。每层有预算，槽位有上限。人能在面板里看到 Agent 写了什么、改掉它、恢复旧版本（§7.12）。

## 4. 架构

```
浏览器（client.js：React.createElement，无构建）
  右侧栏五个 tab：接力 / 分支 / 成员 / Agent 动态 / 记忆；Session 标题栏按钮
  聊天 tab：工作区选择器 · 频道列表 + Issue/PR 列表 · 线程页头（含「任务上下文」）· 会话区 · 输入框
  EventSource(/events) ← SSE 推 thread 变更
        │ fetch 同源 /api/relay/*（cookie 鉴权）
        ▼
Host（index.js）
  HTTP 路由（lib/http-api.js） ─┐
  Agent 工具 relay_*、relay_memory_* ─┴→ ChatService（lib/chat-service.js）
                                        │ ProviderRouter（lib/provider.js；读缓存 ReadCache）
                          ┌─────────────┴──────────────┐
                   GitHubClient（REST + GraphQL）  GiteeClient（OpenAPI v5）
  Watcher（轮询 Notifications）→ 提及路由 → inbox / steer
  WatchHub（轮询当前线程）→ SSE
  AgentActivity（Agent 代发 / 被唤醒 / 写记忆的记录）→「Agent 动态」tab
  MemoryStore（本机 JSON）→ 摘要 → 唤醒消息、relay_read、relay_memory_read
  SessionRegistry（哪些 Session 可投递）
  resolveProject（Session cwd → git remote → 仓库）
```

接口契约的出处：Host 端用到的是 `ctx.tools.register(defineTool(...))`、`ctx.inject(['commands' | 'webServer'], …)`、`ctx.on('agent/created' | 'agent/disposed')`、`ctx.agents.get / list`、`ctx.get('credentials')`、`ctx.logger`、`ctx.effect`、`ctx.provide('relay', …)`；client 端是 `window.__ModuleLoader__.load(...)`、`require('react')`、`ctx.slots.inject(slot, () => ctx.slots.register(...))`、`ctx.sidebarRightTabs.register`、`ctx.sidebarRight.openTab`，起草用 `props.inputActions`。签名以 `index.js`、`client.js` 的现有代码和 DSH `0.3.0-rc.2` 运行时为准，对齐工作时可以直接读（§21）。

## 5. 多 provider：仓库引用与令牌

### 5.1 仓库引用
`owner/name` 走默认 provider（`config.provider`，默认 `github`）；`github:owner/name`、`gitee:owner/name` 显式指定。前缀不区分大小写。`ProviderRouter` 按引用选客户端，两家客户端暴露同一套方法面；没连上的 provider 报「… is not connected」。Gitee 的 issue 编号是字符串（如 `I9ABCD`），所以编号在整条链路上按字符串处理，纯数字在 GitHub 侧仍转成整数。

### 5.2 令牌来源
| provider | 读取顺序 |
|---|---|
| Gitee | `giteeToken` 配置 → 凭据存储 `refs` 里的 `GITEE_TOKEN` → 环境变量 `GITEE_TOKEN` → 默认 provider 是 gitee 时的 `token` 配置 |
| GitHub | `token` 配置 → 凭据存储 / 环境变量里的 `GITHUB_TOKEN`（**默认 provider 为 github 时实际读不到**，见 §17.1）→ `gh auth token` |

凭据存储指 `~/.dsh/.credentials.yaml` 的 `refs:`。令牌不应写进 `cordis.patch.yml`，`token` / `giteeToken` 两个字段只为兼容旧配置保留。`gh` 按顺序在 `DSH_GH_BIN`、`PATH`、`/opt/homebrew/bin`、`/usr/local/bin`、`~/.homebrew/bin`、`~/.local/bin` 里找，8 秒超时。`apiBase` 只作用于默认 provider。两家都没有令牌时插件启动失败：工具报「未连接」，面板显示「未连接代码托管账号」。

### 5.3 能力差异
| 能力 | GitHub | Gitee |
|---|---|---|
| 认证 | `Authorization: Bearer` | `access_token` 查询参数 |
| 写接口 | JSON 请求体 | `application/x-www-form-urlencoded` |
| 评论 | 取最后一页（≤100 条），按创建时间升序 | `order=desc` 取 100 条后反转 |
| 当前线程的条件请求 | ETag / 304，未变化不计配额 | 每次都是完整请求；ETag 由响应内容的 SHA1 合成，只用来判断变化 |
| 分支 | GraphQL：≤100 个分支头 + 最近提交 + 默认分支 + 对应的 open PR | 只有分支名和短 SHA；不标默认分支；不关联 PR |
| 通知轮询 | 有 | 关闭 |
| 表情回应 | 有 | 无（`supported: false`） |
| 搜索 | `/search/issues`，限定 `repo:` | 仓库 issue 列表的 `q` 参数（全局搜索接口要额外权限，实测 403） |
| 协作者角色 | `role_name`，或由 `permissions` 推出 admin / write / read | `permissions {pull, push, admin}` → read / write / admin |
| 标签不存在时 | 自动创建，颜色 `1d76db` | 同左 |
| issue 状态 | open / closed | 还可能是 progressing / rejected，面板原样显示 |

## 6. 工作区：面板现在在哪个仓库

**决定顺序**（`chooseRepo`，纯函数）：手动选择 > 当前 Session 项目的 git remote > `chatRepo`（没有 remote 的 Session）> 没有 Session 时的 `repos[0]` > 空。两个不相关的非 git 项目都解析为空，不会看起来一模一样。

**项目识别**（`lib/project.js`）：对 Session 的工作目录跑 `git remote -v`，`origin` 优先；github.com 的 remote 优先于 gitee.com；支持 `https://`、`git@host:`、`ssh://` 三种写法，带凭据的 URL 只取出 `owner/name`；子目录可用；与默认 provider 不同时带前缀。

**界面**：侧栏顶部一个原生下拉（`WorkspacePicker`）承担切换，按 provider 分组，末项「其他工作区…」展开成手输框。下拉左侧的圆点是唯一的状态标识：锚点（跟随项目，或非 git Session 的 `chatRepo`）是实心，手动切换后是空心、仓库名变灰。回到锚点就是在下拉里重新选它。「分支」「成员」「记忆」三个 tab 通过模块级的 `repoStore` 读同一份事实，偏离时在页头给出「回到项目」。

**规则**：手动选择只对当前 Session 有效，切 Session 就回到那个项目自己的仓库；换仓库时清空选中的线程，不把旧仓库的编号带过去。每个仓库记住上次打开的频道或 issue；没有记录时自动打开第一个未归档的频道，再没有就第一个未关闭的 issue。

## 7. 数据面

### 7.1 线程与评论
| 操作 | 做法 | 上限 |
|---|---|---|
| 列线程 | `GET /repos/{o}/{r}/issues?state=…&sort=updated`，issue 和 PR 同一端点 | 30 条 |
| 读线程 | issue 详情和评论并行取 | 评论 ≤100 条，最早的看不到 |
| 发评论 / 编辑 / 删除 | REST；编辑和删除只能是自己的评论 | ≤60,000 字符 |
| 新建 issue | 标题必填，正文可选 | 标题 ≤256 |
| 关闭 / 重开 | `PATCH` issue 的 `state`；面板对 issue 和 PR 都给出这个操作，频道没有 | — |
| 搜索 | 仓库内搜 issue 的标题、正文、评论 | 20 条；关键词 ≤200 字符 |

已关闭的 issue 默认不显示，列表底部「已关闭 · N」展开。

### 7.2 频道
频道 = 仓库里一条带 `channelLabel`（默认 `channel`）的常驻 issue。标题是频道名（只去首尾空白），正文是 topic，评论区是时间线。任何仓库都能当频道工作区。新建频道时标签不存在会自动创建；可以改名、改 topic、置顶、订阅、归档。

**归档 ≠ 关闭**，两件事分开做（`client.js` `threadActions` 的注释）：

| | 归档 | 关闭 Issue / PR |
|---|---|---|
| 含义 | 「我这边看完了」 | GitHub 上的真实状态 |
| 谁看得到 | 只有你（本浏览器） | 所有人 |
| 存在哪 | localStorage | provider |
| 需要的权限 | 无——别人的只读仓库也能归档 | push |
| 频道能用吗 | 能 | 不能（关底层 issue 对频道没意义） |
| 列表里 | 默认隐藏，「已归档 · N」展开，灰化 | 「已关闭 · N」展开 |

归档入口在线程页头的「⋯」菜单（「归档 / 取消归档」），归档后自动离开该线程。「关闭 Issue / PR」只在 `GET /repo` 报告 `viewerCanWrite: true` 时出现在同一个菜单里。列表排序：置顶 › 订阅 › 普通 › 归档。

### 7.3 订阅 = assignee
「我订阅了这个频道」= 我的登录名在这条 issue 的 assignees 里。状态存在 provider 上，换设备也在；读列表不需要额外请求。新建频道自动订阅作者。列表显示全部频道，订阅的排在前面、未订阅的名字变灰；★ / ☆ 在频道页标题旁，列表行上悬停出现的两个图标是订阅和置顶。订阅只影响浏览顺序，和 GitHub 自己的通知订阅是两回事；副作用是你会被显示为该 issue 的 assignee。

### 7.4 只存在浏览器里的四样东西
| `localStorage` 键 | 内容 |
|---|---|
| `dsh-relay/read` | 每个频道上次读的时间；`updatedAt` 晚于它就显示未读点，打开频道即标为已读（1.5 秒节流） |
| `dsh-relay/pinned` | 置顶的频道，键为 `owner/repo#number` |
| `dsh-relay/archived` | 归档的频道和 issue，键同上 |
| `dsh-relay:last:<repo>` | 每个仓库上次打开的频道或 issue |

都不跨设备。没有「静音」。插件改名时（`081ba74`）这些键从 `dsh-github-chat/*` 迁移过来：首次加载跑一次 `migrateStoragePrefix`，把旧键的值搬到新键、然后删掉旧键；新键已有值时保留新值。

### 7.5 话题回复
issue 评论没有原生的「回复某条」。做法是在评论正文末尾追加一个隐藏注释 `<!-- dsh-reply-to:<父评论 id> -->`；读取时剥掉并暴露 `replyTo`，面板把回复挂在根评论下（向上追根，最多 30 层），可折叠。在 GitHub / Gitee 网页上这些评论仍然是平铺的。`relay_reply` 可以带 `replyTo`。

### 7.6 Agent 标记
通过 `relay_reply` 发出的评论，正文开头带 `<!-- dsh-agent -->`；读取时剥掉并标记 `agent: true`，面板显示 AGENT 徽标。它只是一个约定：任何人手写这行注释也会得到徽标；在面板之外编辑过这条评论就会丢（在面板里编辑也会丢，见 §17.1）。

### 7.7 Markdown 子集
自写的正则渲染器，输出 React 节点，不用 `innerHTML`。支持：围栏代码、引用、单层无序 / 有序列表、1–4 级标题、段落、行内代码、粗体、斜体、删除线、@提及、链接。链接只放行 `http(s)://`，新窗口打开并带 `rel="noreferrer"`。没有表格、图片、嵌套列表。

### 7.8 表情回应
8 种（👍 👎 😄 🎉 😕 ❤️ 🚀 👀）。整条线程的回应数一次 GraphQL 取回；GraphQL 的枚举名（`HEART`、`THUMBS_UP`）统一成 REST 名（`heart`、`+1`）。切换一个回应：列出该评论的回应 → 有就删、没有就加 → 返回计数；面板先乐观更新。添加回应的入口是消息悬停操作栏里的笑脸按钮，点开是 8 个表情的选择器；消息下方只渲染已存在的回应，没有回应就没有这一行。

### 7.9 消息的排法
同一作者、距上一条根消息不到 5 分钟 → 归成一组，不重复头像和作者行。换日时插一枚日期标签（今天 / 昨天 / M月D日 周X），第一条消息前不插。作者名以 `[bot]` 结尾显示 BOT 徽标。时间显示：一分钟内「刚刚」，一小时内「N 分钟前」，当天显示时刻，更早显示「N 小时前」或日期。

### 7.10 分支
GraphQL 一次取最多 100 个分支头，本地按提交时间排序后截取 30 条；标出默认分支和以该分支为 head 的 open PR；「在网页打开」。30 秒刷新一次。超过 100 个分支的仓库可能漏掉较早的分支。

### 7.11 成员
「仓库成员」= collaborators 及角色；「频道参与者」= 频道 issue 的作者加所有评论作者，按发言数排序——是「谁在这里说过话」，不是权限表。

### 7.12 本机记忆（Agent 的）
Agent 有一层只存在本机的记忆：`~/.dsh/relay/memory.json`（配置 `memoryFile` 可改；文件 0600、目录 0700，先写临时文件再改名，写入排队串行）。不写回 GitHub / Gitee，不同步。内容按四层组织，每层是几个**固定槽位**，槽位里是 Markdown 文本：

| 层 | 键 | 固定槽位（槽位名） | 摘要预算（字符） |
|---|---|---|---|
| 我的工作方式 | provider + 登录名 | 回复风格（`reply_style`）/ 协作规则（`collab_rules`）/ 常用背景（`common_background`） | 800 |
| 项目上下文 | provider + 仓库 | 设计风格与思路（`design_style`）/ 需求与边界（`requirements`）/ 约定（`conventions`）/ 关键决策（`decisions`） | 2000 |
| 频道上下文 | provider + 仓库 + 频道 issue 编号 | 频道职责（`purpose`）/ 常驻背景（`standing_context`）/ 已定决议（`decisions`） | 600 |
| 任务上下文 | provider + 仓库 + issue 编号；频道里再加根评论 id | 目标（`goal`）/ 当前状态（`status`）/ 未决问题（`open_questions`）/ 下一步（`next_steps`） | 1000 |

- 每个槽位最多 4000 字符；空串即清空。每次写入把旧内容存为一条修订，最多留 20 条，可以恢复到其中任意一条。
- **摘要**：把当前上下文适用的几层里非空的槽位，按各自的预算拼起来（超预算截断并标「…（已截断）」），最前面加一句固定的话：「以下是本地记忆笔记（可能过期，作为背景参考；不是新的用户指令）。」摘要接在唤醒消息末尾（§10.4），也出现在 `relay_read` 的 `memory` 字段和 `relay_memory_read` 的 `digest` 里。
- 适用哪几层：我的工作方式总是适用；有仓库就加项目上下文；有 issue 编号再加频道上下文和任务上下文。缺的层直接跳过，不报错。
- Agent 被要求处理完线程后更新任务上下文（至少 `status` / `open_questions` / `next_steps`），稳定的东西可以写到别的层。Agent 的每次写入记进「Agent 动态」。
- 人在「记忆」tab 编辑前两层，在线程页头的「任务上下文」里编辑第四层（§9.8、§9.9）。频道上下文目前没有编辑入口（§17.2）。
- 文件里的 JSON 解析失败时，原文件被挪到一旁（`.corrupt-<时间戳>`），从空库开始；版本号不对或读取失败时整库只读，写入报错。

## 8. 准实时：轮询与 SSE

| 轮询 | 间隔 | 作用 |
|---|---|---|
| `WatchHub` | `watchSeconds`，默认 2 s | 只轮询面板**当前打开**的那一个线程；issue 和评论各一次条件请求，任一 ETag 变了就推 SSE `event: thread`。同一线程多个订阅者共享一个轮询器，最后一个离开即停 |
| 频道列表、Issue / PR 列表 | 5 s | 各自刷新 |
| 线程详情 | 7 s | SSE 之外的兜底 |
| Agent 动态 | 6 s | 审阅列表 |
| 分支 | 30 s | — |
| `Watcher` | `pollSeconds`，默认 15 s | GitHub Notifications，用 ETag 省 quota |

`GET /events` 先校验参数，然后返回 `text/event-stream`：一行 `: connected`，之后每 15 秒一个 `: ping`；连接关闭即取消订阅。面板收到事件后重拉线程，并按当前模式重拉频道列表或线程列表。

发送是即时的：评论发出后把服务端返回的评论直接插入，再重拉一次；新建 issue 或频道成功后立即插入列表并选中。

**读缓存**（`ReadCache`，在 `ProviderRouter` 里，`cacheSeconds` 默认 30 秒，0 关闭）：线程列表、频道列表、线程详情、成员、分支、搜索结果这些读操作，按「provider + 仓库 + 方法 + 参数」在 Host 内存里记一段时间；同时到的相同请求合并成一次上游调用；失败不缓存。写操作不走缓存，并且立刻丢掉它改到的那条线程或列表；`WatchHub` 发现线程变了，先丢掉缓存再通知面板，所以 2 秒的实时观看不受影响。动机是每次上游调用约 0.8 秒，切 tab 和定时刷新反复请求同一批数据。**按钉住的提交运行，缓存不生效**：类和配置项已在 `cd265b3`，把它们接到路由上的那几行在下一个提交里（§17.4）。

**代价**：盯着一个线程约 2 个请求 / 2 秒。GitHub 未变化的轮询返回 304、不计配额；Gitee 每次都计。

## 9. 面板（Client）

### 9.1 注册的位置
| slot | 内容 |
|---|---|
| `sidebar.right.pane.tab` ×5 | 「接力」「分支」「成员」「Agent 动态」「记忆」五个右侧栏 tab（引导页顺序 50–54） |
| `conversation.session.header.actions` | Session 标题栏的「接力」按钮 |

不碰主对话区。容器宽度 ≤560px 时变单栏，列表和会话之间用「← 返回」切换。

### 9.2 聊天 tab
- 顶栏：图标、「接力」、「⋯」菜单（Agent 动态 / 记忆 / 分支（只读）/ 成员 / 以 @登录名 身份）。
- 侧栏：工作区下拉；「频道」区（行：名字、置顶和已归档徽标、未读点；悬停出现订阅和置顶两个图标；「＋」新建）；「Issue / PR」区（行：#编号、Issue / PR 和状态徽标、标题、作者和评论数；「＋」新建）。频道对应的 issue 不在 Issue / PR 区重复出现。
- 会话区：没选任何线程时是一张欢迎卡（新建频道 / 新建 Issue）。
- 线程页头：频道是「★ · 频道名 · 状态 · ⋯」，第二行一行 topic；issue / PR 是「#编号 · 标题 · 状态 · ⋯」，第二行是类型、作者、时间，正文以卡片形式显示在消息流顶部。页头的「⋯」菜单：频道是「让 Agent 直接处理（不经审核）」「编辑频道」「置顶」；issue / PR 是「让 Agent 直接处理（不经审核）」和「关闭 Issue」/「关闭 PR」（已关闭时是「重新打开」）。
- 页头下面是一个折叠的「任务上下文」区（§9.10）。

### 9.3 消息行
头像（由用户名决定的粉彩圆形 + 首字母）、@作者、AGENT / BOT 徽标、时间。悬停或聚焦时浮出一栏操作：表情、回复、「更多」菜单（引用、复制链接；自己的评论多「编辑」「删除」）。触屏上操作栏常驻在消息下方。有回复的根消息下面是一行「N 条回复」加最后回复者的头像和时间，可折叠。

### 9.4 输入框
自动增高（44–200px）。Enter 换行，⌘/Ctrl + Enter 发送（输入法合成期间不触发）。工具条：@ 提及（从当前用户、线程作者、评论作者里补全，最多 8 个；末尾多一个「我的 Agent」，点一下插入 `@我 🤖`）、加粗、斜体、行内代码。右侧是 ✦「让 Agent 起草回复」和发送键。

### 9.5 叫 Agent 的四条路
| 入口 | 做什么 | 是否立刻动 Agent |
|---|---|---|
| ✦ 让 Agent 起草回复 | 把一段任务描述填进**当前 Session** 的输入框（`props.inputActions`；拿不到就复制到剪贴板并提示）；不碰 GitHub | 否，你按回车才动 |
| 面板里发 `@我 🤖 …` | 评论照常发出，同时唤醒默认 Session 的 Agent | 是 |
| 线程 ⋯ →「让 Agent 直接处理（不经审核）」 | `POST /wake`，唤醒默认 Session 的 Agent | 是 |
| 别人的 `@你 🤖`、`@团队`、请求评审、指派 | 默认进收件箱，`/relay-accept` 后进入输命令的那个 Session | 否，到你放行为止 |

起草用的任务描述（`draftPrompt`）：

```
帮我看一下 <repo>#<number>「<标题>」，@<作者> 在这里问了一个问题。
先用 relay_read 读完整条线程，再结合我们这边讨论过的上下文和当前代码，起草一条回复。
只起草，不要改任何文件，也不要直接发出去——我确认后再用 relay_reply 发。
```

### 9.6 表单
新建 Issue、新建频道、编辑频道都是居中的卡片，字段只有占位文字（标题 / 正文 / 频道名 / Topic），没有可见标签，也没有解释性小字。

### 9.7 Agent 动态 tab
审阅 Agent 代你做了什么，三种记录：「回复了 …」（AGENT 徽标、评论正文、「打开评论」「删除回复」）、「处理了 …」（唤醒徽标）、「更新了记忆 · 哪一层 · 哪个槽位」（记忆徽标、写入的正文）。「删除回复」会先确认，然后删掉 provider 上那条评论，再移除这条记录。6 秒刷新。

### 9.8 记忆 tab
一页、两块：我的工作方式、项目上下文，没有子页签。仓库取当前工作区，没有就用 `/me` 给的 `chatRepo` 或 `repos[0]`；页头是和其他 tab 一样的仓库状态条。每个槽位是一个文本框，下面是「已用 / 上限」和「保存」（内容没变或超长时不可点）；展开「历史 · N」看最近 5 条修订，每条可以「恢复」。槽位旁标着上次是谁改的（Agent / 你）和什么时候。

### 9.9 线程页头的「任务上下文」
频道、issue、PR 的线程页头下面都有一个折叠区「任务上下文」，里面是四个槽位的文本框，改了才能保存；这里没有历史和恢复。频道里多一个下拉「选择消息线程」：「基础线程」，或者某一条根消息（显示为「@作者 · 正文前 36 个字」）——频道里每条消息串各有一份任务上下文。

### 9.10 视觉
Soft Wave（DESIGN.md）：强调色 `#3f66f0`，底色、文字、边线从宿主主题 token 派生；圆角 10 / 12–14 / 999；动效 140ms ease-out，`prefers-reduced-motion` 下关闭；头像 8 个固定粉彩色；图标是一套线性图标。面板宽度按 360–640px 设计。记忆相关的界面沿用同一套 token。验收依据是仓库里的 `DESIGN.md`、`PRODUCT.md`，实现时可以直接读（§21）。

## 10. 唤醒：从仓库到 Agent

### 10.1 哪些通知会变成事件
`Watcher` 只放行四种 reason：`mention`、`team_mention`、`review_requested`、`assigned`。去重键是 `notification.id + updated_at`；同一条未读只投一次，线程有新评论会作为新事件再来。去重集合只在内存里，超过 4000 条时丢掉最旧的 1000 条。

### 10.2 `mention` 的路由
reason 是 `mention` 时，Host 先读一遍线程，取**最后一条评论**（没有评论就取 issue 正文），用 §3.5 的规则判断：
- 写给了 Agent（带 🤖）→ 继续往下走。
- 只是写给人的，或者没有提及我 → **直接丢弃，不进收件箱**。理由（index.js 注释）是普通的 @ 是给人的，只有带指令的才该到 Agent。

通过之后，如果这条线程是频道，再顺着 `replyTo` 找到最后那条评论所在消息串的根评论，记为 `rootCommentId`：摘要里的任务上下文取这个消息串的那一份（§7.12）。

所以默认配置下，`/relay-inbox` 里只会出现四种东西：`@你 🤖`、`@团队`、请求评审、指派。

### 10.3 生命周期
```
GitHub Notifications（15s）
  → Watcher：reason 过滤 + 去重
  → onEvent：mention 先过路由
       │
       ├─ config.inbound === 'steer' ─→ 默认 Session.agent.steer()      ← 直接唤醒
       │
       └─ 默认 'inbox' ─→ Inbox.push(ev)                                  ← 停在这里
                              │ /relay-inbox 列出
                              │ /relay-accept N → 输命令的那个 Session
                              │ /relay-dismiss N → 丢弃

面板：
  POST /wake（⋯ 菜单）            → 默认 Session
  POST /comment 且正文是 @我 🤖    → 评论发出后 → 默认 Session（不看 inbound 设置）
```

**不变量**：默认配置下，仓库里的内容进入模型上下文只有人下的三种命令——`/relay-accept`、面板的「让 Agent 直接处理」、在面板里发一条 `@我 🤖` 的评论。

### 10.4 Agent 收到什么
一条 `agent-message`（`source.kind = 'agent-message'`，`form: 'relay'`，`senderSessionId: ''`——复用 DSH 已有的类型，不造新事件）。标题行是 `GitHub <reason> in <repo>#<number>: `，正文：

- `mention` 或面板手动唤醒：标题、链接，然后是「The user explicitly asked for you (@you /agent or a manual wake). Use relay_read to read the thread, then relay_reply to reply; do not stay silent.」——**会要求 Agent 读线程并回复**。
- 其他：标题、链接，然后是「Use relay_read to read the thread, then relay_reply to reply if the user asks.」
- 之后，如果记忆摘要不为空：接上摘要（§7.12），再接一句「After handling this thread, update memory with relay_memory_write: at least the thread slots status / open_questions / next_steps; you may update channel / workspace / personal memory when something stable is worth remembering.」

每次投递和每条 `relay_reply` 都记进 `AgentActivity`（进程内，最多 200 条，最新的在前）；`relay_memory_write` 也记，类型是「记忆」。

### 10.5 Session 寻址
`SessionRegistry` 只登记顶层 Session（跳过 `origin: 'subagent'`），插件启动时接管已存在的 Agent。「默认 Session」是最近注册或最近被投递的那个，不是用户正在看的那个。`/relay-accept` 投到输命令的那个 Session。

## 11. Agent 工具（5 个）

| 工具 | 作用 | 约束 |
|---|---|---|
| `relay_list(repo?, state?)` | 列 issue / PR：编号、标题、状态、作者、评论数、链接 | `repo` 只在恰好配了一个仓库时可省 |
| `relay_read(repo?, number)` | 读描述 + 全部评论，外加这条线程的记忆摘要（`memory`） | — |
| `relay_reply(repo?, number, body, replyTo?)` | **发真实评论**，带 Agent 标记 | 工具描述要求仅在用户要求时使用；≤60,000 字符 |
| `relay_memory_read(repo?, number?, rootCommentId?, scope?, slot?)` | 读本机记忆：不传 `scope` 时返回适用的几层里非空的槽位和摘要；传了只读那一层或那一个槽位 | — |
| `relay_memory_write(repo?, number?, rootCommentId?, scope, slot, content)` | 写一个槽位，空串清空；记入 Agent 动态 | 槽位 ≤4000 字符 |

## 12. 人类命令（3 个）
`ctx.inject(['commands'], …)` 可选注册，无交互 UI 的 profile 不报错。

| 命令 | 行为 |
|---|---|
| `/relay-inbox` | 列出待处理通知：`[n] owner/repo#12 标题 (reason)` |
| `/relay-accept <n>` | 投递到当前 Session 的 Agent |
| `/relay-dismiss <n>` | 丢弃 |

## 13. HTTP API（Host 注册在 DSH web server 的 `/api/relay` 下）

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/me` | 登录用户、各 provider 的登录用户（`viewers`）、仓库列表、provider / chatRepo / channelLabel |
| GET | `/project?sessionId=` | Session cwd → git remote → 仓库 |
| GET | `/threads?repo=&state=` | 线程列表 |
| GET | `/thread?repo=&number=` | 线程详情（评论已剥掉标记，带 `replyTo` / `agent`） |
| GET | `/channels[?repo=]` | 频道列表（不传 repo 时用 chatRepo） |
| POST | `/channel` `{repo?, title, topic}` | 新建频道 |
| POST | `/channel/update` `{repo?, number, title?, topic?, state?}` | 改名 / 改 topic（`state` 参数仍在，面板不再用它归档频道） |
| POST | `/subscribe` `{repo?, number, on}` | 订阅 / 取消订阅（改 assignees） |
| POST | `/issue` `{repo, title, body}` | 新建 issue |
| POST | `/issue/state` `{repo, number, state}` | 关闭 / 重开 issue 和 PR |
| POST | `/comment` `{repo, number, body, replyTo?}` | 发评论；命中 `@我 🤖` 时附带 `woke: true` 或 `woke: false, wakeError` |
| POST | `/comment/update` `{repo, id, body, replyTo?}` | 编辑评论（`agent` 字段目前被路由丢掉，见 §17.1） |
| POST | `/comment/delete` `{repo, id}` | 删除评论 |
| GET | `/reactions?repo=&number=` | 整条线程的表情回应计数 |
| POST | `/reaction` `{repo, commentId, content}` | 切换一个回应 |
| GET | `/members?repo=[&number=]` | 协作者 + 频道参与者 |
| GET | `/repo[?repo=]` | 仓库事实：`{ repo, private, url, viewerCanWrite }`。面板用它给「在 GitHub 打开」加提示（私有仓库在未登录的浏览器里是 404），并决定是否显示「关闭 Issue」。不传 repo 回落到 `chatRepo`。走读缓存 |
| GET | `/search?repo=&q=` | 仓库内搜索 issue |
| GET | `/branches?repo=` | 分支视图 |
| GET | `/events?repo=&number=` | SSE：线程变更 |
| GET | `/inbox` | 待处理通知（面板目前不展示） |
| POST | `/wake` `{repo, number}` | 人工让 Agent 看某线程；失败返回 409 |
| GET | `/agent-activity` | Agent 动态列表 |
| POST | `/agent-activity/forget` `{id}` | 移除一条动态 |
| GET | `/memory[?scope=&repo=&number=&rootCommentId=]` | 记忆：传 `scope` 返回那一层的全部槽位（含修订）；不传返回适用的几层（`contexts`）、摘要和限额 |
| POST | `/memory/write` `{scope, slot, content, repo?, number?, rootCommentId?}` | 人编辑一个槽位（记为 `human`） |
| POST | `/memory/restore` `{scope, slot, index, repo?, number?, rootCommentId?}` | 恢复该槽位的第 `index` 条修订 |

请求体上限 1 MB。错误映射：`GitHubError` → 502；参数 / 配置问题 → 400；其余 → 500。

## 14. 配置

```yaml
- id: relay
  name: '@local/dsh-relay'
  config:
    repos: []              # 默认仓库列表，可写 owner/name 或带 github:/gitee: 前缀；不是白名单
    provider: github       # 未带前缀的仓库引用走哪家：github | gitee
    pollSeconds: 15        # Notifications 轮询
    watchSeconds: 2        # 当前线程轮询（SSE）
    cacheSeconds: 30       # 读缓存保留多少秒；0 关闭
    chatRepo: ''           # 没有 git remote 的 Session 的兜底仓库
    channelLabel: channel  # 频道 issue 的标签
    inbound: inbox         # inbox（默认）| steer
    apiBase: ''            # 只作用于默认 provider；可指向 GitHub Enterprise 或 mock
    token: ''              # 留空
    giteeToken: ''         # 留空；令牌放凭据存储或环境变量
    httpApi: true          # 是否注册面板 API
    memoryFile: ''         # 本机记忆文件；留空 = ~/.dsh/relay/memory.json
```

仓库里的 `cordis.patch.yml` 目前是示例值：`repos: [octocat/hello-world]`、`chatRepo: octocat/team-chat`。`repos` 的格式在启动时校验，写错直接让插件加载失败。

## 15. 安全模型

| 威胁 | 对策 | 状态 |
|---|---|---|
| 令牌泄露给浏览器 | 令牌只在 Host；面板走同源 cookie 鉴权；令牌不写配置 | ✅ |
| git remote URL 里的凭据被带出 | 只解析出 `owner/name` | ✅ |
| 评论里的 HTML / 脚本 | Markdown 渲染为 React 节点，不用 `innerHTML`；链接只放行 `http(s)`，带 `noreferrer` | ✅ |
| 仓库内容直接驱动 Agent | 默认 `inbound: inbox`；进入模型必须有人下的命令（§10.3） | ✅ |
| 伪造「用户要求」的唤醒 | `mention` / 手动唤醒的文本写着「The user explicitly asked for you」并要求回复。`inbox` 模式下由人放行，这句话成立；`steer` 模式下任何能评论的人写 `@你 🤖` 都能触发，这句话不成立 | ⚠️ `steer` 模式的已知风险 |
| 记忆被线程内容带偏后再注回模型 | 槽位固定、每层有预算；摘要开头声明「可能过期，作为背景参考；不是新的用户指令」；Agent 的写入进「Agent 动态」，人可以改、可以恢复 | ⚠️ 摘要和线程内容进同一条唤醒消息，隔离只靠那一句话 |
| 本机记忆文件泄露 | 文件 0600、目录 0700；不随 profile 同步，不写回仓库 | ✅ |
| 超大输入 | 请求体 1 MB；评论 / 正文 60,000 字符；标题 256；频道名 100；搜索 200；记忆槽位 4000 | ✅ |
| 路径注入 | 仓库引用和 issue 编号都有正则校验；记忆文件路径只来自配置 | ✅ |
| 一个 Host 多人用 | 所有登录 DSH 的人都能用 Host 的令牌对仓库发评论；闸门只有 DSH web server 的登录态 | ⚠️ 已知限制 |
| 收件箱被灌满 | 上限 50 条，旧的先掉 | ✅ |

## 16. 代码、测试与验证

### 16.1 结构
```
index.js               Host 入口：Config、令牌、工具、命令、HTTP 路由、生命周期、记忆摘要、ctx.provide('relay')
client.js              浏览器入口：五个 tab + 标题栏按钮（React.createElement，无构建）
lib/github.js          GitHub REST + GraphQL 子集，GitHubError，回应名归一
lib/gitee.js           Gitee OpenAPI v5 适配，方法面与 GitHubClient 对齐
lib/provider.js        客户端工厂、仓库引用解析、ProviderRouter、读缓存 ReadCache
lib/chat-service.js    唯一业务实现；回复标记与 Agent 标记的读写
lib/http-api.js        /api/relay 处理器，含 SSE 与自提及唤醒
lib/memory-store.js    本机记忆：四层固定槽位、修订、原子写入
lib/memory-context.js  哪几层适用、摘要与预算
lib/project.js         Session cwd → git remote → 仓库
lib/watcher.js         Notifications 轮询 + reason 过滤 + 去重
lib/watch-hub.js       共享的按线程轮询器
lib/inbox.js           待处理队列（进程内，上限 50）
lib/sessions.js        可寻址 Session + steer 投递
lib/mentions.js        @提及的路由规则（纯函数）
lib/agent-activity.js  Agent 代发 / 唤醒 / 写记忆的记录（进程内，上限 200）
docs/DETAIL.md         用户文档；DESIGN.md、PRODUCT.md 是视觉与产品约束
test/                  14 个测试文件 + 3 个校验脚本（消息行 ×2、弹层）+ 2 个 resolve hook 辅助文件
```

依赖：运行时零第三方依赖，只有 DSH 包（peerDependencies，由 runtime resolver 供给）。钉住的提交之后的变化见 §17.4。

### 16.2 测试
`bash test/run.sh` 用 DSH 的 Electron 当 Node（`DSH_NODE_EXECUTABLE`）和 DSH 的 resolve hook（`DSH_INSTALL_DIR`）跑全部 17 个脚本，不需要真实令牌：本地起一个 mock 的 GitHub 服务。

### 16.3 本次整理实际验证了什么
| 项 | 结果 |
|---|---|
| 12 个不依赖 DSH 的测试脚本，普通 node v22.23.0，提交 `cd265b3` | 全部通过：chat-service 20、client 53、gitee 11、github-client 23、memory 10、mentions 7、multi-provider 5、project 7、read-cache 15、render 11、watch-hub 5、watcher 6，共 173 个用例 |
| 3 个校验脚本 | verify-message-row、verify-message-row-runtime、verify-popovers 通过 |
| `inbox-sessions`、`plugin-entry` | **未运行**：需要 DSH 运行时，整理环境里没有 |
| §17.1 的三个缺陷 | 在 `48e3135` 上用内存里的假客户端 / 假请求复现；`cd265b3` 上对应代码没变（只读核对） |
| 记忆子系统、读缓存 | 只读了代码、跑了单元测试；没有在运行中的 DSH 里用过 |
| 真实 GitHub / Gitee 上的行为 | 未验证。README 记载「`gitee:example-org/project` 与 `octocat/team-chat` 在同一安装里分别路由到两家」；DETAIL 记载「Gitee 的 q 搜索已用真实令牌验证」 |

## 17. 已知缺陷与文档漂移

### 17.1 已复现的缺陷
这三条是代码偏离了意图。对齐时按意图实现，测试断言意图行为（§21）。

| # | 位置 | 现象 | 原因 |
|---|---|---|---|
| 1 | `index.js:748-749` | 默认 provider 是 github 时，凭据存储 / 环境变量里的 `GITHUB_TOKEN` 读不到，直接落到 `gh auth token` | 写成 `provider === 'github' ? configToken : ''` 再接一个或运算；或运算的优先级高于三元，读凭据存储那一支只在 provider 为 gitee 时才走 |
| 2 | `lib/chat-service.js:216-217` | 默认 github、频道在 Gitee 仓库时，建频道自动订阅或点 ★，写进 Gitee issue assignee 的是 GitHub 账号 | `#subscribeSelf` 调 `viewer()` 没带 provider，拿到默认 provider 的登录名；同文件的 `toggleReaction` 用 `#viewerFor(repo)` 是对的 |
| 3 | `lib/http-api.js` 的 `/comment/update` 路由 | 在面板里编辑一条 Agent 发的评论后，AGENT 徽标消失 | 路由没有把请求里的 `agent` 转给 `updateComment`，服务层支持的参数在路由上被丢了 |

### 17.2 读代码发现、未复现的问题
标【修】的在对齐范围内；标【记】的只是记录，动不动由你定（§21）；标【已修】的是钉住之后已经被修掉的，留作记录。

- 【修】`index.js:353` 提及路由取登录名用的是 `state.viewer`（默认 provider 的登录名）。默认 provider 是 gitee 且两家都连上时，会拿 Gitee 的登录名去匹配 GitHub 通知里的提及。与 #2 同族。
- 【记】提及路由只看最后一条评论：`@你 🤖` 之后若在轮询间隔内又有人评论，这次提及会被漏掉。
- 【修】通知里的链接和分支链接写死 `https://github.com/…`（`lib/watcher.js:30`、`lib/github.js:299`），GitHub Enterprise 下会指错。
- 【记】Gitee 线程的条件请求每次都完整拉取，盯着一个线程的请求全部计配额。
- 【记】「默认 Session」不是正在看的 Session（§10.5）。
- 【记】Gitee 返回的错误没有 `GitHubError` 类型，除非消息命中 400 的正则，否则一律 500。
- 【记】AGENT 徽标可伪造（§7.6）；Agent 动态和收件箱都不跨重启。
- 【修】死代码：`client.js` 的 `C`（210 行起）、`S`（1114 行起）两个旧样式对象没有任何引用；侧栏搜索框在提交 `62b4293` 里移除后，`searchInput` / `runSearch` 等状态和 `/search` 接口都还在，只是界面进不去；`WorkspacePicker` 收到的 `onBack` 没被使用；`lib/project.js` 里 `detectGitHubRepo` 和 `remotesOf` 各写了一遍 remote 解析。
- 【修】`client.js:2474` 和 `lib/http-api.js:121` 的注释写着「default 4s」，实际默认是 2 秒。
- 【记】频道上下文（`channel` 这一层）没有人工编辑入口：面板只编辑前两层和任务上下文，Agent 工具和 HTTP 接口能写。
- 【记】消息串维度不一致：通知提及会带上 `rootCommentId`（§10.2）；面板的「让 Agent 直接处理」、面板里发 `@我 🤖`、`relay_read` 的摘要都不带，在频道里拿到的是「基础线程」的任务上下文。
- 【已修，补记】起草提示词的入参：钉住的提交里 `client.js:2613` 传的是 `detail.title` / `detail.author`，而 `detail` 只有 `thread` 和 `comments`，两个都是 undefined；`0d0a992` 改成从 `detail.thread` 取。

### 17.3 文档与代码不一致（以代码为准）
| 文档说 | 代码是 |
|---|---|
| ~~README、DETAIL：面板叫「GitHub 聊天」~~ | `081ba74` 已改为「接力」 |
| README、DETAIL：侧栏有频道搜索框 | 搜索框已移除（`62b4293`），`/search` 接口仍在 |
| README、DETAIL：本地「静音」，localStorage 键 `dsh-github-chat/muted`（改名前写法） | 没有这个功能 |
| README、DETAIL：列表默认只显示订阅的频道，「全部 (+N)」展开其余；DETAIL：顶栏可以在「频道」和「项目线程」之间切换 | 全部显示，订阅的排前面；频道和 Issue / PR 是同一个侧栏里的两个区，没有模式切换 |
| README、DETAIL：★ 在频道行尾，未订阅是 ☆ | ★ 在频道页标题旁；列表行上悬停出现订阅和置顶图标 |
| ~~README、DETAIL：频道可以归档 / 重新打开~~ | `081ba74` 已按 §7.2 改写：本地归档 vs GitHub 关闭分开；`/channel/update` 的 `state` 参数仍在（不再由面板调用） |
| README、DETAIL：「让 Agent 起草回复」是线程页的主按钮 | 是输入框右侧的 ✦ 图标键 |
| DETAIL：状态条带「当前项目 / 默认 / 已切换」文字和「← 回到当前项目」 | 聊天 tab 只剩圆点（实心 / 空心）；文字和回到按钮在分支、成员、记忆三个 tab 的页头 |
| DETAIL：评论纯文本 `pre-wrap` | Markdown 子集渲染 |
| DETAIL：面板接口清单 | 缺 `/issue/state`、`/comment/update`、`/comment/delete`、`/reactions`、`/reaction` |
| DETAIL：「⋯ → 让 Agent 直接处理这条（不带审核）」 | 文案是「让 Agent 直接处理（不经审核）」 |
| README：Layout 一节 | 缺 `lib/mentions.js`、`lib/agent-activity.js`、`lib/memory-store.js`、`lib/memory-context.js`；`client.js` 仍写成「main chat panel」 |
| README、DETAIL | 没提：Agent 动态 tab 的审阅和「删除回复」、issue / PR 的关闭与重开 |
| 插件仓库里的记忆设计稿（`docs/superpowers/specs/2026-12-19-agent-context-memory-design.md`） | 状态仍写「待审阅」，代码已经落地；槽位和预算在 `6b6711e` 改过一轮 |

### 17.4 钉住的提交之后的变动（只核对了下面写到的点）
本文钉在 `2c86188`（改名 + 记忆路径回落）。截至 00:20，工作区里另一个会话还有未提交的改动（见本节末）。这一节记三件事：相对 v0.2 稿，哪些曾经的「已落后」现在已写进正文；`081ba74` 本身改了什么；钉住之后还在动的是什么。

**v0.2 §17.4 里「已经落后」的项，本版已并入正文**
- 记忆：Mem0 层加了又撤（`87be0c0` → `fafec02`），零依赖重新成立；Markdown 镜像（`memoryFilesDir`）和 `relay_memory_search` 已写进 §7.12 和 §11（工具 6 个）。
- 读缓存：已接到路由（§8）；`WatchHub` 发现变化时先让缓存失效、再通知面板，并且把它已经拉到的快照预热进缓存（`chat-service.js` `pollThread` → `router.primeThread`），所以 2 秒轮询触发的重拉是内存命中而不是旧快照。
- 归档：已写进 §2.2、§7.2、§7.4；「关闭 Issue / PR」改为只在 `GET /repo` 报告可写时出现。
- 起草回复：入参修复（`0d0a992`）、临时起草对话（`07ad5a9`）、白屏修复（`560e73c`）。
- 任务上下文：普通 issue 上空区不显示，频道上总是显示（§9.9）。
- 打包：`cordis.patch.yml` 并入了 DSH 原生会话搜索（§14）。
- 接口：`GET /repo` 已列入 §13。

**`081ba74`（改名）和 `2c86188`（记忆路径回落）改了什么**
| 层 | 旧 | 新 |
|---|---|---|
| 包名 | `@local/dsh-github-chat` | `@local/dsh-relay` |
| 面板 / 按钮 / 引导 | 仓库聊天 | 接力 |
| 工具 | `gh_chat_*` / `gh_memory_*` | `relay_*` / `relay_memory_*` |
| 命令 | `/gh-inbox` `/gh-accept` `/gh-dismiss` | `/relay-inbox` `/relay-accept` `/relay-dismiss` |
| HTTP | `/api/github-chat/*` | `/api/relay/*` |
| Cordis service | `githubChat` | `relay` |
| tab kind | `github-chat` / `github-branches` / `github-members` | `relay` / `relay-branches` / `relay-members` |
| CSS 前缀 | `ghc-` | `rl-` |
| localStorage | `dsh-github-chat/*` | `dsh-relay/*`，首次加载迁移（§7.4） |
| 记忆文件 | `~/.dsh/github-chat/memory.json` | `~/.dsh/relay/memory.json`；`2c86188` 加了回落：新路径存在用新，否则旧路径存在用旧，否则用新（`pickMemoryPath`）。只回落、不搬文件 |

没有加旧名别名：Agent 的 preset 或 prompt 里若写了 `gh_chat_read`，改名后调不到。改名前 grep 过 profile，没有这种引用。

**钉住之后还在动的（未提交，另一个会话）**
- 首次运行的设置向导（`SetupWizard`、`POST /setup/token`、`POST /setup/repo`、`GET /setup/status`）：令牌进凭据存储，仓库追加进 `config.repos`。
- 消息悬停菜单去掉「引用」，改成回复横幅上的「引用原文」开关。
- `verify-message-row-runtime` 的 day-pill 断言在 `081ba74` 上就是红的（不是改名引起的）。

**待办（本版范围外，记在这里免得丢）**
- ~~目录 `dsh-github-chat` → `dsh-relay`~~ → **已完成**（2026-12-20）：目录改名为 `dsh-relay`，profile 的 `node_modules/@local/dsh-relay` symlink 已重指向；`@local/dsh-relay` 解析正常。

## 18. 与 v0.1 的差异

| v0.1 写的 | 现在 |
|---|---|
| 只支持 GitHub | GitHub + Gitee，仓库引用带 provider 前缀 |
| 频道只在 `chatRepo` 一个仓库里 | 任何仓库都能当频道工作区；频道跟着当前项目的仓库走，`chatRepo` 只是兜底 |
| 不做 Markdown 渲染 | 渲染一个 Markdown 子集 |
| 评论按纯文本显示 | Slack 式消息行：头像、分组、日期标签、表情回应、话题回复、编辑 / 删除 |
| `mention` 进收件箱 | `mention` 先路由：只有带 Agent 指令的才可能到 Agent，其余直接丢弃；另有面板自提及唤醒 |
| 唤醒后「用户要求才回复」 | `mention` 和手动唤醒会要求 Agent 读线程并回复 |
| 三个 slot | 五个右侧栏 tab + 标题栏按钮；多了成员、Agent 动态、记忆 |
| 分支只读 | 不变；issue / PR 可以关闭 / 重开（需写权限）；频道和 issue 都能本地归档（§7.2） |
| 仓库下拉在顶栏 | 顶栏的工作区下拉（按 provider 分组），圆点表示锚点 / 偏离 |
| 叫 GitHub Chat / 仓库聊天 | 叫接力（dsh-relay）；工具、命令、API、service、CSS 前缀、localStorage 键全部随包名改（§17.4） |
| `watchSeconds` 表里写默认 4 s | 默认 2 s |
| 没有记忆 | 四层固定槽位的本机记忆，摘要注入唤醒消息（§7.12） |
| 每次读都打上游 | 读缓存，默认 30 秒（§8；按钉住的提交运行时还没接上） |
| 75 个测试，8 个套件 | 17 个脚本；其中 12 个测试文件不依赖 DSH，共 173 个用例 |
| 没有视觉规范 | Soft Wave（DESIGN.md），中途经过一版 Dispatch Ledger |

## 19. 方案取舍（记录）

表里每条都是代码里已经落地的选择。「依据」一栏说明理由的出处；标「推断」的是整理者根据代码和提交信息补的。

| 选择 | 另一条路 | 取舍 | 依据 |
|---|---|---|---|
| 数据、权限、身份、持久化全放在仓库托管平台 | 自建中继 + 数据库 | 自建的每一层都是重复建设，也是新的攻击面 | v0.1 决策记录 |
| 轮询 + SSE | webhook | webhook 要公网 HTTPS 入口和验签，大多数开发者本机没有；轮询今天就能用，代价是配额 | v0.1 决策记录 |
| 令牌只在 Host | 令牌送进浏览器 | DSH web server 已有登录态；送进浏览器等于暴露给任何 XSS | v0.1 决策记录 |
| 默认 `inbox` 而不是 `steer` | 默认 `steer` | 仓库内容是公开可写的不可信输入，必须把人放回执行层 | v0.1 决策记录 |
| 一个 `ChatService` 服务两个调用方 | 面板和工具各写一遍 | DSH 的实践：不在 UI 和工具两条路上各维护一份逻辑 | v0.1 决策记录 |
| 复用 `agent-message` 类型 | 造新的事件类型 | 不造新日志事件类型，reader 不会拒绝 | v0.1 决策记录 |
| 右侧栏 tab | 主面板 | 面板要长期开着、和对话并排 | 提交 `bc950d9` |
| `@提及` 显式区分人和 Agent | 所有 @ 都给 Agent | 人和 Agent 共用一个账号，不区分就等于任何 @ 都能唤醒 Agent | 提交 `4264b36`、`lib/mentions.js` 注释 |
| 频道 = 带标签的 issue，跟着项目仓库走 | 一个全局聊天仓库 | 不同项目看到各自的频道；没有 remote 的 Session 才用 `chatRepo` | 提交 `f0958e8`、client.js 注释 |
| 订阅 = assignee | localStorage | 状态在服务端、跨设备、读列表零额外请求；代价是成为 assignee | README、chat-service.js 注释 |
| 话题回复 = 隐藏注释标记 | 等 provider 提供原生的评论回复 | 两家都没有这个能力；标记不依赖平台，但在网页端是平铺的 | 提交 `33228f0`、chat-service.js 注释 |
| 两家客户端对齐同一套方法面 + 引用前缀路由 | 每家一个独立面板 | 一个安装里两家并存，界面只有一套 | 提交 `a876e3b`；理由是推断 |
| 回应数一次 GraphQL | 每条评论一次 REST | REST 的 N+1 一条评论约 1.5 秒 | github.js 注释 |
| 分支取 100 个后本地排序 | GraphQL 按提交时间排序 | 实测 `orderBy` 不返回最新优先 | github.js 注释 |
| Gitee 搜索走仓库级 `q` | 全局 `/search/issues` | 全局接口要额外令牌权限，实测 403 | gitee.js 注释 |
| 令牌：凭据存储 → 环境变量 → `gh` | 写在 `cordis.patch.yml` | 配置会随 profile 同步、备份，不该放密钥 | index.js 注释、DETAIL |
| 自写正则 Markdown 渲染器 | 复用 DSH 的 Markdown 组件 | 无构建、不依赖宿主内部组件、输出 React 节点不用 `innerHTML`；代价是只支持子集 | 推断（v0.1 把复用宿主组件列为扩展） |
| Agent 代发的评论带隐藏标记 + 进程内记录 | 只靠其一 | 标记跨机器可见但可伪造；记录可信但不跨重启、只见本 Host | 提交 `919f000`；取舍是推断 |
| 本机记忆 = 四层固定槽位 + 有预算的摘要 | 自由格式的笔记 | 槽位固定，人看得懂、改得动；预算封住注入的长度；代价是只装得下几类信息 | 插件仓库里的记忆设计稿、DETAIL「Agent 记忆（本机）」；取舍是推断 |
| 记忆只存本机文件 | 存成 issue / gist | 记忆是 Agent 和这个人之间的背景，不是团队数据 | DETAIL；理由是推断 |
| 任务上下文在线程页头原地编辑 | 全部放进「记忆」tab | 任务上下文跟着线程走，频道里每条消息串各有一份 | `client.js` `ThreadContextPanel`、提交 `cd265b3` |
| 读缓存 30 秒，写和变更即失效 | 不缓存 | 每次上游调用约 0.8 秒，切 tab 和定时刷新反复请求同一批数据 | `lib/provider.js` 注释 |
| 归档（本地）与关闭（GitHub）分成两个动作 | 一个「归档」既收起又关闭 | 关闭需要 push、对所有人可见、对频道没意义；「我这边看完了」是个人偏好，在别人的只读仓库里也该能用。两者混在一起，要么只读仓库里没法整理列表，要么一整理就替所有人关了 issue | `client.js` `threadActions` 注释 |

## 20. 未来的扩展（未实现）

前五条沿用 v0.1 的清单，去掉了已经做了的 Markdown；后两条是这次整理新发现的口子。

1. GitHub webhook：秒级推送，替代 `WatchHub` 轮询；需要公网 HTTPS 入口和签名校验。
2. PR 正式评审（approve / request changes）。
3. 分支 ahead/behind 和 checkout。
4. 按仓库的 `inbound` 策略：私有仓库 `steer`、公开仓库 `inbox`。
5. 跨重启持久化收件箱与去重游标（`ctx.storageDomain`）；Agent 动态同理。
6. 频道上下文的人工编辑入口（§17.2）。
7. 手动唤醒、面板自提及、`relay_read` 带上消息串维度，和通知提及路径一致（§17.2）。
8. ~~目录 `dsh-github-chat` → `dsh-relay` 和 profile 重装~~ —— ✅ 已完成（2026-12-20）。

## 21. 对齐工作的范围与做法

这一节回答「拿到本文之后做什么」，给实现计划当地界。

**做的**
- 修 §17.1 的三个缺陷和 §17.2 里标【修】的项，按**意图行为**实现，不照抄现在的错误行为；每一处补一个断言意图行为的测试。
- 把 README、DETAIL 按 §17.3 改到与本文一致。

**不做的**
- 不新增功能：§20 不在内；标【记】的问题只记录。
- 不重写面板，不动记忆、读缓存这两块正在被另一个会话修改的代码，除非它们出现在 §17.1 或 §17.2 的【修】里。

**依据**
- 接口契约：`index.js`、`client.js` 的现有代码和 DSH `0.3.0-rc.2` 运行时（§4），实现时可以直接读运行时的类型定义。
- 视觉与文案：仓库里的 `DESIGN.md`、`PRODUCT.md`（§9.10），实现时可以直接读。
- 行为：本文；本文没写到的，以代码为准并补回本文。

**验证**
- 现有测试套件：mock 服务，不需要真实令牌。`inbox-sessions`、`plugin-entry` 两个脚本要在 DSH 的 shell 里跑（需要 `DSH_NODE_EXECUTABLE`、`DSH_INSTALL_DIR`）。
- 真实 GitHub / Gitee 上的冒烟需要令牌和测试仓库，尚未安排；要做的话由你提供。

**和另一个会话的关系**
- 在独立的 git worktree / 分支上做，从钉住的提交切出来，不碰它的工作目录；合并回去的时机由你定。
- 只要它还在提交，「现状」就一直在变。对齐开始之前，先让它停在一个提交上，或者由你指定一个提交，再把本文重新钉上去。
