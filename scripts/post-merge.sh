#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

# Keep tests on the exact commit that entered post-merge setup. The main
# workspace can change while this long-running suite executes.
setup_commit="$(git rev-parse --verify HEAD)"
repo_root="$PWD"
test_worktree_parent="$(mktemp -d "${TMPDIR:-/tmp}/jawn-post-merge.XXXXXX")"
test_worktree="$test_worktree_parent/source"
cleanup() {
  if [[ -e "$test_worktree/.git" ]]; then
    git -C "$repo_root" worktree remove --force "$test_worktree"
  fi
  rmdir "$test_worktree_parent"
}
trap cleanup EXIT
git worktree add --quiet --detach "$test_worktree" "$setup_commit"

# Install the locked dependencies and build the app in the main workspace.
# Never reset, reseed, or relocate agency data here. The application applies its
# additive schema initialization through openDatabase when it starts.
node --input-type=module -e "import { DatabaseSync } from 'node:sqlite'; const db = new DatabaseSync(':memory:'); db.close();"
npm ci --no-audit --no-fund
npm run build

# Validate the captured post-merge source snapshot, not a workspace that another
# merge or branch update may replace during the test run.
(
  cd "$test_worktree"
  npm ci --no-audit --no-fund
  npm run build
  npm test -- --test-concurrency=2
)
