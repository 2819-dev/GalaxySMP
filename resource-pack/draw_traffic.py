"""Draws the traffic furniture and writes every file it needs in both packs: Traffic Light, Stop Sign, Speed Limit sign and
Street Light. They are the top piece; GalaxyLink (traffic.py) stands them on poles (galaxysmp:street_pole). No recipes: only
admins get them, or the Road Builder places them.

  traffic_light   state galaxysmp:light = "red" | "yellow" | "green"
  speed_limit     state galaxysmp:limit = 20 ... 60 (km/h, LIMITS must match traffic.py; tests/test_traffic.py checks it)
  street_light    state galaxysmp:lit = false | true; its arm reaches out over the road
  stop_sign       no states

The two printed signs are drawn sharper than the blocks around them (SHARP pixels per unit), like the street signs, so they can
be read from a car. Letters: Overpass, an open font made after real road signs.

Usage: python3 draw_traffic.py [--preview out.png]
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

import draw_shop_furniture as S
import draw_street_signs as D
from draw_shop_furniture import MAT, BEVEL, Cube, solid

RP, BP = S.RP, S.BP
SHARP = 8
LIMITS = [20, 30, 40, 50, 60]
RED, WHITE, BLACK = "#b3202a", "#f4f6f5", "#1d2023"
LAMPS = {"red": ("#ff4136", "#4a1917"), "yellow": ("#ffc423", "#4b3a12"), "green": ("#35d36b", "#143d24")}

MAT.update({"signal": solid("#2b2f33"), "signback": solid("#8d9496"), "signred": solid(RED), "signwhite": solid(WHITE), "lampglass": solid("#ffe9b8"),
            "lampglass_off": solid("#c9ccc8")})
BEVEL.update({"signal"})


def text(d, box, words, size, color):
    """Words centred in a box of units, `size` = height of a capital in units."""
    font = D.font_for(size).font_variant(size=D.font_for(size).size * SHARP / D.DPI)
    x0, y0, x1, y1 = font.getbbox(words)
    cap0, cap1 = font.getbbox("H")[1], font.getbbox("H")[3]
    d.text(((box[0] + box[2]) / 2 * SHARP - (x0 + x1) / 2, (box[1] + box[3]) / 2 * SHARP - (cap0 + cap1) / 2), words, font=font, fill=color)


def octagon(w, inset, color, d):
    a, b, c = inset * SHARP, (w - inset) * SHARP - 1, w * SHARP * 0.293
    e = c + inset * SHARP * 0.41
    f = w * SHARP - 1 - e
    d.polygon([(e, a), (f, a), (b, e), (b, f), (f, b), (e, b), (a, f), (a, e)], fill=color)


def stop_plate(back=False):
    im = Image.new("RGBA", (16 * SHARP, 16 * SHARP), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.fontmode = "1"
    octagon(16, 0, "#8d9496" if back else WHITE, d)
    if not back:
        octagon(16, 0.6, RED, d)
        text(d, (0, 0, 16, 16), "STOP", 3.7, WHITE)
    return im


def limit_plate(n):
    im = Image.new("RGBA", (12 * SHARP, 16 * SHARP), WHITE)
    d = ImageDraw.Draw(im)
    d.fontmode = "1"
    d.rectangle([4, 4, 12 * SHARP - 5, 16 * SHARP - 5], outline=BLACK, width=3)
    text(d, (0, 1, 12, 4.4), "SPEED", 2.1, BLACK)
    text(d, (0, 4, 12, 7.4), "LIMIT", 2.1, BLACK)
    text(d, (0, 7.6, 12, 14.8), str(n), 5.0, BLACK)
    return im


POLE = Cube([-1, 0, -1], [2, 16, 2], "streetpole")


def signal(on):
    def lamps(face):
        for i, c in enumerate(("red", "yellow", "green")):
            x, y = 2, 1 + i * 5
            face.rect(x, y, x + 3, y + 3, LAMPS[c][0 if c == on else 1])
    # a hood over each lamp, so it reads from far away
    return [Cube([-4, 0, -4], [8, 16, 5], "signal", decal={"north": lamps}),
            *[Cube([-2.5, 14.5 - 5 * i + 0.5, -6], [5, 0.5, 2], "signal", hide=("south",), bevel=False) for i in range(3)],
            Cube([-1, 0, 1], [2, 14, 1], "streetpole", hide=("north",))]


def plate(w):
    return [Cube([-w / 2, 0, -2], [w, 16, 1], "signback", hide=("up", "down", "east", "west") if w == 16 else ()), Cube([-1, 0, -1], [2, 13, 2], "streetpole", hide=("north",))]


def lamp(on):
    return [Cube([-1, 0, -1], [2, 13, 2], "streetpole"),
            Cube([-1, 13, -13], [2, 1, 14], "streetpole"),
            Cube([-2, 12, -20], [4, 2, 7], "signal", mats={"down": "lampglass" if on else "lampglass_off"})]


FACING = {"box": ([-4, 0, -4], [8, 16, 8]), "sound": "metal", "hardness": 0.8, "light": 0}
BLOCKS = {
    "traffic_light": dict(name="Traffic Light", parts={"": signal("red"), "yellow": signal("yellow"), "green": signal("green")}, map="#2b2f33",
                          state=("galaxysmp:light", {"red": "", "yellow": "yellow", "green": "green"}), glow={"red": 5, "yellow": 5, "green": 5}, **FACING),
    "stop_sign": dict(name="Stop Sign", parts={"": plate(16)}, map=RED, **FACING),
    "speed_limit": dict(name="Speed Limit Sign", parts={"" if n == LIMITS[0] else str(n): plate(12) for n in LIMITS}, map=WHITE,
                        state=("galaxysmp:limit", {n: "" if n == LIMITS[0] else str(n) for n in LIMITS}), **FACING),
    "street_light": dict(name="Street Light", parts={"": lamp(False), "lit": lamp(True)}, map="#8d9496",
                         state=("galaxysmp:lit", {False: "", True: "lit"}), glow={True: 15}, **FACING),
}


def picture_of(key, part, face):
    """The sharp picture on a sign's plate (cube 0), or None."""
    if key == "stop_sign" and face in ("north", "south"):
        return stop_plate(back=face == "south")
    if key == "speed_limit" and face == "north":
        return limit_plate(int(part or LIMITS[0]))


def block_json(key, spec):
    data = S.block_json(key, spec)
    b = data["minecraft:block"]
    b["components"]["minecraft:loot"] = "loot_tables/blocks/street_nothing.json"
    if spec.get("state"):
        name, values = spec["state"]
        b["description"]["states"] = {name: list(values)}
        shown = lambda v: str(v).lower() if isinstance(v, bool) else f"'{v}'" if isinstance(v, str) else str(v)
        b["permutations"] = [
            {"condition": f"q.block_state('minecraft:cardinal_direction') == '{d}' && q.block_state('{name}') == {shown(v)}",
             "components": {"minecraft:transformation": {"rotation": [0, rot, 0]}, "minecraft:geometry": f"geometry.galaxysmp_{key}" + (f"_{part}" if part else ""),
                            "minecraft:light_emission": spec.get("glow", {}).get(v, 0)}}
            for d, rot in S.DIRS for v, part in values.items()]
    return data


def main():
    terrain, blocks_rp, lang_lines, shown = {}, {}, [], []
    for key, spec in BLOCKS.items():
        img, geos = S.build(key, spec)
        if key in ("stop_sign", "speed_limit"):
            img = img.resize((img.width * SHARP, img.height * SHARP), Image.NEAREST)
            for part, geo in geos.items():
                for face, uv in geo["minecraft:geometry"][0]["bones"][0]["cubes"][0]["uv"].items():
                    pic = picture_of(key, part, face)
                    if pic is not None:
                        img.paste(pic, (uv["uv"][0] * SHARP, uv["uv"][1] * SHARP))
        img.save(os.path.join(RP, "textures", "blocks", f"galaxysmp_{key}.png"))
        for part, geo in geos.items():
            D.write(os.path.join(RP, "models", "blocks", f"galaxysmp_{key}" + (f"_{part}" if part else "") + ".geo.json"), geo)
        terrain[f"galaxysmp_{key}"] = {"textures": f"textures/blocks/galaxysmp_{key}"}
        blocks_rp[f"galaxysmp:{key}"] = {"sound": spec["sound"]}
        lang_lines.append(f"tile.galaxysmp:{key}.name={spec['name']}")
        with open(os.path.join(BP, "blocks", f"{key}.json"), "w") as f:
            json.dump(block_json(key, spec), f, indent=2)
        small = img.resize((img.width // SHARP, img.height // SHARP), Image.LANCZOS) if key in ("stop_sign", "speed_limit") else img
        for part in spec["parts"]:
            if key != "speed_limit" or part in ("", "40"):
                shown.append((f"{spec['name']} {part}".strip(), S.faces_for_preview(spec, part, small, geos[part])))
    S.merge_json(os.path.join(RP, "textures", "terrain_texture.json"), "texture_data", terrain)
    S.merge_json(os.path.join(RP, "blocks.json"), None, blocks_rp)
    path = os.path.join(RP, "texts", "en_US.lang")
    lang = [l for l in open(path, encoding="utf-8").read().splitlines() if not any(l.startswith(x.split("=")[0] + "=") for x in lang_lines)] + lang_lines
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lang) + "\n")
    if "--preview" in sys.argv:
        out = sys.argv[sys.argv.index("--preview") + 1]
        S.preview(shown, out, scale=10)
        sheet = Image.new("RGBA", (34 * SHARP * 3, 18 * SHARP * 3), "#7a9a5a")
        for i, p in enumerate((stop_plate(), limit_plate(40))):
            p = p.resize((p.width * 3, p.height * 3), Image.NEAREST)
            sheet.paste(p, (SHARP * 3 * (1 + 18 * i), SHARP * 3), p)
        sheet.save(out.replace(".png", "_signs.png"))


if __name__ == "__main__":
    main()
