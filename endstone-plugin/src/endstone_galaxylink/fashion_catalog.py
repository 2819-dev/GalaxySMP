"""Seasonal fashion: the outfits of each season's collection (pure data, no Endstone imports).

resource-pack/draw_fashion.py reads this file to draw the clothes and write the item files, and fashion.py sells them.
Every piece is a wearable item galaxysmp:fashion_<outfit>_<slot> with no armor protection.
"""

SLOTS = ("head", "chest", "legs", "feet")
SLOT_NAMES = {"head": "Hat", "chest": "Top", "legs": "Bottoms", "feet": "Shoes"}
WEAR_SLOT = {"head": "slot.armor.head", "chest": "slot.armor.chest", "legs": "slot.armor.legs", "feet": "slot.armor.feet"}

# Wholesale prices (cents) a clothing store pays per piece. The Galaxy Fashion outlet sells at OUTLET_MARKUP times this.
WHOLESALE = {"head": 4000, "chest": 8000, "legs": 6000, "feet": 4000}
OUTLET_MARKUP = 2

SEASONS = {
    "winter": dict(name="Winter", colour="§b", months=(12, 1, 2)),
    "spring": dict(name="Spring", colour="§d", months=(3, 4, 5)),
    "summer": dict(name="Summer", colour="§e", months=(6, 7, 8)),
    "fall": dict(name="Fall", colour="§6", months=(9, 10, 11)),
}
SEASON_ORDER = ("winter", "spring", "summer", "fall")


def P(name, style, pattern="solid", **kw):
    """One piece: its name, its cut (see draw_fashion.py) and its pattern."""
    return dict(name=name, style=style, pattern=pattern, **kw)


# Colours: main, second (pattern), trim. Styles per slot:
#   head:  beanie, cap, tophat, sunhat, crown, bucket, beret, sailor, visor
#   chest: parka, sweater, coat, jacket, raincoat, cardigan, shirt, tee
#   legs:  pants, shorts, skirt
#   feet:  boots, sneakers, shoes, sandals
OUTFITS = {
    # ---------- winter ----------
    "aurora": dict(season="winter", name="Northern Lights", about="A puffy parka in deep teal with an aurora glow.",
                   colours=((28, 92, 110), (98, 226, 190), (236, 244, 250)), pieces={
        "head": P("Aurora Beanie", "beanie", "stripes"),
        "chest": P("Aurora Parka", "parka", "fade", trim="fur"),
        "legs": P("Snow Pants", "pants", "solid"),
        "feet": P("Snow Boots", "boots", "solid", trim="fur")}),
    "cabin": dict(season="winter", name="Cozy Cabin", about="A knitted sweater, plaid trousers and warm boots.",
                  colours=((168, 40, 48), (240, 232, 216), (74, 52, 36)), pieces={
        "head": P("Knit Hat", "beanie", "knit"),
        "chest": P("Fair Isle Sweater", "sweater", "knit"),
        "legs": P("Plaid Trousers", "pants", "plaid"),
        "feet": P("Cabin Boots", "boots", "solid", trim="fur")}),
    "gala": dict(season="winter", name="Midnight Gala", about="A velvet coat and top hat for New Year's Eve.",
                 colours=((30, 26, 58), (206, 170, 72), (16, 16, 22)), pieces={
        "head": P("Gala Top Hat", "tophat", "band"),
        "chest": P("Velvet Coat", "coat", "buttons"),
        "legs": P("Dress Trousers", "pants", "pinstripe"),
        "feet": P("Shiny Shoes", "shoes", "shine")}),
    # ---------- spring ----------
    "blossom": dict(season="spring", name="Cherry Blossom", about="Soft pink with blossoms, made for spring walks.",
                    colours=((242, 170, 196), (255, 240, 246), (128, 70, 96)), pieces={
        "head": P("Flower Crown", "crown", "flowers"),
        "chest": P("Blossom Jacket", "jacket", "flowers"),
        "legs": P("White Pants", "pants", "solid", main=(242, 240, 236)),
        "feet": P("Petal Sneakers", "sneakers", "solid")}),
    "rainy": dict(season="spring", name="Rainy Day", about="A bright yellow raincoat with matching hat and boots.",
                  colours=((250, 204, 40), (60, 110, 190), (40, 44, 56)), pieces={
        "head": P("Rain Hat", "bucket", "solid"),
        "chest": P("Raincoat", "raincoat", "buttons"),
        "legs": P("Blue Jeans", "pants", "denim", main=(60, 96, 170)),
        "feet": P("Rain Boots", "boots", "shine")}),
    "garden": dict(season="spring", name="Garden Party", about="Pastel layers and a wide sun hat.",
                   colours=((168, 214, 178), (250, 236, 180), (120, 96, 70)), pieces={
        "head": P("Garden Sun Hat", "sunhat", "band"),
        "chest": P("Pastel Cardigan", "cardigan", "buttons"),
        "legs": P("Linen Chinos", "pants", "solid", main=(232, 218, 186)),
        "feet": P("Loafers", "shoes", "solid", main=(140, 96, 64))}),
    # ---------- summer ----------
    "beach": dict(season="summer", name="Beach Day", about="A tropical shirt, swim shorts and sandals.",
                  colours=((24, 170, 190), (250, 120, 90), (250, 236, 200)), pieces={
        "head": P("Straw Hat", "sunhat", "straw", main=(226, 196, 120)),
        "chest": P("Tropical Shirt", "shirt", "flowers"),
        "legs": P("Swim Shorts", "shorts", "stripes"),
        "feet": P("Sandals", "sandals", "solid", main=(160, 110, 70))}),
    "festival": dict(season="summer", name="Festival", about="Tie-dye, denim shorts and a bucket hat.",
                     colours=((156, 90, 230), (250, 210, 70), (250, 250, 250)), pieces={
        "head": P("Bucket Hat", "bucket", "dots"),
        "chest": P("Tie-Dye Tee", "tee", "tiedye"),
        "legs": P("Denim Shorts", "shorts", "denim", main=(84, 126, 196)),
        "feet": P("High-Tops", "sneakers", "solid")}),
    "sailor": dict(season="summer", name="Ocean Sailor", about="Navy and white stripes for life by the sea.",
                   colours=((236, 240, 246), (30, 52, 110), (196, 40, 48)), pieces={
        "head": P("Sailor Cap", "sailor", "band"),
        "chest": P("Striped Shirt", "shirt", "stripes"),
        "legs": P("Navy Trousers", "pants", "solid", main=(30, 52, 110)),
        "feet": P("Boat Shoes", "shoes", "solid", main=(150, 104, 66))}),
    # ---------- fall ----------
    "harvest": dict(season="fall", name="Harvest", about="Flannel, corduroy and leather boots.",
                    colours=((176, 64, 38), (40, 34, 30), (120, 80, 46)), pieces={
        "head": P("Flat Cap", "cap", "plaid"),
        "chest": P("Flannel Shirt", "shirt", "plaid"),
        "legs": P("Corduroy Pants", "pants", "cord", main=(132, 96, 58)),
        "feet": P("Leather Boots", "boots", "solid", main=(96, 60, 34))}),
    "varsity": dict(season="fall", name="Varsity", about="A letterman jacket, a cap and track pants.",
                    colours=((36, 87, 235), (250, 250, 250), (20, 24, 40)), pieces={
        "head": P("Varsity Cap", "cap", "solid"),
        "chest": P("Letterman Jacket", "jacket", "letter"),
        "legs": P("Track Pants", "pants", "sidestripe", main=(24, 28, 44)),
        "feet": P("Court Sneakers", "sneakers", "solid", main=(246, 246, 246))}),
    "spice": dict(season="fall", name="Pumpkin Spice", about="A chunky orange knit and a cosy beret.",
                  colours=((222, 120, 40), (250, 226, 190), (92, 58, 36)), pieces={
        "head": P("Beret", "beret", "solid", main=(120, 46, 40)),
        "chest": P("Chunky Knit", "sweater", "cable"),
        "legs": P("Brown Skirt", "skirt", "solid", main=(110, 70, 44)),
        "feet": P("Ankle Boots", "boots", "solid", main=(70, 46, 30))}),
}


def item_id(outfit, slot):
    return f"galaxysmp:fashion_{outfit}_{slot}"


def pieces():
    """Every piece: [(item id, outfit id, slot)] in catalog order."""
    return [(item_id(o, s), o, s) for o in OUTFITS for s in SLOTS]


def find(item):
    """(outfit id, slot) for a fashion item id, or None."""
    if not isinstance(item, str) or not item.startswith("galaxysmp:fashion_"):
        return None
    rest = item[len("galaxysmp:fashion_"):]
    outfit, _, slot = rest.rpartition("_")
    if outfit in OUTFITS and slot in SLOTS:
        return outfit, slot
    return None


def season_of(day):
    """(season id, year) for a date: winter runs Dec-Feb and is named after December's year."""
    m = day.month
    for sid, s in SEASONS.items():
        if m in s["months"]:
            return sid, (day.year - 1 if sid == "winter" and m < 12 else day.year)
    return "winter", day.year


def season_end(day):
    """The first day of the next season."""
    import datetime
    sid, year = season_of(day)
    first = {"winter": (year + 1, 3), "spring": (year, 6), "summer": (year, 9), "fall": (year, 12)}[sid]
    return datetime.date(first[0], first[1], 1)


def outfits_of(season):
    return [o for o, d in OUTFITS.items() if d["season"] == season]


def lore(item):
    """The lines under a piece's name."""
    hit = find(item)
    if hit is None:
        return []
    o = OUTFITS[hit[0]]
    s = SEASONS[o["season"]]
    return [f"{s['colour']}{s['name']} Collection · {o['name']}", f"§7Limited: sold only in {s['name'].lower()}",
            "§7Cosmetic: no armor protection"]


# ---------- work uniforms (uniforms.py): worn only during a work shift ----------
# Same drawing rules as the outfits (resource-pack/draw_fashion.py), kept plain: two or three colours, one small detail.
UNIFORMS = {
    "police": dict(name="Police", colours=((34, 48, 96), (214, 178, 72), (22, 24, 34)), pieces={
        "head": P("Police Cap", "cap", "solid"),
        "chest": P("Police Shirt", "shirt", "badge"),
        "legs": P("Police Trousers", "pants", "solid"),
        "feet": P("Duty Shoes", "shoes", "solid", main=(28, 28, 32))}),
    "firefighter": dict(name="Firefighter", colours=((176, 146, 84), (236, 220, 70), (190, 40, 36)), pieces={
        "head": P("Fire Helmet", "bucket", "solid", main=(190, 40, 36)),
        "chest": P("Turnout Coat", "coat", "reflect"),
        "legs": P("Turnout Pants", "pants", "reflect"),
        "feet": P("Fire Boots", "boots", "solid", main=(28, 28, 32))}),
    "chef": dict(name="Chef", colours=((240, 240, 236), (40, 40, 44), (200, 200, 196)), pieces={
        "head": P("Chef's Hat", "chefhat", "solid"),
        "chest": P("Chef's Jacket", "coat", "buttons"),
        "legs": P("Kitchen Pants", "pants", "solid", main=(40, 40, 44)),
        "feet": P("Kitchen Shoes", "shoes", "solid", main=(28, 28, 32))}),
    "cashier": dict(name="Cashier", colours=((36, 87, 235), (246, 246, 246), (24, 36, 90)), pieces={
        "head": P("Store Visor", "visor", "solid"),
        "chest": P("Store Polo", "tee", "nametag"),
        "legs": P("Khaki Pants", "pants", "solid", main=(196, 176, 130)),
        "feet": P("Work Shoes", "shoes", "solid", main=(28, 28, 32))}),
}


def uniform_id(job, slot):
    return f"galaxysmp:uniform_{job}_{slot}"


def uniform_pieces():
    """Every uniform piece: [(item id, job, slot)]."""
    return [(uniform_id(j, s), j, s) for j in UNIFORMS for s in SLOTS]


def is_uniform(item):
    return isinstance(item, str) and item.startswith("galaxysmp:uniform_")
