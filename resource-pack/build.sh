#!/usr/bin/env bash
# Builds the GalaxySMP add-on from resource-pack/src and behavior-pack/src into ONE file:
#   GalaxySMP.mcaddon  - both packs together: the resource pack (voice/rank icons, logo, menus, mobs, Minigame Computer model)
#                        and the behavior pack (the Minigame Computer block, penguins, floating text)
# Usage: resource-pack/build.sh /absolute/output/dir
# (SEPARATE=1 resource-pack/build.sh <dir> also leaves the two .mcpack files next to it, for a host that wants them one by one.)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="${1:-$here/dist}"
mkdir -p "$out"
pack() {  # pack <source dir> <output file>
  python3 - "$1" "$2" <<'PY'
import os, sys, zipfile
src, dest = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED) as z:
    for root, _, files in os.walk(src):
        for f in sorted(files):
            if f.endswith("_preview.png"):
                continue
            full = os.path.join(root, f)
            z.write(full, os.path.relpath(full, src))
PY
}
parts="$(mktemp -d)"
trap 'rm -rf "$parts"' EXIT
pack "$here/src" "$parts/GalaxySMP_Voice_Icons.mcpack"
pack "$here/../behavior-pack/src" "$parts/GalaxySMP_Blocks.mcpack"
# both packs in one file (an .mcaddon is a zip of .mcpack files; Minecraft and most hosts import both at once)
python3 - "$parts" "$out" <<'PY'
import os, sys, zipfile
parts, out = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(os.path.join(out, "GalaxySMP.mcaddon"), "w", zipfile.ZIP_DEFLATED) as z:
    for f in ("GalaxySMP_Voice_Icons.mcpack", "GalaxySMP_Blocks.mcpack"):
        z.write(os.path.join(parts, f), f)
PY
if [ "${SEPARATE:-}" = "1" ]; then cp "$parts/GalaxySMP_Voice_Icons.mcpack" "$parts/GalaxySMP_Blocks.mcpack" "$out/"; fi
ls -la "$out"/GalaxySMP*
