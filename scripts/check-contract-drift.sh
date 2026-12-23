#!/usr/bin/env sh
# Fails when the committed API contract differs from what the code produces (DECISIONS D-001).
# Regenerates apps/api/openapi.json and packages/types/src/openapi.ts, then compares with git.
set -eu
cd "$(dirname "$0")/.."

pnpm openapi:generate

files="apps/api/openapi.json packages/types/src/openapi.ts"
# shellcheck disable=SC2086
if ! git diff --quiet -- $files || [ -n "$(git status --porcelain -- $files)" ]; then
  echo "API contract drift detected. Run 'pnpm openapi:generate' and commit the result:" >&2
  # shellcheck disable=SC2086
  git status --short -- $files >&2
  git --no-pager diff --stat -- $files >&2
  exit 1
fi
echo "API contract is in sync."
