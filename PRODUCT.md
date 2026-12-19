# PRODUCT.md

## What this is
把 GitHub / Gitee 的 issue、评论和分支变成 DSH 右侧栏里的一个聊天面板。一个聊天仓库里的「带 channel 标签的 issue」就是 Slack 式频道；人和各自的 Agent 在频道里聊、认领、干活。

## Users
- 结对/小团队开发者：一边在主对话区和 Agent 干活，一边在右侧栏的频道里和同伴对齐。
- 约束：面板位于 DSH 右侧栏，宽度通常 360–640px；明暗主题跟随宿主；不离开 DSH。

## Surfaces
1. 右侧栏 GitHub 聊天面板（频道列表 + 频道时间线 + 输入框）— 主界面，本次 redesign 范围
2. GitHub 分支（只读）— 同属本插件，共用一套视觉语言
3. GitHub 成员（仓库成员 + 频道参与者）— 同上

## Brand
- Voice: 直接、短句、开发者口吻；不卖萌、不喊口号。
- Fixed assets: 无固定品牌资产；颜色/圆角跟随 DSH 主题 token。

## Constraints
- Stack: 纯浏览器 JS 的 DSH client 插件（无构建），React.createElement；样式注入 <style>。
- Platforms: web (DSH Desktop / Web)
- Locales: 界面文案中文
- A11y: focus-visible 可见、WCAG AA 对比、prefers-reduced-motion

## Competitors & references
- Beat: GitHub 原生 issue 页的厚重与割裂、Slack 在窄栏里的臃肿。
- Avoid: 卡片堆、渐变、玻璃拟态、表情当图标。
- Inspired by: Slack 频道模型、IRC/终端日志的紧凑、瑞士平面设计的索引感。

## Success looks like
在右侧栏窄宽度下，不切换页面就能看清「哪个频道有新消息 → 谁说了什么 → 我要回什么」，输入框始终够用、可聚焦。
