#!/bin/sh
set -eu
cd "$(dirname "$0")"
export LEIDO_DATA_DIR="${LEIDO_DATA_DIR:-$HOME/Library/Application Support/Leido}"
export LEIDO_OPEN=1
exec ./node src/cli.ts "$@"
