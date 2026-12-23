#!/usr/bin/env bash
# F-01 / K04: Central must not list Core-owned edge functions in deploy config.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

python3 - <<'PY'
import sys
from pathlib import Path

try:
    import tomllib
except ModuleNotFoundError:
    import tomli as tomllib

config = Path("supabase/config.toml")
try:
    with config.open("rb") as stream:
        functions = tomllib.load(stream).get("functions", {})
except (OSError, ValueError) as error:
    sys.exit(f"Cannot parse {config}: {error}")

if not isinstance(functions, dict):
    sys.exit(f"Invalid functions table in {config}")

forbidden = {
    "notify-event",
    "banyan-central-parser",
    "oasis-ai-chat",
    "send-whatsapp",
    "send-whatsapp-automation",
    "generate-product-attributes",
}
violations = sorted(name for name in functions if name in forbidden or name.startswith("whatsapp-"))
for name in violations:
    print(f"RETIRED EDGE CONFIG: {config} must not declare function {name} (Core-owned deploy surface)", file=sys.stderr)
if violations:
    sys.exit(1)
print("Central edge retirement config boundary passed.")
PY
