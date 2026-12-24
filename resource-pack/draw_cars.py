"""Draws the GalaxySMP cars and writes every file they need in both packs.

One entity, galaxysmp:car, with four models and eight paint colours (two entity properties, set when GalaxyLink
summons it). Cars have no spawn egg and no recipe: players only get them at the DMV (GalaxyLink, cars.py).

  model 0  Golf Cart    2 seats, slow, a canopy roof
  model 1  Sedan        4 seats, everyday car
  model 2  Sports Car   2 seats, fast, a convertible
  model 3  Pickup       4 seats (2 in the cab, 2 in the bed)
  model 4  Box Truck    2 seats, a big cargo box (deliveries: GalaxyLink freight.py)
  model 5  Semi Truck   2 seats, a tractor with a long trailer, the most cargo
  model 6  Fire Truck   4 seats, always red. Never sold: it belongs to the fire department (GalaxyLink firedept.py)

Driving (behaviour pack): the first person in sits in the driver's seat and steers with the movement keys and the
camera (like a horse). The engine is OFF until GalaxyLink turns it on for a licensed driver with a key; it turns off
by itself when everyone gets out (an environment sensor on rider_count). Cars can't be hurt, pushed or renamed.

Texture rules are the Shop Furniture ones (draw_shop_furniture.py): one texel per model unit, every face cut from a
16 x 16 material tile, small palettes, alpha-test glass. Front of every model is -z; the driver sits on the car's
left (+x in the model file, Bedrock mirrors x).

Usage: python3 draw_cars.py [--preview out.png]
Writes: resource-pack/src/textures/entity/cars/<model>_<colour>.png, src/models/entity/galaxysmp_car_<model>.geo.json,
        src/entity/car.entity.json, src/animations/car.animation.json, src/render_controllers/car.render_controllers.json,
        behavior-pack/src/entities/car.json, and the car's name in en_US.lang.
"""
import json
import os
import sys

import draw_shop_furniture as S
from draw_shop_furniture import MAT, Cube, speckle_tile, hx, CLEAR, FACES, paint_face

HERE = os.path.dirname(os.path.abspath(__file__))
RP = os.path.join(HERE, "src")
BP = os.path.join(HERE, "..", "behavior-pack", "src")

MODELS = ["golf_cart", "sedan", "sports", "pickup", "box_truck", "semi", "fire_truck"]
MODEL_NAMES = ["Golf Cart", "Sedan", "Sports Car", "Pickup", "Box Truck", "Semi Truck", "Fire Truck"]
# paint: (name, base, 3 close shades)  -- index = the galaxysmp:color property
COLORS = [
    ("Galaxy Blue", ["#2457eb", "#2150d8", "#2b60f2", "#1d48c4"]),
    ("Red", ["#c4352f", "#b9302a", "#cd3e37", "#ac2a25"]),
    ("Black", ["#26282d", "#222429", "#2c2e33", "#1e2024"]),
    ("White", ["#e6e8ea", "#dfe1e3", "#eceef0", "#d6d8da"]),
    ("Silver", ["#a9aeb5", "#a1a6ad", "#b1b6bd", "#979ca3"]),
    ("Green", ["#2f8a4c", "#2a7f45", "#359553", "#25733e"]),
    ("Yellow", ["#e8b52e", "#dcaa27", "#f0bf3c", "#cf9d20"]),
    ("Purple", ["#6b3fc4", "#6239b6", "#7446cf", "#5833a6"]),
    # special paints (tuning shops only, GalaxyLink tuning.py)
    ("Matte Black", ["#17181b", "#161719", "#191a1d"]),
    ("Chrome", ["#b9c2cc", "#8e99a6", "#eef3f8", "#a3adb8"]),
    ("Gold", ["#c8952a", "#a87a1c", "#f2d264", "#b8871f"]),
    ("Hot Pink", ["#e05a9c", "#d65193", "#ea68a8", "#c84787"]),
    ("Sunset Orange", ["#e8742a", "#dd6b23", "#f07f35", "#cf611c"]),
    ("Teal", ["#1fa59a", "#1a998f", "#25b1a5", "#178a81"]),
]
BASIC_COLORS = 8           # the DMV sells the first 8; the rest are special paints from tuning shops
# speed of each model with the engine on (minecraft:movement; a player walks at 0.1, a fast horse is about 0.33)
SPEED = [0.2, 0.3, 0.38, 0.28, 0.24, 0.22, 0.3]
ONE_PAINT = {"fire_truck": 1}   # models that only come in one colour (every colour number shows this one)
TUNE = [1.0, 1.1, 1.2, 1.3]   # engine upgrades from tuning shops: stage 0 (stock) to stage 3

CAR_MAT = {
    "tire": speckle_tile(["#202124", "#1b1c1f", "#26272a", "#2c2d30"], "tire"),
    "rim": speckle_tile(["#c9cdd3", "#bec2c8", "#d6dade", "#b2b6bc"], "rim"),
    "grille": speckle_tile(["#3b3f45", "#35393e", "#42464c", "#2f3237"], "grille"),
    "light": speckle_tile(["#fff6d5", "#ffefbd", "#fffbe9"], "light", (70, 18, 12)),
    "tail": speckle_tile(["#d8262a", "#c92024", "#e6383b"], "tail", (70, 18, 12)),
    "plate": speckle_tile(["#f2f2ee", "#e9e9e4", "#f8f8f5"], "plate", (80, 12, 8)),
    "seat": speckle_tile(["#34302d", "#2f2b28", "#3a3632", "#2a2623"], "seat"),
    "canvas": speckle_tile(["#ecebe6", "#e4e3dd", "#f2f1ec", "#dcdbd4"], "canvas", (78, 10, 8, 4)),
    "bed": speckle_tile(["#2b2d31", "#26282c", "#313338", "#222428"], "bed"),
    "cargo": speckle_tile(["#e4e6e8", "#dcdee1", "#eaecee", "#d3d6d9"], "cargo"),
    "steel": speckle_tile(["#6d737b", "#666c74", "#747a82", "#5e646c"], "steel"),
}
for k, v in CAR_MAT.items():
    MAT[k] = v
S.BEVEL |= {"seat", "canvas"}


def use_paint(i):
    MAT["p_paint"] = speckle_tile(COLORS[i][1], "paint")
    MAT["p_dark"] = speckle_tile(["#" + "%02x%02x%02x" % S.shade(hx(c), 0.78)[:3] for c in COLORS[i][1]], "paintd")


class Car:
    """Cubes in bones: body plus the four wheels (wheel_fl, wheel_fr, wheel_bl, wheel_br) that spin when it moves."""
    def __init__(self):
        self.bones = {"body": [], "wheel_fl": [], "wheel_fr": [], "wheel_bl": [], "wheel_br": []}
        self.pivots = {"body": [0, 0, 0]}

    def box(self, a, b, mat, bone="body", hide=(), mats=None, decal=None):
        o = [min(a[i], b[i]) for i in range(3)]
        s = [round(abs(b[i] - a[i]), 4) for i in range(3)]
        self.bones[bone].append(Cube(o, s, mat, hide=hide, mats=mats, decal=decal))

    def glass(self, a, b, faces):
        """A car window: clear, with one short glint near the top corner."""
        both = {f: glint for f in faces}
        self.box(a, b, "clear", decal=both, hide=[f for f in FACES if f not in faces])

    def pair(self, a, b, mat, **kw):
        """A box and its mirror image across x = 0."""
        self.box(a, b, mat, **kw)
        self.box([-b[0], a[1], a[2]], [-a[0], b[1], b[2]], mat, **kw)

    def windows(self, a, b):
        """A side window and its mirror image across x = 0."""
        self.glass(a, b, ("east", "west"))
        self.glass([-b[0], a[1], a[2]], [-a[0], b[1], b[2]], ("east", "west"))

    def wheels(self, x_in, width, radius, zf, zb):
        """Four round wheels: a tyre (a wide middle and a narrower top and bottom) and a small flat hub cap.
        zf/zb: front and back axle (front is -z). They sit 0.1 off the body's own planes, so nothing flickers."""
        cut = 1 if radius < 5 else 2
        for name, side, z in (("wheel_fl", 1, zf), ("wheel_fr", -1, zf), ("wheel_bl", 1, zb), ("wheel_br", -1, zb)):
            x0, x1 = (x_in + 0.1, x_in + width + 0.1) if side > 0 else (-x_in - width - 0.1, -x_in - 0.1)
            r, n = radius, radius - cut
            self.box([x0, cut, z - r], [x1, 2 * r - cut, z + r], "tire", bone=name)
            self.box([x0, 2 * r - cut, z - n], [x1, 2 * r, z + n], "tire", bone=name, hide=("down",))
            self.box([x0, 0, z - n], [x1, cut, z + n], "tire", bone=name, hide=("up",))
            hub = max(2, radius - 3)
            hx0, hx1 = (x1 - 0.9, x1 + 0.1) if side > 0 else (x0 - 0.1, x0 + 0.9)
            self.box([hx0, r - hub, z - hub], [hx1, r + hub, z + hub], "rim", bone=name)
            self.pivots[name] = [(x0 + x1) / 2, radius, z]


def glint(face):
    for k in range(3):
        face.px(face.w - 4 - k, 2 + k, "#e9f6f8")


def golf_cart():
    c = Car()
    c.box([-12, 3, -20], [12, 8, 20], "p_paint")                       # base
    c.box([-12, 8, -20], [12, 13, -11], "p_paint")                     # front cowl
    c.box([-11, 8, -11], [11, 9, 7], "bed")                            # floor mat
    c.box([-11, 9, -1], [11, 12, 6], "seat")                           # bench
    c.box([-11, 12, 5], [11, 20, 7], "seat")                           # back rest
    c.box([-12, 8, 7], [12, 13, 20], "p_paint")                         # rear deck
    c.pair([10, 13, -12], [11, 34, -11], "rim")                        # canopy poles
    c.pair([10, 13, 8], [11, 34, 9], "rim")
    c.box([-13, 34, -13], [13, 36, 11], "canvas")                      # canopy roof
    c.glass([-10, 13, -12], [10, 28, -11], ("north", "south"))                      # windshield
    c.box([5, 11, -11], [7, 17, -9], "grille")                         # steering column (driver on +x)
    c.box([3, 17, -10], [9, 18, -8], "grille")                         # steering wheel
    c.pair([7, 9, -21], [11, 12, -20], "light")                        # headlights
    c.pair([8, 6, 20], [11, 9, 21], "tail")
    c.box([-12, 3, -21], [12, 5, -20], "grille")                       # front bumper
    c.box([-12, 3, 20], [12, 5, 21], "grille")
    c.box([-3, 5, 21], [3, 7, 22], "plate")                            # number plate
    c.wheels(9, 3, 4, -14, 14)
    seats = [(0.35, 12, -2), (-0.35, 12, -2)]
    return c, seats


def sedan():
    c = Car()
    c.box([-14, 4, -30], [14, 13, -12], "p_paint")                     # hood
    c.box([-14, 4, 14], [14, 14, 30], "p_paint")                       # trunk
    c.pair([12, 4, -12], [14, 13, 14], "p_paint")                      # doors (the cabin is hollow)
    c.box([-12, 4, -12], [12, 5, 14], "bed")                           # floor
    c.box([-12, 5, -7], [12, 8, -1], "seat")                           # front seats
    c.box([-12, 8, -1], [12, 17, 1], "seat")
    c.box([-12, 5, 5], [12, 8, 11], "seat")                            # back seats
    c.box([-12, 8, 11], [12, 17, 13], "seat")
    c.box([-12, 13, -12], [12, 15, -10], "grille")                     # dashboard
    c.box([5, 13, -10], [9, 17, -9], "grille")                         # steering wheel (driver on +x)
    c.pair([12, 13, -12], [14, 29, -10], "p_paint")                    # A pillars
    c.pair([12, 13, 0], [14, 29, 2], "p_paint")                        # B pillars
    c.pair([12, 13, 12], [14, 29, 14], "p_paint")                      # C pillars
    c.box([-14, 29, -12], [14, 31, 14], "p_paint")                     # roof
    c.glass([-12, 15, -12], [12, 29, -11], ("north", "south"))                      # windshield
    c.glass([-12, 14, 13], [12, 29, 14], ("north", "south"))                        # rear window
    c.windows([13, 13, -10], [14, 29, 0])                        # side windows
    c.windows([13, 13, 2], [14, 29, 12])
    c.pair([14, 16, -11], [16, 18, -9], "p_paint")                      # mirrors
    c.box([-14, 3, -31], [14, 6, -30], "grille")                          # bumpers
    c.box([-14, 3, 30], [14, 6, 31], "grille")
    c.pair([8, 8, -31], [13, 11, -30], "light")                        # headlights
    c.box([-6, 7, -31], [6, 11, -30], "grille")                        # grille
    c.box([-3, 3, -32], [3, 6, -31], "plate")
    c.pair([9, 9, 30], [13, 12, 31], "tail")                           # tail lights
    c.box([-3, 7, 31], [3, 10, 32], "plate")
    c.wheels(12, 3, 5, -20, 21)
    seats = [(0.35, 8, -4), (-0.35, 8, -4), (0.35, 8, 8), (-0.35, 8, 8)]
    return c, seats


def sports():
    c = Car()
    c.box([-14, 3, -29], [14, 10, -8], "p_paint")                      # long low nose
    c.box([-14, 3, 12], [14, 11, 29], "p_paint")                       # rear deck
    c.pair([12, 3, -8], [14, 11, 12], "p_paint")                       # doors (open top)
    c.box([-12, 3, -8], [12, 4, 12], "bed")                            # floor
    c.box([-11, 4, -2], [11, 7, 5], "seat")                            # two bucket seats
    c.box([-11, 7, 5], [11, 16, 8], "seat")
    c.box([-1, 4, -6], [1, 10, 4], "grille")                           # centre console
    c.box([-12, 10, -8], [12, 12, -6], "grille")                       # dashboard
    c.box([4, 10, -6], [8, 14, -5], "grille")                          # steering wheel
    c.glass([-12, 10, -9], [12, 17, -8], ("north", "south"))                        # low windshield
    c.pair([12, 11, -9], [14, 17, -7], "p_paint")                       # windshield frame
    c.box([-14, 17, -9], [14, 18, -7], "p_paint")
    c.box([-14, 11, 26], [14, 13, 29], "p_paint", hide=("down",))      # a small lip spoiler
    c.box([-14, 2, -30], [14, 4, -29], "grille")                       # splitter
    c.pair([8, 7, -30], [13, 9, -29], "light")                         # slim headlights
    c.box([-7, 4, -30], [7, 7, -29], "grille")                         # air intake
    c.box([-3, 3, -31], [3, 5, -30], "plate")
    c.pair([7, 8, 29], [13, 10, 30], "tail")                           # light bar
    c.box([-3, 4, 29], [3, 7, 30], "plate")
    c.wheels(12, 3, 4, -18, 20)
    seats = [(0.35, 7, 1), (-0.35, 7, 1)]
    return c, seats


def pickup():
    c = Car()
    c.box([-15, 6, -32], [15, 17, -14], "p_paint")                     # hood
    c.pair([13, 6, -14], [15, 17, 4], "p_paint")                       # cab doors
    c.box([-13, 6, -14], [13, 7, 4], "bed")                            # cab floor
    c.box([-13, 7, -8], [13, 12, -2], "seat")                          # bench seat
    c.box([-13, 12, -2], [13, 20, 0], "seat")
    c.box([-13, 17, -14], [13, 19, -12], "grille")                     # dashboard
    c.box([5, 17, -12], [9, 21, -11], "grille")                        # steering wheel
    c.pair([13, 17, -14], [15, 33, -12], "p_paint")                    # A pillars
    c.pair([13, 17, 2], [15, 33, 4], "p_paint")                        # back of the cab
    c.box([-15, 33, -14], [15, 35, 4], "p_paint")                      # cab roof
    c.glass([-13, 19, -14], [13, 33, -13], ("north", "south"))                      # windshield
    c.glass([-13, 17, 3], [13, 33, 4], ("north", "south"))                          # rear window
    c.box([-13, 7, 3], [13, 17, 4], "p_paint")                         # cab back wall (below the window)
    c.windows([14, 17, -12], [15, 33, 2])                        # side windows
    c.pair([15, 20, -13], [17, 23, -11], "p_paint")                     # mirrors
    c.box([-15, 6, 4], [15, 8, 32], "bed")                             # bed floor
    c.pair([13, 8, 4], [15, 17, 32], "p_paint")                        # bed walls
    c.box([-13, 8, 31], [13, 17, 32], "p_paint")                       # tailgate
    c.box([-15, 4, -33], [15, 8, -32], "grille")                          # bumpers
    c.box([-15, 4, 32], [15, 8, 33], "grille")
    c.pair([8, 11, -33], [14, 15, -32], "light")
    c.box([-7, 9, -33], [7, 16, -32], "grille")
    c.box([-3, 4, -34], [3, 7, -33], "plate")
    c.pair([11, 11, 32], [14, 16, 33], "tail")
    c.box([-3, 9, 32], [3, 12, 33], "plate")
    c.wheels(13, 3, 6, -23, 19)
    seats = [(0.35, 12, -5), (-0.35, 12, -5), (0.35, 8, 14), (-0.35, 8, 24)]
    return c, seats


def box_truck():
    c = Car()
    c.box([-15, 6, -42], [15, 18, -32], "p_paint")                     # short hood
    c.pair([13, 6, -32], [15, 20, -17], "p_paint")                     # cab doors
    c.box([-13, 6, -32], [13, 7, -16], "bed")                          # cab floor
    c.box([-13, 7, -26], [13, 12, -20], "seat")                        # bench seat
    c.box([-13, 12, -20], [13, 22, -18], "seat")
    c.box([-13, 18, -32], [13, 20, -30], "grille")                     # dashboard
    c.box([5, 18, -30], [9, 22, -29], "grille")                        # steering wheel (driver on +x)
    c.pair([13, 20, -32], [15, 38, -30], "p_paint")                    # A pillars
    c.box([-15, 38, -32], [15, 40, -15], "p_paint")                    # cab roof
    c.box([-15, 6, -17], [15, 38, -15], "p_paint")                     # back of the cab
    c.box([-13, 20, -32], [13, 38, -31], "glass")                      # windshield
    c.pair([14, 20, -30], [15, 38, -17], "glass")                      # side windows
    c.pair([15, 24, -31], [18, 30, -29], "p_dark")                     # big mirrors
    c.box([-16, 8, -14], [16, 50, 46], "cargo")                        # the cargo box
    c.pair([16, 22, -14], [17, 26, 46], "p_paint")                     # stripe along the box
    c.box([-14, 10, 46], [14, 48, 47], "steel")                        # roll-up door
    c.box([-16, 4, -14], [16, 8, 46], "steel")                         # chassis
    c.box([-15, 4, -43], [15, 8, -42], "rim")                          # front bumper
    c.pair([8, 11, -43], [14, 15, -42], "light")
    c.box([-7, 9, -43], [7, 17, -42], "grille")
    c.box([-3, 4, -44], [3, 7, -43], "plate")
    c.pair([12, 11, 47], [15, 16, 48], "tail")
    c.box([-3, 5, 47], [3, 8, 48], "plate")
    c.wheels(13, 4, 6, -34, 34)
    c.box([9, 0, 28], [13, 12, 40], "tire", bone="wheel_bl")           # dual rear tyres
    c.box([-13, 0, 28], [-9, 12, 40], "tire", bone="wheel_br")
    seats = [(0.35, 12, -23), (-0.35, 12, -23)]
    return c, seats


def semi():
    c = Car()
    c.box([-15, 8, -60], [15, 24, -40], "p_paint")                     # long hood
    c.box([-8, 10, -61], [8, 22, -60], "rim")                          # chrome grille
    c.pair([13, 8, -40], [15, 26, -26], "p_paint")                     # cab doors
    c.box([-13, 8, -40], [13, 9, -20], "bed")                          # cab floor
    c.box([-13, 9, -33], [13, 14, -27], "seat")                        # seats
    c.box([-13, 14, -27], [13, 24, -25], "seat")
    c.box([-13, 24, -40], [13, 26, -38], "grille")                     # dashboard
    c.box([5, 24, -38], [9, 28, -37], "grille")                        # steering wheel
    c.pair([13, 26, -40], [15, 46, -38], "p_paint")                    # A pillars
    c.box([-13, 26, -40], [13, 46, -39], "glass")                      # windshield
    c.pair([14, 26, -38], [15, 44, -26], "glass")                      # side windows
    c.box([-15, 8, -26], [15, 50, -14], "p_paint")                     # sleeper
    c.box([-15, 46, -40], [15, 50, -26], "p_paint")                    # cab roof
    c.box([-13, 50, -30], [13, 54, -16], "p_dark")                     # air deflector
    c.pair([15, 28, -39], [18, 36, -37], "p_dark")                     # mirrors
    c.pair([10, 24, -17], [12, 60, -15], "rim")                        # exhaust stacks
    c.box([-15, 4, -61], [15, 8, -60], "rim")                          # bumper
    c.pair([9, 12, -61], [14, 16, -60], "light")
    c.box([-3, 5, -62], [3, 8, -61], "plate")
    c.box([-12, 6, -14], [12, 10, 64], "steel")                        # frame and the trailer's chassis
    c.box([-16, 12, -10], [16, 52, 64], "cargo")                       # trailer
    c.pair([16, 26, -10], [17, 30, 64], "p_paint")                     # stripe
    c.box([-14, 14, 64], [14, 50, 65], "steel")                        # trailer doors
    c.pair([11, 16, 65], [15, 20, 66], "tail")
    c.box([-3, 8, 65], [3, 11, 66], "plate")
    c.wheels(13, 4, 6, -50, -6)
    c.box([9, 0, 4], [13, 12, 16], "tire", bone="wheel_bl")            # tractor's second axle
    c.box([-13, 0, 4], [-9, 12, 16], "tire", bone="wheel_br")
    for z in (44, 56):                                                 # trailer axles
        c.pair([12, 0, z - 6], [17, 12, z + 6], "tire")
    seats = [(0.35, 14, -30), (-0.35, 14, -30)]
    return c, seats


def shutter(face):
    """A roll-up compartment door: plain slats and a handle at the bottom."""
    for y in range(3, face.h - 2, 4):
        face.rect(1, y, face.w - 2, y, "#8c939a")
    face.rect(face.w // 2 - 2, face.h - 2, face.w // 2 + 1, face.h - 2, "#3b3f45")


def fire_truck():
    c = Car()
    c.box([-15, 6, -42], [15, 20, -40], "p_paint")                     # flat front
    c.pair([13, 6, -40], [15, 20, -12], "p_paint")                     # crew cab doors
    c.box([-13, 6, -40], [13, 7, -12], "bed")                          # cab floor
    c.box([-13, 7, -34], [13, 12, -28], "seat")                        # front seats
    c.box([-13, 12, -28], [13, 22, -26], "seat")
    c.box([-13, 7, -20], [13, 12, -14], "seat")                        # back seats
    c.box([-13, 12, -14], [13, 22, -12], "seat")
    c.box([-13, 18, -40], [13, 20, -38], "grille")                     # dashboard
    c.box([5, 18, -38], [9, 22, -37], "grille")                        # steering wheel (driver on +x)
    c.pair([13, 20, -42], [15, 38, -40], "p_paint")                    # A pillars
    c.pair([13, 20, -27], [15, 38, -25], "p_paint")                    # B pillars
    c.pair([13, 20, -14], [15, 38, -12], "p_paint")                    # C pillars
    c.box([-15, 38, -42], [15, 40, -12], "p_paint")                    # cab roof
    c.glass([-13, 20, -42], [13, 38, -41], ("north", "south"))         # windshield
    c.windows([14, 20, -40], [15, 38, -27])                            # side windows
    c.windows([14, 20, -25], [15, 38, -14])
    c.box([-15, 8, -12], [15, 36, 46], "p_paint")                      # the body (pump and tank)
    c.box([-14, 4, -12], [14, 8, 46], "steel")                         # chassis
    c.pair([15, 16, -8], [16, 33, 16], "steel", decal={"east": shutter, "west": shutter})    # compartments
    c.pair([15, 16, 20], [16, 33, 42], "steel", decal={"east": shutter, "west": shutter})
    c.pair([15, 12, -40], [16, 14, 46], "cargo")                       # one white stripe
    c.pair([5, 36, -10], [7, 38, 44], "rim")                           # the ladder
    for z in range(-6, 42, 8):
        c.box([-5, 36, z], [5, 37, z + 2], "rim")
    c.box([-10, 40, -34], [10, 41, -30], "grille")                     # the light bar
    c.pair([3, 41, -34], [10, 43, -30], "tail")
    c.box([-3, 41, -34], [3, 43, -30], "light")
    c.box([-15, 4, -44], [15, 8, -42], "rim")                          # bumpers
    c.box([-15, 4, 46], [15, 8, 48], "rim")
    c.pair([8, 11, -43], [14, 15, -42], "light")                       # headlights
    c.box([-6, 10, -43], [6, 17, -42], "grille")
    c.box([-3, 4, -45], [3, 7, -44], "plate")
    c.box([-10, 10, 46], [10, 33, 47], "steel", decal={"south": shutter})   # rear door
    c.pair([11, 11, 46], [15, 16, 47], "tail")
    c.box([-3, 4, 48], [3, 7, 49], "plate")
    c.wheels(13, 4, 6, -29, 31)
    seats = [(0.35, 12, -31), (-0.35, 12, -31), (0.35, 12, -17), (-0.35, 12, -17)]
    return c, seats


BUILDERS = [golf_cart, sedan, sports, pickup, box_truck, semi, fire_truck]


def paints(model):
    """The colour numbers a model has a texture for."""
    return [ONE_PAINT[model]] if model in ONE_PAINT else list(range(len(COLORS)))


def build(car):
    """One atlas for every face of every bone, and the geometry json (pixel-perfect per-face UVs)."""
    faces = []
    for bone, cubes in car.bones.items():
        for i, c in enumerate(cubes):
            for fn in FACES:
                if fn not in c.hide:
                    faces.append((bone, i, fn, paint_face(c, fn)))
    for W in (64, 128, 256, 512):
        order = sorted(range(len(faces)), key=lambda k: (-faces[k][3].h, -faces[k][3].w, k))
        x = y = row_h = 0
        spots, ok = {}, True
        for k in order:
            f = faces[k][3]
            if f.w > W:
                ok = False
                break
            if x + f.w > W:
                x, y, row_h = 0, y + row_h, 0
            spots[k] = (x, y)
            x += f.w
            row_h = max(row_h, f.h)
        H = y + row_h
        if ok and H <= W:
            break
    H = max(16, 1 << (max(H, 1) - 1).bit_length())
    img = Image.new("RGBA", (W, H), CLEAR)
    for k, (bone, i, fn, f) in enumerate(faces):
        sx, sy = spots[k]
        for yy in range(f.h):
            for xx in range(f.w):
                img.putpixel((sx + xx, sy + yy), f.p[yy][xx])
    bones = []
    for bone, cubes in car.bones.items():
        jc = []
        for i, c in enumerate(cubes):
            uv = {fn: {"uv": list(spots[k]), "uv_size": [f.w, f.h]}
                  for k, (b, ii, fn, f) in enumerate(faces) if b == bone and ii == i}
            jc.append({"origin": c.o, "size": c.s, "uv": uv})
        entry = {"name": bone, "pivot": car.pivots.get(bone, [0, 0, 0]), "cubes": jc}
        if bone != "body":
            entry["parent"] = "body"
        bones.append(entry)
    return img, W, H, bones, faces, spots


from PIL import Image  # noqa: E402  (after the helpers, like the other draw_ scripts)


# ---------------------------------------------------------------- behaviour pack
def seat_list(seats):
    """Seat positions in blocks. Seats are in entity space (+z forward, +x the car's left), the model is -z forward,
    so a cushion at model z sits at -z/16. A rider's bottom is about 0.25 above the seat position."""
    n = len(seats)
    return [{"position": [x, round(top / 16 - 0.25, 3), round(-z / 16, 3)], "min_rider_count": 0, "max_rider_count": n,
             "lock_rider_rotation": 181} for x, top, z in seats]


def entity_json(all_seats):
    groups = {}
    events = {}
    for m, name in enumerate(MODELS):
        seats = all_seats[m]
        groups[f"galaxysmp:seats_{name}"] = {"minecraft:rideable": {
            "seat_count": len(seats), "controlling_seat": 0, "crouching_skip_interact": True, "pull_in_entities": False,
            "family_types": ["player"], "interact_text": "action.interact.ride.galaxysmp_car", "seats": seat_list(seats)}}
        for t, k in enumerate(TUNE):
            groups[f"galaxysmp:engine_{name}_{t}"] = {"minecraft:movement": {"value": round(SPEED[m] * k, 3)}}
        for col in range(len(COLORS)):
            events[f"galaxysmp:spawn_{m}_{col}"] = {
                "set_property": {"galaxysmp:model": m, "galaxysmp:color": col},
                "add": {"component_groups": [f"galaxysmp:seats_{name}", "galaxysmp:engine_off"]}}
    groups["galaxysmp:engine_off"] = {"minecraft:movement": {"value": 0.0}}
    groups["galaxysmp:despawn"] = {"minecraft:instant_despawn": {}}
    for col in range(len(COLORS)):
        events[f"galaxysmp:paint_{col}"] = {"set_property": {"galaxysmp:color": col}}
    engines = [f"galaxysmp:engine_{n}_{t}" for n in MODELS for t in range(len(TUNE))]
    events["galaxysmp:engine_on"] = {"sequence": [
        {"remove": {"component_groups": ["galaxysmp:engine_off"] + engines}, "set_property": {"galaxysmp:engine": 1}}] + [
        {"filters": {"all_of": [{"test": "int_property", "domain": "galaxysmp:model", "operator": "==", "value": m},
                                {"test": "int_property", "domain": "galaxysmp:tune", "operator": "==", "value": t}]},
         "add": {"component_groups": [f"galaxysmp:engine_{n}_{t}"]}} for m, n in enumerate(MODELS) for t in range(len(TUNE))]}
    for t in range(len(TUNE)):
        events[f"galaxysmp:tune_{t}"] = {"set_property": {"galaxysmp:tune": t}}
    events["galaxysmp:engine_off"] = {"remove": {"component_groups": engines}, "add": {"component_groups": ["galaxysmp:engine_off"]},
                                      "set_property": {"galaxysmp:engine": 0}}
    events["galaxysmp:now_empty"] = {"remove": {"component_groups": engines}, "add": {"component_groups": ["galaxysmp:engine_off"]},
                                     "set_property": {"galaxysmp:occupied": 0, "galaxysmp:engine": 0}}
    events["galaxysmp:now_taken"] = {"set_property": {"galaxysmp:occupied": 1}}
    events["galaxysmp:despawn"] = {"add": {"component_groups": ["galaxysmp:despawn"]}}
    events["minecraft:entity_spawned"] = {"add": {"component_groups": ["galaxysmp:seats_sedan", "galaxysmp:engine_off"]}}

    def prop(name, op, value):
        return {"test": "int_property", "subject": "self", "domain": name, "operator": op, "value": value}
    components = {
        "minecraft:type_family": {"family": ["galaxysmp_car", "inanimate"]},
        "minecraft:collision_box": {"width": 1.8, "height": 1.5},
        "minecraft:health": {"value": 200, "max": 200},
        "minecraft:damage_sensor": {"triggers": [{"cause": "all", "deals_damage": "no"}]},
        "minecraft:fire_immune": {},
        "minecraft:breathable": {"breathes_water": True, "breathes_air": True, "suffocate_time": 0, "total_supply": 15},
        "minecraft:knockback_resistance": {"value": 1.0},
        "minecraft:pushable": {"is_pushable": False, "is_pushable_by_piston": True},
        "minecraft:physics": {},
        "minecraft:movement.basic": {},
        "minecraft:navigation.walk": {"avoid_water": False},
        "minecraft:input_ground_controlled": {},
        "minecraft:is_tamed": {},
        "minecraft:behavior.player_ride_tamed": {},
        "minecraft:variable_max_auto_step": {"base_value": 1.0625, "controlled_value": 1.0625, "jump_prevented_value": 1.0625},
        "minecraft:nameable": {"always_show": False, "allow_name_tag_renaming": False},
        "minecraft:persistent": {},
        "minecraft:conditional_bandwidth_optimization": {},
        "minecraft:environment_sensor": {"triggers": [
            {"filters": {"all_of": [{"test": "rider_count", "subject": "self", "operator": "==", "value": 0},
                                    prop("galaxysmp:occupied", "==", 1)]}, "event": "galaxysmp:now_empty"},
            {"filters": {"all_of": [{"test": "rider_count", "subject": "self", "operator": ">", "value": 0},
                                    prop("galaxysmp:occupied", "==", 0)]}, "event": "galaxysmp:now_taken"},
        ]},
    }
    return {"format_version": "1.21.40", "minecraft:entity": {
        "description": {
            "identifier": "galaxysmp:car", "is_spawnable": False, "is_summonable": True, "is_experimental": False,
            "properties": {
                "galaxysmp:model": {"type": "int", "range": [0, len(MODELS) - 1], "default": 1, "client_sync": True},
                "galaxysmp:color": {"type": "int", "range": [0, len(COLORS) - 1], "default": 0, "client_sync": True},
                "galaxysmp:engine": {"type": "int", "range": [0, 1], "default": 0, "client_sync": True},
                "galaxysmp:tune": {"type": "int", "range": [0, len(TUNE) - 1], "default": 0},
                "galaxysmp:occupied": {"type": "int", "range": [0, 1], "default": 0},
            }},
        "component_groups": groups, "components": components, "events": events}}


# ---------------------------------------------------------------- resource pack
def client_json():
    textures = {f"{m}_{c}": f"textures/entity/cars/{m}_{c}" for m in MODELS for c in paints(m)}
    return {"format_version": "1.10.0", "minecraft:client_entity": {"description": {
        "identifier": "galaxysmp:car",
        "materials": {"default": "entity_alphatest"},
        "textures": textures,
        "geometry": {m: f"geometry.galaxysmp_car_{m}" for m in MODELS},
        "animations": {"wheels": "animation.galaxysmp_car.wheels"},
        "scripts": {"animate": ["wheels"]},
        "render_controllers": ["controller.render.galaxysmp_car"],
        "enable_attachables": False}}}


def render_controller():
    return {"format_version": "1.10.0", "render_controllers": {"controller.render.galaxysmp_car": {
        "arrays": {"geometries": {"Array.geo": [f"Geometry.{m}" for m in MODELS]},
                   "textures": {"Array.skin": [f"Texture.{m}_{ONE_PAINT.get(m, c)}" for m in MODELS for c in range(len(COLORS))]}},
        "geometry": "Array.geo[query.property('galaxysmp:model')]",
        "materials": [{"*": "Material.default"}],
        "textures": [f"Array.skin[query.property('galaxysmp:model') * {len(COLORS)} + query.property('galaxysmp:color')]"]}}}


def animation():
    spin = ["-query.modified_distance_moved * 180", 0, 0]
    return {"format_version": "1.8.0", "animations": {"animation.galaxysmp_car.wheels": {
        "loop": True, "bones": {b: {"rotation": spin} for b in ("wheel_fl", "wheel_fr", "wheel_bl", "wheel_br")}}}}


def geometry(model, W, H, bones):
    return {"format_version": "1.12.0", "minecraft:geometry": [{
        "description": {"identifier": f"geometry.galaxysmp_car_{model}", "texture_width": W, "texture_height": H,
                        "visible_bounds_width": 5, "visible_bounds_height": 3, "visible_bounds_offset": [0, 1, 0]},
        "bones": bones}]}


def preview(models, path, scale=5, cols=4):
    """Each car from the front left and above (same look as the furniture preview), for checking by eye."""
    import math
    from PIL import ImageDraw
    def norm(v):
        l = math.sqrt(sum(a * a for a in v))
        return [a / l for a in v]
    def cross(a, b):
        return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
    fwd = norm([0.6, -0.5, 0.75]); right = norm(cross(fwd, [0, 1, 0])); upv = cross(right, fwd)
    dot = lambda a, b: sum(x * y for x, y in zip(a, b))
    light = {"up": 1.0, "north": 0.86, "south": 0.86, "west": 0.72, "east": 0.72, "down": 0.55}
    normals = {"north": (0, 0, -1), "south": (0, 0, 1), "east": (1, 0, 0), "west": (-1, 0, 0), "up": (0, 1, 0), "down": (0, -1, 0)}
    cell = 80 * scale
    rows = (len(models) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * cell, rows * (cell + 24)), (198, 214, 226))
    d = ImageDraw.Draw(sheet)
    for n, (title, faces) in enumerate(models):
        ox, oy = (n % cols) * cell + cell // 2, (n // cols) * (cell + 24) + int(cell * 0.62)
        polys = []
        for c, fn, pix in faces:
            if dot(normals[fn], fwd) > 0:
                continue
            org, ua, va, w, h = S.face_frame(c, fn)
            for v in range(len(pix)):
                for u in range(len(pix[0])):
                    col = pix[v][u]
                    if col[3] < 128:
                        continue
                    pts = [[org[i] + ua[i] * (u + du) + va[i] * (v + dv) for i in range(3)] for du, dv in ((0, 0), (1, 0), (1, 1), (0, 1))]
                    polys.append((sum(dot(q, fwd) for q in pts) / 4, [(ox + dot(q, right) * scale, oy - dot(q, upv) * scale) for q in pts],
                                  S.shade(col, light[fn])[:3]))
        for _, pts, col in sorted(polys, key=lambda t: -t[0]):
            d.polygon(pts, fill=col)
        d.text((ox - len(title) * 3, (n // cols) * (cell + 24) + cell + 4), title, fill=(20, 24, 32))
    sheet.save(path)


HORN_ITEM = {"format_version": "1.21.40", "minecraft:item": {
    "description": {"identifier": "galaxysmp:car_horn", "menu_category": {"category": "items"}},
    "components": {"minecraft:icon": {"textures": {"default": "galaxysmp_car_horn"}},
                   "minecraft:display_name": {"value": "§fCar Horn §7(use while driving)"},
                   "minecraft:max_stack_size": 1,
                   "minecraft:use_modifiers": {"use_duration": 0.05},
                   "minecraft:cooldown": {"category": "galaxysmp_car_horn", "duration": 0.6}}}}


def horn_icon():
    """16 x 16, vanilla item style: a brass horn bell with a black rubber bulb, light from the top left."""
    im = Image.new("RGBA", (16, 16), CLEAR)
    G, Gl, Gd, B, Bl, O = hx("#e6b93a"), hx("#f8dc76"), hx("#a8801f"), hx("#26272a"), hx("#45474c"), hx("#3b2a0c")
    bulb = [(2, 3), (3, 2), (4, 2), (5, 3), (2, 4), (3, 4), (4, 4), (5, 4), (2, 5), (3, 5), (4, 5), (5, 5), (3, 6), (4, 6)]
    for x, y in bulb:
        im.putpixel((x, y), B)
    im.putpixel((3, 3), Bl); im.putpixel((4, 3), Bl)
    for k in range(6):                       # the brass tube, down and to the right
        im.putpixel((5 + k, 6 + k // 2), G)
        im.putpixel((5 + k, 7 + k // 2), Gd)
    im.putpixel((6, 6), Gl)
    for y in range(7, 15):                   # the flared bell
        half = (y - 7) // 2 + 1
        for x in range(12 - half, 13 + half):
            if 0 <= x < 16:
                im.putpixel((x, y), Gl if x < 12 - half + 1 else Gd if x > 12 + half - 1 else G)
    for x in range(9, 16):
        im.putpixel((x, 14), O)
    return im


def write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        json.dump(data, f, indent=1)


def main():
    prev_path = sys.argv[sys.argv.index("--preview") + 1] if "--preview" in sys.argv else None
    all_seats, shown = [], []
    for m, (model, make) in enumerate(zip(MODELS, BUILDERS)):
        car, seats = make()
        all_seats.append(seats)
        geo = None
        for col in paints(model):
            use_paint(col)
            img, W, H, bones, faces, spots = build(car)
            os.makedirs(os.path.join(RP, "textures", "entity", "cars"), exist_ok=True)
            img.save(os.path.join(RP, "textures", "entity", "cars", f"{model}_{col}.png"))
            if geo is None:
                geo = geometry(model, W, H, bones)
                write(os.path.join(RP, "models", "entity", f"galaxysmp_car_{model}.geo.json"), geo)
            if prev_path and col in ((0, 9), (1, 8), (10, 6), (3, 13), (3, 0), (1, 4), (1,))[m]:
                shown.append((f"{MODEL_NAMES[m]} ({COLORS[col][0]})",
                              [(c, fn, f.p) for b, i, fn, f in faces for c in [car.bones[b][i]]]))
    write(os.path.join(BP, "entities", "car.json"), entity_json(all_seats))
    write(os.path.join(BP, "items", "car_horn.json"), HORN_ITEM)
    horn_icon().save(os.path.join(RP, "textures", "items", "galaxysmp_car_horn.png"))
    S.merge_json(os.path.join(RP, "textures", "item_texture.json"), "texture_data",
                 {"galaxysmp_car_horn": {"textures": "textures/items/galaxysmp_car_horn"}})
    write(os.path.join(RP, "entity", "car.entity.json"), client_json())
    write(os.path.join(RP, "render_controllers", "car.render_controllers.json"), render_controller())
    write(os.path.join(RP, "animations", "car.animation.json"), animation())
    lang_path = os.path.join(RP, "texts", "en_US.lang")
    lines = open(lang_path, encoding="utf-8").read().splitlines()
    mine = ["entity.galaxysmp:car.name=Car", "action.interact.ride.galaxysmp_car=Get in", "item.galaxysmp:car_horn.name=Car Horn"]
    lines = [l for l in lines if l.split("=")[0] not in {x.split("=")[0] for x in mine}] + mine
    with open(lang_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    if prev_path:
        preview(shown, prev_path)
    print("wrote", len(MODELS), "car models in", len(COLORS), "colours")


if __name__ == "__main__":
    main()
