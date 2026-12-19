# right-sidebar-chat

Mode: Operate
Scope: DSH 右侧栏里的仓库聊天面板：顶栏（标题 + 身份）、侧栏头的工作区切换、频道 / Issue·PR 两段左栏、会话区；以及同插件的分支 / 成员 / Agent 动态 / 记忆页签。
Non-goals: 不重做 DSH 宿主 Chrome；不改数据与权限模型。
Notes: 宽度 360–640；视图导航全部交给宿主右侧栏 tab 条（聊天 / 分支 / 成员 / 动态 / 记忆 各是一个注册 tab，dockkit 在窄宽度下横向滚动），面板顶栏**不**放 ⋯ 菜单；工作区选择器在侧栏头，一个 select 兼任状态条（锚点实心点 / 手选空心点 + 回到链接），按 provider 分组；≤560px 单栏在列表与会话之间切换；视觉参照 DESIGN.md 的 Soft Wave，不使用等宽字体/全大写/密集发丝线。
