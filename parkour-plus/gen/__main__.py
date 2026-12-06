"""Command line:  cd parkour-plus && python3 -m gen --worlds 1        (writes data/levels.js and data/build.js)

  --worlds 1        only World 1 (the default). Others: "1-10", "1,3", "2-4".
  --dry-run         generate and validate everything asked for, write nothing, print the sizes.
  --preview [DIR]   also write PNG previews (default folder: <temp>/parkour-plus-previews).
  --out DIR         where the two .js files go (default: parkour-plus/data).
Worlds that are not built are still listed in levels.js with `levels: []` ("Coming soon" in the menu).
"""
import argparse
import os
import sys
import tempfile
import time

from . import export, hub as hubmod, level as levelmod, preview, validate

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_OUT = os.path.join(os.path.dirname(HERE), "data")
DEFAULT_PREVIEW = os.path.join(tempfile.gettempdir(), "parkour-plus-previews")


def parse_worlds(text):
    worlds = set()
    for part in text.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            worlds.update(range(int(a), int(b) + 1))
        else:
            worlds.add(int(part))
    bad = [w for w in worlds if not 1 <= w <= 10]
    if bad or not worlds:
        raise SystemExit("--worlds must be numbers from 1 to 10 (got %r)" % text)
    return sorted(worlds)


def generate(worlds, log=None):
    """Build the hub and every level of the given worlds. Returns (hub, [levels])."""
    levels = []
    for w in worlds:
        for i in range(1, 11):
            t = time.time()
            lvl = levelmod.generate_level(w, i)
            levels.append(lvl)
            if log:
                log("  World %d Level %2d  %-20s %3d surfaces, %4d boxes, seed %d (%.1fs)"
                    % (w, i, lvl.name, len(lvl.surfaces), len(lvl.canvas.ops), lvl.attempt, time.time() - t))
    hub = hubmod.Hub({l.id for l in levels})
    validate.validate_hub(hub)
    return hub, levels


def main(argv=None):
    ap = argparse.ArgumentParser(prog="python3 -m gen", description="Parkour Plus map generator")
    ap.add_argument("--worlds", default="1", help='which worlds to build: "1", "1-10", "1,3-4" (default 1)')
    ap.add_argument("--out", default=DEFAULT_OUT, help="folder for levels.js and build.js")
    ap.add_argument("--dry-run", action="store_true", help="generate and validate only; write nothing")
    ap.add_argument("--preview", nargs="?", const=DEFAULT_PREVIEW, default=None, help="write PNG previews to this folder")
    args = ap.parse_args(argv)
    worlds = parse_worlds(args.worlds)
    t0 = time.time()
    print("Generating World%s %s ..." % ("s" if len(worlds) > 1 else "", ",".join(map(str, worlds))))
    hub, levels = generate(worlds, log=print)
    data = export.levels_data(hub, levels)
    build = export.build_data(hub, levels)
    print("Hub: %d boxes. Levels: %d. Total boxes: %d. Palette: %d blocks, %d states."
          % (len(build["steps"][0]["boxes"]), len(levels), export.box_count(build), len(build["palette"]), len(build["states"])))
    if args.preview:
        os.makedirs(args.preview, exist_ok=True)
        for w in worlds:
            wl = [l for l in levels if l.world == w]
            for l in wl:
                preview.save_level(l, args.preview)
            th = wl[0].theme
            preview.contact_sheet(wl, os.path.join(args.preview, "world%d_sheet.png" % w), "World %d: %s" % (w, th.name))
        preview.hub_view(hub, os.path.join(args.preview, "hub.png"))
        print("Previews written to %s" % args.preview)
    if args.dry_run:
        text_l = export.js_text(data, "levels.js", "")
        text_b = export.js_text(build, "build.js", "")
        print("Dry run: levels.js would be %d bytes, build.js %d bytes (%.2f MB together). Nothing written."
              % (len(text_l.encode()), len(text_b.encode()), (len(text_l.encode()) + len(text_b.encode())) / 1e6))
    else:
        os.makedirs(args.out, exist_ok=True)
        a = export.write_levels_js(os.path.join(args.out, "levels.js"), data)
        b = export.write_build_js(os.path.join(args.out, "build.js"), build)
        print("Wrote %s (%d bytes) and %s (%d bytes)." % (os.path.join(args.out, "levels.js"), a, os.path.join(args.out, "build.js"), b))
    print("Done in %.0fs." % (time.time() - t0))
    return 0


if __name__ == "__main__":
    sys.exit(main())
