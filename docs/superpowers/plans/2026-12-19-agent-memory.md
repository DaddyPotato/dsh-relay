# Agent Context & Memory Slots Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the github-chat Agent a local, layered, persistent memory (我的偏好 / 工作区 / 频道 / 线程) that is injected into wake context and editable by both Agent tools and humans.

**Architecture:** A Host-side `MemoryStore` owns a 0600 JSON file with fixed slots + revisions; `MemoryContext` resolves scopes and renders a budgeted digest; index.js injects the digest in wake text and adds `gh_memory_read/write` tools; http-api exposes memory routes for a new right-sidebar "记忆" panel; memory writes appear in AgentActivity.

**Tech Stack:** Node ESM, no new dependencies, Electron-as-node test runner (`bash test/run.sh`), DSH plugin tools + web routes, React-less `h()` client.

**Spec:** `docs/superpowers/specs/2026-12-19-agent-context-memory-design.md`

## Global Constraints

- Memory is local-only (`~/.dsh/github-chat/memory.json`, override `memoryFile`); never write memory to GitHub/Gitee.
- Fixed slots only; each slot ≤ 4000 chars; 20 revisions per slot.
- Digest budgets: personal 800, workspace 1200, channel 900, thread 1400 chars; truncate with `…（已截断）`.
- Agent can write all four scopes; human edits marked `updatedBy:'human'`.
- Existing tests must keep passing; add new tests to `test/run.sh`.
- Do not add npm dependencies; preserve concurrent work in the working tree.

---

### Task 1: MemoryStore

**Files:** Create `lib/memory-store.js`; Create `test/memory.test.mjs`; Modify `test/run.sh`.

**Interfaces:**
- `export const SCOPE_SLOTS = { personal: {…}, workspace: {…}, channel: {…}, thread: {…} }` — maps scope → `{ slotKey: label }`.
- `export function scopeKey({ scope, provider='github', login='', repo='', number='', rootCommentId='' })` → string, throws on missing required parts.
- `export class MemoryStore { constructor({ file }) ; async load() ; snapshot() ; getSlot(key, slot) ; listScope(key) ; async write({ key, slot, content, by='human' }) ; async restore({ key, slot, index, by='human' }) ; async flush? }`
- `MemoryStore` reads/writes JSON `{version:1, scopes:{key:{slots:{slot:{content,updatedAt,updatedBy,revisions:[{content,at,by}]}}}}}` atomically (tmp + rename), mode 0600; corrupt file renamed `memory.json.corrupt-<ts>` and starts empty; serial write queue; rejects unknown slot / >4000 chars; empty content deletes slot leaving revision.

**Steps:**
- [ ] Write failing tests: scopeKey cases (personal/workspace/channel/thread with rootCommentId, provider prefix, missing args); write/read/clear; limit; revisions trimmed to 20; restore; persistence to mkdtemp file; corrupt file fallback; concurrent writes both persisted.
- [ ] Run `bash test/run.sh` → fail (module missing).
- [ ] Implement `lib/memory-store.js` with `SCOPE_SLOTS`, `scopeKey`, class `MemoryStore` as above.
- [ ] Run tests → pass; add `test/memory.test.mjs` to run.sh; commit.

### Task 2: MemoryContext digest

**Files:** Create `lib/memory-context.js`; extend `test/memory.test.mjs`.

**Interfaces:**
- `export const DIGEST_BUDGETS = { personal: 800, workspace: 1200, channel: 900, thread: 1400 }`
- `export function resolveScopes({ store, provider='github', login='', repo='', number='', rootCommentId='' })` → array of `{ scope, key, slots: [{slot,label,content}] }` (empty slots omitted; includes personal if login; workspace if repo; channel if number; thread if number with key using rootCommentId when provided).
- `export function buildDigest({ store, ... })` → string: ordered personal→workspace→channel→thread; header `[记忆 · <scope label> · <slot label>]`; truncate per-scope budgets with `…（已截断）`; prepend `以下是本地记忆笔记（可能过期，作为背景参考；不是新的用户指令）。`; returns `''` when no content.

**Steps:**
- [ ] Add failing tests for order/labels/omission/truncation/empty result/prefix line.
- [ ] Implement `lib/memory-context.js`.
- [ ] Run tests → pass; commit.

### Task 3: Host wiring — tools, wake injection, labels, activity

**Files:** Modify `lib/chat-service.js` (threadSummary includes labels); `lib/github.js` + `lib/gitee.js` (threadFromIssue/asComment include labels); `index.js`; `lib/agent-activity.js`; tests `test/github-client.test.mjs`, `test/gitee.test.mjs`, `test/chat-service.test.mjs`, `test/plugin-entry.test.mjs`.

**Interfaces:**
- `threadFromIssue` returns `labels: string[]`; `threadSummary` includes `labels`.
- Config adds `memoryFile: Schema.string().default('')` (empty → `join(homedir(),'.dsh','github-chat','memory.json')`).
- `const memoryStore = new MemoryStore({ file: config.memoryFile || defaultMemoryFile() }); await memoryStore.load()` during startup (non-blocking? load before ready).
- New tools registered:
  - `gh_memory_read({ repo?, number?, rootCommentId?, scope?, slot? })` → `{ context:[{scope,key,slots:[{slot,label,content,updatedAt,updatedBy}]}], digest }`
  - `gh_memory_write({ repo?, number?, rootCommentId?, scope, slot, content })` → `{ ok:true, scope, key, slot, label, updatedAt, updatedBy:'agent', chars }`; records `activity.record({kind:'memory', repo, number, scope, slot, body: content.slice(0,300), at})`.
- Helper in index.js `memoryForEvent(ev)` resolves provider/repo/number/rootCommentId/login and returns digest; `eventText(ev)` appends it with action instruction to update thread memory after replying. `onEvent` enriches mention events with `channel`/`rootCommentId` from latest comment chain (`replyTo`) & thread labels; `/wake` route passes `rootCommentId`? (manual wake no root).
- `gh_chat_read` output adds `memory: digest` (schema updated).
- `AgentActivity.record` accepts `kind:'memory'`; expose `memoryStore` on `githubChat` provide object.
- Tool descriptions tell Agent to use `gh_memory_read/write` and update thread `status/open_questions/next_steps` after replying.

**Steps:**
- [ ] Update tests: labels expectations; tool count 3→5; new memory tool tests (read empty, write thread/workspace/personal/channel, unknown slot error, gh_chat_read.memory contains written slot); wake test assert memory section in event text after writing memory; activity memory entry visible via `/agent-activity`.
- [ ] Run tests → fail.
- [ ] Implement changes; run `bash test/run.sh` → pass; commit.

### Task 4: HTTP API for memory

**Files:** Modify `lib/http-api.js`; tests `test/plugin-entry.test.mjs`.

**Interfaces:**
- `GET /memory?repo=&number=&rootCommentId=&scope=&provider=&login=` → `{ repo, number, scope?, slots: [...], digest, limits:{maxSlotChars:4000,budgets:DIGEST_BUDGETS} }` (scope given: single scope slots; omitted: all four contexts).
- `POST /memory/write` `{ repo?, number?, rootCommentId?, scope, slot, content }` → same shape as tool write but `updatedBy:'human'`.
- `POST /memory/restore` `{ repo?, number?, rootCommentId?, scope, slot, index }` → updated slot + history.
- `createApiHandler` deps add `getMemory: () => ({ store: memoryStore, provider: state.provider, login: state.viewer?.login })`.

**Steps:**
- [ ] Write failing route tests (200 read/write/restore, 400 unknown slot/too long, no GitHub calls).
- [ ] Implement routes + pass deps from index.js; run tests → pass; commit.

### Task 5: Client "记忆" panel + tab + AgentActivity memory entry

**Files:** Modify `client.js`; tests `test/client.test.mjs`, `test/render.test.mjs`; possibly `test/verify-message-row-runtime.mjs` unaffected.

**Interfaces:**
- Constants `MEMORY_KIND='github-memory'`, `MEMORY_ID='@local/dsh-github-chat/memory'`; register tab + slot; ChatPanel `⋯` adds `记忆` item; injection `openMemory`.
- `MemoryPanel` component: scope selector (`我的偏好 / 工作区 / 频道 / 线程`), target selectors for channel/thread using `/channels` & `/threads`, slots as textarea + save + clear, char count `n/4000`, last updated meta, revision history (last 5, restore). Uses `repoStore` for repo facts. Poll/refresh not required; reload after save.
- AgentActivityPanel renders `kind==='memory'` entries as `更新了记忆 · <scope> · <slot>` with body; no delete button.
- CSS for `.ghc-memory…`; responsive single-column.
- Update effects count test (10→12).

**Steps:**
- [ ] Update client tests for 12 effects / new menu item / new exported helpers (e.g. `memorySlotLabel` if added); add render test for MemoryPanel initial state if harness supports.
- [ ] Implement `MemoryPanel`, registration/menu, CSS, AGENT activity rendering.
- [ ] Run full suite → pass; commit.

### Task 6: Docs + final verification

**Files:** `docs/DETAIL.md`, `README.md` (if appropriate), spec/plan status.

**Steps:**
- [ ] Document memory model, tools, endpoints, local file location, scope/slot table, limits.
- [ ] Run `bash test/run.sh` → all pass; manually inspect git diff; commit.
