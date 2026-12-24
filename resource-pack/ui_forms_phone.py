# The phone and its apps (2.188, laid out like the real apps in 2.189), on top of ui_forms_modern.py and
# ui_forms_v6.py (run those first, then this; all three are safe to run again).
#
# A form whose title ends with the hidden marker from ui.app_title (§p§h§<app> and §p§w§<look>) opens as a phone:
#   * a real phone shape: as tall as the screen allows and about half as wide (52 %); on an iPad-shaped screen a
#     wide tablet instead (see phone_only / tablet_only below); a dark bezel, the camera cut-out, a status bar, the home bar (tap it to close)
#   * the app's own look (bank / biz / site: textures by draw_modern_v6.py), like bank.galaxymc.us and biz.galaxymc.us
#   * the page scrolls under a big title (the form title) and a grey line (the form text), like the real apps
# The page is built from the form's elements (buttons, labels, headers) and hidden markers at the end of their
# text (ui.py writes them, see ui.APP_*), so the plugin can make the same parts as the real apps:
#   §p§u§1 / §2 / §3   a card: its top, a line inside it (label, header = big text, or a button = a row in the card),
#                      its bottom.  §4 / §5 / §6 the same for the big balance card ("hero").
#   §p§u§7             a quick action: round icon tiles in one row, 4 across
#   §p§u§8 / §9        a tab in the bar at the bottom (§9 = the page you are on), 5 across
#   §p§u§a             a big pill button (the real apps' main button)
#   §p§v               the part above the quick actions (the balance card); everything else goes below them
#   no marker          buttons are rows (icon, two lines, chevron); labels are plain lines; headers are big lines
# The phone's home screen (app "home") is the clock and the app icons, 3 to a row (§p§r§<row> on each icon and in the title).
# Menus and input forms both work this way. Forms without the marker look exactly as before.
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
P = os.path.join(HERE, "src", "ui", "server_form.json")
s = open(P).read()
d = json.loads(re.sub(r"^\s*//.*$", "", s, flags=re.M))
for k in [k for k in d if k.startswith(("gsmp_phone", "gsmp_app_", "gsmp_ap_"))]:
    del d[k]

# the same codes as endstone-plugin/src/endstone_galaxylink/ui.py (each a real colour code, so it never shows)
APPS = {"bank": "b", "biz": "d", "community": "c", "delivery": "6", "gov": "g", "gps": "a", "camera": "8", "notes": "e",
        "search": "9", "start": "5", "home": "h",
        # 2.192: the other menus open in the phone too
        "jobs": "j", "shop": "s", "plot": "p", "cars": "q", "pets": "t", "quests": "u", "staff": "n", "police": "m", "dmv": "i",
        "hotels": "1", "parking": "2", "fire": "3", "food": "4", "register": "7", "towns": "f", "editor": "v",
        "phone": "0"}
LOOKS = {"bank": "1", "biz": "2", "site": "3"}
MARK, LOOK, PART, ZONE = "\u00a7p\u00a7h", "\u00a7p\u00a7w", "\u00a7p\u00a7u", "\u00a7p\u00a7v"
ROW, HOME_ROWS = "\u00a7p\u00a7r", "123456789abcdef"   # home screen rows (ui.ROW, Phone.ROWS)
SMOOTH = {"font_type": "smooth", "shadow": False}
WHITE, GREY, DARK = [1, 1, 1], [0.66, 0.69, 0.82], [0.07, 0.07, 0.1]
ACCENT = {"bank": [0.31, 0.42, 1.0], "biz": [1.0, 0.36, 0.57], "site": [0.36, 0.55, 1.0]}
TAB_ON = {"bank": WHITE, "biz": [1.0, 0.36, 0.57], "site": WHITE}


def has(text, prop="#title_text"):
    return f"(not (({prop} - '{text}') = {prop}))"


def look(name):
    return has(LOOK + "\u00a7" + LOOKS[name])


def part(code):
    return has(PART + "\u00a7" + code, "#form_button_text")


ANY_PART = "(" + " or ".join(part(c) for c in "123456") + ")"
QUICK, TAB = part("7"), f"({part('8')} or {part('9')})"
IN_TOP = has(ZONE, "#form_button_text")
HOME = has(MARK + "\u00a7h")
NOT_ROWS = f"((not {QUICK}) and (not {TAB}))"


def when(cond):
    return [{"binding_name": "#title_text"}, {"binding_type": "view", "source_property_name": cond, "target_property_name": "#visible"}]


def coll(name, over=None):
    b = {"binding_name": name, "binding_type": "collection", "binding_collection_name": "form_buttons"}
    if over:
        b["binding_name_override"] = over
    return b


def item_when(cond):
    """Bindings for a control inside one form element: its text, the title (for the look) and when to show."""
    return [coll("#form_button_text"), {"binding_name": "#title_text"},
            {"binding_type": "view", "source_property_name": cond, "target_property_name": "#visible"}]


def label(text, colour=WHITE, scale=1.0, align="left", size=("100%", "default"), **kw):
    o = dict({"type": "label", "text": text, "color": colour, "font_scale_factor": scale, "text_alignment": align,
              "size": list(size), "max_size": [size[0], "default"] if size[1] == "default" else list(size)}, **SMOOTH)
    o.update(kw)
    return o


def img(tex, size=("100%", "100%"), **kw):
    o = {"type": "image", "texture": tex, "size": list(size), "bilinear": True}
    o.update(kw)
    return o


def stack(controls, orient="vertical", size=("100%", "100%c"), **kw):
    o = {"type": "stack_panel", "orientation": orient, "size": list(size), "controls": controls}
    o.update(kw)
    return o


def gap(h):
    return {"type": "panel", "size": ["100%", h]}


def themed(name, make):
    """One copy of a control for each look, shown when the title has that look."""
    return [{f"{name}_{t}": dict(make(t), bindings=when(look(t)))} for t in LOOKS]


ELEMENT_TEXT = "#form_button_text"
TEXT_B = [coll("#form_button_text")]
ICON_B = [coll("#form_button_texture", "#texture"), coll("#form_button_texture_file_system", "#texture_file_system")]


def card_line(kind, big=False):
    """A label or header inside a card (kind 'card') or the balance card (kind 'hero')."""
    code = "2" if kind == "card" else "5"
    text = label(ELEMENT_TEXT, WHITE, 1.55 if big else 0.9, size=("100% - 20px", "default"), offset=[10, 0], bindings=TEXT_B)
    return {f"{kind}_line": {"type": "panel", "size": ["100%", "100%c"], "bindings": item_when(part(code)), "controls":
        themed("bg", lambda t: img(f"textures/ui/gsmp_ap_{t}_{kind}_mid", ("100%", "100%sm"), layer=1)) + [
        {"text": stack([{"pad": gap(2.5)}, {"t": text}, {"pad2": gap(2.5)}], layer=2)}]}}


def caps(kind):
    top, bot = ("1", "3") if kind == "card" else ("4", "6")
    return [{f"{kind}_{piece}": {"type": "panel", "size": ["100%", 9], "bindings": item_when(part(code)),
                                 "controls": themed("cap", lambda t, piece=piece: img(f"textures/ui/gsmp_ap_{t}_{kind}_{piece}"))}}
            for code, piece in ((top, "top"), (bot, "bot"))]


def element(zone_cond, kids):
    return stack(kids, bindings=[coll("#form_button_text"), {"binding_type": "view", "source_property_name": zone_cond,
                                                             "target_property_name": "#visible"}])


def label_el(zone_cond, big=False):
    plain = label(ELEMENT_TEXT, WHITE, 1.2 if big else 0.9, size=("100% - 4px", "default"), offset=[2, 0], bindings=TEXT_B)
    card, hero = caps("card"), caps("hero")
    return element(zone_cond, [card[0], hero[0], card_line("card", big), card_line("hero", big),
                               {"plain": stack([{"pad": gap(3 if big else 2)}, {"t": plain}, {"pad2": gap(2)}],
                                               bindings=item_when(f"(not {ANY_PART})"))}, card[1], hero[1]])


def row_button(t, flat=False):
    """A row: the icon on the left, the text (two lines) next to it and a chevron."""
    tex = (lambda x: "textures/ui/gsmp_m_fill" if x == "default" else f"textures/ui/gsmp_ap_{t}_inrow_hover") if flat else \
        (lambda x: f"textures/ui/gsmp_ap_{t}_row" if x == "default" else f"textures/ui/gsmp_ap_{t}_row_hover")
    h = 28 if flat else 32
    return {"type": "panel", "size": ["100%", h + (0 if flat else 3)], "controls": [
        {"b@common_buttons.light_text_button": {
            "$pressed_button_name": "button.form_button_click", "anchor_from": "top_left", "anchor_to": "top_left",
            "size": ["100% - 8px" if flat else "100%", h], "offset": [4, 0] if flat else [0, 0], "layer": 2,
            "$default_button_texture": tex("default"), "$hover_button_texture": tex("hover"), "$pressed_button_texture": tex("hover"),
            "$locked_button_texture": tex("default"), "$default_text_color": WHITE, "$hover_text_color": WHITE,
            "$pressed_text_color": WHITE, "$locked_text_color": GREY, "$button_text": "#form_button_text",
            "$button_text_binding_type": "collection", "$button_text_grid_collection_name": "form_buttons", "$font_type": "smooth",
            "$font_scale_factor": 0.85, "$anchor": "left_middle", "$text_alignment": "left", "$new_ui_label_offset": [28, 0],
            "$button_text_max_size": ["100% - 40px", 20],
            "bindings": [{"binding_type": "collection_details", "binding_collection_name": "form_buttons"}]}},
        {"icon": img("", (20, 20), offset=[9 if flat else 5, 0], anchor_from="left_middle", anchor_to="left_middle", layer=6,
                     bindings=ICON_B + [{"binding_type": "view", "source_property_name": "(not ((#texture = '') or (#texture = 'loading')))",
                                         "target_property_name": "#visible"}])},
        {"chev": label(">", GREY, 0.9, size=(8, 10), anchor_from="right_middle", anchor_to="right_middle",
                       offset=[-8 if flat else -6, 0], layer=6)}]}


def primary_button(t):
    tex = lambda x: f"textures/ui/gsmp_ap_{t}_primary" + ("" if x == "default" else "_hover")
    col = DARK if t == "biz" else WHITE
    return {"type": "panel", "size": ["100%", 30], "controls": [
        {"b@common_buttons.light_text_button": {
            "$pressed_button_name": "button.form_button_click", "size": ["100%", 24], "anchor_from": "top_middle", "anchor_to": "top_middle",
            "$default_button_texture": tex("default"), "$hover_button_texture": tex("hover"), "$pressed_button_texture": tex("hover"),
            "$locked_button_texture": tex("default"), "$default_text_color": col, "$hover_text_color": col, "$pressed_text_color": col,
            "$locked_text_color": col, "$button_text": "#form_button_text", "$button_text_binding_type": "collection",
            "$button_text_grid_collection_name": "form_buttons", "$font_type": "smooth", "$font_scale_factor": 0.9,
            "bindings": [{"binding_type": "collection_details", "binding_collection_name": "form_buttons"}]}}]}


def button_el(zone_cond):
    kids = []
    for t in LOOKS:
        kids.append({f"row_{t}": dict(row_button(t), bindings=item_when(f"({look(t)} and (not {ANY_PART}) and (not {part('a')}))"))})
        kids.append({f"inrow_{t}": dict(row_button(t, True), bindings=item_when(f"({look(t)} and {part('2')})"))})
        kids.append({f"hrow_{t}": dict(row_button(t, True), bindings=item_when(f"({look(t)} and {part('5')})"))})
        kids.append({f"primary_{t}": dict(primary_button(t), bindings=item_when(f"({look(t)} and {part('a')})"))})
    # a row inside a card sits on the card's middle piece: the backs are under the rows
    backs = [{f"{kind}_back": {"type": "panel", "size": ["100%", 28], "bindings": item_when(part(code)),
                               "controls": themed("bg", lambda t, kind=kind: img(f"textures/ui/gsmp_ap_{t}_{kind}_mid", layer=1))}}
             for kind, code in (("card", "2"), ("hero", "5"))]
    holder = {"holder": {"type": "panel", "size": ["100%", "100%c"], "controls": [
        {"backs": dict(stack(backs), layer=1)}, {"fg": dict(stack(kids), layer=2)}]}}
    card, hero = caps("card"), caps("hero")
    return element(zone_cond, [card[0], hero[0], holder, card[1], hero[1]])


def factory(name, orient, size, ids):
    return stack([], orient, size, factory={"name": "buttons", "control_ids": ids}, collection_name="form_buttons",
                 bindings=[{"binding_name": "#form_button_contents", "binding_name_override": "#collection_length"}])


def factory_panel(name, zone_cond):
    """A list of the form's elements (one control per element), showing only those that belong here."""
    d[f"gsmp_ap_{name}_button"] = button_el(zone_cond)
    d[f"gsmp_ap_{name}_label"] = label_el(zone_cond)
    d[f"gsmp_ap_{name}_header"] = label_el(zone_cond, big=True)
    return factory(name, "vertical", ("100%", "100%c"), {
        "button": f"@server_form.gsmp_ap_{name}_button", "label": f"@server_form.gsmp_ap_{name}_label",
        "header": f"@server_form.gsmp_ap_{name}_header", "divider": "@server_form.gsmp_ap_divider"})


d["gsmp_ap_divider"] = {"type": "panel", "size": ["100%", 6]}
d["gsmp_ap_none"] = {"type": "panel", "size": [0, 0]}


def small_tile(kind):
    """A quick action (kind 'quick') or a tab (kind 'tab'), from one form button."""
    quick = kind == "quick"
    w, h = ("25%", 44) if quick else ("20%", 26)
    face = []
    for t in LOOKS:
        if quick:
            face += [{f"tile_{t}": img(f"textures/ui/gsmp_ap_{t}_quick_tile", ("100% - 2px", "100% - 4px"), layer=1, bindings=when(look(t)))},
                     {f"circle_{t}": img(f"textures/ui/gsmp_ap_{t}_quick", (18, 18), offset=[0, 5], anchor_from="top_middle",
                                         anchor_to="top_middle", layer=2, bindings=when(look(t)))},
                     {f"glyph_{t}": img("", (11, 11), offset=[0, 8.5], anchor_from="top_middle", anchor_to="top_middle", layer=3,
                                        color=ACCENT[t], bindings=ICON_B + when(look(t)))}]
        else:
            on = f"({look(t)} and {part('9')})"
            face += [{f"on_{t}": img(f"textures/ui/gsmp_ap_{t}_tab_on", ("100% - 3px", "100% - 2px"), layer=1, bindings=item_when(on))},
                     {f"glyph_on_{t}": img("", (11, 11), offset=[0, 3], anchor_from="top_middle", anchor_to="top_middle", layer=3,
                                           color=TAB_ON[t], bindings=ICON_B + item_when(on))},
                     {f"name_on_{t}": label(ELEMENT_TEXT, TAB_ON[t], 0.62, "center", ("100%", 8), offset=[0, 15], layer=3,
                                            anchor_from="top_middle", anchor_to="top_middle", bindings=item_when(on))}]
    if not quick:
        face = [{f"bar_{t}": img(f"textures/ui/gsmp_ap_{t}_tabbar", ("100% + 4px", "100% + 2px"), layer=0, bindings=when(look(t)))}
                for t in LOOKS] + face
    if quick:
        face += [{"name": label(ELEMENT_TEXT, WHITE, 0.6, "center", ("100% - 2px", 8), offset=[0, 28], layer=3,
                                anchor_from="top_middle", anchor_to="top_middle", bindings=TEXT_B)}]
    else:
        face += [{"glyph_off": img("", (11, 11), offset=[0, 3], anchor_from="top_middle", anchor_to="top_middle", layer=3,
                                   color=[0.58, 0.61, 0.74], bindings=ICON_B + item_when(part("8")))},
                 {"name_off": label(ELEMENT_TEXT, [0.62, 0.65, 0.78], 0.62, "center", ("100%", 8), offset=[0, 15], layer=3,
                                    anchor_from="top_middle", anchor_to="top_middle", bindings=item_when(part("8")))}]
    btn = {"b@common.button": {"$pressed_button_name": "button.form_button_click", "size": ["100% - 4px", "100% - 4px"], "layer": 4,
                               "sound_name": "random.click",
                               "bindings": [{"binding_type": "collection_details", "binding_collection_name": "form_buttons"}], "controls": [
        {"default": {"type": "panel", "size": ["100%", "100%"]}},
        {"hover": img("textures/ui/gsmp_app_hover", alpha=0.6)}, {"pressed": img("textures/ui/gsmp_app_press", alpha=0.6)}]}}
    return {"type": "panel", "size": [w, h], "bindings": [coll("#form_button_text"), {
        "binding_type": "view", "source_property_name": QUICK if quick else TAB, "target_property_name": "#visible"}],
        "controls": face + [btn]}


def small_panel(kind):
    d[f"gsmp_ap_{kind}"] = small_tile(kind)
    none = "@server_form.gsmp_ap_none"
    return factory(kind, "horizontal", ("100%", "100%c"),
                   {"button": f"@server_form.gsmp_ap_{kind}", "label": none, "header": none, "divider": none})


GENERIC = has(MARK + "\u00a7" + APPS["phone"])   # a page of the phone itself: any other menu
IN_CARD = has("\u00a7p\u00a7k", "#form_text")


def TEXT_IS(cond):
    return [{"binding_name": "#form_text"}, {"binding_type": "view", "source_property_name": cond, "target_property_name": "#visible"}]


TITLE = label("#title_text", WHITE, 1.45, size=("100% - 24px", 14), bindings=[{"binding_name": "#title_text"}])
d["gsmp_ap_page"] = stack([
    {"top_pad": gap(2)},
    {"title_row": {"type": "panel", "size": ["100%", 18], "controls": [
        {f"icon_{app}": img(f"textures/ui/gsmp_app_{app}_tile", (16, 16), anchor_from="left_middle", anchor_to="left_middle",
                            bindings=when(has(MARK + "\u00a7" + code)))} for app, code in APPS.items() if app not in ("home", "bank", "phone")] + [
        {"t_icon": dict(TITLE, offset=[21, 0], anchor_from="left_middle", anchor_to="left_middle",
                        bindings=when(f"((not {look('bank')}) and (not {GENERIC}))"))},
        {"t_plain": dict(TITLE, anchor_from="left_middle", anchor_to="left_middle", bindings=when(f"({look('bank')} or {GENERIC})"))}]}},
    # 2.193: page text from ui.page (marker §p§k) is a card of white text; a short line without it is the grey line
    {"sub": label("#form_text", GREY, 0.85, size=("100% - 2px", "default"), bindings=TEXT_IS(f"(not {IN_CARD})"))},
    {"info": stack([{"pad0": gap(4)}] + [
        {f"info_{t}": stack([{"top": img(f"textures/ui/gsmp_ap_{t}_card_top", ("100%", 9))},
                             {"mid": {"type": "panel", "size": ["100%", "100%c"], "controls": [
                                 {"bg": img(f"textures/ui/gsmp_ap_{t}_card_mid", ("100%", "100%sm"), layer=1)},
                                 {"text": label("#form_text", WHITE, 0.9, size=("100% - 20px", "default"), offset=[10, 0], layer=2,
                                                bindings=[{"binding_name": "#form_text"}])}]}},
                             {"bot": img(f"textures/ui/gsmp_ap_{t}_card_bot", ("100%", 9))}], bindings=when(look(t)))} for t in LOOKS],
                   bindings=TEXT_IS(IN_CARD))},
    {"gap1": gap(6)},
    {"top": factory_panel("top", f"({IN_TOP} and {NOT_ROWS})")},
    {"gap2": gap(4)},
    {"quick": small_panel("quick")},
    {"gap3": gap(4)},
    {"main": factory_panel("main", f"((not {IN_TOP}) and {NOT_ROWS})")},
    {"end": gap(34)}], size=("100% - 6px", "100%c"))   # room to scroll the last rows above the tab bar

d["gsmp_ap_scroll@common.scrolling_panel"] = {"anchor_to": "top_left", "anchor_from": "top_left", "$show_background": False,
                                              "size": ["100%", "100%"], "$scrolling_content": "server_form.gsmp_ap_page",
                                              "$scroll_size": [3, "100% - 4px"], "$scrolling_pane_size": ["100% - 2px", "100% - 2px"],
                                              "$scrolling_pane_offset": [1, 0], "$scroll_bar_right_padding_size": [0, 0]}
# the tab bar: each tab draws its own piece of the bar, so a page without tabs has no bar
d["gsmp_ap_tabs"] = {"type": "panel", "size": ["100%", 28], "controls": [{"tabs": dict(small_panel("tab"), layer=2, anchor_from="bottom_middle",
                                                                                      anchor_to="bottom_middle")}]}

# ---------- the home screen ----------
def app_tile(r):
    return {"type": "panel", "size": ["33.3%", 46], "bindings": item_when(has(ROW + "\u00a7" + r, "#form_button_text")), "controls": [
        {"button@common.button": {"$pressed_button_name": "button.form_button_click", "size": [40, 45], "anchor_from": "top_middle",
                                  "anchor_to": "top_middle", "sound_name": "random.click",
                                  "bindings": [{"binding_type": "collection_details", "binding_collection_name": "form_buttons"}],
                                  "controls": [
            {"default": {"type": "panel", "size": ["100%", "100%"]}},
            {"hover": img("textures/ui/gsmp_app_hover")}, {"pressed": img("textures/ui/gsmp_app_press")}]}},
        {"icon": img("", (28, 28), offset=[0, 3], anchor_from="top_middle", anchor_to="top_middle", layer=3, bindings=ICON_B)},
        {"name": label("#form_button_text", [0.93, 0.94, 1], 0.72, "center", ("100% - 2px", 10), offset=[0, 33], anchor_from="top_middle",
                       anchor_to="top_middle", layer=3, bindings=TEXT_B)}]}


# 2.191: no grid (it showed only some apps in the game): one row of up to 3 icons for each row marker in the title,
# each row showing only the icons whose text has its row's marker (the plugin puts 3 in each row)
for r in HOME_ROWS:
    d[f"gsmp_app_tile_{r}"] = app_tile(r)
    d[f"gsmp_app_row_{r}"] = stack([], "horizontal", ("100%", 46), factory={"name": "buttons", "control_ids": {"button": f"@server_form.gsmp_app_tile_{r}"}},
                                   collection_name="form_buttons", bindings=[{"binding_name": "#form_button_contents", "binding_name_override": "#collection_length"},
                                                                             {"binding_name": "#title_text"},
                                                                             {"binding_type": "view", "source_property_name": has(ROW + "\u00a7" + r),
                                                                              "target_property_name": "#visible"}])
d["gsmp_phone_home"] = stack([
    {"gap": gap(4)},
    {"clock": label("#title_text", WHITE, 1.8, "center", ("100%", 19), bindings=[{"binding_name": "#title_text"}])},
    {"line": label("#form_text", [0.75, 0.78, 0.92], 0.85, "center", ("100% - 8px", "default"), bindings=[{"binding_name": "#form_text"}])},
    {"gap2": gap(8)},
    {"apps": {"type": "panel", "size": ["100%", "100%c"], "controls": [
        {"rows": stack([{f"row_{r}@server_form.gsmp_app_row_{r}": {}} for r in HOME_ROWS], size=("100%", "100%c"), max_size=[260, 2000],
                       anchor_from="top_middle", anchor_to="top_middle")}]}},
    {"end": gap(6)}], size=("100% - 4px", "100%c"))
d["gsmp_phone_home_scroll@common.scrolling_panel"] = {"anchor_to": "top_left", "anchor_from": "top_left", "$show_background": False,
                                                      "size": ["100%", "100%"], "$scrolling_content": "server_form.gsmp_phone_home",
                                                      "$scroll_size": [3, "100% - 4px"], "$scrolling_pane_size": ["100% - 2px", "100% - 2px"],
                                                      "$scrolling_pane_offset": [1, 0], "$scroll_bar_right_padding_size": [0, 0]}


def close_button(name, size, tex, hover, glyph=None):
    face = lambda t: img(t, controls=[{"x": img(glyph, (9, 9), layer=1)}] if glyph else [])
    return {f"{name}@common.button": {"$pressed_button_name": "button.menu_exit", "size": size, "layer": 8, "sound_name": "random.click",
                                      "controls": [{"default": face(tex)}, {"hover": face(hover)}, {"pressed": face(hover)}]}}


# 2.190: an iPad on iPad-shaped screens. The game can't say which device it runs on, only the screen's shape, so the
# shape decides: a screen squarer than 1.7 : 1 (iPads are 4:3 to 1.43:1, phones held sideways are about 2.1:1, most
# computers 1.78:1) shows a wide tablet that almost fills the screen, with the tabs as a sidebar on the left. JSON UI
# has no "if" for sizes, so this uses sizes that are hugely positive on one shape and negative (so 0) on the other,
# clamped with min_size / max_size, and clips_children hides what doesn't fit.
BIG = 100000


def phone_only(name, h, controls, **kw):
    """Shown on the phone (the device is taller than wide), 0 tall on the tablet."""
    o = {"type": "panel", "size": ["100%", f"{BIG}% - {BIG}%x"], "min_size": ["100%", 0], "max_size": ["100%", h],
         "clips_children": True, "controls": controls}
    o.update(kw)
    return {name: o}


def tablet_only(name, w, controls, **kw):
    """Shown on the tablet (wider than tall), 0 wide on the phone."""
    o = {"type": "panel", "size": [f"{BIG}% - {BIG}%y", "100%"], "min_size": [0, "100%"], "max_size": [w, "100%"],
         "clips_children": True, "controls": controls}
    o.update(kw)
    return {name: o}


def side_tab():
    """A tab in the tablet's sidebar: the icon and the name in one row."""
    face = []
    for t in LOOKS:
        on = f"({look(t)} and {part('9')})"
        face += [{f"on_{t}": img(f"textures/ui/gsmp_ap_{t}_tab_on", ("100%", "100% - 2px"), layer=1, bindings=item_when(on))},
                 {f"glyph_on_{t}": img("", (11, 11), offset=[7, 0], anchor_from="left_middle", anchor_to="left_middle", layer=3,
                                       color=TAB_ON[t], bindings=ICON_B + item_when(on))},
                 {f"name_on_{t}": label(ELEMENT_TEXT, TAB_ON[t], 0.8, size=("100% - 26px", 9), offset=[23, 0], layer=3,
                                        anchor_from="left_middle", anchor_to="left_middle", bindings=item_when(on))}]
    face += [{"glyph_off": img("", (11, 11), offset=[7, 0], anchor_from="left_middle", anchor_to="left_middle", layer=3,
                               color=[0.58, 0.61, 0.74], bindings=ICON_B + item_when(part("8")))},
             {"name_off": label(ELEMENT_TEXT, [0.7, 0.73, 0.86], 0.8, size=("100% - 26px", 9), offset=[23, 0], layer=3,
                                anchor_from="left_middle", anchor_to="left_middle", bindings=item_when(part("8")))}]
    btn = {"b@common.button": {"$pressed_button_name": "button.form_button_click", "size": ["100%", "100% - 2px"], "layer": 4,
                               "sound_name": "random.click",
                               "bindings": [{"binding_type": "collection_details", "binding_collection_name": "form_buttons"}], "controls": [
        {"default": {"type": "panel", "size": ["100%", "100%"]}},
        {"hover": img("textures/ui/gsmp_app_hover", alpha=0.6)}, {"pressed": img("textures/ui/gsmp_app_press", alpha=0.6)}]}}
    return {"type": "panel", "size": ["100%", 24], "bindings": [coll("#form_button_text"), {
        "binding_type": "view", "source_property_name": TAB, "target_property_name": "#visible"}], "controls": face + [btn]}


d["gsmp_ap_side_tab"] = side_tab()
NAMES = {"bank": "Galaxy Bank", "biz": "Galaxy Business", "community": "Community", "delivery": "Delivery", "gov": "Government",
         "gps": "GPS", "camera": "Camera", "notes": "Notes", "search": "Search", "start": "First Steps",
         "jobs": "Jobs", "shop": "Shop", "plot": "My Plot", "cars": "Cars", "pets": "Pets", "quests": "Quests", "staff": "Staff",
         "police": "Police", "dmv": "DMV", "phone": "Phone", "hotels": "Hotels", "parking": "Parking",
         "fire": "Fire Dept.", "food": "Restaurants", "register": "Register", "towns": "Towns", "editor": "Editor"}
d["gsmp_ap_side"] = stack([
    {"pad": gap(4)},
    {"brand": {"type": "panel", "size": ["100%", 20], "controls": [
        c for app, code in APPS.items() if app != "home" for c in (
            {f"icon_{app}": img(f"textures/ui/gsmp_app_{app}_tile", (16, 16), offset=[4, 0], anchor_from="left_middle", anchor_to="left_middle",
                                bindings=when(has(MARK + "\u00a7" + code)))},
            {f"name_{app}": label(NAMES[app], WHITE, 0.85, size=("100% - 26px", 9), offset=[24, 0], anchor_from="left_middle",
                                  anchor_to="left_middle", bindings=when(has(MARK + "\u00a7" + code)))})]}},
    {"pad2": gap(8)},
    {"tabs": factory("side", "vertical", ("100%", "100%c"), {"button": "@server_form.gsmp_ap_side_tab", "label": "@server_form.gsmp_ap_none",
                                                              "header": "@server_form.gsmp_ap_none", "divider": "@server_form.gsmp_ap_none"})}],
    size=("100% - 8px", "100%"))


def phone(form):
    """The phone around a menu (form 'long') or an input form (form 'custom')."""
    frames = [{f"frame_{t}": img(f"textures/ui/gsmp_app_{t}_win", layer=1, bindings=when(f"({look(t)} and (not {HOME}))"))} for t in LOOKS]
    frames.append({"frame_home": img("textures/ui/gsmp_app_home_win", layer=1, bindings=when(HOME))})
    status = [
        phone_only("island_wrap", 16, [{"island": img("textures/ui/gsmp_app_island", (34, 9), anchor_from="top_middle", anchor_to="top_middle",
                                                       offset=[0, 4.5])}], layer=6, anchor_from="top_middle", anchor_to="top_middle"),
        tablet_only("camera_wrap", 8, [{"camera": img("textures/ui/gsmp_app_island", (4, 4), offset=[0, 6])}], layer=6,
                    anchor_from="top_middle", anchor_to="top_middle", size=[f"{BIG}% - {BIG}%y", 16], min_size=[0, 16], max_size=[8, 16]),
        {"brand": label("GalaxySMP", [0.92, 0.94, 1], 0.62, size=("default", 7), anchor_from="top_left", anchor_to="top_left",
                        offset=[13, 6], layer=6)},
        {"signal": img("textures/ui/gsmp_app_status", (20, 6), layer=6, anchor_from="top_right", anchor_to="top_right", offset=[-12, 6])},
        {"close": {"type": "panel", "size": [15, 15], "anchor_from": "top_right", "anchor_to": "top_right", "offset": [-8, 18], "layer": 9,
                   "bindings": when(f"(not {HOME})"), "controls": [
            close_button("x", [15, 15], "textures/ui/gsmp_app_x", "textures/ui/gsmp_app_x_hover", "textures/ui/gsmp_app_x_glyph")]}},
        {"homebar": {"type": "panel", "size": [56, 9], "anchor_from": "bottom_middle", "anchor_to": "bottom_middle", "offset": [0, -1],
                     "layer": 9, "controls": [close_button("bar", [56, 9], "textures/ui/gsmp_m_fill", "textures/ui/gsmp_m_fill")]}},
        {"homebar_line": img("textures/ui/gsmp_app_homebar", (40, 3), layer=9, anchor_from="bottom_middle", anchor_to="bottom_middle",
                             offset=[0, -4])}]
    if form == "long":
        body = [
            {"app": stack([tablet_only("side", 84, [{"side@server_form.gsmp_ap_side": {}}]),
                           {"page": {"type": "panel", "size": ["fill", "100%"], "controls": [{"page@server_form.gsmp_ap_scroll": {}}]}}],
                          "horizontal", ("100% - 14px", "100% - 28px"), anchor_from="top_left", anchor_to="top_left", offset=[7, 17], layer=5,
                          bindings=when(f"(not {HOME})"))},
            phone_only("tabs", 28, [{"bar@server_form.gsmp_ap_tabs": {}}], size=["100% - 8px", f"{BIG}% - {BIG}%x"], min_size=["100% - 8px", 0],
                       max_size=["100% - 8px", 28], anchor_from="bottom_middle", anchor_to="bottom_middle", offset=[0, -9], layer=6,
                       bindings=when(f"(not {HOME})")),
            {"home": {"type": "panel", "size": ["100% - 14px", "100% - 30px"], "anchor_from": "top_left", "anchor_to": "top_left",
                      "offset": [7, 16], "layer": 5, "bindings": when(HOME), "controls": [{"grid@server_form.gsmp_phone_home_scroll": {}}]}}]
    else:
        body = [
            {"head": {"type": "panel", "size": ["100% - 34px", 18], "anchor_from": "top_left", "anchor_to": "top_left", "offset": [10, 18],
                      "layer": 5, "controls": [{"t": dict(TITLE, anchor_from="left_middle", anchor_to="left_middle")}]}},
            {"app": {"type": "panel", "size": ["100% - 14px", "100% - 52px"], "anchor_from": "top_left", "anchor_to": "top_left",
                     "offset": [7, 40], "layer": 5, "controls": [{"form@server_form.custom_form_panel": {}}]}}]
    return {"type": "panel", "size": ["100%", "100%"], "controls": [
        {"shade": img("textures/ui/Black", alpha=0.5, layer=0, bilinear=False)},
        {"device": {"type": "panel", "size": [f"52%y + {BIG * 17 // 10}%y - {BIG}%", "100% - 10px"], "min_size": ["52%y", "100% - 10px"],
                    "max_size": ["100% - 16px", "100% - 10px"], "layer": 2,
                    "offset": "@server_form.gsmp_in_pop", "controls": frames + status + body}}]}


d["gsmp_phone_long"] = phone("long")
d["gsmp_phone_custom"] = phone("custom")

# menus: the phone when the title has the marker, otherwise the existing screens
lf = d["long_form"]["controls"]
lf[:] = [c for c in lf if "phone@server_form.gsmp_phone_long" not in c]
van = lf[0]["vanilla@server_form.gsmp_vanilla_long_form"]
van["bindings"] = when(f"(((#title_text - '\u00a7g\u00a7s\u00a7m\u00a7p') = #title_text) and (not {has(MARK)}))")
lf.append({"phone@server_form.gsmp_phone_long": {"bindings": when(has(MARK))}})

# input forms: the same
d["gsmp_custom_switch"] = {"type": "panel", "size": ["100%", "100%"], "controls": [
    {"vanilla@server_form.custom_form": {"bindings": when(f"(not {has(MARK)})")}},
    {"phone@server_form.gsmp_phone_custom": {"bindings": when(has(MARK))}}]}
fac = d["main_screen_content"]["controls"][0]["server_form_factory"]["control_ids"]
fac["custom_form"] = "@server_form.gsmp_custom_switch"

out = json.dumps(d, indent=1, ensure_ascii=False)
head = "".join(l for l in s.splitlines(True) if l.lstrip().startswith("//"))
open(P, "w").write(head + out + "\n")
print("phone screens:", len(APPS), "apps,", len(LOOKS), "looks")
