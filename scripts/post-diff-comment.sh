#!/usr/bin/env bash
# Posts the PR's `cdk diff` output as one PR comment, edited in place on later
# pushes. Runs in a job that has pull-requests: write and no AWS credentials.
#
# Usage: bash scripts/post-diff-comment.sh <diff-file>
# Env:   GH_TOKEN, GH_REPO, PR_NUMBER, HEAD_SHA, RUN_URL
set -euo pipefail

diff_file="${1:?usage: post-diff-comment.sh <diff-file>}"
: "${GH_REPO:?}" "${PR_NUMBER:?}" "${HEAD_SHA:?}" "${RUN_URL:?}"

readonly MARKER='<!-- cdk-diff -->'
readonly BOT='github-actions[bot]'
readonly LIMIT=60000 # GitHub rejects comment bodies over 65,536 characters.
readonly FENCE='````' # Four backticks, so a ``` inside the diff cannot close the block.

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

{
  printf '%s\nDiff for %s\n\n%s\n' "$MARKER" "$HEAD_SHA" "$FENCE"
  head -c "$LIMIT" "$diff_file"
  printf '\n%s\n' "$FENCE"
  if (( $(wc -c < "$diff_file") > LIMIT )); then
    printf '\nDiff cut at 60,000 characters. Full diff: %s\n' "$RUN_URL"
  fi
} > "$work/body.md"

jq -n --rawfile body "$work/body.md" '{body: $body}' > "$work/payload.json"

# --paginate prints one JSON array per page; jq -s joins them. Only a comment
# written by this workflow's bot is edited, never one a person wrote.
existing=$(gh api --paginate "repos/${GH_REPO}/issues/${PR_NUMBER}/comments" \
  | jq -rs --arg marker "$MARKER" --arg bot "$BOT" \
      'add // [] | map(select(.user.login == $bot and (.body | contains($marker)))) | first | .id // empty')

if [[ -n "$existing" ]]; then
  gh api -X PATCH "repos/${GH_REPO}/issues/comments/${existing}" --input "$work/payload.json" > /dev/null
else
  gh api -X POST "repos/${GH_REPO}/issues/${PR_NUMBER}/comments" --input "$work/payload.json" > /dev/null
fi
