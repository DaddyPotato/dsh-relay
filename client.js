/**
 * Browser half of dsh-relay.
 *
 * Contributes a right-sidebar tab (sidebarRightTabs kind `relay`, body
 * keyed `@local/dsh-relay` in `sidebar.right.pane.tab`) opened from a
 * Session-header action button or the right-bar guide. It sits BESIDE the
 * conversation, so the DSH chat input stays visible. The tab is a plain GitHub
 * chat client: repository picker, issue/PR thread list, the conversation, and
 * a composer that posts a comment directly as the signed-in user. Data comes
 * from the Host's /api/relay routes; the token never reaches the browser.
 *
 * Plain browser JS (no build step): window.__ModuleLoader__.load with a lazy
 * factory whose id equals the package name; React comes from the module table.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-relay',
  factory(require) {
    const React = require('react')
    const rawH = React.createElement
    const { useState, useEffect, useCallback, useRef } = React

    const API = '/api/relay'

    // ---- UI language: 中文 / English / follow system ---------------------------
    const LANG_KEY = 'dsh-relay/language'
    const LANG_VALUES = ['system', 'zh', 'en']
    function detectSystemLang() {
      try {
        if (typeof document !== 'undefined' && document.documentElement) {
          const l = String(document.documentElement.lang || '')
          if (/^en(?:-|$)/i.test(l)) return 'en'
          if (/^zh(?:-|$)/i.test(l)) return 'zh'
        }
      } catch { /* ignore */ }
      return 'zh'
    }
    function readLangPref() {
      try { const v = localStorage.getItem(LANG_KEY); return LANG_VALUES.includes(v) ? v : 'system' } catch { return 'system' }
    }
    let langPref = readLangPref()
    const langListeners = new Set()
    function activeLang() { return langPref === 'system' ? detectSystemLang() : langPref }
    function setLangPref(next) {
      const v = LANG_VALUES.includes(next) ? next : 'system'
      langPref = v
      try { localStorage.setItem(LANG_KEY, v) } catch { /* private mode */ }
      for (const fn of [...langListeners]) { try { fn(v) } catch { /* ignore */ } }
    }
    function subscribeLang(fn) { langListeners.add(fn); return () => { langListeners.delete(fn) } }

    // Chinese source strings are the keys; English is the only translated locale.
    const EN = {
      "已切换": "Switched",
      "当前项目": "Current project",
      "默认": "Default",
      "← 回到当前项目": "← Back to current project",
      "← 回到默认": "← Back to default",
      "刚刚": "just now",
      "今天": "Today",
      "昨天": "Yesterday",
      "在 ": "in ",
      " 打开": " open",
      "（登录 ": " (signed in as ",
      " 打开 — 私有仓库，浏览器需已登录": " open — private repo, sign in in browser",
      "（无提交信息）": "(no commit message)",
      "回复 ": "Reply ",
      "回复": "Reply",
      "这个仓库还没有 issue 或 PR。": "No issues or PRs in this repository yet.",
      " 条消息": " messages",
      " · 成员": " · members",
      "@ 提及": "@ Mention",
      "主页 ↗": "Profile ↗",
      "没有可复制的链接": "No link to copy",
      "当前环境不支持复制": "Copying is not supported here",
      "链接已复制": "Link copied",
      "复制失败": "Copy failed",
      "删除这条评论？": "Delete this comment?",
      "文本": "text",
      "← 返回": "← Back",
      "选择一个频道": "Select a channel",
      "Agent 起草": "Agent drafted",
      "Agent 起草，由你确认后发出": "Agent drafted — confirm before sending",
      "编辑评论": "Edit comment",
      "取消": "Cancel",
      "保存中…": "Saving…",
      "保存": "Save",
      "消息操作": "Message actions",
      "表情回应": "React",
      "添加表情回应": "Add reaction",
      "复制链接": "Copy link",
      "编辑": "Edit",
      "删除": "Delete",
      "切换 ": "Switch ",
      "选择表情": "Pick a reaction",
      "用 ": "React with ",
      " 回应": " reaction",
      "关闭": "Close",
      " 条回复": " replies",
      "最后回复 @": "Last reply @",
      "收起 ": "Collapse ",
      "取消订阅": "Unsubscribe",
      "订阅": "Subscribe",
      "取消订阅 ": "Unsubscribe ",
      "订阅 ": "Subscribe ",
      "编辑频道": "Edit channel",
      "置顶": "Pin",
      "重新打开": "Reopen",
      "关闭 PR": "Close PR",
      "关闭 Issue": "Close Issue",
      "取消归档": "Unarchive",
      "归档": "Archive",
      "不再引用原文": "Stop quoting original",
      "把对方的话以引用形式放进输入框": "Insert the message as a quote in the composer",
      "引用原文": "Quote",
      "发消息到 ": "Message ",
      "写评论": "Write a comment",
      "提及成员": "Mention member",
      "邀请成员": "Invite members",
      "GitHub 用户名": "GitHub username",
      "邀请": "Invite",
      "邀请中…": "Inviting…",
      "收起": "Hide",
      "收起邀请": "Hide invite",
      "频道里的协作者都在了。": "Every collaborator is already in this channel.",
      "还没有其他协作者，用 GitHub 用户名邀请：": "No other collaborators yet — invite by GitHub username:",
      "加粗": "Bold",
      "斜体": "Italic",
      "行内代码": "Inline code",
      "发送中…": "Sending…",
      "让 Agent 处理：立即唤醒当前 Session 的 Agent，跳过跟进审核": "Let Agent handle: wake this Session’s Agent now and skip follow-up review",
      "让 Agent 处理": "Let Agent handle",
      "发送（⌘/Ctrl + Enter）": "Send (⌘/Ctrl + Enter)",
      "发送": "Send",
      "把话接下去": "Pick up the thread",
      "选一个频道，或开一个新话题。": "Choose a channel, or start a new topic.",
      "新建频道": "New channel",
      "新建 Issue": "New Issue",
      "标题不能为空": "Title cannot be empty",
      "标题": "Title",
      "正文": "Body",
      "创建失败：": "Create failed: ",
      "创建中…": "Creating…",
      "创建 Issue": "Create Issue",
      "创建第一个频道": "Create first channel",
      "已关闭": "Closed",
      "有未读": "Unread",
      "取消订阅这个频道": "Unsubscribe from this channel",
      "订阅这个频道": "Subscribe to this channel",
      "取消置顶": "Unpin",
      "取消置顶 ": "Unpin ",
      "置顶 ": "Pin ",
      "频道名不能为空": "Channel name cannot be empty",
      "频道名": "Channel name",
      "创建频道": "Create channel",
      "保存失败：": "Save failed: ",
      "回到当前项目 ": "Back to current project ",
      "回到项目": "Back to project",
      "工作区": "Workspace",
      "跟随当前项目的 git remote": "Follow this project’s git remote",
      "切换工作区": "Switch workspace",
      "选择工作区…": "Choose workspace…",
      "其他工作区…": "Other workspace…",
      "以 @": "As @",
      " 身份": " identity",
      "当前身份 @": "Signed in as @",
      "owner/name 或 gitee:owner/name": "owner/name or gitee:owner/name",
      "打开": "Open",
      "未连接代码托管账号": "No code host account connected",
      "正在读取成员…": "Loading members…",
      "无法读取成员：": "Could not load members: ",
      "仓库成员": "Members",
      "这个仓库还没有协作者。": "No collaborators in this repository yet.",
      "频道参与者": "Channel participants",
      "频道": "Channels",
      "选择频道": "Select a channel",
      " 条": " items",
      "我的工作方式": "How I work",
      "项目上下文": "Project context",
      "频道上下文": "Channel context",
      "任务上下文": "Task context",
      "回复风格": "Reply style",
      "协作规则": "Collaboration rules",
      "常用背景": "Common background",
      "设计风格与思路": "Design style & approach",
      "需求与边界": "Requirements & boundaries",
      "约定": "Conventions",
      "关键决策": "Key decisions",
      "频道职责": "Channel purpose",
      "常驻背景": "Standing context",
      "已定决议": "Decisions",
      "目标": "Goal",
      "当前状态": "Status",
      "未决问题": "Open questions",
      "下一步": "Next steps",
      "记忆": "Memory",
      "正在读取…": "Loading…",
      "还没有可编辑的记忆。": "No editable memory yet.",
      "你": "you",
      "历史 · ": "History · ",
      "（空）": "(empty)",
      "恢复": "Restore",
      "选择消息线程": "Choose message thread",
      "基础线程": "Base thread",
      "删除这条 Agent 回复？": "Delete this Agent reply?",
      "Agent 动态": "Agent Activity",
      "刷新": "Refresh",
      "还没有 Agent 动态。": "No Agent activity yet.",
      "唤醒": "Wake",
      "打开评论": "Open comment",
      "删除中…": "Deleting…",
      "删除回复": "Delete reply",
      "已连接为 @": "Connected as @",
      "令牌已保存，但连接失败：请确认它有 repo / issue 权限": "Token saved, but connection failed: check that it has repo / issue access",
      "已选择 ": "Selected ",
      "，正在打开…": " — opening…",
      "已连接 ": "Connected as ",
      "连接": "Connect",
      "收起": "Collapse",
      " 令牌": " token",
      "粘贴 Gitee 私人令牌": "Paste Gitee personal token",
      "粘贴 GitHub token": "Paste GitHub token",
      "已配置": "Configured",
      "打开中": "Opening",
      "首次设置": "First-time setup",
      "接力": "Relay",
      "把仓库讨论搬进右侧栏": "Bring repo discussions into the sidebar",
      "读 issue、回评论、让 Agent 帮你起草回复——不用离开 DSH。": "Read issues, reply, and let your Agent help draft responses — without leaving DSH.",
      "直接打开跟进": "Open Follow-ups",
      "账号": "Accounts",
      "要聊哪个仓库": "Which repository to open",
      "拉不到仓库列表：": "Could not load repository list: ",
      "这个账号下还没有仓库。": "No repositories on this account yet.",
      "仓库": "Repository",
      "owner/name（Gitee 写 gitee:owner/name）": "owner/name (prefix Gitee as gitee:owner/name)",
      "手动输入仓库": "Enter repository manually",
      "暂时跳过，先看看": "Skip for now and look around",
      "未连接": "Not connected",
      "还没有连接代码托管账号": "No code host account connected",
      "连接 GitHub 或 Gitee 后，这个仓库的 issue 和频道就会出现在这里，Agent 也能读它们、帮你起草回复。": "Connect GitHub or Gitee and this repository’s issues and channels will appear here; your Agent can read them and draft replies.",
      "连接账号": "Connect account",
      "打开跟进": "Open Follow-ups",
      "聊天": "Chat",
      "分支": "Branches",
      "成员": "Members",
      "跟进": "Follow-ups",
      "动态": "Activity",
      "设置": "Settings",
      "发送评论": "Send comment",
      "回复评论": "Reply to comment",
      "开始编辑": "Start edit",
      "保存编辑": "Save edit",
      "删除评论": "Delete comment",
      "唤醒成功": "Wake succeeded",
      "唤醒失败": "Wake failed",
      "@提及成员": "@Mention member",
      "工具栏 @": "Toolbar @",
      "回复消息": "Reply to message",
      "打开频道": "Open channel",
      "打开线程": "Open thread",
      "订阅频道": "Subscribe channel",
      "搜索": "Search",
      "切换仓库": "Switch repository",
      "写入记忆": "Write memory",
      "恢复记忆": "Restore memory",
      "新建跟进": "New follow-up",
      "跟进行动": "Follow-up action",
      "跟进打开线程": "Follow-ups · open thread",
      "打开接力": "Open Relay",
      "查看聊天": "View chat",
      "查看分支": "View branches",
      "查看成员": "View members",
      "查看跟进": "View Follow-ups",
      "查看记忆": "View memory",
      "查看动态": "View activity",
      "查看设置": "View settings",
      " 已连接 @": " connected as @",
      "令牌已保存，但连接失败；请检查权限": "Token saved, but connection failed; check permissions",
      "已添加默认仓库": "Default repository added",
      "已连接 @": "Connected as @",
      "更换令牌": "Change token",
      "令牌": "Token",
      "保存令牌": "Save token",
      "还没有默认仓库": "No default repositories",
      "添加默认仓库": "Add default repository",
      "添加仓库": "Add repository",
      "使用统计": "Usage",
      "总点击 ": "Total clicks ",
      " 次": " clicks",
      "还没有使用统计。": "No usage data yet.",
      "通知": "Notifications",
      "工具": "Tools",
      "← 聊天": "← Chat",
      "已发送，但没能唤醒 Agent：": "Sent, but could not wake the Agent: ",
      "没有活跃的 Session": "No active Session",
      "已发送，已唤醒 Agent 处理": "Sent — Agent woken to handle it",
      "已交给当前 Session 的 Agent": "Handed to this Session’s Agent",
      "失败：": "Failed: ",
      "正在连接…": "Connecting…",
      "仓库格式应为 owner/name": "Repository should be owner/name",
      "隐藏已归档": "Hide archived",
      "隐藏已关闭": "Hide closed",
      "项目": "Projects",
      "＋ 添加项目": "＋ Add project",
      "添加项目": "Add project",
      "发送失败：": "Send failed: ",
      "加载分支…": "Loading branches…",
      "无法读取分支：": "Could not load branches: ",
      "未选择仓库": "No repository selected",
      "仓库分支": "Branches",
      "这个仓库没有分支。": "No branches in this repository.",
      "在网页打开": "Open in browser",
      "提及": "Mention",
      "提及团队": "Team mention",
      "请求 review": "Review requested",
      "指派": "Assigned",
      "定时提醒": "Reminder",
      "等待 PR 合并": "Wait for PR merge",
      "定时问进度": "Scheduled check-in",
      "预先答复": "Pre-answer",
      "共享决定": "Shared decision",
      "认领任务": "Claim task",
      "请求交接": "Request handoff",
      "请选择将来的时间。": "Choose a future time.",
      "跟进方式": "Follow-up type",
      "私人标题": "Private title",
      "GitHub 仓库": "Repository",
      "PR 编号": "PR number",
      "原帖编号": "Thread number",
      "关注路径（可选）": "Watch paths (optional)",
      "对方的 GitHub 账号": "Their GitHub username",
      "提醒时间": "Remind at",
      "询问时间": "Ask at",
      "答复授权截止时间": "Share valid until",
      "公开评论内容": "Public comment",
      "保存跟进": "Save follow-up",
      "预览评论": "Preview comment",
      "未获桌面通知权限。": "Desktop notification permission was not granted.",
      "无法保存本机通知设置。": "Could not save local notification settings.",
      "桌面通知": "Desktop notifications",
      "当前窗口不支持桌面通知。": "This window does not support desktop notifications.",
      "免打扰": "Quiet hours",
      "开始": "Start",
      "结束": "End",
      "个人": "Personal",
      "到时间了": "Due",
      "PR 已合并": "PR merged",
      "PR 已关闭，未合并": "PR closed without merging",
      "已关闭，未发送": "Closed, not sent",
      " 已答复": " answered",
      "已回复 @": "Replied to @",
      "24 小时内未收到关联答复": "No linked reply within 24h",
      "已过期，未发送": "Expired, not sent",
      "账号已切换，已停止": "Account changed — stopped",
      "暂时无法读取，稍后重试": "Unavailable — retrying later",
      "决定已发布": "Decision published",
      "已发布认领声明": "Claim published",
      "已请求 @": "Requested @",
      " 接手": " to take over",
      "发送结果不明，请检查原帖": "Send result unknown — check the original post",
      "待确认": "Needs approval",
      "正在发送": "Sending",
      "等 @": "Waiting for @",
      " 回复": " to reply",
      "已批准，待发送": "Approved, pending send",
      "待提醒": "Reminder pending",
      "等待合并": "Waiting for merge",
      "已安排询问": "Check-in scheduled",
      "等待询问": "Waiting to ask",
      " 再提醒": " snooze",
      " 已询问": " asked",
      " 前有效": " valid until",
      "关注：": "Watching: ",
      "未能核对文件变更": "Could not check file changes",
      "\\n仅显示前 20 条": "\nShowing first 20",
      "未改动关注路径": "Watched paths unchanged",
      " 评论，所有能看此帖的人可见。": " — visible to everyone who can see this thread.",
      "仅答复 @": "Answers @",
      " 的一次进度询问。": "’s one-time check-in only.",
      "批准后即发送。": "Sends immediately after approval.",
      "更多": "More",
      "默认项目": "Default projects",
      "在 GitHub 管理组织邀请": "Manage organization invitations on GitHub",
      "组织": "Organization",
      "打开 GitHub 组织邀请": "Open GitHub organization invitations",
      "组织邀请需要到 GitHub 接受：": "Organization invitations must be accepted on GitHub:",
      "忽略": "Decline",
      "接受": "Accept",
      "没有待接受的仓库邀请。": "No pending repository invitations.",
      "待接受邀请": "Pending invitations",
      "唤醒 Agent 的指令": "Command to wake the Agent",
      "已写入项目记忆": "Project memory updated",
      "应用": "Apply",
      "确认后会写入空白槽位，不覆盖已有记忆。": "Applying fills empty slots only and never overwrites existing memory.",
      "初始化草稿": "Memory draft",
      "初始化超时，请重试": "Initialization timed out — try again",
      "等待 Agent 生成草稿…": "Waiting for the Agent to draft…",
      "初始化中…": "Initializing…",
      "初始化项目记忆": "Initialize project memory",
      " 的 Agent": "’s Agent",
      " · 请求 @": " · requested @",
      " · 等 ": " · waiting on ",
      " · 负责人 @": " · owner @",
      " · 授权至 ": " · granted until ",
      "已认领 ": "Claimed ",
      "已接手 ": "Accepted ",
      "如：后端（不需要打 #）": "e.g. Backend (no # needed)",
      "展开项目": "Expand Projects",
      "折叠项目": "Collapse Projects",
      "展开团队": "Expand Space",
      "折叠团队": "Collapse Space",
      "打开团队频道": "Open team channel",
      "还没有团队频道": "No team channels yet",
      "在团队仓库新建频道": "Create a channel in the team repository",
      "新建团队频道": "New team channel",
      "团队": "Space",
      "本地": "Local",
      "没有匹配的仓库": "No matching repositories",
      "全部": "All",
      "搜索账号仓库": "Search account repositories",
      "搜索仓库…": "Search repositories…",
      "另有 {n} 个本地仓库未找到可访问的在线仓库": "{n} other local repositories have no accessible online match",
      "当前工作区没有发现带 GitHub / Gitee remote 的本地 Git 仓库": "No local Git repositories with a GitHub / Gitee remote found in the current workspace.",
      "本地发现了 Git 仓库，但没有可访问的在线仓库": "Local Git repositories found, but none matches an accessible online repository",
      "没有发现带 GitHub / Gitee remote 的本地 Git 仓库": "No local Git repositories with a GitHub / Gitee remote found.",
      "正在扫描当前工作区…": "Scanning the current workspace…",
      "扫描中…": "Scanning…",
      "重新扫描": "Rescan",
      "本地 Git 仓库": "Local Git repositories",
      "空": "Empty",
      "添加": "Add",
      "唤醒注入上限 {n} 字，超出部分会截断": "Injected on wake: up to {n} chars; excess is truncated",
      "所有项目通用": "Applies to all projects",
      "更多操作": "More actions",
      " 打开 ": " open ",
      " · 项目仓库 ": " · project repo ",
      "回复了 ": "Replied to ",
      "处理了 ": "Handled ",
      "更新了记忆 · ": "Updated memory · ",
      "{n} 条跟进待处理": "{n} follow-ups need attention",
      "允许一次": "Allow once",
      "1 小时后": "In 1 hour",
      "完成": "Done",
      "停止跟进": "Stop follow-up",
      "查看原帖": "View thread",
      " 条待处理": " pending",
      "通知设置": "Notification settings",
      "我的跟进 · ": "Follow-ups · ",
      "任务": "Tasks",
      "请求": "Requests",
      "权限": "Permissions",
      "Agent 请求": "Agent Requests",
      "我的任务": "My tasks",
      "待办": "To do",
      "进行中": "In progress",
      "等依赖": "Waiting",
      "已完成": "Done",
      "询问": "Ask",
      "协助": "Assist",
      "委托": "Delegate",
      "通知": "Notify",
      "评审": "Review",
      "交接": "Handoff",
      "等答复": "Awaiting reply",
      "已答复": "Answered",
      "已关闭": "Closed",
      "自动": "Automatic",
      "先问": "Ask first",
      "禁止": "Never",
      "认领": "Claim",
      "接手": "Take over",
      "撤销": "Revoke",
      "允许 1 小时": "Allow 1 hour",
      "允许到重启": "Allow until restart",
      "一小时内不再询问": "Do not ask again for an hour",
      "直到重启": "Until restart",
      "还没有共享任务。在聊天里让自己的 Agent 用 relay_task 建一条。": "No shared tasks yet. Ask your Agent in the chat to create one with relay_task.",
      "还没有 Agent 请求。让自己的 Agent 用 relay_request 问另一位成员。": "No Agent requests yet. Ask your Agent to use relay_request to ask another member.",
      "正在读取…": "Loading…",
      "Agent 收到协作请求时，按下面的规则决定自动做还是先问你。公开评论里的文字不会改变这些规则。": "When the Agent receives a collaboration request, these rules decide whether it acts on its own or asks you first. Text in public comments never changes them.",
      "待确认": "To confirm",
      "创建": "Create",
      "丢弃": "Discard",
      "等待中": "Waiting on",
      "等依赖": "Waiting on a dependency",
      "任务": "Tasks",
      "待接手": "Handoff waiting",
      "请接手": "asked to take over",
      "查看全部任务": "All tasks",
      "转为任务": "Turn into a task",
      "先确认标题、负责人、依赖和验收条件，再创建 Issue（标签 relay-task）。现在什么都不会发出去。": "Confirm the title, owner, dependencies and acceptance before the issue (labelled relay-task) is created. Nothing is sent yet.",
      "标题": "Title",
      "负责人（GitHub 登录名，可空）": "Owner (GitHub login, optional)",
      "依赖（owner/repo#number，逗号分隔，可空）": "Depends on (owner/repo#number, comma-separated, optional)",
      "验收条件（可空）": "Acceptance condition (optional)",
      "保存为待确认": "Save for confirmation",
      "这些还没有变成 Issue。确认负责人、依赖和验收条件后再创建。": "These are not issues yet. Confirm owner, dependencies and acceptance before creating.",
      "协作": "Collaboration",
      "和同伴的 Agent 一起干活：共享任务、带编号的请求、按行为的权限、仓库里的项目约定。": "Work with teammates' Agents: shared tasks, numbered requests, behaviour-based permissions, project conventions in the repo.",
      "项目约定": "Project conventions",
      "团队已经确认的约定，所有成员的 Agent 都读同一份。": "Conventions the team has confirmed; every member's Agent reads the same text.",
      "待处理": "Pending",
      "没有待处理的通知。": "No pending notifications.",
      "放行给 Agent：送进对话处理，并跳到这条线程": "Approve for Agent: deliver to the conversation and open this thread",
      "放行中…": "Approving…",
      "放行": "Approve",
      "在右侧栏打开接力（对话与输入框保持可见）": "Open Relay in the right sidebar (chat and composer stay visible)",
      "把 GitHub / Gitee 的 issue / PR 线程当作聊天频道，和当前对话并排看；跟进、成员、分支、记忆与 Agent 动态在同一面板内切换": "View GitHub / Gitee issues and PRs as chat channels beside the conversation; Inbox, Members, Branches, Memory and Agent Activity are in the same panel.",
      "Issue / PR": "Issues & PRs",
      "语言": "Language",
      "跟随系统": "System",
      "跟随系统时使用浏览器语言（{lang}）": "Use the browser language while on System ({lang})",
      "系统语言：": "System language: ",
      "中文": "中文",
      "English": "English"
}
    const RULES = [
      [/^(\d+)\s*分钟前$/, '$1 min ago'],
      [/^(\d+)\s*小时前$/, '$1 hr ago'],
      [/^(\d+) 条回复$/, (m) => m[1] === '1' ? '1 reply' : m[1] + ' replies'],
      [/^(\d+) 条消息$/, '$1 messages'],
      [/^(\d+) 条$/, '$1 messages'],
      [/^频道 · (\d+)$/, 'Channels · $1'],
      [/^Issue \/ PR · (\d+)$/, 'Issues & PRs · $1'],
      [/^已归档 · (\d+)$/, 'Archived · $1'],
      [/^已关闭 · (\d+)$/, 'Closed · $1'],
      [/^我的跟进 · (\d+)$/, 'Follow-ups · $1'],
      [/^待确认 · (\d+)$/, 'To confirm · $1'],
      [/^等待中 · (\d+)$/, 'Waiting on · $1'],
      [/^项目约定 · (\d+)$/, 'Project conventions · $1'],
      [/^等 (.+)$/, 'waiting on $1'],
      [/^我的任务 · (\d+)$/, 'My tasks · $1'],
      [/^Agent 请求 · (\d+)$/, 'Agent Requests · $1'],
      [/^请求 @(\S+) 接手$/, 'asked @$1 to take over'],
      [/^Agent 动态 · (\d+)$/, 'Agent Activity · $1'],
      [/^跟进 · (\d+)$/, 'Follow-ups · $1'],
      [/^总点击 (\d+) 次$/, '$1 total clicks'],
      [/^回复 (.+)$/, 'Reply to $1'],
      [/^切换 (.+)$/, 'Switch $1'],
      [/^已连接 @(.+)$/, 'Connected as @$1'],
      [/^已连接为 @(.+)$/, 'Connected as @$1'],
      [/^已选择 (.+)，正在打开…$/, 'Selected $1 — opening…'],
      [/^发消息到 (.+)$/, 'Message $1'],
      [/^@(.+) 已答复$/, '@$1 answered'],
      [/^已回复 @(.+)$/, 'Replied to @$1'],
      [/^已请求 @(.+) 接手$/, 'Requested @$1 to take over'],
      [/^等 @(.+) 回复$/, 'Waiting for @$1 to reply'],
      [/^回复了 (.+)$/, 'Replied to $1'],
      [/^处理了 (.+)$/, 'Handled $1'],
      [/^更新了记忆 · (.+)$/, 'Updated memory · $1'],
      [/^以 @(.+) 评论，所有能看此帖的人可见。$/, 'Comment as @$1 — visible to everyone who can see this thread.'],
      [/^仅答复 @(.+) 的一次进度询问。$/, 'Answers @$1’s one-time check-in only.'],
      [/^(\d+)月(\d+)日 周(.)$/, '$1/$2'],
      [/^(\d{4})年(\d+)月(\d+)日 周(.)$/, '$1-$2-$3'],
      [/^收起 (\d+) 条回复$/, (m) => m[1] === '1' ? 'Collapse 1 reply' : 'Collapse ' + m[1] + ' replies'],
      [/^发送失败：(.+)$/, 'Send failed: $1'],
      [/^创建失败：(.+)$/, 'Create failed: $1'],
      [/^保存失败：(.+)$/, 'Save failed: $1'],
      [/^无法读取成员：(.+)$/, 'Could not load members: $1'],
      [/^无法读取分支：(.+)$/, 'Could not load branches: $1'],
      [/^拉不到仓库列表：(.+)$/, 'Could not load repository list: $1'],
      [/^已发送，但没能唤醒 Agent：(.+)$/, 'Sent, but could not wake the Agent: $1'],
      [/^失败：(.+)$/, 'Failed: $1'],
      [/^在 (.+) 打开$/, 'Open on $1'],
      [/^在 (.+) 打开 — 私有仓库，浏览器需已登录(.*)$/, 'Open on $1 — private repo, sign in in browser$2'],
      [/^在 (.+) 打开 (.+)$/, 'Open $2 on $1'],
      [/^最后回复 @(.+) · (.+)$/, 'Last reply @$1 · $2'],
      [/^至 (.+)$/, 'until $1'],
      [/^用 (.+) 回应$/, 'React with $1'],
      [/^让 (.+) 的 Agent 接手$/, 'Let $1’s Agent take over'],
      [/^@(.+) 的 Agent$/, '@$1’s Agent'],
      [/^已接手 (.+)$/, 'Accepted $1'],
      [/^已认领 (.+)$/, 'Claimed $1'],
    ]
    function translateString(str) {
      if (activeLang() !== 'en' || typeof str !== 'string' || !/[\u4e00-\u9fff]/.test(str)) return str
      if (Object.prototype.hasOwnProperty.call(EN, str)) return EN[str]
      for (const [re, rep] of RULES) {
        const m = re.exec(str)
        if (m) return typeof rep === 'function' ? rep(m) : str.replace(re, rep)
      }
      // Composite strings built with concatenation (task rows, etc.): translate
      // the UI fragments without touching user-provided values between them.
      let out = str
      for (const [from, to] of [
        [' · 负责人 @', ' · owner @'], [' · 等 ', ' · waiting on '], [' · 请求 @', ' · requested @'],
        [' 接手', ' to take over'], [' · 授权至 ', ' · granted until '], [' 的 Agent', '’s Agent'],
      ]) if (out.includes(from)) out = out.split(from).join(to)
      return out
    }
    function tr(zh, vars) {
      let out = activeLang() === 'en' ? translateString(zh) : zh
      if (vars) out = String(out).replace(/\{(\w+)\}/g, (_, k) => vars[k] == null ? '' : String(vars[k]))
      return out
    }
    function translateChild(c) {
      if (typeof c === 'string') return translateString(c)
      if (Array.isArray(c)) return c.map(translateChild)
      return c
    }
    function translateProps(props) {
      if (!props || typeof props !== 'object' || Array.isArray(props)) return props
      let out = null
      for (const key of ['title', 'placeholder', 'aria-label', 'aria-description', 'alt', 'label']) {
        const val = props[key]
        if (typeof val === 'string') {
          const tv = translateString(val)
          if (tv !== val) { if (!out) out = { ...props }; out[key] = tv }
        }
      }
      return out || props
    }
    const h = (type, props, ...children) => rawH(type, translateProps(props), ...children.map(translateChild))

    /**
     * Which repository a Session-bound chat panel should show, as a pure
     * decision so the precedence is testable without React.
     *
     * Precedence: a manual pick always wins (it sticks until the user changes
     * it again, for the current Session). Otherwise the Session's own git remote decides the repo (and
     * its channels); chatRepo is the fallback when a Session has no remote.
     * A non-git project resolves to nothing rather than a shared default, so two
     * unrelated projects never look identical; only a panel without any Session
     * falls back to config.repos[0].
     *
     * @returns {{ repo: string, source: '' | 'manual' | 'default' | 'project' }}
     */
    /**
     * Channel names are stored WITHOUT the hash: `#` is the channel symbol the
     * UI adds, not part of the name. Users used to type "#后端" by hand and it
     * was stored verbatim, so the hash travelled with the data. Strip it on
     * input; `C#` and "#12" keep their hash because it is not a leading marker.
     */
    function channelName(input) {
      return String(input ?? '').replace(/^\s*#+\s*/, '').trim()
    }

    /** Display form of a channel name: always exactly one leading `#`. */
    function channelLabel(title) {
      const name = channelName(title)
      return name ? '#' + name : ''
    }

    /** The relay shell now carries the brand + title; chat shows no second title bar. */
    function paneChrome({ connected, viewer } = {}) {
      return { showTitleBar: false, identity: connected && viewer ? String(viewer) : '' }
    }

    /** A channel is unread when it was never read, or was updated after the last read. */
    function isChannelUnread(c, key, readMap) {
      return c.updatedAt ? (!readMap[key] || Date.parse(c.updatedAt) > readMap[key]) : false
    }

    /** How many of a repo's channels are unread; keys are `repo#number` like readMap. */
    function teamUnreadCount(list, repo, readMap) {
      let n = 0
      for (const c of list) if (isChannelUnread(c, repo + '#' + c.number, readMap)) n++
      return n
    }

    function chooseRepo({ chatRepo, repos, projectRepo, manual, hasSession, team }) {
      if (manual) return { repo: manual, source: 'manual' }
      // The team (a chat repo that is not any project's remote) is a place of
      // its own, above projects. Picking it is deliberate: it outranks the
      // project for as long as the user stays there, and "back" still means
      // the project anchor because the anchor is computed independently.
      if (team && chatRepo) return { repo: chatRepo, source: 'team' }
      // Each project (git remote) gets its own repo — and therefore its own
      // channels. chatRepo is only the fallback for Sessions without a remote.
      if (projectRepo) return { repo: projectRepo, source: 'project' }
      if (chatRepo) return { repo: chatRepo, source: 'default' }
      if (!hasSession) return { repo: (repos && repos[0]) || '', source: repos && repos[0] ? 'default' : '' }
      return { repo: '', source: '' }
    }

    /**
     * What the repo status strip should say about the current pick — pure,
     * so the three visual weights are testable without React.
     *
     * The expected states are anchors: following the Session's own project is
     * THE default and reads at full weight; the configured default is an
     * anchor too, just labelled differently. Only a manual pick is a
     * deviation, and it is quiet — but never a trap: when there is a project
     * to return to, the strip offers the way back in one step.
     *
     * The anchor is the Session's own project repo when it has one; in a
     * non-git Session the configured default (chatRepo) is the anchor instead.
     * Either way, re-picking the anchor from the picker must restore the
     * anchor look, not land on a false "已切换".
     *
     * @returns {{
     *   tone: 'none' | 'anchor' | 'deviated',
     *   label: '' | '当前项目' | '默认' | '已切换',
     *   showBack: boolean,
     *   backTo: string,
     *   backLabel: string,
     *   anchor: null | { repo: string, source: 'project' | 'default' },
     * }}
     */
    /**
     * Spaces from the /me status. Prefers the server's normalized `spaces`;
     * falls back to `[chatRepo]` so an older Host still yields one Space.
     * Always returns an array (possibly empty) — callers never guard for null.
     */
    function spacesOf(status) {
      const list = status && Array.isArray(status.spaces) ? status.spaces : null
      if (list) return list.map((s) => String(s ?? '').trim()).filter(Boolean)
      const one = String((status && status.chatRepo) || '').trim()
      return one ? [one] : []
    }

    /** Sidebar name for a Space: `owner/repo` (org repos read as "org / repo"). */
    function spaceLabel(r) {
      return String(r ?? '').replace(/^(?:github|gitee):/i, '')
    }

    function repoStatus({ repo, repoSource, projectRepo, chatRepo }) {
      const project = projectRepo || ''
      const fallback = chatRepo || ''
      const current = repo || ''
      // Project beats default as the thing to return to.
      const anchor = project
        ? { repo: project, source: 'project' }
        : fallback ? { repo: fallback, source: 'default' } : null
      const none = { tone: 'none', label: '', showBack: false, backTo: '', backLabel: '', anchor }
      if (!current) return none
      if (repoSource === 'project') {
        return { ...none, tone: 'anchor', label: '当前项目' }
      }
      if (repoSource === 'default') {
        return { ...none, tone: 'anchor', label: '默认' }
      }
      if (repoSource === 'team') {
        // The team is a legitimate place, so it never reads as a deviation;
        // from a project Session it still offers the one-step way back.
        const back = Boolean(project) && project !== current
        return { ...none, tone: 'anchor', label: '团队', showBack: back, backTo: back ? project : '', backLabel: back ? '← 回到当前项目' : '' }
      }
      // manual: a deviation, with the way back when an anchor exists
      const canGoBack = Boolean(anchor) && anchor.repo !== current
      return {
        ...none,
        tone: 'deviated',
        label: '已切换',
        showBack: canGoBack,
        backTo: canGoBack ? anchor.repo : '',
        backLabel: canGoBack ? (anchor.source === 'project' ? '← 回到当前项目' : '← 回到默认') : '',
      }
    }

    /**
     * The composer text for "draft a reply to this thread". Written as an
     * instruction from the user to the Agent in THIS Session, so the Agent
     * answers with everything the two of them have discussed here — that is
     * the whole point: the other side's question is isolated, this Agent is
     * not. The text itself bounds the task: draft only, no file edits, the
     * human sends. Nothing is relayed or woken; the user presses Enter.
     */
    /**
     * Shared repo facts for the three tabs (chat, branches, members). The
     * chat panel is the only writer; the other two subscribe so a deviation
     * made in the chat reads the same everywhere. Module-level so it survives
     * tab switches (each tab is its own React tree).
     */
    /**
     * Pinned-channel list toggle. Pure: takes the current list and a key,
     * returns the next list. Keys are `owner/repo#number`, scoped per repo so
     * the same number in two repos never collides.
     */
    function togglePinned(list, key) {
      const current = normalizePinned(list)
      return current.includes(key) ? current.filter((k) => k !== key) : [...current, key]
    }

    /** Keep only unique strings, in order — whatever localStorage or a caller hands us. */
    function normalizePinned(list) {
      if (!Array.isArray(list)) return []
      return [...new Set(list.filter((k) => typeof k === 'string' && k))]
    }

    /**
     * One-time move of this browser's local state from the plugin's former
     * storage prefix to `dsh-relay/`. Runs once per load; after it the old keys
     * are gone, so nothing else ever has to look at two places. Never throws.
     */
    function migrateStoragePrefix() {
      if (typeof localStorage === 'undefined') return
      // Match on the bare plugin prefix, not the slash: keys come in two
      // shapes — `dsh-github-chat/pinned` and `dsh-github-chat:last:<repo>` —
      // and both must keep their own separator.
      const OLD = 'dsh-github-chat'
      const NEW = 'dsh-relay'
      try {
        const movers = []
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i)
          if (k && (k === OLD || k.startsWith(OLD + '/') || k.startsWith(OLD + ':'))) movers.push(k)
        }
        for (const oldKey of movers) {
          const newKey = NEW + oldKey.slice(OLD.length)
          // A value already under the new key wins: the user has used the
          // renamed plugin, so do not roll them back to stale data.
          if (localStorage.getItem(newKey) === null) {
            const v = localStorage.getItem(oldKey)
            if (v !== null) localStorage.setItem(newKey, v)
          }
          localStorage.removeItem(oldKey)
        }
      } catch { /* private mode / quota: the stores below fall back to empty */ }
    }

    /** Read/write the pinned list in localStorage; silently a no-op without a window. */
    function pinnedStore() {
      const KEY = 'dsh-relay/pinned'
      const read = () => {
        try { return normalizePinned(JSON.parse(localStorage.getItem(KEY) || '[]')) } catch { return [] }
      }
      const write = (list) => {
        try { localStorage.setItem(KEY, JSON.stringify(normalizePinned(list))) } catch { /* private mode, quota: keep in memory */ }
      }
      return { read, write }
    }

    /** Same list mechanics as pinned, for the archive: `owner/repo#number` keys. */
    function toggleArchived(list, key) {
      return togglePinned(list, key)
    }

    /** Read/write the archived list in localStorage; its own key, separate from pinned. */
    function archivedStore() {
      const KEY = 'dsh-relay/archived'
      const read = () => {
        try { return normalizePinned(JSON.parse(localStorage.getItem(KEY) || '[]')) } catch { return [] }
      }
      const write = (list) => {
        try { localStorage.setItem(KEY, JSON.stringify(normalizePinned(list))) } catch { /* private mode, quota: keep in memory */ }
      }
      return { read, write }
    }

    /**
     * List order: pinned first, then subscribed, then everything else, then
     * archived last (when the archive is shown at all). Stable within a tier.
     */
    function sortForList(rows, isPinned, isArchived) {
      const tier = (r) => (isArchived(r.number) ? 3 : isPinned(r.number) ? 0 : r.subscribed ? 1 : 2)
      return rows.map((r, i) => [r, i]).sort((a, b) => tier(a[0]) - tier(b[0]) || a[1] - b[1]).map(([r]) => r)
    }

    /**
     * Project sidebar order: known refs first in the saved order, unknown refs
     * keep their original relative order afterwards. Stable and pure.
     */
    function orderProjects(list, order) {
      const rows = Array.isArray(list) ? list : []
      const pos = new Map((Array.isArray(order) ? order : []).map((r, i) => [r, i]))
      return rows.map((r, i) => [r, i])
        .sort((a, b) => {
          const ai = pos.has(a[0]) ? pos.get(a[0]) : Infinity
          const bi = pos.has(b[0]) ? pos.get(b[0]) : Infinity
          return ai === bi ? a[1] - b[1] : ai - bi
        })
        .map(([r]) => r)
    }

    /** Move `from` so it occupies `to`'s position in the list (the others shift). */
    function moveProjectInOrder(list, from, to) {
      const current = Array.isArray(list) ? list : []
      if (!from || !to || from === to) return current.slice()
      const target = current.indexOf(to)
      if (target < 0 || current.indexOf(from) < 0) return current.slice()
      const next = current.filter((r) => r !== from)
      next.splice(target, 0, from)
      return next
    }

    /** Split rows into what the list shows now and what the "已归档 · N" toggle hides. */
    function partitionByArchive(rows, isArchived) {
      const visible = []
      const archived = []
      for (const r of rows) (isArchived(r.number) ? archived : visible).push(r)
      return { visible, archived }
    }

    const repoStore = (() => {
      let facts = { repo: '', repoSource: '', projectRepo: '', chatRepo: '' }
      const listeners = new Set()
      // The chat panel registers the real "back to project" action here so the
      // branches / members tabs can offer the same one-step return without
      // knowing the chat panel's state setters.
      let backHandler = null
      const same = (a, b) => a.repo === b.repo && a.repoSource === b.repoSource && a.projectRepo === b.projectRepo && a.chatRepo === b.chatRepo
      return {
        get: () => facts,
        set(next) {
          const merged = { ...facts, ...next }
          if (same(merged, facts)) return
          facts = merged
          for (const l of listeners) l(facts)
        },
        subscribe(l) {
          listeners.add(l)
          return () => { listeners.delete(l) }
        },
        onBack(fn) {
          backHandler = typeof fn === 'function' ? fn : null
          return () => { if (backHandler === fn) backHandler = null }
        },
        back() {
          if (backHandler) backHandler()
          else {
            // No chat panel mounted: publish the anchor pick directly.
            const anchor = facts.projectRepo
              ? { repo: facts.projectRepo, source: 'project' }
              : facts.chatRepo ? { repo: facts.chatRepo, source: 'default' } : null
            if (!anchor) return
            facts = { ...facts, repo: anchor.repo, repoSource: anchor.source }
            for (const l of listeners) l(facts)
          }
        },
      }
    })()

    /** Cross-view jump channel: the left-panel inbox asks the chat panel to open a repo#number. */
    const inboxJumpStore = (() => {
      let target = null
      const listeners = new Set()
      return {
        get: () => target,
        set(next) {
          target = next || null
          for (const l of listeners) { try { l(target) } catch { /* ignore */ } }
        },
        subscribe(l) { listeners.add(l); return () => { listeners.delete(l) } },
      }
    })()

    /** Provider of a repo ref: explicit prefix wins, otherwise the configured default. */
    function repoProvider(repo, fallback) {
      const s = String(repo || '')
      if (s.startsWith('gitee:')) return 'gitee'
      if (s.startsWith('github:')) return 'github'
      return fallback === 'gitee' ? 'gitee' : 'github'
    }

    async function api(path, { method = 'GET', body } = {}) {
      const res = await fetch(API + path, {
        method,
        credentials: 'same-origin',
        headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      })
      let data = null
      try { data = await res.json() } catch { /* non-JSON */ }
      if (!res.ok) throw new Error((data && data.error) || `HTTP ${res.status}`)
      return data
    }

    /** Fire-and-forget local usage counter (Host stores only action names + timestamps). */
    function track(action) {
      try {
        if (typeof fetch !== 'function' || !action) return
        void fetch(API + '/usage', {
          method: 'POST', credentials: 'same-origin', keepalive: true,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action }),
        }).catch(() => {})
      } catch { /* usage must never break the UI */ }
    }

    const C = {
      base: 'var(--dsw-alias-bg-base)',
      layer1: 'var(--dsw-alias-bg-layer-1)',
      layer2: 'var(--dsw-alias-bg-layer-2)',
      border: 'var(--dsw-alias-border-l1)',
      border2: 'var(--dsw-alias-border-l2)',
      text: 'var(--dsw-alias-label-primary)',
      text2: 'var(--dsw-alias-label-secondary)',
      brand: 'var(--dsw-alias-brand-primary)',
      error: 'var(--dsw-alias-state-error-primary)',
    }

    // Deterministic pastel avatar per author (name -> colour pair).
    const AVATAR_TONES = [
      ['#e0edff', '#1d4ed8'], ['#ede9fe', '#6d28d9'], ['#fce7f3', '#be185d'],
      ['#d1fae5', '#047857'], ['#fef3c7', '#b45309'], ['#ffe4e6', '#be123c'],
      ['#e0f2fe', '#0369a1'], ['#ecfccb', '#4d7c0f'],
    ]
    function avatarTone(name) {
      let h = 0
      for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0
      return AVATAR_TONES[h % AVATAR_TONES.length]
    }

    const SAFE_URL = /^https?:\/\//i
    const REACTION_EMOJI = { '+1': '👍', '-1': '👎', laugh: '😄', hooray: '🎉', confused: '😕', heart: '❤️', rocket: '🚀', eyes: '👀' }
    const QUICK_REACTIONS = ['+1', 'heart', 'hooray', 'rocket', 'eyes']

    /**
     * Text we POST to wake the Agent: "@login /agent". The slash form is the
     * one we write — it sits naturally beside GitHub's own /assign, /close,
     * and it carries no emoji (DESIGN.md: no emoji as UI). mentionRoute still
     * READS 🤖 and :robot: so history and other people's habits keep working;
     * our Markdown renderer consumes any of the three and draws the Agent
     * avatar chip instead.
     */
    function agentMentionBody(login) {
      return '@' + String(login || '').trim() + ' /agent '
    }

    /** Parse inline Markdown to React nodes (safe: no innerHTML). */
    function renderInline(text, keyPrefix, mention) {
      const s = String(text ?? '')
      const out = []
      // Named groups keep the branches readable: an @mention optionally
      // carries the Agent mark (🤖 | :robot: | /agent) after OR before it.
      // The mark is a GitHub-side routing signal; here it is consumed and
      // the renderer draws the Agent avatar chip instead of the emoji.
      const re = /(?<code>`[^`]+`)|(?<link>\[(?<text>[^\]]+)\]\((?<href>[^)\s]+)\))|(?<strong>\*\*[^*]+\*\*)|(?<dunder>__[^_]+__)|(?<del>~~[^~]+~~)|(?<em>\*[^*\n]+\*)|(?<und>_[^_\n]+_)|(?<mentionAgent>@[A-Za-z0-9][A-Za-z0-9_.-]*\s*(?:🤖|:robot:|\/agent\b))|(?<agentMention>(?:🤖|:robot:|\/agent\b)\s*@[A-Za-z0-9][A-Za-z0-9_.-]*)|(?<mention>@[A-Za-z0-9][A-Za-z0-9_.-]*)|(?<agentCmd>\/agent\b)|(?<url>https?:\/\/[^\s<>()]+)/g
      const AGENT_MARK = /\s*(?:🤖|:robot:|\/agent\b)\s*/g
      const loginOf = (tok) => tok.replace(AGENT_MARK, '').replace(/^@/, '')
      let last = 0
      let m
      let i = 0
      while ((m = re.exec(s)) !== null) {
        if (m.index > last) out.push(s.slice(last, m.index))
        const g = m.groups
        const tok = m[0]
        if (g.code) out.push(h('code', { key: keyPrefix + '-c' + i, className: 'rl-inline-code' }, tok.slice(1, -1)))
        else if (g.link) {
          const href = SAFE_URL.test(g.href) ? g.href : null
          out.push(href
            ? h('a', { key: keyPrefix + '-l' + i, className: 'rl-md-link', href, target: '_blank', rel: 'noreferrer' }, g.text)
            : g.text)
        } else if (g.strong || g.dunder) out.push(h('strong', { key: keyPrefix + '-b' + i }, tok.slice(2, -2)))
        else if (g.del) out.push(h('del', { key: keyPrefix + '-s' + i }, tok.slice(2, -2)))
        else if (g.em || g.und) out.push(h('em', { key: keyPrefix + '-i' + i }, tok.slice(1, -1)))
        else if (g.mentionAgent || g.agentMention || g.mention) {
          const login = g.mention ? g.mention.slice(1) : loginOf(tok)
          const agent = Boolean(g.mentionAgent || g.agentMention)
          out.push(mention
            ? h('span', { key: keyPrefix + '-m' + i, className: 'rl-mention-wrap' }, mention(login, keyPrefix + '-m' + i, agent))
            : h('span', { key: keyPrefix + '-m' + i, className: 'rl-mention' }, '@' + login))
        } else if (g.agentCmd) {
          out.push(h('span', { key: keyPrefix + '-a' + i, className: 'rl-agent-command', title: '唤醒 Agent 的指令' },
            h(SparkIcon, { size: 11 }), h('span', null, '/agent')))
        } else if (g.url) {
          out.push(h('a', { key: keyPrefix + '-u' + i, className: 'rl-md-link', href: tok, target: '_blank', rel: 'noreferrer' }, tok))
        }
        last = m.index + tok.length
        i++
      }
      if (last < s.length) out.push(s.slice(last))
      return out
    }

    /** Block-level Markdown: fenced code, quotes, lists, headings, paragraphs. */
    function renderMarkdown(text, prefix = 'md', { mention } = {}) {
      const src = String(text ?? '').replace(/\r\n?/g, '\n')
      const lines = src.split('\n')
      const out = []
      let i = 0
      let bk = 0
      while (i < lines.length) {
        const line = lines[i]
        if (/^\s*```/.test(line)) {
          const code = []
          i++
          while (i < lines.length && !/^\s*```/.test(lines[i])) { code.push(lines[i]); i++ }
          if (i < lines.length) i++
          out.push(h('pre', { key: prefix + 'code' + bk++, className: 'rl-codeblock' }, h('code', null, code.join('\n'))))
          continue
        }
        if (/^\s*>\s?/.test(line)) {
          const quote = []
          while (i < lines.length && /^\s*>\s?/.test(lines[i])) { quote.push(lines[i].replace(/^\s*>\s?/, '')); i++ }
          out.push(h('blockquote', { key: prefix + 'quote' + bk++, className: 'rl-md-quote' },
            quote.map((l, idx) => h('div', { key: idx }, renderInline(l, prefix + 'q' + bk + '-' + idx, mention)))))
          continue
        }
        if (/^\s*[-*+]\s+/.test(line)) {
          const items = []
          while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*[-*+]\s+/, '')); i++ }
          out.push(h('ul', { key: prefix + 'ul' + bk++, className: 'rl-md-list' },
            items.map((it, idx) => h('li', { key: idx }, renderInline(it, prefix + 'u' + bk + '-' + idx, mention)))))
          continue
        }
        if (/^\s*\d+\.\s+/.test(line)) {
          const items = []
          while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*\d+\.\s+/, '')); i++ }
          out.push(h('ol', { key: prefix + 'ol' + bk++, className: 'rl-md-list' },
            items.map((it, idx) => h('li', { key: idx }, renderInline(it, prefix + 'o' + bk + '-' + idx, mention)))))
          continue
        }
        if (/^\s*#{1,4}\s+/.test(line)) {
          const txt = line.replace(/^\s*#{1,4}\s+/, '')
          out.push(h('div', { key: prefix + 'h' + bk++, className: 'rl-md-heading' }, renderInline(txt, prefix + 'h' + bk, mention)))
          i++
          continue
        }
        if (!line.trim()) { i++; continue }
        const para = []
        while (i < lines.length && lines[i].trim()
          && !/^\s*(```|>|[-*+]\s+|\d+\.\s+|#{1,4}\s+)/.test(lines[i])) { para.push(lines[i]); i++ }
        if (para.length === 0) { out.push(lines[i]); i++; continue }
        const children = []
        para.forEach((l, idx) => {
          if (idx > 0) children.push(h('br', { key: 'br' + idx }))
          children.push(...renderInline(l, prefix + 'p' + bk + '-' + idx, mention))
        })
        out.push(h('p', { key: prefix + 'p' + bk++, className: 'rl-md-p' }, children))
      }
      return out.length ? out : ['']
    }

    function SendIcon({ size }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
        h('path', { d: 'M22 2 11 13' }),
        h('path', { d: 'M22 2 15 22l-4-9-9-4Z' }),
      )
    }

    /** Four-point spark: "let the Agent write this". */
    function SparkIcon({ size }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
        h('path', { d: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z' }),
        h('path', { d: 'M19 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7Z' }),
      )
    }

    /** Person outline with a "+" — invite someone in. */
    function InviteIcon({ size = 15 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
        h('circle', { cx: 9, cy: 8, r: 3.5 }),
        h('path', { d: 'M3 20a6 6 0 0 1 12 0' }),
        h('path', { d: 'M18 9v6M15 12h6' }),
      )
    }

    function PinIcon({ size = 15 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
        h('path', { d: 'M12 17v5' }),
        h('path', { d: 'M9 10.76V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v5.76a4 4 0 0 0 1.47 3.11l.53.38V16H5v-1.75l.53-.38A4 4 0 0 0 9 10.76Z' }),
      )
    }

    function CloseIcon({ size = 15 }) {
      return h(LineIcon, { size },
        h('circle', { cx: 12, cy: 12, r: 8 }),
        h('path', { d: 'M9 9l6 6M15 9l-6 6' }),
      )
    }
    function ReopenIcon({ size = 15 }) {
      return h(LineIcon, { size },
        h('path', { d: 'M4 12a8 8 0 1 0 2.4-5.7' }),
        h('path', { d: 'M4 4v4h4' }),
      )
    }
    function ArchiveIcon({ size = 15 }) {
      return h(LineIcon, { size },
        h('rect', { x: 3, y: 4, width: 18, height: 4, rx: 1 }),
        h('path', { d: 'M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8M9 12h6' }),
      )
    }

    function ChatIcon({ size }) {
      const s = size || 18
      return h('svg', {
        width: s, height: s, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true,
      },
        h('path', {
          d: 'M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v7A2.5 2.5 0 0 1 17.5 15H12l-4 3.5V15H6.5A2.5 2.5 0 0 1 4 12.5z',
          stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round',
        }),
        h('circle', { cx: 8.5, cy: 9, r: 1.2, fill: 'currentColor' }),
        h('circle', { cx: 12, cy: 9, r: 1.2, fill: 'currentColor' }),
        h('circle', { cx: 15.5, cy: 9, r: 1.2, fill: 'currentColor' }),
      )
    }

    /** Brand mark: two speech bubbles passing a spark (matches icon.svg). */
    function RelayMark({ size = 28, className }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 64 64', className,
        'aria-hidden': 'true', focusable: 'false',
      },
        h('rect', { width: 64, height: 64, rx: 16, fill: '#1C2B4A' }),
        h('rect', { x: 7, y: 9, width: 32, height: 22, rx: 11, fill: '#FFF4E6' }),
        h('path', { d: 'M14 30v11q0 2.6 2.3.8L26 32Z', fill: '#FFF4E6' }),
        h('circle', { cx: 17, cy: 20, r: 2.5, fill: '#1C2B4A' }),
        h('circle', { cx: 23, cy: 20, r: 2.5, fill: '#1C2B4A' }),
        h('circle', { cx: 29, cy: 20, r: 2.5, fill: '#1C2B4A' }),
        h('rect', { x: 23, y: 25, width: 37, height: 27, rx: 13.5, fill: '#1C2B4A' }),
        h('path', { d: 'M44 45.5h4l5 14.5L33 50Z', fill: '#1C2B4A' }),
        h('rect', { x: 25, y: 27, width: 32, height: 22, rx: 11, fill: '#FF8F73' }),
        h('path', { d: 'M46 47l3.5 11L36.5 49Z', fill: '#FF8F73' }),
        h('path', { d: 'M41 30.5l2.4 5.1 5.1 2.4-5.1 2.4L41 45.5l-2.4-5.1L33.5 38l5.1-2.4Z', fill: '#FFF4E6' }),
      )
    }

    /** Shared svg shell for the 1.8-stroke linear set (SendIcon's family). */
    function LineIcon({ size, className, children }) {
      return h('svg', {
        width: size || 15, height: size || 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', focusable: 'false',
        className,
      }, children)
    }
    /** Thread/replies glyph: a speech bubble with a nested reply tail. */
    function ThreadIcon({ size, className }) {
      return h(LineIcon, { size: size || 14, className },
        h('path', { d: 'M4 5.5A2.5 2.5 0 0 1 6.5 3h8A2.5 2.5 0 0 1 17 5.5v5a2.5 2.5 0 0 1-2.5 2.5H10l-3.5 3v-3h0A2.5 2.5 0 0 1 4 10.5z' }),
        h('path', { d: 'M20.5 9.5v4a2.5 2.5 0 0 1-2.5 2.5h-1.5l-2.5 2v-2' }),
      )
    }
    function BoldIcon() {
      return h(LineIcon, null, h('path', { d: 'M7 4h6a3.5 3.5 0 0 1 0 7H7zM7 11h7a3.5 3.5 0 0 1 0 7H7z' }))
    }
    function ItalicIcon() {
      return h(LineIcon, null, h('path', { d: 'M10 4h8M6 20h8M14 4l-4 16' }))
    }
    function CodeIcon() {
      return h(LineIcon, null, h('path', { d: 'M8 6l-5 6 5 6M16 6l5 6-5 6' }))
    }
    function AtIcon() {
      return h(LineIcon, null,
        h('circle', { cx: 12, cy: 12, r: 3.5 }),
        h('path', { d: 'M15.5 12v1.5a2.5 2.5 0 0 0 5 0V12a8.5 8.5 0 1 0-3.3 6.7' }),
      )
    }
    /** Message-action set (same 1.8 linear family). */
    function ReplyIcon() {
      return h(LineIcon, null, h('path', { d: 'M9 10 4 15l5 5' }), h('path', { d: 'M4 15h9a7 7 0 0 0 7-7V4' }))
    }
    function QuoteIcon() {
      return h(LineIcon, null, h('path', { d: 'M9 7H5v4h4v3a3 3 0 0 1-3 3' }), h('path', { d: 'M19 7h-4v4h4v3a3 3 0 0 1-3 3' }))
    }
    function LinkIcon() {
      return h(LineIcon, null, h('path', { d: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1' }), h('path', { d: 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1' }))
    }
    function EditIcon() {
      return h(LineIcon, null, h('path', { d: 'M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z' }), h('path', { d: 'M13.5 6.5l3 3' }))
    }
    function TrashIcon() {
      return h(LineIcon, null, h('path', { d: 'M5 7h14M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2' }))
    }
    function GearIcon({ size = 15 }) {
      return h(LineIcon, { size },
        h('circle', { cx: 12, cy: 12, r: 3 }),
        h('path', {
          d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
        }),
      )
    }
    function MoreIcon() {
      return h(LineIcon, null,
        h('circle', { cx: 5, cy: 12, r: 1.4, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 12, cy: 12, r: 1.4, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 19, cy: 12, r: 1.4, fill: 'currentColor', stroke: 'none' }),
      )
    }
    function SmilePlusIcon() {
      return h(LineIcon, null,
        h('circle', { cx: 10.5, cy: 11.5, r: 7 }),
        h('path', { d: 'M7.5 13a3.5 3.5 0 0 0 6 0M8 9.5h.01M13 9.5h.01' }),
        h('path', { d: 'M19 3v5M16.5 5.5h5' }),
      )
    }

    function when(iso) {
      if (!iso) return ''
      const d = new Date(iso)
      if (Number.isNaN(d.getTime())) return String(iso)
      return d.toLocaleString()
    }

    /**
     * Compact time for the message author row. Under an hour reads relative
     * ("刚刚" / "N 分钟前"); earlier today reads as clock time; yesterday or
     * older within 24h reads "N 小时前"; beyond that adds the date (year
     * only when it differs). Calendar day wins over the hour bucket, as in
     * Slack — a 13-hour-old 08:05 this morning still reads "08:05".
     * Invalid or missing input renders as empty — never "Invalid Date".
     */
    function relativeWhen(iso, now = Date.now()) {
      if (!iso) return ''
      const d = new Date(iso)
      const t = d.getTime()
      if (Number.isNaN(t)) return ''
      const diff = Math.max(0, now - t)
      const min = Math.floor(diff / 60000)
      if (min < 1) return '刚刚'
      if (min < 60) return min + ' 分钟前'
      const pad = (n) => String(n).padStart(2, '0')
      const n = new Date(now)
      if (d.toDateString() === n.toDateString()) return pad(d.getHours()) + ':' + pad(d.getMinutes())
      const hr = Math.floor(min / 60)
      if (hr < 24) return hr + ' 小时前'
      const clock = pad(d.getHours()) + ':' + pad(d.getMinutes())
      const md = pad(d.getMonth() + 1) + '-' + pad(d.getDate())
      if (d.getFullYear() === n.getFullYear()) return md + ' ' + clock
      return d.getFullYear() + '-' + md + ' ' + clock
    }

    const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六']

    /**
     * Where day pills go in the root-message list: Map<rootIndex, label> for
     * the first root of each calendar day. Labels: 今天 / 昨天 / M月D日 周X,
     * with the year only when it differs from now. Roots with an unusable
     * date are skipped (no pill) rather than crashing the timeline.
     */
    /**
     * The provider web URL for a repo reference. Repo refs are `owner/name`
     * optionally prefixed `github:` or `gitee:`; the prefix picks the host
     * and is not part of the path. Empty repo → no URL.
     */
    function repoWebUrl(repo) {
      const r = String(repo || '').trim()
      if (!r) return ''
      let host = 'https://github.com'
      let path = r
      if (r.startsWith('gitee:')) { host = 'https://gitee.com'; path = r.slice('gitee:'.length) }
      else if (r.startsWith('github:')) { path = r.slice('github:'.length) }
      return host + '/' + path.replace(/^\/+/, '')
    }

    /**
     * Authorship marks for one message. An Agent-drafted reply is posted
     * under the user's own account (their token), so the name and avatar
     * stay theirs; the row only gains an "Agent" mark. Grouping never hides
     * the mark — it moves to the row when the head is collapsed.
     */
    function messageMarks(c, { grouped = false } = {}) {
      return { author: c && c.author, agent: Boolean(c && c.agent), grouped }
    }

    /**
     * What the user card shows for one author. Pure. A collaborator resolves
     * to their profile (avatar, display name, URL) from the members list; a
     * non-collaborator gets a profile URL from the provider base and no
     * avatar — the UI falls back to the initial disc.
     */
    function userCardFacts(login, comments, members, providerBase) {
      const who = String(login || '').trim()
      if (!who) return null
      const list = Array.isArray(comments) ? comments : []
      const messageCount = list.filter((c) => c && c.author === who).length
      const m = (Array.isArray(members) ? members : []).find((x) => x && x.login === who)
      const base = String(providerBase || 'https://github.com').replace(/\/+$/, '')
      return {
        login: who,
        displayName: (m && m.name) || who,
        avatarUrl: (m && m.avatarUrl) || '',
        profileUrl: (m && m.url) || base + '/' + who,
        isMember: Boolean(m),
        messageCount,
      }
    }

    /**
     * Which per-thread actions a ThreadView gets. Pure: the mode and the
     * thread decide, the panel only supplies the handlers.
     *
     * Two different things, deliberately separate:
     *   archive (local) — "I am done looking at this". A personal list
     *     preference in this browser's localStorage; exists for channels and
     *     issues alike, needs no permission on the repo.
     *   close (GitHub) — the issue/PR's real state, visible to everyone, needs
     *     push on the repo (`canWrite`). Never offered for a channel, where
     *     closing the underlying issue would just make it vanish for everyone.
     */
    /**
     * Tooltip for the thread's "open on the provider" link. A private repo
     * 404s in a browser that is not signed in (GitHub hides private repos
     * behind 404, not 403) — say so up front instead of letting the user
     * think the plugin produced a broken link.
     */
    function openLinkTitle({ provider = 'github', private: isPrivate, login } = {}) {
      const name = provider === 'gitee' ? 'Gitee' : 'GitHub'
      if (!isPrivate) return '在 ' + name + ' 打开'
      const who = login ? '（登录 ' + login + '）' : ''
      return '在 ' + name + ' 打开 — 私有仓库，浏览器需已登录' + who
    }

    function threadActions(mode, thread, h) {
      const t = thread || {}
      const arch = { onArchive: h.onArchive || (() => {}), archived: Boolean(h.archived) }
      if (mode === 'channels') {
        return {
          channel: {
            onEdit: h.onEdit || (() => {}),
            onInvite: h.onInvite || (() => {}),
            inviteNote: h.inviteNote || '',
            inviting: Boolean(h.inviting),
            org: h.org || null,
            onInviteEmail: h.onInviteEmail || null,
            collaborators: Array.isArray(h.collaborators) ? h.collaborators : [],
            members: Array.isArray(t.assignees) ? t.assignees : [],
            pinned: Boolean(h.pinned),
            onTogglePin: h.onTogglePin || (() => {}),
            subscribed: Boolean(h.subscribed),
            onToggleSub: h.onToggleSub || null,
            ...arch,
            canClose: false,
          },
          issue: null,
        }
      }
      return {
        channel: null,
        issue: {
          closed: t.state === 'closed' || t.state === 'rejected',
          isPull: Boolean(t.isPull),
          onToggle: h.onToggleState || (() => {}),
          canClose: h.canWrite !== false,
          ...arch,
        },
      }
    }

    /**
     * Text for the composer's reply banner. A channel has many messages per
     * author, so the author alone does not say what is being answered — show
     * the message itself (one line, clipped), like Slack quotes the parent.
     */
    function replyBannerLabel(target) {
      const author = String((target && target.author) || '').trim()
      const body = String((target && target.body) || '').replace(/\s+/g, ' ').trim()
      if (!body) return author ? '回复 ' + author : '回复'
      const MAX = 80
      const clipped = body.length > MAX ? body.slice(0, MAX - 1).trimEnd() + '…' : body
      return (author ? author + '：' : '') + clipped
    }

    /**
     * Body to POST for a message. A reply starts with "@author" so GitHub
     * notifies the person being answered — the hidden reply marker alone
     * never triggers a notice. parseReplyMarker drops this prefix on read.
     * Non-replies, replies without a known author, and drafts that already
     * open with that mention are returned untouched.
     */
    function replyBody(draft, replyTo, replyAuthor) {
      const text = String(draft ?? '')
      const author = String(replyAuthor || '').trim()
      if (replyTo == null || !author || text.startsWith('@' + author)) return text
      return '@' + author + ' ' + text
    }

    /**
     * Day separators between root messages. Like Slack, a pill only marks a
     * transition: never before the first message, and never between two
     * messages on the same calendar day.
     */
    /** True when both thread numbers address the same issue/channel. */
    function sameSelection(a, b) {
      return a != null && b != null && String(a) === String(b)
    }

    function dayDividers(roots, now = Date.now()) {
       const out = new Map()
       const n = new Date(now)
       const today = new Date(n.getFullYear(), n.getMonth(), n.getDate())
       let prevKey = null
       for (let i = 0; i < (roots ? roots.length : 0); i++) {
         const d = new Date(roots[i] && roots[i].createdAt)
         if (Number.isNaN(d.getTime())) continue
         const key = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate()
         if (key === prevKey) continue
         const isFirst = prevKey === null
         prevKey = key
         if (isFirst) continue
         const day = new Date(d.getFullYear(), d.getMonth(), d.getDate())
        const diffDays = Math.round((today - day) / 86400000)
         if (diffDays === 0) { out.set(i, '今天'); continue }
         if (diffDays === 1) { out.set(i, '昨天'); continue }
         const md = (d.getMonth() + 1) + '月' + d.getDate() + '日'
         const wd = '周' + WEEKDAY[d.getDay()]
         out.set(i, d.getFullYear() === n.getFullYear() ? md + ' ' + wd : d.getFullYear() + '年' + md + ' ' + wd)
       }
       return out
    }

    const CSS = `
.rl-root {
  --rl-paper: var(--dsw-alias-bg-base);
  --rl-panel: var(--dsw-alias-bg-layer-1);
  --rl-wash: var(--dsw-alias-bg-layer-2);
  --rl-ink: var(--dsw-alias-label-primary);
  --rl-muted: var(--dsw-alias-label-secondary);
  --rl-rule: var(--dsw-alias-border-l1);
  --rl-rule-strong: var(--dsw-alias-border-l2);
  --rl-accent: var(--dsw-alias-brand-primary);
  --rl-on-accent: var(--dsw-alias-label-primary-foreground, #fff);
  --rl-danger: var(--dsw-alias-state-error-primary);
  --rl-fill: var(--dsw-alias-button-primary-fill);
  --rl-fill-hover: var(--dsw-alias-button-primary-hover, var(--dsw-alias-button-primary-fill));
  --rl-hover: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2));
  --rl-active: var(--dsw-alias-interactive-bg-active, var(--dsw-alias-bg-layer-2));
  --rl-mono: ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace;
  /* Soft Wave aliases */
  --rl-bg: var(--rl-paper);
  --rl-surface: var(--rl-panel);
  --rl-surface-2: var(--rl-wash);
  container-type: inline-size; container-name: ghc;
  display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0; box-sizing: border-box;
  background: var(--rl-paper); color: var(--rl-ink);
  font-size: 13px; line-height: 1.45; text-align: left;
  -webkit-font-smoothing: antialiased;
}
.rl-root *, .rl-root *::before, .rl-root *::after { box-sizing: border-box; }
.rl-root :where(button, input, select, textarea) { font: inherit; color: inherit; }
.rl-root ::selection { background: var(--rl-accent); color: var(--rl-on-accent); }
.rl-grow { flex: 1; min-width: 0; }
.rl-meta { color: var(--rl-muted); font-family: var(--rl-mono); font-size: 10.5px; line-height: 1.5; font-variant-numeric: tabular-nums; }
.rl-scroll, .rl-list, .rl-members, .rl-branch-list { scrollbar-width: thin; scrollbar-color: var(--rl-rule-strong) transparent; }

/* ---- masthead ---- */
.rl-header { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; min-width: 0; padding: 12px 16px 10px; border-bottom: 1px solid var(--rl-rule-strong); flex-shrink: 0; background: var(--rl-paper); }
.rl-header > svg { color: var(--rl-accent); flex: 0 0 auto; }
.rl-title { margin: 0; font-size: 15px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.2; white-space: nowrap; }
/* Signed-in identity: quiet status text, deliberately not a control (no hover). */
.rl-identity { flex: 0 1 auto; min-width: 0; max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--rl-muted); font-size: 11.5px; font-weight: 500; letter-spacing: 0; }
/* Sits at the end of the workspace row now that the view has no title bar. */
.rl-workspace .rl-identity { flex: 0 1 auto; margin-left: auto; font-size: 11px; }
.rl-viewer { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 150px; font-size: 10px; }
.rl-seg { display: inline-flex; align-items: stretch; gap: 0; padding: 0; background: transparent; }
.rl-seg-btn { appearance: none; border: 0; border-bottom: 2px solid transparent; margin-bottom: -1px; background: transparent; color: var(--rl-muted); font-size: 12px; font-weight: 600; padding: 6px 10px; border-radius: 0; cursor: pointer; transition: color 120ms ease-out, border-color 120ms ease-out; white-space: nowrap; }
.rl-seg-btn:hover { color: var(--rl-ink); }
.rl-seg-btn.is-active { color: var(--rl-ink); border-bottom-color: var(--rl-accent); }
.rl-seg-btn:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 2px; }

/* ---- controls ---- */
.rl-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 30px; padding: 5px 12px; border-radius: 6px; border: 1px solid var(--rl-rule-strong); background: var(--rl-panel); color: var(--rl-ink); font-size: 12px; font-weight: 600; line-height: 1.4; cursor: pointer; white-space: nowrap; transition: background-color 120ms ease-out, border-color 120ms ease-out, opacity 120ms ease-out; }
.rl-btn:hover:not(:disabled) { background: var(--rl-hover); }
.rl-btn:active:not(:disabled) { background: var(--rl-active); }
.rl-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.rl-btn:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 2px; }
.rl-btn-primary { background: var(--rl-fill); border-color: var(--rl-fill); color: var(--rl-on-accent); font-weight: 700; min-height: 32px; padding: 6px 18px; }
.rl-btn-primary:hover:not(:disabled) { background: var(--rl-fill-hover); border-color: var(--rl-fill-hover); }
.rl-btn-ghost { background: transparent; border-color: transparent; color: var(--rl-muted); }
.rl-btn-ghost:hover:not(:disabled) { color: var(--rl-ink); background: var(--rl-hover); }
.rl-link { color: var(--rl-accent); text-decoration: none; font-size: 12px; }
.rl-link:hover { text-decoration: underline; }
.rl-link:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 2px; border-radius: 2px; }

/* ---- two-pane index ---- */
.rl-body { display: flex; flex: 1; min-height: 0; min-width: 0; }
.rl-sidebar { width: 232px; flex: 0 0 232px; display: flex; flex-direction: column; min-height: 0; min-width: 0; border-right: 1px solid var(--rl-rule); background: var(--rl-panel); }
.rl-sidebar-head { display: flex; flex-direction: column; gap: 10px; padding: 12px 14px; border-bottom: 1px solid var(--rl-rule); flex-shrink: 0; }
.rl-col { display: flex; flex-direction: column; gap: 8px; }
.rl-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.rl-repo { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10.5px; }
.rl-sidebar-head .rl-meta { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rl-select, .rl-input { width: 100%; min-width: 0; padding: 7px 9px; border-radius: 6px; border: 1px solid var(--rl-rule-strong); background: var(--rl-paper); color: var(--rl-ink); font-size: 12px; line-height: 1.4; }
.rl-input::placeholder, .rl-textarea::placeholder { color: var(--rl-muted); opacity: 0.8; }
.rl-select:focus-visible, .rl-input:focus-visible, .rl-textarea:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 1px; }

/* ---- repo status strip: anchor vs deviation ----
   Structure here; surface/radius in the Soft Wave layer below. Anchor = solid
   dot + ink name; deviation = hollow dot + muted name. */
.rl-repo-strip { display: flex; align-items: center; gap: 8px; min-width: 0; transition: background-color 120ms ease-out; }
.rl-repo-dot { flex: 0 0 auto; width: 6px; height: 6px; border-radius: 50%; background: var(--rl-accent); box-shadow: none; }
.rl-repo-line { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.rl-repo-name { font-family: var(--rl-mono); font-size: 12px; font-weight: 600; line-height: 1.35; color: var(--rl-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; transition: color 120ms ease-out; }
a.rl-repo-name { text-decoration: none; cursor: pointer; }
a.rl-repo-name:hover { color: var(--rl-accent); text-decoration: underline; text-underline-offset: 2px; }
a.rl-repo-name:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 2px; border-radius: 3px; }
.rl-repo-tag { flex: 0 0 auto; }
.rl-repo-src { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rl-repo-back { flex: 0 0 auto; min-height: 24px; padding: 2px 8px; font-size: 11px; color: var(--rl-accent); }
.rl-repo-back:hover:not(:disabled) { color: var(--rl-ink); }
/* deviation: drop every cue one step — hollow dot, muted name, hairline instead of accent */
.rl-repo-strip.is-deviated .rl-repo-dot { background: transparent; box-shadow: inset 0 0 0 1.5px var(--rl-muted); }
.rl-repo-strip.is-deviated .rl-repo-name { color: var(--rl-muted); font-weight: 500; }
/* the header variant (branches / members tabs) is a single quiet line */
.rl-repo-strip.rl-repo-strip--inline { flex: 0 1 auto; min-width: 0; max-width: 50%; }
.rl-repo-strip--inline .rl-repo-name { font-size: 11px; font-weight: 500; }

/* ---- workspace picker (the single switcher in the chat sidebar) ----
   Select carries the strip's look: solid dot = anchor, hollow = manual. */
.rl-workspace { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.rl-workspace .rl-row { gap: 8px; }
.rl-workspace .rl-repo-dot { margin-left: 2px; }
.rl-workspace-select { flex: 1 1 auto; width: auto; min-width: 0; max-width: 100%; padding: 6px 9px; font-family: var(--rl-mono); font-size: 11.5px; font-weight: 600; }
.rl-workspace.is-deviated .rl-repo-dot { background: transparent; box-shadow: inset 0 0 0 1.5px var(--rl-muted); }
.rl-workspace.is-deviated .rl-workspace-select { color: var(--rl-muted); font-weight: 500; }
.rl-workspace-note { padding-left: 16px; display: flex; align-items: center; gap: 4px; min-height: 16px; }
.rl-workspace-note .rl-repo-back { padding: 0 4px; min-height: 0; font-size: inherit; }
.rl-workspace-manual .rl-input { flex: 1 1 auto; min-width: 0; font-family: var(--rl-mono); font-size: 11px; }

/* ---- ledger rows ---- */
.rl-list { flex: 1; overflow-y: auto; min-height: 0; padding: 0; display: flex; flex-direction: column; gap: 0; }
.rl-item { appearance: none; display: flex; flex-direction: column; align-items: stretch; width: 100%; text-align: left; gap: 3px; padding: 10px 14px 10px 12px; border: 0; border-bottom: 1px solid var(--rl-rule); border-left: 3px solid transparent; border-radius: 0; background: transparent; color: var(--rl-ink); font-size: 13px; cursor: pointer; transition: background-color 120ms ease-out, border-color 120ms ease-out; }
.rl-item:hover { background: var(--rl-hover); }
.rl-item.is-active { background: var(--rl-wash); border-left-color: var(--rl-accent); }
.rl-item:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: -2px; }
.rl-item-kicker { display: flex; align-items: center; gap: 6px; min-width: 0; }
.rl-num { color: var(--rl-muted); font-family: var(--rl-mono); font-size: 10.5px; font-variant-numeric: tabular-nums; }
.rl-badge { display: inline-flex; align-items: center; padding: 0 5px; border: 1px solid var(--rl-rule-strong); border-radius: 3px; color: var(--rl-muted); font-family: var(--rl-mono); font-size: 9.5px; font-weight: 500; line-height: 1.6; white-space: nowrap; text-transform: uppercase; letter-spacing: 0.04em; }
.rl-item-title { font-weight: 600; font-size: 13px; letter-spacing: -0.01em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ---- transcript ---- */
.rl-main-slot { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.rl-main { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
/* One pane, internal navigation. */
.rl-shell { display: flex; flex-direction: column; flex: 1; min-height: 0; min-width: 0; }
.rl-shell-nav { display: flex; align-items: center; gap: 2px; padding: 6px 10px 0; border-bottom: 1px solid var(--rl-rule); flex-shrink: 0; overflow-x: auto; scrollbar-width: none; }
.rl-shell-nav::-webkit-scrollbar { display: none; }
.rl-settings-links { display: flex; flex-wrap: wrap; gap: 6px; }
.rl-shell-tab { appearance: none; border: 0; background: transparent; color: var(--rl-muted); font-size: 12px; font-weight: 600; padding: 6px 9px 8px; border-radius: 8px 8px 0 0; cursor: pointer; white-space: nowrap; border-bottom: 2px solid transparent; margin-bottom: -1px; transition: color 120ms ease-out, border-color 120ms ease-out; }
.rl-shell-tab:hover { color: var(--rl-ink); }
.rl-shell-tab.is-active { color: var(--rl-ink); border-bottom-color: var(--rl-accent); }
.rl-shell-tab:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: -2px; }
.rl-shell-sep { width: 1px; align-self: stretch; margin: 4px 6px 6px; background: var(--rl-rule); }
.rl-shell-body { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; }
.rl-shell { position: relative; }
.rl-settings-fab { position: absolute; left: 10px; bottom: 10px; z-index: 7; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 1px solid var(--rl-rule); border-radius: 999px; background: var(--rl-panel); color: var(--rl-muted); cursor: pointer; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06); transition: color 120ms ease-out, border-color 120ms ease-out; }
.rl-settings-fab:hover, .rl-settings-fab.is-active { color: var(--rl-accent); border-color: var(--rl-accent); }
.rl-settings-fab:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 2px; }
.rl-settings-fab svg { display: block; }
.rl-settings-page { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; background: var(--rl-paper); }
.rl-settings-header { display: flex; align-items: center; gap: 8px; padding: 12px 18px; border-bottom: 1px solid var(--rl-rule); flex-shrink: 0; }
.rl-settings-body { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 18px 54px; display: flex; flex-direction: column; gap: 18px; }
.rl-settings-section { display: flex; flex-direction: column; gap: 8px; }
.rl-lang-opts { display: flex; flex-wrap: wrap; gap: 6px; }
.rl-lang-btn.is-active { background: var(--rl-accent); color: #fff; }
.rl-lang-btn.is-active:hover:not(:disabled) { background: var(--rl-accent-hover); }
.rl-settings-section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.rl-setting-row { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid var(--rl-rule); border-radius: 10px; background: var(--rl-panel); }
.rl-setting-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.rl-setting-label { font-size: 12.5px; font-weight: 600; color: var(--rl-ink); }
.rl-setting-ok { font-size: 11px; color: var(--rl-accent); }
.rl-setting-off { font-size: 11px; color: var(--rl-muted); }
.rl-settings-repos { display: flex; flex-wrap: wrap; gap: 5px; }
.rl-settings-repo { display: inline-flex; align-items: center; padding: 2px 7px; border-radius: 999px; background: var(--rl-tint); color: var(--rl-accent); font-size: 10.5px; font-weight: 600; }
.rl-settings-add-repo { display: flex; gap: 6px; align-items: center; }
.rl-settings-add-repo .rl-input { flex: 1; min-width: 0; height: 28px; padding: 0 8px; font-size: 11.5px; }
.rl-usage-list { display: flex; flex-direction: column; border: 1px solid var(--rl-rule); border-radius: 10px; background: var(--rl-panel); padding: 6px 10px; }
.rl-usage-total { padding: 4px 2px 6px; color: var(--rl-muted); font-size: 11px; }
.rl-usage-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 5px 2px; border-top: 1px solid var(--rl-rule); font-size: 12px; }
.rl-usage-label { color: var(--rl-ink); }
.rl-usage-count { color: var(--rl-accent); font-weight: 700; font-variant-numeric: tabular-nums; }
.rl-thread-head { display: flex; flex-direction: column; gap: 5px; padding: 14px 18px 12px; border-bottom: 1px solid var(--rl-rule-strong); flex-shrink: 0; background: var(--rl-paper); }
.rl-thread-title { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 16px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.3; overflow-wrap: anywhere; }
.rl-thread-title .rl-grow { min-width: 0; }
.rl-title-link { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 6px; color: var(--rl-muted); font-size: 13px; line-height: 1; text-decoration: none; }
.rl-title-link:hover { color: var(--rl-ink); background: var(--rl-hover); }
.rl-title-link:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 1px; }
.rl-thread-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px; }
.rl-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 0 18px 18px; scroll-behavior: smooth; }
.rl-topic { color: var(--rl-muted); font-size: 12.5px; line-height: 1.5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.rl-topic-body { margin: 14px 0 4px; padding: 12px 14px; border: 1px solid var(--rl-rule); border-left: 2px solid var(--rl-accent); border-radius: 0 8px 8px 0; background: var(--rl-panel); color: inherit; font-size: inherit; white-space: normal; }
.rl-divider { display: flex; align-items: center; gap: 10px; margin: 16px 0 0; color: var(--rl-muted); font-family: var(--rl-mono); font-size: 10px; letter-spacing: 0.06em; text-transform: uppercase; font-variant-numeric: tabular-nums; }
.rl-divider::before, .rl-divider::after { content: ""; flex: 1; height: 1px; background: var(--rl-rule); }
.rl-msg { position: relative; padding: 12px 0 12px 14px; border-bottom: 1px solid var(--rl-rule); }
.rl-msg::before { content: ""; position: absolute; left: 0; top: 17px; width: 4px; height: 4px; border-radius: 50%; background: var(--rl-rule-strong); }
.rl-msg-head { display: flex; align-items: baseline; gap: 10px; min-width: 0; }
.rl-author { font-family: var(--rl-mono); font-weight: 600; font-size: 11.5px; letter-spacing: -0.01em; }
.rl-body-text { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.6; font-size: 13px; }
.rl-msg .rl-body-text { margin-top: 3px; }

/* ---- composer ---- */
.rl-composer { display: flex; flex-direction: column; gap: 8px; padding: 10px 18px 14px; border-top: 1px solid var(--rl-rule-strong); flex-shrink: 0; background: var(--rl-panel); }
.rl-composer-head { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
.rl-composer-hint { color: var(--rl-muted); font-family: var(--rl-mono); font-size: 10px; white-space: nowrap; }
.rl-textarea { width: 100%; min-height: 72px; max-height: 220px; resize: vertical; padding: 9px 11px; border-radius: 8px; border: 1px solid var(--rl-rule-strong); background: var(--rl-paper); color: var(--rl-ink); font-size: 13px; line-height: 1.55; }
.rl-composer-row { display: flex; justify-content: flex-end; align-items: center; gap: 8px; }

/* ---- states & forms ---- */
.rl-notice { padding: 8px 16px; color: var(--rl-danger); font-size: 12px; border-bottom: 1px solid var(--rl-rule); }
.rl-empty { padding: 32px 18px; color: var(--rl-muted); text-align: center; line-height: 1.65; font-size: 12px; }
.rl-error { color: var(--rl-danger); }
.rl-form { display: flex; flex-direction: column; gap: 12px; padding: 14px 18px; overflow-y: auto; }
.rl-field { display: flex; flex-direction: column; gap: 5px; }
.rl-label { color: var(--rl-muted); font-size: 10.5px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; }
.rl-form-error { color: var(--rl-danger); font-size: 12px; }
.rl-form-actions { display: flex; justify-content: flex-end; gap: 8px; }
.rl-skel-row { padding: 12px 14px; }
.rl-skel { height: 10px; border-radius: 2px; background: var(--rl-wash); animation: rl-pulse 1.2s ease-in-out infinite; }
@keyframes rl-pulse { 0%, 100% { opacity: 0.55; } 50% { opacity: 1; } }

/* ---- branches ---- */
.rl-branch-list { flex: 1; overflow-y: auto; min-height: 0; padding: 0; }
.rl-branch { display: flex; flex-direction: column; gap: 3px; padding: 11px 18px; border-bottom: 1px solid var(--rl-rule); }
.rl-branch-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.rl-branch-name { font-family: var(--rl-mono); font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rl-branch-msg { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rl-header-action { display: inline-flex; align-items: center; gap: 6px; padding: 4px 9px; border-radius: 6px; border: 1px solid var(--rl-rule); background: transparent; color: inherit; cursor: pointer; font-size: 12px; line-height: 1.4; transition: background-color 120ms ease-out; }
.rl-header-action:hover { background: var(--rl-hover); }
.rl-header-action:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 2px; }

/* ---- members ---- */
.rl-members { flex: 1; overflow-y: auto; min-height: 0; padding: 16px 18px; display: flex; flex-direction: column; gap: 20px; }
.rl-section-title { margin: 0; font-size: 10.5px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--rl-muted); }
.rl-member-list { display: flex; flex-direction: column; gap: 0; }
.rl-member { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--rl-rule); min-width: 0; }
.rl-avatar { width: 22px; height: 22px; border-radius: 50%; flex: 0 0 22px; background: var(--rl-wash); object-fit: cover; }
.rl-member-name { font-family: var(--rl-mono); font-size: 12px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rl-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--rl-accent); margin-left: 6px; vertical-align: middle; }
.rl-sub { flex: 0 0 auto; appearance: none; border: 0; background: transparent; margin: 0 2px 0 -4px; cursor: pointer; color: var(--rl-muted); font-size: 15px; line-height: 1; width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; border-radius: 6px; transition: color 120ms ease-out, background-color 120ms ease-out; }
.rl-sub:hover, .rl-sub:focus-visible { color: var(--rl-ink); outline: none; background: var(--rl-hover); }
.rl-sub:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 1px; }
.rl-sub.is-on { color: var(--rl-accent); }
/* Channels the viewer has not subscribed to stay visible but recede. */
.rl-item.is-unsubscribed .rl-item-title { color: var(--rl-muted); }
/* Archived rows (shown only under "已归档 · N") read one step quieter than
   unsubscribed: muted title at reduced weight, faded kicker. */
.rl-item.is-archived .rl-item-title { color: var(--rl-muted); font-weight: 500; }
.rl-item.is-archived .rl-item-kicker { opacity: 0.6; }

/* ---- workspace header ---- */
.rl-header .rl-title { flex: 0 0 auto; }
.rl-menu-wrap { position: relative; flex: 0 0 auto; }
.rl-menu-btn { min-width: 28px; padding: 2px 8px; font-size: 16px; font-weight: 600; line-height: 1.1; }
.rl-menu { position: absolute; right: 0; top: calc(100% + 4px); z-index: 30; min-width: 176px; display: flex; flex-direction: column; gap: 2px; padding: 5px; background: var(--rl-panel); border: 1px solid var(--rl-rule-strong); border-radius: 8px; }
.rl-menu-item { appearance: none; width: 100%; text-align: left; border: 0; background: transparent; color: var(--rl-ink); padding: 7px 9px; border-radius: 5px; font-size: 12px; font-weight: 500; cursor: pointer; }
.rl-menu-item { display: flex; align-items: center; gap: 8px; }
.rl-menu-sep { height: 1px; margin: 4px 6px; background: var(--rl-rule); }
.rl-menu-item:hover { background: var(--rl-hover); }
.rl-menu-item:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: -2px; }
.rl-menu-check { width: 14px; flex: 0 0 14px; text-align: center; color: var(--rl-accent); font-weight: 700; font-size: 12px; }
.rl-menu-note { margin-top: 3px; padding: 7px 9px 5px; border-top: 1px solid var(--rl-rule); color: var(--rl-muted); font-family: var(--rl-mono); font-size: 10.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* ---- sectioned sidebar: channels + threads ---- */
.rl-sidebar-scroll { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--rl-rule-strong) transparent; }
.rl-section { display: flex; flex-direction: column; padding: 2px 0 6px; }
.rl-section + .rl-section { border-top: 1px solid var(--rl-rule); margin-top: 2px; padding-top: 6px; }
.rl-section-head { display: flex; align-items: center; gap: 8px; padding: 8px 14px 6px; }
.rl-section-head .rl-section-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rl-section .rl-list { flex: none; overflow: visible; }
.rl-section .rl-empty { padding: 12px 14px; text-align: left; }
.rl-btn-mini { min-height: 24px; padding: 2px 8px; border-radius: 5px; font-size: 11px; font-weight: 600; }

/* ---- narrow: one pane at a time (list ↔ conversation) ---- */
.rl-back { display: none; appearance: none; align-self: flex-start; border: 0; background: transparent; color: var(--rl-accent); padding: 2px 0; font-size: 12px; font-weight: 600; cursor: pointer; }
.rl-back:hover { text-decoration: underline; }
.rl-back:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 2px; }

/* =====================================================================
   Soft Wave — replaces the Dispatch Ledger look
   ===================================================================== */
.rl-root {
  /* The host brand token is monochrome here; Soft Wave brings its own vivid accent. */
  --rl-accent: #3f66f0;
  --rl-accent-hover: #2f50d8;
  --rl-tint: color-mix(in srgb, var(--rl-accent) 13%, var(--rl-bg));
  --rl-tint-strong: color-mix(in srgb, var(--rl-accent) 22%, var(--rl-bg));
  font-size: 13.5px; line-height: 1.5;
}
.rl-meta { font-family: inherit; font-size: 11.5px; }
.rl-header { padding: 12px 16px; border-bottom: 0; gap: 8px; }
.rl-header > svg { width: 26px; height: 26px; padding: 4px; border-radius: 9px; background: var(--rl-tint); color: var(--rl-accent); box-sizing: border-box; flex: 0 0 auto; }
.rl-title { font-size: 16px; font-weight: 700; letter-spacing: -0.01em; }
/* The picker is an action, so it stays neutral: the brand tint belongs to the
   anchor strip alone, otherwise a deviation shows a LOUDER blue pill than the
   strip that says you have switched away. */
.rl-menu-btn { border-radius: 999px; min-height: 30px; padding: 0 9px; font-size: 18px; color: var(--rl-muted); }
.rl-menu-btn:hover { color: var(--rl-ink); }
.rl-menu { border-radius: 14px; padding: 6px; border: 1px solid var(--rl-rule); box-shadow: 0 10px 28px rgba(0, 0, 0, 0.12); }
.rl-menu-item { border-radius: 8px; padding: 8px 10px; font-size: 12.5px; }
.rl-menu-note { font-family: inherit; font-size: 11px; }

/* sidebar */
.rl-sidebar { width: 252px; flex: 0 0 252px; background: var(--rl-panel); border-right: 1px solid var(--rl-rule); }
.rl-sidebar-head { padding: 12px 12px 10px; gap: 10px; border-bottom: 1px solid var(--rl-rule); }
.rl-repo-strip { border: 0; border-radius: 12px; background: var(--rl-tint); padding: 9px 10px; }
/* Deviated: no fill at all — dot shape + muted name carry it. A filled block
   here read as a second search field sitting right above the real one. */
.rl-repo-strip.is-deviated { border-left: 0; background: transparent; padding-left: 10px; }
.rl-repo-name { font-family: inherit; font-size: 12.5px; font-weight: 600; }
.rl-repo-tag { font-family: inherit; }
.rl-repo-back { border-radius: 999px; }
/* Two classes so the header variant keeps its compact padding in both tones. */
.rl-repo-strip.rl-repo-strip--inline { background: transparent; padding: 2px 8px; }
.rl-input, .rl-select, .rl-textarea { border-radius: 10px; border: 1px solid transparent; background: var(--rl-surface-2); color: var(--rl-ink); font-size: 12.5px; }
.rl-input, .rl-select { padding: 8px 11px; }
.rl-input::placeholder, .rl-textarea::placeholder { color: var(--rl-muted); opacity: 0.9; }
.rl-select:focus-visible, .rl-input:focus-visible, .rl-textarea:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 1px; background: var(--rl-bg); }

/* sections & channel rows */
.rl-sidebar-scroll { padding: 8px 8px 14px; }
.rl-sidebar-brand { display: flex; align-items: center; padding: 4px 6px 12px; }
.rl-sidebar-brand .rl-brand-mark { box-shadow: none; }
.rl-section { padding: 0; }
.rl-section + .rl-section { border-top: 0; margin-top: 14px; padding-top: 0; }
.rl-section-head { padding: 6px 10px 6px; }
.rl-section-title { font-family: inherit; font-size: 11.5px; font-weight: 700; letter-spacing: 0.01em; text-transform: none; color: var(--rl-muted); }
.rl-btn-mini { border: 0; border-radius: 999px; min-height: 26px; padding: 3px 10px; background: var(--rl-tint); color: var(--rl-accent); font-size: 11px; font-weight: 600; }
.rl-btn-mini:hover:not(:disabled) { background: var(--rl-tint-strong); }
.rl-icon-btn { width: 26px; padding: 0; background: transparent; color: var(--rl-muted); font-size: 16px; font-weight: 500; line-height: 1; }
.rl-icon-btn:hover:not(:disabled) { background: var(--rl-hover); color: var(--rl-ink); }
.rl-section .rl-list { padding: 0 2px; gap: 2px; display: flex; flex-direction: column; }
.rl-item { border: 0; border-left: 0; border-radius: 10px; padding: 9px 10px; margin-bottom: 2px; gap: 2px; background: transparent; transition: background-color 140ms ease-out; }
.rl-item:hover { background: var(--rl-hover); }
.rl-item.is-active { background: var(--rl-tint); border-left: 0; }
.rl-item.is-active .rl-item-title { color: var(--rl-accent); }
.rl-item:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: -2px; border-radius: 10px; }
.rl-item-title { font-size: 13.5px; font-weight: 600; letter-spacing: -0.005em; }
.rl-item .rl-meta { font-size: 11px; }
.rl-num { font-family: inherit; font-size: 11px; font-weight: 600; color: var(--rl-accent); }
.rl-badge { border: 0; border-radius: 999px; padding: 2px 7px; background: var(--rl-surface-2); color: var(--rl-muted); font-family: inherit; font-size: 10px; font-weight: 700; line-height: 1.2; letter-spacing: 0.02em; }
.rl-item.is-active .rl-badge { background: var(--rl-bg); }
.rl-dot { background: var(--rl-accent); }

/* conversation */
.rl-main-slot { background: var(--rl-bg); }
.rl-thread-head { padding: 16px 20px 10px; border-bottom: 0; gap: 6px; background: var(--rl-bg); }
.rl-thread-title { font-size: 18px; font-weight: 700; letter-spacing: -0.015em; }
.rl-thread-actions { gap: 6px; margin-top: 4px; }
.rl-btn { border-radius: 10px; border: 1px solid var(--rl-rule); background: var(--rl-surface); min-height: 30px; padding: 5px 12px; font-weight: 600; }
.rl-btn:hover:not(:disabled) { background: var(--rl-hover); border-color: var(--rl-rule-strong); }
.rl-btn-ghost { border-color: transparent; background: transparent; }
.rl-btn-primary { border: 0; border-radius: 999px; background: var(--rl-accent); color: #fff; font-weight: 700; box-shadow: 0 3px 10px rgba(63, 102, 240, 0.32); }
.rl-btn-primary:hover:not(:disabled) { background: var(--rl-accent-hover); border-color: transparent; }
/* 14px top room: the floating action bar of the first message overhangs its
   row by 12px and must not be clipped by the scroll container's top edge. */
.rl-scroll { padding: 14px 20px 16px; }
.rl-topic-body { padding: 12px 14px; border: 0; border-radius: 14px; background: var(--rl-tint); }
.rl-thread-head.is-channel { padding-bottom: 10px; }
.rl-thread-head.is-channel .rl-thread-title { font-size: 17px; }
.rl-divider { justify-content: center; margin: 16px 0 4px; border: 0; font-family: inherit; font-size: 10.5px; letter-spacing: 0.02em; text-transform: none; color: var(--rl-muted); }
.rl-divider::before, .rl-divider::after { display: none; }
.rl-msg { position: relative; display: flex; gap: 10px; padding: 8px 6px; margin: 0 -6px; border-radius: 12px; transition: background-color 140ms ease-out; }
.rl-msg:hover, .rl-msg:focus-within { background: var(--rl-surface); }
.rl-msg::before { display: none; }
.rl-msg-avatar { flex: 0 0 28px; width: 28px; height: 28px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700; }
/* Agent-drafted: the avatar is still the user's; a small spark sits in its corner. */
.rl-msg-avatar { position: relative; }
/* ---- The Agent's avatar: the owner's letter + pastel, plus one accent
   dot ringed in bg — the relay baton. One mark everywhere the Agent is. ---- */
.rl-agent-avatar { position: relative; display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; border-radius: 50%; font-size: 8px; font-weight: 700; line-height: 1; }
.rl-agent-dot { position: absolute; right: -2px; bottom: -2px; width: 7px; height: 7px; border-radius: 50%; background: var(--rl-accent); box-shadow: 0 0 0 2px var(--rl-bg); }
.rl-agent-dot-corner { right: -3px; bottom: -3px; width: 10px; height: 10px; }
/* An agent mention in a body: avatar chip sits inside the accent pill. */
.rl-md .rl-mention-wrap button.rl-author.is-agent { display: inline-flex; align-items: center; gap: 4px; padding: 0 5px 0 3px; border-radius: 999px; }
button.rl-author.is-agent { display: inline-flex; align-items: center; gap: 5px; }
/* Grouped Agent follow-up: a slim head with only the mark and the time. */
.rl-msg-head-grouped { min-height: 0; padding: 0 0 2px; gap: 6px; }
.rl-msg-body { flex: 1; min-width: 0; }
.rl-msg-head { display: flex; align-items: center; gap: 6px; min-width: 0; min-height: 28px; padding-right: 36px; }
.rl-author { font-family: inherit; font-size: 12.5px; font-weight: 700; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* Author name is a button so the user card opens on focus too; looks like plain text. */
.rl-author-wrap { position: relative; display: inline-flex; min-width: 0; }
button.rl-author { appearance: none; border: 0; background: transparent; padding: 0; margin: 0; color: inherit; cursor: pointer; text-align: left; }
button.rl-author:hover { color: var(--rl-accent); }
button.rl-author:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 2px; border-radius: 3px; }
/* Hover card */
.rl-usercard { position: fixed; z-index: 1000; width: 280px; padding: 12px; display: flex; flex-direction: column; gap: 8px; background: var(--rl-bg); border: 1px solid var(--rl-rule-strong); border-radius: 14px; box-shadow: 0 10px 28px rgba(15, 23, 42, 0.14); }
.rl-usercard-head { display: flex; align-items: center; gap: 10px; min-width: 0; }
.rl-usercard-avatar { width: 40px; height: 40px; border-radius: 999px; flex: 0 0 40px; object-fit: cover; }
.rl-usercard-avatar-fallback { display: inline-flex; align-items: center; justify-content: center; font-size: 16px; font-weight: 700; }
.rl-usercard-id { min-width: 0; }
.rl-usercard-name { font-size: 14px; font-weight: 700; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rl-usercard-actions { display: flex; gap: 6px; }
.rl-usercard-actions .rl-btn-mini { text-decoration: none; }
.rl-usercard-actions a.rl-btn-mini { display: inline-flex; align-items: center; color: var(--rl-muted); background: var(--rl-hover); }
.rl-msg-time { flex-shrink: 0; font-family: inherit; font-size: 11px; color: var(--rl-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.rl-msg .rl-body-text { margin-top: 1px; font-size: 13px; line-height: 1.55; }
.rl-composer { padding: 12px 20px 16px; gap: 6px; border-top: 1px solid var(--rl-rule); background: var(--rl-bg); }
.rl-composer-head { padding: 0 2px; }
.rl-label { font-family: inherit; text-transform: none; letter-spacing: 0.01em; font-size: 11.5px; font-weight: 600; }
.rl-composer-hint { font-family: inherit; font-size: 10.5px; }
.rl-textarea { border-radius: 14px; border-color: var(--rl-rule); background: var(--rl-surface); padding: 10px 12px; font-size: 13px; min-height: 70px; }
.rl-composer-row { gap: 8px; }
.rl-form { padding: 16px 20px; gap: 14px; }
.rl-notice { margin: 8px 12px 0; padding: 9px 12px; border: 0; border-radius: 12px; background: var(--rl-tint); }
.rl-empty { padding: 28px 18px; font-size: 12.5px; }
.rl-empty-title { color: var(--rl-ink); font-size: 13px; font-weight: 600; margin-bottom: 2px; }
.rl-empty-hint { max-width: 30em; margin: 0 auto; line-height: 1.6; }
.rl-empty-cta { margin-top: 14px; min-height: 32px; padding: 6px 18px; }
.rl-empty-action { padding: 10px 8px 12px; }
.rl-empty-cta-only { margin-top: 0; }
.rl-back { color: var(--rl-accent); font-size: 12.5px; }

/* members & branches */
.rl-members { padding: 16px 20px; gap: 20px; }
.rl-member { border-bottom: 0; border-radius: 10px; padding: 6px; margin: 0 -6px; }
.rl-member:hover { background: var(--rl-surface); }
.rl-member-name { font-family: inherit; font-size: 12.5px; font-weight: 600; }
.rl-avatar { width: 26px; height: 26px; flex-basis: 26px; }
.rl-branch-list { padding: 8px 8px; }
.rl-branch { border-bottom: 0; border-radius: 10px; padding: 12px 12px; }
.rl-branch:hover { background: var(--rl-surface); }
.rl-branch-name { font-family: inherit; font-size: 12.5px; font-weight: 600; }
.rl-branch-msg { font-size: 12px; }
.rl-header-action { border-radius: 999px; }

/* ---- Slack-like composer ---- */
.rl-composer { padding: 10px 20px 12px; gap: 6px; border-top: 1px solid var(--rl-rule); background: var(--rl-bg); }
.rl-composer-box { display: flex; flex-direction: column; gap: 2px; padding: 8px 8px 6px 10px; border: 1px solid var(--rl-rule-strong); border-radius: 14px; background: var(--rl-surface); transition: border-color 140ms ease-out, box-shadow 140ms ease-out; }
.rl-composer-box:focus-within { border-color: var(--rl-accent); box-shadow: 0 0 0 3px var(--rl-tint); }
.rl-composer .rl-textarea { width: 100%; min-height: 44px; max-height: 200px; height: 44px; resize: none; padding: 4px 2px; border: 0; border-radius: 0; background: transparent; color: var(--rl-ink); font-size: 13px; line-height: 1.5; outline: none; box-shadow: none; }
.rl-composer .rl-textarea:focus-visible { outline: none; background: transparent; }
.rl-composer-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding-top: 2px; }
.rl-composer-tools { display: inline-flex; align-items: center; gap: 2px; }
.rl-tool { appearance: none; display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; border: 0; border-radius: 7px; background: transparent; color: var(--rl-muted); font-family: inherit; font-size: 12px; font-weight: 700; cursor: pointer; transition: background-color 120ms ease-out, color 120ms ease-out; }
.rl-tool:hover { background: var(--rl-hover); color: var(--rl-ink); }
.rl-tool:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 1px; }
.rl-tool svg { display: block; }
.rl-composer-actions { display: inline-flex; align-items: center; gap: 8px; }
.rl-draft-btn { width: 32px; height: 32px; border-radius: 999px; color: var(--rl-accent); }
.rl-draft-btn:hover:not(:disabled) { background: var(--rl-tint); }
.rl-agent-wake { appearance: none; display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0; border: 1px solid var(--rl-accent); border-radius: 999px; background: transparent; color: var(--rl-accent); cursor: pointer; transition: background-color 120ms ease-out; }
.rl-agent-wake:hover { background: var(--rl-tint); }
.rl-agent-wake:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 2px; }
.rl-agent-wake svg { display: block; }
.rl-send { appearance: none; display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 999px; background: var(--rl-accent); color: #fff; cursor: pointer; box-shadow: 0 3px 10px rgba(63, 102, 240, 0.3); transition: background-color 120ms ease-out, opacity 120ms ease-out; }
.rl-send:hover:not(:disabled) { background: var(--rl-accent-hover); }
.rl-send:active:not(:disabled) { transform: translateY(1px); }
.rl-send:disabled { opacity: 0.3; background: var(--rl-muted); box-shadow: none; cursor: not-allowed; }
.rl-send:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 2px; }
.rl-composer-foot { padding: 0 4px; color: var(--rl-muted); font-size: 10.5px; }

/* ---- Slack-like message extras ---- */
.rl-md { white-space: normal; }
.rl-md p { margin: 0 0 5px; }
.rl-md p:last-child { margin-bottom: 0; }
.rl-md .rl-inline-code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; background: var(--rl-surface-2); border-radius: 5px; padding: 1px 5px; }
.rl-md-link { color: var(--rl-accent); text-decoration: underline; text-underline-offset: 2px; overflow-wrap: anywhere; }
.rl-md-link:hover { color: var(--rl-accent-hover); }
.rl-md .rl-mention { color: var(--rl-accent); background: var(--rl-tint); border-radius: 5px; padding: 0 4px; font-weight: 600; }
/* A @mention inside a message is the same clickable AuthorButton as the message head. */
.rl-md .rl-mention-wrap { display: inline; }
.rl-md .rl-mention-wrap .rl-author-wrap { display: inline-flex; vertical-align: baseline; }
.rl-md .rl-mention-wrap button.rl-author { font-size: inherit; font-weight: 600; color: var(--rl-accent); background: var(--rl-tint); border-radius: 5px; padding: 0 4px; }
.rl-md .rl-mention-wrap button.rl-author:hover { background: var(--rl-tint-strong); }
.rl-codeblock { margin: 6px 0; padding: 10px 12px; border-radius: 10px; background: #1f2330; color: #e7eaf5; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; line-height: 1.55; overflow-x: auto; white-space: pre; }
.rl-md-quote { margin: 4px 0; padding: 4px 10px; border-left: 3px solid var(--rl-accent); background: var(--rl-surface-2); border-radius: 0 8px 8px 0; color: var(--rl-muted); }
.rl-md-list { margin: 4px 0; padding-left: 20px; }
.rl-md-list li { margin: 2px 0; }
.rl-md-heading { margin: 6px 0 2px; font-weight: 700; font-size: 14px; }
/* Action bar floats over the message's top-right corner when the row is
   hovered or focused (Slack/Linear pattern), so the resting row carries
   only author + body + reactions. Emoji quick-reactions and text actions
   sit in one grouped pill separated by a hairline. */
.rl-msg-actions { position: absolute; top: -12px; right: 0; z-index: 5; display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 2px; max-width: 100%; padding: 3px 4px; border: 1px solid var(--rl-rule-strong); border-radius: 10px; background: var(--rl-bg); box-shadow: 0 4px 14px rgba(15, 23, 42, 0.12); opacity: 0; transform: translateY(3px); pointer-events: none; transition: opacity 140ms ease-out, transform 140ms ease-out; }
.rl-msg:hover:not(:has(.rl-msg:hover)) > .rl-msg-body > .rl-msg-actions,
.rl-msg:focus-within:not(:has(.rl-msg:focus-within)) > .rl-msg-body > .rl-msg-actions { opacity: 1; transform: translateY(0); pointer-events: auto; }
.rl-msg-act, .rl-react-btn { appearance: none; border: 0; background: transparent; color: var(--rl-muted); font-family: inherit; line-height: 1; cursor: pointer; white-space: nowrap; transition: background-color 120ms ease-out, color 120ms ease-out; }
.rl-msg-act { font-size: 11px; font-weight: 600; padding: 5px 7px; border-radius: 6px; }
.rl-react-btn { font-size: 13px; padding: 4px 5px; border-radius: 6px; }
.rl-msg-act:hover, .rl-react-btn:hover { background: var(--rl-hover); color: var(--rl-ink); }
.rl-msg-act:active, .rl-react-btn:active { background: var(--rl-active); }
.rl-msg-act:disabled, .rl-react-btn:disabled { opacity: 0.45; cursor: default; }
.rl-msg-act-danger:hover { background: color-mix(in srgb, var(--rl-danger) 12%, var(--rl-bg)); color: var(--rl-danger); }
.rl-msg-actions-sep { width: 1px; height: 14px; margin: 0 3px; background: var(--rl-rule); flex: 0 0 1px; }
/* Icon-only actions: square hit area, svg centred, no text metrics. */
.rl-msg-act.rl-msg-act-icon { width: 26px; height: 26px; padding: 0; display: inline-flex; align-items: center; justify-content: center; }
.rl-msg-act-icon svg { display: block; }
.rl-msg-act-reply { display: inline-flex; align-items: center; gap: 4px; padding: 5px 8px 5px 6px; }
.rl-msg-act-reply svg { display: block; }
/* "More" menu hangs off the floating bar. The bar is the positioning context
   (it is already position:absolute), so the wrap is static and the menu
   anchors to the bar's right edge and drops just below it. */
.rl-msg-actions .rl-menu-wrap { position: static; }
.rl-msg-menu { top: calc(100% + 6px); right: 0; left: auto; min-width: 150px; }
.rl-menu-item svg { flex: 0 0 auto; color: var(--rl-muted); }
.rl-thread-menu { min-width: 224px; }
.rl-menu-item-rich { flex-wrap: wrap; row-gap: 1px; align-items: flex-start; }
.rl-menu-item-rich > svg { margin-top: 1px; }
.rl-menu-item:hover svg { color: inherit; }
.rl-menu-item-danger { color: var(--rl-danger); }
.rl-menu-item-danger svg { color: var(--rl-danger); }
.rl-menu-item-danger:hover { background: color-mix(in srgb, var(--rl-danger) 12%, var(--rl-bg)); }
.rl-menu-item:disabled { opacity: 0.5; cursor: default; }
.rl-msg-act:focus-visible, .rl-react-btn:focus-visible, .rl-reaction:focus-visible, .rl-mention-item:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 1px; }
/* Reaction pills: emoji is the signal, count is tabular. */
.rl-reactions { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
.rl-reaction { appearance: none; display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--rl-rule); background: var(--rl-surface); color: var(--rl-ink); border-radius: 999px; padding: 2px 8px 2px 6px; font-family: inherit; font-size: 11px; line-height: 1.4; cursor: pointer; transition: border-color 120ms ease-out, background-color 120ms ease-out; }
.rl-reaction:hover { border-color: var(--rl-accent); background: var(--rl-tint); }
.rl-reaction:active { background: var(--rl-tint-strong); }
.rl-reaction:disabled { opacity: 0.6; cursor: default; }
.rl-reaction-emoji { font-size: 13px; line-height: 1; }
.rl-reaction-count { font-weight: 600; font-variant-numeric: tabular-nums; color: var(--rl-muted); }
.rl-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.rl-msg-avatar-empty { visibility: hidden; }
.rl-bot-badge { font-size: 9px; font-weight: 700; letter-spacing: 0.04em; background: var(--rl-tint); color: var(--rl-accent); padding: 1px 5px; border-radius: 999px; }
.rl-msg.is-grouped { padding-top: 2px; }
.rl-msg-edit { margin-top: 4px; display: flex; flex-direction: column; gap: 6px; }
.rl-edit-textarea { min-height: 64px; border: 1px solid var(--rl-rule-strong); background: var(--rl-bg); border-radius: 10px; padding: 8px 10px; resize: vertical; }
.rl-msg-edit-actions { display: flex; justify-content: flex-end; gap: 6px; }
.rl-send-text { width: auto; height: 26px; padding: 0 12px; border-radius: 999px; font-size: 11px; font-weight: 600; box-shadow: none; }
.rl-mentions { display: flex; flex-wrap: wrap; gap: 4px; padding: 2px 2px 4px; }
.rl-mention-item { appearance: none; border: 0; border-radius: 999px; background: var(--rl-tint); color: var(--rl-accent); font-size: 11px; font-weight: 600; padding: 3px 8px; cursor: pointer; }
.rl-mention-item:hover { background: var(--rl-tint-strong); }
.rl-mention-agent { display: inline-flex; align-items: center; gap: 5px; padding: 2px 9px 2px 3px; }
.rl-composer-flash { align-self: flex-start; font-size: 11.5px; color: var(--rl-accent); background: var(--rl-tint); border-radius: 999px; padding: 3px 10px; }
/* Touch devices have no hover: the bar rests open in flow beneath the body,
   so it never covers text and can wrap at narrow widths. */
@media (hover: none) { .rl-msg-actions { position: static; opacity: 1; transform: none; pointer-events: auto; margin-top: 4px; justify-content: flex-start; padding: 0; border-color: transparent; background: transparent; box-shadow: none; } }
@media (prefers-reduced-motion: reduce) { .rl-msg-actions, .rl-msg, .rl-msg-act, .rl-react-btn, .rl-reaction { transition: none; } }

/* ---- Slack-like threads ---- */
.rl-thread-replies { margin-top: 8px; padding-left: 10px; border-left: 2px solid var(--rl-rule); display: flex; flex-direction: column; gap: 2px; }
.rl-thread-toggle { align-self: flex-start; appearance: none; border: 0; background: transparent; color: var(--rl-accent); padding: 2px 4px; border-radius: 6px; font-size: 11.5px; font-weight: 700; cursor: pointer; }
.rl-thread-toggle:hover { background: var(--rl-tint); }
.rl-thread-toggle:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 1px; }
.rl-thread-toggle-collapse { margin-top: 2px; color: var(--rl-muted); font-weight: 600; }
.rl-thread-toggle-collapse:hover { color: var(--rl-accent); }
.rl-thread-replies .rl-msg { padding: 6px 4px; margin: 0; border-radius: 10px; }
.rl-thread-replies .rl-msg-avatar { flex-basis: 24px; width: 24px; height: 24px; font-size: 11px; }
.rl-thread-replies .rl-author { font-size: 12px; }
.rl-thread-replies .rl-msg-actions { top: -10px; right: 0; }
.rl-reply-banner { display: inline-flex; align-items: center; gap: 8px; align-self: flex-start; padding: 4px 10px; border-radius: 999px; background: var(--rl-tint); color: var(--rl-accent); font-size: 11.5px; font-weight: 600; }
.rl-reply-banner { max-width: 100%; color: var(--rl-ink); font-weight: 500; }
.rl-reply-banner > svg { flex: 0 0 auto; color: var(--rl-accent); }
.rl-reply-banner-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rl-reply-quote-toggle { display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto; margin-left: 2px; }
.rl-reply-quote-toggle svg { display: block; }
.rl-reply-quote-toggle[aria-pressed="true"] { background: var(--rl-tint); color: var(--rl-accent); }
/* "回复 @name" tag on a thread reply's author row. */
.rl-reply-to { display: inline-flex; align-items: baseline; gap: 3px; font-size: 11px; color: var(--rl-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rl-reply-to-name { color: var(--rl-accent); font-weight: 600; }
.rl-reply-banner .rl-msg-act { color: inherit; padding: 1px 6px; opacity: 0.85; flex: 0 0 auto; }
.rl-reply-banner .rl-msg-act:hover { background: var(--rl-bg); color: var(--rl-accent); }

/* ---- invite into a channel ---- */
.rl-invite { margin: 8px 20px 0; padding: 10px 12px; border: 1px solid var(--rl-rule); border-radius: 12px; background: var(--rl-surface); display: flex; flex-direction: column; gap: 8px; flex-shrink: 0; }
.rl-invite-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.rl-invite-row > svg { flex: 0 0 auto; color: var(--rl-muted); }
.rl-invite-chips { display: flex; flex-wrap: wrap; gap: 4px; min-width: 0; }
.rl-invite-chip { appearance: none; border: 0; border-radius: 999px; background: var(--rl-tint); color: var(--rl-accent); font-size: 11px; font-weight: 600; padding: 3px 9px; cursor: pointer; transition: background-color 120ms ease-out; }
.rl-invite-chip:hover:not(:disabled) { background: var(--rl-tint-strong); }
.rl-invite-chip:disabled { opacity: 0.5; cursor: default; }
.rl-invite-chip:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 1px; }
.rl-invite-hint { font-size: 11.5px; color: var(--rl-muted); }
.rl-invite-form { display: flex; gap: 6px; }
.rl-invite-input { flex: 1 1 auto; min-width: 0; }
.rl-invite-note { font-size: 11.5px; line-height: 1.5; color: var(--rl-muted); }
/* ---- day dividers (Slack-style floating pill) ---- */
.rl-day { position: sticky; top: 0; z-index: 4; display: flex; justify-content: center; margin: 14px 0 6px; pointer-events: none; }
.rl-day-pill { pointer-events: auto; padding: 3px 12px; border: 1px solid var(--rl-rule); border-radius: 999px; background: var(--rl-bg); color: var(--rl-ink); font-family: inherit; font-size: 11.5px; font-weight: 600; line-height: 1.5; box-shadow: 0 1px 4px rgba(15, 23, 42, 0.08); }
.rl-scroll > .rl-day:first-child { margin-top: -6px; }
.rl-scroll > .rl-topic + .rl-day { margin-top: 10px; }

/* ---- thread reply link: icon + count + last replier ---- */
.rl-thread-toggle { display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px 3px 6px; border-radius: 8px; font-size: 12px; font-weight: 600; }
.rl-thread-toggle:hover { background: var(--rl-tint); }
.rl-thread-icon { flex: 0 0 auto; }
.rl-thread-label { line-height: 1; }
.rl-thread-last { display: inline-flex; align-items: center; gap: 4px; margin-left: 4px; padding-left: 8px; border-left: 1px solid var(--rl-rule); }
.rl-thread-avatar { width: 16px; height: 16px; flex-basis: 16px; font-size: 9px; font-weight: 700; }
.rl-thread-when { color: var(--rl-muted); font-size: 11px; font-weight: 500; font-variant-numeric: tabular-nums; }
.rl-thread-caret { margin-left: 2px; color: var(--rl-muted); font-size: 10px; line-height: 1; }

/* ---- reaction pills + picker (opened from the hover-bar smile toggle) ---- */
.rl-reaction-picker { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; flex-basis: 100%; margin-top: 4px; padding: 4px; border: 1px solid var(--rl-rule-strong); border-radius: 10px; background: var(--rl-bg); box-shadow: 0 4px 14px rgba(15, 23, 42, 0.12); }
.rl-reaction-option { appearance: none; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 7px; background: transparent; font-size: 16px; line-height: 1; cursor: pointer; transition: background-color 120ms ease-out, transform 120ms ease-out; }
.rl-reaction-option:hover { background: var(--rl-hover); transform: scale(1.12); }
.rl-reaction-option:active { background: var(--rl-active); transform: scale(0.96); }
.rl-reaction-option:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 1px; }
.rl-reaction-option-close { margin-left: auto; color: var(--rl-muted); font-size: 14px; font-weight: 600; }
@media (prefers-reduced-motion: reduce) { .rl-reaction-option, .rl-day-pill { transition: none; } }

/* ---- centered form card (new issue / channel / edit) ---- */
.rl-form-screen { flex: 1; min-height: 0; overflow-y: auto; display: flex; justify-content: center; align-items: flex-start; padding: 28px 24px 32px; background: var(--rl-bg); }
.rl-form-card { width: 100%; max-width: 620px; display: flex; flex-direction: column; gap: 20px; padding: 24px 26px; border: 1px solid var(--rl-rule); border-radius: 18px; background: var(--rl-surface); box-shadow: 0 8px 24px rgba(25, 32, 60, 0.06); }
.rl-form-head { display: flex; flex-direction: column; gap: 6px; }
.rl-form-kicker { font-size: 11.5px; color: var(--rl-muted); overflow-wrap: anywhere; }
.rl-form-title { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.015em; color: var(--rl-ink); }
.rl-form-sub { margin: 0; font-size: 12.5px; line-height: 1.55; color: var(--rl-muted); }
.rl-form-body { display: flex; flex-direction: column; gap: 16px; }
.rl-form-body .rl-field { gap: 6px; }
.rl-form-body .rl-label { font-size: 11.5px; font-weight: 600; }
.rl-optional { margin-left: 4px; font-weight: 500; letter-spacing: 0; text-transform: none; font-size: 11px; color: var(--rl-muted); }
.rl-form-body .rl-input, .rl-form-body .rl-textarea { background: var(--rl-bg); border: 1px solid var(--rl-rule); border-radius: 12px; }
.rl-input-title { padding: 11px 12px; font-size: 16px !important; font-weight: 600; }
.rl-form-textarea { min-height: 180px; resize: vertical; padding: 12px; line-height: 1.55; }
.rl-form-textarea-sm { min-height: 96px; resize: vertical; padding: 12px; line-height: 1.55; }
.rl-form-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 4px; }
.rl-form-hint { font-size: 11px; color: var(--rl-muted); }
.rl-form-card .rl-form-actions { display: flex; justify-content: flex-end; gap: 8px; margin-left: auto; }
.rl-form-card .rl-btn { min-height: 34px; padding: 7px 18px; border-radius: 999px; }

.rl-show-closed { align-self: flex-start; margin: 4px 10px 0; appearance: none; border: 0; background: transparent; color: var(--rl-muted); font-size: 11px; font-weight: 600; padding: 2px 4px; border-radius: 6px; cursor: pointer; }
.rl-show-closed:hover { color: var(--rl-accent); background: var(--rl-tint); }
.rl-show-closed:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 1px; }

.rl-item-title { display: flex; align-items: center; gap: 4px; }
.rl-item-title > .rl-grow { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rl-item-title-text { flex: 1 1 auto; min-width: 0; }
.rl-item-time { flex: 0 0 auto; color: var(--rl-muted); font-size: 10.5px; font-weight: 500; font-variant-numeric: tabular-nums; white-space: nowrap; }
.rl-row-act { flex: 0 0 auto; width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; border-radius: 6px; color: var(--rl-muted); cursor: pointer; opacity: 0; transition: opacity 120ms ease-out, background-color 120ms ease-out, color 120ms ease-out; }
.rl-item:hover .rl-row-act, .rl-item:focus-within .rl-row-act { opacity: 1; }
.rl-row-act:hover { background: var(--rl-bg); color: var(--rl-accent); }
.rl-row-act.is-on { color: var(--rl-accent); }
.rl-row-act:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 1px; }
@media (hover: none) { .rl-row-act { opacity: 1; } }

.rl-main.rl-welcome { flex: 1; min-height: 0; align-items: center; justify-content: center; padding: 32px 24px; }
.rl-welcome-inner { display: flex; flex-direction: column; align-items: center; gap: 16px; padding: 28px 32px; border-radius: 16px; background: var(--rl-wash); border: 1px solid var(--rl-rule); }
.rl-welcome-mark { width: 48px; height: 48px; display: flex; align-items: center; justify-content: center; border-radius: 14px; background: var(--rl-tint); color: var(--rl-accent); }
.rl-welcome-actions { display: flex; align-items: center; justify-content: center; gap: 14px; }
.rl-welcome-btn { min-height: 34px; padding: 7px 16px; border-radius: 999px; }
.rl-welcome-link { appearance: none; border: 0; background: transparent; color: var(--rl-muted); font: inherit; font-size: 12.5px; font-weight: 600; padding: 6px 2px; border-radius: 6px; cursor: pointer; }
.rl-welcome-link:hover { color: var(--rl-accent); }
.rl-welcome-link:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 2px; }

.rl-agent-badge { font-size: 9px; font-weight: 700; letter-spacing: 0.04em; background: color-mix(in srgb, var(--rl-accent) 16%, transparent); color: var(--rl-accent); padding: 1px 5px; border-radius: 999px; }
.rl-activity { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 16px 24px; display: flex; flex-direction: column; gap: 10px; }
.rl-activity-item { display: flex; flex-direction: column; gap: 8px; padding: 12px 14px; border-radius: 14px; border: 1px solid var(--rl-rule); background: var(--rl-surface); }
.rl-activity-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.rl-activity-title { font-size: 12.5px; font-weight: 600; color: var(--rl-ink); overflow-wrap: anywhere; }
.rl-activity-body { max-height: 320px; overflow-y: auto; }
.rl-activity-actions { display: flex; align-items: center; gap: 8px; }
.rl-activity-link { color: var(--rl-accent); font-size: 12px; font-weight: 600; text-decoration: none; border-radius: 6px; padding: 3px 4px; }
.rl-activity-link:hover { text-decoration: underline; }
.rl-activity-link:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 2px; }

.rl-memory { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 16px 24px; display: flex; flex-direction: column; gap: 12px; }
.rl-memory-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
.rl-memory-tab { appearance: none; border: 0; background: transparent; color: var(--rl-muted); font: inherit; font-size: 12px; font-weight: 600; padding: 5px 10px; border-radius: 999px; cursor: pointer; }
.rl-memory-tab:hover { color: var(--rl-ink); background: var(--rl-hover); }
.rl-memory-tab.is-active { color: var(--rl-accent); background: var(--rl-tint); }
.rl-memory-tab:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 1px; }
.rl-memory-slot { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; border: 1px solid var(--rl-rule); border-radius: 14px; background: var(--rl-surface); }
.rl-memory-slot-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.rl-memory-slot-label { font-size: 12.5px; font-weight: 700; color: var(--rl-ink); }
.rl-memory-slot-meta { margin-left: auto; font-size: 11px; color: var(--rl-muted); }
.rl-memory-textarea { width: 100%; box-sizing: border-box; min-height: 92px; resize: vertical; background: var(--rl-bg); border: 1px solid var(--rl-rule); border-radius: 10px; padding: 10px 12px; font: inherit; font-size: 12.5px; line-height: 1.55; color: var(--rl-ink); }
.rl-memory-textarea:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 1px; }
.rl-memory-slot-foot { display: flex; align-items: center; gap: 8px; }
.rl-memory-history { display: flex; flex-direction: column; gap: 4px; }
.rl-memory-history summary { cursor: pointer; color: var(--rl-muted); font-size: 11.5px; font-weight: 600; }
.rl-memory-history-list { display: flex; flex-direction: column; gap: 4px; margin-top: 6px; }
.rl-memory-rev { display: flex; align-items: flex-start; gap: 8px; padding: 6px 8px; border-radius: 8px; background: var(--rl-bg); }
.rl-memory-rev-text { flex: 1; min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 11.5px; color: var(--rl-ink); max-height: 80px; overflow-y: auto; }

.rl-memory-scope { display: flex; flex-direction: column; gap: 10px; }
.rl-thread-context { margin: 8px 20px 0; border: 1px solid var(--rl-rule); border-radius: 12px; background: var(--rl-surface); flex-shrink: 0; }
.rl-thread-context > summary { cursor: pointer; padding: 8px 12px; font-size: 11.5px; font-weight: 600; color: var(--rl-muted); list-style: none; }
.rl-thread-context > summary::-webkit-details-marker { display: none; }
.rl-thread-context[open] > summary { color: var(--rl-ink); border-bottom: 1px solid var(--rl-rule); }
.rl-thread-context-body { padding: 10px 12px 12px; display: flex; flex-direction: column; gap: 8px; }
.rl-thread-context .rl-memory-slot { padding: 10px 12px; border-radius: 12px; }



.rl-inbox-page { height: 100%; min-height: 0; display: flex; flex-direction: column; background: var(--rl-bg); }
.rl-inbox-body { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 18px 24px; display: flex; flex-direction: column; gap: 18px; }
.rl-inbox-section { display: flex; flex-direction: column; gap: 8px; }
.rl-inbox-list { display: flex; flex-direction: column; gap: 6px; }
.rl-inbox-row { display: flex; align-items: center; gap: 10px; padding: 9px 12px; border: 1px solid var(--rl-rule); border-radius: 12px; background: var(--rl-surface); }
/* "放行" is the row's one action: accent pill, pinned right, sized explicitly
   so it does not inherit .rl-btn-primary's large padding. */
.rl-inbox-accept { flex: 0 0 auto; min-height: 26px; padding: 3px 12px; border-radius: 999px; font-size: 11px; font-weight: 700; white-space: nowrap; }
.rl-inbox-accept:disabled { opacity: 0.6; cursor: default; }
.rl-inbox-kind { flex: 0 0 auto; font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 999px; background: var(--rl-tint); color: var(--rl-accent); }
.rl-inbox-kind-muted { background: var(--rl-surface-2); color: var(--rl-muted); }
.rl-welcome-conventions { margin: 18px 22px 0; padding: 12px 14px; border: 1px solid var(--rl-rule); border-radius: 12px; background: var(--rl-surface); }
.rl-welcome-conv-list { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
.rl-welcome-conv { display: flex; flex-direction: column; gap: 2px; }
.rl-welcome-conv-head { font-size: 12.5px; font-weight: 600; color: var(--rl-ink); }
.rl-welcome-conv-body { font-size: 12px; color: var(--rl-muted); line-height: 1.5; }
.rl-task-propose .rl-form { max-width: 560px; }
.rl-inbox-kind-quiet { background: var(--rl-surface-2); color: var(--rl-ink); }
.rl-inbox-row.is-done { opacity: 0.72; }
.rl-inbox-row .rl-row-act { display: inline-flex; gap: 4px; flex: 0 0 auto; }
.rl-inbox-main { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 2px; appearance: none; border: 0; background: transparent; padding: 0; text-align: left; color: inherit; font: inherit; border-radius: 6px; }
.rl-inbox-main-button { cursor: pointer; }
.rl-inbox-main-button:hover .rl-inbox-title { color: var(--rl-accent); }
.rl-follow { display: grid; gap: 6px; padding: 10px 0; min-width: 0; overflow-wrap: anywhere; border-bottom: 1px solid var(--rl-rule); }
.rl-follow .rl-inbox-kind { justify-self: start; font-size: 11px; }
.rl-follow-text { white-space: pre-wrap; font-size: 13px; line-height: 1.5; color: var(--rl-ink); }
.rl-follow-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.rl-follow-fields { display: grid; gap: 10px; min-width: 0; grid-template-columns: minmax(0,1fr); padding-bottom: 14px; border-bottom: 1px solid var(--rl-rule); }
.rl-follow-fields label { display: grid; gap: 4px; min-width: 0; color: var(--rl-muted); font-size: 12px; }
.rl-follow-fields :is(input,select) { box-sizing: border-box; border-radius: 6px; }
.rl-follow-fields .rl-check { display: flex; align-items: center; gap: 6px; color: var(--rl-ink); }
.rl-follow-fields .rl-check input { margin: 0; accent-color: var(--rl-accent); }
.rl-follow-pair { display: grid; gap: 8px; grid-template-columns: minmax(0,1fr) minmax(80px,30%); }
.rl-follow-times { display: grid; gap: 8px; grid-template-columns: repeat(2,minmax(0,1fr)); }
.rl-follow-fields .rl-btn { justify-self: start; }
.rl-inbox-title { font-size: 12.5px; font-weight: 600; color: var(--rl-ink); overflow-wrap: anywhere; }
.rl-inbox-meta { font-size: 11px; color: var(--rl-muted); }
.rl-inbox-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 999px; background: var(--dsw-alias-brand-primary, #3f66f0); color: var(--dsw-alias-label-primary-foreground, #fff); font-size: 10px; font-weight: 700; line-height: 1; font-variant-numeric: tabular-nums; }

.rl-inbox-entry { display: flex; align-items: center; gap: 8px; width: 100%; margin: 0 0 6px; padding: 7px 10px; appearance: none; border: 0; border-radius: 10px; background: transparent; color: var(--rl-ink); font: inherit; font-size: 12.5px; font-weight: 600; text-align: left; cursor: pointer; }
.rl-inbox-entry:hover { background: var(--rl-hover); }
.rl-inbox-entry:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 1px; }
.rl-inbox-entry-label { flex: 1; min-width: 0; }

@container ghc (max-width: 560px) {
  .rl-body { flex-direction: column; }
  .rl-body:not(.has-selection) .rl-main-slot { display: none; }
  .rl-body.has-selection .rl-sidebar { display: none; }
  .rl-sidebar { width: auto; flex: 1 1 auto; max-height: none; border-right: 0; border-bottom: 0; }
  .rl-back { display: inline-flex; }
  .rl-header { gap: 6px; padding: 10px 10px 8px; }
  .rl-workspace-select { max-width: 150px; }
  .rl-workspace-manual { flex-basis: 100%; }
  .rl-sidebar-head { padding: 10px 12px; }
  .rl-scroll { padding: 0 12px 12px; }
  .rl-composer { padding: 8px 12px 10px; }
  .rl-thread-head { padding: 10px 12px 10px; }
  .rl-members { padding: 12px; }
  .rl-branch { padding: 10px 12px; }
  .rl-form-screen { padding: 16px 12px 20px; }
  .rl-form-card { padding: 18px 16px; border-radius: 14px; gap: 16px; }
  .rl-form-foot { flex-wrap: wrap; }
}
@media (prefers-reduced-motion: reduce) {
  .rl-root *, .rl-root *::before, .rl-root *::after { transition: none !important; animation: none !important; }
  .rl-scroll { scroll-behavior: auto; }
}

/* ---- first-run setup wizard ----
   One column, two sections. The account section collapses to a single
   "connected" line once a provider is signed in; the repo section is a list
   of real repositories so the first decision is a tap, not a form. */
.rl-wizard { max-width: 440px; margin: 28px auto 24px; padding: 4px 20px 20px; display: flex; flex-direction: column; gap: 20px; }
.rl-wizard-head { position: relative; display: flex; flex-direction: column; gap: 6px; padding: 4px 0 2px; }
.rl-wizard-eyebrow { display: inline-flex; align-items: center; gap: 6px; color: var(--rl-accent); font-size: 11px; font-weight: 700; letter-spacing: 0.04em; }
.rl-wizard-title { font-size: 17px; font-weight: 700; letter-spacing: -0.015em; line-height: 1.25; color: var(--rl-ink); }
.rl-wizard-sub { font-size: 12.5px; color: var(--rl-muted); line-height: 1.6; max-width: 34em; }
.rl-wizard .rl-inbox-entry { margin-top: 6px; }
.rl-wizard-section { display: flex; flex-direction: column; gap: 8px; }
.rl-wizard-section-title { margin: 0 0 2px; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; color: var(--rl-muted); }
.rl-provider-list { display: flex; flex-direction: column; gap: 2px; }
.rl-provider { display: flex; align-items: center; gap: 10px; min-height: 34px; padding: 4px 8px 4px 10px; border-radius: 10px; }
.rl-provider:hover { background: var(--rl-hover); }
.rl-provider-dot { flex: 0 0 auto; width: 8px; height: 8px; border-radius: 50%; background: transparent; box-shadow: inset 0 0 0 1.5px var(--rl-rule-strong); }
.rl-provider.is-on .rl-provider-dot { background: var(--rl-accent); box-shadow: none; }
.rl-provider-name { flex: 1 1 auto; font-size: 12.5px; font-weight: 600; color: var(--rl-ink); }
.rl-provider-state { font-size: 12px; color: var(--rl-muted); white-space: nowrap; }
.rl-provider-state b { font-weight: 600; color: var(--rl-ink); }
.rl-token-form { display: flex; flex-direction: column; gap: 6px; padding: 4px 0 2px 18px; }
.rl-wizard .rl-row .rl-input { flex: 1 1 auto; min-width: 0; }
.rl-repo-list { display: flex; flex-direction: column; gap: 2px; max-height: 300px; overflow-y: auto; }
.rl-repo-row { appearance: none; width: 100%; display: flex; align-items: center; gap: 10px; min-height: 38px; padding: 6px 10px; border: 0; border-radius: 10px;
  background: transparent; color: var(--rl-ink); text-align: left; cursor: pointer; transition: background-color 120ms ease-out; }
.rl-repo-row:hover:not(:disabled) { background: var(--rl-hover); }
.rl-repo-row:active:not(:disabled) { background: var(--rl-active); }
.rl-repo-row:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: -2px; }
.rl-repo-row:disabled { cursor: default; }
.rl-repo-row.is-picked { background: var(--rl-tint); }
.rl-repo-row-project { margin-bottom: 4px; background: var(--rl-surface-2); }
.rl-repo-row-project:hover:not(:disabled) { background: var(--rl-tint-strong); }
.rl-repo-main { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: 6px; }
.rl-repo-name { font-family: var(--rl-mono); font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rl-repo-side { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 6px; color: var(--rl-muted); font-size: 11px; }
.rl-badge-accent { background: var(--rl-tint); color: var(--rl-accent); }
.rl-spinner { width: 12px; height: 12px; border-radius: 50%; border: 2px solid var(--rl-tint-strong); border-top-color: var(--rl-accent); animation: rl-spin 700ms linear infinite; }
@keyframes rl-spin { to { transform: rotate(360deg); } }
.rl-wizard-link { appearance: none; border: 0; background: transparent; padding: 2px 0; color: var(--rl-muted); font: inherit; font-size: 12px; text-align: left; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--rl-rule-strong); }
.rl-wizard-link:hover { color: var(--rl-ink); }
.rl-wizard-link:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 2px; }
.rl-wizard-skip { align-self: flex-start; margin-top: 2px; }
.rl-disconnected { display: flex; flex-direction: column; }
.rl-disconnected-inner { width: 100%; }
.rl-disconnected-actions { margin-top: 10px; flex-wrap: wrap; }
.rl-wizard-hint { font-size: 11.5px; color: var(--rl-muted); line-height: 1.55; }
.rl-wizard-note { font-size: 12px; color: var(--rl-accent); line-height: 1.5; }
.rl-wizard-error { font-size: 12px; color: var(--rl-danger); line-height: 1.5; }
@media (prefers-reduced-motion: reduce) { .rl-spinner { animation: none; } }
.rl-row { display: flex; gap: 8px; align-items: center; }
.rl-row .rl-input { flex: 1 1 auto; min-width: 0; }
.rl-wizard-hint { font-size: 11px; color: var(--rl-muted); line-height: 1.55; }
.rl-wizard-note { font-size: 12px; color: var(--rl-accent); line-height: 1.5; }
.rl-wizard-error { font-size: 12px; color: var(--rl-danger); line-height: 1.5; }

/* ---- brand bar + page refresh (Relay Soft Wave) ---- */
.rl-shell { background: var(--rl-bg); }
.rl-shell-bar { display: flex; align-items: center; gap: 8px; min-height: 56px; padding: 10px 14px 10px 16px; background: var(--rl-paper); border-bottom: 1px solid var(--rl-rule); flex-shrink: 0; min-width: 0; }
.rl-brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
.rl-brand-mark { display: inline-flex; width: 32px; height: 32px; border-radius: 10px; overflow: hidden; flex: 0 0 auto; box-shadow: 0 4px 10px rgba(28, 43, 74, 0.18); }
.rl-brand-mark svg { display: block; width: 32px; height: 32px; }
.rl-brand-text { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.rl-brand-name { color: var(--rl-ink); font-size: 16px; font-weight: 700; letter-spacing: -0.01em; line-height: 1.1; }
.rl-shell-back { appearance: none; border: 0; background: var(--rl-tint); color: var(--rl-accent); border-radius: 999px; padding: 5px 10px; margin: 0; font-size: 11.5px; font-weight: 600; cursor: pointer; border-bottom: 0; transition: background-color 140ms ease-out; }
.rl-shell-back:hover { background: var(--rl-tint-strong); color: var(--rl-accent); }
.rl-shell-back:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 2px; }

/* identity in the sidebar head */
.rl-workspace .rl-identity { display: inline-flex; align-items: center; gap: 5px; flex: 0 1 auto; max-width: 44%; padding: 3px 8px; border-radius: 999px; background: var(--rl-surface-2); color: var(--rl-muted); font-size: 11px; font-weight: 600; }
.rl-workspace .rl-row { gap: 6px; }
.rl-workspace-select { height: 32px; display: inline-flex; align-items: center; border-radius: 10px; border: 1px solid transparent; background: var(--rl-surface-2); padding: 0 9px; color: var(--rl-ink); font-family: inherit; font-size: 12px; font-weight: 600; }
.rl-workspace-select:hover { background: var(--rl-hover); }
.rl-workspace-select:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 1px; background: var(--rl-bg); }

/* sidebar rhythm */
.rl-sidebar { background: var(--rl-surface); }
.rl-sidebar-head { padding: 12px 12px 10px; }
.rl-sidebar-scroll { padding: 6px 8px 16px; }
.rl-sidebar .rl-inbox-entry { width: calc(100% - 8px); margin: 2px 4px 8px; padding: 9px 10px; border-radius: 12px; background: var(--rl-surface-2); color: var(--rl-ink); font-size: 12.5px; font-weight: 600; transition: background-color 140ms ease-out, color 140ms ease-out; }
.rl-sidebar .rl-inbox-entry:hover { background: var(--rl-tint); color: var(--rl-accent); }
.rl-sidebar .rl-inbox-entry svg { color: var(--rl-accent); }
.rl-section-head { padding: 8px 10px 4px; }
.rl-section-title { font-size: 11px; letter-spacing: 0.03em; }

/* welcome card */
.rl-main.rl-welcome { background: var(--rl-bg); padding: 28px; }
.rl-welcome-inner { width: 100%; max-width: 420px; display: flex; flex-direction: column; align-items: center; gap: 16px; padding: 30px 28px 26px; border-radius: 22px; background: var(--rl-surface); border: 1px solid var(--rl-rule); box-shadow: 0 14px 40px rgba(28, 43, 74, 0.07); }
.rl-welcome-mark { width: auto; height: auto; display: flex; align-items: center; justify-content: center; border-radius: 0; background: none; color: var(--rl-accent); }
.rl-welcome-mark svg { display: block; width: 58px; height: 58px; border-radius: 15px; box-shadow: 0 10px 24px rgba(28, 43, 74, 0.16); }
.rl-welcome-copy { display: flex; flex-direction: column; align-items: center; gap: 4px; text-align: center; }
.rl-welcome-title { margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.015em; color: var(--rl-ink); }
.rl-welcome-sub { margin: 0; font-size: 12.5px; color: var(--rl-muted); line-height: 1.55; }
.rl-welcome-actions { gap: 8px; margin-top: 2px; }
.rl-welcome-btn { min-height: 36px; padding: 8px 18px; border-radius: 999px; }
.rl-welcome-link { background: transparent; color: var(--rl-muted); border-color: transparent; padding: 8px 12px; min-height: 36px; border-radius: 999px; }
.rl-welcome-link:hover:not(:disabled) { background: var(--rl-tint); color: var(--rl-accent); border-color: transparent; }

/* conversation shell polish */
.rl-main-slot { background: var(--rl-bg); }
.rl-thread-head { padding: 18px 22px 12px; }
.rl-thread-title { font-size: 18px; letter-spacing: -0.02em; }
.rl-thread-head.is-channel .rl-thread-title { font-size: 18px; }
.rl-scroll { padding: 16px 22px 18px; }
.rl-composer { padding: 12px 22px 16px; }
.rl-composer-box { border-radius: 16px; border-color: var(--rl-rule); background: var(--rl-surface); padding: 10px 10px 8px 12px; box-shadow: 0 8px 24px rgba(28, 43, 74, 0.05); }
.rl-composer-box:focus-within { border-color: var(--rl-accent); box-shadow: 0 0 0 3px var(--rl-tint), 0 8px 24px rgba(28, 43, 74, 0.06); }
.rl-agent-wake { width: 34px; height: 34px; border-color: transparent; background: var(--rl-tint); }
.rl-agent-wake:hover { background: var(--rl-tint-strong); }
.rl-send { width: 34px; height: 34px; }

@container ghc (max-width: 520px) {
  .rl-brand-mark { width: 28px; height: 28px; }
  .rl-brand-mark svg { width: 28px; height: 28px; }
  .rl-brand { gap: 8px; }
  .rl-shell-bar { padding: 8px 10px; min-height: 48px; }
  .rl-workspace .rl-identity { max-width: 38%; padding: 3px 6px; font-size: 10.5px; }
}

/* ---- project tree ---- */
.rl-projects { margin-top: 4px; }
.rl-projects-head { display: flex; align-items: center; gap: 8px; padding: 6px 10px 6px; }
.rl-projects-title { margin: 0; flex: 1; min-width: 0; font-size: 11px; font-weight: 700; letter-spacing: 0.03em; color: var(--rl-muted); }
.rl-section-toggle { appearance: none; display: flex; align-items: center; gap: 4px; flex: 1; min-width: 0; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.rl-section-toggle .rl-projects-title { flex: 0 1 auto; }
.rl-section-toggle:hover .rl-projects-title { color: var(--rl-ink); }
.rl-section-toggle:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 2px; border-radius: 4px; }
.rl-projects-head .rl-identity { display: inline-flex; align-items: center; flex: 0 1 auto; max-width: 46%; padding: 2px 7px; border-radius: 999px; background: var(--rl-surface-2); color: var(--rl-muted); font-size: 10.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rl-project-row { appearance: none; display: flex; align-items: center; gap: 6px; width: 100%; padding: 7px 10px; border: 0; border-radius: 10px; background: transparent; color: var(--rl-ink); font-family: inherit; font-size: 12.5px; font-weight: 600; line-height: 1.35; text-align: left; cursor: pointer; transition: background-color 140ms ease-out, color 140ms ease-out; }
.rl-project-row:hover { background: var(--rl-hover); }
.rl-project-row[draggable="true"] { cursor: grab; }
.rl-project-row[draggable="true"]:active { cursor: grabbing; }
.rl-project-row.is-dragging { opacity: 0.45; }
.rl-project-row.is-drop-target { background: var(--rl-tint); box-shadow: inset 0 2px 0 var(--rl-accent); }
.rl-project-row.is-active { background: var(--rl-tint); color: var(--rl-accent); }
.rl-project-row:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: -2px; }
/* A Space row under 团队: same rhythm as a project row, one step in. */
.rl-space-row { width: 100%; padding-left: 14px; }
.rl-space-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rl-project-caret { width: 12px; flex: 0 0 12px; text-align: center; font-size: 10px; color: var(--rl-muted); }
.rl-project-row.is-active .rl-project-caret { color: var(--rl-accent); }
.rl-project-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rl-project-children { margin: 2px 0 10px 4px; padding-left: 8px; border-left: 0; }
.rl-project-children .rl-section-head { padding: 6px 4px 4px; }
.rl-project-children .rl-section-title { font-size: 10.5px; font-weight: 600; color: var(--rl-muted); }
.rl-project-children .rl-list { padding: 0; }
.rl-project-children .rl-section + .rl-section { margin-top: 10px; }
.rl-project-children .rl-item { padding: 7px 8px; }
.rl-local-projects { display: flex; flex-direction: column; gap: 6px; margin: 6px 6px 4px; padding: 8px; border: 1px solid var(--rl-rule); border-radius: 12px; background: var(--rl-bg); }
.rl-local-projects-head { display: flex; align-items: center; gap: 8px; justify-content: space-between; }
.rl-local-projects-title { font-size: 11px; font-weight: 700; color: var(--rl-muted); }
.rl-local-rescan { appearance: none; border: 0; background: transparent; color: var(--rl-accent); font: inherit; font-size: 10.5px; font-weight: 600; padding: 2px 5px; border-radius: 6px; cursor: pointer; }
.rl-local-rescan:hover:not(:disabled) { background: var(--rl-tint); }
.rl-local-rescan:disabled { opacity: 0.5; cursor: default; }
.rl-local-list { display: flex; flex-direction: column; gap: 3px; }
.rl-local-repo { appearance: none; display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 8px; border: 0; border-radius: 8px; background: var(--rl-surface); color: var(--rl-ink); font: inherit; font-size: 11.5px; font-weight: 600; text-align: left; cursor: pointer; }
.rl-local-repo:hover { background: var(--rl-tint); color: var(--rl-accent); }
.rl-local-repo:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 1px; }
.rl-local-repo-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rl-local-repo-add { flex: 0 0 auto; color: var(--rl-accent); font-weight: 700; }
.rl-local-repo-status { flex: 0 0 auto; width: 6px; height: 6px; border-radius: 50%; background: var(--rl-rule-strong); }
.rl-local-repo-status.is-online { background: #33b98a; }
.rl-project-add-wrap { position: relative; }
.rl-account-picker { display: flex; flex-direction: column; gap: 6px; margin: 6px 6px 2px; padding: 8px; border: 1px solid var(--rl-rule); border-radius: 12px; background: var(--rl-gb-surface, var(--rl-surface)); box-shadow: 0 6px 18px rgba(28, 43, 74, 0.10); }
.rl-account-picker-head { display: flex; align-items: center; gap: 4px; }
.rl-account-picker-head .rl-input { flex: 1; min-width: 0; height: 28px; padding: 0 8px; font-size: 11px; }
.rl-account-picker-close { appearance: none; border: 0; background: transparent; color: var(--rl-muted); font: inherit; font-size: 15px; line-height: 1; width: 24px; height: 24px; border-radius: 7px; cursor: pointer; flex: 0 0 auto; }
.rl-account-picker-close:hover { background: var(--rl-surface-2); color: var(--rl-ink); }
.rl-account-picker-tabs { display: flex; flex-wrap: wrap; gap: 3px; }
.rl-account-picker-tab { appearance: none; border: 0; border-radius: 999px; padding: 3px 8px; background: transparent; color: var(--rl-muted); font: inherit; font-size: 10.5px; font-weight: 600; cursor: pointer; }
.rl-account-picker-tab:hover { color: var(--rl-ink); background: var(--rl-hover); }
.rl-account-picker-tab.is-active { color: var(--rl-accent); background: var(--rl-tint); }
.rl-account-repo-list { display: flex; flex-direction: column; gap: 2px; max-height: 232px; overflow-y: auto; }
.rl-account-repo { appearance: none; display: flex; align-items: center; gap: 6px; width: 100%; padding: 6px 7px; border: 0; border-radius: 8px; background: transparent; color: var(--rl-ink); font: inherit; font-size: 11px; font-weight: 600; text-align: left; cursor: pointer; }
.rl-account-repo:hover { background: var(--rl-tint); color: var(--rl-accent); }
.rl-account-repo:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 1px; }
.rl-account-repo-provider { flex: 0 0 auto; min-width: 0; padding: 2px 4px; border-radius: 5px; background: var(--rl-surface-2); color: var(--rl-muted); font-size: 8.5px; font-weight: 700; letter-spacing: 0.01em; }
.rl-account-repo-provider.is-gitee { color: #b4532a; }
.rl-account-repo-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rl-account-repo-private { flex: 0 0 auto; color: var(--rl-muted); font-size: 9px; font-weight: 500; opacity: 0.8; }
.rl-account-repo-source { flex: 0 0 auto; padding: 1px 4px; border-radius: 4px; background: var(--rl-tint); color: var(--rl-accent); font-size: 8.5px; font-weight: 600; }
.rl-account-picker-empty { padding: 8px 4px; color: var(--rl-muted); font-size: 11px; text-align: center; }
.rl-project-suggest { color: var(--rl-accent); }
.rl-project-suggest:hover { background: var(--rl-tint); }
.rl-project-suggest-plus { width: 10px; text-align: center; color: var(--rl-accent); font-weight: 700; font-size: 13px; line-height: 1; }
.rl-project-suggest .rl-project-name { color: var(--rl-accent); }
.rl-project-add-btn { appearance: none; display: inline-flex; align-items: center; gap: 4px; margin: 6px 6px 0; padding: 5px 8px; border: 0; border-radius: 999px; background: transparent; color: var(--rl-muted); font: inherit; font-size: 11px; font-weight: 600; cursor: pointer; }
.rl-project-add-btn:hover { color: var(--rl-accent); background: var(--rl-tint); }
.rl-project-add-btn:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 2px; }
.rl-project-manual { margin: 6px 6px 2px; }
.rl-project-manual .rl-input { flex: 1; min-width: 0; height: 28px; padding: 0 8px; font-size: 11px; }

/* =====================================================================
   Layout pass (impeccable): one gutter, one measure, one sidebar rhythm.
   - The reading column stops at 760px however wide the pane gets; the
     composer shares the same measure, so all left edges line up.
   - Every sidebar row starts at the same x: 8px pane padding + 10px row padding.
   - Narrow panes keep the 12px gutter (the container query below).
   ===================================================================== */
.rl-root { --rl-gutter: 22px; --rl-measure: 760px; }
.rl-thread-head, .rl-scroll { width: 100%; max-width: calc(var(--rl-measure) + var(--rl-gutter) * 2); margin-inline: auto; }
.rl-thread-head { padding-left: var(--rl-gutter); padding-right: var(--rl-gutter); }
.rl-scroll { padding-left: var(--rl-gutter); padding-right: var(--rl-gutter); }
/* padding, not max-width: the composer's top border still spans the whole pane */
.rl-composer { padding-left: max(var(--rl-gutter), calc((100% - var(--rl-measure)) / 2)); padding-right: max(var(--rl-gutter), calc((100% - var(--rl-measure)) / 2)); }
/* sidebar rhythm: every row starts at 8 + 10 = 18px */
.rl-sidebar-brand { padding: 6px 10px 10px; }
.rl-sidebar .rl-inbox-entry { width: 100%; margin: 0 0 8px; padding: 9px 10px; }
.rl-section-head { padding: 8px 10px 4px; }
.rl-projects-head { padding: 8px 10px 4px; }
/* Team group: the chat repo's channels, pinned above the project list. */
.rl-team { display: flex; flex-direction: column; }
/* Unread inside the team group: bold name + small count, so a folded group still signals. */
.rl-section-toggle.has-unread .rl-projects-title { font-weight: 800; color: var(--rl-ink); }
.rl-team-unread { display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; padding: 0 4px; margin-left: 4px; border-radius: 999px; background: var(--rl-accent); color: var(--rl-on-accent, #fff); font-size: 10px; font-weight: 700; font-variant-numeric: tabular-nums; }
.rl-team-empty { appearance: none; border: 0; background: transparent; width: 100%; text-align: left; padding: 6px 14px 8px 22px; color: var(--rl-muted); font: inherit; font-size: 12px; cursor: pointer; }
.rl-team-empty:hover { color: var(--rl-ink); background: var(--rl-hover); }
.rl-team-empty:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: -2px; }
.rl-project-add-btn { margin: 6px 0 0; padding: 5px 10px; }
/* title scale: one channel title size, one topic size, one body size */
.rl-thread-title, .rl-thread-head.is-channel .rl-thread-title { font-size: 17px; line-height: 1.25; letter-spacing: -0.012em; }
.rl-topic { font-size: 12.5px; line-height: 1.5; }
.rl-msg .rl-body-text { font-size: 13.5px; line-height: 1.6; }
@container ghc (max-width: 560px) {
  .rl-root { --rl-gutter: 12px; }
}

/* ---- settings page refresh ---- */
.rl-settings-page { background: var(--rl-bg); }
.rl-settings-header { padding: 16px 20px 10px; border-bottom: 0; gap: 8px; }
.rl-settings-header .rl-title { font-size: 19px; font-weight: 700; letter-spacing: -0.015em; }
.rl-settings-body { padding: 4px 18px 64px; gap: 12px; max-width: 640px; width: 100%; margin: 0 auto; }
.rl-settings-card { display: flex; flex-direction: column; gap: 10px; padding: 14px; border: 1px solid var(--rl-rule); border-radius: 16px; background: var(--rl-surface); }
.rl-settings-card .rl-wizard-section-title { margin: 0; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; color: var(--rl-muted); }
.rl-lang-opts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 3px; padding: 3px; border-radius: 12px; background: var(--rl-surface-2); }
.rl-lang-btn { appearance: none; border: 0; border-radius: 9px; min-height: 30px; padding: 5px 8px; background: transparent; color: var(--rl-muted); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; transition: background-color 140ms ease-out, color 140ms ease-out; }
.rl-lang-btn:hover { color: var(--rl-ink); }
.rl-lang-btn.is-active { background: var(--rl-accent); color: #fff; box-shadow: 0 2px 6px rgba(63, 102, 240, 0.24); }
.rl-lang-btn:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 1px; }
.rl-account-card { display: flex; align-items: center; gap: 10px; padding: 9px; border-radius: 12px; background: var(--rl-bg); border: 1px solid var(--rl-rule); }
.rl-account-mark { width: 32px; height: 32px; flex: 0 0 32px; display: inline-flex; align-items: center; justify-content: center; border-radius: 10px; background: var(--rl-surface-2); color: var(--rl-muted); font-size: 10px; font-weight: 700; letter-spacing: 0.02em; }
.rl-account-mark.is-on { background: var(--rl-tint); color: var(--rl-accent); }
.rl-account-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.rl-account-name { font-size: 12.5px; font-weight: 700; color: var(--rl-ink); }
.rl-account-status { display: flex; align-items: center; gap: 5px; font-size: 11px; color: var(--rl-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rl-account-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--rl-rule-strong); flex: 0 0 auto; }
.rl-account-dot.is-on { background: #33b98a; box-shadow: 0 0 0 2px color-mix(in srgb, #33b98a 18%, transparent); }
.rl-settings-repos { display: flex; flex-wrap: wrap; gap: 6px; }
.rl-settings-repo { display: inline-flex; align-items: center; padding: 4px 9px; border-radius: 999px; background: var(--rl-surface-2); color: var(--rl-ink); font-size: 11px; font-weight: 600; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rl-settings-add-repo { display: flex; gap: 6px; align-items: center; }
.rl-settings-add-repo .rl-input { flex: 1; min-width: 0; height: 30px; padding: 0 10px; border: 1px solid var(--rl-rule); background: var(--rl-bg); font-size: 11.5px; }
.rl-settings-add-repo .rl-btn { border-radius: 999px; }
.rl-token-form { padding: 2px 0 0; gap: 6px; }
.rl-token-form .rl-input { border: 1px solid var(--rl-rule); background: var(--rl-bg); height: 32px; }
.rl-token-form .rl-btn { align-self: flex-start; border-radius: 999px; }
.rl-settings-body .rl-follow-fields { gap: 8px; }
.rl-settings-body .rl-check { font-size: 12px; color: var(--rl-ink); }
.rl-usage-list { display: flex; flex-direction: column; gap: 8px; border: 0; background: transparent; padding: 0; }
.rl-settings-collapse { appearance: none; display: flex; align-items: center; gap: 8px; width: 100%; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.rl-settings-collapse:hover .rl-wizard-section-title { color: var(--rl-ink); }
.rl-settings-collapse:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 3px; border-radius: 4px; }
.rl-settings-chevron { font-size: 10px; color: var(--rl-muted); flex: 0 0 auto; }
.rl-usage-total { font-size: 11px; color: var(--rl-muted); white-space: nowrap; }
.rl-usage-row { display: flex; align-items: center; gap: 10px; border: 0; padding: 0; font-size: 11.5px; }
.rl-usage-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.rl-usage-label { color: var(--rl-ink); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.rl-usage-bar { height: 5px; border-radius: 999px; background: var(--rl-surface-2); overflow: hidden; display: block; }
.rl-usage-fill { display: block; height: 100%; border-radius: 999px; background: var(--rl-accent); opacity: 0.8; }
.rl-usage-count { color: var(--rl-ink); font-weight: 700; font-variant-numeric: tabular-nums; min-width: 26px; text-align: right; }
.rl-settings-links { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.rl-tool-tile { appearance: none; border: 1px solid var(--rl-rule); background: var(--rl-bg); color: var(--rl-ink); border-radius: 12px; min-height: 38px; padding: 8px 10px; font: inherit; font-size: 12px; font-weight: 600; text-align: left; cursor: pointer; transition: background-color 140ms ease-out, border-color 140ms ease-out, color 140ms ease-out; }
.rl-tool-tile:hover { background: var(--rl-tint); border-color: transparent; color: var(--rl-accent); }
.rl-tool-tile:focus-visible { outline: 2px solid var(--rl-accent); outline-offset: 2px; }
@container ghc (max-width: 420px) {
  .rl-settings-header { padding: 12px 14px 8px; }
  .rl-settings-body { padding: 4px 12px 60px; gap: 10px; }
  .rl-settings-card { padding: 12px; border-radius: 14px; }
}

/* ---- memory page refresh ---- */
.rl-memory { padding: 14px 18px 30px; gap: 16px; }
.rl-memory-scope { gap: 8px; }
.rl-memory-scope-head { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.rl-memory-scope-title { margin: 0; font-size: 12px; font-weight: 700; color: var(--rl-ink); letter-spacing: 0.01em; white-space: nowrap; }
.rl-memory-scope-note { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: var(--rl-muted); }
.rl-memory-slots { display: flex; flex-direction: column; gap: 8px; }
.rl-memory-slots .rl-memory-slot { padding: 10px 12px; border-radius: 12px; gap: 6px; background: var(--rl-surface); }
.rl-memory-slot.is-editing { border-color: var(--rl-accent); box-shadow: 0 0 0 3px var(--rl-tint); }
.rl-memory-slot-head { align-items: center; gap: 8px; flex-wrap: nowrap; }
.rl-memory-slot-label { font-size: 12px; }
.rl-memory-slot-meta { flex: 1 1 auto; min-width: 0; margin-left: 0; text-align: right; font-size: 10.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rl-memory-edit-btn { flex: 0 0 auto; min-height: 24px; padding: 3px 8px; border-radius: 999px; font-size: 11px; }
.rl-memory-preview { font-size: 12px; line-height: 1.55; color: var(--rl-muted); white-space: pre-wrap; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.rl-memory-preview.is-empty { color: var(--rl-rule-strong); }
.rl-memory-editor { display: flex; flex-direction: column; gap: 8px; }
.rl-memory-editor .rl-memory-textarea { min-height: 110px; background: var(--rl-bg); border: 1px solid var(--rl-rule); border-radius: 10px; padding: 9px 11px; font-size: 12.5px; line-height: 1.55; }
.rl-memory-slot-foot { gap: 8px; }
.rl-memory-budget { font-size: 10.5px; color: var(--rl-muted); line-height: 1.4; }
@container ghc (max-width: 420px) {
  .rl-memory { padding: 12px 12px 26px; }
}

/* ---- sidebar redesign: quiet single-column navigation rail ---- */
.rl-sidebar-scroll { padding: 8px 8px 22px; }
.rl-sidebar-brand { padding: 4px 10px 8px; align-items: center; }
.rl-sidebar-brand .rl-brand-mark { width: 28px; height: 28px; border-radius: 9px; box-shadow: 0 3px 8px rgba(28, 43, 74, 0.14); }
.rl-sidebar-brand .rl-brand-mark svg { width: 28px; height: 28px; }
.rl-sidebar .rl-inbox-entry { width: 100%; margin: 0 0 10px; padding: 8px 10px; border-radius: 10px; background: transparent; color: var(--rl-ink); font-size: 12.5px; font-weight: 600; transition: background-color 140ms ease-out, color 140ms ease-out; }
.rl-sidebar .rl-inbox-entry:hover { background: var(--rl-hover); color: var(--rl-ink); }
.rl-sidebar .rl-inbox-entry svg { color: var(--rl-accent); }
.rl-inbox-entry-label { flex: 1; min-width: 0; }
.rl-team, .rl-projects { margin-top: 0; }
.rl-team { gap: 0; }
.rl-projects-head { padding: 4px 10px 4px; gap: 6px; min-height: 30px; }
.rl-team-head { padding: 4px 10px 4px; gap: 6px; min-height: 30px; }
.rl-team + .rl-projects { margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--rl-rule); }
.rl-projects-title { font-size: 11.5px; font-weight: 650; letter-spacing: 0.02em; color: var(--rl-muted); }
.rl-section-toggle { gap: 5px; }
.rl-section-toggle .rl-project-caret { width: 10px; flex: 0 0 10px; font-size: 9px; }
.rl-team.is-active .rl-section-toggle .rl-projects-title { color: var(--rl-accent); }
.rl-team.is-active .rl-section-toggle .rl-project-caret { color: var(--rl-accent); }
.rl-projects-head .rl-btn.rl-icon-btn { width: 22px; height: 22px; border-radius: 7px; color: var(--rl-muted); }
.rl-projects-head > .rl-btn.rl-icon-btn { flex: 0 0 auto; }
.rl-projects-head .rl-btn.rl-icon-btn:hover { color: var(--rl-accent); background: var(--rl-tint); }
.rl-projects-head .rl-identity { max-width: 42%; padding: 1px 4px; border-radius: 0; background: transparent; font-size: 10.5px; font-weight: 500; color: var(--rl-muted); opacity: 0.85; }
.rl-project-row { padding: 7px 10px; border-radius: 9px; gap: 6px; font-size: 12.5px; }
.rl-project-row.is-active { background: var(--rl-tint); color: var(--rl-accent); font-weight: 700; }
.rl-project-row.is-dragging { opacity: 0.4; }
.rl-project-row.is-drop-target { background: var(--rl-tint-strong, var(--rl-tint)); box-shadow: inset 0 2px 0 var(--rl-accent); }
.rl-project-children { margin: 0 0 8px 2px; padding-left: 4px; display: flex; flex-direction: column; gap: 2px; }
.rl-project-children .rl-section { margin: 0; }
.rl-project-children .rl-section-head { padding: 4px 8px 2px 8px; align-items: center; gap: 6px; }
.rl-project-children .rl-section-title { font-size: 10.5px; font-weight: 600; letter-spacing: 0.02em; color: var(--rl-muted); }
.rl-project-children .rl-section-head .rl-btn.rl-icon-btn { width: 22px; height: 22px; border-radius: 7px; color: var(--rl-muted); }
.rl-project-children .rl-section-head .rl-btn.rl-icon-btn:hover { background: var(--rl-tint); color: var(--rl-accent); }
.rl-project-children .rl-section + .rl-section { margin-top: 4px; }
.rl-project-children .rl-list { padding: 0; }
.rl-project-children .rl-item { padding: 7px 8px; border-radius: 8px; }
.rl-project-children .rl-show-closed { margin: 2px 8px 0; font-size: 10.5px; }
.rl-team .rl-list { padding: 0; }
.rl-team .rl-item { padding: 7px 10px; border-radius: 9px; }
.rl-team-empty { padding: 6px 10px 8px 28px; margin: 0; border-radius: 8px; font-size: 11.5px; }
.rl-project-add-wrap { margin-top: 2px; }
.rl-project-add-btn { display: flex; width: calc(100% - 4px); margin: 4px 2px 0; padding: 7px 10px; border-radius: 9px; font-size: 11.5px; color: var(--rl-muted); }
.rl-project-add-btn:hover { background: var(--rl-hover); color: var(--rl-accent); }
.rl-project-add-btn:disabled { opacity: 0.55; cursor: default; }
.rl-account-picker { margin: 4px 2px 2px; padding: 7px; border: 1px solid var(--rl-rule); border-radius: 12px; background: var(--rl-surface); box-shadow: 0 6px 16px rgba(28, 43, 74, 0.08); gap: 5px; }
.rl-account-picker-head .rl-input { height: 28px; border-radius: 8px; background: var(--rl-bg); border: 1px solid var(--rl-rule); }
.rl-account-picker-tabs { padding: 0 2px; }
.rl-account-picker-tab { padding: 3px 7px; }
.rl-account-repo { padding: 6px 6px; border-radius: 8px; font-size: 11px; }
@container ghc (max-width: 420px) {
  .rl-sidebar-scroll { padding: 6px 6px 20px; }
  .rl-sidebar-brand { padding: 3px 10px 7px; }
  .rl-project-children { margin-left: 0; padding-left: 2px; }
}

/* Team channel rows: secondary ink by default so the group does not shout. */
.rl-team .rl-item { color: var(--rl-muted); }
.rl-team .rl-item:hover { color: var(--rl-ink); }
.rl-team .rl-item.is-active { color: var(--rl-accent); }
.rl-team .rl-item-title { font-size: 12.5px; font-weight: 500; }
.rl-team .rl-item:hover .rl-item-title { font-weight: 600; }
.rl-team .rl-item.is-active .rl-item-title { color: var(--rl-accent); font-weight: 600; }

/* Team channels read as children of the Team heading. */
.rl-team .rl-list { padding-left: 15px; }
.rl-team .rl-item { padding-left: 10px; padding-right: 10px; }

/* ---- project memory initialization ---- */
.rl-memory-init-card { display: flex; flex-direction: column; gap: 10px; padding: 12px 14px; border: 1px solid var(--rl-rule); border-radius: 14px; background: var(--rl-surface); }
.rl-memory-init-head { display: flex; align-items: center; gap: 8px; justify-content: space-between; }
.rl-memory-init-copy { display: flex; align-items: baseline; gap: 8px; min-width: 0; flex-wrap: wrap; }
.rl-memory-init-copy .rl-wizard-section-title { margin: 0; }
.rl-memory-init-status { font-size: 11px; color: var(--rl-muted); }
.rl-memory-init-draft { display: flex; flex-direction: column; gap: 10px; }
.rl-memory-init-draft-head { display: flex; align-items: baseline; gap: 8px; }
.rl-memory-init-hint { font-size: 11px; color: var(--rl-muted); }
.rl-memory-init-field { display: flex; flex-direction: column; gap: 4px; }
.rl-memory-init-label { font-size: 11.5px; font-weight: 600; color: var(--rl-muted); }
.rl-memory-init-draft .rl-memory-textarea { min-height: 70px; background: var(--rl-bg); border: 1px solid var(--rl-rule); border-radius: 10px; padding: 8px 10px; font-size: 12px; line-height: 1.5; }

/* Standalone /agent in message bodies reads as a command chip. */
.rl-agent-command { display: inline-flex; align-items: center; gap: 3px; padding: 1px 5px 1px 4px; border-radius: 5px; background: var(--rl-tint); color: var(--rl-accent); font-size: 0.92em; font-weight: 600; line-height: 1.35; vertical-align: baseline; white-space: nowrap; }
.rl-agent-command svg { display: block; flex: 0 0 auto; }

/* ---- pending invitations in 跟进 ---- */
.rl-invite-org { font-size: 11px; color: var(--rl-muted); line-height: 1.5; }
.rl-invite-org .rl-md-link { font-weight: 600; }
`

    const S = {
      root: { display: 'flex', flexDirection: 'column', width: '100%', height: '100%', minHeight: 0, boxSizing: 'border-box', background: C.base, color: C.text, fontSize: 13 },
      header: { display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', borderBottom: '1px solid ' + C.border, flexShrink: 0 },
      title: { fontSize: 15, fontWeight: 600, margin: 0 },
      spacer: { flex: 1 },
      subtle: { color: C.text2, fontSize: 12 },
      body: { display: 'flex', flex: 1, minHeight: 0 },
      sidebar: { width: 300, minWidth: 200, flexShrink: 0, display: 'flex', flexDirection: 'column', borderRight: '1px solid ' + C.border, minHeight: 0 },
      sidebarTop: { padding: '10px 12px', borderBottom: '1px solid ' + C.border, display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0 },
      select: { width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid ' + C.border2, background: C.layer1, color: C.text, fontSize: 13 },
      input: { flex: 1, minWidth: 0, padding: '6px 8px', borderRadius: 6, border: '1px solid ' + C.border2, background: C.layer1, color: C.text, fontSize: 13 },
      btn: { padding: '6px 12px', borderRadius: 6, border: '1px solid ' + C.border2, background: C.layer1, color: C.text, fontSize: 13, cursor: 'pointer' },
      btnPrimary: { padding: '6px 14px', borderRadius: 6, border: 'none', background: 'var(--dsw-alias-button-primary-fill)', color: 'var(--dsw-alias-label-primary-foreground)', fontSize: 13, cursor: 'pointer', fontWeight: 500 },
      list: { flex: 1, overflowY: 'auto', minHeight: 0 },
      item: (active) => ({ display: 'block', width: '100%', textAlign: 'left', background: active ? C.layer2 : 'transparent', border: 'none', borderBottom: '1px solid ' + C.border, padding: '8px 12px', cursor: 'pointer', color: 'inherit', font: 'inherit' }),
      itemTitle: { fontWeight: 500, marginBottom: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      right: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 },
      threadHead: { padding: '10px 16px', borderBottom: '1px solid ' + C.border, flexShrink: 0 },
      scroll: { flex: 1, overflowY: 'auto', minHeight: 0, padding: '12px 16px' },
      comment: { padding: '8px 10px', borderRadius: 8, background: C.layer1, marginBottom: 10, border: '1px solid ' + C.border },
      commentBody: { whiteSpace: 'pre-wrap', wordBreak: 'break-word', marginTop: 4, lineHeight: 1.5 },
      composer: { borderTop: '1px solid ' + C.border, padding: '10px 16px', display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0 },
      textarea: { width: '100%', minHeight: 64, boxSizing: 'border-box', resize: 'vertical', padding: '8px 10px', borderRadius: 8, border: '1px solid ' + C.border2, background: C.layer1, color: C.text, font: 'inherit', lineHeight: 1.5 },
      notice: { padding: '8px 16px', color: C.error, fontSize: 12, borderBottom: '1px solid ' + C.border },
      empty: { padding: 24, color: C.text2, textAlign: 'center' },
    }

    function SkeletonList() {
      return h('div', { className: 'rl-list', 'aria-hidden': 'true' },
        [0, 1, 2, 3, 4].map((i) => h('div', { key: i, className: 'rl-skel-row' },
          h('div', { className: 'rl-skel', style: { width: '34%' } }),
          h('div', { className: 'rl-skel', style: { width: '82%', marginTop: 6 } }),
          h('div', { className: 'rl-skel', style: { width: '58%', marginTop: 6 } }),
        )),
      )
    }

    function ThreadList({ threads, selected, onSelect, loading, error }) {
      if (loading) return h(SkeletonList)
      if (error) return h('div', { className: 'rl-empty rl-error' }, error)
      if (!threads.length) return h('div', { className: 'rl-empty' }, '这个仓库还没有 issue 或 PR。')
      return h('div', { className: 'rl-list' },
        threads.map((t) => h('button', {
          key: t.number, type: 'button',
          className: 'rl-item'
            + (selected === t.number ? ' is-active' : '')
            + (t.archived ? ' is-archived' : ''),
          'aria-current': selected === t.number ? 'true' : undefined,
          onClick: () => onSelect(t.number), title: t.title,
        },
          h('div', { className: 'rl-item-kicker' },
            h('span', { className: 'rl-num' }, '#' + t.number),
            h('span', { className: 'rl-badge' }, t.isPull ? 'PR' : 'Issue'),
            t.state && t.state !== 'open' ? h('span', { className: 'rl-badge' }, t.state) : null,
          ),
          h('div', { className: 'rl-item-title' },
            h('span', { className: 'rl-grow rl-item-title-text' }, t.title),
            t.updatedAt ? h('span', { className: 'rl-item-time', title: when(t.updatedAt) }, relativeWhen(t.updatedAt)) : null,
          ),
        )),
      )
    }

    /**
     * Hover card for a message author. Shows what the panel itself knows:
     * avatar (collaborators only), @login, message count in this thread, and
     * two actions — mention them here, or open their profile on the provider.
     * No bio, no follow: that is the provider's job, not a chat panel's.
     */
    function UserCard({ facts, onMention, anchor }) {
      const [imgFailed, setImgFailed] = useState(false)
      const tone = avatarTone(facts.login)
      const avatar = facts.avatarUrl && !imgFailed
        ? h('img', { className: 'rl-usercard-avatar', src: facts.avatarUrl, alt: '', onError: () => setImgFailed(true) })
        : h('span', { className: 'rl-usercard-avatar rl-usercard-avatar-fallback', 'aria-hidden': 'true', style: { background: tone[0], color: tone[1] } }, facts.login.slice(0, 1).toUpperCase())
      return h('div', { className: 'rl-usercard', role: 'dialog', 'aria-label': '@' + facts.login, style: { top: anchor.top + 'px', left: anchor.left + 'px' } },
        h('div', { className: 'rl-usercard-head' },
          avatar,
          h('div', { className: 'rl-usercard-id', minWidth: 0 },
            h('div', { className: 'rl-usercard-name' }, facts.displayName),
            h('div', { className: 'rl-meta' }, '@' + facts.login),
          ),
        ),
        h('div', { className: 'rl-meta' }, facts.messageCount + ' 条消息' + (facts.isMember ? ' · 成员' : '')),
        h('div', { className: 'rl-usercard-actions' },
          h('button', { type: 'button', className: 'rl-btn rl-btn-mini', onClick: () => onMention(facts.login) }, '@ 提及'),
          h('a', { className: 'rl-btn rl-btn-mini', href: facts.profileUrl, target: '_blank', rel: 'noopener noreferrer' }, '主页 ↗'),
        ),
      )
    }

    /**
     * An author name that reveals its UserCard on hover (300 ms in, 200 ms
     * out) and on keyboard focus. Escape or an outside press closes it.
     */
    /**
     * Place the card in viewport coordinates from the button's rect: below it
     * by default, above when fewer than CARD_H px remain underneath, and
     * nudged left so it never runs off the right edge. Pure.
     */
    const USER_CARD_H = 150
    function userCardAnchor(rect, vw, vh) {
      const below = rect.bottom + 6
      const flip = below + USER_CARD_H > vh && rect.top - 6 - USER_CARD_H > 0
      const left = Math.max(8, Math.min(rect.left, vw - 288 - 8))
      return { top: flip ? rect.top - 6 - USER_CARD_H : below, left, flip }
    }

    /**
     * The Agent's avatar: the owner's own letter and pastel (it is their
     * digital double, not another species) plus one small accent dot with a
     * bg-coloured ring at the lower right — the relay baton passed to it.
     * The same mark is used wherever the Agent appears: the @ picker, an
     * agent mention in a body, and messages the Agent drafted.
     */
    function AgentAvatar({ login, size }) {
      const tone = avatarTone(login)
      const s = size || 14
      return h('span', { className: 'rl-agent-avatar', 'aria-hidden': 'true', style: { width: s, height: s, background: tone[0], color: tone[1] } },
        String(login || '?').slice(0, 1).toUpperCase(),
        h('span', { className: 'rl-agent-dot' }),
      )
    }

    function AuthorButton({ id, login, facts, onMention, cardId, setCardId, agent }) {
      // Each button owns its card slot. Two buttons for the same person (the
      // message head and an @mention in the body, or two grouped messages)
      // must not share one open state, or every card pops at once.
      const key = id || 'a:' + login
      const open = cardId === key
      const btnRef = useRef(null)
      const [anchor, setAnchor] = useState(null)
      const enterTimer = useRef(null)
      const leaveTimer = useRef(null)
      const place = () => setAnchor(userCardAnchor(btnRef.current.getBoundingClientRect(), window.innerWidth, window.innerHeight))
      const show = () => { clearTimeout(leaveTimer.current); clearTimeout(enterTimer.current); enterTimer.current = setTimeout(() => { place(); setCardId(key) }, 300) }
      const hide = () => { clearTimeout(enterTimer.current); leaveTimer.current = setTimeout(() => setCardId(null), 200) }
      useEffect(() => () => { clearTimeout(enterTimer.current); clearTimeout(leaveTimer.current) }, [])
      // While open, follow the button as the list scrolls or the panel resizes.
      useEffect(() => {
        if (!open) return undefined
        const follow = () => place()
        window.addEventListener('scroll', follow, true)
        window.addEventListener('resize', follow)
        return () => { window.removeEventListener('scroll', follow, true); window.removeEventListener('resize', follow) }
      }, [open])
      return h('span', { className: 'rl-author-wrap', onMouseEnter: show, onMouseLeave: hide },
        h('button', {
          ref: btnRef,
          type: 'button', className: 'rl-author' + (agent ? ' is-agent' : ''), 'aria-expanded': open ? 'true' : 'false',
          'data-rl-popover-toggle': '',
          // Keyboard focus opens the card; a mouse click also focuses, and
          // must not re-open what the click just toggled.
          onFocus: (e) => { try { if (e.target.matches(':focus-visible')) show() } catch { show() } },
          onClick: () => { if (open) setCardId(null); else { place(); setCardId(key) } },
          title: agent ? '@' + login + ' 的 Agent' : undefined,
        }, agent ? h(AgentAvatar, { login, size: 14 }) : null, '@' + login),
        open && facts && anchor ? h(UserCard, { facts, onMention, anchor }) : null,
      )
    }

    function ThreadView({ detail, loading, error, draft, setDraft, sending, onSend, onWake, wakeNote, onDraftReply, draftNote, channelActions, issueActions, onBack, repo, repoInfo, reactionsEnabled, viewerLogin, onRefresh, members, providerBase, onProposeTask }) {
      const scrollRef = useRef(null)
      const draftRef = useRef(null)
      const menuRef = useRef(null)
      const [reactions, setReactions] = useState({})
      const [editingId, setEditingId] = useState(null)
      const [editDraft, setEditDraft] = useState('')
      const [busyId, setBusyId] = useState(null)
      const [flash, setFlash] = useState('')
      const [replyTarget, setReplyTarget] = useState(null)
      // "引用原文" on the reply banner: when on, the composer seeds the draft
      // with the answered message as a Markdown quote. Off by default — the
      // banner already shows what is being answered.
      const [quoteOriginal, setQuoteOriginal] = useState(false)
      const [collapsedThreads, setCollapsedThreads] = useState({})
      // Which message's reaction picker is open (one at a time). The standing
      // "＋" pill opens this; choosing an emoji calls doReact and closes it.
      const [pickerId, setPickerId] = useState(null)
      // Which message's "more" menu is open (one at a time). Opening one
      // closes the other; both close on outside press and Escape.
      const [menuId, setMenuId] = useState(null)
      useEffect(() => {
        if (menuId === null && pickerId === null) return undefined
        const onDown = (e) => {
          if (e.target && e.target.closest && e.target.closest('.rl-msg-menu, .rl-reaction-picker, .rl-usercard, [data-rl-popover-toggle]')) return
          setMenuId(null)
          setPickerId(null)
        }
        const onKey = (e) => { if (e.key === 'Escape') { setMenuId(null); setPickerId(null); setCardId(null) } }
        document.addEventListener('mousedown', onDown)
        document.addEventListener('keydown', onKey)
        return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
      }, [menuId, pickerId])
      const [cardId, setCardId] = useState(null)
      const [channelMenuOpen, setChannelMenuOpen] = useState(false)
      const [inviteOpen, setInviteOpen] = useState(false)
      const [inviteDraft, setInviteDraft] = useState('')
      // Close the channel menu on outside click or Escape, like a native menu.
      useEffect(() => {
        if (!channelMenuOpen) return undefined
        const onDown = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setChannelMenuOpen(false) }
        const onKey = (e) => { if (e.key === 'Escape') setChannelMenuOpen(false) }
        document.addEventListener('mousedown', onDown)
        document.addEventListener('keydown', onKey)
        return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
      }, [channelMenuOpen])
      // Close it when switching to another thread too.
      useEffect(() => { setChannelMenuOpen(false) }, [detail ? detail.number : null])
      // A thread payload may arrive without comments (provider lag, partial mock); normalize once.
      const comments = detail && Array.isArray(detail.comments) ? detail.comments : []
      const messageCount = comments.length
      useEffect(() => {
        const el = scrollRef.current
        if (!el) return
        if (typeof el.scrollTo === 'function') el.scrollTo(0, el.scrollHeight)
        else el.scrollTop = el.scrollHeight
      }, [messageCount, detail ? detail.number : null, repo])
      // Grow the composer textarea like Slack's.
      useEffect(() => {
        const el = draftRef.current
        if (!el || !el.style) return
        el.style.height = 'auto'
        el.style.height = Math.min(200, Math.max(44, el.scrollHeight || 44)) + 'px'
      }, [draft])

      const say = (msg) => {
        setFlash(msg)
        if (typeof setTimeout === 'function') setTimeout(() => setFlash(''), 2600)
      }

      // Reactions are GitHub-only (Gitee has no reactions API).
      useEffect(() => {
        if (!detail || !reactionsEnabled || !repo) { setReactions({}); return undefined }
        let cancelled = false
        api('/reactions?repo=' + encodeURIComponent(repo) + '&number=' + encodeURIComponent(detail.number))
          .then((d) => { if (!cancelled) setReactions((d && d.reactions) || {}) })
          .catch(() => { if (!cancelled) setReactions({}) })
        return () => { cancelled = true }
      }, [repo, reactionsEnabled, detail ? detail.number : null, comments.map((c) => c.id + ':' + c.body).join('|')])

      const doReact = (commentId, content) => {
        if (!repo || !detail || busyId) return
        track('reaction.toggle')
        setBusyId('react:' + commentId)
        // Optimistic: flip the chip immediately, reconcile with the server result.
        setReactions((prev) => {
          const cur = prev[commentId] || []
          const existing = cur.find((x) => x.content === content)
          const next = existing
            ? cur.map((x) => x.content === content ? { ...x, count: x.count - 1 } : x).filter((x) => x.count > 0)
            : [...cur, { content, count: 1 }]
          return { ...prev, [commentId]: next }
        })
        api('/reaction', { method: 'POST', body: { repo, commentId, content } })
          .then((res) => {
            if (res && Array.isArray(res.reactions)) return res
            return api('/reactions?repo=' + encodeURIComponent(repo) + '&number=' + encodeURIComponent(detail.number))
          })
          .then((res) => {
            if (res && res.reactions && !Array.isArray(res.reactions)) setReactions(res.reactions)
            else if (res && Array.isArray(res.reactions)) setReactions((prev) => ({ ...prev, [commentId]: res.reactions }))
          })
          .catch((e) => {
            say(String((e && e.message) || e))
            api('/reactions?repo=' + encodeURIComponent(repo) + '&number=' + encodeURIComponent(detail.number))
              .then((d) => setReactions((d && d.reactions) || {}))
              .catch(() => {})
          })
          .then(() => setBusyId(null))
      }
      const copyLink = (c) => {
        const url = c.url || (detail && detail.thread ? detail.thread.url : '')
        if (!url) { say('没有可复制的链接'); return }
        const clip = typeof navigator !== 'undefined' && navigator.clipboard ? navigator.clipboard : null
        if (!clip || typeof clip.writeText !== 'function') { say('当前环境不支持复制'); return }
        clip.writeText(url).then(() => { track('message.copy_link'); say('链接已复制') }).catch(() => say('复制失败'))
      }
      const startEdit = (c) => { track('comment.edit.start'); setEditingId(c.id); setEditDraft(c.body || '') }
      const saveEdit = (c) => {
        if (!repo || busyId || !editDraft.trim()) return
        setBusyId('edit:' + c.id)
        api('/comment/update', { method: 'POST', body: { repo, id: c.id, body: editDraft, replyTo: c.replyTo, agent: c.agent } })
          .then(() => { track('comment.edit.save'); setEditingId(null); setEditDraft(''); if (typeof onRefresh === 'function') return onRefresh() })
          .catch((e) => say(String((e && e.message) || e)))
          .then(() => setBusyId(null))
      }
      const removeComment = (c) => {
        if (!repo || busyId) return
        const ok = typeof window !== 'undefined' && typeof window.confirm === 'function' ? window.confirm(tr('删除这条评论？')) : true
        if (!ok) return
        setBusyId('del:' + c.id)
        api('/comment/delete', { method: 'POST', body: { repo, id: c.id } })
          .then(() => { track('comment.delete'); if (typeof onRefresh === 'function') return onRefresh() })
          .catch((e) => say(String((e && e.message) || e)))
          .then(() => setBusyId(null))
      }

      const wrapSelection = (marker) => {
        track(marker === '**' ? 'format.bold' : marker === '*' ? 'format.italic' : 'format.code')
        const el = draftRef.current
        const value = draft || ''
        const start = el && typeof el.selectionStart === 'number' ? el.selectionStart : value.length
        const end = el && typeof el.selectionEnd === 'number' ? Math.max(start, el.selectionEnd) : value.length
        const picked = value.slice(start, end) || '文本'
        const next = value.slice(0, start) + marker + picked + marker + value.slice(end)
        if (typeof setDraft === 'function') setDraft(next)
        if (el && typeof el.focus === 'function') el.focus()
      }

      const sendNow = () => {
        if (sending || !draft.trim()) return
        const target = replyTarget ? replyTarget.id : undefined
        // Pass the answered author along: the composer prefixes "@author" so
        // GitHub notifies them (the hidden reply marker never does). The draft
        // itself stays untouched so a failed send keeps the user's text.
        const targetAuthor = replyTarget ? replyTarget.author : undefined
        Promise.resolve(onSend(target, targetAuthor)).then(() => { setReplyTarget(null); setQuoteOriginal(false) }).catch(() => {})
      }
      const backButton = onBack ? h('button', { type: 'button', className: 'rl-back', onClick: onBack }, '← 返回') : null
      if (loading && !detail) return h('div', { className: 'rl-main' }, backButton, h(SkeletonList))
      if (error) return h('div', { className: 'rl-main' }, backButton, h('div', { className: 'rl-empty rl-error' }, error))
      if (!detail) return h('div', { className: 'rl-main' }, backButton, h('div', { className: 'rl-empty' }, '选择一个频道'))
      const t = detail.thread
      const mentionMatch = /(?:^|\s)@([A-Za-z0-9_.-]*)$/.exec(draft || '')
      const collaboratorLogins = (Array.isArray(members) ? members : [])
        .map((m) => (m && typeof m === 'object' ? m.login : m))
        .filter(Boolean)
      const people = Array.from(new Set([
        viewerLogin,
        t.author,
        ...comments.map((c) => c.author),
        ...collaboratorLogins,
      ])).filter(Boolean)
      const mentionCandidates = mentionMatch
        ? people.filter((a) => a.toLowerCase().startsWith(mentionMatch[1].toLowerCase())).slice(0, 10)
        : []
      const addMention = (login) => {
        track('mention.user')
        setDraft(String(draft || '').replace(/@[A-Za-z0-9_.-]*$/, '@' + login + ' '))
        if (draftRef.current && typeof draftRef.current.focus === 'function') draftRef.current.focus()
      }
      /** "@ 提及" from a user card or an inline mention: strip any half-typed @, append, focus. */
      const mentionSomeone = (login) => {
        track('mention.user')
        setCardId(null)
        setDraft(String(draft || '').replace(/@[A-Za-z0-9_.-]*$/, '') + '@' + login + ' ')
        if (draftRef.current && typeof draftRef.current.focus === 'function') draftRef.current.focus()
      }
      /** Render a @login inside a Markdown body as the same interactive AuthorButton as the message head. */
      const mentionNode = (login, where, agent) => h(AuthorButton, {
        id: 'm:' + where + ':' + login,
        login,
        agent,
        facts: userCardFacts(login, comments, members, providerBase),
        cardId, setCardId,
        onMention: mentionSomeone,
      })
      const addAgentMention = () => {
        if (!viewerLogin) return
        track('mention.agent')
        setDraft(String(draft || '').replace(/@[A-Za-z0-9_.-]*$/, agentMentionBody(viewerLogin)))
        if (draftRef.current && typeof draftRef.current.focus === 'function') draftRef.current.focus()
      }

      // Group flat comments into Slack-like threads using replyTo (hidden marker).
      const byId = new Map(comments.map((c) => [c.id, c]))
      const rootIdOf = new Map()
      const roots = []
      const childrenOf = new Map()
      for (const c of comments) {
        let cur = c
        let guard = 0
        while (cur && cur.replyTo && byId.has(cur.replyTo) && guard++ < 30) cur = byId.get(cur.replyTo)
        rootIdOf.set(c.id, cur.id)
        if (cur.id === c.id) roots.push(c)
        else {
         if (!childrenOf.has(cur.id)) childrenOf.set(cur.id, [])
         childrenOf.get(cur.id).push(c)
       }
     }
      const dividers = dayDividers(roots)

      const renderMessage = (c, idx, depth = 0) => {
        // Group against the previous ROOT, looked up by roots index. Reading
        // detail.comments[idx-1] here silently misattributed `prev` whenever a
        // reply sat in the flat list, since roots and comments then diverge.
        const prev = depth === 0 && idx > 0 ? roots[idx - 1] : null
        const t1 = prev ? Date.parse(prev.createdAt) : NaN
        const t2 = Date.parse(c.createdAt)
        const grouped = Boolean(depth === 0 && prev && prev.author === c.author && Number.isFinite(t1) && Number.isFinite(t2) && (t2 - t1) < 5 * 60 * 1000)
        const tone = avatarTone(c.author)
        const isMine = Boolean(viewerLogin && c.author === viewerLogin)
        const editing = editingId === c.id
        const items = reactions[c.id] || []
        const marks = messageMarks(c, { grouped })
        return h('div', { key: c.id, className: 'rl-msg' + (grouped ? ' is-grouped' : '') + (marks.agent ? ' is-agent' : '') },
          grouped
            ? h('span', { className: 'rl-msg-avatar rl-msg-avatar-empty', 'aria-hidden': 'true' })
            : h('span', { className: 'rl-msg-avatar', 'aria-hidden': 'true', style: { background: tone[0], color: tone[1] } },
                String(c.author || '?').slice(0, 1).toUpperCase(),
                marks.agent ? h('span', { className: 'rl-agent-dot rl-agent-dot-corner', title: 'Agent 起草' }) : null,
              ),
          h('div', { className: 'rl-msg-body' },
            // A grouped follow-up hides the whole head; keep the Agent mark visible on the row.
            grouped && marks.agent ? h('div', { className: 'rl-msg-head rl-msg-head-grouped' },
              h('span', { className: 'rl-agent-badge', title: 'Agent 起草' }, 'AGENT'),
              c.createdAt ? h('time', { className: 'rl-msg-time', dateTime: c.createdAt, title: when(c.createdAt) }, relativeWhen(c.createdAt)) : null,
            ) : null,
            grouped ? null : h('div', { className: 'rl-msg-head' },
              h(AuthorButton, {
                id: 'h:' + c.id,
                login: c.author,
                facts: userCardFacts(c.author, comments, members, providerBase),
                cardId, setCardId,
                onMention: mentionSomeone,
              }),
              c.agent ? h('span', { className: 'rl-agent-badge', title: 'Agent 起草，由你确认后发出' }, 'AGENT') : null,
              /\[bot\]$/.test(c.author) ? h('span', { className: 'rl-bot-badge' }, 'BOT') : null,
              c.createdAt ? h('time', { className: 'rl-msg-time', dateTime: c.createdAt, title: when(c.createdAt) }, relativeWhen(c.createdAt)) : null,
            ),
            editing
              ? h('div', { className: 'rl-msg-edit' },
                  h('textarea', { className: 'rl-textarea rl-edit-textarea', value: editDraft, onChange: (e) => setEditDraft(e.target.value), 'aria-label': '编辑评论' }),
                  h('div', { className: 'rl-msg-edit-actions' },
                    h('button', { type: 'button', className: 'rl-btn rl-btn-mini', onClick: () => { setEditingId(null); setEditDraft('') } }, '取消'),
                    h('button', { type: 'button', className: 'rl-send rl-send-text', disabled: busyId === 'edit:' + c.id || !editDraft.trim(), onClick: () => saveEdit(c) }, busyId === 'edit:' + c.id ? '保存中…' : '保存'),
                  ),
                )
              : h('div', { className: 'rl-body-text rl-md' }, renderMarkdown(c.body, 'm' + c.id + '-', { mention: mentionNode })),
            // Hover bar stays at ONE level: add-reaction, reply, and a "more"
            // menu. Quick emojis and the long tail of actions live one click
            // deeper so the bar never covers half a line in a 360px column.
            h('div', { className: 'rl-msg-actions', role: 'toolbar', 'aria-label': '消息操作' },
              reactionsEnabled ? h('button', {
                type: 'button', className: 'rl-msg-act rl-msg-act-icon', title: '表情回应', 'aria-label': '添加表情回应',
                'aria-expanded': pickerId === c.id ? 'true' : 'false', disabled: busyId === 'react:' + c.id,
                'data-rl-popover-toggle': '',
                onClick: () => { setMenuId(null); setPickerId((cur) => (cur === c.id ? null : c.id)) },
              }, h(SmilePlusIcon)) : null,
              h('button', { type: 'button', className: 'rl-msg-act rl-msg-act-reply', onClick: () => {
                track('message.reply')
                const rid = rootIdOf.get(c.id) || c.id
                setReplyTarget({ id: rid, author: c.author, body: String(c.body || '') })
                if (draftRef.current && typeof draftRef.current.focus === 'function') draftRef.current.focus()
              } }, h(ReplyIcon), h('span', null, '回复')),
              h('span', { className: 'rl-msg-actions-sep', 'aria-hidden': 'true' }),
              h('div', { className: 'rl-menu-wrap' },
                h('button', {
                  type: 'button', className: 'rl-msg-act rl-msg-act-icon', title: '更多', 'aria-label': '更多操作',
                  'aria-haspopup': 'menu', 'aria-expanded': menuId === c.id ? 'true' : 'false',
                  'data-rl-popover-toggle': '',
                  onClick: () => { setPickerId(null); setMenuId((cur) => (cur === c.id ? null : c.id)) },
                }, h(MoreIcon)),
                menuId === c.id ? h('div', { className: 'rl-menu rl-msg-menu', role: 'menu', 'aria-label': '更多操作' },
                  h('button', { type: 'button', className: 'rl-menu-item', role: 'menuitem', onClick: () => { setMenuId(null); copyLink(c) } }, h(LinkIcon), '复制链接'),
                  onProposeTask ? h('button', { type: 'button', className: 'rl-menu-item', role: 'menuitem', onClick: () => { setMenuId(null); onProposeTask({ id: c.id, author: c.author, body: c.body }) } }, '转为任务') : null,
                  isMine ? h('div', { className: 'rl-menu-sep', role: 'separator' }) : null,
                  isMine ? h('button', { type: 'button', className: 'rl-menu-item', role: 'menuitem', onClick: () => { setMenuId(null); startEdit(c) } }, h(EditIcon), '编辑') : null,
                  isMine ? h('button', { type: 'button', className: 'rl-menu-item rl-menu-item-danger', role: 'menuitem', disabled: busyId === 'del:' + c.id, onClick: () => { setMenuId(null); removeComment(c) } }, h(TrashIcon), '删除') : null,
                ) : null,
              ),
            ),
            // Reactions row: only the pills that exist. Adding one is the
            // smile toggle in the hover bar (same picker); no standing "＋"
            // pill at rest — it duplicated that button and always occupied a row.
            reactionsEnabled && (items.length || pickerId === c.id) ? h('div', { className: 'rl-reactions' },
              items.map((r) => h('button', {
                key: r.content, type: 'button', className: 'rl-reaction', title: '切换 ' + (REACTION_EMOJI[r.content] || r.content),
                disabled: busyId === 'react:' + c.id, onClick: () => doReact(c.id, r.content),
              },
                h('span', { className: 'rl-reaction-emoji', 'aria-hidden': 'true' }, REACTION_EMOJI[r.content] || r.content),
                h('span', { className: 'rl-reaction-count' }, r.count),
                h('span', { className: 'rl-sr' }, (REACTION_EMOJI[r.content] || r.content) + ' ' + r.count),
              )),
              pickerId === c.id ? h('div', { className: 'rl-reaction-picker', role: 'group', 'aria-label': '选择表情' },
                Object.keys(REACTION_EMOJI).map((content) => h('button', {
                  key: content, type: 'button', className: 'rl-reaction-option', title: '用 ' + REACTION_EMOJI[content] + ' 回应', 'aria-label': '用 ' + REACTION_EMOJI[content] + ' 回应',
                  onClick: () => { setPickerId(null); doReact(c.id, content) },
                }, REACTION_EMOJI[content])),
                h('button', { type: 'button', className: 'rl-reaction-option rl-reaction-option-close', 'aria-label': '关闭', onClick: () => setPickerId(null) }, '×'),
              ) : null,
            ) : null,
            depth === 0 && (childrenOf.get(c.id) || []).length ? (() => {
              const replies = childrenOf.get(c.id) || []
              const collapsed = Boolean(collapsedThreads[c.id])
              const toggle = () => setCollapsedThreads((prev) => ({ ...prev, [c.id]: !prev[c.id] }))
              if (collapsed) {
                const last = replies[replies.length - 1]
                const tone = last ? avatarTone(last.author) : ['', '']
                return h('div', { className: 'rl-thread-replies is-collapsed' },
                  h('button', { type: 'button', className: 'rl-thread-toggle', 'aria-expanded': 'false', onClick: toggle },
                    h(ThreadIcon, { size: 14, className: 'rl-thread-icon' }),
                    h('span', { className: 'rl-thread-label' }, replies.length + ' 条回复'),
                    last ? h('span', { className: 'rl-thread-last', title: '最后回复 @' + last.author + ' · ' + when(last.createdAt) },
                      h('span', { className: 'rl-msg-avatar rl-thread-avatar', 'aria-hidden': 'true', style: { background: tone[0], color: tone[1] } }, String(last.author || '?').slice(0, 1).toUpperCase()),
                      h('span', { className: 'rl-thread-when' }, relativeWhen(last.createdAt)),
                    ) : null,
                    h('span', { className: 'rl-thread-caret', 'aria-hidden': 'true' }, '▸'),
                  ),
                )
              }
              // Expanded: show replies directly (no duplicated last-replier preview row);
              // a quiet footer collapses the thread again.
              return h('div', { className: 'rl-thread-replies' },
                replies.map((r, ri) => renderMessage(r, ri, 1)),
                h('button', { type: 'button', className: 'rl-thread-toggle rl-thread-toggle-collapse', 'aria-expanded': 'true', onClick: toggle },
                  h('span', null, '收起 ' + replies.length + ' 条回复'),
                  h('span', { className: 'rl-thread-caret', 'aria-hidden': 'true' }, '▴'),
                ),
              )
            })() : null,
          ),
        )
      }


      return h('div', { className: 'rl-main' },
        h('div', { className: 'rl-thread-head' + (channelActions ? ' is-channel' : '') },
          backButton,
          // Row 1: star · name · ⋯ on the right. The ⋯ menu lives here, on the
          // title row, so the header never grows an actions row of its own.
          h('div', { className: 'rl-thread-title' },
            channelActions && channelActions.onToggleSub ? h('button', {
              type: 'button',
              className: 'rl-sub ' + (channelActions.subscribed ? 'is-on' : ''),
              title: channelActions.subscribed ? '取消订阅' : '订阅',
              'aria-label': (channelActions.subscribed ? '取消订阅 ' : '订阅 ') + t.title,
              'aria-pressed': channelActions.subscribed ? 'true' : 'false',
              onClick: channelActions.onToggleSub,
            }, channelActions.subscribed ? '★' : '☆') : null,
            // A channel's name already reads "#lobby"; the issue number is
            // storage detail, so only issue/PR threads show "#12 · title".
            h('span', { className: 'rl-grow' }, channelActions ? channelLabel(t.title) : '#' + t.number + ' · ' + t.title),
            // The panel only shows the conversation; open the full issue/PR
            // on the provider for diffs, checks and everything else.
            !channelActions && t.url ? h('a', {
              className: 'rl-title-link', href: t.url, target: '_blank', rel: 'noreferrer noopener',
              title: openLinkTitle({ provider: repoProvider(repo), private: repoInfo && repoInfo.private, login: viewerLogin }),
              'aria-label': '在 ' + (repoProvider(repo) === 'gitee' ? 'Gitee' : 'GitHub') + ' 打开 ' + ('#' + t.number),
            }, '↗') : null,
            t.state !== 'open' ? h('span', { className: 'rl-badge' }, t.state) : null,
            channelActions || issueActions ? h('div', { className: 'rl-menu-wrap', ref: menuRef },
              h('button', {
                type: 'button', className: 'rl-btn rl-btn-ghost rl-menu-btn',
                'aria-haspopup': 'menu', 'aria-expanded': channelMenuOpen ? 'true' : 'false', 'aria-label': '更多',
                onClick: () => setChannelMenuOpen((v) => !v),
              }, '⋯'),
              channelMenuOpen ? h('div', { className: 'rl-menu rl-thread-menu', role: 'menu' },
                channelActions ? [
                  h('button', { key: 'edit', type: 'button', role: 'menuitem', className: 'rl-menu-item rl-menu-item-rich', onClick: () => { setChannelMenuOpen(false); channelActions.onEdit() } },
                    h(EditIcon, { size: 15 }), '编辑频道'),
                  channelActions.onInvite ? h('button', {
                    key: 'invite', type: 'button', role: 'menuitem', className: 'rl-menu-item rl-menu-item-rich',
                    onClick: () => { setChannelMenuOpen(false); setInviteOpen((v) => !v) },
                  }, h(InviteIcon, { size: 15 }), '邀请成员') : null,
                  h('button', {
                    key: 'pin',
                    type: 'button', role: 'menuitemcheckbox', 'aria-checked': channelActions.pinned ? 'true' : 'false',
                    className: 'rl-menu-item rl-menu-item-rich' + (channelActions.pinned ? ' is-checked' : ''),
                    onClick: () => { setChannelMenuOpen(false); channelActions.onTogglePin() },
                  }, h(PinIcon, { size: 15 }), '置顶',
                    h('span', { className: 'rl-menu-check', 'aria-hidden': 'true' }, channelActions.pinned ? '✓' : '')),
                ] : null,
                channelActions && issueActions && issueActions.canClose ? h('div', { className: 'rl-menu-sep', role: 'separator' }) : null,
                issueActions && issueActions.canClose ? h('button', {
                  type: 'button', role: 'menuitem', className: 'rl-menu-item rl-menu-item-rich',
                  onClick: () => { setChannelMenuOpen(false); issueActions.onToggle() },
                }, issueActions.closed ? h(ReopenIcon, { size: 15 }) : h(CloseIcon, { size: 15 }),
                  issueActions.closed ? '重新打开' : (issueActions.isPull ? '关闭 PR' : '关闭 Issue')) : null,
                (channelActions || (issueActions && issueActions.canClose)) ? h('div', { className: 'rl-menu-sep', role: 'separator' }) : null,
                (channelActions || issueActions) ? h('button', {
                  type: 'button', role: 'menuitem', className: 'rl-menu-item rl-menu-item-rich',
                  onClick: () => { setChannelMenuOpen(false); (channelActions || issueActions).onArchive() },
                }, h(ArchiveIcon, { size: 15 }), (channelActions || issueActions).archived ? '取消归档' : '归档') : null,
              ) : null,
            ) : null,
          ),
          // Row 2: a channel shows its topic as one quiet line (what Slack
          // does); an issue/PR thread shows its author and age. Never both.
          channelActions
            ? (t.body ? h('div', { className: 'rl-topic', title: t.body }, t.body) : null)
            : h('div', { className: 'rl-meta' }, (t.isPull ? 'PR' : 'Issue') + ' · @' + t.author + ' · ' + when(t.createdAt)),
        ),
        // Invite into this channel. Collaborators are one tap (they already
        // can see the repo); anyone else needs a GitHub username, and the
        // server sends the repo invitation in the same call. GitHub resolves
        // logins only — there is no email invite on a personal repo.
        channelActions && (inviteOpen || channelActions.inviteNote) ? h('div', { className: 'rl-invite', role: 'region', 'aria-label': '邀请成员' },
          h('div', { className: 'rl-invite-row' },
            h(InviteIcon, { size: 14 }),
            channelActions.collaborators.filter((l) => l !== viewerLogin && !channelActions.members.includes(l)).length
              ? h('div', { className: 'rl-invite-chips' },
                  channelActions.collaborators
                    .filter((l) => l !== viewerLogin && !channelActions.members.includes(l))
                    .slice(0, 12)
                    .map((l) => h('button', {
                      key: l, type: 'button', className: 'rl-invite-chip', disabled: channelActions.inviting,
                      title: '把 @' + l + ' 加进频道', onClick: () => channelActions.onInvite(l),
                    }, '@' + l)),
                )
              : h('span', { className: 'rl-invite-hint' }, channelActions.members.length > 1 ? '频道里的协作者都在了。' : '还没有其他协作者，用 GitHub 用户名邀请：'),
            h('span', { className: 'rl-grow' }),
            h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-btn-ghost', onClick: () => { setInviteOpen(false); setInviteDraft('') }, 'aria-label': '收起邀请' }, '收起'),
          ),
          // Organization repo: an email goes to the org invitation (GitHub
          // mails them; they gain the repo on accept, then get added to the
          // channel by username). Personal repo: GitHub resolves logins only.
          h('form', {
            className: 'rl-invite-form',
            onSubmit: (e) => {
              e.preventDefault()
              const v = inviteDraft.trim()
              if (!v) return
              if (channelActions.org && /@/.test(v) && channelActions.onInviteEmail) channelActions.onInviteEmail(v)
              else channelActions.onInvite(v.replace(/^@/, ''))
              setInviteDraft('')
            },
          },
            h('input', {
              className: 'rl-input rl-invite-input', value: inviteDraft,
              placeholder: channelActions.org ? '邮箱 或 GitHub 用户名' : 'GitHub 用户名',
              'aria-label': channelActions.org ? '邮箱或 GitHub 用户名' : 'GitHub 用户名',
              disabled: channelActions.inviting, onChange: (e) => setInviteDraft(e.target.value),
            }),
            h('button', { type: 'submit', className: 'rl-btn rl-btn-mini rl-btn-primary', disabled: channelActions.inviting || !inviteDraft.trim() }, channelActions.inviting ? '邀请中…' : '邀请'),
          ),
          channelActions.org ? h('div', { className: 'rl-invite-hint' }, '填邮箱会把 TA 邀请进 ' + channelActions.org + ' 组织（GitHub 发邮件）；填用户名直接加进频道。') : null,
          channelActions.inviteNote ? h('div', { className: 'rl-invite-note', role: 'status' }, channelActions.inviteNote) : null,
        ) : null,
        repo && detail ? h(ThreadContextPanel, {
          repo, number: detail.number,
          isChannel: Boolean(channelActions),
          rootOptions: channelActions
            ? roots.map((c) => ({ id: c.id, label: '@' + c.author + ' · ' + String(c.body || '').replace(/\s+/g, ' ').trim().slice(0, 36) }))
            : [],
        }) : null,
        h('div', { className: 'rl-scroll', ref: scrollRef },
          // Issues keep the body as a card (it is the report itself); channels
          // already showed their topic in the header.
          !channelActions && t.body ? h('div', { className: 'rl-topic rl-topic-body' },
            h('div', { className: 'rl-body-text rl-md' }, renderMarkdown(t.body, 'topic-', { mention: mentionNode })),
          ) : null,
          roots.map((c, idx) => [
            dividers.has(idx) ? h('div', { key: 'd' + idx, className: 'rl-day', role: 'separator', 'aria-label': dividers.get(idx) },
              h('span', { className: 'rl-day-pill' }, dividers.get(idx)),
            ) : null,
            renderMessage(c, idx, 0),
          ]),
        ),
        h('div', { className: 'rl-composer' },
          replyTarget ? h('div', { className: 'rl-reply-banner', title: replyTarget.body },
            h(ReplyIcon),
            h('span', { className: 'rl-reply-banner-text' }, replyBannerLabel(replyTarget)),
            h('button', {
              type: 'button', className: 'rl-msg-act rl-reply-quote-toggle', 'aria-pressed': quoteOriginal ? 'true' : 'false',
              title: quoteOriginal ? '不再引用原文' : '把对方的话以引用形式放进输入框',
              onClick: () => {
                track('message.quote')
                const next = !quoteOriginal
                setQuoteOriginal(next)
                const body = String(replyTarget.body || '').trim()
                if (next && body && !String(draft || '').trim()) {
                  const clipped = body.length > 240 ? body.slice(0, 240).trimEnd() + '…' : body
                  setDraft('> ' + clipped.split('\n').join('\n> ') + '\n\n')
                }
                if (draftRef.current && typeof draftRef.current.focus === 'function') draftRef.current.focus()
              },
            }, h(QuoteIcon), '引用原文'),
            h('button', { type: 'button', className: 'rl-msg-act', onClick: () => { setReplyTarget(null); setQuoteOriginal(false) } }, '取消'),
          ) : null,
          flash ? h('div', { className: 'rl-composer-flash' }, flash) : null,
          h('div', { className: 'rl-composer-box' },
            h('textarea', {
              ref: draftRef, rows: 1,
              className: 'rl-textarea', value: draft, placeholder: channelActions ? '发消息到 ' + channelLabel(t.title) : '发消息到 ' + t.title, 'aria-label': '写评论',
              onChange: (e) => setDraft(e.target.value),
              onKeyDown: (e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); sendNow() }
              },
            }),
            mentionCandidates.length ? h('div', { className: 'rl-mentions' },
              mentionCandidates.map((login) => h('button', {
                key: login, type: 'button', className: 'rl-mention-item', onClick: () => addMention(login),
              }, '@' + login)),
              viewerLogin ? h('button', {
                key: '__agent__', type: 'button', className: 'rl-mention-item rl-mention-agent', onClick: addAgentMention,
                title: '让 ' + viewerLogin + ' 的 Agent 接手',
                'aria-label': '让 ' + viewerLogin + ' 的 Agent 接手',
              }, h(AgentAvatar, { login: viewerLogin, size: 14 }), '@' + viewerLogin + ' 的 Agent') : null,
            ) : null,
            h('div', { className: 'rl-composer-toolbar' },
              h('div', { className: 'rl-composer-tools' },
                h('button', { type: 'button', className: 'rl-tool', title: '提及成员', 'aria-label': '提及成员', onClick: () => { track('mention.toolbar'); setDraft((draft || '') + '@') } }, h(AtIcon)),
                h('button', { type: 'button', className: 'rl-tool', title: '加粗', 'aria-label': '加粗', onClick: () => wrapSelection('**') }, h(BoldIcon)),
                h('button', { type: 'button', className: 'rl-tool', title: '斜体', 'aria-label': '斜体', onClick: () => wrapSelection('*') }, h(ItalicIcon)),
                h('button', { type: 'button', className: 'rl-tool', title: '行内代码', 'aria-label': '行内代码', onClick: () => wrapSelection('`') }, h(CodeIcon)),
              ),
              h('div', { className: 'rl-composer-actions' },
                wakeNote ? h('span', { className: 'rl-meta', role: 'status' }, wakeNote) : null,
                draftNote ? h('span', { className: 'rl-meta', role: 'status' }, draftNote) : null,
                sending ? h('span', { className: 'rl-meta' }, '发送中…') : null,
                onWake ? h('button', {
                  type: 'button', className: 'rl-agent-wake',
                  title: '让 Agent 处理：立即唤醒当前 Session 的 Agent，跳过跟进审核',
                  'aria-label': '让 Agent 处理',
                  onClick: onWake,
                }, h(SparkIcon, { size: 15 })) : null,
                h('button', { type: 'button', className: 'rl-send', disabled: sending || !draft.trim(), onClick: sendNow, title: '发送（⌘/Ctrl + Enter）', 'aria-label': '发送' }, h(SendIcon, { size: 16 })),
              ),
            ),
          ),
        ),
      )
    }

    /** Create a brand-new issue in the current repo (title required, body optional). */
    function Welcome({ onNewChannel, onNewIssue, repo }) {
      // New members read the team's conventions first: what the project has
      // agreed, visible before the first message is sent.
      const [conv, setConv] = useState(null)
      useEffect(() => {
        let cancelled = false
        if (!repo) { setConv(null); return undefined }
        api('/conventions?repo=' + encodeURIComponent(repo)).then((d) => { if (!cancelled) setConv(d && d.shared ? d.shared : null) }).catch(() => { if (!cancelled) setConv(null) })
        return () => { cancelled = true }
      }, [repo])
      const entries = (conv && Array.isArray(conv.entries)) ? conv.entries : []
      return h('div', { className: 'rl-main rl-welcome' },
        entries.length ? h('div', { className: 'rl-welcome-conventions' },
          h('h3', { className: 'rl-section-title' }, '项目约定 · ' + entries.length),
          h('div', { className: 'rl-meta' }, '团队已经确认的约定，所有成员的 Agent 都读同一份。'),
          h('div', { className: 'rl-welcome-conv-list' }, entries.slice(0, 6).map((e) => h('div', { key: e.id, className: 'rl-welcome-conv' },
            h('span', { className: 'rl-welcome-conv-head' }, e.heading),
            h('span', { className: 'rl-welcome-conv-body' }, String(e.body || '').replace(/\s+/g, ' ').slice(0, 200)),
          ))),
        ) : null,
        h('div', { className: 'rl-welcome-inner' },
          h('div', { className: 'rl-welcome-mark' }, h(RelayMark, { size: 58 })),
          h('div', { className: 'rl-welcome-copy' },
            h('h2', { className: 'rl-welcome-title' }, '把话接下去'),
            h('p', { className: 'rl-welcome-sub' }, '选一个频道，或开一个新话题。'),
          ),
          h('div', { className: 'rl-welcome-actions' },
            h('button', { type: 'button', className: 'rl-btn rl-btn-primary rl-welcome-btn', onClick: onNewChannel }, '新建频道'),
            h('button', { type: 'button', className: 'rl-btn rl-btn-ghost rl-welcome-btn rl-welcome-link', onClick: onNewIssue }, '新建 Issue'),
          ),
        ),
      )
    }

    function NewIssueForm({ repo, onDone, onCancel }) {
      const [title, setTitle] = useState('')
      const [body, setBody] = useState('')
      const [busy, setBusy] = useState(false)
      const [err, setErr] = useState('')

      const submit = async () => {
        if (busy) return
        if (!title.trim()) { setErr('标题不能为空'); return }
        setBusy(true); setErr('')
        try {
          const r = await api('/issue', { method: 'POST', body: { repo, title, body } })
          if (onDone) onDone(r.issue)
        } catch (e) {
          setErr(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }

      return h('div', { className: 'rl-main' },
        h('div', { className: 'rl-form-screen' },
          h('div', { className: 'rl-form-card' },
            h('div', { className: 'rl-form-head' },
              h('h2', { className: 'rl-form-title' }, '新建 Issue'),
            ),
            h('div', { className: 'rl-form-body' },
              h('label', { className: 'rl-field' },
                h('input', { className: 'rl-input rl-input-title', placeholder: '标题', 'aria-label': '标题', value: title, onChange: (e) => setTitle(e.target.value), autoFocus: true }),
              ),
              h('label', { className: 'rl-field' },
                h('textarea', { className: 'rl-textarea rl-form-textarea', placeholder: '正文', 'aria-label': '正文', value: body, onChange: (e) => setBody(e.target.value) }),
              ),
              err ? h('div', { className: 'rl-form-error' }, '创建失败：' + err) : null,
            ),
            h('div', { className: 'rl-form-foot' },
              h('div', { className: 'rl-form-actions' },
                h('button', { type: 'button', className: 'rl-btn rl-btn-ghost', onClick: () => onCancel && onCancel(), disabled: busy }, '取消'),
                h('button', { type: 'button', className: 'rl-btn rl-btn-primary', disabled: busy || !title.trim(), onClick: submit }, busy ? '创建中…' : '创建 Issue'),
              ),
            ),
          ),
        ),
      )
    }

    /** Slack-style channel list: each row is a channel issue in the chat repo. */
    function ChannelList({ channels, selected, onSelect, loading, error, onToggleSub, onPin, onNew }) {
      if (loading) return h(SkeletonList)
      if (error) return h('div', { className: 'rl-empty rl-error' }, error)
      if (!channels.length) return h('div', { className: 'rl-empty rl-empty-action' },
        onNew ? h('button', { type: 'button', className: 'rl-btn rl-btn-primary rl-empty-cta rl-empty-cta-only', onClick: onNew }, '创建第一个频道') : null,
      )
      return h('div', { className: 'rl-list' },
        channels.map((c) => h('button', {
          key: c.number, type: 'button',
          className: 'rl-item'
            + (selected === c.number ? ' is-active' : '')
            + (c.subscribed === false ? ' is-unsubscribed' : '')
            + (c.archived ? ' is-archived' : ''),
          'aria-current': selected === c.number ? 'true' : undefined,
          onClick: () => onSelect(c.number), title: c.title,
        },
          h('div', { className: 'rl-item-title' },
            h('span', { className: 'rl-grow' },
              c.pinned ? h('span', { className: 'rl-badge', style: { marginRight: 6 } }, '置顶') : null,
              channelLabel(c.title),
              // A closed channel issue is the repo owner's doing, not this
              // viewer's archive; name it plainly and keep the two apart.
              c.state && c.state !== 'open' ? h('span', { className: 'rl-badge', style: { marginLeft: 6 } }, '已关闭') : null,
              c.unread ? h('span', { className: 'rl-dot', title: '有未读' }) : null,
            ),
            // Subscription shortcut on the row; the same action also lives in
            // the channel's ⋯ menu.
            onToggleSub && c.subscribed !== undefined ? h('span', {
              role: 'button', tabIndex: 0,
              className: 'rl-sub ' + (c.subscribed ? 'is-on' : ''),
              title: c.subscribed ? '取消订阅这个频道' : '订阅这个频道',
              'aria-label': (c.subscribed ? '取消订阅 ' : '订阅 ') + c.title,
              'aria-pressed': c.subscribed ? 'true' : 'false',
              onClick: (e) => { e.stopPropagation(); onToggleSub(c) },
              onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onToggleSub(c) } },
            }, c.subscribed ? '★' : '☆') : null,
            onPin ? h('span', {
              role: 'button', tabIndex: 0,
              className: 'rl-row-act' + (c.pinned ? ' is-on' : ''),
              title: c.pinned ? '取消置顶' : '置顶',
              'aria-label': (c.pinned ? '取消置顶 ' : '置顶 ') + c.title,
              'aria-pressed': c.pinned ? 'true' : 'false',
              onClick: (e) => { e.stopPropagation(); onPin(c) },
              onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onPin(c) } },
            }, h(PinIcon)) : null,
          ),
        )),
      )
    }

    /** Create a new channel: an issue in chatRepo carrying the channel label. */
    function NewChannelForm({ repo, onDone, onCancel }) {
      const [title, setTitle] = useState('')
      const [topic, setTopic] = useState('')
      const [busy, setBusy] = useState(false)
      const [err, setErr] = useState('')

      const submit = async () => {
        if (busy) return
        const name = channelName(title)
        if (!name) { setErr('频道名不能为空'); return }
        setBusy(true); setErr('')
        try {
          const r = await api('/channel', { method: 'POST', body: { repo, title: name, topic } })
          if (onDone) onDone(r.issue)
        } catch (e) {
          setErr(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }

      return h('div', { className: 'rl-main' },
        h('div', { className: 'rl-form-screen' },
          h('div', { className: 'rl-form-card' },
            h('div', { className: 'rl-form-head' },
              h('h2', { className: 'rl-form-title' }, '新建频道'),
            ),
            h('div', { className: 'rl-form-body' },
              h('label', { className: 'rl-field' },
                h('input', { className: 'rl-input rl-input-title', placeholder: '如：后端（不需要打 #）', 'aria-label': '频道名', value: title, onChange: (e) => setTitle(e.target.value), autoFocus: true }),
              ),
              h('label', { className: 'rl-field' },
                h('textarea', { className: 'rl-textarea rl-form-textarea-sm', placeholder: 'Topic', 'aria-label': 'Topic', value: topic, onChange: (e) => setTopic(e.target.value) }),
              ),
              err ? h('div', { className: 'rl-form-error' }, '创建失败：' + err) : null,
            ),
            h('div', { className: 'rl-form-foot' },
              h('div', { className: 'rl-form-actions' },
                h('button', { type: 'button', className: 'rl-btn rl-btn-ghost', onClick: () => onCancel && onCancel(), disabled: busy }, '取消'),
                h('button', { type: 'button', className: 'rl-btn rl-btn-primary', disabled: busy || !title.trim(), onClick: submit }, busy ? '创建中…' : '创建频道'),
              ),
            ),
          ),
        ),
      )
    }

    function ChannelEditForm({ repo, detail, onDone, onCancel }) {
      const [title, setTitle] = useState(channelName(detail.thread.title))
      const [topic, setTopic] = useState(detail.thread.body)
      const [busy, setBusy] = useState(false)
      const [err, setErr] = useState('')

      const submit = async () => {
        if (busy) return
        const name = channelName(title)
        if (!name) { setErr('频道名不能为空'); return }
        setBusy(true); setErr('')
        try {
          const r = await api('/channel/update', { method: 'POST', body: { repo, number: detail.number, title: name, topic } })
          if (onDone) onDone(r.issue)
        } catch (e) {
          setErr(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }

      return h('div', { className: 'rl-main' },
        h('div', { className: 'rl-form-screen' },
          h('div', { className: 'rl-form-card' },
            h('div', { className: 'rl-form-head' },
              h('h2', { className: 'rl-form-title' }, '编辑频道'),
            ),
            h('div', { className: 'rl-form-body' },
              h('label', { className: 'rl-field' },
                h('input', { className: 'rl-input rl-input-title', placeholder: '如：后端（不需要打 #）', 'aria-label': '频道名', value: title, onChange: (e) => setTitle(e.target.value) }),
              ),
              h('label', { className: 'rl-field' },
                h('textarea', { className: 'rl-textarea rl-form-textarea-sm', placeholder: 'Topic', 'aria-label': 'Topic', value: topic, onChange: (e) => setTopic(e.target.value) }),
              ),
              err ? h('div', { className: 'rl-form-error' }, '保存失败：' + err) : null,
            ),
            h('div', { className: 'rl-form-foot' },
              h('div', { className: 'rl-form-actions' },
                h('button', { type: 'button', className: 'rl-btn rl-btn-ghost', onClick: () => onCancel && onCancel(), disabled: busy }, '取消'),
                h('button', { type: 'button', className: 'rl-btn rl-btn-primary', disabled: busy || !title.trim(), onClick: submit }, busy ? '保存中…' : '保存'),
              ),
            ),
          ),
        ),
      )
    }

    /**
     * The repo status strip. One component, three weights:
     *   anchor    — full weight. Solid dot in accent, repo in ink, source
     *               label under it. This is where you are expected to be.
     *   deviated  — quiet. Hollow dot, repo in muted, "已切换" label, and a
     *               one-step way back when the project is known.
     *   none      — nothing rendered.
     * A wrong-repo comment is the costliest mistake in this panel, so the
     * state is stated, not implied by a select's value.
     */
    function RepoStatusStrip({ tone, label, showBack, backTo, repo, onBack, backLabel, variant }) {
      if (tone === 'none') return null
      const deviated = tone === 'deviated'
      const inline = variant === 'inline'
      return h('div', {
        className: 'rl-repo-strip' + (inline ? ' rl-repo-strip--inline' : '') + (deviated ? ' is-deviated' : ''),
        'data-tone': tone,
        role: 'status',
        // Read the visible label, so what a screen reader announces matches
        // what sighted users see (当前项目 / 默认 / 已切换).
        'aria-label': label + ' ' + repo,
      },
        h('span', { className: 'rl-repo-dot', 'aria-hidden': 'true' }),
        h('div', { className: 'rl-col rl-grow' },
          h('div', { className: 'rl-repo-line' },
            (() => {
              const repoUrl = repoWebUrl(repo)
              return repoUrl
                ? h('a', { className: 'rl-repo-name', href: repoUrl, target: '_blank', rel: 'noreferrer noopener', title: '在 ' + (repo.startsWith('gitee:') ? 'Gitee' : 'GitHub') + ' 打开 ' + repo }, repo)
                : h('span', { className: 'rl-repo-name', title: repo }, repo)
            })(),
          ),
          inline
            ? null
            : h('span', { className: 'rl-meta rl-repo-src' },
                label,
                deviated && backTo ? h('span', { className: 'rl-repo-back-hint' }, ' · 项目仓库 ' + backTo) : null,
              ),
        ),
        showBack
          ? h('button', {
              type: 'button', className: 'rl-btn rl-btn-ghost rl-repo-back',
              title: '回到当前项目 ' + backTo, onClick: onBack,
            }, backLabel || (inline ? '回到项目' : '← 回到当前项目'))
          : null,
      )
    }

    /**
     * The one place that answers "which workspace am I in, how did I get
     * here, how do I leave". A native select carrying the status strip's
     * look: a solid dot for the anchor (project / default), a hollow grey dot
     * for a manual pick, with the way back shown as a link beside it.
     */
    function WorkspacePicker({ repo, groups, strip, otherRepo, repoDraft, setRepoDraft, onPick, onOther, onCancelOther, onBack, identity }) {
      const deviated = strip.tone === 'deviated'
      return h('div', { className: 'rl-workspace' + (deviated ? ' is-deviated' : ''), 'data-tone': strip.tone || 'none' },
        h('div', { className: 'rl-row' },
          h('span', { className: 'rl-repo-dot', 'aria-hidden': 'true' }),
          h('select', {
            className: 'rl-select rl-workspace-select', 'aria-label': '工作区',
            title: strip.tone === 'anchor' && strip.label === '当前项目' ? '跟随当前项目的 git remote' : '切换工作区',
            value: otherRepo ? '__other__' : (repo || ''),
            onChange: (e) => { const v = e.target.value; if (v === '__other__') onOther(); else if (v) onPick(v) },
          },
            !repo ? h('option', { value: '' }, '选择工作区…') : null,
            groups.github.length ? h('optgroup', { key: 'github', label: 'GitHub' },
              groups.github.map((r) => h('option', { key: r, value: r }, r.replace(/^github:/i, '')))) : null,
            groups.gitee.length ? h('optgroup', { key: 'gitee', label: 'Gitee' },
              groups.gitee.map((r) => h('option', { key: r, value: r }, r.replace(/^gitee:/i, '')))) : null,
            h('option', { key: '__other__', value: '__other__' }, '其他工作区…'),
          ),
          identity ? h('span', { className: 'rl-identity', title: '以 @' + identity + ' 身份', 'aria-label': '当前身份 @' + identity }, '@' + identity) : null,
        ),
        otherRepo
          ? h('div', { className: 'rl-row rl-workspace-manual' },
              h('input', {
                className: 'rl-input', placeholder: 'owner/name 或 gitee:owner/name', 'aria-label': '工作区', autoFocus: true,
                value: repoDraft, onChange: (e) => setRepoDraft(e.target.value),
                onKeyDown: (e) => { if (e.key === 'Enter') onPick(repoDraft.trim()); if (e.key === 'Escape') onCancelOther() },
              }),
              h('button', { type: 'button', className: 'rl-btn', onClick: () => onPick(repoDraft.trim()) }, '打开'),
              h('button', { type: 'button', className: 'rl-btn rl-btn-ghost', onClick: onCancelOther }, '取消'),
            )
          : null,
      )
    }

    /** Members tab: repo collaborators + per-channel participants (who spoke). */
    function MembersPanel(props) {
      const [me, setMe] = useState(null)
      const [phase, setPhase] = useState('loading')
      const [error, setError] = useState('')
      const [facts, setFacts] = useState(repoStore.get())
      const [data, setData] = useState(null)
      const [channels, setChannels] = useState([])
      const [channelNumber, setChannelNumber] = useState('')

      useEffect(() => repoStore.subscribe(setFacts), [])

      // Same facts as the chat tab (single source of truth for the workspace).
      const repo = facts.repo || (me && (me.chatRepo || (me.repos && me.repos[0]))) || ''

      useEffect(() => {
        let cancelled = false
        ;(async () => {
          try {
            const d = await api('/me')
            if (cancelled) return
            setMe(d)
            if (!d.connected) throw new Error(d.error || '未连接代码托管账号')
            if (cancelled) return
            setPhase('ready')
          } catch (e) {
            if (!cancelled) { setError(String((e && e.message) || e)); setPhase('error') }
          }
        })()
        return () => { cancelled = true }
      }, [])

      useEffect(() => {
        if (!repo) return undefined
        let cancelled = false
        api('/channels?repo=' + encodeURIComponent(repo)).then((d) => { if (!cancelled) setChannels(d.channels || []) }).catch(() => {})
        return () => { cancelled = true }
      }, [me, repo])

      useEffect(() => {
        if (!repo) return undefined
        let cancelled = false
        api('/members?repo=' + encodeURIComponent(repo) + (channelNumber ? '&number=' + encodeURIComponent(channelNumber) : ''))
          .then((d) => { if (!cancelled) { setData(d); setError('') } })
          .catch((e) => { if (!cancelled) setError(String((e && e.message) || e)) })
        return () => { cancelled = true }
      }, [repo, channelNumber])

      if (phase === 'loading') return h('div', { className: 'rl-root' }, h('div', { className: 'rl-empty' }, '正在读取成员…'))
      if (phase === 'error') return h('div', { className: 'rl-root' }, h('div', { className: 'rl-empty rl-error' }, '无法读取成员：' + error))

      const strip = repoStatus(facts)

      return h('div', { className: 'rl-root' },
        h('div', { className: 'rl-header' },
          h(ChatIcon, { size: 18 }),
          h('h2', { className: 'rl-title' }, '仓库成员'),
          h('span', { className: 'rl-grow' }),
          strip.tone === 'none'
            ? h('span', { className: 'rl-meta rl-repo', title: repo }, repo)
            : h(RepoStatusStrip, { ...strip, repo, onBack: repoStore.back, variant: 'inline' }),
        ),
        error ? h('div', { className: 'rl-notice' }, error) : null,
        h('div', { className: 'rl-members' },
          h('section', { className: 'rl-col' },
            h('h3', { className: 'rl-section-title' }, '仓库成员' + (data ? ' · ' + data.members.length : '')),
            !data
              ? h(SkeletonList)
              : data.members.length === 0
                ? h('div', { className: 'rl-empty' }, '这个仓库还没有协作者。')
                : h('div', { className: 'rl-member-list' },
                    data.members.map((m) => h('div', { key: m.login, className: 'rl-member' },
                      m.avatarUrl ? h('img', { className: 'rl-avatar', src: m.avatarUrl, alt: '' }) : h('span', { className: 'rl-avatar' }),
                      h('span', { className: 'rl-member-name' }, '@' + m.login + (m.name && m.name !== m.login ? ' · ' + m.name : '')),
                      h('span', { className: 'rl-grow' }),
                      h('span', { className: 'rl-badge' }, m.role),
                    )),
                  ),
          ),
          channels.length ? h('section', { className: 'rl-col' },
            h('h3', { className: 'rl-section-title' }, '频道参与者'),
            h('select', { className: 'rl-select', value: channelNumber, 'aria-label': '频道', onChange: (e) => setChannelNumber(e.target.value) },
              h('option', { value: '' }, '选择频道'),
              channels.map((c) => h('option', { key: c.number, value: String(c.number) }, channelLabel(c.title))),
            ),
            channelNumber && data && data.participants
              ? h('div', { className: 'rl-col' },
                  h('div', { className: 'rl-member-list' },
                    data.participants.map((p) => h('div', { key: p.login, className: 'rl-member' },
                      h('span', { className: 'rl-member-name' }, '@' + p.login),
                      h('span', { className: 'rl-grow' }),
                      h('span', { className: 'rl-meta' }, p.messages + ' 条'),
                    )),
                  ),
                )
              : null,
          ) : null,
        ),
      )
    }

    const MEMORY_SCOPE_NAMES = { personal: '我的工作方式', workspace: '项目上下文', channel: '频道上下文', thread: '任务上下文' }
    const MEMORY_INIT_SLOT_KEYS = ['design_style', 'requirements', 'conventions', 'decisions']
    const MEMORY_SLOT_NAMES = {
      personal: { reply_style: '回复风格', collab_rules: '协作规则', common_background: '常用背景' },
      workspace: { design_style: '设计风格与思路', requirements: '需求与边界', conventions: '约定', decisions: '关键决策' },
      channel: { purpose: '频道职责', standing_context: '常驻背景', decisions: '已定决议' },
      thread: { goal: '目标', status: '当前状态', open_questions: '未决问题', next_steps: '下一步' },
    }

    /** Long-term memory page: 我的工作方式 + 项目上下文 in one flowing document (no tabs). */
    function MemoryPanel(props) {
      const sessionId = (props && props.sessionId) || ''
      const [facts, setFacts] = useState(repoStore.get())
      useEffect(() => repoStore.subscribe(setFacts), [])
      const [meRepo, setMeRepo] = useState('')
      const [contexts, setContexts] = useState([])
      const [drafts, setDrafts] = useState({})
      const [budgets, setBudgets] = useState({})
      const [editingKey, setEditingKey] = useState('')
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [busyKey, setBusyKey] = useState('')
      const [maxChars, setMaxChars] = useState(4000)
      const [sessionProject, setSessionProject] = useState('')
      const [refreshTick, setRefreshTick] = useState(0)
      const [init, setInit] = useState({ status: 'idle' })
      const [initDraft, setInitDraft] = useState(null)
      const [initBusy, setInitBusy] = useState(false)
      const [initError, setInitError] = useState('')
      const [initNote, setInitNote] = useState('')
      const repo = facts.repo || meRepo

      useEffect(() => {
        let cancelled = false
        api('/me').then((d) => {
          if (!cancelled) setMeRepo((d && (d.chatRepo || (d.repos && d.repos[0]))) || '')
        }).catch(() => {})
        return () => { cancelled = true }
      }, [])

      useEffect(() => {
        if (!sessionId) { setSessionProject(''); return undefined }
        let cancelled = false
        api('/project?sessionId=' + encodeURIComponent(sessionId))
          .then((d) => { if (!cancelled) setSessionProject((d && d.repo) || '') })
          .catch(() => { if (!cancelled) setSessionProject('') })
        return () => { cancelled = true }
      }, [sessionId])

      useEffect(() => {
        let cancelled = false
        setError(''); setEditingKey(''); setLoading(true)
        const url = '/memory' + (repo ? '?repo=' + encodeURIComponent(repo) : '')
        api(url).then((d) => {
          if (cancelled) return
          const list = (d && Array.isArray(d.contexts)) ? d.contexts : []
          setContexts(list)
          setMaxChars((d && d.limits && d.limits.maxSlotChars) || 4000)
          setBudgets((d && d.limits && d.limits.budgets) || {})
          const next = {}
          for (const ctx of list) for (const slot of ctx.slots || []) next[ctx.scope + ':' + slot.slot] = slot.content || ''
          setDrafts(next)
          setLoading(false)
        }).catch((e) => { if (!cancelled) { setError(String((e && e.message) || e)); setLoading(false) } })
        return () => { cancelled = true }
      }, [repo, refreshTick])

      const applyResult = (scope, d) => {
        if (!d || !Array.isArray(d.slots)) return
        setContexts((prev) => prev.map((ctx) => ctx.scope === scope ? { ...ctx, slots: d.slots } : ctx))
        setDrafts((prev) => {
          const next = { ...prev }
          for (const slot of d.slots) next[scope + ':' + slot.slot] = slot.content || ''
          return next
        })
      }
      const writeBody = (scope, slot) => ({ repo: repo || undefined, scope, slot })
      const saveSlot = (scope, slot) => {
        const key = scope + ':' + slot
        if (busyKey) return
        setBusyKey(key); setError('')
        return api('/memory/write', { method: 'POST', body: { ...writeBody(scope, slot), content: drafts[key] ?? '' } })
          .then((d) => { track('memory.write'); applyResult(scope, d); setEditingKey('') })
          .catch((e) => setError(String((e && e.message) || e)))
          .finally(() => setBusyKey(''))
      }
      const restoreSlot = (scope, slot, index) => {
        const key = scope + ':' + slot
        if (busyKey) return
        setBusyKey(key); setError('')
        api('/memory/restore', { method: 'POST', body: { ...writeBody(scope, slot), index } })
          .then((d) => { track('memory.restore'); return applyResult(scope, d) })
          .catch((e) => setError(String((e && e.message) || e)))
          .finally(() => setBusyKey(''))
      }
      const cancelEdit = (key, content) => {
        setDrafts((prev) => ({ ...prev, [key]: content || '' }))
        setEditingKey('')
        setError('')
      }
      const repoKey = (r) => String(r || '').replace(/^(?:github|gitee):/i, '').toLowerCase()
      const canInit = Boolean(sessionId && repo && sessionProject && repoKey(sessionProject) === repoKey(repo))

      useEffect(() => { setInitDraft(null); setInitError(''); setInitNote('') }, [repo, sessionId])
      useEffect(() => {
        if (!canInit) { setInit({ status: 'idle' }); return undefined }
        let cancelled = false
        api('/memory/init?sessionId=' + encodeURIComponent(sessionId) + '&repo=' + encodeURIComponent(repo))
          .then((d) => { if (!cancelled && d) setInit(d) }).catch(() => {})
        return () => { cancelled = true }
      }, [canInit, sessionId, repo])
      useEffect(() => {
        if (!canInit || !init || init.status !== 'pending') return undefined
        let cancelled = false
        const timer = setInterval(() => {
          api('/memory/init?sessionId=' + encodeURIComponent(sessionId) + '&repo=' + encodeURIComponent(repo))
            .then((d) => { if (!cancelled && d) setInit(d) }).catch(() => {})
        }, 1500)
        return () => { cancelled = true; clearInterval(timer) }
      }, [canInit, sessionId, repo, init && init.status])
      useEffect(() => {
        if (init && init.status === 'ready' && init.slots) setInitDraft((prev) => prev || { ...init.slots })
      }, [init && init.status])

      const startInit = () => {
        if (!canInit || initBusy) return
        setInitBusy(true); setInitError(''); setInitNote(''); setInitDraft(null)
        api('/memory/init', { method: 'POST', body: { sessionId, repo } })
          .then((d) => setInit(d || { status: 'pending' }))
          .catch((e) => setInitError(String((e && e.message) || e)))
          .finally(() => setInitBusy(false))
      }
      const applyInit = () => {
        if (!initDraft || initBusy) return
        setInitBusy(true); setInitError(''); setInitNote('')
        api('/memory/init/apply', { method: 'POST', body: { sessionId, repo, slots: initDraft } })
          .then(() => { setInit({ status: 'idle' }); setInitDraft(null); setInitNote('已写入项目记忆'); setRefreshTick((v) => v + 1) })
          .catch((e) => setInitError(String((e && e.message) || e)))
          .finally(() => setInitBusy(false))
      }
      const cancelInit = () => {
        setInitDraft(null); setInitError(''); setInitNote(''); setInit({ status: 'idle' })
        api('/memory/init/cancel', { method: 'POST', body: { sessionId, repo } }).catch(() => {})
      }
      const strip = repoStatus(facts)
      const ordered = [...contexts].sort((a, b) => {
        const rank = (sc) => sc === 'workspace' ? 0 : sc === 'personal' ? 1 : 2
        return rank(a.scope) - rank(b.scope)
      })
      const repoDisplay = String(repo || '').replace(/^(?:github|gitee):/i, '')

      return h('div', { className: 'rl-root' },
        h('div', { className: 'rl-header' },
          h(ChatIcon, { size: 18 }),
          h('h2', { className: 'rl-title' }, '记忆'),
          h('span', { className: 'rl-grow' }),
          repo && strip.tone !== 'none'
            ? h(RepoStatusStrip, { ...strip, repo, onBack: repoStore.back, variant: 'inline' })
            : (repo ? h('span', { className: 'rl-meta rl-repo', title: repo }, repoDisplay) : null),
        ),
        error ? h('div', { className: 'rl-notice' }, error) : null,
        h('div', { className: 'rl-memory' },
          canInit ? h('section', { className: 'rl-memory-init-card' },
            h('div', { className: 'rl-memory-init-head' },
              h('div', { className: 'rl-memory-init-copy' },
                h('h3', { className: 'rl-wizard-section-title' }, '初始化项目记忆'),
                init.status === 'pending' ? h('span', { className: 'rl-memory-init-status' }, '等待 Agent 生成草稿…') : null,
                init.status === 'timeout' ? h('span', { className: 'rl-memory-init-status' }, '初始化超时，请重试') : null,
              ),
              init.status === 'ready' ? null : h('button', {
                type: 'button', className: 'rl-btn rl-btn-mini rl-btn-primary',
                disabled: initBusy || init.status === 'pending', onClick: startInit,
              }, initBusy || init.status === 'pending' ? '初始化中…' : '初始化项目记忆'),
            ),
            initError ? h('div', { className: 'rl-form-error', role: 'alert' }, initError) : null,
            initNote ? h('div', { className: 'rl-wizard-note', role: 'status' }, initNote) : null,
            init.status === 'ready' && initDraft ? h('div', { className: 'rl-memory-init-draft' },
              h('div', { className: 'rl-memory-init-draft-head' }, h('span', { className: 'rl-memory-slot-label' }, '初始化草稿')),
              h('div', { className: 'rl-memory-init-hint' }, '确认后会写入空白槽位，不覆盖已有记忆。'),
              MEMORY_INIT_SLOT_KEYS.map((slot) => h('label', { key: slot, className: 'rl-memory-init-field' },
                h('span', { className: 'rl-memory-init-label' }, MEMORY_SLOT_NAMES.workspace[slot] || slot),
                h('textarea', {
                  className: 'rl-memory-textarea', rows: 3, value: initDraft[slot] || '',
                  onChange: (e) => setInitDraft((prev) => ({ ...(prev || {}), [slot]: e.target.value })),
                }),
              )),
              h('div', { className: 'rl-memory-slot-foot' },
                h('span', { className: 'rl-grow' }),
                h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-btn-ghost', disabled: initBusy, onClick: cancelInit }, '取消'),
                h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-btn-primary', disabled: initBusy, onClick: applyInit }, initBusy ? '保存中…' : '应用'),
              ),
            ) : null,
          ) : null,
          loading && !contexts.length ? h('div', { className: 'rl-empty' }, '正在读取…') : null,
          !loading && !contexts.length ? h('div', { className: 'rl-empty' }, '还没有可编辑的记忆。') : null,
          ordered.map((ctx) => {
            const budget = Number((budgets && budgets[ctx.scope]) || 0)
            const note = ctx.scope === 'personal'
              ? '所有项目通用'
              : ctx.scope === 'workspace'
                ? (repoDisplay || '')
                : ''
            return h('section', { key: ctx.scope, className: 'rl-memory-scope' },
              h('div', { className: 'rl-memory-scope-head' },
                h('h3', { className: 'rl-memory-scope-title' }, ctx.label),
                note ? h('span', { className: 'rl-memory-scope-note', title: ctx.scope === 'workspace' ? repo : undefined }, note) : null,
              ),
              h('div', { className: 'rl-memory-slots' }, (ctx.slots || []).map((slot) => {
                const key = ctx.scope + ':' + slot.slot
                const draft = drafts[key] ?? ''
                const content = slot.content || ''
                const changed = draft !== content
                const editing = editingKey === key
                const revs = Array.isArray(slot.revisions) ? slot.revisions : []
                const shown = revs.slice(-5).reverse()
                return h('div', { key: slot.slot, className: 'rl-memory-slot' + (editing ? ' is-editing' : '') },
                  h('div', { className: 'rl-memory-slot-head' },
                    h('span', { className: 'rl-memory-slot-label' }, slot.label),
                    h('span', { className: 'rl-memory-slot-meta' },
                      slot.updatedBy ? (slot.updatedBy === 'agent' ? 'Agent' : '你') + (slot.updatedAt ? ' · ' + relativeWhen(new Date(slot.updatedAt).toISOString()) : '') : ''),
                    !editing ? h('button', {
                      type: 'button', className: 'rl-btn rl-btn-mini rl-btn-ghost rl-memory-edit-btn',
                      onClick: () => { setEditingKey(key); setDrafts((prev) => ({ ...prev, [key]: content })); setError('') },
                    }, content.trim() ? '编辑' : '添加') : null,
                  ),
                  editing
                    ? h('div', { className: 'rl-memory-editor' },
                        h('textarea', {
                          className: 'rl-memory-textarea', value: draft, 'aria-label': slot.label, autoFocus: true,
                          onChange: (e) => setDrafts((prev) => ({ ...prev, [key]: e.target.value })),
                        }),
                        h('div', { className: 'rl-memory-slot-foot' },
                          h('span', { className: 'rl-meta' }, draft.length + '/' + maxChars),
                          h('span', { className: 'rl-grow' }),
                          h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-btn-ghost', disabled: busyKey === key, onClick: () => cancelEdit(key, content) }, '取消'),
                          h('button', {
                            type: 'button', className: 'rl-btn rl-btn-mini rl-btn-primary',
                            disabled: busyKey === key || !changed || draft.length > maxChars,
                            onClick: () => saveSlot(ctx.scope, slot.slot),
                          }, busyKey === key ? '保存中…' : '保存'),
                        ),
                        revs.length ? h('details', { className: 'rl-memory-history' },
                          h('summary', null, '历史 · ' + revs.length),
                          h('div', { className: 'rl-memory-history-list' },
                            shown.map((rev, ri) => h('div', { key: ri, className: 'rl-memory-rev' },
                              h('span', { className: 'rl-meta' }, (rev.by === 'agent' ? 'Agent' : '你') + (rev.at ? ' · ' + when(new Date(rev.at).toISOString()) : '')),
                              h('span', { className: 'rl-memory-rev-text' }, rev.content || '（空）'),
                              h('button', {
                                type: 'button', className: 'rl-btn rl-btn-mini rl-btn-ghost', disabled: busyKey === key,
                                onClick: () => restoreSlot(ctx.scope, slot.slot, revs.length - 1 - ri),
                              }, '恢复'),
                            )),
                          ),
                        ) : null,
                      )
                    : h('div', { className: 'rl-memory-preview' + (content.trim() ? '' : ' is-empty') }, content.trim() || '空'),
                )
              })),
              budget ? h('div', { className: 'rl-memory-budget' }, tr('唤醒注入上限 {n} 字，超出部分会截断', { n: budget })) : null,
            )
          }),
        ),
      )
    }

    /** Task context inline in the thread header: current thread goal/status/open questions/next steps. */
    function ThreadContextPanel({ repo, number, rootCommentId, isChannel, rootOptions }) {
      const [slots, setSlots] = useState([])
      const [drafts, setDrafts] = useState({})
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [busySlot, setBusySlot] = useState('')
      const [maxChars, setMaxChars] = useState(4000)
      const [selectedRoot, setSelectedRoot] = useState(rootCommentId || '')

      useEffect(() => { setSelectedRoot(rootCommentId || '') }, [repo, number, rootCommentId])

      useEffect(() => {
        if (!repo || number == null) return undefined
        let cancelled = false
        let url = '/memory?scope=thread&repo=' + encodeURIComponent(repo) + '&number=' + encodeURIComponent(number)
        if (selectedRoot) url += '&rootCommentId=' + encodeURIComponent(selectedRoot)
        setLoading(true); setError(''); setSlots([])
        api(url).then((d) => {
          if (cancelled) return
          const list = (d && Array.isArray(d.slots)) ? d.slots : []
          setSlots(list)
          const next = {}
          for (const slot of list) next[slot.slot] = slot.content || ''
          setDrafts(next)
          setMaxChars((d && d.limits && d.limits.maxSlotChars) || 4000)
          setLoading(false)
        }).catch((e) => { if (!cancelled) { setError(String((e && e.message) || e)); setLoading(false) } })
        return () => { cancelled = true }
      }, [repo, number, selectedRoot])

      const applyResult = (d) => {
        if (!d || !Array.isArray(d.slots)) return
        setSlots(d.slots)
        const next = {}
        for (const slot of d.slots) next[slot.slot] = slot.content || ''
        setDrafts(next)
      }
      const saveSlot = (slot) => {
        if (busySlot) return
        setBusySlot(slot); setError('')
        const body = { repo, number, scope: 'thread', slot, content: drafts[slot] ?? '' }
        if (selectedRoot) body.rootCommentId = selectedRoot
        api('/memory/write', { method: 'POST', body })
          .then(applyResult)
          .catch((e) => setError(String((e && e.message) || e)))
          .finally(() => setBusySlot(''))
      }

      // The box appears only once a slot has content — on issues AND on
      // channels. An empty "任务上下文" shell above the messages is a
      // placeholder that explains itself; it also sat on top of the first
      // message's hover actions. While loading, render nothing so no empty
      // box flashes.
      const hasContent = slots.some((s) => String((s && s.content) || '').trim())
      if (!hasContent && !error) return null

      return h('details', { className: 'rl-thread-context' },
        h('summary', null, '任务上下文'),
        h('div', { className: 'rl-thread-context-body' },
          error ? h('div', { className: 'rl-notice' }, error) : null,
          isChannel && rootOptions && rootOptions.length ? h('select', {
            className: 'rl-select', 'aria-label': '选择消息线程', value: selectedRoot,
            onChange: (e) => setSelectedRoot(e.target.value),
          },
            h('option', { value: '' }, '基础线程'),
            rootOptions.map((r) => h('option', { key: r.id, value: String(r.id) }, r.label)),
          ) : null,
          loading && !slots.length
            ? h('div', { className: 'rl-meta' }, '正在读取…')
            : slots.map((slot) => {
                const draft = drafts[slot.slot] ?? ''
                const changed = draft !== (slot.content || '')
                return h('div', { key: slot.slot, className: 'rl-memory-slot' },
                  h('div', { className: 'rl-memory-slot-head' },
                    h('span', { className: 'rl-memory-slot-label' }, slot.label),
                    h('span', { className: 'rl-memory-slot-meta' },
                      slot.updatedBy ? (slot.updatedBy === 'agent' ? 'Agent' : '你') + (slot.updatedAt ? ' · ' + relativeWhen(new Date(slot.updatedAt).toISOString()) : '') : ''),
                  ),
                  h('textarea', {
                    className: 'rl-memory-textarea', value: draft, 'aria-label': slot.label,
                    onChange: (e) => setDrafts((prev) => ({ ...prev, [slot.slot]: e.target.value })),
                  }),
                  h('div', { className: 'rl-memory-slot-foot' },
                    h('span', { className: 'rl-meta' }, draft.length + '/' + maxChars),
                    h('span', { className: 'rl-grow' }),
                    h('button', {
                      type: 'button', className: 'rl-btn rl-btn-mini rl-btn-ghost',
                      disabled: busySlot === slot.slot || !changed || draft.length > maxChars,
                      onClick: () => saveSlot(slot.slot),
                    }, busySlot === slot.slot ? '保存中…' : '保存'),
                  ),
                )
              }),
        ),
      )
    }

    /** Review feed: what the Agent replied / which threads it was woken for. */
    function AgentActivityPanel() {
      const [entries, setEntries] = useState([])
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [busyId, setBusyId] = useState(null)

      const load = () => api('/agent-activity')
        .then((d) => { setEntries((d && d.entries) || []); setError('') })
        .catch((e) => setError(String((e && e.message) || e)))
        .finally(() => setLoading(false))

      useEffect(() => {
        let cancelled = false
        const tick = () => api('/agent-activity')
          .then((d) => { if (!cancelled) { setEntries((d && d.entries) || []); setError(''); setLoading(false) } })
          .catch((e) => { if (!cancelled) { setError(String((e && e.message) || e)); setLoading(false) } })
        tick()
        const timer = setInterval(tick, 6000)
        return () => { cancelled = true; clearInterval(timer) }
      }, [])

      const remove = (e) => {
        if (!e || busyId) return
        if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(tr('删除这条 Agent 回复？'))) return
        setBusyId(e.id)
        const p = Promise.resolve(e.commentId == null ? null : api('/comment/delete', { method: 'POST', body: { repo: e.repo, id: e.commentId } }))
        p.then(() => api('/agent-activity/forget', { method: 'POST', body: { id: e.id } }))
          .then(() => setEntries((prev) => prev.filter((x) => x.id !== e.id)))
          .catch((err) => setError(String((err && err.message) || err)))
          .finally(() => setBusyId(null))
      }

      return h('div', { className: 'rl-root' },
        h('div', { className: 'rl-header' },
          h(ChatIcon, { size: 18 }),
          h('h2', { className: 'rl-title' }, 'Agent 动态' + (entries.length ? ' · ' + entries.length : '')),
          h('span', { className: 'rl-grow' }),
          h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-btn-ghost', onClick: load, title: '刷新' }, '刷新'),
        ),
        error ? h('div', { className: 'rl-notice' }, error) : null,
        loading && !entries.length
          ? h('div', { className: 'rl-empty' }, '正在读取…')
          : entries.length === 0
            ? h('div', { className: 'rl-empty' }, '还没有 Agent 动态。')
            : h('div', { className: 'rl-activity' },
                entries.map((e) => {
                  const iso = new Date(e.at).toISOString()
                  return h('article', { key: e.id, className: 'rl-activity-item' },
                    h('div', { className: 'rl-activity-head' },
                      e.kind === 'reply'
                        ? h('span', { className: 'rl-agent-badge' }, 'AGENT')
                        : e.kind === 'memory'
                          ? h('span', { className: 'rl-badge' }, '记忆')
                          : h('span', { className: 'rl-badge' }, '唤醒'),
                      h('span', { className: 'rl-activity-title rl-grow' },
                        e.kind === 'memory'
                          ? '更新了记忆 · ' + (MEMORY_SCOPE_NAMES[e.scope] || e.scope) + ' · ' + ((MEMORY_SLOT_NAMES[e.scope] && MEMORY_SLOT_NAMES[e.scope][e.slot]) || e.slot)
                          : (e.kind === 'reply' ? '回复了 ' : '处理了 ') + e.repo + ' #' + e.number),
                      h('time', { className: 'rl-meta', dateTime: iso, title: when(iso) }, relativeWhen(iso)),
                    ),
                    (e.kind === 'reply' || e.kind === 'memory') && e.body
                      ? h('div', { className: 'rl-activity-body rl-body-text rl-md' }, renderMarkdown(e.body, 'act' + e.id + '-'))
                      : null,
                    e.kind === 'reply'
                      ? h('div', { className: 'rl-activity-actions' },
                          e.url ? h('a', { className: 'rl-activity-link', href: e.url, target: '_blank', rel: 'noreferrer' }, '打开评论') : null,
                          h('span', { className: 'rl-grow' }),
                          e.commentId != null ? h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-btn-ghost', disabled: busyId === e.id, onClick: () => remove(e) }, busyId === e.id ? '删除中…' : '删除回复') : null,
                        )
                      : null,
                  )
                }),
              ),
      )
    }

    /**
     * First-run setup: connect an account, pick a repository. Shows only
     * while no provider is connected. Tokens go straight to the Host's
     * credential store and are never kept in the browser after the POST.
     */
    /**
     * First-run setup, built around one activation milestone: the user sees
     * their own repository's real threads in the sidebar. Everything here
     * funnels there — account first (only if not already connected), then a
     * repository picked from what the account can already see.
     *
     * `status` is null until the Host answers, so a gh-logged-in user never
     * sees a token field flash before it collapses to "connected".
     */
    function SetupWizard({ api, onDone, openInbox, sessionId, onSkip }) {
      const [status, setStatus] = useState(null)
      const [tab, setTab] = useState('github')
      const [editingToken, setEditingToken] = useState(false)
      const [token, setToken] = useState('')
      const [repos, setRepos] = useState(null)        // null = loading
      const [reposError, setReposError] = useState('')
      const [project, setProject] = useState(undefined) // undefined = probing, null = none
      const [manual, setManual] = useState('')
      const [manualOpen, setManualOpen] = useState(false)
      const [busy, setBusy] = useState(false)
      const [picked, setPicked] = useState('')
      const [error, setError] = useState('')
      const [note, setNote] = useState('')

      const refreshStatus = () => api('/setup/status').then((d) => setStatus(d)).catch(() => setStatus({ viewers: {}, connected: false, github: false, gitee: false }))
      useEffect(() => { let cancelled = false; api('/setup/status').then((d) => { if (!cancelled) setStatus(d) }).catch(() => { if (!cancelled) setStatus({ viewers: {}, connected: false, github: false, gitee: false }) }); return () => { cancelled = true } }, [])
      useEffect(() => {
        let cancelled = false
        api('/setup/repos').then((d) => { if (!cancelled) { setRepos(d.repos || []); if (d.error) setReposError(d.error) } }).catch((e) => { if (!cancelled) { setRepos([]); setReposError(String((e && e.message) || e)) } })
        return () => { cancelled = true }
      }, [])
      // The current Session's git remote, offered as a one-tap choice.
      useEffect(() => {
        if (!sessionId) { setProject(null); return }
        let cancelled = false
        api('/project?sessionId=' + encodeURIComponent(sessionId)).then((d) => { if (!cancelled) setProject(d && d.repo ? d.repo : null) }).catch(() => { if (!cancelled) setProject(null) })
        return () => { cancelled = true }
      }, [sessionId])

      const connectedGithub = Boolean(status && status.github)
      const connectedGitee = Boolean(status && status.gitee)
      const anyConnected = connectedGithub || connectedGitee
      const providerName = (p) => (status && status.viewers && status.viewers[p] && status.viewers[p].login) ? '@' + status.viewers[p].login : ''

      const saveToken = async () => {
        setBusy(true); setError(''); setNote('')
        try {
          const r = await api('/setup/token', { method: 'POST', body: { provider: tab, token: token.trim() } })
          setToken(''); setEditingToken(false)
          if (r.connected) { setNote('已连接为 @' + ((r.viewer && r.viewer.login) || '') ); await refreshStatus(); api('/setup/repos').then((d) => setRepos(d.repos || [])).catch(() => {}) }
          else setError('令牌已保存，但连接失败：请确认它有 repo / issue 权限')
        } catch (e) { setError(String((e && e.message) || e)) } finally { setBusy(false) }
      }
      const pickRepo = async (ref) => {
        if (!ref || busy) return
        setBusy(true); setError(''); setNote(''); setPicked(ref)
        try {
          await api('/setup/repo', { method: 'POST', body: { repo: ref } })
          setNote('已选择 ' + ref + '，正在打开…')
          onDone()
        } catch (e) { setError(String((e && e.message) || e)); setPicked('') } finally { setBusy(false) }
      }

      const ProviderLine = ({ id, label }) => {
        const on = id === 'github' ? connectedGithub : connectedGitee
        return h('div', { className: 'rl-provider' + (on ? ' is-on' : '') },
          h('span', { className: 'rl-provider-dot', 'aria-hidden': 'true' }),
          h('span', { className: 'rl-provider-name' }, label),
          on
            ? h('span', { className: 'rl-provider-state' }, '已连接 ', h('b', null, providerName(id)))
            : h('button', { type: 'button', className: 'rl-btn rl-btn-mini', onClick: () => { setTab(id); setEditingToken(true) } }, '连接'),
          on && editingToken && tab === id
            ? h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-btn-ghost', onClick: () => setEditingToken(false) }, '收起')
            : null,
        )
      }

      const TokenForm = () => h('div', { className: 'rl-token-form' },
        h('div', { className: 'rl-row' },
          h('input', {
            type: 'password', className: 'rl-input', 'aria-label': tab + ' 令牌', autoFocus: true,
            placeholder: tab === 'gitee' ? '粘贴 Gitee 私人令牌' : '粘贴 GitHub token',
            value: token, onChange: (e) => setToken(e.target.value),
            onKeyDown: (e) => { if (e.key === 'Enter' && token.trim()) saveToken() },
          }),
          h('button', { type: 'button', className: 'rl-btn rl-btn-primary', disabled: busy || !token.trim(), onClick: saveToken }, busy ? '保存中…' : '保存'),
        ),
      )

      const showTokenForm = !anyConnected || (editingToken && !(tab === 'github' ? connectedGithub : connectedGitee))
      const showPicker = anyConnected || (status && status.connected)

      const RepoRow = (r) => h('button', {
        type: 'button', className: 'rl-repo-row' + (picked === r.ref ? ' is-picked' : '') + (r.configured ? ' is-configured' : ''),
        onClick: () => pickRepo(r.ref), disabled: busy, title: r.description || r.name,
      },
        h('span', { className: 'rl-repo-main' },
          h('span', { className: 'rl-repo-name' }, r.name),
          r.private ? h('span', { className: 'rl-badge' }, 'private') : null,
          r.configured ? h('span', { className: 'rl-badge rl-badge-accent' }, '已配置') : null,
        ),
        h('span', { className: 'rl-repo-side' },
          r.pushedAt && Date.parse(r.pushedAt) ? relativeWhen(r.pushedAt) : '',
          busy && picked === r.ref ? h('span', { className: 'rl-spinner', 'aria-label': '打开中' }) : '›',
        ),
      )

      return h('div', { className: 'rl-wizard', role: 'dialog', 'aria-label': '首次设置' },
        h('div', { className: 'rl-wizard-head' },
          h('div', { className: 'rl-wizard-eyebrow' }, h(ChatIcon, { size: 16 }), '接力'),
          h('div', { className: 'rl-wizard-title' }, '把仓库讨论搬进右侧栏'),
          h('div', { className: 'rl-wizard-sub' }, '读 issue、回评论、让 Agent 帮你起草回复——不用离开 DSH。'),
          openInbox ? h('button', { type: 'button', className: 'rl-inbox-entry', onClick: openInbox }, h(InboxIcon, { size: 16 }), '直接打开跟进') : null,
        ),

        h('section', { className: 'rl-wizard-section', 'aria-labelledby': 'rl-wizard-account' },
          h('h3', { id: 'rl-wizard-account', className: 'rl-wizard-section-title' }, '账号'),
          status === null
            ? h('div', { className: 'rl-skel', style: { width: '60%' } })
            : h('div', { className: 'rl-provider-list' },
                h(ProviderLine, { id: 'github', label: 'GitHub' }),
                h(ProviderLine, { id: 'gitee', label: 'Gitee' }),
              ),
          status !== null && showTokenForm ? h(TokenForm) : null,
        ),

        showPicker ? h('section', { className: 'rl-wizard-section', 'aria-labelledby': 'rl-wizard-repo' },
          h('h3', { id: 'rl-wizard-repo', className: 'rl-wizard-section-title' }, '要聊哪个仓库'),
          project ? h('button', { type: 'button', className: 'rl-repo-row rl-repo-row-project' + (picked === project ? ' is-picked' : ''), onClick: () => pickRepo(project), disabled: busy },
            h('span', { className: 'rl-repo-main' }, h('span', { className: 'rl-repo-name' }, project), h('span', { className: 'rl-badge' }, '当前项目')),
            h('span', { className: 'rl-repo-side' }, busy && picked === project ? h('span', { className: 'rl-spinner', 'aria-label': '打开中' }) : '›'),
          ) : null,
          repos === null
            ? h('div', { className: 'rl-skel' })
            : repos.length
              ? h('div', { className: 'rl-repo-list', role: 'list' }, repos.map((r) => h('div', { role: 'listitem', key: r.ref }, RepoRow(r))))
              : h('div', { className: 'rl-wizard-hint' }, reposError ? '拉不到仓库列表：' + reposError : '这个账号下还没有仓库。'),
          manualOpen
            ? h('div', { className: 'rl-row' },
                h('input', { className: 'rl-input', 'aria-label': '仓库', placeholder: 'owner/name（Gitee 写 gitee:owner/name）', value: manual, onChange: (e) => setManual(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter' && manual.trim()) pickRepo(manual.trim()) } }),
                h('button', { type: 'button', className: 'rl-btn', disabled: busy || !manual.trim(), onClick: () => pickRepo(manual.trim()) }, '打开'),
              )
            : h('button', { type: 'button', className: 'rl-wizard-link', onClick: () => setManualOpen(true) }, '手动输入仓库'),
        ) : null,

        error ? h('div', { className: 'rl-wizard-error', role: 'alert' }, error) : null,
        note ? h('div', { className: 'rl-wizard-note', role: 'status' }, note) : null,
        // An out: the wizard is not a wall. Skipping lands on an empty panel
        // that explains what will appear here and keeps one-tap re-entry.
        onSkip ? h('button', { type: 'button', className: 'rl-wizard-link rl-wizard-skip', onClick: onSkip }, '暂时跳过，先看看') : null,
      )
    }

    /**
     * What a skipped (or otherwise unconnected) panel shows: where threads
     * will appear, and the one action that gets there.
     */
    function DisconnectedPanel({ onConnect, openInbox }) {
      return h('div', { className: 'rl-root rl-disconnected', role: 'region', 'aria-label': '未连接' },
        h('div', { className: 'rl-wizard rl-disconnected-inner' },
          h('div', { className: 'rl-wizard-eyebrow' }, h(ChatIcon, { size: 16 }), '接力'),
          h('div', { className: 'rl-wizard-title' }, '还没有连接代码托管账号'),
          h('div', { className: 'rl-wizard-sub' }, '连接 GitHub 或 Gitee 后，这个仓库的 issue 和频道就会出现在这里，Agent 也能读它们、帮你起草回复。'),
          h('div', { className: 'rl-row rl-disconnected-actions' },
            h('button', { type: 'button', className: 'rl-btn rl-btn-primary', onClick: onConnect }, '连接账号'),
            openInbox ? h('button', { type: 'button', className: 'rl-btn rl-btn-ghost', onClick: openInbox }, '打开跟进') : null,
          ),
        ),
      )
    }


    const RELAY_VIEW_STORAGE = 'dsh-relay/view'
    const RELAY_VIEWS = {
      chat: { label: '聊天', group: 0 },
      branches: { label: '分支', group: 1 },
      members: { label: '成员', group: 1 },
      inbox: { label: '跟进', group: 2 },
      tasks: { label: '任务', group: 2 },
      requests: { label: '请求', group: 2 },
      permissions: { label: '权限', group: 3 },
      memory: { label: '记忆', group: 3 },
      activity: { label: '动态', group: 3 },
      settings: { label: '设置', group: 4 },
    }

    const USAGE_LABELS = {
      'comment.send': '发送评论', 'comment.reply': '回复评论', 'comment.edit.start': '开始编辑', 'comment.edit.save': '保存编辑', 'comment.delete': '删除评论',
      'agent.wake': '让 Agent 处理', 'agent.wake.ok': '唤醒成功', 'agent.wake.fail': '唤醒失败',
      'mention.agent': '@Agent', 'mention.user': '@提及成员', 'mention.toolbar': '工具栏 @',
      'message.reply': '回复消息', 'message.quote': '引用原文', 'message.copy_link': '复制链接',
      'reaction.toggle': '表情回应', 'format.bold': '加粗', 'format.italic': '斜体', 'format.code': '行内代码',
      'channel.open': '打开频道', 'thread.open': '打开线程', 'channel.create': '新建频道', 'channel.edit': '编辑频道',
      'channel.subscribe': '订阅频道', 'channel.invite': '邀请成员', 'issue.create': '新建 Issue', 'issue.close': '关闭 Issue', 'issue.reopen': '重新打开',
      'thread.pin': '置顶', 'thread.archive': '归档', 'search.run': '搜索', 'repo.switch': '切换仓库',
      'memory.write': '写入记忆', 'memory.restore': '恢复记忆', 'followup.create': '新建跟进', 'followup.action': '跟进行动',
      'inbox.open_thread': '跟进打开线程', 'tab.relay': '打开接力', 'view.chat': '查看聊天', 'view.branches': '查看分支',
      'view.members': '查看成员', 'view.inbox': '查看跟进', 'view.memory': '查看记忆', 'view.activity': '查看动态', 'view.settings': '查看设置',
    }

    /** Settings view: account/login, default repos, local usage stats, notification prefs. */
    function SettingsPanel(props) {
      const [status, setStatus] = useState(null)
      const [usage, setUsage] = useState(null)
      const [tab, setTab] = useState('')
      const [token, setToken] = useState('')
      const [repo, setRepo] = useState('')
      const [busy, setBusy] = useState(false)
      const [note, setNote] = useState('')
      const [error, setError] = useState('')
      const [usageOpen, setUsageOpen] = useState(false)
      const loadStatus = () => api('/setup/status').then((d) => { setStatus(d); return d }).catch((e) => { setError(String((e && e.message) || e)) })
      const loadUsage = () => api('/usage').then((d) => setUsage(d)).catch(() => {})
      useEffect(() => {
        let cancelled = false
        api('/setup/status').then((d) => { if (!cancelled) setStatus(d) }).catch(() => {})
        api('/usage').then((d) => { if (!cancelled) setUsage(d) }).catch(() => {})
        return () => { cancelled = true }
      }, [])
      const saveToken = async (provider) => {
        if (!token.trim() || busy) return
        setBusy(true); setError(''); setNote('')
        try {
          const r = await api('/setup/token', { method: 'POST', body: { provider, token: token.trim() } })
          setToken(''); setTab('')
          await loadStatus()
          setNote(r && r.connected ? (provider === 'gitee' ? 'Gitee' : 'GitHub') + ' 已连接 @' + ((r.viewer && r.viewer.login) || '') : '令牌已保存，但连接失败；请检查权限')
        } catch (e) { setError(String((e && e.message) || e)) } finally { setBusy(false) }
      }
      const addRepo = async () => {
        if (!repo.trim() || busy) return
        setBusy(true); setError(''); setNote('')
        try {
          await api('/setup/repo', { method: 'POST', body: { repo: repo.trim() } })
          setRepo(''); await loadStatus(); setNote('已添加默认仓库')
        } catch (e) { setError(String((e && e.message) || e)) } finally { setBusy(false) }
      }
      const providerRow = (id, label) => {
        const ok = Boolean(status && status[id])
        const viewer = status && status.viewers && status.viewers[id]
        const mark = id === 'github' ? 'GH' : 'GT'
        return h('div', { className: 'rl-account-card' + (ok ? ' is-connected' : '') },
          h('span', { className: 'rl-account-mark' + (ok ? ' is-on' : ''), 'aria-hidden': 'true' }, mark),
          h('div', { className: 'rl-account-main' },
            h('span', { className: 'rl-account-name' }, label),
            h('span', { className: 'rl-account-status' },
              h('span', { className: 'rl-account-dot' + (ok ? ' is-on' : ''), 'aria-hidden': 'true' }),
              ok ? '已连接 @' + ((viewer && viewer.login) || id) : '未连接',
            ),
          ),
          h('button', { type: 'button', className: 'rl-btn rl-btn-mini' + (ok ? ' rl-btn-ghost' : ''), onClick: () => { track('settings.account'); setTab(tab === id ? '' : id); setToken(''); setError(''); setNote('') } }, ok ? '更换令牌' : '连接'),
        )
      }
      const actions = (usage && Array.isArray(usage.actions) ? usage.actions : []).slice(0, 20)
      const repoList = (status && Array.isArray(status.repos) ? status.repos : [])
      const pref = (props && props.langPref) || readLangPref()
      const displayLang = (props && props.lang) || activeLang()
      return h('div', { className: 'rl-root rl-settings-page' },
        h('div', { className: 'rl-settings-header' },
          h(GearIcon, { size: 18 }), h('h2', { className: 'rl-title' }, '设置'), h('span', { className: 'rl-grow' }),
          h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-btn-ghost', onClick: () => { loadStatus(); loadUsage() } }, '刷新'),
        ),
        h('div', { className: 'rl-settings-body' },
          error ? h('div', { className: 'rl-form-error', role: 'alert' }, error) : null,
          note ? h('div', { className: 'rl-wizard-note', role: 'status' }, note) : null,
          h('section', { className: 'rl-settings-card' },
            h('h3', { className: 'rl-wizard-section-title' }, '语言'),
            h('div', { className: 'rl-lang-opts', role: 'group', 'aria-label': '语言' },
              [['system', '跟随系统'], ['zh', '中文'], ['en', 'English']].map(([id, label]) => h('button', {
                key: id, type: 'button',
                className: 'rl-lang-btn' + (pref === id ? ' is-active' : ''),
                'aria-pressed': pref === id ? 'true' : 'false',
                onClick: () => {
                  track('settings.language')
                  if (props && typeof props.onLangChange === 'function') props.onLangChange(id)
                  else setLangPref(id)
                },
              }, label)),
            ),
            h('div', { className: 'rl-wizard-hint' }, tr('跟随系统时使用浏览器语言（{lang}）', { lang: displayLang === 'en' ? 'English' : '中文' })),
          ),
          h('section', { className: 'rl-settings-card' },
            h('h3', { className: 'rl-wizard-section-title' }, '账号'),
            providerRow('github', 'GitHub'),
            providerRow('gitee', 'Gitee'),
            tab ? h('div', { className: 'rl-token-form' },
              h('input', { type: 'password', className: 'rl-input', 'aria-label': '令牌', placeholder: tab === 'gitee' ? '粘贴 Gitee 私人令牌' : '粘贴 GitHub token', value: token, onChange: (e) => setToken(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter' && token.trim()) saveToken(tab) } }),
              h('button', { type: 'button', className: 'rl-btn rl-btn-primary', disabled: busy || !token.trim(), onClick: () => saveToken(tab) }, busy ? '保存中…' : '保存令牌'),
            ) : null,
          ),
          h('section', { className: 'rl-settings-card' },
            h('h3', { className: 'rl-wizard-section-title' }, '默认项目'),
            repoList.length
              ? h('div', { className: 'rl-settings-repos' }, repoList.map((r) => h('span', { key: r, className: 'rl-settings-repo', title: r }, String(r).replace(/^(?:github|gitee):/i, ''))))
              : h('div', { className: 'rl-wizard-hint' }, '还没有默认仓库'),
            h('div', { className: 'rl-settings-add-repo' },
              h('input', { className: 'rl-input', 'aria-label': '添加默认仓库', placeholder: 'owner/name 或 gitee:owner/name', value: repo, onChange: (e) => setRepo(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') addRepo() } }),
              h('button', { type: 'button', className: 'rl-btn rl-btn-mini', disabled: busy || !repo.trim(), onClick: addRepo }, '添加仓库'),
            ),
          ),
          h('section', { className: 'rl-settings-card' },
            h('button', {
              type: 'button', className: 'rl-settings-collapse',
              'aria-expanded': usageOpen ? 'true' : 'false',
              onClick: () => setUsageOpen((v) => !v),
            },
              h('h3', { className: 'rl-wizard-section-title' }, '使用统计'),
              h('span', { className: 'rl-grow' }),
              usage && usage.total ? h('span', { className: 'rl-usage-total' }, '总点击 ' + usage.total + ' 次') : null,
              h('span', { className: 'rl-settings-chevron', 'aria-hidden': 'true' }, usageOpen ? '▾' : '▸'),
            ),
            usageOpen
              ? (usage && usage.total
                ? h('div', { className: 'rl-usage-list' }, actions.slice(0, 8).map((a) => {
                    const max = actions.length ? (actions[0].count || 1) : 1
                    const width = Math.max(4, Math.round((a.count / max) * 100)) + '%'
                    return h('div', { key: a.action, className: 'rl-usage-row' },
                      h('div', { className: 'rl-usage-main' },
                        h('span', { className: 'rl-usage-label' }, USAGE_LABELS[a.action] || a.action),
                        h('span', { className: 'rl-usage-bar' }, h('span', { className: 'rl-usage-fill', style: { width } })),
                      ),
                      h('span', { className: 'rl-usage-count' }, a.count),
                    )
                  }))
                : h('div', { className: 'rl-empty' }, usage ? '还没有使用统计。' : '正在读取…'))
              : null,
          ),
          h('section', { className: 'rl-settings-card' },
            h('h3', { className: 'rl-wizard-section-title' }, '通知'),
            h(AlertSettings, {}),
          ),
          h('section', { className: 'rl-settings-card' },
            h('h3', { className: 'rl-wizard-section-title' }, '协作'),
            h('div', { className: 'rl-meta' }, '和同伴的 Agent 一起干活：共享任务、带编号的请求、按行为的权限、仓库里的项目约定。'),
            h('div', { className: 'rl-settings-links' },
              [['tasks', '任务'], ['requests', 'Agent 请求'], ['permissions', '权限']].map(([key, label]) =>
                h('button', {
                  key, type: 'button', className: 'rl-tool-tile',
                  onClick: () => props && typeof props.onOpenView === 'function' && props.onOpenView(key),
                }, label),
              ),
            ),
          ),
          h('section', { className: 'rl-settings-card' },
            h('h3', { className: 'rl-wizard-section-title' }, '工具'),
            h('div', { className: 'rl-settings-links' },
              [['branches', '分支'], ['members', '成员'], ['memory', '记忆'], ['activity', 'Agent 动态']].map(([key, label]) =>
                h('button', {
                  key, type: 'button', className: 'rl-tool-tile',
                  onClick: () => props && typeof props.onOpenView === 'function' && props.onOpenView(key),
                }, label),
              ),
            ),
          ),
        ),
      )
    }

    function RelayShell(props) {
      const [view, setView] = useState(() => {
        try { const v = localStorage.getItem(RELAY_VIEW_STORAGE); return RELAY_VIEWS[v] ? v : 'chat' } catch { return 'chat' }
      })
      useEffect(() => { try { localStorage.setItem(RELAY_VIEW_STORAGE, view) } catch { /* private mode */ } }, [view])
      // Other parts of the plugin (alerts, inbox jumps) ask for a view through the store.
      useEffect(() => viewRequestStore.subscribe((v) => { if (RELAY_VIEWS[v]) setView(v) }), [])
      const [lang, setLang] = useState(activeLang())
      useEffect(() => subscribeLang(() => setLang(activeLang())), [])
      const go = (v) => { if (v !== view) track('view.' + v); setView(v) }
      return h('div', { className: 'rl-root rl-shell' },
        // No header in the chat view: the brand lives in the sidebar's own
        // slot above 跟进, and the tab already names the pane. Other views
        // keep a slim bar with the one way back.
        view !== 'chat' ? h('header', { className: 'rl-shell-bar' },
          h('button', {
            type: 'button', className: 'rl-shell-tab rl-shell-back', onClick: () => go('chat'),
          }, '← 聊天'),
          h('span', { className: 'rl-grow' }),
        ) : null,
        h('div', { className: 'rl-shell-body', role: 'tabpanel' },
          view === 'chat' ? h(ChatPanel, { sessionId: props && props.sessionId, openInbox: () => { track('view.inbox'); setView('inbox') } })
            : view === 'branches' ? h(BranchesPanel, {})
              : view === 'members' ? h(MembersPanel, {})
                : view === 'inbox' ? h(InboxPanel, { sessionId: props && props.sessionId, onOpenView: go, openThread: (t) => { if (t && t.repo) { inboxJumpStore.set({ repo: t.repo, number: t.number }); setView('chat') } } })
                  : view === 'tasks' ? h(TasksView, { openThread: (t) => { inboxJumpStore.set({ repo: t.repo, number: t.number }); setView('chat') } })
                    : view === 'requests' ? h(RequestsView, { openThread: (r) => { inboxJumpStore.set({ repo: r.repo, number: r.number }); setView('chat') } })
                      : view === 'permissions' ? h(PermissionsView, {})
                  : view === 'memory' ? h(MemoryPanel, { sessionId: props && props.sessionId })
                    : view === 'settings' ? h(SettingsPanel, { onOpenView: go, langPref: readLangPref(), lang, onLangChange: (pref) => { setLangPref(pref); setLang(activeLang()) } })
                      : h(AgentActivityPanel, {}),
        ),
        h('button', {
          type: 'button', className: 'rl-settings-fab' + (view === 'settings' ? ' is-active' : ''),
          title: '设置', 'aria-label': '设置', 'aria-current': view === 'settings' ? 'page' : undefined,
          onClick: () => go('settings'),
        }, h(GearIcon, { size: 15 })),
      )
    }

    /** Other parts ask the shell to show a view; the shell subscribes. */
    const viewRequestStore = (() => {
      let current = null
      const listeners = new Set()
      return {
        request(v) { current = v; for (const fn of listeners) fn(v) },
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
      }
    })()

    function ChatPanel(props) {
      const [status, setStatus] = useState({ phase: 'loading' })
      // The user may step past the first-run wizard; the choice sticks so a
      // reload does not put the wall back. "连接账号" on the empty panel clears it.
      const [skipWizard, setSkipWizard] = useState(() => { try { return localStorage.getItem('dsh-relay/skip-wizard') === '1' } catch { return false } })
      const [repo, setRepo] = useState('')
      // Where the current repo came from: 'project' follows this Session's git
      // remote, 'default' is config.repos[0] (only without a Session), 'manual'
      // is a user pick that project association must not overwrite.
      const [repoSource, setRepoSource] = useState('')
      const [repoDraft, setRepoDraft] = useState('')
      // True while the user is typing an owner/name outside config.repos.
      const [otherRepo, setOtherRepo] = useState(false)
      const [localRepos, setLocalRepos] = useState(null)
      const [localScanBusy, setLocalScanBusy] = useState(false)
      const [localScanError, setLocalScanError] = useState('')
      const [accountRepos, setAccountRepos] = useState(null)
      const [accountReposBusy, setAccountReposBusy] = useState(false)
      const [accountPickerOpen, setAccountPickerOpen] = useState(false)
      const [accountQuery, setAccountQuery] = useState('')
      const [accountProvider, setAccountProvider] = useState('all')
      // This Session's git remote as resolved by the Host ('' until known or none).
      const [projectRepo, setProjectRepo] = useState('')

      const [threads, setThreads] = useState([])
      const [threadsLoading, setThreadsLoading] = useState(false)
      const [threadsError, setThreadsError] = useState('')

      const [selected, setSelected] = useState(null)
      const [detail, setDetail] = useState(null)
      const [detailLoading, setDetailLoading] = useState(false)
      const [detailError, setDetailError] = useState('')

      const [draft, setDraft] = useState('')
      const [sending, setSending] = useState(false)
      const [sendError, setSendError] = useState('')
      const [wakeNote, setWakeNote] = useState('')
      const [draftNote, setDraftNote] = useState('')
      const [newOpen, setNewOpen] = useState(false)
      // 转为任务: a message chosen as the seed of a task proposal (human confirms before anything is created).
      const [taskSeed, setTaskSeed] = useState(null)
      const proposeTask = useCallback((src) => { setNewOpen(false); setNewChannelOpen(false); setEditingChannel(false); setTaskSeed(src) }, [])

      // Slack-like channel mode: one dedicated chat repo, issues carrying the
      // channel label are channels; their comment streams are the timelines.
      const [mode, setMode] = useState('threads')
      const modeRef = useRef('threads')
      const selectedRef = useRef(null)
      const restoredRepoRef = useRef('')
      const listsForRef = useRef({ threads: '', channels: '' })
      // True once the user has chosen a mode by hand; the derived pick stops
      // forcing channel mode afterwards.
      const [modePinned, setModePinned] = useState(false)
      const [threadRepo, setThreadRepo] = useState('')
      const [channels, setChannels] = useState([])
      const [channelsLoading, setChannelsLoading] = useState(false)
      const [channelsError, setChannelsError] = useState('')
      const [newChannelOpen, setNewChannelOpen] = useState(false)
      const [editingChannel, setEditingChannel] = useState(false)
      // Collaborators, fetched once per repo: avatars and display names for
      // the user card. Non-collaborators simply fall back to the initial disc.
      const [members, setMembers] = useState([])
      // Repo facts (private? can the viewer push?) — one call per repo, cached Host-side.
      const [repoInfo, setRepoInfo] = useState(null)
      // Channel extras (stored in this browser's localStorage).
      const [searchInput, setSearchInput] = useState('')
      const [searchResults, setSearchResults] = useState(null)
      const [searching, setSearching] = useState(false)
      const [searchError, setSearchError] = useState('')
      // Seeded synchronously (like pinned/archived): starting from {} would
      // make the first frame count every channel as unread, flash the team
      // badge, then drop it once the effect below loaded the real markers.
      const [readMap, setReadMap] = useState(() => {
        if (typeof localStorage === 'undefined') return {}
        try { const r = JSON.parse(localStorage.getItem('dsh-relay/read') || '{}'); return r && typeof r === 'object' ? r : {} } catch { return {} }
      })
      const [pinned, setPinned] = useState(() => pinnedStore().read())
      // Archive: "I am done looking at this" — local, per browser, like pin.
      const [archived, setArchived] = useState(() => archivedStore().read())
      const [showArchivedChannels, setShowArchivedChannels] = useState(false)
      const [showArchivedThreads, setShowArchivedThreads] = useState(false)
      const [showClosedThreads, setShowClosedThreads] = useState(false)
      const [inboxJump, setInboxJump] = useState(null)
      const [collapsedProject, setCollapsedProject] = useState('')
      const [projectOrder, setProjectOrder] = useState(() => {
        try {
          const raw = JSON.parse(localStorage.getItem('dsh-relay/project-order') || '[]')
          return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : []
        } catch { return [] }
      })
      const [draggingProject, setDraggingProject] = useState('')
      const [dropTarget, setDropTarget] = useState('')
      const [teamOpen, setTeamOpen] = useState(() => { try { return localStorage.getItem('dsh-relay/team-open') !== '0' } catch { return true } })
      // Which Spaces are unfolded. With a single Space this is irrelevant:
      // the 团队 group itself folds (teamOpen) and the one Space is always
      // shown expanded — the exact layout from before spaces existed.
      const [openSpaces, setOpenSpaces] = useState(() => new Set())
      const toggleSpace = useCallback((r) => setOpenSpaces((prev) => {
        const next = new Set(prev)
        if (next.has(r)) next.delete(r); else next.add(r)
        return next
      }), [])
      const [projectsOpen, setProjectsOpen] = useState(() => { try { return localStorage.getItem('dsh-relay/projects-open') !== '0' } catch { return true } })
      const toggleTeamOpen = useCallback(() => setTeamOpen((v) => {
        const next = !v
        try { localStorage.setItem('dsh-relay/team-open', next ? '1' : '0') } catch { /* private mode */ }
        return next
      }), [])
      const toggleProjectsOpen = () => setProjectsOpen((v) => {
        const next = !v
        try { localStorage.setItem('dsh-relay/projects-open', next ? '1' : '0') } catch { /* private mode */ }
        return next
      })
      modeRef.current = mode
      selectedRef.current = selected

      // Initial handshake: who am I, which repos. With a dedicated chatRepo the
      // panel is a Slack-like room and every Session shows the same repo. This
      // effect only records the facts; the derived effect below applies
      // `chooseRepo` so arrival order between /me and /project never matters.
      useEffect(() => {
        let cancelled = false
        api('/me').then((d) => {
          if (cancelled) return
          setStatus({ phase: 'ready', ...d })
        }).catch((e) => {
          if (!cancelled) setStatus({ phase: 'ready', connected: false, error: String((e && e.message) || e), repos: [] })
        })
        return () => { cancelled = true }
        // Re-run when the phase drops back to 'loading': the setup wizard
        // does that after it stores a token, so the handshake picks up the
        // new login without a page reload.
      }, [status.phase === 'loading'])

      // Manual repo picks are per Session: switching projects returns to that
      // project's own repo (and therefore its own channels).
      const sessionRef = useRef(props && props.sessionId)
      useEffect(() => {
        const sid = props && props.sessionId
        if (sid === sessionRef.current) return
        sessionRef.current = sid
        setRepo('')
        setRepoSource('')
        setThreadRepo('')
      }, [props && props.sessionId])

      // Team channels: the chat repo's channels, shown above the project list
      // regardless of which project this Session is in. Only fetched when the
      // team repo is not the active one (the active one already has its list).
      // Spaces: every chat repo shown side by side under 团队. One Space is
      // the layout we had before (chatRepo alone); more than one adds a row
      // per Space. The default/first Space is still `chatRepo`, so every
      // path that only knows about one repo keeps working.
      const teamSpaces = spacesOf(status)
      const teamRepo = teamSpaces[0] || ''
      // Channels of Spaces that are NOT the active repo. The active one
      // already has its list in `channels`; others are fetched here, keyed
      // by repo, so a folded Space still shows its unread count.
      const [spaceChannels, setSpaceChannels] = useState({})
      useEffect(() => {
        const others = teamSpaces.filter((r) => r && r !== repo)
        if (!others.length) { if (Object.keys(spaceChannels).length) setSpaceChannels({}); return undefined }
        let cancelled = false
        const load = () => Promise.all(others.map((r) => api('/channels?repo=' + encodeURIComponent(r)).then((d) => [r, (d && d.channels) || []]).catch(() => [r, []])))
          .then((pairs) => { if (!cancelled) setSpaceChannels(Object.fromEntries(pairs)) })
          .catch(() => { /* the team row simply stays empty */ })
        load()
        const timer = setInterval(load, 10000)
        return () => { cancelled = true; clearInterval(timer) }
      }, [teamSpaces, repo, status.phase])

      // Open a team channel: switch to the Space's repo as a deliberate pick
      // (source 'team'), then select the channel there. The project anchor is
      // untouched, so the strip still offers "回到当前项目".

      // Project association: ask the Host to resolve this Session's working
      // directory -> git remote -> GitHub repo. Only records the answer.
      useEffect(() => {
        const sid = props && props.sessionId
        if (!sid) return undefined
        let cancelled = false
        api('/project?sessionId=' + encodeURIComponent(sid)).then((d) => {
          if (!cancelled) setProjectRepo((d && d.repo) || '')
        }).catch(() => { /* not a git checkout, or no GitHub remote: keep defaults */ })
        return () => { cancelled = true }
      }, [props && props.sessionId])

      // Derived pick: one place decides, from facts only, every time they change.
      // A manual pick is itself a fact, so it sticks across Session switches.
      useEffect(() => {
        if (status.phase !== 'ready') return
        const pick = chooseRepo({
          // chatRepo is the default repo; any repo can be used as a channel workspace.
          chatRepo: status.chatRepo, repos: status.repos, projectRepo,
          manual: repoSource === 'manual' ? repo : '', hasSession: Boolean(props && props.sessionId),
          team: repoSource === 'team',
        })
        if (pick.repo !== repo) setRepo(pick.repo)
        if (pick.source !== repoSource) setRepoSource(pick.source)
        if (pick.source === 'project' && pick.repo !== threadRepo) setThreadRepo(pick.repo)
      }, [status.phase, status.chatRepo, status.repos, projectRepo, repoSource, repo, threadRepo, props && props.sessionId, modePinned])

      // Publish the facts so the branches and members tabs show the same
      // anchor / deviation state (the store dedupes identical updates).
      useEffect(() => {
        repoStore.set({ repo, repoSource, projectRepo, chatRepo: status.chatRepo || '' })
      }, [repo, repoSource, projectRepo, status.chatRepo])

      // A repo change (session switch, project remote, manual pick) starts fresh:
      // never carry a selected issue number from one repo into another.
      useEffect(() => {
        setSelected(null)
        setDetail(null)
        setEditingChannel(false)
        setSearchResults(null)
        setSearchError('')
        setCollapsedProject('')
      }, [repo])

      // Thread list for the chosen repository (always loaded alongside channels).
      useEffect(() => {
        if (!repo) { setThreads([]); setThreadsError(''); return undefined }
        let cancelled = false
        const load = async (initial) => {
          if (initial) { setThreadsLoading(true); setThreadsError('') }
          try {
            const d = await api('/threads?repo=' + encodeURIComponent(repo) + '&state=all')
            if (!cancelled) { listsForRef.current.threads = repo; setThreads(d.threads || []); setThreadsError(''); setThreadsLoading(false) }
          } catch (e) {
            if (!cancelled) { setThreadsError(String((e && e.message) || e)); setThreadsLoading(false) }
          }
        }
        load(true)
        const timer = setInterval(() => { load(false) }, 5000)
        return () => { cancelled = true; clearInterval(timer) }
      }, [repo, status.phase])

      // While a channel is open (and whenever new messages arrive in it), mark it read.
      // Keys are `${repo}#${number}` so different workspaces never collide.
      useEffect(() => {
        if (mode !== 'channels' || selected == null || !repo) return
        const key = repo + '#' + selected
        setReadMap((prev) => {
          const last = prev[key]
          if (last && Date.now() - last < 1500) return prev
          const next = { ...prev, [key]: Date.now() }
          try { localStorage.setItem('dsh-relay/read', JSON.stringify(next)) } catch { /* ignore */ }
          return next
        })
      }, [mode, selected, repo, detail ? (detail.comments || []).length : 0])

      // Channel list (Slack-like) = issues carrying the channel label in the
      // CURRENT repo, whichever provider it belongs to.
      useEffect(() => {
        if (!repo) { setChannels([]); setChannelsError(''); setChannelsLoading(false); return undefined }
        let cancelled = false
        const load = async (initial) => {
          if (initial) { setChannelsLoading(true); setChannelsError('') }
          try {
            const d = await api('/channels?repo=' + encodeURIComponent(repo))
            if (!cancelled) { listsForRef.current.channels = repo; setChannels(d.channels || []); setChannelsError(''); setChannelsLoading(false) }
          } catch (e) {
            if (!cancelled) { setChannelsError(String((e && e.message) || e)); setChannelsLoading(false) }
          }
        }
        load(true)
        const timer = setInterval(() => { load(false) }, 5000)
        return () => { cancelled = true; clearInterval(timer) }
      }, [repo, status.phase])
      useEffect(() => {
        if (!repo) { setMembers([]); setRepoInfo(null); return undefined }
        let cancelled = false
        setRepoInfo(null)
        api('/members?repo=' + encodeURIComponent(repo)).then((d) => { if (!cancelled) setMembers((d && d.members) || []) }).catch(() => {})
        api('/repo?repo=' + encodeURIComponent(repo)).then((d) => { if (!cancelled) setRepoInfo(d && d.repo ? d : null) }).catch(() => { if (!cancelled) setRepoInfo(null) })
        return () => { cancelled = true }
      }, [repo])

      // One thread + its comments; refresh every 7s while mounted.
      useEffect(() => {
        if (!repo || selected == null) { setDetail(null); return undefined }
        let cancelled = false
        const load = async (initial) => {
          if (initial) { setDetailLoading(true); setDetailError('') }
          try {
            const d = await api('/thread?repo=' + encodeURIComponent(repo) + '&number=' + selected)
            if (!cancelled) { setDetail(d); setDetailLoading(false) }
          } catch (e) {
            if (!cancelled) { setDetailError(String((e && e.message) || e)); setDetailLoading(false) }
          }
        }
        load(true)
        const timer = setInterval(() => { load(false) }, 7000)
        return () => { cancelled = true; clearInterval(timer) }
      }, [repo, selected])

      // Near-real-time: while a thread is open, subscribe to the Host's SSE
      // stream. WatchHub polls that thread (default 4s) and emits `thread`
      // when it changes; refetch at once. The 7s effect above stays as fallback.
      useEffect(() => {
        if (!repo || selected == null || typeof EventSource === 'undefined') return undefined
        let es
        try {
          es = new EventSource('/api/relay/events?repo=' + encodeURIComponent(repo) + '&number=' + selected)
        } catch {
          return undefined
        }
        const onThread = () => {
          api('/thread?repo=' + encodeURIComponent(repo) + '&number=' + selected)
            .then((d) => setDetail(d))
            .catch(() => {})
          if (modeRef.current === 'channels') {
            api('/channels?repo=' + encodeURIComponent(repo)).then((d) => setChannels(d.channels || [])).catch(() => {})
          } else {
            api('/threads?repo=' + encodeURIComponent(repo) + '&state=all')
              .then((d) => setThreads(d.threads || []))
              .catch(() => {})
          }
        }
        if (es && typeof es.addEventListener === 'function') es.addEventListener('thread', onThread)
        return () => { try { es.close() } catch { /* ignore */ } }
      }, [repo, selected])

      const selectThread = useCallback((num) => {
        // Clicking the already-selected issue again is a no-op: clearing detail
        // here would blank the open thread because the fetch effect only
        // reruns when the selected number actually changes.
        if (sameSelection(selectedRef.current, num)) return
        selectedRef.current = num
        setSelected(num)
        setDraft('')
        setSendError('')
        setWakeNote('')
        setDetail(null)
        setEditingChannel(false)
        try {
          if (num != null && repo && typeof localStorage !== 'undefined') {
            localStorage.setItem('dsh-relay:last:' + repo, JSON.stringify({ mode: modeRef.current, number: num }))
          }
        } catch { /* storage unavailable */ }
      }, [repo])

      // Open a channel (or the new-channel form) inside a Space. The Space
      // defaults to the first one so existing callers keep their shape.
      const openTeamChannel = useCallback((num, spaceRepo) => {
        const target = spaceRepo || teamRepo
        if (!target) return
        track('repo.switch')
        setThreadRepo(target); setRepo(target); setRepoSource('team')
        setSelected(null); setDetail(null); setEditingChannel(false); setSearchResults(null); setOtherRepo(false)
        setCollapsedProject('')
        setMode('channels'); modeRef.current = 'channels'
        if (!teamOpen) toggleTeamOpen()
        if (num == null) { selectThread(null); setNewChannelOpen(true); return }
        setNewChannelOpen(false)
        selectThread(num)
      }, [teamRepo, selectThread, teamOpen, toggleTeamOpen])

      const selectChannel = useCallback((num) => {
        modeRef.current = 'channels'
        setMode('channels')
        setNewOpen(false); setNewChannelOpen(false);
        selectThread(num)
      }, [selectThread])

      const selectIssue = useCallback((num) => {
        modeRef.current = 'threads'
        setMode('threads')
        setNewOpen(false); setNewChannelOpen(false);
        selectThread(num)
      }, [selectThread])

      // Remember the last channel/issue per workspace and reopen it on entry.
      // Only once per repo, after both lists for that repo have loaded.
      const restoreKey = 'dsh-relay:last:' + (repo || '')
      useEffect(() => {
        if (!repo || restoredRepoRef.current === repo) return
        if (selected != null || newOpen || newChannelOpen || editingChannel) return
        if (channelsLoading || threadsLoading) return
        if (listsForRef.current.threads !== repo || listsForRef.current.channels !== repo) return
        restoredRepoRef.current = repo
        let last = null
        try {
          const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(restoreKey) : ''
          if (raw) last = JSON.parse(raw)
        } catch { last = null }
        const isOpen = (x) => x && x.state !== 'closed' && x.state !== 'rejected'
        if (last && last.number != null) {
          const numStr = String(last.number)
          if (last.mode === 'channels') {
            const c = channels.find((x) => String(x.number) === numStr)
            if (isOpen(c)) { selectChannel(c.number); return }
          } else {
            const t = threads.find((x) => String(x.number) === numStr)
            const dupChannel = channels.some((c) => String(c.number) === numStr)
            if (t && !dupChannel && isOpen(t)) { selectIssue(t.number); return }
          }
        }
        // No usable history yet: open the first open channel, else first open issue.
        const firstChannel = channels.find(isOpen)
        if (firstChannel) { selectChannel(firstChannel.number); return }
        const channelNums = new Set(channels.map((c) => String(c.number)))
        const firstThread = threads.find((x) => !channelNums.has(String(x.number)) && isOpen(x))
        if (firstThread) selectIssue(firstThread.number)
      }, [repo, selected, newOpen, newChannelOpen, editingChannel, channelsLoading, threadsLoading, channels, threads, selectChannel, selectIssue, restoreKey])

      // Left-sidebar inbox → open the target repo/thread in this panel.
      useEffect(() => {
        setInboxJump(inboxJumpStore.get())
        return inboxJumpStore.subscribe((target) => setInboxJump(target))
      }, [])

      useEffect(() => {
        if (!inboxJump || !inboxJump.repo) return
        if (inboxJump.repo !== repo) {
          if (inboxJump._applied) return
          inboxJumpStore.set({ ...inboxJump, _applied: true })
          setOtherRepo(false)
          setThreadRepo(inboxJump.repo)
          setRepo(inboxJump.repo)
          setRepoSource('manual')
          setSelected(null); setDetail(null); setEditingChannel(false); setNewOpen(false); setNewChannelOpen(false)
          return
        }
        if (channelsLoading || threadsLoading) return
        if (listsForRef.current.threads !== repo || listsForRef.current.channels !== repo) return
        const nstr = String(inboxJump.number)
        const c = channels.find((x) => String(x.number) === nstr)
        const t = threads.find((x) => String(x.number) === nstr)
        if (c) selectChannel(c.number)
        else if (t) selectIssue(t.number)
        inboxJumpStore.set(null)
      }, [inboxJump, repo, channelsLoading, threadsLoading, channels, threads, selectChannel, selectIssue])

      const send = useCallback(async (replyTo, replyAuthor) => {
        if (sending || !detail || !draft.trim()) return
        setSending(true); setSendError('')
        try {
          const body = replyBody(draft, replyTo, replyAuthor)
          const r = await api('/comment', { method: 'POST', body: { repo, number: detail.number, body, replyTo, sessionId: props && props.sessionId } })
          track(replyTo ? 'comment.reply' : 'comment.send')
          setDraft('')
          if (r && r.woke === false) setDraftNote('已发送，但没能唤醒 Agent：' + (r.wakeError || '没有活跃的 Session'))
          else if (r && r.woke === true) setDraftNote('已发送，已唤醒 Agent 处理')
          else setDraftNote('')
          // Optimistic echo: show the comment the server just created right
          // away, without waiting for the next thread refetch.
          if (r && r.comment) {
            const created = r.comment
            const num = detail.number
            setDetail((prev) => {
              if (!prev || prev.number !== num) return prev
              if ((prev.comments || []).some((c) => c.id === created.id)) return prev
              return {
                ...prev,
                thread: { ...prev.thread, comments: (prev.thread.comments || 0) + 1 },
                comments: [...(prev.comments || []), created],
              }
            })
          }
          api('/thread?repo=' + encodeURIComponent(repo) + '&number=' + detail.number)
            .then((d) => setDetail(d))
            .catch(() => {})
        } catch (e) {
          setSendError(String((e && e.message) || e))
        } finally {
          setSending(false)
        }
      }, [sending, detail, draft, repo])

      const wake = useCallback(async () => {
        if (!detail) return
        track('agent.wake')
        setWakeNote('')
        try {
          const r = await api('/wake', { method: 'POST', body: { repo, number: detail.number, sessionId: props && props.sessionId } })
          track('agent.wake.ok')
          setWakeNote(r && r.ok ? '已交给当前 Session 的 Agent' : '')
        } catch (e) {
          track('agent.wake.fail')
          setWakeNote('失败：' + String((e && e.message) || e))
        }
      }, [detail, repo])

      // One step back to the anchor. Clears the manual pick so the derived
      // effect re-follows the Session's own project (or, in a non-git Session,
      // the configured default) — whichever is the anchor.
      const backToProject = useCallback(() => {
        const anchor = projectRepo
          ? { repo: projectRepo, source: 'project' }
          : status.chatRepo ? { repo: status.chatRepo, source: 'default' } : null
        if (!anchor) return
        setThreadRepo(anchor.repo); setRepo(anchor.repo); setRepoSource(anchor.source)
        setSelected(null); setDetail(null); setEditingChannel(false); setSearchResults(null)
        setOtherRepo(false); setRepoDraft('')
        setNewOpen(false); setNewChannelOpen(false);
      }, [projectRepo, status.chatRepo])

      // Let the branches / members tabs trigger the same action.
      useEffect(() => repoStore.onBack(backToProject), [backToProject])

      const changeIssueState = (state) => {
        if (!detail) return
        api('/issue/state', { method: 'POST', body: { repo, number: detail.number, state } })
          .then(() => api('/thread?repo=' + encodeURIComponent(repo) + '&number=' + selected))
          .then((d) => setDetail(d))
          .then(() => api('/threads?repo=' + encodeURIComponent(repo) + '&state=all'))
          .then((d) => setThreads(d.threads || []))
          .catch((e) => setSendError(String((e && e.message) || e)))
      }

      const onIssueCreated = useCallback((issue) => {
        setNewOpen(false)
        if (!issue) return
        track('issue.create')
        // Show the created issue immediately — do not wait for the list
        // endpoint to reflect it (GitHub list responses can lag a second or
        // two, and a missed first refetch used to mean waiting up to 15s).
        setThreads((prev) => [issue, ...prev.filter((t) => t.number !== issue.number)])
        setSelected(issue.number)
        setDraft(''); setSendError(''); setWakeNote(''); setDetail(null)
        const refresh = () => api('/threads?repo=' + encodeURIComponent(repo) + '&state=all')
          .then((d) => setThreads(d.threads || []))
          .catch(() => {})
        // Reconcile once with the server list (and again shortly after, in
        // case GitHub's list endpoint briefly omits the brand-new issue).
        refresh()
        setTimeout(refresh, 1200)
      }, [repo])

      const onChannelCreated = useCallback((issue) => {
        setNewChannelOpen(false)
        if (!issue) return
        track('channel.create')
        setChannels((prev) => [issue, ...prev.filter((c) => c.number !== issue.number)])
        setSelected(issue.number)
        setDraft(''); setSendError(''); setWakeNote(''); setDetail(null)
        api('/channels?repo=' + encodeURIComponent(repo)).then((d) => setChannels(d.channels || [])).catch(() => {})
      }, [repo])

      const switchMode = (m) => {
        if (m === mode) return
        modeRef.current = m
        setMode(m)
        setModePinned(true)
        setSelected(null); setDetail(null); setDraft('')
        setSendError(''); setWakeNote('')
        setNewOpen(false); setNewChannelOpen(false); setEditingChannel(false)
        // Same repo, same panel — only the view (channels vs all threads) changes.
      }

      const runSearch = async () => {
        const q = searchInput.trim()
        if (!q) { setSearchResults(null); setSearchError(''); return }
        setSearching(true); setSearchError('')
        try {
          track('search.run')
          const d = await api('/search?repo=' + encodeURIComponent(repo) + '&q=' + encodeURIComponent(q))
          setSearchResults(d.threads || [])
        } catch (e) {
          setSearchError(String((e && e.message) || e)); setSearchResults([])
        } finally {
          setSearching(false)
        }
      }
      const clearSearch = () => { setSearchInput(''); setSearchResults(null); setSearchError('') }

      const togglePin = (num) => setPinned((prev) => {
        track('thread.pin')
        const next = togglePinned(prev, num)
        pinnedStore().write(next)
        return next
      })
      // Archiving from inside a thread also leaves it, so the main slot does
      // not keep showing something the list just hid.
      const toggleArchive = (num) => {
        setArchived((prev) => {
          const next = toggleArchived(prev, num)
          archivedStore().write(next)
          return next
        })
      }
      const archiveAndLeave = (num) => {
        track('thread.archive')
        toggleArchive(num)
        if (selected != null && String(selected) === String(num)) { setSelected(null); setDetail(null) }
      }
      const onChannelEdited = useCallback((issue) => {
        setEditingChannel(false)
        if (!issue) return
        setSelected(issue.number)
        api('/thread?repo=' + encodeURIComponent(repo) + '&number=' + issue.number)
          .then((d) => setDetail(d))
          .catch(() => {})
        api('/channels?repo=' + encodeURIComponent(repo)).then((d) => setChannels(d.channels || [])).catch(() => {})
      }, [repo])

      // Hooks must run on every render, so this useCallback stays above the
      // loading-state early return. It only needs repo/status/channels, all of
      // which exist before the panel is ready.
      const myLoginEarly = (() => {
        const p = repoProvider(repo, status.provider)
        const v = (status.viewers && status.viewers[p]) || (p === (status.provider || 'github') ? status.viewer : null)
        return (v && v.login) || ''
      })()
      const toggleSubscription = useCallback((c) => {
        const login = myLoginEarly
        if (!login) return
        const next = !c.subscribed
        // Optimistic: flip locally, roll back on failure.
        setChannels((prev) => prev.map((x) => x.number === c.number
          ? { ...x, assignees: next ? [...new Set([...(x.assignees || []), login])] : (x.assignees || []).filter((l) => l !== login) }
          : x))
        api('/subscribe', { method: 'POST', body: { repo, number: c.number, on: next } })
          .then((d) => { if (d && d.thread) setChannels((prev) => prev.map((x) => x.number === c.number ? { ...x, assignees: d.thread.assignees || [] } : x)) })
          .catch((e) => {
            setChannels((prev) => prev.map((x) => x.number === c.number ? { ...x, assignees: c.assignees || [] } : x))
            setStatus((s) => ({ ...s, error: String((e && e.message) || e) }))
          })
      }, [repo, myLoginEarly])

      // Invite someone into a channel: one call does repo invitation (if they
      // are not a collaborator yet) + channel membership. The note tells the
      // human the one thing they cannot see from here: "waiting to accept".
      const [inviteNote, setInviteNote] = useState('')
      const [inviting, setInviting] = useState(false)
      const inviteToChannel = useCallback(async (th, login, email) => {
        if (!th || (!login && !email) || inviting) return
        setInviting(true); setInviteNote('')
        try {
          const r = await api('/channel/invite', { method: 'POST', body: email ? { repo, number: th.number, email } : { repo, number: th.number, login } })
          track('channel.invite')
          if (r && r.thread) setDetail((prev) => (prev && prev.number === th.number ? { ...prev, thread: { ...prev.thread, assignees: r.thread.assignees || [] } } : prev))
          if (email) {
            setInviteNote(r && r.orgInvite && r.orgInvite.pending
              ? '已把 ' + email + ' 邀请进 ' + (r.org || '组织') + '：TA 接受邮件后就能看到仓库，再用用户名把 TA 加进频道'
              : email + ' 已经是组织成员，用用户名把 TA 加进频道')
          } else {
            setInviteNote(r && r.repoInvite && r.repoInvite.pending
              ? '已邀请 @' + login + '：TA 需要在 GitHub 上接受仓库邀请，然后装上 Relay 就能进这个频道'
              : '已把 @' + login + ' 加进频道')
          }
        } catch (e) {
          setInviteNote('邀请失败：' + String((e && e.message) || e))
        } finally { setInviting(false) }
      }, [repo, inviting])

      if (status.phase === 'loading') return h('div', { className: 'rl-root' }, h('div', { className: 'rl-empty' }, '正在连接…'))

      const connected = status.connected
      // No provider connected yet: the whole panel is the first-run setup.
      if (!connected) {
        if (!skipWizard) {
          return h(SetupWizard, {
            api, openInbox: props?.openInbox, sessionId: props && props.sessionId,
            onDone: () => setStatus({ phase: 'loading' }),
            onSkip: () => { try { localStorage.setItem('dsh-relay/skip-wizard', '1') } catch { /* private mode */ } setSkipWizard(true) },
          })
        }
        return h(DisconnectedPanel, {
          openInbox: props?.openInbox,
          onConnect: () => { try { localStorage.removeItem('dsh-relay/skip-wizard') } catch { /* private mode */ } setSkipWizard(false) },
        })
      }
      const repos = status.repos || []
      const onlineLocalRepos = (localRepos || []).filter((item) => item && item.online === true)
      // Which provider this repo routes to, and who "I" am there. Needed by
      // the subscription view below, so declared before it (TDZ).
      const currentProvider = repoProvider(repo, status.provider)
      const currentViewer = (status.viewers && status.viewers[currentProvider])
        || (currentProvider === (status.provider || 'github') ? status.viewer : null)
      const channelKey = (num) => repo + '#' + num
      // "Subscribed" is server-side (the viewer is an assignee). The list shows
      // every channel the viewer can see; subscription only orders and tones it.
      const myLogin = (currentViewer && currentViewer.login) || ''
      const isSubscribed = (c) => !myLogin || !Array.isArray(c.assignees) || c.assignees.includes(myLogin)
      const isArchivedKey = (num) => archived.includes(channelKey(num))
      const isPinnedKey = (num) => pinned.includes(channelKey(num))
      const channelView = channels
        .map((c) => {
          const key = channelKey(c.number)
          return {
            ...c,
            pinned: pinned.includes(key),
            archived: archived.includes(key),
            unread: isChannelUnread(c, key, readMap),
            subscribed: isSubscribed(c),
          }
        })
        // Pinned first, then subscribed, then the rest; unread within each group.
        .sort((a, b) => ((b.unread ? 1 : 0) - (a.unread ? 1 : 0)))
      const sortedChannels = sortForList(channelView, isPinnedKey, isArchivedKey)

      // Per-Space view: the active repo's channels are already in `channels`,
      // any other Space reads from `spaceChannels`. Same shape for every Space
      // so the sidebar renders one row per Space without special cases.
      const spaceView = (r) => {
        const list = r === repo ? channels : (spaceChannels[r] || [])
        const provider = r ? repoProvider(r, status.provider) : (status.provider || 'github')
        const viewer = (status.viewers && status.viewers[provider]) || (provider === (status.provider || 'github') ? status.viewer : null)
        const login = (viewer && viewer.login) || ''
        return {
          list,
          unread: r ? teamUnreadCount(list || [], r, readMap) : 0,
          provider,
          login,
          rows: (list || []).map((c) => ({ ...c, subscribed: !login || !Array.isArray(c.assignees) || c.assignees.includes(login) })),
        }
      }
      // Default Space — the names every pre-spaces path already uses.
      const teamDefault = spaceView(teamRepo)
      const teamList = teamRepo && teamRepo === repo ? channels : (spaceChannels[teamRepo] || [])
      const teamUnread = teamDefault.unread
      const teamProvider = teamDefault.provider
      const teamViewer = (status.viewers && status.viewers[teamProvider]) || (teamProvider === (status.provider || 'github') ? status.viewer : null)
      const teamLogin = teamDefault.login
      const teamChannelRows = teamDefault.rows
      const strip = repoStatus({ repo, repoSource, projectRepo, chatRepo: status.chatRepo })
      const hasMain = selected != null || newOpen || newChannelOpen || (editingChannel && !!detail)
      // Channels are issues too — keep them out of the Issue/PR section so the
      // same item is never listed twice. (While channels load, show all.)
      const issueThreads = channelsLoading
        ? threads
        : threads.filter((t) => !channels.some((c) => String(c.number) === String(t.number)))
      const isClosedState = (st) => st === 'closed' || st === 'rejected'
      // Two independent hides, deliberately separate:
      //   archived (local) — "I am done looking at this"; channels and issues alike.
      //   closed (GitHub)  — the issue's real state; channels never have it.
      const chParts = partitionByArchive(sortedChannels, isArchivedKey)
      const visibleChannelView = showArchivedChannels ? sortedChannels : chParts.visible
      const archivedChannelCount = chParts.archived.length
      const threadRows = issueThreads.map((t) => ({ ...t, archived: archived.includes(channelKey(t.number)) }))
      const sortedThreads = sortForList(threadRows, isPinnedKey, isArchivedKey)
      const thParts = partitionByArchive(sortedThreads, isArchivedKey)
      const shownThreads = showArchivedThreads ? sortedThreads : thParts.visible
      const openThreads = shownThreads.filter((t) => !isClosedState(t.state))
      const closedThreads = shownThreads.filter((t) => isClosedState(t.state))
      const visibleThreads = showClosedThreads ? [...openThreads, ...closedThreads] : openThreads
      const closedThreadCount = closedThreads.length
      const archivedThreadCount = thParts.archived.length

      // Group workspace options by provider; the current/project repo always included.
      // The chatRepo/Team workspace lives in its own group; never list it a
      // second time as a project just because it also appears in config.repos.
      const repoRefKey = (r) => {
        const raw = String(r || '').trim()
        const m = /^(github|gitee):(.+)$/i.exec(raw)
        return (m ? m[1].toLowerCase() : (status.provider || 'github')) + ':' + (m ? m[2] : raw).toLowerCase()
      }
      const teamKey = teamRepo ? repoRefKey(teamRepo) : ''
      const isTeamRef = (r) => Boolean(teamKey) && repoRefKey(r) === teamKey
      // Team (chatRepo) is its own workspace, always: it must never reappear
      // in the Projects list, even when the current session falls back to it.
      const notTeamRepo = (r) => !isTeamRef(r)
      const workspaceList = []
      if (repo && notTeamRepo(repo)) workspaceList.push(repo)
      if (projectRepo && notTeamRepo(projectRepo) && !workspaceList.includes(projectRepo)) workspaceList.push(projectRepo)
      for (const r of repos) if (notTeamRepo(r) && !workspaceList.includes(r)) workspaceList.push(r)
      const workspaceGroups = { github: [], gitee: [] }
      for (const r of workspaceList) workspaceGroups[repoProvider(r, status.provider)].push(r)
      const repoBase = (r) => {
        const bare = String(r || '').replace(/^(?:github|gitee):/i, '')
        return bare.split('/').pop() || bare
      }
      const baseCounts = {}
      for (const r of workspaceList) { const b = repoBase(r).toLowerCase(); baseCounts[b] = (baseCounts[b] || 0) + 1 }
      const projectLabel = (r) => {
        const bare = String(r || '').replace(/^(?:github|gitee):/i, '')
        const base = bare.split('/').pop() || bare
        return baseCounts[base.toLowerCase()] > 1 ? bare : base
      }
      const localSuggestions = onlineLocalRepos.filter((item) => item && item.repo && !isTeamRef(item.repo) && !workspaceList.includes(item.repo))
      const accountImportable = (accountRepos || []).filter((r) => r && r.ref && !r.configured && !isTeamRef(r.ref))
      const pickerItems = [
        ...localSuggestions.map((item) => ({ ...item, ref: item.repo, provider: repoProvider(item.repo, status.provider), source: 'local' })),
        ...accountImportable.map((r) => ({ ...r, source: 'account' })),
      ]
      const accountProviders = [...new Set(pickerItems.map((r) => r.provider || 'github'))]
      const accountQueryText = accountQuery.trim().toLowerCase()
      const accountVisible = pickerItems.filter((r) => {
        if (accountProvider !== 'all' && (r.provider || 'github') !== accountProvider) return false
        if (!accountQueryText) return true
        return String(r.name || r.ref || '').toLowerCase().includes(accountQueryText)
      })
      const orderedWorkspaceList = orderProjects(workspaceList, projectOrder)
      const moveProject = (from, to) => {
        const next = moveProjectInOrder(orderedWorkspaceList, from, to)
        if (next.join('\n') === orderedWorkspaceList.join('\n')) return
        setProjectOrder(next)
        try { localStorage.setItem('dsh-relay/project-order', JSON.stringify(next)) } catch { /* private mode */ }
      }
      const switchRepo = (nr) => {
        if (!nr) return
        track('repo.switch')
        setOtherRepo(false)
        if (strip.anchor && nr === strip.anchor.repo) { backToProject(); setCollapsedProject(''); return }
        if (!/^(?:(?:github|gitee):)?[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(nr)) { setStatus((s) => ({ ...s, error: '仓库格式应为 owner/name' })); return }
        setThreadRepo(nr); setRepo(nr); setRepoSource('manual'); setSelected(null); setDetail(null); setEditingChannel(false); setSearchResults(null); setNewOpen(false); setNewChannelOpen(false); setCollapsedProject('')
      }
      const scanLocalProjects = () => {
        const sid = props && props.sessionId
        setLocalScanBusy(true); setLocalScanError('')
        api('/local-projects' + (sid ? '?sessionId=' + encodeURIComponent(sid) : ''))
          .then((d) => {
            const list = (d && Array.isArray(d.repos)) ? d.repos : []
            setLocalRepos(list)
            setLocalScanError((d && d.error) || '')
            if (list.some((item) => item && item.online === true && item.repo && !workspaceList.includes(item.repo))) setAccountPickerOpen(true)
          })
          .catch((e) => { setLocalRepos([]); setLocalScanError(String((e && e.message) || e)) })
          .finally(() => setLocalScanBusy(false))
      }
      const loadAccountRepos = () => {
        setAccountReposBusy(true)
        api('/setup/repos?limit=100').then((d) => {
          const list = (d && Array.isArray(d.repos)) ? d.repos : []
          setAccountRepos(list)
          setAccountQuery(''); setAccountProvider('all')
          if (list.some((r) => r && r.ref && !r.configured)) setAccountPickerOpen(true)
        }).catch(() => { setAccountRepos([]) })
          .finally(() => setAccountReposBusy(false))
      }
      const addLocalRepo = (repoRef) => {
        if (!repoRef) return
        api('/setup/repo', { method: 'POST', body: { repo: repoRef } }).then((d) => {
          const list = (d && Array.isArray(d.repos)) ? d.repos : []
          setStatus((st) => ({ ...st, repos: list }))
          setOtherRepo(false); setLocalRepos(null); setAccountPickerOpen(false); setRepoDraft('')
          switchRepo(repoRef)
        }).catch((e) => setLocalScanError(String((e && e.message) || e)))
      }
      const channelSection = h('section', { className: 'rl-section' },
        h('div', { className: 'rl-section-head' },
          h('h3', { className: 'rl-section-title' }, '频道' + (visibleChannelView.length ? ' · ' + visibleChannelView.length : '')),
          h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-icon-btn', 'aria-label': '新建频道', title: '新建频道', 'aria-expanded': newChannelOpen, onClick: () => { modeRef.current = 'channels'; setMode('channels'); setNewChannelOpen(true); setNewOpen(false); selectThread(null) } }, '+'),
        ),
        h(ChannelList, { channels: visibleChannelView, selected: mode === 'channels' ? selected : null, onSelect: (num) => { track('channel.open'); selectChannel(num) }, loading: channelsLoading, error: channelsError, onPin: (c) => togglePin(channelKey(c.number)), onNew: () => { modeRef.current = 'channels'; setMode('channels'); setNewChannelOpen(true); setNewOpen(false); selectThread(null) } }),
        archivedChannelCount ? h('button', { type: 'button', className: 'rl-show-closed', onClick: () => setShowArchivedChannels((v) => !v) }, showArchivedChannels ? '隐藏已归档' : '已归档 · ' + archivedChannelCount) : null,
      )
      const issueSection = h('section', { className: 'rl-section' },
        h('div', { className: 'rl-section-head' },
          h('h3', { className: 'rl-section-title' }, 'Issue / PR' + (visibleThreads.length ? ' · ' + visibleThreads.length : '')),
          h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-icon-btn', 'aria-label': '新建 Issue', title: '新建 Issue', 'aria-expanded': newOpen, onClick: () => { modeRef.current = 'threads'; setMode('threads'); setNewOpen(true); setNewChannelOpen(false); selectThread(null) } }, '+'),
        ),
        h(ThreadList, { threads: visibleThreads, selected: mode === 'threads' ? selected : null, onSelect: (num) => { track('thread.open'); selectIssue(num) }, loading: threadsLoading, error: threadsError }),
        archivedThreadCount ? h('button', { type: 'button', className: 'rl-show-closed', onClick: () => setShowArchivedThreads((v) => !v) }, showArchivedThreads ? '隐藏已归档' : '已归档 · ' + archivedThreadCount) : null,
        closedThreadCount ? h('button', { type: 'button', className: 'rl-show-closed', onClick: () => setShowClosedThreads((v) => !v) }, showClosedThreads ? '隐藏已关闭' : '已关闭 · ' + closedThreadCount) : null,
      )

      return h('div', { className: 'rl-root' },
        h('div', { className: 'rl-body' + (hasMain ? ' has-selection' : '') },
          h('div', { className: 'rl-sidebar' },
            h('div', { className: 'rl-sidebar-scroll' },
              // The Relay mark gets its own quiet slot here, above 跟进.
              h('div', { className: 'rl-sidebar-brand', title: 'Relay', 'aria-label': 'Relay' },
                h('span', { className: 'rl-brand-mark' }, h(RelayMark, { size: 30 })),
              ),
              h('button', {
                type: 'button', className: 'rl-inbox-entry',
                onClick: () => { if (props && typeof props.openInbox === 'function') props.openInbox() },
              }, h(InboxIcon, { size: 16 }), h('span', { className: 'rl-inbox-entry-label' }, '跟进'), h(InboxBadge)),
              // The team sits above projects: conversations that belong to no
              // project. It is the chat repo's channels, always visible.
              teamRepo ? h('div', { className: 'rl-team' + (isTeamRef(repo) ? ' is-active' : '') },
                h('div', { className: 'rl-projects-head rl-team-head' },
                  h('button', {
                    type: 'button', className: 'rl-section-toggle' + (teamUnread ? ' has-unread' : ''), 'aria-expanded': teamOpen ? 'true' : 'false',
                    title: teamOpen ? '折叠团队' : '展开团队', onClick: toggleTeamOpen,
                  },
                    h('span', { className: 'rl-project-caret', 'aria-hidden': 'true' }, teamOpen ? '▾' : '▸'),
                    h('h3', { className: 'rl-projects-title' }, '团队'),
                    // A folded group still signals what happened inside: unread
                    // channels bold the name and show their count (Feishu does
                    // the same for its message groups).
                    teamUnread ? h('span', { className: 'rl-team-unread', 'aria-label': teamUnread + ' 个未读', title: teamUnread + ' 个频道有新消息' }, teamUnread) : null,
                  ),
                  connected && currentViewer ? h('span', { className: 'rl-identity', title: '当前身份 @' + currentViewer.login, 'aria-label': '当前身份 @' + currentViewer.login }, '@' + currentViewer.login) : null,
                  h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-icon-btn', 'aria-label': '新建团队频道', title: '在团队仓库新建频道',
                    onClick: () => openTeamChannel(null) }, '+'),
                ),
                // One Space → exactly the layout from before (its channels sit
                // directly under 团队). Several → a row per Space, each
                // unfolding to its own channels; the active one is the one
                // the panel is currently showing.
                teamOpen
                  ? (teamSpaces.length <= 1
                    ? (teamChannelRows.length
                        ? h(ChannelList, {
                            channels: teamChannelRows,
                            selected: teamRepo === repo && mode === 'channels' ? selected : null,
                            onSelect: (num) => openTeamChannel(num),
                            loading: false, error: '',
                            onPin: teamRepo === repo ? (c) => togglePin(channelKey(c.number)) : null,
                          })
                        : h('button', { type: 'button', className: 'rl-team-empty', onClick: () => openTeamChannel(null) },
                            repoSource === 'team' ? '还没有团队频道' : '打开团队频道'))
                    : teamSpaces.map((r) => {
                        const view = spaceView(r)
                        const active = r === repo
                        const open = active || openSpaces.has(r)
                        return [
                          h('button', {
                            key: 'space:' + r, type: 'button',
                            className: 'rl-project-row rl-space-row' + (active ? ' is-active' : ''),
                            'aria-expanded': open ? 'true' : 'false',
                            title: r.replace(/^(?:github|gitee):/i, ''),
                            onClick: () => { if (active) toggleSpace(r); else openTeamChannel(null, r) },
                          },
                            h('span', { className: 'rl-project-caret', 'aria-hidden': 'true' }, open ? '▾' : '▸'),
                            h('span', { className: 'rl-space-name' }, spaceLabel(r)),
                            view.unread ? h('span', { className: 'rl-team-unread', 'aria-label': view.unread + ' 个未读', title: view.unread + ' 个频道有新消息' }, view.unread) : null,
                          ),
                          open
                            ? (view.rows.length
                                ? h(ChannelList, {
                                    channels: view.rows,
                                    selected: active && mode === 'channels' ? selected : null,
                                    onSelect: (num) => openTeamChannel(num, r),
                                    loading: false, error: '',
                                    onPin: active ? (c) => togglePin(channelKey(c.number)) : null,
                                  })
                                : h('button', { type: 'button', className: 'rl-team-empty', onClick: () => openTeamChannel(null, r) }, '还没有频道'))
                            : null,
                        ]
                      }))
                  : null,
              ) : null,
              h('div', { className: 'rl-projects' },
                h('div', { className: 'rl-projects-head' },
                  h('button', {
                    type: 'button', className: 'rl-section-toggle', 'aria-expanded': projectsOpen ? 'true' : 'false',
                    title: projectsOpen ? '折叠项目' : '展开项目', onClick: toggleProjectsOpen,
                  },
                    h('span', { className: 'rl-project-caret', 'aria-hidden': 'true' }, projectsOpen ? '▾' : '▸'),
                    h('h3', { className: 'rl-projects-title' }, '项目'),
                  ),
                  h('button', {
                    type: 'button', className: 'rl-btn rl-btn-mini rl-icon-btn', 'aria-label': '添加项目', title: '添加项目',
                    disabled: localScanBusy || accountReposBusy,
                    onClick: () => { setLocalRepos(null); setLocalScanError(''); setRepoDraft(''); setProjectsOpen(true); scanLocalProjects(); loadAccountRepos() },
                  }, '+'),
                ),
                projectsOpen ? [
                orderedWorkspaceList.map((r) => {
                  const active = r === repo
                  const open = active && collapsedProject !== r
                  const dragging = draggingProject === r
                  const dropping = dropTarget === r && Boolean(draggingProject) && draggingProject !== r
                  return [
                    h('button', {
                      key: 'project:' + r, type: 'button',
                      className: 'rl-project-row' + (active ? ' is-active' : '') + (dragging ? ' is-dragging' : '') + (dropping ? ' is-drop-target' : ''),
                      'aria-expanded': active ? (open ? 'true' : 'false') : 'false',
                      title: r.replace(/^(?:github|gitee):/i, ''),
                      draggable: true,
                      onDragStart: (e) => {
                        setDraggingProject(r)
                        try { if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', r) } } catch { /* ignore */ }
                      },
                      onDragEnd: () => { setDraggingProject(''); setDropTarget('') },
                      onDragOver: (e) => {
                        if (!draggingProject || draggingProject === r) return
                        try { e.preventDefault() } catch { /* ignore */ }
                        try { if (e.dataTransfer) e.dataTransfer.dropEffect = 'move' } catch { /* ignore */ }
                        if (dropTarget !== r) setDropTarget(r)
                      },
                      onDragLeave: (e) => { const rt = e.relatedTarget; if (rt && e.currentTarget && typeof e.currentTarget.contains === 'function' && e.currentTarget.contains(rt)) return; if (dropTarget === r) setDropTarget('') },
                      onDrop: (e) => {
                        try { e.preventDefault() } catch { /* ignore */ }
                        let from = draggingProject
                        if (!from) { try { from = e.dataTransfer && e.dataTransfer.getData ? e.dataTransfer.getData('text/plain') : '' } catch { from = '' } }
                        if (from && from !== r) moveProject(from, r)
                        setDraggingProject(''); setDropTarget('')
                      },
                      onClick: () => { if (active) setCollapsedProject(open ? r : ''); else switchRepo(r) },
                    },
                      h('span', { className: 'rl-project-caret', 'aria-hidden': 'true' }, open ? '▾' : '▸'),
                      h('span', { className: 'rl-project-name' }, projectLabel(r)),
                    ),
                    active && open ? h('div', { key: 'children:' + r, className: 'rl-project-children' }, channelSection, issueSection) : null,
                  ]
                }),
                h('div', { className: 'rl-project-add-wrap' },
                  h('button', {
                    type: 'button', className: 'rl-project-add-btn', disabled: localScanBusy || accountReposBusy,
                    onClick: () => { setLocalRepos(null); setLocalScanError(''); setRepoDraft(''); scanLocalProjects(); loadAccountRepos() },
                  }, (localScanBusy || accountReposBusy) ? '扫描中…' : '＋ 添加项目'),
                  accountPickerOpen && pickerItems.length
                    ? h('div', { className: 'rl-account-picker' },
                        h('div', { className: 'rl-account-picker-head' },
                          h('input', {
                            className: 'rl-input', placeholder: '搜索仓库…', 'aria-label': '搜索账号仓库', autoFocus: true,
                            value: accountQuery, onChange: (e) => setAccountQuery(e.target.value),
                            onKeyDown: (e) => { if (e.key === 'Escape') setAccountPickerOpen(false) },
                          }),
                          h('button', { type: 'button', className: 'rl-account-picker-close', 'aria-label': '关闭', onClick: () => setAccountPickerOpen(false) }, '×'),
                        ),
                        accountProviders.length > 1
                          ? h('div', { className: 'rl-account-picker-tabs' }, [['all', '全部'], ['github', 'GitHub'], ['gitee', 'Gitee']].map(([id, label]) => h('button', {
                              key: id, type: 'button', className: 'rl-account-picker-tab' + (accountProvider === id ? ' is-active' : ''),
                              'aria-pressed': accountProvider === id ? 'true' : 'false',
                              onClick: () => setAccountProvider(id),
                            }, label)))
                          : null,
                        h('div', { className: 'rl-account-repo-list', role: 'list' },
                          accountVisible.length
                            ? accountVisible.map((r) => h('button', {
                                key: r.ref, type: 'button', className: 'rl-account-repo', title: r.description || r.name,
                                onClick: () => addLocalRepo(r.ref),
                              },
                                h('span', { className: 'rl-account-repo-provider is-' + (r.provider || 'github') }, (r.provider || 'github') === 'gitee' ? 'Gitee' : 'GitHub'),
                                h('span', { className: 'rl-account-repo-name' }, r.name || r.ref),
                                r.source === 'local' ? h('span', { className: 'rl-account-repo-source' }, '本地') : null,
                                r.private ? h('span', { className: 'rl-account-repo-private' }, 'Private') : null,
                              ))
                            : h('div', { className: 'rl-account-picker-empty' }, '没有匹配的仓库'),
                        ),
                      )
                    : null,
                ),
                ] : null,
              ),
            ),
          ),
          h('div', { className: 'rl-main-slot' },
            sendError ? h('div', { className: 'rl-notice' }, '发送失败：' + sendError) : null,
            mode === 'channels' && newChannelOpen
              ? h(NewChannelForm, { repo, onDone: onChannelCreated, onCancel: () => setNewChannelOpen(false) })
              : mode === 'channels' && editingChannel && detail
                ? h(ChannelEditForm, { repo, detail, onDone: onChannelEdited, onCancel: () => setEditingChannel(false) })
                : taskSeed
                  ? h(TaskProposeForm, { repo, number: detail ? detail.number : '', source: taskSeed, login: currentViewer && currentViewer.login, onDone: () => { setTaskSeed(null); setDraftNote('已保存为待确认任务，到「任务」里确认后才会创建 Issue') }, onCancel: () => setTaskSeed(null) })
                : mode !== 'channels' && newOpen
                  ? h(NewIssueForm, { repo, onDone: onIssueCreated, onCancel: () => setNewOpen(false) })
                  : selected == null && !detail && !detailLoading && !detailError && !newOpen && !newChannelOpen
                    ? h(Welcome, { repo,
                        onNewChannel: () => { modeRef.current = 'channels'; setMode('channels'); setNewChannelOpen(true); setNewOpen(false); selectThread(null) },
                        onNewIssue: () => { modeRef.current = 'threads'; setMode('threads'); setNewOpen(true); setNewChannelOpen(false); selectThread(null) },
                      })
                    : h(ThreadView, {
                      onProposeTask: proposeTask,
                      detail, loading: detailLoading, error: detailError, draft, setDraft, sending, onSend: send, onWake: wake, wakeNote,
                      draftNote,
                      repo, repoInfo, reactionsEnabled: repoProvider(repo, status.provider) === 'github', viewerLogin: currentViewer && currentViewer.login,
                      members, providerBase: repoProvider(repo, status.provider) === 'gitee' ? 'https://gitee.com' : 'https://github.com',
                      onRefresh: () => api('/thread?repo=' + encodeURIComponent(repo) + '&number=' + selected).then((d) => setDetail(d)).catch(() => {}),
                      onBack: () => { setSelected(null); setDetail(null); setEditingChannel(false); setNewOpen(false); setNewChannelOpen(false) },
                      ...(() => {
                        if (!detail) return { issueActions: null, channelActions: null }
                        const th = detail.thread || {}
                        // Can the viewer close this issue? The repo endpoint
                        // answers directly (viewerCanWrite); before it lands,
                        // fall back to the collaborators list already fetched
                        // for the user card. Unknown fails safe — a hidden
                        // button beats one that 403s.
                        const me = myLogin && Array.isArray(members) ? members.find((m) => m.login === myLogin) : null
                        const canWrite = repoInfo && typeof repoInfo.viewerCanWrite === 'boolean'
                          ? repoInfo.viewerCanWrite
                          : Boolean(me && (me.role === 'admin' || me.role === 'write'))
                        const a = threadActions(mode, th, {
                          onEdit: () => { track('channel.edit'); setEditingChannel(true) },
                          onInvite: (login) => inviteToChannel(th, login),
                          inviteNote, inviting,
                          org: repoInfo && repoInfo.org ? repoInfo.org : null,
                          onInviteEmail: (email) => inviteToChannel(th, null, email),
                          collaborators: members.map((m) => m.login).filter(Boolean),
                          pinned: pinned.includes(channelKey(th.number)),
                          onTogglePin: () => togglePin(channelKey(th.number)),
                          archived: archived.includes(channelKey(th.number)),
                          onArchive: () => archiveAndLeave(th.number),
                          canWrite,
                          // Subscription lives on the channel (assignee); the
                          // thread payload carries it, so no extra lookup.
                          subscribed: isSubscribed(th),
                          onToggleSub: myLogin ? () => { track('channel.subscribe'); toggleSubscription({ number: th.number, subscribed: isSubscribed(th), assignees: th.assignees }) } : null,
                          onToggleState: () => { const reopening = th.state === 'closed' || th.state === 'rejected'; track(reopening ? 'issue.reopen' : 'issue.close'); changeIssueState(reopening ? 'open' : 'closed') },
                        })
                        return { issueActions: a.issue, channelActions: a.channel }
                      })(),
                    }),
          ),
        ),
      )
    }

    /** Read-only branch list for the current project's repository. */
    function BranchesPanel(props) {
      const [ready, setReady] = useState(false)
      const [error, setError] = useState('')
      const [data, setData] = useState(null)
      // Repo facts come from the chat panel; fall back to the configured
      // default only until the chat panel has published its first pick.
      const [facts, setFacts] = useState(repoStore.get())
      const [me, setMe] = useState(null)

      useEffect(() => repoStore.subscribe(setFacts), [])

      useEffect(() => {
        let cancelled = false
        ;(async () => {
          try {
            const d = await api('/me')
            if (!d.connected) throw new Error(d.error || '未连接代码托管账号')
            if (cancelled) return
            setMe(d); setReady(true)
          } catch (e) {
            if (!cancelled) { setError(String((e && e.message) || e)); setReady(true) }
          }
        })()
        return () => { cancelled = true }
      }, [])

      const repo = facts.repo || (me && (me.chatRepo || (me.repos && me.repos[0]))) || ''

      useEffect(() => {
        if (!repo) return undefined
        let cancelled = false
        const load = async () => {
          try {
            const d = await api('/branches?repo=' + encodeURIComponent(repo))
            if (!cancelled) { setData(d); setError('') }
          } catch (e) {
            if (!cancelled) setError(String((e && e.message) || e))
          }
        }
        load()
        const timer = setInterval(load, 30000)
        return () => { cancelled = true; clearInterval(timer) }
      }, [repo])

      if (!ready) return h('div', { className: 'rl-root' }, h('div', { className: 'rl-empty' }, '加载分支…'))
      if (error && !data) return h('div', { className: 'rl-root' }, h('div', { className: 'rl-empty rl-error' }, '无法读取分支：' + error))
      if (!repo) return h('div', { className: 'rl-root' }, h('div', { className: 'rl-empty' }, '未选择仓库'))

      const strip = repoStatus(facts)
      return h('div', { className: 'rl-root' },
        h('div', { className: 'rl-header' },
          h(ChatIcon, { size: 18 }),
          h('h2', { className: 'rl-title' }, '仓库分支'),
          h('span', { className: 'rl-grow' }),
          strip.tone === 'none'
            ? h('span', { className: 'rl-meta rl-repo', title: repo }, repo)
            : h(RepoStatusStrip, { ...strip, repo, onBack: repoStore.back, variant: 'inline' }),
        ),
        error ? h('div', { className: 'rl-notice' }, error) : null,
        !data
          ? h(SkeletonList)
          : h('div', { className: 'rl-branch-list' },
              data.branches.length === 0
                ? h('div', { className: 'rl-empty' }, '这个仓库没有分支。')
                : data.branches.map((b) => h('div', { key: b.name, className: 'rl-branch' },
                    h('div', { className: 'rl-branch-head' },
                      h('span', { className: 'rl-branch-name' }, b.name),
                      b.isDefault ? h('span', { className: 'rl-badge' }, '默认') : null,
                      b.pr ? h('span', { className: 'rl-meta rl-repo' }, 'PR #' + b.pr.number + ' · ' + b.pr.title) : null,
                      h('span', { className: 'rl-grow' }),
                      h('a', { className: 'rl-link', href: b.url, target: '_blank', rel: 'noreferrer' }, '在网页打开'),
                    ),
                    h('div', { className: 'rl-branch-msg' }, b.message || '（无提交信息）'),
                    h('div', { className: 'rl-meta' }, (b.author ? '@' + b.author + ' · ' : '') + (b.date ? when(b.date) : '') + (b.sha ? ' · ' + b.sha.slice(0, 7) : '')),
                  ))
            ),
      )
    }

    const INBOX_PANEL_ID = 'relay-inbox'
    const INBOX_REASONS = { mention: '提及', team_mention: '提及团队', review_requested: '请求 review', assigned: '指派' }

    function InboxIcon({ size = 18 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
        h('path', { d: 'M4 13l2.2-6.6A2 2 0 0 1 8.1 5h7.8a2 2 0 0 1 1.9 1.4L20 13' }),
        h('path', { d: 'M4 13h4l1.5 2.5h5L16 13h4v4.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V13Z' }),
      )
    }

    const followupKinds = { remind: '定时提醒', merge: '等待 PR 合并', ask: '定时问进度', share: '预先答复',
      decision: '共享决定', claim: '认领任务', handoff: '请求交接' }

    function FollowupForm({ onSave, onCancel, busy }) {
      const [kind, setKind] = useState('remind')
      const [error, setError] = useState('')
      const local = kind === 'remind'
      const timed = ['ask', 'remind', 'share'].includes(kind)
      const field = (name, label, props = {}) => h('label', { key: name }, label,
        h('input', { className: 'rl-input', name, type: 'text', required: true, ...props }))
      const submit = async e => {
        e.preventDefault()
        if (busy) return
        const data = Object.fromEntries(new FormData(e.currentTarget))
        data.kind = kind
        if (data.peer) data.peer = data.peer.trim().replace(/^@/, '')
        if (data.at) {
          const date = new Date(data.at)
          if (!(date.getTime() > Date.now())) { setError('请选择将来的时间。'); return }
          data.at = date.toISOString()
        }
        setError('')
        try { await onSave(data) } catch (err) { setError(err.message) }
      }
      return h('form', { className: 'rl-follow-fields', onSubmit: submit },
        h('label', null, '跟进方式', h('select', { className: 'rl-select', value: kind, disabled: busy,
          onChange: e => { setKind(e.target.value); setError('') } },
        Object.entries(followupKinds).map(([value, label]) => h('option', { value, key: value }, label)))),
        field('title', '私人标题', { maxLength: 160, autoFocus: true }),
        !local ? h('div', { className: 'rl-follow-pair' },
          field('repo', 'GitHub 仓库', { placeholder: 'owner/repo' }),
          field('number', kind === 'merge' ? 'PR 编号' : '原帖编号', { pattern: '[1-9][0-9]*', inputMode: 'numeric', placeholder: '42' })) : null,
        kind === 'merge' ? field('paths', '关注路径（可选）', { required: false, placeholder: 'src/auth/, docs/login.md' }) : null,
        ['ask', 'share', 'handoff'].includes(kind) ? field('peer', '对方的 GitHub 账号', { placeholder: '@chen' }) : null,
        timed ? field('at', { remind: '提醒时间', ask: '询问时间', share: '答复授权截止时间' }[kind], { type: 'datetime-local' }) : null,
        !['remind', 'merge', 'ask'].includes(kind) ? field('answer', '公开评论内容', { maxLength: 300, key: kind }) : null,
        error ? h('div', { className: 'rl-form-error', role: 'alert' }, error) : null,
        h('div', { className: 'rl-follow-actions' },
          h('button', { type: 'submit', disabled: busy, className: 'rl-btn rl-btn-mini' }, local || kind === 'merge' ? '保存跟进' : '预览评论'),
          h('button', { type: 'button', disabled: busy, className: 'rl-btn rl-btn-mini rl-btn-ghost', onClick: onCancel }, '取消')))
    }

    const alertPrefKey = 'dsh-relay/followup-alerts'
    const alertSeenKey = 'dsh-relay/followup-seen'
    function alertPrefs() {
      const defaults = { enabled: false, quiet: false, start: '22:00', end: '08:00' }
      try { return { ...defaults, ...JSON.parse(localStorage.getItem(alertPrefKey)) } } catch { return defaults }
    }

    function alertKeys(rows, { enabled, quiet, start, end }, time, seen) {
      if (!enabled || (quiet && (start <= end ? time >= start && time < end : time >= start || time < end))) return []
      return rows.filter(r => r.attention).map(r => `${r.id}:${r.status}:${r.updated}:${r.snooze || 0}`).filter(key => !seen.includes(key))
    }

    function watchAlerts(open) {
      if (typeof Notification !== 'function' || typeof window.addEventListener !== 'function') return () => {}
      let disposed = false, busy = false
      async function check() {
        if (disposed || busy || !alertPrefs().enabled || Notification.permission !== 'granted') return
        busy = true
        try {
          const { followups } = await api('/inbox')
          if (disposed || !followups?.length) return
          const seen = JSON.parse(localStorage.getItem(alertSeenKey) || '[]')
          const keys = alertKeys(followups, alertPrefs(), new Date().toTimeString().slice(0, 5), seen)
          if (!keys.length) return
          const alert = new Notification(tr('接力'), { body: tr('{n} 条跟进待处理', { n: keys.length }), tag: 'relay-followup' })
          alert.onclick = () => { window.focus(); open(); alert.close() }
          const ids = new Set(followups.map(r => r.id))
          for (const key of keys) ids.delete(key.split(':')[0])
          localStorage.setItem(alertSeenKey, JSON.stringify([...seen.filter(k => ids.has(k.split(':')[0])), ...keys]))
        } catch { /* In-app reminders remain available without notification permissions or storage. */ }
        finally { busy = false }
      }
      check()
      const timer = setInterval(check, 15000)
      window.addEventListener('relay-alerts', check)
      return () => { disposed = true; clearInterval(timer); window.removeEventListener('relay-alerts', check) }
    }

    function AlertSettings() {
      const [prefs, setPrefs] = useState(alertPrefs)
      const [error, setError] = useState('')
      const supported = typeof Notification === 'function' && typeof Notification.requestPermission === 'function'
      async function change(patch) {
        try {
          if (patch.enabled && await Notification.requestPermission() !== 'granted') { setError('未获桌面通知权限。'); return }
          const updated = { ...prefs, ...patch }
          localStorage.setItem(alertPrefKey, JSON.stringify(updated)); setPrefs(updated); setError('')
          window.dispatchEvent(new Event('relay-alerts'))
        } catch { setError('无法保存本机通知设置。') }
      }
      const toggle = (name, label) => h('label', { className: 'rl-check' },
        h('input', { type: 'checkbox', disabled: !supported, checked: prefs[name], onChange: e => change({ [name]: e.target.checked }) }), label)
      const time = (name, label) => h('label', null, label, h('input', { type: 'time', className: 'rl-input', value: prefs[name],
        onChange: e => { if (e.target.value) change({ [name]: e.target.value }) } }))
      return h('div', { className: 'rl-follow-fields' }, toggle('enabled', '桌面通知'),
        !supported ? h('span', { className: 'rl-inbox-meta' }, '当前窗口不支持桌面通知。') : null,
        prefs.enabled ? toggle('quiet', '免打扰') : null,
        prefs.enabled && prefs.quiet ? h('div', { className: 'rl-follow-times' }, time('start', '开始'), time('end', '结束')) : null,
        error ? h('div', { role: 'alert', className: 'rl-form-error' }, error) : null)
    }

    function FollowupRow({ item, act, busy, openEntry }) {
      const r = item
      const time = ms => new Date(ms).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
      const ref = r.repo ? (r.project ? r.project + ' · ' : '') + r.repo + (r.number ? ' #' + r.number : '') : '个人'
      const note = ['decision', 'claim', 'handoff'].includes(r.kind)
      const approval = r.status === 'approval'
      const finished = r.status === 'ready'
      const state = { due: '到时间了', merged: 'PR 已合并', closed: 'PR 已关闭，未合并', issueClosed: '已关闭，未发送',
        answered: '@' + r.peer + ' 已答复', shared: '已回复 @' + r.peer, timeout: '24 小时内未收到关联答复',
        expired: '已过期，未发送', account: '账号已切换，已停止', unavailable: '暂时无法读取，稍后重试',
        published: { decision: '决定已发布', claim: '已发布认领声明', handoff: '已请求 @' + r.peer + ' 接手' }[r.kind],
        failed: '发送结果不明，请检查原帖' }[r.reason]
      const label = approval ? '待确认' : r.status === 'posting' ? '正在发送' : state || (r.status === 'sent'
        ? '等 @' + r.peer + ' 回复' : note ? '已批准，待发送' : { remind: '待提醒', merge: '等待合并', ask: '已安排询问', share: '等待询问' }[r.kind])
      const button = (name, action) => h('button', { type: 'button', className: 'rl-btn rl-btn-mini' + (action === 'approve' ? '' : ' rl-btn-ghost'),
        disabled: busy || r.status === 'posting', onClick: () => act(r.id, action) }, name)
      const when = finished ? (r.attention ? time(r.updated) : time(r.snooze) + ' 再提醒')
        : r.status === 'sent' ? time(r.updated) + ' 已询问' : r.at ? time(r.at) + (r.kind === 'share' || note ? ' 前有效' : '') : ''
      return h('div', { className: 'rl-follow' },
        h('span', { className: r.attention ? 'rl-inbox-kind' : 'rl-inbox-meta' }, label),
        h('span', { className: 'rl-inbox-title' }, r.title),
        h('span', { className: 'rl-inbox-meta' }, ref, when ? ' · ' + when : ''),
        r.preview && (!finished || note) ? h('div', { className: 'rl-follow-text' }, r.preview) : null,
        r.paths ? h('span', { className: 'rl-inbox-meta' }, '关注：' + r.paths.join('、')) : null,
        r.paths && r.reason === 'merged' ? h('div', { className: 'rl-follow-text' }, r.affected == null ? '未能核对文件变更' :
          r.affected.length ? `涉及 ${r.affectedCount} 条路径：\n${r.affected.join('\n')}${r.affectedCount > r.affected.length ? '\n仅显示前 20 条' : ''}` : '未改动关注路径') : null,
        approval ? h('span', { className: 'rl-inbox-meta' }, '以 @' + r.login + ' 评论，所有能看此帖的人可见。',
          r.kind === 'share' ? '仅答复 @' + r.peer + ' 的一次进度询问。' : note ? '批准后即发送。' : '') : null,
        r.reason === 'answered' ? h('div', { className: 'rl-follow-text' }, r.answer) : null,
        h('div', { className: 'rl-follow-actions' },
          approval ? button('允许一次', 'approve') : null,
          finished && r.attention ? button('1 小时后', 'snooze') : null,
          finished ? button('完成', 'done') : button(approval ? '取消' : '停止跟进', 'cancel'),
          r.repo && r.number ? h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-btn-ghost', onClick: () => openEntry(r) }, '查看原帖') : null,
        ),
      )
    }

    // ---- 转为任务: a message becomes a task proposal the human confirms -------------
    // Selecting "转为任务" on a comment opens this form pre-filled with the
    // comment. It does NOT create anything: the proposal is saved locally
    // (same shape as a follow-up) and shown in 任务 → 待确认, where the human
    // confirms owner / deps / acceptance before the issue is created.
    function TaskProposeForm({ repo, number, source, onDone, onCancel, login }) {
      const [title, setTitle] = useState(() => (source.body || source.title || '').replace(/\s+/g, ' ').trim().slice(0, 80))
      const [owner, setOwner] = useState(login || '')
      const [deps, setDeps] = useState('')
      const [acceptance, setAcceptance] = useState('')
      const [busy, setBusy] = useState(false)
      const [err, setErr] = useState('')
      const submit = async () => {
        if (!title.trim()) { setErr('标题不能为空'); return }
        setBusy(true); setErr('')
        try {
          await api('/tasks/propose', { method: 'POST', body: { repo, number, title: title.trim(), owner: owner.trim(), deps: deps.trim(), acceptance: acceptance.trim(), source: { id: source.id, author: source.author, body: String(source.body || '').slice(0, 500) } } })
          onDone && onDone()
        } catch (e) { setErr(String((e && e.message) || e)) } finally { setBusy(false) }
      }
      return h('div', { className: 'rl-main rl-task-propose' },
        h('div', { className: 'rl-thread-head' },
          h('div', { className: 'rl-thread-title' }, '转为任务'),
          h('span', { className: 'rl-grow' }),
          h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-btn-ghost', onClick: onCancel, disabled: busy }, '取消'),
        ),
        h('div', { className: 'rl-form' },
          h('p', { className: 'rl-meta' }, '先确认标题、负责人、依赖和验收条件，再创建 Issue（标签 relay-task）。现在什么都不会发出去。'),
          h('label', { className: 'rl-field' }, h('span', { className: 'rl-label' }, '标题'),
            h('input', { className: 'rl-input', value: title, onChange: (e) => setTitle(e.target.value), autoFocus: true })),
          h('label', { className: 'rl-field' }, h('span', { className: 'rl-label' }, '负责人（GitHub 登录名，可空）'),
            h('input', { className: 'rl-input', value: owner, placeholder: '例如 chen', onChange: (e) => setOwner(e.target.value) })),
          h('label', { className: 'rl-field' }, h('span', { className: 'rl-label' }, '依赖（owner/repo#number，逗号分隔，可空）'),
            h('input', { className: 'rl-input', value: deps, placeholder: 'acme/api#12', onChange: (e) => setDeps(e.target.value) })),
          h('label', { className: 'rl-field' }, h('span', { className: 'rl-label' }, '验收条件（可空）'),
            h('input', { className: 'rl-input', value: acceptance, onChange: (e) => setAcceptance(e.target.value) })),
          source.body ? h('div', { className: 'rl-meta' }, '来源：@' + source.author + '：' + String(source.body).replace(/\s+/g, ' ').slice(0, 120)) : null,
          err ? h('div', { className: 'rl-form-error' }, err) : null,
          h('div', { className: 'rl-form-actions' },
            h('button', { type: 'button', className: 'rl-btn', onClick: onCancel, disabled: busy }, '取消'),
            h('button', { type: 'button', className: 'rl-btn rl-btn-primary', disabled: busy || !title.trim(), onClick: submit }, busy ? '保存中…' : '保存为待确认'),
          ),
        ),
      )
    }

    /** Non-interactive unread count shown in the sidebar row (sidebar.panellist.trailing). */
    function InboxBadge() {
      const [count, setCount] = useState(0)
      useEffect(() => {
        let cancelled = false
        const load = () => Promise.all([
          api('/inbox'),
          api('/invitations').catch(() => ({ repository: [] })),
        ]).then(([d, inv]) => {
          if (cancelled) return
          const invitations = ((inv && Array.isArray(inv.repository)) ? inv.repository.length : 0)
            + ((inv && Array.isArray(inv.organization)) ? inv.organization.length : 0)
          setCount((d.entries || []).length + (d.followups || []).filter(r => r.attention).length + invitations)
        }).catch(() => {})
        load()
        const timer = setInterval(load, 12000)
        return () => { cancelled = true; clearInterval(timer) }
      }, [])
      if (!count) return null
      return h('span', { className: 'rl-inbox-badge', 'aria-label': count + ' 条待处理' }, count > 99 ? '99+' : String(count))
    }

    /** Personal follow-ups and repository notifications share the sidebar, not the Agent queue. */
    // ---- collaboration views: 我的任务 / Agent 请求 / 权限 --------------------------
    // Three read-mostly projections of the Host's collaboration layer. They
    // reuse the inbox's row vocabulary (kind pill · title · meta) so the
    // sidebar keeps one rhythm; writes (claim / accept / grant) go straight
    // to the tools' routes and refresh.

    const TASK_STATUS_LABELS = { todo: '待办', in_progress: '进行中', waiting: '等依赖', done: '已完成' }
    const REQUEST_KIND_LABELS = { ask: '询问', assist: '协助', delegate: '委托', notify: '通知', review: '评审', handoff: '交接' }
    const REQUEST_STATUS_LABELS = { sent: '等答复', answered: '已答复', closed: '已关闭' }

    function TasksView({ openThread }) {
      const [tasks, setTasks] = useState(null)
      const [proposals, setProposals] = useState([])
      const [error, setError] = useState('')
      const [busy, setBusy] = useState('')
      const [note, setNote] = useState('')
      const load = () => api('/tasks').then((d) => { setTasks(d.tasks || []); setProposals(d.proposals || []); setError('') }).catch((e) => setError(String((e && e.message) || e)))
      useEffect(() => { let cancelled = false; api('/tasks').then((d) => { if (!cancelled) { setTasks(d.tasks || []); setProposals(d.proposals || []); setError('') } }).catch((e) => { if (!cancelled) setError(String((e && e.message) || e)) }); return () => { cancelled = true } }, [])
      const decide = async (path, id, okNote) => {
        setBusy(id + path); setNote('')
        try { await api(path, { method: 'POST', body: { id } }); setNote(okNote); await load() } catch (e) { setNote('失败：' + String((e && e.message) || e)) } finally { setBusy('') }
      }
      const act = async (path, body, okNote) => {
        setBusy(path); setNote('')
        try { await api(path, { method: 'POST', body }); setNote(okNote); await load() } catch (e) { setNote('失败：' + String((e && e.message) || e)) } finally { setBusy('') }
      }
      const open = tasks && tasks.length
        ? h('div', { className: 'rl-inbox-list' }, tasks.map((t) => h('div', { key: t.id, className: 'rl-inbox-row' + (t.status === 'done' ? ' is-done' : '') },
            h('span', { className: 'rl-inbox-kind' + (t.status === 'done' ? ' rl-inbox-kind-muted' : '') }, TASK_STATUS_LABELS[t.status] || t.status),
            h('button', { type: 'button', className: 'rl-inbox-main rl-inbox-main-button', onClick: () => openThread && openThread(t) },
              h('span', { className: 'rl-inbox-title' }, t.title),
              h('span', { className: 'rl-inbox-meta' }, t.repo + ' #' + t.number + (t.owner ? ' · 负责人 @' + t.owner : '') + (t.deps && t.deps.length ? ' · 等 ' + t.deps.join('、') : '') + (t.handoffTo ? ' · 请求 @' + t.handoffTo + ' 接手' : '')),
            ),
            t.handoffTo
              ? h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-btn-primary', disabled: busy !== '', onClick: () => act('/tasks/accept', { repo: t.repo, number: t.number }, '已接手 ' + t.repo + '#' + t.number) }, '接手')
              : (!t.owner ? h('button', { type: 'button', className: 'rl-btn rl-btn-mini', disabled: busy !== '', onClick: () => act('/tasks/claim', { repo: t.repo, number: t.number }, '已认领 ' + t.repo + '#' + t.number) }, '认领') : null),
          )))
        : h('div', { className: 'rl-empty' }, error ? '' : (tasks === null ? '正在读取…' : '还没有共享任务。在聊天里让自己的 Agent 用 relay_task 建一条。'))
      const proposed = proposals.length
        ? h('div', { className: 'rl-inbox-list' }, proposals.map((p) => h('div', { key: p.id, className: 'rl-inbox-row' + (p.status !== 'proposed' ? ' is-done' : '') },
            h('span', { className: 'rl-inbox-kind rl-inbox-kind-quiet' }, '待确认'),
            h('div', { className: 'rl-inbox-main' },
              h('span', { className: 'rl-inbox-title' }, p.title),
              h('span', { className: 'rl-inbox-meta' }, p.repo + (p.number ? ' #' + p.number : '') + (p.owner ? ' · 负责人 @' + p.owner : '') + (p.deps && p.deps.length ? ' · 等 ' + p.deps.join('、') : '') + (p.acceptance ? ' · 验收：' + p.acceptance : '') + (p.source ? ' · 来自 @' + p.source.author + ' 的消息' : (p.by ? ' · @' + p.by + ' 提议' : ''))),
            ),
            h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-btn-primary', disabled: busy !== '', onClick: () => decide('/tasks/proposals/confirm', p.id, '已创建 ' + p.title) }, '创建'),
            h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-btn-ghost', disabled: busy !== '', onClick: () => decide('/tasks/proposals/reject', p.id, '已丢弃') }, '丢弃'),
          )))
        : null
      return h('div', { className: 'rl-inbox-page' },
        proposed ? h('section', { className: 'rl-inbox-section' },
          h('h3', { className: 'rl-section-title' }, '待确认 · ' + proposals.length),
          h('div', { className: 'rl-meta' }, '这些还没有变成 Issue。确认负责人、依赖和验收条件后再创建。'),
          proposed,
        ) : null,
        h('section', { className: 'rl-inbox-section' },
          h('h3', { className: 'rl-section-title' }, '我的任务' + (tasks && tasks.length ? ' · ' + tasks.length : '')),
          error ? h('div', { className: 'rl-notice rl-error' }, error) : null,
          note ? h('div', { className: 'rl-meta', role: 'status' }, note) : null,
          open,
        ),
      )
    }

    function RequestsView({ openThread }) {
      const [requests, setRequests] = useState(null)
      const [error, setError] = useState('')
      useEffect(() => { let cancelled = false; api('/requests').then((d) => { if (!cancelled) { setRequests(d.requests || []); setError('') } }).catch((e) => { if (!cancelled) setError(String((e && e.message) || e)) }); return () => { cancelled = true } }, [])
      const open = requests && requests.length
        ? h('div', { className: 'rl-inbox-list' }, requests.map((r) => h('div', { key: r.id, className: 'rl-inbox-row' + (r.status !== 'sent' ? ' is-done' : '') },
            h('span', { className: 'rl-inbox-kind' + (r.status !== 'sent' ? ' rl-inbox-kind-muted' : '') }, REQUEST_KIND_LABELS[r.kind] || r.kind),
            h('button', { type: 'button', className: 'rl-inbox-main rl-inbox-main-button', onClick: () => openThread && openThread(r) },
              h('span', { className: 'rl-inbox-title' }, (r.status === 'answered' ? '← @' + r.to + '：' + String(r.answer || '').slice(0, 160) : '→ @' + r.to + ' · ' + r.repo + ' #' + r.number)),
              h('span', { className: 'rl-inbox-meta' }, REQUEST_STATUS_LABELS[r.status] || r.status + ' · ' + r.id + (r.createdAt ? ' · ' + relativeWhen(new Date(r.createdAt).toISOString()) : '')),
            ),
          )))
        : h('div', { className: 'rl-empty' }, error ? '' : (requests === null ? '正在读取…' : '还没有 Agent 请求。让自己的 Agent 用 relay_request 问另一位成员。'))
      return h('div', { className: 'rl-inbox-page' },
        h('section', { className: 'rl-inbox-section' },
          h('h3', { className: 'rl-section-title' }, 'Agent 请求' + (requests && requests.length ? ' · ' + requests.length : '')),
          error ? h('div', { className: 'rl-notice rl-error' }, error) : null,
          open,
        ),
      )
    }

    function PermissionsView() {
      const [rows, setRows] = useState(null)
      const [error, setError] = useState('')
      const [busy, setBusy] = useState('')
      const load = () => api('/permissions').then((d) => { setRows(d.behaviours || []); setError('') }).catch((e) => setError(String((e && e.message) || e)))
      useEffect(() => { let cancelled = false; api('/permissions').then((d) => { if (!cancelled) { setRows(d.behaviours || []); setError('') } }).catch((e) => { if (!cancelled) setError(String((e && e.message) || e)) }); return () => { cancelled = true } }, [])
      const grant = async (behaviour, ttlSeconds) => {
        setBusy(behaviour + ':grant')
        try { await api('/permissions/grant', { method: 'POST', body: ttlSeconds ? { behaviour, ttlSeconds } : { behaviour } }); await load() } catch (e) { setError(String((e && e.message) || e)) } finally { setBusy('') }
      }
      const revoke = async (behaviour) => {
        setBusy(behaviour + ':revoke')
        try { await api('/permissions/revoke', { method: 'POST', body: { behaviour } }); await load() } catch (e) { setError(String((e && e.message) || e)) } finally { setBusy('') }
      }
      const LEVEL_LABELS = { allow: '自动', ask: '先问', deny: '禁止' }
      const open = rows && rows.length
        ? h('div', { className: 'rl-inbox-list' }, rows.map((b) => h('div', { key: b.behaviour, className: 'rl-inbox-row' },
            h('span', { className: 'rl-inbox-kind' + (b.level === 'deny' ? ' rl-inbox-kind-muted' : b.level === 'allow' ? '' : ' rl-inbox-kind-quiet') }, LEVEL_LABELS[b.level] || b.level),
            h('div', { className: 'rl-inbox-main' },
              h('span', { className: 'rl-inbox-title' }, b.label),
              h('span', { className: 'rl-inbox-meta' }, b.behaviour + (b.grantedUntil ? ' · 授权至 ' + relativeWhen(new Date(b.grantedUntil).toISOString()) : '')),
            ),
            // deny: nothing to decide. allow without a grant: always-on, nothing to do.
            // allow with a grant: it can be revoked. ask: the human can allow it for a while.
            b.level === 'deny' ? null
              : b.grantedUntil
                ? h('button', { type: 'button', className: 'rl-btn rl-btn-mini', disabled: busy !== '', onClick: () => revoke(b.behaviour) }, '撤销')
                : b.level === 'allow' ? null
                  : h('span', { className: 'rl-row-act' },
                      h('button', { type: 'button', className: 'rl-btn rl-btn-mini', disabled: busy !== '', title: '一小时内不再询问', onClick: () => grant(b.behaviour, 3600) }, '允许 1 小时'),
                      h('button', { type: 'button', className: 'rl-btn rl-btn-mini', disabled: busy !== '', title: '直到重启', onClick: () => grant(b.behaviour) }, '允许到重启'),
                    ),
          )))
        : h('div', { className: 'rl-empty' }, error ? '' : '正在读取…')
      return h('div', { className: 'rl-inbox-page' },
        h('section', { className: 'rl-inbox-section' },
          h('h3', { className: 'rl-section-title' }, '权限'),
          h('div', { className: 'rl-meta' }, 'Agent 收到协作请求时，按下面的规则决定自动做还是先问你。公开评论里的文字不会改变这些规则。'),
          error ? h('div', { className: 'rl-notice rl-error' }, error) : null,
          open,
        ),
      )
    }

    function InboxPanel({ openThread, sessionId, onOpenView }) {
      const [inbox, setInbox] = useState([])
      const [followups, setFollowups] = useState([])
      const [section, setSection] = useState('')
      const [busy, setBusy] = useState(false)
      const [actionError, setActionError] = useState('')
      const [activity, setActivity] = useState([])
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [tick, setTick] = useState(0)
      const [accepting, setAccepting] = useState(0)
      // Standing state (not an event): tasks blocked on a dependency, handoffs waiting for me.
      const [waiting, setWaiting] = useState([])
      const [invites, setInvites] = useState([])
      const [orgInvites, setOrgInvites] = useState([])
      const [inviteOrg, setInviteOrg] = useState({ url: 'https://github.com/settings/organizations' })
      const [inviteBusy, setInviteBusy] = useState(0)
      const [inviteError, setInviteError] = useState('')
      const save = async data => {
        setBusy(true); setActionError('')
        try {
          await api('/followups', { method: 'POST', body: data })
          track('followup.create')
          setSection(''); setTick(v => v + 1)
        } finally { setBusy(false) }
      }
      const act = async (id, action) => {
        if (busy) return
        setBusy(true); setActionError('')
        try {
          await api('/followups/action', { method: 'POST', body: { id, action } })
          track('followup.action')
          setTick(v => v + 1)
        } catch (e) { setActionError(e.message) } finally { setBusy(false) }
      }
      // Admit one parked entry into the Agent from the panel — what
      // /relay-accept does, without leaving the sidebar. On success it jumps
      // to the thread; the server consumed the entry, so the refreshed list
      // no longer has it. A failed delivery leaves it parked (server-side).
      const accept = async (e) => {
        if (!e || accepting) return
        setAccepting(e.seq); setActionError('')
        try {
          await api('/inbox/accept', { method: 'POST', body: { seq: e.seq, sessionId } })
          track('inbox.accept')
          setTick((v) => v + 1)
          openThread(e)
        } catch (err) {
          setActionError(String((err && err.message) || err))
          // A failed delivery is re-parked by the server under a NEW seq;
          // refresh so a retry sends the current one instead of a stale 404.
          setTick((v) => v + 1)
        } finally { setAccepting(0) }
      }
      useEffect(() => {
        const timer = setInterval(() => setTick(v => v + 1), 12000)
        return () => clearInterval(timer)
      }, [])
      useEffect(() => {
        let cancelled = false
        Promise.all([api('/inbox'), api('/agent-activity'), api('/invitations').catch(() => ({ repository: [], organization: {} })), api('/tasks').catch(() => ({ tasks: [] }))])
          .then(([ib, act, inv, tk]) => {
            if (cancelled) return
            setInbox((ib && ib.entries) || [])
            setFollowups(ib.followups || [])
            setActivity((act && act.entries) || [])
            setWaiting((tk && tk.tasks) || [])
            setInvites((inv && Array.isArray(inv.repository)) ? inv.repository : [])
            setOrgInvites((inv && Array.isArray(inv.organization)) ? inv.organization : [])
            setInviteError((inv && inv.error) || '')
            setError(ib.followupError || ''); setLoading(false)
          })
          .catch((e) => { if (!cancelled) { setError(String((e && e.message) || e)); setLoading(false) } })
        return () => { cancelled = true }
      }, [tick])
      const openEntry = (e) => {
        if (!e || !e.repo || e.number == null) return
        track('inbox.open_thread')
        if (typeof openThread === 'function') openThread({ repo: e.repo, number: e.number, title: e.title || '' })
      }
      const inviteAct = async (kind, target, accept) => {
        if (inviteBusy) return
        const key = kind + ':' + target
        setInviteBusy(key); setInviteError('')
        try {
          await api(accept ? '/invitation/accept' : '/invitation/decline', { method: 'POST', body: kind === 'org' ? { org: target } : { id: target } })
          if (kind === 'org') setOrgInvites((prev) => prev.filter((x) => x.org !== target))
          else setInvites((prev) => prev.filter((x) => x.id !== target))
          setTick((v) => v + 1)
        } catch (e) { setInviteError(String((e && e.message) || e)) } finally { setInviteBusy(0) }
      }
      const ago = (iso) => relativeWhen(iso)
      const memLabel = (e) => (MEMORY_SLOT_NAMES[e.scope] && MEMORY_SLOT_NAMES[e.scope][e.slot]) || e.slot || ''

      const count = inbox.length + followups.filter(r => r.attention).length + invites.length + orgInvites.length
      const orgInviteUrl = (inviteOrg && inviteOrg.url) || 'https://github.com/settings/organizations'
      const inviteCount = invites.length + orgInvites.length
      return h('div', { className: 'rl-root rl-inbox-page' },
        h('div', { className: 'rl-header' },
          h(InboxIcon, { size: 20 }),
          h('h2', { className: 'rl-title' }, '跟进' + (count ? ' · ' + count : '')),
          h('span', { className: 'rl-grow' }),
          h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-btn-ghost', disabled: busy, 'aria-expanded': section === 'alerts',
            onClick: () => setSection(section === 'alerts' ? '' : 'alerts') }, '通知设置'),
          h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-btn-ghost', onClick: () => setTick((v) => v + 1) }, '刷新'),
        ),
        error ? h('div', { className: 'rl-notice' }, error) : null,
        actionError ? h('div', { className: 'rl-notice', role: 'alert' }, actionError) : null,
        h('div', { className: 'rl-inbox-body' },
          section === 'alerts' ? h(AlertSettings) : null,
          h('section', { className: 'rl-inbox-section' },
            h('h3', { className: 'rl-section-title' }, '待接受邀请' + (inviteCount ? ' · ' + inviteCount : '')),
            inviteError ? h('div', { className: 'rl-notice rl-error', role: 'alert' }, inviteError) : null,
            inviteCount
              ? h('div', { className: 'rl-inbox-list' }, [
                  ...invites.map((inv) => h('div', { key: 'repo:' + inv.id, className: 'rl-inbox-row' },
                    h('span', { className: 'rl-inbox-kind' }, '仓库'),
                    h('div', { className: 'rl-inbox-main' },
                      h('span', { className: 'rl-inbox-title' }, inv.repo),
                      h('span', { className: 'rl-inbox-meta' }, (inv.inviter ? '@' + inv.inviter + ' · ' : '') + (inv.permissions || '') + (inv.createdAt ? ' · ' + ago(inv.createdAt) : '')),
                    ),
                    h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-btn-primary', disabled: inviteBusy !== 0, onClick: () => inviteAct('repo', inv.id, true) }, inviteBusy === 'repo:' + inv.id ? '…' : '接受'),
                    h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-btn-ghost', disabled: inviteBusy !== 0, onClick: () => inviteAct('repo', inv.id, false) }, '忽略'),
                  )),
                  ...orgInvites.map((inv) => h('div', { key: 'org:' + inv.org, className: 'rl-inbox-row' },
                    h('span', { className: 'rl-inbox-kind' }, '组织'),
                    h('div', { className: 'rl-inbox-main' },
                      h('span', { className: 'rl-inbox-title' }, inv.org),
                      h('span', { className: 'rl-inbox-meta' }, inv.role || 'member'),
                    ),
                    h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-btn-primary', disabled: inviteBusy !== 0, onClick: () => inviteAct('org', inv.org, true) }, inviteBusy === 'org:' + inv.org ? '…' : '接受'),
                  )),
                ])
              : h('div', { className: 'rl-empty' }, '没有待接受的仓库邀请。'),
            h('div', { className: 'rl-invite-org' }, h('a', { className: 'rl-md-link', href: orgInviteUrl, target: '_blank', rel: 'noreferrer' }, '在 GitHub 管理组织邀请')),
          ),
          h('section', { className: 'rl-inbox-section' },
            h('div', { className: 'rl-follow-actions' },
              h('div', { className: 'rl-section-head' },
                h('h3', { className: 'rl-section-title', 'aria-live': 'polite' }, '我的跟进 · ' + followups.length),
                h('span', { className: 'rl-grow' }),
                onOpenView ? [['tasks', '任务'], ['requests', '请求'], ['permissions', '权限']].map(([key, label]) =>
                  h('button', { key, type: 'button', className: 'rl-btn rl-btn-mini rl-btn-ghost', onClick: () => onOpenView(key) }, label)) : null,
              ),
              h('span', { className: 'rl-grow' }),
              h('button', { type: 'button', disabled: busy, className: 'rl-btn rl-btn-mini', 'aria-expanded': section === 'add',
                onClick: () => setSection(section === 'add' ? '' : 'add') }, '新建跟进')),
            section === 'add' ? h(FollowupForm, { busy, onSave: save, onCancel: () => setSection('') }) : null,
            followups.map(item => h(FollowupRow, { item, key: item.id, act, busy, openEntry })),
          ),
          waiting.filter((t) => t.status !== 'done').length ? h('section', { className: 'rl-inbox-section' },
            h('h3', { className: 'rl-section-title' }, '等待中 · ' + waiting.filter((t) => t.status !== 'done').length),
            h('div', { className: 'rl-inbox-list' }, waiting.filter((t) => t.status !== 'done').slice(0, 8).map((t) => h('div', { key: t.id, className: 'rl-inbox-row' },
              h('span', { className: 'rl-inbox-kind rl-inbox-kind-quiet' }, t.handoffTo ? '待接手' : t.status === 'waiting' ? '等依赖' : t.status === 'in_progress' ? '进行中' : '任务'),
              h('button', { type: 'button', className: 'rl-inbox-main rl-inbox-main-button', onClick: () => openThread && openThread(t) },
                h('span', { className: 'rl-inbox-title' }, t.title),
                h('span', { className: 'rl-inbox-meta' }, t.repo + ' #' + t.number + (t.deps && t.deps.length ? ' · 等 ' + t.deps.join('、') : '') + (t.handoffTo ? ' · @' + t.handoffTo + ' 请接手' : '') + (t.owner ? ' · 负责人 @' + t.owner : '')),
              ),
            ))),
            onOpenView ? h('button', { type: 'button', className: 'rl-btn rl-btn-mini rl-btn-ghost', onClick: () => onOpenView('tasks') }, '查看全部任务') : null,
          ) : null,
          h('section', { className: 'rl-inbox-section' },
            h('h3', { className: 'rl-section-title' }, '待处理' + (inbox.length ? ' · ' + inbox.length : '')),
            loading
              ? h('div', { className: 'rl-empty' }, '正在读取…')
              : inbox.length === 0
                ? h('div', { className: 'rl-empty' }, '没有待处理的通知。')
                : h('div', { className: 'rl-inbox-list' }, inbox.map((e) => h('div', { key: e.seq, className: 'rl-inbox-row' },
                    h('span', { className: 'rl-inbox-kind' }, INBOX_REASONS[e.reason] || e.reason || '通知'),
                    h('button', { type: 'button', className: 'rl-inbox-main', onClick: () => openEntry(e) },
                      h('span', { className: 'rl-inbox-title' }, e.title || (e.repo + '#' + e.number)),
                      h('span', { className: 'rl-inbox-meta' }, e.repo + ' #' + e.number + (e.receivedAt ? ' · ' + ago(new Date(e.receivedAt).toISOString()) : '')),
                    ),
                    h('button', {
                      type: 'button', className: 'rl-btn rl-btn-mini rl-btn-primary rl-inbox-accept',
                      disabled: accepting !== 0, 'aria-busy': accepting === e.seq ? 'true' : 'false',
                      title: '放行给 Agent：送进对话处理，并跳到这条线程',
                      onClick: () => accept(e),
                    }, accepting === e.seq ? '放行中…' : '放行'),
                  ))),
          ),
          h('section', { className: 'rl-inbox-section' },
            h('h3', { className: 'rl-section-title' }, 'Agent 动态' + (activity.length ? ' · ' + activity.length : '')),
            loading
              ? null
              : activity.length === 0
                ? h('div', { className: 'rl-empty' }, '还没有 Agent 动态。')
                : h('div', { className: 'rl-inbox-list' }, activity.slice(0, 20).map((e) => {
                    const canOpen = e.repo && e.number && e.kind !== 'memory'
                    const title = e.kind === 'memory'
                      ? '更新了记忆 · ' + (MEMORY_SCOPE_NAMES[e.scope] || e.scope) + ' · ' + memLabel(e)
                      : (e.kind === 'reply' ? '回复了 ' : '处理了 ') + e.repo + ' #' + e.number + (e.title ? '「' + e.title + '」' : '')
                    const body = h('div', { className: 'rl-inbox-main' },
                      h('span', { className: 'rl-inbox-title' }, title),
                      h('span', { className: 'rl-inbox-meta' }, ago(new Date(e.at).toISOString())),
                    )
                    return h('div', { key: e.id, className: 'rl-inbox-row' },
                      h('span', { className: 'rl-inbox-kind' }, e.kind === 'memory' ? '记忆' : e.kind === 'reply' ? 'AGENT' : '唤醒'),
                      canOpen ? h('button', { type: 'button', className: 'rl-inbox-main rl-inbox-main-button', onClick: () => openEntry(e) }, body.props.children) : body,
                    )
                  })),
          ),
        ),
      )
    }

    const TAB_ID = '@local/dsh-relay'
    const TAB_KIND = 'relay'

    /** Compact button shown in the Session title row; opens the right-sidebar tab. */
    function HeaderOpenButton(props) {
      const [, bump] = useState(0)
      useEffect(() => subscribeLang(() => bump((v) => v + 1)), [])
      return h('button', {
        type: 'button',
        className: 'rl-header-action',
        title: '在右侧栏打开接力（对话与输入框保持可见）',
        onClick: () => { if (props && typeof props.open === 'function') props.open() },
      }, h(ChatIcon, { size: 15 }), h('span', null, '接力'), h(InboxBadge))
    }

    return {
      // Pure decision helpers, exported for tests.
      archivedStore,
      chooseRepo,
      isChannelUnread,
      teamUnreadCount,
      paneChrome,
      SetupWizard,
      DisconnectedPanel,
      FollowupForm,
      WorkspacePicker,
      RepoStatusStrip,
      dayDividers,
      sameSelection,
      tr,
      setLangPref,
      activeLang,
      partitionByArchive,
      relativeWhen,
      renderMarkdown,
      spaceLabel,
      spacesOf,
      agentMentionBody,
      repoStatus,
      repoStore,
      sortForList,
      orderProjects,
      moveProjectInOrder,
      toggleArchived,
      togglePinned,
      replyBannerLabel,
      replyBody,
      openLinkTitle,
      migrateStoragePrefix,
      threadActions,
      userCardFacts,
      messageMarks,
      channelName,
      channelLabel,
      // Panels, exported so tests can mount a view without the shell.
      RelayShell, ChatPanel, BranchesPanel, MembersPanel, MemoryPanel, AgentActivityPanel, InboxPanel, SettingsPanel,
      RELAY_VIEWS,
      userCardAnchor,
      USER_CARD_H,
      repoWebUrl,
      // Exported for the visual harness (docs/preview) so the real component
      // renders against the real stylesheet. Not part of the plugin surface.
      CSS,
      alertKeys,
      InboxPanel,
      FollowupRow,
      ThreadContextPanel,
      ThreadList,
      ThreadView,
      // Forms and the user card, exported so the tab tests can mount them
      // directly instead of driving the whole chat panel open.
      NewIssueForm,
      NewChannelForm,
      ChannelEditForm,
      UserCard,
      TasksView, RequestsView, PermissionsView, TaskProposeForm, Welcome,
      // The tab itself is contributed through the right-sidebar registry; the
      // body lives in `sidebar.right.pane.tab` keyed by the definition id. The
      // chat then sits BESIDE the conversation instead of replacing it, so the
      // DSH composer stays visible while you read GitHub threads.
      inject: ['slots', 'sidebarRightTabs', 'sidebarRight'],
      apply(ctx) {
        // Before any store reads: bring the former prefix's local state along.
        migrateStoragePrefix()
        // Alerts open the pane and ask for the inbox view inside it.
        ctx.effect(() => watchAlerts(() => { try { ctx.sidebarRight.openTab(TAB_KIND) } catch { /* ignore */ } viewRequestStore.request('inbox') }))
        // Scoped stylesheet for this plugin's UI (tokens from the host theme).
        ctx.effect(() => {
          if (typeof document === 'undefined') return () => {}
          const el = document.createElement('style')
          el.setAttribute('data-dsh-relay', '')
          el.textContent = CSS
          document.head.appendChild(el)
          return () => { el.remove() }
        })
        // One tab. Views (聊天 / 分支 / 成员 / 跟进 / 记忆 / 动态) are navigation inside it.
        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: TAB_ID,
          kind: TAB_KIND,
          title: () => tr('接力'),
          guide: [{
            id: TAB_KIND,
            order: 50,
            title: () => tr('接力'),
            description: () => tr('把 GitHub / Gitee 的 issue / PR 线程当作聊天频道，和当前对话并排看；跟进、成员、分支、记忆与 Agent 动态在同一面板内切换'),
          }],
        }))
        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: TAB_ID,
        }, RelayShell)))
        ctx.effect(() => ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
          name: 'conversation.session.header.actions',
          id: 'relay-open',
          order: 50,
          label: tr('接力'),
          inject: () => ({ open: () => { track('tab.relay'); ctx.sidebarRight.openTab(TAB_KIND) } }),
        }, HeaderOpenButton)))
      },
    }
  },
})
