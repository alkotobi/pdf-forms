#!/usr/bin/env bash
# Fails when a source file exceeds 1000 lines; warns above 400.
set -euo pipefail
cd "$(dirname "$0")/.."

HARD=1000
WARN=400
fail=0

while IFS= read -r f; do
  case "$f" in
    ./web/node_modules/*|./web/dist/*|./web/test-results/*|./web/playwright-report/*) continue ;;
    ./web/package-lock.json|./internal/webassets/dist/*) continue ;;
  esac
  [ -f "$f" ] || continue
  n=$(wc -l < "$f" | tr -d ' ')
  if [ "$n" -gt "$HARD" ]; then
    echo "FAIL  $n  $f"
    fail=1
  elif [ "$n" -gt "$WARN" ]; then
    echo "WARN  $n  $f"
  fi
done < <(find . -type f \( -name '*.go' -o -name '*.ts' -o -name '*.tsx' -o -name '*.css' -o -name '*.md' -o -name '*.sh' -o -name '*.mk' -o -name 'Makefile' \) -not -path './.git/*')

exit "$fail"
