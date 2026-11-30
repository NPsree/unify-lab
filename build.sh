#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"

if command -v qsb >/dev/null 2>&1; then
    shader_compiler="$(command -v qsb)"
elif [[ -x /usr/lib/qt6/bin/qsb ]]; then
    shader_compiler=/usr/lib/qt6/bin/qsb
else
    printf '%s\n' 'Qt Shader Tools not found. On Arch: sudo pacman -S --needed qt6-shadertools' >&2
    exit 1
fi

"$shader_compiler" --glsl "100 es,120,150" --hlsl 50 --msl 12 \
    -o shaders/glass.frag.qsb shaders/glass.frag
printf '%s\n' 'Compiled shaders/glass.frag.qsb'

"$shader_compiler" --glsl "100 es,120,150" --hlsl 50 --msl 12 \
    -o shaders/glass-copy.frag.qsb shaders/glass-copy.frag
printf '%s\n' 'Compiled shaders/glass-copy.frag.qsb'

"$shader_compiler" --glsl "100 es,120,150" --hlsl 50 --msl 12 \
    -o shaders/kawase-pass.frag.qsb shaders/kawase-pass.frag
printf '%s\n' 'Compiled shaders/kawase-pass.frag.qsb'
