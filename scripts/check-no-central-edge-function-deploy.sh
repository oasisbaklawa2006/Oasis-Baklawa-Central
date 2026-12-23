#!/usr/bin/env bash
# Central consumes Core-deployed Edge Functions; it must not ship deploy hooks.
# Includes equivalent forms of "supabase functions deploy" and serve commands.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

python3 - <<'PY'
import re
import sys
from pathlib import Path

roots = ("package.json", ".github/workflows", ".circleci", "scripts")
extensions = {".sh", ".yml", ".yaml", ".json", ".mjs", ".md"}
self_path = Path("scripts/check-no-central-edge-function-deploy.sh")
command = re.compile(r"\bsupabase[ \t]+functions[ \t]+(?:deploy|serve)\b")
violations = []
for root in map(Path, roots):
    files = [root] if root.is_file() else sorted(root.rglob("*"))
    for file in files:
        if file == self_path or not file.is_file() or file.suffix not in extensions:
            continue
        # A shell removes an escaped newline, including in a YAML block scalar.
        normalized = re.sub(r"\\\r?\n", "", file.read_text(encoding="utf-8"))
        if command.search(normalized):
            violations.append(str(file))

for file in violations:
    print(f"EDGE DEPLOY BOUNDARY VIOLATION: {file} contains forbidden command", file=sys.stderr)
if violations:
    sys.exit("Central must not deploy Supabase Edge Functions; use oasis-supabase-core.")
print("Central edge-function deploy guard passed.")
PY
