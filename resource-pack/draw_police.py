"""Draws the Police and Court furniture and writes every file it needs in both packs.

Police station
  Police Desk     the front desk: a navy counter with a blue and white check band and a computer on top. Tapping it opens
                  the police station (pay fines, report a crime, officers' tools). Released prisoners walk out here.
  Jail Bunk       a steel bunk with a thin grey mattress. Each one is a jail cell: a jailed player is put on a free bunk
                  near the arresting officer and can't walk more than a few blocks from it until their time is up.
  Cell Door       steel bars that open and close. Only police officers and staff can open one; stack two for a full door.
  Wanted Board    a cork board for a wall with wanted posters. Tapping it shows who is wanted (overdue fines, sentences).
  Police Barrier  a striped barrier on two legs (decoration, for crime scenes and road blocks).
Courthouse
  Judge's Bench   a raised dark-wood bench with a gold nameplate and a gavel. Tapping it opens the court: judges see the
                  cases waiting for them; everyone else can file a case or follow theirs.
  Witness Stand   a small wood box with a rail and a microphone. Tapping it lets a player give a statement in a case.
  Court Bench     a wooden pew for the public gallery (decoration).

Same texture rules as the Shop Furniture (draw_shop_furniture.py, whose helpers this uses): one texel per model unit,
16 x 16 material tiles placed at their real spot in the block, small palettes, light from the top left.
The front of each model is -z (north), which turns to face the player when placed.

No crafting recipe: staff place them (/police setup > Get furniture, the Creative inventory, or /give @s galaxysmp:police_desk).

Usage: python3 draw_police.py [--preview out.png]
Writes:  resource-pack/src/textures/blocks/galaxysmp_<key>.png, src/models/blocks/galaxysmp_<key>[_open].geo.json,
         behavior-pack/src/blocks/<key>.json; terrain_texture.json, blocks.json and en_US.lang get their entries.
"""
import json
import os
import sys

import draw_shop_furniture as S
from draw_shop_furniture import MAT, BEVEL, Cube, speckle_tile, plank_tile, turn_open

RP, BP = S.RP, S.BP

MAT.update({
    "policenavy": speckle_tile(["#1b2a55", "#18264d", "#1f305e", "#152147"], "policenavy"),
    "policeblue": speckle_tile(["#2457eb", "#2150d9", "#2a5ff2", "#1d48c4"], "policeblue", (74, 12, 10, 4)),
    "darkwood": plank_tile(["#5a3a22", "#664329", "#4d311c", "#3e2716"], "darkwood"),
    "oak": plank_tile(["#9c7446", "#a87e4e", "#8c673d", "#765632"], "oak"),
    "bars": speckle_tile(["#5d636b", "#575d65", "#646a72", "#50555c"], "bars"),
    "mattress": speckle_tile(["#9aa1a8", "#949ba2", "#a1a8af", "#8c939a"], "mattress", (76, 10, 9, 5)),
    "cork": speckle_tile(["#b98a5a", "#ad7f50", "#c49565", "#a07447"], "cork", (60, 16, 14, 10)),
    "paper": speckle_tile(["#efeae0", "#e8e2d6", "#f5f1ea"], "paper", (80, 12, 8)),
    "stripe": speckle_tile(["#e9ebee", "#e3e5e9", "#f0f2f4"], "stripe", (80, 12, 8)),
    "orange": speckle_tile(["#e2702b", "#d66726", "#ec7b35", "#c85d21"], "orange"),
})
BEVEL.update({"policenavy", "policeblue", "darkwood", "oak", "mattress", "cork"})


# ---------------------------------------------------------------- decals
def check_band(face):
    """The police check band: two rows of blue and white squares along the top of the desk's front."""
    for x in range(face.w):
        for y in (1, 2):
            face.px(x, y, "#2457eb" if (x // 2 + y) % 2 else "#f4f6fb")
    face.rect(0, 3, face.w - 1, 3, "#c9cdd3")
    for x in range(4, face.w - 2, 6):
        face.rect(x, 6, x, face.h - 2, "#16234a")     # panel seams


def desk_back(face):
    face.rect(2, 2, face.w - 3, 4, "#16234a")         # a drawer
    face.rect(face.w // 2 - 1, 3, face.w // 2, 3, "#c9cdd3")
    face.rect(1, 8, face.w - 2, 8, "#16234a")         # a shelf


def monitor_screen(face):
    """The desk computer's screen, seen by the officer: a dark bezel, a blue screen and two lines of text."""
    face.rect(0, 0, face.w - 1, face.h - 1, "#0b1020")
    face.rect(1, 1, face.w - 2, face.h - 2, "#1d4fd6")
    face.rect(2, 2, face.w - 3, 2, "#9cc0ff")
    face.rect(2, 4, face.w - 5, 4, "#6f9cf5")


def monitor_back(face):
    face.rect(0, 0, face.w - 1, face.h - 1, "#2a2c30")
    face.px(face.w // 2, face.h // 2, "#4fd38a")


def bars_face(face):
    """Cell bars: an empty frame with a vertical bar every 3 px and a cross bar in the middle."""
    for y in range(face.h):
        for x in range(face.w):
            edge = x in (0, face.w - 1) or y in (0, face.h - 1) or y == face.h // 2
            if not edge and x % 3 != 1:
                face.px(x, y, (0, 0, 0, 0))


def bars_lock(face):
    face.rect(face.w - 4, face.h // 2 - 1, face.w - 2, face.h // 2 + 1, "#2a2c30")
    face.px(face.w - 3, face.h // 2, "#f2c94c")


def mattress_top(face):
    face.rect(0, 0, face.w - 1, 2, "#e2e4e5")          # a flat pillow
    face.rect(0, 3, face.w - 1, 3, "#8c939a")


def board_face(face):
    """Wanted posters on a cork board: three papers with a dark 'photo' and two text lines, and a red WANTED strip."""
    w, h = face.w, face.h
    for i, x0 in enumerate((1, 6, 11)):
        if x0 + 4 > w - 1:
            break
        y0 = 2 if i != 1 else 3
        face.rect(x0, y0, x0 + 3, y0 + 7, "#efeae0")
        face.rect(x0, y0, x0 + 3, y0, "#c4352f")             # WANTED strip
        face.rect(x0 + 1, y0 + 2, x0 + 2, y0 + 4, "#3a3f47")  # the photo
        face.rect(x0, y0 + 6, x0 + 3, y0 + 6, "#9aa1a8")      # a line of text
        face.px(x0 + 1, y0 - 1 if y0 > 0 else y0, "#c4352f")  # a pin
    face.rect(2, h - 4, w - 3, h - 3, "#efeae0")             # a notice along the bottom
    face.rect(3, h - 4, w - 6, h - 4, "#9aa1a8")


def frame_edge(face):
    for x in range(face.w):
        face.px(x, 0, "#4d311c")
        face.px(x, face.h - 1, "#3e2716")


def stripes(face):
    """Red and white diagonal stripes, like a road barrier."""
    for y in range(face.h):
        for x in range(face.w):
            face.px(x, y, "#c4352f" if ((x + y) // 3) % 2 else "#f0f2f4")


def bench_front(face):
    """The judge's bench front: raised panels and a gold nameplate in the middle."""
    w, h = face.w, face.h
    for x0 in (1, w - 6):
        face.rect(x0, 4, x0 + 4, h - 3, "#4d311c")
        face.rect(x0 + 1, 5, x0 + 3, h - 4, "#664329")
    face.rect(w // 2 - 3, 2, w // 2 + 2, 3, "#f2c94c")      # nameplate
    face.rect(w // 2 - 2, 2, w // 2 + 1, 2, "#d4a62c")
    face.rect(w // 2 - 1, 6, w // 2, h - 3, "#4d311c")       # a centre seam


def stand_front(face):
    w, h = face.w, face.h
    face.rect(1, 2, w - 2, h - 2, "#664329")
    face.rect(2, 3, w - 3, h - 3, "#5a3a22")
    face.rect(w // 2 - 1, 4, w // 2, 5, "#f2c94c")           # a small seal


def pew_back(face):
    for x in range(2, face.w - 2, 4):
        face.rect(x, 1, x, face.h - 2, "#765632")


# ---------------------------------------------------------------- the blocks
def police_desk():
    return [
        Cube([-8, 0, -6], [16, 1, 13], "black", hide=("down",)),
        Cube([-8, 1, -7], [16, 12, 15], "policenavy", decal={"north": check_band, "south": desk_back}, hide=("down",)),
        Cube([-8, 13, -8], [16, 1, 16], "quartz"),
        # the computer: a screen facing the officer (south) on a small stand, and a keyboard
        Cube([-1, 14, 2], [2, 1, 2], "black", hide=("down",)),
        Cube([-4, 15, 2], [8, 6 - 1, 1], "black", decal={"south": monitor_screen, "north": monitor_back}, hide=("down",)),
        Cube([-3, 14, 4], [6, 1, 2], "steel", hide=("down",)),
    ]


def jail_bunk():
    leg = ("down",)
    return [
        Cube([-8, 0, -8], [1, 6, 1], "bars", hide=leg), Cube([7, 0, -8], [1, 6, 1], "bars", hide=leg),
        Cube([-8, 0, 7], [1, 6, 1], "bars", hide=leg), Cube([7, 0, 7], [1, 6, 1], "bars", hide=leg),
        Cube([-8, 3, -7], [16, 1, 14], "bars"),                                       # the frame
        Cube([-7, 4, -7], [14, 2, 14], "mattress", decal={"up": mattress_top}),       # a thin mattress, the pillow at the head (north)
        Cube([-8, 6, -8], [16, 3, 1], "bars", hide=("down",)),                         # a rail at the head
    ]


def cell_door():
    """Closed: a frame of bars across the north side of the block (like the Glass Door, 3 px from the edge).
    Open: the same panel swung back along the west edge (turn_open)."""
    c = [Cube([-8, 0, -8], [16, 16, 2], "bars", decal={"north": bars_face, "south": bars_face}),
         # the lock box sits on the inside face (south), out of reach from the corridor
         Cube([4, 7, -6], [3, 3, 1], "black", hide=("up", "down"), decal={"south": bars_lock})]
    for cube in c:
        cube.bevel = False
    return c


def wanted_board():
    return [
        Cube([-8, 1, 6], [16, 14, 2], "cork", decal={"north": board_face}, hide=("south",)),
        Cube([-8, 15, 6], [16, 1, 2], "darkwood", hide=("south",)),
        Cube([-8, 0, 6], [16, 1, 2], "darkwood", hide=("south", "down")),
    ]


def police_barrier():
    return [
        Cube([-7, 0, -1], [1, 10, 2], "black", hide=("down",)), Cube([6, 0, -1], [1, 10, 2], "black", hide=("down",)),
        Cube([-8, 0, -3], [3, 1, 6], "black"), Cube([5, 0, -3], [3, 1, 6], "black"),     # feet
        Cube([-8, 8, -1], [16, 4, 1], "stripe", decal={"north": stripes, "south": stripes}),
        Cube([-6, 4, -1], [12, 1, 1], "orange", hide=("down",)),
    ]


def judge_bench():
    return [
        Cube([-8, 0, -7], [16, 14, 15], "darkwood", decal={"north": bench_front}, hide=("down",)),
        Cube([-8, 14, -8], [16, 2, 16], "darkwood", decal={f: frame_edge for f in ("north", "east", "west")}),
        # the gavel and its block, on the judge's side
        Cube([2, 16, 1], [3, 1, 3], "darkwood", hide=("down",)),
        Cube([3, 17, 0], [1, 1, 5], "oak", hide=("down",)),
        Cube([2, 17, 3], [3, 2, 2], "darkwood", hide=("down",)),
        # a nameplate stand facing the court
        Cube([-6, 16, -7], [6, 2, 1], "gold", hide=("down",)),
    ]


def witness_stand():
    return [
        Cube([-7, 0, -7], [14, 8, 1], "darkwood", decal={"north": stand_front}, hide=("down",)),
        Cube([-7, 0, -6], [1, 8, 13], "darkwood", hide=("down",)), Cube([6, 0, -6], [1, 8, 13], "darkwood", hide=("down",)),
        Cube([-8, 8, -8], [16, 1, 3], "oak"),                                          # the rail
        Cube([-8, 8, -5], [1, 1, 12], "oak"), Cube([7, 8, -5], [1, 1, 12], "oak"),
        Cube([-6, 0, -6], [12, 1, 12], "oak", hide=("down",)),                         # the floor of the box
        # the microphone on the rail
        Cube([0, 9, -7], [1, 3, 1], "black", hide=("down",)),
        Cube([0, 12, -6], [1, 1, 1], "steel"),
    ]


def court_bench():
    return [
        Cube([-8, 0, -4], [1, 6, 8], "oak", hide=("down",)), Cube([7, 0, -4], [1, 6, 8], "oak", hide=("down",)),
        Cube([-7, 5, -5], [14, 1, 8], "oak"),                                          # the seat
        Cube([-8, 6, 3], [16, 8, 2], "oak", decal={"north": pew_back}, hide=("down",)),   # the back
        Cube([-8, 14, 3], [16, 1, 2], "darkwood"),
    ]


BLOCKS = {
    "police_desk": dict(name="Police Desk", parts={"": police_desk()}, box=([-8, 0, -8], [16, 16, 16]), light=2, sound="stone", hardness=2.0, map="#1b2a55"),
    "jail_bunk": dict(name="Jail Bunk", parts={"": jail_bunk()}, box=([-8, 0, -8], [16, 9, 16]), light=0, sound="metal", hardness=2.0, map="#5d636b"),
    "cell_door": dict(name="Cell Door", parts={"": cell_door(), "open": [turn_open(c) for c in cell_door()]},
                      box=([-8, 0, -8], [16, 16, 2]), open_box=([-7, 0, -8], [3, 16, 16]), light=0, sound="metal", hardness=3.0, map="#5d636b"),
    "wanted_board": dict(name="Wanted Board", parts={"": wanted_board()}, box=([-8, 0, 6], [16, 16, 2]), light=0, sound="wood", hardness=1.0, map="#b98a5a"),
    "police_barrier": dict(name="Police Barrier", parts={"": police_barrier()}, box=([-8, 0, -3], [16, 16, 6]), light=0, sound="metal", hardness=1.0, map="#c4352f"),
    "judge_bench": dict(name="Judge's Bench", parts={"": judge_bench()}, box=([-8, 0, -8], [16, 16, 16]), light=0, sound="wood", hardness=2.0, map="#5a3a22"),
    "witness_stand": dict(name="Witness Stand", parts={"": witness_stand()}, box=([-8, 0, -8], [16, 9, 16]), light=0, sound="wood", hardness=2.0, map="#5a3a22"),
    "court_bench": dict(name="Court Bench", parts={"": court_bench()}, box=([-8, 0, -5], [16, 15, 10]), light=0, sound="wood", hardness=2.0, map="#9c7446"),
}


def cell_door_json(spec):
    """The Cell Door: like every other block here, plus a galaxysmp:open state that swaps the model and the box."""
    out = S.block_json("cell_door", spec)
    blk = out["minecraft:block"]
    blk["description"]["states"] = {"galaxysmp:open": [False, True]}
    perms = []
    for d, rot in S.DIRS:
        for open_ in (False, True):
            box = S.box_comp(spec["open_box"] if open_ else spec["box"])
            perms.append({"condition": f"q.block_state('minecraft:cardinal_direction') == '{d}' && q.block_state('galaxysmp:open') == {str(open_).lower()}",
                          "components": {"minecraft:transformation": {"rotation": [0, rot, 0]},
                                         "minecraft:geometry": "geometry.galaxysmp_cell_door" + ("_open" if open_ else ""),
                                         "minecraft:material_instances": {"*": {"texture": "galaxysmp_cell_door", "render_method": "alpha_test"}},
                                         "minecraft:collision_box": box, "minecraft:selection_box": box}})
    blk["permutations"] = perms
    return out


def main():
    prev_path = sys.argv[sys.argv.index("--preview") + 1] if "--preview" in sys.argv else None
    terrain, blocks_rp, lang_lines, shown = {}, {}, [], []
    for key, spec in BLOCKS.items():
        img, geos = S.build(key, spec)
        img.save(os.path.join(RP, "textures", "blocks", f"galaxysmp_{key}.png"))
        for part, geo in geos.items():
            with open(os.path.join(RP, "models", "blocks", f"galaxysmp_{key}" + (f"_{part}" if part else "") + ".geo.json"), "w") as f:
                json.dump(geo, f, indent=1)
        terrain[f"galaxysmp_{key}"] = {"textures": f"textures/blocks/galaxysmp_{key}"}
        blocks_rp[f"galaxysmp:{key}"] = {"sound": spec["sound"]}
        lang_lines.append(f"tile.galaxysmp:{key}.name={spec['name']}")
        data = cell_door_json(spec) if key == "cell_door" else S.block_json(key, spec)
        with open(os.path.join(BP, "blocks", f"{key}.json"), "w") as f:
            json.dump(data, f, indent=2)
        for part in spec["parts"]:
            shown.append((spec["name"] + (" (open)" if part else ""), S.faces_for_preview(spec, part, img, geos[part])))
    S.merge_json(os.path.join(RP, "textures", "terrain_texture.json"), "texture_data", terrain)
    S.merge_json(os.path.join(RP, "blocks.json"), None, blocks_rp)
    lang_path = os.path.join(RP, "texts", "en_US.lang")
    lang = open(lang_path, encoding="utf-8").read().splitlines()
    lang = [l for l in lang if not any(l.startswith(x.split("=")[0] + "=") for x in lang_lines)]
    lang += lang_lines
    with open(lang_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lang) + "\n")
    if prev_path:
        S.preview(shown, prev_path, scale=14)
    print("wrote", len(BLOCKS), "police and court blocks")


if __name__ == "__main__":
    main()
