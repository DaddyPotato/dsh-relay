#!/usr/bin/env bash
# Run the dsh-relay tests with the running DSH runtime as Node, so the
# @deepseek-ai/* peer dependencies resolve exactly as they do in the Host.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -z "${DSH_NODE_EXECUTABLE:-}" ]; then
  echo "DSH_NODE_EXECUTABLE is not set; run this from a DSH shell" >&2
  exit 1
fi

fail=0
for f in \
  test/github-client.test.mjs \
  test/github-attachment.test.mjs \
  test/comment-pagination.test.mjs \
  test/bundle-defaults.test.mjs \
  test/watcher.test.mjs \
  test/chat-service.test.mjs \
  test/project.test.mjs \
  test/workspace-match.test.mjs \
  test/clone-project.test.mjs \
  test/watch-hub.test.mjs \
  test/gitee.test.mjs \
  test/gitee-watcher.test.mjs \
  test/mentions.test.mjs \
  test/memory.test.mjs \
  test/followups.test.mjs \
  test/usage.test.mjs \
  test/multi-provider.test.mjs \
  test/read-cache.test.mjs \
  test/inbox-sessions.test.mjs \
  test/inbox-persistence.test.mjs \
  test/profiles.test.mjs \
  test/plugin-entry.test.mjs \
  test/client.test.mjs test/thread-list-fold.test.mjs test/space-switch-cache.test.mjs test/thread-window.test.mjs test/view-persistence.test.mjs test/tabs.test.mjs test/chat-panel.test.mjs test/components.test.mjs test/lib-edges.test.mjs \
  test/wizard.test.mjs test/collaboration.test.mjs test/conventions.test.mjs test/readonly-guard.test.mjs test/task-proposals.test.mjs test/two-hosts.test.mjs \
  test/render.test.mjs \
  test/pr-card.test.mjs \
  test/verify-message-row.mjs \
  test/verify-message-row-runtime.mjs \
  test/verify-popovers.mjs \
  test/verify-thread-context.mjs
do
  echo "=== $f"
  if ! ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" --import ./test/register-dsh-hook.mjs "$f"; then
    fail=1
  fi
done

if [ "$fail" -ne 0 ]; then
  echo "some tests failed" >&2
  exit 1
fi
echo "all tests passed"
