# Agent 上下文与记忆槽设计

- 日期：2026-12-19
- 状态：已实现并补强（第一版落地；槽位和预算在 `6b6711e` 改过一轮；Markdown 镜像与 `relay_memory_search` 在 `fafec02` 之后加入；2026-12-21 增加回复后的记忆检查点、频道/线程上下文过期与 `baseUpdatedAt` 并发保护）
- 范围：relay 插件的本地 Agent 记忆子系统（第一版）
- 相关文档：`PRODUCT.md`、`DESIGN.md`、`docs/DETAIL.md`

## 1. 背景与问题

现在 Agent 被 @ / 手动唤醒时，只会收到 issue 标题、链接和一句「用 `relay_read` 读线程再回复」。它必须每次重读整条线程，而且：

- DSH Session 的对话上下文，与 GitHub/Gitee 上的频道/线程之间没有共享的持久记忆；
- 换 Session、重启、换一条线程后，Agent 不记得工作区的约定、频道里定过什么、上次聊到哪；
- 人类能看到的「上下文」只能靠翻历史评论，无法沉淀成可审阅的笔记。

本设计引入一个本地的「记忆槽」层，让 Agent 在被唤醒时自动获得分层摘要，并可以把线程进展沉淀成长期上下文。

## 2. 目标与非目标

### 目标

1. Agent 被唤醒时自动获得相关的持续上下文，而不是从零开始。
2. 长期记忆收拢为两块：**我的工作方式** 与 **项目上下文**（设计风格与思路、需求与边界、约定、关键决策）；频道/线程是临时**任务上下文**，不是并列的记忆文档。
3. 记忆保存在本机（Host 侧），不写入 GitHub/Gitee。
4. Agent 可以自动读写四层；人可以查看、编辑、清空、查看修订历史并恢复。
5. 上下文注入有字符预算，控制 token 占用并明确截断。
6. 存储、拼装逻辑可独立测试；以后加共享/远端存储时不改槽位模型。

### 非目标（第一版不做）

- 团队共享、跨机器同步或写入仓库文件。
- 向量检索、RAG、对历史消息自动生成摘要。
- 跨仓库/跨用户的全局知识库；记忆范围仅限当前 provider 下的个人、仓库、频道、线程。
- 记忆继承或跨频道自动传播；Agent 只能显式写对应 scope。
- 审计日志持久化、复杂权限与多人并发冲突合并（单人本机为假设）。
- 自动对 Agent 的回复调用额外 LLM 生成记忆；记忆写入完全由 Agent 调用工具完成。

## 3. 需求决策（已确认）

| 维度 | 决策 |
|---|---|
| 主要目标 | 让 Agent 有持续上下文 |
| 层级 | 长期记忆：我的工作方式 / 项目上下文；任务上下文：频道上下文 / 任务上下文 |
| 存储 | 先做本机持久化，不做仓库共享 |
| 写入方 | Agent 自动写 + 人可编辑；Agent 可自由写四层 |
| 槽位形状 | 固定槽位 + 每槽自由 Markdown |
| 注入方式 | 唤醒时自动注入分层摘要；细节用工具读全文 |

## 4. 架构总览

新增 Host 侧「记忆子系统」，由三个可独立测试的部件组成：

1. **MemoryStore**（`lib/memory-store.js`）
   - 管理 scope key → 槽位内容。
   - 负责固定槽位校验、字符上限、修订记录、原子持久化。
2. **MemoryContext**（`lib/memory-context.js`）
   - 根据 repo / number / rootCommentId 解析作用域（长期块 + 任务上下文）。
   - 把槽位渲染成带标题、预算和截断标记的摘要文本（digest）。
3. **面板与工具适配层**
   - Agent 工具：`relay_memory_read`、`relay_memory_write`。
   - 唤醒注入：`index.js` 的 `eventText` 追加 digest，并提示 Agent 处理完后更新记忆。
   - `relay_read` 输出附带同一 digest（字符串字段 `memory`）。
   - HTTP API 供「记忆」面板读写与恢复历史。
   - 写入记录同步进 `AgentActivity`（新增 `memory` kind），显示在「Agent 动态」。

不改现有 ChatService 的评论/线程模型；MemoryStore 是插件 Host 内的新依赖。

## 5. Scope 与槽位定义

scope key 由 provider 前缀 + repo + 可选编号构成；provider 缺省时使用默认 provider（与 `ProviderRouter` / `repoProvider` 一致）。

| 类型 | 名称 | scope key | 固定槽位（slot key → 显示名） |
|---|---|---|---|
| 长期记忆 | 我的工作方式 | `personal:<provider>:<login>` | `reply_style` → 回复风格；`collab_rules` → 协作规则；`common_background` → 常用背景 |
| 长期记忆 | 项目上下文 | `workspace:<provider>:<owner>/<repo>` | `design_style` → 设计风格与思路；`requirements` → 需求与边界；`conventions` → 约定；`decisions` → 关键决策 |
| 任务上下文 | 频道上下文 | `channel:<provider>:<owner>/<repo>#<number>` | `purpose` → 频道职责；`standing_context` → 常驻背景；`decisions` → 已定决议 |
| 任务上下文 | 任务上下文 | `thread:<provider>:<owner>/<repo>#<number>`；频道消息串再加 `/<rootCommentId>` | `goal` → 目标；`status` → 当前状态；`open_questions` → 未决问题；`next_steps` → 下一步 |

长期记忆就是「这个项目怎么做事」：设计风格与思路、需求与边界、约定、关键决策；个人层是跨仓库的工作方式。频道/线程只保存当前任务状态，会过期，不作为长期记忆页面里的并列分类。

规则：

- `personal`：按当前登录者（provider + login）唯一，跨仓库；`login` 来自 `state.viewer` / `state.viewers`。
- `workspace`：每个仓库一份；旧的 `background` 槽在加载时迁移到 `requirements`。
- `channel`：每个频道 issue 一份（频道本身是一个带 `channel` 标签的 issue）。
- `thread`：
  - 普通 Issue/PR：key 就是 `thread:<provider>:<repo>#<number>`。
  - 频道里的消息串：key 为 `thread:<provider>:<repo>#<number>/<rootCommentId>`；`rootCommentId` 是从被唤醒/被回复消息沿 `replyTo` 链向上的根评论 id（与面板的线程分组算法一致）。
  - 在频道里只唤醒整个频道、没有具体根评论时，只使用 `channel` scope，不使用线程 scope。
- 解析 scope 时若缺必填参数（如 `channel`/`thread` 缺 `number`）应返回错误，不自动降级到上层。
- `slot` 名称必须是所在 scope 的固定槽位之一；未知 scope / slot 报错。

每个槽位的存储内容为自由 Markdown 字符串；空字符串等价于未填写。写入前 `trim()` 判断为空时删除该槽位值（保留一条修订记录）。

## 6. 数据模型与持久化

### 6.1 存储文件

Host 侧本地 JSON 文件，默认路径：

```
~/.dsh/relay/memory.json
```

- 可通过插件配置项 `memoryFile` 覆盖（用于测试与多 profile 隔离；测试必须注入临时路径，不写用户 home）。
- 父目录不存在时递归创建，目录与文件权限尽量设为 `0700 / 0600`。
- 写入采用「写临时文件 → rename」的原子替换，避免进程中断产生半截 JSON。
- 所有写入由 MemoryStore 内部串行队列处理，防止并发覆盖。

### 6.2 JSON 结构（version 1）

```json
{
  "version": 1,
  "scopes": {
    "<scopeKey>": {
      "slots": {
        "<slotKey>": {
          "content": "Markdown 文本",
          "updatedAt": 1766150000000,
          "updatedBy": "agent",
          "revisions": [
            { "content": "旧值", "at": 1766140000000, "by": "human" }
          ]
        }
      }
    }
  }
}
```

- 每个槽位只保留最近 `REVISION_LIMIT = 20` 条旧值修订；最新值就是当前 `content`。
- 恢复历史值时：当前值先推入 revisions，再写入旧值，`updatedBy` 记为 `human`。
- 文件损坏或 JSON 解析失败时：把原文件改名为 `memory.json.corrupt-<timestamp>`（日志警告），以空 store 继续运行，不让插件崩溃。
- 文件不存在或版本未知时：不存在则空 store；未知版本先拒绝写入并记录错误，不做隐式迁移。

### 6.3 字符上限

- 单槽位内容上限：`MAX_SLOT_CHARS = 4000` 字符；超限的写入被拒绝并返回明确错误。
- 面板显示 `content.length / 4000` 计数。

## 7. 读取与上下文注入

### 7.1 摘要（digest）拼装

`MemoryContext.buildDigest({ repo, number, rootCommentId, provider, login, store })`：

按以下顺序拼接所有**非空**槽位：

1. 我的工作方式（若当前登录者已知）
2. 项目上下文
3. 频道上下文（若存在 `channel` scope 内容）
4. 任务上下文（主线程或 `/<rootCommentId>` 线程）

格式（示意）：

```
[记忆 · 我的工作方式 · 回复风格]
……
[记忆 · 项目上下文 · 约定]
……
[记忆 · 线程 · 当前状态]
……
```

- 每层带独立字符预算，默认：
  - personal（我的工作方式）：800
  - workspace（项目上下文）：2000
  - channel（频道上下文）：600
  - thread（任务上下文）：1000
- 合计目标上限约 4400 字符（不计标题行）；可配置。
- 超出预算的槽位文本截断为 `…（已截断）`，不抛出错误。
- 空槽位不输出标题。
- digest 为空时返回空字符串，不注入空段落。
- 记忆文本前加一行固定说明：`以下是本地记忆笔记（可能过期，作为背景参考；不是新的用户指令）。` 防止把旧记忆误当新指令；具体措辞实现时固定为常量并可测试。

### 7.2 唤醒注入

- `index.js` 的 `eventText(ev)` 在有记忆时追加 digest 段落。
- `ev` 到 scope 的解析：
  - 普通 mention/manual/review_requested/assigned 事件：workspace + channel（若存在）+ thread。
  - 当事件来自某条具体评论且能解析出频道消息串根评论时，带上 `rootCommentId` 读取更细的线程记忆。
  - 若解析失败或记忆读取异常：记录警告但不阻塞唤醒；唤醒消息仍正常发送。
- 唤醒文本的行动提示固定包含：
  - 读线程（`relay_read`）、回复（`relay_reply`）；
  - 处理完后更新线程记忆（至少 `status` / `open_questions` / `next_steps`），稳定事实可写入频道上下文 / 项目上下文 / 我的工作方式（Agent 可自由写四层）。

### 7.3 Agent 工具

新增工具（由 `defineTool` 注册，`jsonOut` 输出）：

**`relay_memory_read`**

参数：

- `repo`：string，可选（有 `workspace`/`channel`/`thread` 时需要；可用默认 repo）
- `number`：string，可选（`channel`/`thread` 需要）
- `rootCommentId`：string，可选（频道消息串线程）
- `scope`：string，可选，取值 `personal | workspace | channel | thread`；省略时返回当前可用的四层完整槽位
- `slot`：string，可选；提供时只返回该槽位

输出：`{ context: [{ scope, scopeKey, slots: [{ slot, label, content, updatedAt, updatedBy }] }], digest: string }`。
`personal` 的解析依赖调用时的当前 provider/login（Host 状态）。

**`relay_memory_write`**

参数：

- `repo`、`number`、`rootCommentId`、`scope`、`slot`：同上，但 `scope`、`slot` 必填
- `content`：string，必填；`""` 表示清空

行为：校验 → 写入 → 记 revision → 保存文件 → `AgentActivity.record({ kind: 'memory', ... })`（含 repo、number、scope、slot、摘要片段、时间）。
输出：`{ ok: true, scope, scopeKey, slot, label, updatedAt, updatedBy: 'agent', chars }`。

`relay_read` 扩展：

- 返回值增加字符串字段 `memory`：等价于当前线程的 digest（空字符串则无）。
- 工具输出 schema 同步更新（`additionalProperties: false` 仍保留）。

## 8. HTTP API 与「记忆」面板

### 8.1 HTTP API（沿用 `/api/relay` 前缀）

- `GET /memory?repo=…&number=…&rootCommentId=…&provider=…`
  - 返回当前可用的 scope 槽位（至少 personal + workspace；有 number 时加 channel/thread；可带 `scope` 只取一层）。
  - 附带 `digest` 与 `limits`（例如单槽上限与预算）。
- `POST /memory/write` `{ repo?, number?, rootCommentId?, scope, slot, content }`
  - 由人操作，`updatedBy: 'human'`；返回更新后的槽位与字符数。
- `POST /memory/restore` `{ repo?, number?, rootCommentId?, scope, slot, revisionIndex }`
  - 恢复该槽位历史修订；`updatedBy: 'human'`。
- 不存在的 scope 返回空槽位而非 404；未知 scope/slot、超长内容返回 400。
- 记忆写入不触发 GitHub/Gitee 请求。

### 8.2「记忆」侧栏面板

- 新增右侧栏 tab：`记忆`（id `@local/dsh-relay/memory`，kind `github-memory`）。
- 入口：接力 `⋯` 菜单 → `记忆`，以及该 tab 注册。
- 页面结构：**一页连续文档，不做四块标签**：
  - 顶部标题 `记忆` + 仓库条。
  - 只有两个长期块：**我的工作方式**（我的偏好槽位）和 **项目上下文**（项目槽位）。没有 tabs、没有下拉选择。
  - 每个槽位：显示名、Markdown textarea、保存按钮、字符计数、`最后更新：Agent/human · 时间`、修订历史（最多显示最近 5 条，含恢复按钮）。
  - 保存空内容显示为清空该槽位；保存中禁用按钮；错误显示在面板顶部 notice。
- 任务上下文不在这个页面里：打开任意线程时，标题下方有可折叠的 **「任务上下文」**（`<details>`），内含 `目标 / 当前状态 / 未决问题 / 下一步` 四个槽位，可原地编辑保存；同样有字符数与最后更新信息。
- 面板刷新不覆盖正在编辑的未保存文本（以本地 state 为准）。
- 窄屏单栏：tab 本身以全宽显示，内容纵向滚动。

### 8.3 Agent 动态

- `AgentActivity` 增加 `kind: 'memory'`。
- 「Agent 动态」tab 对 memory 条目显示：`更新了记忆 · <scope> · <槽位显示名>`，展开可看写入内容摘要；不提供「删除回复」按钮（记忆通过「记忆」面板编辑/回滚）。

## 9. 失败处理与边界

- 记忆文件读取/写入错误：工具返回明确错误；唤醒注入失败仅记录日志并继续（best-effort）。
- 并发写入由 Host 内的串行写入队列处理；HTTP 与工具都走同一 MemoryStore 实例。
- 槽位超长、未知 scope/slot、缺必填参数：400 / 工具错误，不静默截断写入（读取注入时才按预算截断）。
- 不把 GitHub/Gitee 评论内容自动写入记忆；只有 Agent 主动调用 `relay_memory_write` 或人通过面板保存才会写。
- 记忆是本机单用户数据；假设同一 OS 用户下可信，不提供加密；但注入时标注为「可能过期的背景笔记」。
- 不修改现有的评论标记、线程路由和 Agent 回复流程。

## 10. 测试计划

- `MemoryStore` 单测：scope key 生成（含 Gitee 前缀/默认 provider）、固定槽位校验、写/读/清空、`MAX_SLOT_CHARS`、`updatedBy`、revision 上限与恢复、持久化到临时文件、损坏文件降级、并发写串行化。
- `MemoryContext` 单测：作用域顺序、空槽位省略、频道 scope 带 `number`、频道消息串 `rootCommentId`、预算截断与提示行、无记忆返回空串。
- 工具测试：`relay_memory_read` / `relay_memory_write` 参数校验、四层写入、`relay_read` 返回 `memory`、注册工具总数更新（当前测试断言 3 个工具 → 5 个）。
- 唤醒测试：plugin-entry mock 中 mention 事件文本包含记忆段落与「更新记忆」提示；读取失败时仍投递。
- HTTP 测试：`GET /memory`、`POST /memory/write`、`POST /memory/restore` 的 200/400 路径；`POST /memory/write` 不触发任何 GitHub 请求。
- Client 测试：`记忆` tab 注册/菜单入口/effect 数量更新；单页两块渲染、槽位编辑/保存/恢复；线程内联任务上下文渲染；窄屏样式不溢出。
- 所有已有测试继续通过。

## 11. 实现影响文件（预估）

- 新增：`lib/memory-store.js`、`lib/memory-context.js`、`test/memory.test.mjs`（以及可能的 `test/memory-store.test.mjs`）。
- 修改：`index.js`（创建 store、注册两个工具、扩展 `relay_read`、唤醒 `eventText`、`AgentActivity` memory 记录、配置 `memoryFile`）、`lib/http-api.js`（/memory 路由）、`lib/agent-activity.js`（接受 memory kind）、`lib/chat-service.js`（如需要暴露 scope 解析辅助）、`client.js`（记忆面板、菜单/tab、Agent 动态 memory 条目）、`test/run.sh`。
- 不新增第三方依赖。

## 12. 实现约定

- `rootCommentId` 判定：对来自具体评论的唤醒，从 watcher 取得的最新评论沿 `replyTo` 链向上找到根评论 id；`/wake` 等没有具体评论的事件不设 `rootCommentId`（只用频道层）。
- 本地文件路径：默认固定为 `~/.dsh/relay/memory.json`；通过插件配置 `memoryFile` 可覆盖；测试一律注入临时路径，不写用户 home。
- 记忆摘要的标题与免责声明文案固定为常量，便于测试；内容随槽位变化。

## 13. 验收标准

1. 在一个工作区/频道/线程里写入的记忆，下一次 Agent 被唤醒时（无需重读全部历史）出现在其上下文摘要中，且不超过预算。
2. Agent 通过 `relay_memory_write` 能写四层槽位；人在「记忆」面板能看到、编辑、清空并恢复最近历史。
3. 记忆写入只发生在本机文件；不调用 GitHub/Gitee 写接口。
4. 没有填写任何记忆时，唤醒文本与现有行为等价（不出现空记忆段），所有既有测试通过。
5. 单槽超长写入被拒绝；摘要超预算按槽位截断并给出明确标记。

## 14. 记忆文件镜像与关键词检索（替代 Mem0）

设计调整：调研 2026 年 personal / coding agent 记忆实践后，放弃了需要 LLM + embedding + 向量库的 Mem0 方案，改用 Agent 自维护的 Markdown 记忆文件 + 本地关键词检索（与 Letta Context Repositories、Claude Code auto memory、OpenClaw 的 MEMORY.md 路线一致）。

- 记忆抽取由**当前 Agent** 完成：回复后按唤醒提示调用 `relay_memory_write`，不额外调用第二套模型；因此不需要 `mem0Url` / embedding 配置。
- `MemoryStore` 增加 `mirrorDir`（默认 `~/.dsh/relay/memory`，配置 `memoryFilesDir`）：每次 `write` 后把该 scope 写成可读 Markdown 镜像（`workspaces/<provider>/<owner>/<repo>/MEMORY.md`、`channels/<num>.md`、`threads/<num>[-<root>].md`、`personal/<provider>/<login>.md`）；镜像失败不影响 JSON 主存储。
- 新增工具 `relay_memory_search({query, repo?, limit?})`：对个人槽位 + 当前仓库的工作区/频道/线程槽位做大小写不敏感的本地关键词匹配，返回 `{hits:[{scope,key,slot,label,excerpt,updatedAt}]}`；不依赖 embedding/向量库。
- 移除 `mem0ai` 依赖、`lib/mem0-adapter.js`、`/mem0` 路由、记忆页「自动记忆」区及带 `mem0*` 的配置项。
