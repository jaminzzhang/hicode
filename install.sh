#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: hicode 需要 Node.js 18 或更高版本；安装后重新运行。" >&2
  exit 1
fi

exec node "$SCRIPT_DIR/scripts/install.js" "$@"
