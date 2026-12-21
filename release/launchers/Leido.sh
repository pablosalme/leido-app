#!/bin/sh
set -eu
cd "$(dirname "$0")"
export LEIDO_DATA_DIR="${LEIDO_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/leido}"
export LEIDO_OPEN=1
exec ./node src/cli.ts "$@"
