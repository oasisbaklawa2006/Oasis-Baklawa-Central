#!/usr/bin/env bash
# Central consumes Core-deployed Edge Functions; it must not ship deploy hooks.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

patterns=(
  'supabase functions deploy'
  'supabase functions serve'
  'npx supabase functions deploy'
)

scan_roots=(package.json .github/workflows scripts)
violations=0

for root in "${scan_roots[@]}"; do
  [[ -e "$root" ]] || continue
  if [[ -f "$root" ]]; then
    files=("$root")
  else
    mapfile -t files < <(find "$root" -type f \( -name '*.sh' -o -name '*.yml' -o -name '*.yaml' -o -name '*.json' -o -name '*.mjs' -o -name '*.md' \) -print | LC_ALL=C sort)
  fi
  for file in "${files[@]}"; do
    [[ "$file" == "scripts/check-no-central-edge-function-deploy.sh" ]] && continue
    for pattern in "${patterns[@]}"; do
      if grep -Fq -- "$pattern" "$file"; then
        echo "EDGE DEPLOY BOUNDARY VIOLATION: $file contains forbidden pattern: $pattern" >&2
        violations=$((violations + 1))
      fi
    done
  done
done

if ((violations > 0)); then
  echo "Central must not deploy Supabase Edge Functions; use oasis-supabase-core." >&2
  exit 1
fi

echo "Central edge-function deploy guard passed."