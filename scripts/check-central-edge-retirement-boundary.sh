#!/usr/bin/env bash
# F-01 / K04: Central must not list Core-owned edge functions in deploy config.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

config="supabase/config.toml"
[[ -f "$config" ]] || { echo "Missing $config" >&2; exit 1; }

forbidden_sections=(
  "functions.notify-event"
  "functions.banyan-central-parser"
  "functions.oasis-ai-chat"
  "functions.whatsapp-"
  "functions.send-whatsapp"
  "functions.send-whatsapp-automation"
  "functions.generate-product-attributes"
)

violations=0
for section in "${forbidden_sections[@]}"; do
  if [[ "$section" == *"-" ]]; then
    if grep -Eq "^\[${section}" "$config"; then
      echo "RETIRED EDGE CONFIG: $config must not declare [$section*] (Core-owned deploy surface)" >&2
      violations=$((violations + 1))
    fi
  elif grep -Fq "[$section]" "$config"; then
    echo "RETIRED EDGE CONFIG: $config must not declare [$section] (Core-owned deploy surface)" >&2
    violations=$((violations + 1))
  fi
done

if ((violations > 0)); then
  exit 1
fi

echo "Central edge retirement config boundary passed."