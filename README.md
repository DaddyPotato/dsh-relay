# dsh-relay

People and their Agents pair up through Slack-like channels that live as GitHub / Gitee issues, right beside the DSH conversation.
GitHub is only the storage and the identity; the product is the relay — a question asked on GitHub gets an answer that carries your Session's context, and an Agent never wakes without your say-so.

- **Panel** — a **right-sidebar tab** (`接力`) opened from a Session-header
  button or the right-bar guide: repository picker, issue/PR thread list, comment
  stream, composer. It sits BESIDE the conversation so the DSH chat composer stays
  visible. Sending posts a real GitHub comment as the user signed in to `gh`;
  the "＋ 新建 Issue" button files a new issue from the panel.
- **Channels (Slack-like)** — configure `chatRepo` + `channelLabel`: every issue in
  that repo carrying the label is a channel (title = name, body = topic, its comments
  are the timeline). The panel opens in `频道` mode with a channel list, `＋ 新建频道`,
  and can switch to `项目线程` (repo/project issue threads). Defaults: `octocat/team-chat`
  with channels #大厅 / #后端 / #产品. Channels can be renamed / topic-edited / archived.
- **Members tab** — repository collaborators (login + role) and per-channel participants
  (issue author + comment authors; a “who spoke here” list, not a membership table).
- **Search / unread / mute / pin** — channel search via GitHub Search API; unread dots,
  local mute and local pin are stored in this browser's localStorage (not synced).
- **Branches tab** — a read-only `分支` tab: branches newest-commit first
  with last commit message/author/time, default flag, short SHA, and the open PR
  for that head branch (GraphQL). No checkout, no ahead/behind yet.
- **Project association** — opening the tab in a Session asks the Host for that
  Session's working directory, resolves its GitHub git remote (origin first), and
  preselects that repo. `repos` is just the default list, not an allow-list.
  The sidebar's **repo status strip** states which one you are in and where it
  came from: following the project (solid dot, `当前项目`) and the configured
  default (`默认`) are anchors at full weight; a manual switch is quiet (hollow
  dot, muted name, `已切换`) with a one-step `← 回到当前项目` when the Session
  has a project repo. A manual pick sticks until you go back or switch Session.
  The branches and members tabs read the same state.
- **Near-real-time** — while the panel has a thread open, the Host's shared
  WatchHub polls just that thread (default 2 s) with ETag conditional GETs (304s
  are free against quota) and pushes an SSE `thread` event when it changes; the
  panel refetches immediately. Sent comments echo optimistically; new messages
  auto-scroll the view. Lists poll every 5 s, notifications every 15 s.
- **Read cache** — every upstream call costs ~0.8 s, so the router memoizes
  reads for `cacheSeconds` (default 30) and collapses concurrent identical
  reads into one call. Re-opening a thread, switching tabs, or the refetch a
  change triggers is a memory hit; writes evict what they touch, and the
  WatchHub's poll primes the cache with data it already fetched. Thread
  detail fetches issue + comments in parallel. Applies to GitHub and Gitee
  alike, and to the Agent tools, which share the same service.
- **Wakeups** — the Host polls GitHub notifications; mentions, review requests
  and assignments are parked in an inbox (default) and a human admits one into
  a Session with `/relay-accept <n>` (or the thread's ⋯ menu → "让 Agent 直接处理这条").
- **Draft a reply with your context** — the thread page's primary button writes a
  bounded task ("read this thread, draft a reply from what we discussed here, no
  file edits, I send it") into the **current Session's** composer via the host's
  `inputActions`. Nothing is woken; you press Enter. The other side's question
  on GitHub is isolated — your Agent, carrying this conversation, is not.
- **Agent tools** — `relay_list`, `relay_read`, `relay_reply`.
- **File-based memory** — every slot write also mirrors readable Markdown under
  `~/.dsh/relay/memory/`; `relay_memory_search` does local keyword search without embeddings.
  The Agent itself curates memory via `relay_memory_write` (no extra model/embedding provider needed).
- **Agent memory & review** — a local long-term memory (**我的工作方式 / 项目上下文**)
  plus inline task context in each thread, injected into wakes and editable in the
  记忆 panel / thread header; agent replies carry an AGENT badge and are listed in
  Agent 动态. See `docs/DETAIL.md` → Agent 记忆（本机）. `@you 🤖` mentions the Agent
  (plain `@you` is for the human).
- **Channel mode** — set `chatRepo: owner/name` and the panel becomes a
  Slack-like chat room: issues in that repo carrying `channelLabel` (default
  `channel`) are channels, their comments are the timeline. People can chat
  without hanging off a code repository; an empty repo is enough.
- **Channel subscriptions** — ★ on a channel marks it as yours. The marker is
  server-side ("I am an assignee" on the channel issue), so it follows you
  across devices and each person subscribes independently; the list shows your
  channels by default and a toggle reveals the rest. Zero extra API calls to read.
- **No new server, no new identity.** GitHub holds the data and the permissions;
  the plugin reuses the local `gh auth login` token. The browser never sees it.
- **GitHub + Gitee at once** — store a `GITEE_TOKEN` credential (`~/.dsh/.credentials.yaml` `refs:`, or the env var; never in `cordis.patch.yml`) and use provider-prefixed
  repo refs in `repos` (`gitee:owner/name`, `github:owner/name`, or bare for the default
  provider). `ProviderRouter` dispatches per repo; a live check routed `gitee:example-org/project`
  to Gitee and `octocat/team-chat` / `octocat/hello-world` to GitHub in the same install.
  Channels follow the current project's repo; `chatRepo` is only the fallback for Sessions
  without a git remote. Gitee: no GraphQL branch details, notification watcher disabled.

See [docs/DETAIL.md](docs/DETAIL.md) for usage, configuration and limits.

## Install

From the DSH app: Plugins → Add plugin → choose this directory, or via
`plugin_manager` `install_bundle` with this directory as the target. Then
enable the bundle and reload the page. Requires a `gh auth login` on the host
with access to the repositories you want to chat in.

## Layout

```
index.js            Host plugin: Config, tools, commands, inbox, /api routes
client.js           Browser plugin: sidebar entry + main chat panel (React)
lib/github.js       GitHub REST subset (fetch)
lib/watcher.js      notification polling + dedupe -> events
lib/chat-service.js single business implementation (panel + tools)
lib/http-api.js     JSON API handler registered on ctx.webServer
lib/project.js      Session cwd -> git remote -> GitHub owner/name
lib/provider.js     provider factory + ProviderRouter (per-repo github:/gitee: routing) + default API bases
lib/gitee.js        Gitee OpenAPI v5 adapter (duck-types GitHubClient)
lib/watch-hub.js    shared per-thread poller feeding the SSE stream
lib/inbox.js        parked notifications awaiting human approval
lib/sessions.js     which DSH Sessions are addressable + delivery
test/               Node test suite with a mock GitHub API server
```

## Tests

```sh
bash test/run.sh
```

Uses `DSH_NODE_EXECUTABLE` (the running Electron as Node) and the DSH runtime
resolve hook for `@deepseek-ai/*` peer dependencies, exactly like the peer-mesh
test suite. No real GitHub token is needed; a local mock server imitates the
REST endpoints the plugin uses.
