# The phone and its apps (2.188), on top of ui_forms_modern.py and ui_forms_v6.py (run those first, then this; all
# three are safe to run again).
#
# A form whose title ends with the hidden marker §p§h§<code> (ui.app_title in the plugin) opens as a phone on the
# screen instead of the usual window:
#   * a portrait phone with a dark bezel, the camera cut-out, a status bar and a home bar at the bottom (tap it to close)
#   * as tall as the screen allows (a few pixels from the top and bottom), so on a tablet it almost fills the screen;
#     the width follows the height like a real phone (60 %), but never narrower than the rows need (200)
#   * the app's own header: its home screen icon, the title and a round close button, over the app's own colours
#     (textures by draw_modern_v6.py: gsmp_app_<app>_win / _tile)
#   * the phone's home screen (app "home") has no header: a big clock (the title), a line under it (the form text) and
#     the buttons as a grid of app icons, 4 across, like a real phone
# Menus and input forms both work this way. Forms without the marker look exactly as before.
import copy
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
P = os.path.join(HERE, "src", "ui", "server_form.json")
s = open(P).read()
d = json.loads(re.sub(r"^\s*//.*$", "", s, flags=re.M))

# the same codes as APPS in endstone-plugin/src/endstone_galaxylink/ui.py (each a real colour code, so it never shows)
APPS = {"bank": "b", "biz": "d", "community": "c", "delivery": "6", "gov": "g", "gps": "a", "camera": "8", "notes": "e",
        "search": "9", "start": "5", "home": "h"}
MARK = "\u00a7p\u00a7h"


def has(text):
    return f"(not ((#title_text - '{text}') = #title_text))"


def when(cond):
    return [{"binding_name": "#title_text"}, {"binding_type": "view", "source_property_name": cond, "target_property_name": "#visible"}]


HOME = has(MARK + "\u00a7h")
SMOOTH = {"font_type": "smooth", "shadow": False}
COLL = lambda name, over: {"binding_name": name, "binding_name_override": over, "binding_type": "collection",
                           "binding_collection_name": "form_buttons"}


def close_button(name, size, tex, hover, glyph=None):
    face = lambda t: {"type": "image", "texture": t, "size": ["100%", "100%"], "bilinear": True, "controls": [
        {"x": {"type": "image", "texture": glyph, "size": [10, 10], "bilinear": True, "layer": 1}}] if glyph else []}
    return {f"{name}@common.button": {"$pressed_button_name": "button.menu_exit", "size": size, "layer": 8,
                                      "sound_name": "random.click", "controls": [
        {"default": face(tex)}, {"hover": face(hover)}, {"pressed": face(hover)}]}}


# a home screen icon: the app's square icon (the button's picture) with its name under it
d["gsmp_app_tile"] = {"type": "panel", "size": ["25%", 50], "controls": [
    {"button@common.button": {"$pressed_button_name": "button.form_button_click", "size": [44, 49], "anchor_from": "top_middle",
                              "anchor_to": "top_middle", "sound_name": "random.click",
                              "bindings": [{"binding_type": "collection_details", "binding_collection_name": "form_buttons"}],
                              "controls": [
        {"default": {"type": "panel", "size": ["100%", "100%"]}},
        {"hover": {"type": "image", "texture": "textures/ui/gsmp_app_hover", "size": ["100%", "100%"], "bilinear": True}},
        {"pressed": {"type": "image", "texture": "textures/ui/gsmp_app_press", "size": ["100%", "100%"], "bilinear": True}}]}},
    {"icon": {"type": "image", "size": [30, 30], "offset": [0, 3], "anchor_from": "top_middle", "anchor_to": "top_middle",
              "bilinear": True, "layer": 3, "bindings": [COLL("#form_button_texture", "#texture"),
                                                         COLL("#form_button_texture_file_system", "#texture_file_system")]}},
    {"name": dict({"type": "label", "size": ["100% - 2px", 10], "max_size": ["100% - 2px", 10], "offset": [0, 36],
                   "anchor_from": "top_middle", "anchor_to": "top_middle", "text_alignment": "center", "color": [0.93, 0.94, 1],
                   "font_scale_factor": 0.8, "layer": 3, "text": "#form_button_text",
                   "bindings": [COLL("#form_button_text", "#form_button_text")]}, **SMOOTH)}]}

d["gsmp_phone_home"] = {"type": "stack_panel", "size": ["100%", "100%"], "orientation": "vertical", "controls": [
    {"gap": {"type": "panel", "size": ["100%", 6]}},
    {"clock": dict({"type": "label", "size": ["100%", 20], "text_alignment": "center", "font_scale_factor": 1.9, "color": [1, 1, 1],
                    "text": "#title_text", "bindings": [{"binding_name": "#title_text"}]}, **SMOOTH)},
    {"line": dict({"type": "label", "size": ["100% - 8px", "default"], "max_size": ["100% - 8px", 24], "text_alignment": "center",
                   "color": [0.75, 0.78, 0.92], "text": "#form_text", "bindings": [{"binding_name": "#form_text"}]}, **SMOOTH)},
    {"gap2": {"type": "panel", "size": ["100%", 8]}},
    {"apps": {"type": "grid", "size": ["100%", 150], "grid_dimensions": [4, 3], "grid_item_template": "server_form.gsmp_app_tile",
              "grid_fill_direction": "horizontal", "collection_name": "form_buttons",
              "bindings": [{"binding_name": "#form_button_length", "binding_name_override": "#maximum_grid_items"}]}}]}


def phone(body):
    """The phone around `body` (the scrolling content of a menu or an input form)."""
    frames = [{f"frame_{app}": {"type": "image", "texture": f"textures/ui/gsmp_app_{app}_win", "size": ["100%", "100%"],
                                "bilinear": True, "layer": 1, "bindings": when(has(MARK + "\u00a7" + code))}}
              for app, code in APPS.items()]
    icons = [{f"icon_{app}": {"type": "image", "texture": f"textures/ui/gsmp_app_{app}_tile", "size": [18, 18], "bilinear": True,
                              "anchor_from": "left_middle", "anchor_to": "left_middle", "layer": 2,
                              "bindings": when(has(MARK + "\u00a7" + code))}}
             for app, code in APPS.items() if app != "home"]
    header = {"header": {"type": "panel", "size": ["100% - 24px", 22], "anchor_from": "top_left", "anchor_to": "top_left",
                         "offset": [12, 17], "layer": 6, "bindings": when(f"(not {HOME})"), "controls": icons + [
        {"title": dict({"type": "label", "size": ["100% - 46px", 12], "max_size": ["100% - 46px", 12], "offset": [24, 0],
                        "anchor_from": "left_middle", "anchor_to": "left_middle", "text_alignment": "left", "color": [1, 1, 1],
                        "font_scale_factor": 1.15, "layer": 2, "text": "#title_text", "bindings": [{"binding_name": "#title_text"}]}, **SMOOTH)},
        {"close": {"type": "panel", "size": [16, 16], "anchor_from": "right_middle", "anchor_to": "right_middle", "layer": 3,
                   "controls": [close_button("x", [16, 16], "textures/ui/gsmp_app_x", "textures/ui/gsmp_app_x_hover",
                                             "textures/ui/gsmp_app_x_glyph")]}}]}}
    app_body = {"app": {"type": "panel", "size": ["100% - 14px", "100% - 60px"], "anchor_from": "top_left", "anchor_to": "top_left",
                        "offset": [7, 45], "layer": 5, "bindings": when(f"(not {HOME})"), "controls": [body]}}
    home_body = {"home": {"type": "panel", "size": ["100% - 16px", "100% - 34px"], "anchor_from": "top_left", "anchor_to": "top_left",
                          "offset": [8, 18], "layer": 5, "bindings": when(HOME), "controls": [{"grid@server_form.gsmp_phone_home": {}}]}}
    status = [
        {"island": {"type": "image", "texture": "textures/ui/gsmp_app_island", "size": [36, 10], "bilinear": True, "layer": 6,
                    "anchor_from": "top_middle", "anchor_to": "top_middle", "offset": [0, 5]}},
        {"brand": dict({"type": "label", "text": "GalaxySMP", "size": ["default", 8], "font_scale_factor": 0.75, "color": [0.9, 0.92, 1],
                        "anchor_from": "top_left", "anchor_to": "top_left", "offset": [17, 6.5], "layer": 6}, **SMOOTH)},
        {"signal": {"type": "image", "texture": "textures/ui/gsmp_app_status", "size": [24, 7.2], "bilinear": True, "layer": 6,
                    "anchor_from": "top_right", "anchor_to": "top_right", "offset": [-15, 6.5]}},
        {"homebar": {"type": "panel", "size": [60, 10], "anchor_from": "bottom_middle", "anchor_to": "bottom_middle", "offset": [0, -2],
                     "layer": 7, "controls": [close_button("bar", [60, 10], "textures/ui/gsmp_m_fill", "textures/ui/gsmp_m_fill")]}},
        {"homebar_line": {"type": "image", "texture": "textures/ui/gsmp_app_homebar", "size": [48, 4], "bilinear": True, "layer": 8,
                          "anchor_from": "bottom_middle", "anchor_to": "bottom_middle", "offset": [0, -5]}}]
    return {"type": "panel", "size": ["100%", "100%"], "controls": [
        {"shade": {"type": "image", "texture": "textures/ui/Black", "alpha": 0.45, "size": ["100%", "100%"], "layer": 0}},
        {"device": {"type": "panel", "size": ["60%y", "100% - 12px"], "min_size": [200, "100% - 12px"],
                    "max_size": ["100% - 12px", "100% - 12px"], "layer": 2, "offset": "@server_form.gsmp_in_pop",
                    "controls": frames + status + [header, app_body] + ([home_body] if "long" in str(body) else [])}}]}


d["gsmp_phone_long"] = phone({"long_form_panel@server_form.long_form_panel": {}})
d["gsmp_phone_custom"] = phone({"custom_form_panel@server_form.custom_form_panel": {}})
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
print("phone screens added:", len(APPS), "apps")
