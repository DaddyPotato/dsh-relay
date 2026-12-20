> ⚠️ **2026-12-20 暂停**：这三件事的设计被指出「太粗糙，直接套公会形式有点呆」。重新设计的讨论与方向见 [docs/PARKING.md](../../PARKING.md)；#1–#9、#11 已标 `on hold`，先别动手。

# 聚焦第一版：新人从「进来」到「贡献一次」

**场景**：一群没有雇佣关系、时间碎片化、技能差异巨大的人，一起完成一件需要高度协调的复杂事。五条硬约束与验收标准见 [docs/COMMUNITY.md §11](../../COMMUNITY.md#11-聚焦relay-只解决这一种场景)。

**现状（2026-12-20）**：`relay_task` 工具与「任务」视图已经能按仓库 / 项目列 `relay-task` issue、创建、认领（owner + in_progress）、交接、接受交接、依赖阻塞判断；有「待确认」提案；收件箱有「等待中」。缺：新人看不到「什么我能做」；认领是强承诺（只有一个 owner 字段）；贡献没有记录。

## 已拆成 issues（dsh-relay/dsh-relay）

- **新人入口 / 待认领任务板**
  - [#1 任务视图：「待认领」置顶分组](https://github.com/dsh-relay/dsh-relay/issues/1) — good first issue
  - [#2 任务卡显示 good first issue / help wanted 标签](https://github.com/dsh-relay/dsh-relay/issues/2) — good first issue
  - [#3 被依赖卡住的任务显示「等 …」并且不能认领](https://github.com/dsh-relay/dsh-relay/issues/3)
  - [#4 给「任务」一个更显眼的入口，并显示待认领数](https://github.com/dsh-relay/dsh-relay/issues/4) — good first issue
- **弱承诺**
  - [#5 任务的 signups（报名）数据模型 —— lib/tasks.js](https://github.com/dsh-relay/dsh-relay/issues/5)
  - [#6 relay_task 的 signup / withdraw 动作 + HTTP 路由](https://github.com/dsh-relay/dsh-relay/issues/6) — 依赖 #5
  - [#7 TasksView 显示「报名 N」+「我来」/「撤了」按钮](https://github.com/dsh-relay/dsh-relay/issues/7) — 依赖 #6
- **贡献账本**
  - [#8 lib/contributions.js 纯函数汇总](https://github.com/dsh-relay/dsh-relay/issues/8) — good first issue
  - [#9 Host 路由 GET /contributions?repo=](https://github.com/dsh-relay/dsh-relay/issues/9) — 依赖 #8
  - [#11 「成员」视图加「贡献」分区](https://github.com/dsh-relay/dsh-relay/issues/11) — 依赖 #9

认领：在 issue 下回一句「我来」，或在接力的「任务」视图点「认领」（`dsh-relay/dsh-relay` 已加入 relay 的 repos）。

## 顺序

1. 新人入口 / 待认领任务板
2. 弱承诺
3. 贡献账本

### 1. 新人入口 / 待认领任务板（先做）

目标：第一次打开的人，两分钟内看见一件自己能做的事，并能认领。

- 「任务」视图最上方放「待认领」一组（`owner === ''`、`status !== 'done'`）；已接手的在下边（进行中 / 等待依赖 / 已完成）。`TasksView` 现在已经有「认领」按钮，只是列表没有分组，也没有放到显眼的入口。
- 任务「需要什么」沿用 GitHub 原生 label（`good first issue`、`help wanted`），列表里显示徽标；不再新造字段。
- 被依赖卡住的任务显示「等 acme/api#12」，不可认领。
- 入口：现在只能从 设置 → 协作 → 任务，或收件箱「我的跟进」旁的「任务」按钮进——要给「任务」一个更显眼的位置（侧栏 / 跟进顶部），并显示待认领数。

完成标准：
- 渲染测试：待认领分组只含 `owner === ''` 的未完成任务；点「认领」后 owner 变成我、移到进行中。
- `good first issue` 标签的 issue 在列表里带徽标。
- 人工走查：没参与过的人打开 Relay → 任务 → 30 秒内看到至少一条可做的事。

### 2. 弱承诺

目标：默认动词是「我来」，不是「指派」。

- `relay-task` 隐藏块加 `signups: string[]`（报名名单）；`owner` 仍然是确认后的负责人，不自动从 signup 产生。
- `relay_task` 新动作：`signup`（加入报名）、`withdraw`（撤回）。多人可同时报名；撤回不需要理由。
- 负责人产生：报名的人自己 `claim` → owner = 我；或协调者（另一个成员 / Agent）确认后 `claim`。
- 门面：`lib/tasks.js` 增 `signup/withdraw`，`cleanTaskMeta` 接受 `signups`；工具与 HTTP 路由（`POST /tasks/signup`、`POST /tasks/withdraw`）暴露；`TasksView` 行内显示「报名 N」与「我来」/「撤了」。

完成标准：
- 单元测试：signup → signups 含 login；重复 signup 幂等；withdraw 移除；旧 task 块（无 signups）兼容。
- 渲染测试：任务行「我来」→ POST /tasks/signup → 显示 报名 1 / 「撤了」。

### 3. 贡献账本

目标：被记住。自动、公开、可解释——不是排行榜。

- 新 `lib/contributions.js`：从一个或多个仓库的活动（issue / PR / comment / review）按 login 汇总计数。本期只做计数：开的 issue、合入的 PR、review 数、评论数。
- 入口：「成员」视图的「贡献」分区（或「任务」视图底部）。只展示，不排名、不设奖励。
- Host 路由 `GET /contributions?repo=` 走 provider（走读缓存；失败返回空 + error）。

完成标准：
- 纯函数测试：给定活动记录，输出按 login 的计数；空活动 → 空。
- 渲染测试：成员视图能看到每个 login 的计数。

## 不做什么（这版）

- 不做「指派」（assign）。
- 不做排行榜 / 积分 / token。
- 不新增数据库；不引第三方依赖。
- 不做「每周同步」「谁在做什么」——等前三条跑通再说。

## 验证

一个月内，有一个陌生人没被任何人管理，就通过 Relay 做成了一次贡献、还愿意再来——用这个当北极星。
