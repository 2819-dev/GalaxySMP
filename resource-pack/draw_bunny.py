"""Draws the GalaxySMP Bunny (galaxysmp:bunny): six coat textures and the model, from one place.

    python3 draw_bunny.py        (run from anywhere; no arguments)

Writes   src/textures/entity/galaxysmp_bunny_<coat>.png   white, brown, grey, caramel, black, spotted  (64 x 32 each, the SAME layout)
         src/models/entity/bunny.geo.json                 geometry.galaxysmp_bunny
It does NOT write the client entity, the animations, the animation controller or the render controller (small hand-written files:
src/entity/bunny.entity.json, src/animations/bunny.animation.json, src/animation_controllers/bunny.animation_controllers.json,
src/render_controllers/bunny.render_controllers.json); at the end this script only CHECKS that every bone the animation file moves exists.

The coat order is the variant number: 0 white, 1 brown, 2 grey, 3 caramel, 4 black, 5 spotted (render controller: Array.coats[query.variant]).

The look: a small chubby bunny.  Big round head (wider than the body), two tall ears with a pink inside (the left tip flops over),
big glossy eyes set low, a tiny pink nose, little paws, a round cotton tail.  Plain and natural: warm fur colours, no space theme.
Art rules: hard pixel edges, light from the top left, 4 tones per material (highlight, base, shade, deep: the *_FUR ramps below), cubes are axis-aligned (no cube rotation).

How the painting works: every cube has a normal Minecraft box-UV layout.  For each texel the script works out WHERE on the model
that texel sits (texel_pos), so a marking (the brown patches of the spotted coat, the cream belly) is drawn as a 3D shape and
continues correctly over the edges of the cubes.
"""
import json
import os

from pixelkit import Canvas, bone, cube_box, hx, mix, write_geo

HERE = os.path.dirname(os.path.abspath(__file__))
TEX = os.path.join(HERE, "src", "textures", "entity")
GEO = os.path.join(HERE, "src", "models", "entity")
ANIM = os.path.join(HERE, "src", "animations", "bunny.animation.json")

TEX_W, TEX_H = 64, 32                                   # every coat is a 64 x 32 texture (the same size as the dumpling's)


# ======================================================================================================== THE MODEL
# Bones: name -> (parent, pivot).  The animations move these by name, so do not rename them.
#   root
#    +- body ---- head ---- nose
#    |    |         +------ left_ear  --- left_ear_tip        (right_ear / right_ear_tip the same)
#    |    +- left_front_paw, right_front_paw, tail
#    +- left_back_foot, right_back_foot                        (thigh and long foot in one bone: it swings from the hip)
# Left is +x (like the penguin's left_foot), the bunny looks toward -z.
BONES = {
    "root":             (None,         (0, 0, 0)),
    "body":             ("root",       (0, 2, 3)),              # breathing grows/shrinks the body from its underside
    "head":             ("body",       (0, 3, -3)),
    "nose":             ("head",       (0, 4.5, -7.5)),
    "left_ear":         ("head",       (2.5, 9.5, -3.5)),
    "left_ear_tip":     ("left_ear",   (3.5, 13.5, -3.5)),      # the tip sits one pixel further out, so it turns around its own middle
    "right_ear":        ("head",       (-2.5, 9.5, -3.5)),
    "right_ear_tip":    ("right_ear",  (-2.5, 13.5, -3.5)),
    "left_front_paw":   ("body",       (2, 3, -5)),
    "right_front_paw":  ("body",       (-2, 3, -5)),
    "tail":             ("body",       (0, 4.5, 5.5)),
    "left_back_foot":   ("root",       (4.5, 4, 3.5)),
    "right_back_foot":  ("root",       (-4.5, 4, 3.5)),
}

# Cubes: name -> (bone, origin, size).  Sizes are whole numbers (box UV).  x is left/right, y is up, z is back (the face is at -z).
CUBES = {
    "head":            ("head",            (-5, 2, -7),      (10, 8, 7)),
    "body":            ("body",            (-4, 1.5, -2),    (8, 7, 8)),
    "rump":            ("body",            (-3, 8.5, 0),     (6, 1, 5)),         # the little arch of the back
    "nose":            ("nose",            (-1, 4, -8),      (2, 1, 1)),
    "left_ear":        ("left_ear",        (1, 9.5, -4.5),   (3, 4, 2)),
    "left_ear_tip":    ("left_ear_tip",    (2, 13.5, -4.5),  (3, 2, 2)),         # one pixel further out: the floppy ear
    "left_ear_cap":    ("left_ear_tip",    (3, 15.5, -4.5),  (1, 1, 2)),         # the rounded top of the ear
    "right_ear":       ("right_ear",       (-4, 9.5, -4.5),  (3, 4, 2)),
    "right_ear_tip":   ("right_ear_tip",   (-4, 13.5, -4.5), (3, 2, 2)),
    "right_ear_cap":   ("right_ear_tip",   (-3, 15.5, -4.5), (1, 1, 2)),
    "left_front_paw":  ("left_front_paw",  (1, 0, -6),       (2, 3, 2)),
    "right_front_paw": ("right_front_paw", (-3, 0, -6),      (2, 3, 2)),
    "tail":            ("tail",            (-2, 2.5, 5.5),   (4, 4, 2)),
    "tail_puff":       ("tail",            (-1, 3.5, 7.5),   (2, 2, 1)),
    "left_thigh":      ("left_back_foot",  (3.5, 1, 0.5),    (2, 6, 6)),
    "left_foot":       ("left_back_foot",  (3, 0, 0),        (3, 2, 5)),
    "right_thigh":     ("right_back_foot", (-5.5, 1, 0.5),   (2, 6, 6)),
    "right_foot":      ("right_back_foot", (-6, 0, 0),       (3, 2, 5)),
}
# the order the cubes are placed on the texture (it decides the layout, so keep it)
LAYOUT_ORDER = ["head", "body", "left_thigh", "right_thigh", "left_foot", "right_foot", "rump", "tail", "left_front_paw",
                "right_front_paw", "left_ear", "right_ear", "left_ear_tip", "right_ear_tip", "left_ear_cap", "right_ear_cap", "tail_puff", "nose"]

FACES = ("north", "south", "east", "west", "up", "down")
NORMALS = {"north": (0, 0, -1), "south": (0, 0, 1), "east": (1, 0, 0), "west": (-1, 0, 0), "up": (0, 1, 0), "down": (0, -1, 0)}


def texel_pos(cube, face, x, y):
    """Where in the model (x, y, z) the centre of texel (x, y) of this face is.  Faces are seen from the outside, upright, not mirrored:
    north u -> -x, south u -> +x, east u -> -z, west u -> +z, up: top of the picture is the back and u -> -x, down: top is the front."""
    (ox, oy, oz), (w, h, d) = cube["origin"], cube["size"]
    x1, y1, z1 = ox + w, oy + h, oz + d
    if face == "north":
        return x1 - (x + .5), y1 - (y + .5), oz
    if face == "south":
        return ox + x + .5, y1 - (y + .5), z1
    if face == "east":
        return x1, y1 - (y + .5), z1 - (x + .5)
    if face == "west":
        return ox, y1 - (y + .5), oz + x + .5
    if face == "up":
        return x1 - (x + .5), y1, z1 - (y + .5)
    return x1 - (x + .5), oy, oz + y + .5                    # down


def build_cubes(canvas):
    """Lay every cube out on the texture (always in the same order, so every coat has the same layout)."""
    cubes = {}
    for name in LAYOUT_ORDER:
        bone_name, origin, size = CUBES[name]
        cubes[name] = {"name": name, "bone": bone_name, "origin": origin, "size": size, "faces": canvas.box(None, None, *size, name)}
    return cubes


def geometry(cubes):
    bones = []
    for name, (parent, pivot) in BONES.items():
        mine = [cube_box(c["origin"], c["size"], c["faces"]) for c in cubes.values() if c["bone"] == name]
        bones.append(bone(name, parent, pivot, mine))
    return bones


# ======================================================================================================== THE COATS
def ramp(*hexes):
    return [hx(h) for h in hexes]          # [highlight, base, shade, deep]


WHITE_FUR = ramp("#ffffff", "#f7f3ef", "#e3dbdc", "#c8bec6")
CREAM_FUR = ramp("#fffaf0", "#f5e8d0", "#dfc9a6", "#c0a584")
BROWN_FUR = ramp("#b88a5c", "#9a6b44", "#7c5036", "#5c3b29")
GREY_FUR = ramp("#c9c7ce", "#aaa8b2", "#8b8995", "#6b6976")
CARAMEL_FUR = ramp("#f3c585", "#dca460", "#be8449", "#94622f")
BLACK_FUR = ramp("#665f74", "#4b4658", "#38343f", "#27242f")
PATCH_FUR = ramp("#b88a5c", "#a1724a", "#835638", "#613f2c")      # the brown patches of the spotted coat

EYE, EYE_GLINT, EYE_SHINE = hx("#241a26"), hx("#6a4f6a"), hx("#ffffff")
BLUSH = hx("#ff9db4")
MOUTH = hx("#a85a72")

# per coat: fur = the body fur, light = muzzle / belly / paws, tail = the cotton tail, ear = the pink inside of the ears, nose = nose colour
COATS = [
    dict(name="white",   fur=WHITE_FUR,   light=WHITE_FUR, tail=WHITE_FUR, ear=hx("#f7b4c6"), nose=hx("#f48aa8"), belly=False),
    dict(name="brown",   fur=BROWN_FUR,   light=CREAM_FUR, tail=CREAM_FUR, ear=hx("#e6a1a2"), nose=hx("#d9808c"), belly=True, paws=True),
    dict(name="grey",    fur=GREY_FUR,    light=WHITE_FUR, tail=WHITE_FUR, ear=hx("#f0a9bb"), nose=hx("#e98ba0"), belly=True, paws=True),
    dict(name="caramel", fur=CARAMEL_FUR, light=CREAM_FUR, tail=CREAM_FUR, ear=hx("#f6b39c"), nose=hx("#e98598"), belly=True, paws=True),
    dict(name="black",   fur=BLACK_FUR,   light=WHITE_FUR, tail=WHITE_FUR, ear=hx("#c76b86"), nose=hx("#e8909f"), belly=False),
    dict(name="spotted", fur=WHITE_FUR,   light=WHITE_FUR, tail=WHITE_FUR, ear=hx("#f7b4c6"), nose=hx("#f48aa8"), belly=False, patches=True),
]


# ---------------------------------------------------------------- tiny deterministic noise (no random module: every run is identical)
def hash01(*ints):
    h = 2166136261
    for v in ints:
        h = ((h ^ (v & 0xFFFFFFFF)) * 16777619) & 0xFFFFFFFF
    h ^= h >> 15
    h = (h * 2246822519) & 0xFFFFFFFF
    h ^= h >> 13
    return (h & 0xFFFF) / 65535.0


# The brown patches of the spotted coat: (centre x, y, z), (half size x, y, z).  Each is a rounded block, so its edge is clean on every
# cube it crosses: a patch over the left eye, a saddle on the back that runs down the sides, a spot on the right haunch, a brown right ear.
# (Left is +x.)
PATCHES = [((2.7, 7.4, -5.0), (2.9, 2.5, 2.5)),
           ((-0.5, 8.0, 2.5), (3.7, 2.4, 3.0)), ((2.6, 6.2, 4.6), (2.2, 2.0, 2.0)),
           ((-5.0, 4.0, 3.8), (1.8, 2.6, 2.6)),
           ((-2.5, 13.5, -3.5), (2.2, 4.4, 1.8))]


def in_patch(p):
    for (cx, cy, cz), (hx_, hy, hz) in PATCHES:
        if ((p[0] - cx) / hx_) ** 4 + ((p[1] - cy) / hy) ** 4 + ((p[2] - cz) / hz) ** 4 < 1:
            return True
    return False


# ======================================================================================================== PAINTING
def tone_of(cube, face, x, y, w, h):
    """Which of the 4 fur tones (0 highlight .. 3 deep) a texel gets from the light (top left): top bright, front base, far side shaded."""
    base = {"up": 0, "north": 1, "east": 1, "west": 2, "south": 2, "down": 3}[face]
    if face in ("north", "east", "west", "south") and h > 2:
        if y == 0:
            base -= 1                                          # light rim on the top edge
        elif y == h - 1:
            base += 1                                          # darker rim along the bottom edge
    return max(0, min(3, base))


def ramp_at(coat, cube, p):
    """The colour ramp used at point p of a cube: patch, belly, paws or plain fur."""
    name = cube["name"]
    if name in ("tail", "tail_puff"):
        return coat["tail"]
    if coat.get("patches") and name != "nose" and in_patch(p):
        return PATCH_FUR
    if coat.get("paws") and name.endswith("front_paw"):
        return coat["light"]
    if coat.get("belly") and name == "body" and p[1] < 3.6:
        return coat["light"]                                   # a pale underside
    return coat["fur"]


def paint_fur(coat, cubes):
    """Every texel of every cube: light tone from its face, a few fur flecks, the right ramp for its place on the model."""
    for ci, cube in enumerate(cubes.values()):
        for fi, face in enumerate(FACES):
            reg = cube["faces"][face]
            for y in range(reg.h):
                for x in range(reg.w):
                    t = tone_of(cube, face, x, y, reg.w, reg.h)
                    r = hash01(ci, fi, x, y)
                    if cube["name"] == "head" and face == "north":
                        r = 0.5                                # keep the face itself clean: no fur flecks around the eyes
                    if r < 0.05:
                        t = max(0, t - 1)                      # a fleck of lighter fur
                    elif r > 0.95:
                        t = min(3, t + 1)                      # a fleck of darker fur
                    reg.px(x, y, ramp_at(coat, cube, texel_pos(cube, face, x, y))[t])


def paint_face(coat, cubes):
    """The face on the front of the head (10 x 8): big glossy eyes set low, a pale muzzle, a pink nose spot, a tiny smile, blush."""
    f = cubes["head"]["faces"]["north"]
    fur, light = coat["fur"], coat["light"]
    # the pale muzzle: a rounded patch around the nose and mouth (for the black bunny this is the white nose patch)
    for row, (x0, x1) in {4: (4, 5), 5: (3, 6), 6: (3, 6), 7: (3, 6)}.items():
        for x in range(x0, x1 + 1):
            tone = 1 if row < 7 else 2
            f.px(x, row, light[tone] if coat["name"] != "white" and coat["name"] != "spotted" else WHITE_FUR[tone])
    # eyes: 2 wide, 3 tall, a white shine top left, a soft glint bottom right
    for ex in (2, 6):
        f.rect(ex, 2, ex + 1, 4, EYE)
        f.px(ex, 2, EYE_SHINE)
        f.px(ex + 1, 4, EYE_GLINT)
    # blush: two soft pink pixels on each cheek, out at the edge so they do not run into the nose
    for bx, by in ((1, 5), (1, 6), (8, 5), (8, 6)):
        f.px(bx, by, mix(f.get(bx, by), BLUSH, 0.55))
    # the pink nose is a little cube in front of (4..5, 5); paint the face behind it pink too.  Under it a one pixel smile.
    f.px(4, 5, coat["nose"]); f.px(5, 5, coat["nose"])
    mouth = mix(MOUTH, light[1], 0.2)
    f.px(3, 6, mouth); f.px(6, 6, mouth)
    f.px(4, 7, mouth); f.px(5, 7, mouth)


def paint_nose(coat, cubes):
    n = cubes["nose"]["faces"]
    n["up"].fill(mix(coat["nose"], (255, 255, 255), 0.35))
    n["north"].fill(coat["nose"])
    n["east"].fill(mix(coat["nose"], (120, 40, 80), 0.18)); n["west"].fill(mix(coat["nose"], (120, 40, 80), 0.28))
    n["south"].fill(mix(coat["nose"], (120, 40, 80), 0.28)); n["down"].fill(mix(coat["nose"], (120, 40, 80), 0.4))


def paint_ears(coat, cubes):
    """Pink inside on the FRONT of each ear (a 1 pixel stripe with a pale fringe), fur outside.  The ear is a 3 wide base, a 3 wide tip and a
    1 wide cap, so the top is rounded from every side."""
    for side in ("left", "right"):
        base, tip, cap = (cubes[f"{side}_ear{part}"]["faces"] for part in ("", "_tip", "_cap"))
        pink, pale = coat["ear"], mix(coat["ear"], (255, 255, 255), 0.45)
        # front (north): base is 3 x 4, tip is 3 x 2.  Pink centre column; the lowest base pixel fades into the head's fur
        for y in range(4):
            base["north"].px(1, y, pink if y < 3 else mix(pink, base["north"].get(1, y), 0.4))
            if y in (1, 2):
                base["north"].px(0, y, mix(base["north"].get(0, y), pale, 0.3)); base["north"].px(2, y, mix(base["north"].get(2, y), pale, 0.3))
        tip["north"].px(1, 0, pink); tip["north"].px(1, 1, pink)
        cap["north"].px(0, 0, mix(pink, cap["north"].get(0, 0), 0.55))


def paint_paws(coat, cubes):
    """A little darker line between the toes at the bottom of each front paw, and pink pads underneath the feet."""
    for side in ("left", "right"):
        n = cubes[f"{side}_front_paw"]["faces"]["north"]
        ramp_ = coat["light"] if coat.get("paws") else coat["fur"]
        n.px(0, 2, ramp_[2]); n.px(1, 2, ramp_[1])
        cubes[f"{side}_front_paw"]["faces"]["down"].fill(mix(coat["ear"], coat["fur"][3], 0.25))
        cubes[f"{side}_foot"]["faces"]["down"].fill(mix(coat["ear"], coat["fur"][3], 0.25))


def paint_tail(coat, cubes):
    """Cotton tail: very light, fluffier flecks."""
    t = coat["tail"]
    for name in ("tail", "tail_puff"):
        for face in FACES:
            reg = cubes[name]["faces"][face]
            for y in range(reg.h):
                for x in range(reg.w):
                    if hash01(99, len(name), FACES.index(face), x, y) < 0.22:
                        reg.px(x, y, t[min(3, tone_of(None, face, x, y, reg.w, reg.h) + 1)])


def draw_coat(coat):
    cv = Canvas(TEX_W, TEX_H)
    cubes = build_cubes(cv)
    paint_fur(coat, cubes)
    paint_tail(coat, cubes)
    paint_nose(coat, cubes)
    paint_ears(coat, cubes)
    paint_paws(coat, cubes)
    paint_face(coat, cubes)
    cv.save(os.path.join(TEX, f"galaxysmp_bunny_{coat['name']}.png"))
    return cubes


# ======================================================================================================== CHECKS
def check_animation_bones():
    """The animation file moves bones by name: stop if it names a bone this model does not have."""
    if not os.path.exists(ANIM):
        print("(no bunny.animation.json yet: bone names not checked)")
        return
    anims = json.load(open(ANIM))["animations"]
    used = {b for a in anims.values() for b in a.get("bones", {})}
    missing = sorted(used - set(BONES))
    assert not missing, f"bunny.animation.json moves bones the model does not have: {missing}"
    print("animation bones ok:", ", ".join(sorted(used)))


def main():
    cubes = None
    for coat in COATS:
        cubes = draw_coat(coat)
    # the model is the same for every coat (the layout does not depend on the coat)
    write_geo(os.path.join(GEO, "bunny.geo.json"), "geometry.galaxysmp_bunny", TEX_W, TEX_H, geometry(cubes), (1.5, 1.5), (0, 0.75, 0))
    check_animation_bones()
    print("bunny drawn:", ", ".join(c["name"] for c in COATS))


if __name__ == "__main__":
    main()
