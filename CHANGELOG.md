# Changelog

## 0.1.17
- Bundled `relay` usage skill (tools, etiquette, commands, views).
- New slash commands: `/relay` (help) and `/relay-doctor` (connection, repos, token availability).
- `github-issue` + `gitee-issue` bundled skills and a permanent rule: create/reply/verify issues via API, never computer use.

## 0.1.16
- `github-issue` skill; the API-only rule now covers GitHub and Gitee.
- All `skills/*/SKILL.md` are registered from the plugin package.

## 0.1.15
- `gitee-issue` skill + `scripts/gitee-issue.mjs` shipped inside the plugin; Gitee API-only rule.

## 0.1.14 and earlier
- GitHub / Gitee channels, threads, inbox (跟进), tasks, Agent requests, permissions, memory, conventions, tags (我的标签), 找搭子 (recruiting posts).
- One-click npm update (`/api/relay/update`), pop-out thread dialog (resizable, auto-collapses when leaving the Relay tab), Gitee image proxy, cascade archive of thread conversations, and many UI refinements.
