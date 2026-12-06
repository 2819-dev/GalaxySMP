"""Writes the two data modules the engine reads: data/levels.js and data/build.js (exact contract in SPEC.md).

Both files are plain ES modules whose default export is a JSON-style object, so they can be read by node, by the engine,
or by any JSON-aware tool (strip the `export default` and the final `;`).
"""
import json

from . import palettes as pal

MAX_BOX_BLOCKS = 32768
AREA_MARGIN = 2


# ------------------------------------------------------------------------------------------------ the data
def worlds_list(built):
    """All ten worlds. `built` = {world: [level ids]}; worlds that are not built have an empty list ("Coming soon")."""
    out = []
    for w in range(1, 11):
        th = pal.THEMES[w]
        out.append({"id": w, "name": th.name, "theme": th.category, "color": th.color, "levels": list(built.get(w, []))})
    return out


def levels_data(hub, levels):
    built = {}
    for l in levels:
        built.setdefault(l.world, []).append(l.id)
    return {
        "version": 1,
        "worlds": worlds_list(built),
        "hub": hub.data,
        "levels": [l.to_dict() for l in levels],
    }


def split_box(b, limit=MAX_BOX_BLOCKS):
    """Cut a box (x1,y1,z1,x2,y2,z2) in halves along its longest side until each piece has <= limit blocks."""
    x1, y1, z1, x2, y2, z2 = b
    vol = (x2 - x1 + 1) * (y2 - y1 + 1) * (z2 - z1 + 1)
    if vol <= limit:
        return [b]
    sx, sy, sz = x2 - x1, y2 - y1, z2 - z1
    if sx >= sy and sx >= sz:
        m = x1 + sx // 2
        return split_box((x1, y1, z1, m, y2, z2), limit) + split_box((m + 1, y1, z1, x2, y2, z2), limit)
    if sy >= sz:
        m = y1 + sy // 2
        return split_box((x1, y1, z1, x2, m, z2), limit) + split_box((x1, m + 1, z1, x2, y2, z2), limit)
    m = z1 + sz // 2
    return split_box((x1, y1, z1, x2, y2, m), limit) + split_box((x1, y1, m + 1, x2, y2, z2), limit)


def _intersects(a, b):
    return not (a[5] < b[2] or b[5] < a[2] or a[6] < b[3] or b[6] < a[3] or a[7] < b[4] or b[7] < a[4])


def bottom_up(ops):
    """Order the boxes lowest first (supports before what sits on them). Boxes that overlap keep their drawing order, so the
    result is identical to drawing them as listed; if sorting would flip an overlap, the original order is kept."""
    order = sorted(range(len(ops)), key=lambda i: (ops[i][3], i))
    pos = {i: n for n, i in enumerate(order)}
    for j in range(len(ops)):
        for i in range(j):
            if pos[i] > pos[j] and ops[i][3] > ops[j][3]:
                a, b = ops[i], ops[j]
                if (a[0], a[1]) != (b[0], b[1]) and _intersects(a, b):
                    return list(ops)
    return [ops[i] for i in order]


class BuildTable:
    """Shared palette and state tables for the whole build.js file."""

    def __init__(self):
        self.palette = ["minecraft:air"]
        self.states = [{}]
        self._p = {"minecraft:air": 0}
        self._s = {None: 0}

    def block(self, name):
        if name not in self._p:
            self._p[name] = len(self.palette)
            self.palette.append(name)
        return self._p[name]

    def state(self, skey):
        if skey not in self._s:
            self._s[skey] = len(self.states)
            self.states.append(dict(skey))
        return self._s[skey]


def step_for(table, label, area, ops):
    boxes = []
    for (b, skey, x1, y1, z1, x2, y2, z2, role) in bottom_up(ops):
        # air boxes are kept (they carve out earlier boxes); the generator does not use any today
        pi, si = table.block(b), table.state(skey)
        for piece in split_box((x1, y1, z1, x2, y2, z2)):
            boxes.append([pi, si] + list(piece))
    return {"label": label, "area": list(area), "boxes": boxes}


def build_data(hub, levels):
    table = BuildTable()
    steps = []
    hb = hub.bounds
    steps.append(step_for(table, "Hub", [hb[0] - AREA_MARGIN, hb[1] - AREA_MARGIN, hb[2] - AREA_MARGIN,
                                         hb[3] + AREA_MARGIN, hb[4] + AREA_MARGIN, hb[5] + AREA_MARGIN], hub.canvas.ops))
    for l in levels:
        b = l.bounds()
        area = [b[0] - AREA_MARGIN, b[1] - AREA_MARGIN, b[2] - AREA_MARGIN, b[3] + AREA_MARGIN, b[4] + AREA_MARGIN, b[5] + AREA_MARGIN]
        steps.append(step_for(table, "World %d - Level %d: %s" % (l.world, l.index, l.name), area, l.canvas.ops))
    return {"version": 1, "palette": table.palette, "states": table.states, "steps": steps}


# ------------------------------------------------------------------------------------------------ writing JS
def _scalar(v):
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float):
        if v == int(v) and abs(v) < 1e15:
            return str(int(v))
        return repr(round(v, 3))
    if isinstance(v, int):
        return str(v)
    if isinstance(v, str):
        return json.dumps(v, ensure_ascii=False)
    if v is None:
        return "null"
    raise TypeError("cannot write %r" % (v,))


def one_line(v):
    if isinstance(v, dict):
        return "{" + ", ".join("%s: %s" % (json.dumps(k), one_line(x)) for k, x in v.items()) + "}"
    if isinstance(v, (list, tuple)):
        return "[" + ", ".join(one_line(x) for x in v) + "]"
    return _scalar(v)


def dump(v, indent=0, width=118):
    """Readable JSON: short things on one line, long dicts and lists one entry per line."""
    pad = "  " * indent
    line = one_line(v)
    if len(line) + len(pad) <= width or not isinstance(v, (dict, list, tuple)):
        return line
    if isinstance(v, dict):
        inner = ",\n".join('%s  %s: %s' % (pad, json.dumps(k), dump(x, indent + 1, width)) for k, x in v.items())
        return "{\n" + inner + "\n" + pad + "}"
    inner = ",\n".join("%s  %s" % (pad, dump(x, indent + 1, width)) for x in v)
    return "[\n" + inner + "\n" + pad + "]"


HEADER = """// GENERATED by parkour-plus/gen ({what}). Do not edit by hand: change the generator and run `python3 -m gen`.
// {note}
"""


def js_text(data, what, note):
    return HEADER.format(what=what, note=note) + "export default " + dump(data) + ";\n"


def write_levels_js(path, data):
    text = js_text(data, "levels.js", "Levels, worlds and the hub: positions are relative to the map anchor (see SPEC.md).")
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    return len(text.encode("utf-8"))


def write_build_js(path, data):
    text = js_text(data, "build.js", "Blocks to place: boxes are [paletteIdx, stateIdx, x1, y1, z1, x2, y2, z2], listed bottom-up.")
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    return len(text.encode("utf-8"))


def box_count(build):
    return sum(len(s["boxes"]) for s in build["steps"])
