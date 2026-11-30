#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"
./build.sh

if command -v qs >/dev/null 2>&1; then
    exec qs -p "$PWD"
elif command -v quickshell >/dev/null 2>&1; then
    exec quickshell -p "$PWD"
else
    printf '%s\n' 'Quickshell (qs) was not found on PATH.' >&2
    exit 1
fi
