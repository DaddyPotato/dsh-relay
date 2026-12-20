# 接力（dsh-relay）四个扩展的设计

**日期**：2026-12-20
**状态**：待批准。批准之前不写产品代码。
**代码基线**：`结对编程/dsh-relay/` 的提交 `081ba74`（第 75 个提交，00:16，「rename: dsh-github-chat → dsh-relay」）。目录名还叫 `dsh-github-chat`，包名已经是 `@local/dsh-relay`；下文一律用新名字：工具 `relay_*`，命令 `/relay-inbox`、`/relay-accept`、`/relay-dismiss`，接口在 `/api/relay` 下，本机文件在 `~/.dsh/relay/`。
**运行环境**：DeepSeek Harness。插件声明的是 `^0.3.0-rc.2`；这台机器上装的应用里，各包的版本是 `0.3.0-rc.4`。
**来源**：下面对现状的描述都读自 `081ba74` 的代码；Gitee 接口读自官方 OpenAPI 文档（v5.4.93，2026-12-20 取）；DSH 的存储和会话标题读自应用包里自带说明。标「推断」「未验证」的是整理者的判断。

## 1. 意图

你从五个方向里选了前四个，让我做。每个要解决的问题：

1. **把 Agent 叫到对的 Session 里。** 现在「让 Agent 直接处理」和自己发的 `@我 🤖` 都投给「默认 Session」，不是你正开着的这个。
2. **配额水位和自动降频。** 盯着一个线程是每 2 秒约 2 个请求，Gitee 上每次都计配额；撞上限额后发评论会失败，而现在没有任何提示和保护。
3. **重启后东西还在。** 收件箱、通知去重、Agent 动态都只在内存里，DSH 一重启就清空，同一批未读通知还会再来一遍。
4. **Gitee 也能收到 `@你 🤖`。** 通知轮询只对 GitHub 做了，Gitee 上别人 @ 你的 Agent 不会进收件箱。

做法是我提的，你选的是方向，所以第 4–7 节里的选择都算我的决定，集中列在 §10。

四个改动都沿用现有的原则：令牌只在 Host；仓库里的内容默认进收件箱，进模型要有人下的命令；client 无构建；运行时零第三方依赖；界面中文，视觉按 `DESIGN.md`。

## 2. 现状里和这四件事有关的事实

**唤醒**（`index.js`）。`deliverEvent(ev)` 取 `registry.defaultSessionId()`——最近注册或最近被投递的 Session。面板知道自己在哪个 Session 旁边（`client.js` 里用 `props.sessionId` 去查项目仓库），但 `POST /wake` 和 `POST /comment` 的请求体只有 `{repo, number}`。`/relay-accept` 把通知投给输命令的那个 Session（`acceptInto`），这条路不记入 Agent 动态；面板里「直接处理」走的 `deliverTo` 会记。唤醒成功后界面写的是「已交给当前 Session 的 Agent」，而实际去的是默认 Session。

**配额**。两个客户端拿到响应后只看状态码和 ETag，没有读限额相关的头。轮询都是固定的 `setInterval`：`WatchHub` 2 秒、列表 5 秒、线程 7 秒、收件箱徽标 12 秒、Agent 动态 6 秒、分支 30 秒、通知 15 秒。读缓存（`ProviderRouter` 里的 `ReadCache`）的寿命固定 30 秒。

**重启**。`Inbox`（条目和序号）、`AgentActivity`（条目和编号）、`Watcher` 的去重集合和 ETag 都是内存里的。`inbox.js` 的注释写明这是有意的：重启丢掉，GitHub 上未读还在。实际后果是同一批未读会重新进来一遍，序号也变了。

**Gitee 通知**。`GiteeClient.notifications()` 是个桩，永远返回「没有变化」。`Watcher` 只认 GitHub 的通知格式。提及路由取登录名用的是 `state.viewer?.login || state.viewers?.github?.login`，也就是默认 provider 或 GitHub 的登录名。

Gitee OpenAPI v5 有通知接口：`GET /v5/notifications/threads`，参数 `unread`、`type`（`all` / `event` / `referer`，`referer` 就是 @ 通知）、`since`、`before`、`page`、`per_page`（最大 100）。返回 `{ total_count, list: [...] }`，每条有 `id`、`content`、`type`、`unread`、`updated_at`、`html_url`、`actor.login`、`repository.full_name`、`subject { title, url, latest_comment_url, type }`。**没有 `reason` 字段**，这是和 GitHub 最大的不同。

**一条更正**。我在对齐稿 §17.4 里留过一条「没验证的线索」，说读缓存默认打开后可能拿到旧快照。在 `081ba74` 上不是问题：`ChatService.pollThread` 在轮询拿到新数据时会直接把它填进缓存（`primeThread`），面板随后的重拉是内存命中。

**测试**。12 个测试文件可以用普通 node 跑；`inbox-sessions`、`plugin-entry` 和两个校验脚本（`verify-message-row-runtime`、`verify-popovers`）需要 DSH 运行时。基线上 `client.test.mjs` 有 1 个失败（`replyBody ⇄ parseReplyMarker round-trip`），属于另一个会话正在改的那部分，不算这四件事的回归。

**DSH 自带的存储**。应用里有 `@deepseek-ai/dsh-storage`、`dsh-storage-json`、`dsh-storage-domain`，插件可以通过 `ctx.storageDomain.open(defineDomain(...))` 得到一张持久化的键值表，每次写入落盘后才返回。用它要满足三个条件：组合里挂了存储枢纽和一个后端、插件声明这些包为依赖、记录 schema 用 DSH 的写法。本插件自己的记忆文件没有走这条路，用的是 `node:fs` 写本机 JSON。

## 3. 怎么干活

- **在哪做**：从 `081ba74` 切一个分支，放在独立的 git worktree 里，不碰另一个会话的工作目录。合并回去的时机由你定。
- **和另一个会话的关系**：它还在改 `index.js`、`lib/http-api.js`、`client.js`、`lib/chat-service.js`（未提交的是一个配置向导和回复开头 @ 的处理）。这四件事的接线会碰到前三个文件，所以每处改动都尽量小而集中；合并前先变基到它的新提交上。
- **顺序**：持久化 → 唤醒路由 → 配额 → Gitee 通知。唤醒路由要用的「哪条线程在哪个 Session 处理过」也存在持久化的文件里，所以它排第二。
- **每个功能的做法一样**：先写新模块和它的单元测试（都能用普通 node 跑），再接到现有文件上。

## 4. 扩展一：重启后东西还在

### 目标
DSH 重启之后，收件箱里待处理的通知、它们的序号、Agent 动态、通知去重都和重启前一样。

### 非目标
不跨设备同步。不改「通知进收件箱要人放行」这条规则。不迁移旧数据（以前没有）。

### 做法
新模块 `lib/state-store.js`，一个很小的键值文件仓库：

- 文件默认 `~/.dsh/relay/state.json`，配置项 `stateFile` 可改。权限 0600，目录 0700。
- 内容是 `{ version: 1, savedAt, inbox, activity, watchers, ledger }`。
- `load()`：文件不存在就从空开始；JSON 坏了，把原文件挪成 `.corrupt-<时间戳>`，从空开始；版本号比程序认识的新，这一次运行不写文件（只读），并记一条警告，避免覆盖将来的数据。
- `set(key, value)` 只改内存并标脏；真正写盘延迟 300 毫秒合并，先写临时文件再改名，写入排队串行。写失败只记一次警告，内存照常可用，下一次变更再试。
- 插件卸载时 `flush()`。

四个现有的类各加一对方法，把各自的状态交出来、接回去：

| 类 | 存什么 | 恢复时 |
|---|---|---|
| `Inbox` | `nextSeq` 和全部条目 | 丢掉 `receivedAt` 超过 7 天的条目 |
| `AgentActivity` | `nextId` 和全部条目 | 丢掉超过 30 天的条目 |
| `Watcher` | 每家 provider 的 `etag` 和去重键集合 | 原样接回，所以同一条未读不会再触发 |
| `ThreadLedger`（§5） | 每条线程上次在哪个 Session 处理 | 原样接回 |

接线都在 `index.js`：启动时先 `load()`，把各份状态交给对应的类；这些类的 `onChange`（`Inbox`、`AgentActivity` 已有，`Watcher` 新加一个）里调 `state.set(...)`。配置项 `persistState`（默认 `true`）关掉后，行为和现在完全一样。

**过期什么时候清**：恢复时清一次，之后每次收件箱或 Agent 动态有变化时顺手再清（`push` / `record` 里丢掉过期的条目），不另设定时器。所以「7 天后自动清掉」在不重启的情况下也成立。

**去重键不会无限长**：`Watcher` 现在就有一条上限——集合超过 4000 条时丢掉最早进入的 1000 条。持久化后照旧，恢复时原样接回。四份状态加起来最多几百 KB。

**前提：一个 DSH 主目录只有一个 Host。** 这是 DSH 自己的约定（它的「会话续跑」说明里写着「每个主目录一个 Host」）。所以 `state.json` 只有一个写入者，不需要文件锁；现有的记忆文件也是这个前提。

### 考虑过的其他做法
- **DSH 自带的 `ctx.storageDomain`**：是 DSH 的正路，数据跟着 DSH 的存储配置走。没有选它，因为要多声明三个运行时依赖、记录格式要按它的 schema 写、本机没有运行时就测不了，而且应用里的版本（rc.4）和插件声明的（rc.2）不一致。等插件整体迁到 DSH 存储时，这份状态可以一起迁。
- **每样东西各写一个文件**：和记忆文件一样。三份小状态分三个文件、三套读写，不如合成一个。

### 边界
- 文件里有线程标题、仓库名，Agent 动态里还有评论正文。只在本机，不随 profile 同步。
- 收件箱里的条目如果在 GitHub / Gitee 网页上已经被读掉，仍然会留在收件箱里，直到你处理它或 7 天后自动清掉。现在的行为是重启就没了，所以这不算变差。

### 测试
`test/state-store.test.mjs`：读写往返、延迟合并、坏文件挪开、新版本只读、写失败不崩。`test/persistence.test.mjs`：三份状态存下来再恢复；重启后同一条通知不再触发、序号接着往下排、过期条目被清掉。

## 5. 扩展二：把 Agent 叫到对的 Session 里

### 目标
你在哪个 Session 旁边点「让 Agent 直接处理」，Agent 就在那个 Session 里被叫醒；并且能看出一条线程上次是在哪个 Session 处理的，可以选择回到那里。

### 非目标
不做 Session 选择器。不改 `/relay-accept` 的去向（它本来就是你输命令的那个 Session）。不自动把 DSH 的界面切到目标 Session。

### 做法
**记一张表**。新模块 `lib/thread-ledger.js`：键是「仓库 + 编号」，值是 `{ sessionId, label, at, wakes, lastReason }`。最多 500 条，满了丢最久没用的。每次成功投递（面板唤醒、自己 @ 自己的 Agent、通知放行、`steer` 模式的直接投递）都记一笔。

**定去向**。面板发来的唤醒带 `target`，两个值：

- `current`（默认）：面板所在的 Session（请求里带 `sessionId`）。这个 Session 已经不在了，或者面板没有 Session，就用默认 Session。
- `last`：这条线程上次处理的 Session。那个 Session 已经关了，就退回 `current` 的规则，并在响应里说明退回了。

`steer` 模式下（通知直接投递，不经收件箱）的去向：这条线程上次处理的 Session，没有就默认 Session。理由是接着上一次处理它的那个 Agent 更有上下文。

**给 Session 起个能认出来的名字**。`label` 依次取：DSH 的会话标题服务给出的标题（`ctx.get('sessionTitle')` 存在时）→ 工作目录的最后一级名字 → 注册表里的短名。最长 40 个字。

**Session 的编号，以及「还开着」怎么判断**。注册表（`lib/sessions.js`）记着全部顶层 Session：`agent/created` 时登记，`agent/disposed` 时摘掉，插件启动时把已经开着的都接进来。「还开着」就是「还在注册表里」。DSH 把会话按编号持久化，重新打开同一个会话用的还是同一个编号（读自 DSH 的说明，没有在运行的 DSH 里实测）。所以重启之后，你重新打开上次处理那条线程的会话，「回到上次」就又能用了；没打开之前，页头的记录还在，菜单项不出现，`target: last` 退回当前 Session。就算实测发现编号会变，设计也正好退到这一步，不用改。

**顺手修一处不一致**：`acceptInto` 现在自己拼消息，不记 Agent 动态。改成和 `deliverTo` 走同一段代码，通知放行也会出现在 Agent 动态里。

**接口**：

| 方法 | 路径 | 变化 |
|---|---|---|
| POST | `/wake` | 请求体多 `sessionId?`、`target?`（`current` / `last`）。响应多 `sessionId`、`sessionLabel`、`source`（`requested` / `last` / `default`）、`fellBack?` |
| POST | `/comment` | 请求体多 `sessionId?`，自己 @ 自己的 Agent 时按 `current` 的规则投递；响应里的 `woke` 旁边多 `wokeSession: { sessionId, label }` |
| GET | `/thread/handled?repo=&number=` | 新增。`{ handled: null }` 或 `{ handled: { sessionId, label, at, wakes, live } }`，`live` 表示那个 Session 现在还开着 |

**界面**（都在聊天的线程页里）：

```
#128 · 登录后偶发白屏                          ⋯
Issue · @moyan · 12月19日
上次由「dsh-relay 修复」处理过 · 2 小时前        ← 只在有过记录时出现，灰色小字

⋯ 菜单：
  让 Agent 直接处理（不经审核）                   ← 投给当前 Session（和现在文字一样）
  在「dsh-relay 修复」里继续处理                  ← 只在「上次处理它的 Session 还开着、且不是当前这个」时出现
  关闭 Issue

点完之后的提示：
  已交给「当前对话」的 Agent                       ← 现在
  已交给「dsh-relay 修复」的 Agent                 ← 改成显示实际去的 Session
```

### 考虑过的其他做法
- **默认就回到上次的 Session**。上下文更全，但你盯着 A、Agent 却在 B 里动，正是现在这种最伤信任的错，只是换了个方向。所以默认用当前 Session，把「回到上次」做成一个明摆着的选项。
- **只让面板带上 `sessionId`，不记表**。能解决「叫错 Session」，但线程和 Session 之间的关系重启就没了，也没法回去。

### 测试
`test/thread-ledger.test.mjs`：记录、上限、恢复、去向的优先顺序、Session 已关闭时的退回。`test/http-api-wake.test.mjs`：用假的请求和响应对象测 `/wake`、`/comment`、`/thread/handled`。

## 6. 扩展三：配额水位和自动降频

### 目标
配额快用完时界面能看出来；用完之前自动少发请求，用完之后等它恢复，不要一直撞。

### 非目标
不排队、不重试用户的操作（发评论失败照旧报错）。Gitee 不做主动预算（它没有文档化的限额头，见下）。配额状态不跨重启保存（下一个响应就带回来了）。

### 做法
新模块 `lib/quota.js`，`QuotaMonitor`，每家 provider 一份状态：

- **GitHub**：读每个响应上的 `x-ratelimit-limit`、`x-ratelimit-remaining`、`x-ratelimit-reset`、`x-ratelimit-resource`。REST 和 GraphQL 是两个独立的额度，按 `resource` 分开记。
- **403 / 429**：带 `retry-after` 就停到那个时间；不带就停 60 秒。
- **Gitee**：文档里没有限额头，所以只做被动的那一半——403 / 429 时停一下。这是推断，验证时顺手看一眼真实响应有没有 `x-ratelimit-*` 一类的头，有就加上。

三个档位：

| 档位 | 条件 | 轮询间隔 | 读缓存寿命 |
|---|---|---|---|
| 正常 | — | ×1 | ×1 |
| 偏低 | 剩余不到 15%，或不到 100 次 | ×3 | ×3 |
| 用完 | 剩余为 0，或处在 403 / 429 的停顿里 | 暂停到恢复时间 | ×10 |

接在三处：

1. **两个客户端**：`GitHubClient` 和 `GiteeClient` 构造时多一个可选的 `onResponse({ status, headers, resource })`，在拿到响应后调一下。Host 把它接到 `QuotaMonitor` 上。
2. **`WatchHub` 和 `Watcher`**：把固定的 `setInterval` 换成「跑完再按当前间隔约下一次」。间隔 = 基础间隔 × 该 provider 的系数；「用完」档就约到恢复时间。构造时多一个可选的 `factor(repo)` 回调，不传就是 1，原来的测试不受影响。
3. **`ReadCache`**：条目写入时的寿命 = 配置的秒数 × 该 provider 当时的系数。写入和轮询发现变化时的失效逻辑不变。

面板自己的那几个定时器不动。它们打的是 Host，Host 从缓存里回；降频期间缓存活得久一点，面板看到的数据就旧一点。这样不用去改 `client.js` 里七处定时器——那个文件另一个会话正在大改。

**接口**：`GET /quota` → `{ backoff: boolean, factor: { github, gitee }, providers: { github: {…} | null, gitee: {…} | null } }，每家是 `{ level, resource, limit, remaining, resetAt, blockedUntil, source }`。

**界面**：聊天 tab 的页头右侧一个小指示，每 60 秒看一次 `/quota`，任何一个请求失败后立刻再看一次。正常时什么都不显示。

```
偏低：  GitHub 配额剩 12%
用完：  GitHub 配额已用完 · 13:05 恢复，刷新已放慢      ← 警示色
```

配置项 `quotaBackoff`（默认 `true`）。关掉后仍然读限额头、仍然显示指示，只是系数恒为 1。

### 考虑过的其他做法
- **只显示，不降频**。改动最小，但解决不了「开着一下午频道把配额用光」。
- **面板的定时器也一起放慢**。Host 和面板两边都要改，面板那边的改动落在另一个会话正在重写的文件里；而且面板打 Host 不花配额，慢下来没有收益。

### 测试
`test/quota.test.mjs`：头的解析、三档的判定、`retry-after`、到点恢复、关掉开关。`test/read-cache.test.mjs`、`test/watch-hub.test.mjs`、`test/watcher.test.mjs` 各加几条：系数改变后的间隔和寿命。`/quota` 路由。

## 7. 扩展四：Gitee 也能收到 `@你 🤖`

### 目标
Gitee 上有人写 `@你 🤖`，和 GitHub 上一样进收件箱（或按 `inbound` 配置直接投递）。

### 非目标
Gitee 的评审请求、指派、团队提及不进收件箱——Gitee 的通知没有 `reason`，分不出来。不做「标为已读」。

### 做法
- **`GiteeClient.notifications()`**：从桩变成真实现。`GET /notifications/threads`，带 `type=referer`（只要 @ 通知）和 `unread=true`（只要未读），`per_page=100`。返回 `{ notModified: false, etag: null, items: list }`。
- **`toGiteeNotifyEvent(n)`**（放在 `lib/watcher.js` 里，和 `toNotifyEvent` 并排）：把 Gitee 的一条通知变成现有的事件格式。`repo` 是带前缀的 `gitee:owner/name`；`reason` 固定是 `mention`；`number` 从 `subject.url` 里取，取不到再试 `subject.latest_comment_url` 和 `html_url`，编号按字符串处理（Gitee 可能是 `I9ABCD` 这样的）；`type` 看 `subject.type` 和链接里有没有 `pulls`；`url` 用 `html_url`；去重键是 `id:updated_at`。
- **`Watcher`** 多一个可选的 `toEvent`（默认还是 `toNotifyEvent`），Gitee 的实例换成 `toGiteeNotifyEvent`。
- **`index.js`**：有 Gitee 客户端时再起一个 `Watcher`，间隔同样是 `pollSeconds`。
- **取对登录名**：提及路由里的登录名改成按事件仓库的 provider 取（`state.viewers[那一家]`）。这也顺手修掉对齐稿 §17.2 里记的那一条——默认 provider 是 gitee 时，GitHub 的提及会拿 Gitee 的登录名去匹配。

事件进了 `onEvent` 之后走的路和 GitHub 完全一样：读线程，最后一条评论必须带 Agent 指令才往下走，普通的 `@` 直接丢弃。

### 考虑过的其他做法
- **轮询 issue 列表（`since` 参数）再扫新评论**。这是我提这个方向时设想的办法。查了文档发现 Gitee 有现成的通知接口，和 GitHub 的更接近，请求也少得多。issues 列表加评论扫描要为每条有更新的线程多打一次接口，留作通知接口不好用时的退路。

### 没有验证的部分
下面的值只能用真实令牌打一次接口才能确认，文档里没有写死：

- `subject.url` 的确切格式（是不是 `/api/v5/repos/{owner}/{repo}/issues/{number}`）。
- `subject.type` 的取值（Issue 和 PR 分别是什么）。
- `type=referer` 是否如文档所说只返回 @ 通知。
- 令牌需要哪些权限。

计划是：先按文档的字段写一个固定的样例做测试，把解析写得宽容；写完之后做一次真实调用。那一步需要你的 Gitee 令牌——到时候我准备一条 `curl` 命令，你自己跑，它只打印字段名和形状，不打印令牌。

### 代价
Gitee 没有条件请求，每次轮询都是一次完整请求、都计配额。默认 15 秒一次；配额偏低时按 §6 放慢。

### 测试
`test/gitee.test.mjs` 加：`notifications()` 打的路径和参数。`test/watcher.test.mjs` 加：按文档字段写的样例能变出正确的事件；链接格式有出入时不会崩。`test/multi-provider.test.mjs` 加：按仓库取对应 provider 的登录名。

## 8. 新增的接口和配置一览

| 类别 | 新增 |
|---|---|
| HTTP | `GET /thread/handled`、`GET /quota`；`/wake`、`/comment` 多带 `sessionId` |
| 配置 | `persistState: true`、`stateFile: ''`、`quotaBackoff: true` |
| 文件 | `~/.dsh/relay/state.json` |
| 模块 | `lib/state-store.js`、`lib/thread-ledger.js`、`lib/quota.js` |

`README.md` 和 `docs/DETAIL.md` 里对应的位置同步更新。

## 9. 验证

- **单元测试**：新模块和扩展的测试都用普通 node 跑，不需要令牌。
- **接线**：`plugin-entry.test.mjs` 和 `inbox-sessions.test.mjs` 需要 DSH 运行时。运行时在这台机器的应用包里（`/Applications/DeepSeek Harness.app/Contents/Resources/app.asar`，路径 `dsh/node_modules/@deepseek-ai/*`），没有解包。计划的第一步是写一个只读的小脚本，把需要的包取到一个临时目录，设上 `DSH_NODE_EXECUTABLE` 和 `DSH_INSTALL_DIR` 跑这两个脚本。取不出来就如实说明，靠单元测试和下面的人工检查。
- **人工检查**（合并之后，在 DSH 里）：① 在 A 对话旁对一条线程点「直接处理」，Agent 在 A 里醒来，线程页头出现「上次由「A 的标题」处理过」；② 重启 DSH，收件箱和 Agent 动态还在，同一批通知没有再来；③ 在 mock 里把限额调低，面板出现配额提示，轮询间隔变长；④ Gitee 仓库里发一条 `@我 🤖`，进了收件箱。
- **真实平台**：GitHub 的限额头要在真实接口上看一次；Gitee 通知要做 §7 说的那一次真实调用。两件事都需要你来跑。

## 10. 我的决定，以及留给建造者的

**我的决定（你可以推翻）**

1. 唤醒默认去面板所在的 Session，「回到上次的 Session」是一个单独的菜单项，不是默认。
2. `steer` 模式下通知去这条线程上次处理的 Session。
3. 通知放行（`/relay-accept`）也记入 Agent 动态。
4. 持久化用本机 JSON 文件，不用 DSH 的 `ctx.storageDomain`。
5. 收件箱条目 7 天过期，Agent 动态 30 天过期。
6. 配额三档的门槛：15% 或 100 次算偏低；系数 3 倍和 10 倍；403 / 429 没给时间就停 60 秒。
7. 面板的定时器不动，只放慢 Host 这一侧。
8. Gitee 的通知只处理 @ 通知；Gitee 的配额只做被动保护。
9. 顺序是持久化 → 唤醒路由 → 配额 → Gitee 通知。
10. 一个 DSH 主目录只有一个 Host，`state.json` 不加锁。
11. 过期条目在恢复时和每次变化时清，不另设定时器。
12. 去重键沿用现有的上限（超过 4000 条丢最早的 1000 条），不按时间修剪。

**留给建造者**

- 新模块里类和函数的名字可以按仓库现有的命名习惯调整。
- 提示区里指示器的具体样式，按 `DESIGN.md` 来。
- 「给 Session 起名字」那一步，如果 `ctx.get('sessionTitle')` 的接口和我从说明里读到的 `get(session)` 不一样，按运行时里的实际签名来；取不到就用后两个来源。
- 从应用包里取运行时的脚本放在 `test/` 下还是仓库外，由建造者定；它只读，不改应用。
