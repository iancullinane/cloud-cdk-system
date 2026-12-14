#!/usr/bin/env bash
# Deploy-job guard. Skips the deploy when this run's commit is no longer the
# head of trunk, so a queued or re-run older deploy never puts an older commit
# back. Undoing a change is always a revert commit.
#
# On success it always writes stale=true or stale=false to $GITHUB_OUTPUT.
# If the head of trunk cannot be read it exits 1 without writing stale=false,
# so every later step (guarded by stale == 'false') is skipped: fail closed.
#
# Env: GH_TOKEN, GH_REPO, GITHUB_SHA, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY
set -euo pipefail

: "${GH_REPO:?}" "${GITHUB_SHA:?}" "${GITHUB_OUTPUT:?}" "${GITHUB_STEP_SUMMARY:?}"

head_sha=$(gh api "repos/${GH_REPO}/branches/trunk" --jq .commit.sha)

if [[ ! "$head_sha" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Could not read the head of trunk (got '${head_sha}'). Not deploying." >&2
  exit 1
fi

if [[ "$head_sha" == "$GITHUB_SHA" ]]; then
  echo "stale=false" >> "$GITHUB_OUTPUT"
else
  echo "stale=true" >> "$GITHUB_OUTPUT"
  echo "Skipped: ${GITHUB_SHA} superseded by ${head_sha}" >> "$GITHUB_STEP_SUMMARY"
fi
