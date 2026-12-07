#!/usr/bin/env bash
# Builds BVE.mcaddon from Minecraft's own textures with richer colour ("exactly Minecraft, more vibrant").
# Mojang's textures are NOT stored in this repo: they are downloaded from Mojang's public bedrock-samples repository
# (github.com/Mojang/bedrock-samples, subject to the Minecraft EULA) and used on your machine only.
# Usage: bve/build_vibrant.sh [output dir]      (private, non-commercial use)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; out="${1:-$here/dist}"; work="${TMPDIR:-/tmp}/bve-vanilla"
if [ ! -d "$work/src/resource_pack/textures" ]; then
  mkdir -p "$work"; git clone -q --depth 1 --filter=blob:none --sparse https://github.com/Mojang/bedrock-samples.git "$work/src"
  (cd "$work/src" && git sparse-checkout set resource_pack/textures)
fi
python3 "$here/build_bve.py" --out "$out" --vanilla "$work/src/resource_pack/textures"
