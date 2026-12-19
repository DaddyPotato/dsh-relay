# dsh-relay · 接力

> 在你的 DSH 对话旁边，把 GitHub / Gitee 的 issue 和 PR 当成 Slack 频道来聊；需要时再让 Agent 带着上下文加入。

**dsh-relay** 是一个 DSH 插件。它不新建服务器、不新建身份：仓库、issue 评论和权限仍由 GitHub / Gitee 保存，插件复用你本机的 GitHub 登录或 Gitee 令牌。右侧栏的聊天面板与主对话并排显示，回复、通知和 Agent 协作都在这里完成；**是否把一条消息交给 Agent、是否公开发送评论，始终由人决定。**

## 主要功能

- **右侧栏「接力」聊天面板**：在任意 Session 的标题栏点「接力」，或从右侧栏引导页打开。面板不占用主对话区，DSH 的聊天和输入框始终可见。
  - 仓库选择、issue / PR 列表、评论串、Markdown 输入与发送
  - 首次打开有设置向导，可检测 `gh` 登录、保存 Gitee 令牌、选择默认仓库
  - 评论支持编辑/删除、回复串（线程）、表情回应（GitHub）和 `@` 提及建议
- **频道（Slack 式）**：配置 `chatRepo` + `channelLabel` 后，聊天仓库里带该标签的 issue 就是频道——标题是频道名、正文是 topic、评论区是时间线。可新建 / 编辑 / 订阅频道，并在「频道」与「项目线程」之间切换。
- **收件箱**：右侧栏有独立的「收件箱」tab，接力面板的左栏顶部也有入口和待处理计数。里面汇总：
  - **我的跟进**：提醒、等待 PR 合并、定时询问进度、预先答复等（见下）
  - **待处理**：进入人工审核的 GitHub 通知（提及、请求 review、指派）
  - **Agent 动态**：Agent 的回复、唤醒、记忆更新记录
- **通知与人工放行**：Host 轮询 GitHub 通知；默认新通知先停进收件箱，不直接唤醒 Agent。用 `/relay-inbox` 查看，`/relay-accept <编号>` 交给当前 Session，`/relay-dismiss <编号>` 丢弃；也可以在线程的 `⋯` 菜单选择「让 Agent 直接处理（不经审核）」。把 `inbound` 设为 `steer` 可跳过收件箱（仅建议在可信环境使用）。
- **真正的 Agent 协作**：评论里 `@你的账号 🤖`（或 `:robot:`，旧写法 `/agent`）会把线程交给 Agent；普通 `@你` 是给人看的。Agent 回复带 **AGENT** 标记，并记录在「Agent 动态」。
  - **Agent 工具**：`relay_list`、`relay_read`、`relay_reply`、`relay_followup`
  - 记忆工具：`relay_memory_read`、`relay_memory_write`、`relay_memory_search`
- **本机记忆与任务上下文**：长期记忆分四层（我的工作方式 / 项目上下文 / 频道上下文 / 任务上下文）；每个线程还有「任务上下文」可直接编辑。记忆会注入唤醒提示，也可在「记忆」面板中修改、清空、查看历史并恢复；磁盘上同时维护可读的 Markdown 镜像，检索为本地关键词搜索，不需要额外模型或 embedding。
- **我的跟进**：Agent 会从**你本人**的明确承诺/依赖中登记跟进，也可以在线程收件箱里手动「新建跟进」。类型包括：
  - `remind` 定时提醒、`merge` 等待指定 PR 合并
  - `ask` 定时询问进度、`share` 预先答复
  - `decision` 决定、`claim` 认领、`handoff` 请求接手
  - 提醒和合并检查只在本机；所有公开发言（`ask` / `share` / `decision` / `claim` / `handoff`）都必须先在收件箱批准，不会替用户直接发出。
- **项目关联**：打开面板时读取当前 Session 的工作目录，解析 git remote（GitHub / Gitee，https / ssh）并预选对应仓库；`chatRepo` 只是没有项目 remote 时的兜底。手动切换只对当前 Session 生效，可一键回到当前项目。频道也跟随当前项目的仓库。
- **即时的线程更新**：当前打开的线程由共享 WatchHub 轮询（默认 2 秒）并以 SSE 推送变化，读请求带 ETag 条件请求；列表和通知周期性刷新。读缓存（默认 30 秒）会在写入和检测到变化时立即失效。
- **其他 tab**：「分支」为只读视图（分支、最近提交、对应 PR；GitHub 使用 GraphQL）；「成员」列出 collaborators 和频道参与者；「Agent 动态」查看回复、唤醒和记忆变化。
- **GitHub + Gitee 同时使用**：一个安装里可以同时连两个平台，仓库引用用前缀决定路由（见下）。

## 安装

在 DSH 中把本目录作为插件 bundle 安装：

- 应用内：**Plugins → Add plugin → 选择本目录**，启用后刷新页面；或
- 使用 `plugin_manager` 的 `install_bundle`，目标填本目录。

要求：

- 本机 GitHub 已 `gh auth login`（插件用 `gh auth token`，不需要在配置里写 token）；或
- 使用 Gitee 时，在 DSH 凭据存储或环境中提供 `GITEE_TOKEN`。

> 凭据建议放在 `~/.dsh/.credentials.yaml` 的 `refs:`（仅本机用户可读）或环境变量；**不要**写进 `cordis.patch.yml` / profile 配置。

从源码获取：

```sh
git clone https://gitee.com/example-org/dsh-relay.git
```

## 快速开始

1. 安装并启用 bundle，刷新页面。
2. 打开右侧栏的 **接力** tab（或 Session 标题栏的「接力」按钮）：
   - 首次使用会看到设置向导：检测 GitHub 登录，或填写 Gitee 私人令牌，并选择默认仓库。
   - 没填仓库也可以，之后在面板左上角选择 / 输入 `owner/name`。
3. 在面板左栏选择频道或 Issue / PR，查看评论、回复、@ 人。
4. 想让 Agent 处理：在评论中 `@你的账号 🤖`，或把通知 `/relay-accept` 放行，或在收件箱中批准跟进。
5. Agent 的回复会回到线程并带 **AGENT** 徽标，同时在「Agent 动态」里留痕。

## 配置

```yaml
- id: relay
  name: '@local/dsh-relay'
  config:
    repos: []                 # 默认仓库；可混排 owner/name、github:owner/name、gitee:owner/name
    pollSeconds: 15           # 轮询 GitHub 通知的间隔
    watchSeconds: 2           # 当前打开线程的轮询间隔（SSE）
    cacheSeconds: 30          # Host 读缓存 TTL（0 关闭）
    chatRepo: ''              # 无项目 remote 时频道使用的兜底仓库
    channelLabel: channel     # 标记频道 issue 的标签
    inbound: inbox            # inbox（人工放行，默认）| steer（直接投递）
    provider: github          # 未带前缀的仓库默认走 github 还是 gitee
    apiBase: ''               # 默认 provider 的 API 地址（可指向 GitHub Enterprise / mock）
    # 以下留空即可：
    # token / giteeToken     # 不建议写死；用凭据存储或环境变量
    httpApi: true             # 注册插件 JSON API
    memoryFile: ''            # 本机记忆文件，默认 ~/.dsh/relay/memory.json
    memoryFilesDir: ''        # Markdown 镜像目录，默认 ~/.dsh/relay/memory
    followupFile: ''          # 跟进记录文件
    followupProjects: []      # [{ name: '项目名', repos: ['gitee:owner/repo'] }]
```

### 同时使用 GitHub 和 Gitee

仓库引用决定 provider：

```yaml
provider: github
repos:
  - octocat/hello-world             # 默认 provider
  - gitee:example-org/project           # 显式走 Gitee
  - github:octocat/team-chat        # 显式走 GitHub
```

- GitHub 凭据：`gh auth token`（或配置 `token`）
- Gitee 凭据：`gitee:` 前缀 / `provider: gitee`；令牌放在凭据存储 `refs.GITEE_TOKEN` 或环境变量 `GITEE_TOKEN`
- 面板仓库下拉会列出两边仓库，当前仓库按所属 provider 使用对应登录身份；不同项目的频道按各自的仓库隔离。

### Gitee 适配范围

这些功能在 GitHub 和 Gitee 上可用：线程查看、评论、频道、新建/编辑 issue、成员、搜索、新建跟进与记忆等。当前 Gitee 限制：

- 通知轮询 watcher 在 Gitee 下关闭：`/relay-inbox` 的 @ 通知只对 GitHub 生效（面板本身仍可正常聊天与回复）
- 不支持表情回应（Gitee 适配未实现）
- 分支视图只有分支名 / 短 SHA（无 GraphQL 的最近提交详情、默认分支标记）
- 搜索走仓库级 issue 搜索
- issue 编号按字符串处理（如 `I9ABCD`）；状态 `progressing` / `rejected` 按原样显示

## Agent 工具速查

| 工具 | 用途 |
|---|---|
| `relay_list` | 列出配置仓库的 issue / PR 线程（最新活动优先） |
| `relay_read` | 读取一条线程的正文、全部评论及对应记忆摘要 |
| `relay_reply` | 在当前线程以 Agent 身份回复（带 AGENT 标记） |
| `relay_followup` | 添加或列出「我的跟进」；提醒/合并检查为本机，公开发言需收件箱批准 |
| `relay_memory_read` | 读取本机记忆（个人 / 项目 / 频道 / 线程） |
| `relay_memory_write` | 写入一个固定记忆槽位（带修订历史与 Markdown 镜像） |
| `relay_memory_search` | 本地关键词搜索记忆（无 embedding） |

## 开发与测试

```sh
bash test/run.sh
```

测试使用运行中的 DSH Electron 作为 Node（`DSH_NODE_EXECUTABLE`）和 DSH 的运行时 resolve hook；本地 mock 服务模拟 GitHub/Gitee 接口，**不需要真实 token**。

## 目录结构

```
index.js             Host 插件：配置、Agent 工具、命令、收件箱、followups、/api 路由
client.js            Browser 插件：右侧栏面板、收件箱、记忆、分支/成员/动态等界面
lib/github.js        GitHub REST / GraphQL 子集
lib/gitee.js         Gitee OpenAPI v5 适配器
lib/provider.js      仓库 provider 路由（github: / gitee:）
lib/chat-service.js  面板与 Agent 工具共用的业务逻辑
lib/http-api.js      注册在 DSH Web Server 上的插件 JSON API
lib/project.js       Session cwd → git remote → 仓库识别
lib/watcher.js       通知轮询与去重
lib/watch-hub.js     当前线程轮询（SSE）
lib/inbox.js         等待人工放行的通知
lib/followups.js     跟进记录
lib/personal-agent.js 从本人承诺识别并登记跟进
lib/memory-store.js / lib/memory-context.js  本机记忆存储与提示词摘要
lib/sessions.js      可投递的 DSH Session
docs/DETAIL.md       更详细的使用、配置与限制说明
```

## 说明

- 曾用名 `dsh-github-chat`；旧 localStorage 前缀和旧记忆目录在首次加载时会自动迁移。
- Gitee 仓库：<https://gitee.com/example-org/dsh-relay>
- 更多实现细节、接口说明与已知限制见 [docs/DETAIL.md](docs/DETAIL.md)。
