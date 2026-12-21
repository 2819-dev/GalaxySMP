# The app-style look for every menu (2.115), on top of ui_forms_modern.py (run that first, then this; both are safe to run again):
#   * the smooth font (Minecraft's own "smooth" font type) everywhere: plain menus, input forms and the join screens,
#     and no text shadows on the join screens
#   * a crisp dark rounded window (textures drawn by draw_modern_v6.py at 3 texture pixels per UI unit)
#   * the title on the left in the smooth font; the close button is a round X (draw_modern_v6.py replaces Minecraft's)
#   * menu rows: a rounded card with a coloured icon tile on the left, the label left-aligned next to it and a chevron
#     on the right. A button without an icon gets a neutral tile so every row lines up.
#   * the gradient Submit button
# Edits src/ui/server_form.json in place. The layouts and controls stay Minecraft's own, so every form works the same.
import json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
P = os.path.join(HERE, "src", "ui", "server_form.json")
s = open(P).read()
head = "".join(l for l in s.splitlines(True) if l.lstrip().startswith("//"))
d = json.loads(re.sub(r"^\s*//.*$", "", s, flags=re.M))
COLL = lambda name: {"binding_name": name, "binding_type": "collection", "binding_collection_name": "form_buttons"}
SMOOTH = {"$font_type": "smooth", "$checkbox_label_font_type": "smooth", "$radio_label_font_type": "smooth",
          "$text_edit_box_font_type": "smooth", "$options_dropdown_toggle_label_font_type": "smooth", "$description_font_type": "smooth",
          "$used_fonttype": "smooth", "$nested_label_font_type": "smooth", "$tooltip_text_font_type": "smooth"}

# the window
d["gsmp_dialog_bg@common_dialogs.dialog_background_hollow_common"].update({
    "texture": "textures/ui/gsmp_m_window", "$dialog_background_texture": "textures/ui/gsmp_m_fill", "$fill_alpha": 0.0})

# the title: left-aligned, smooth, a little larger
d["gsmp_title"] = {"type": "label", "size": ["100%", 12], "max_size": ["100%", 12], "color": [1, 1, 1], "text": "$text_name",
                   "font_type": "smooth", "font_scale_factor": 1.1, "text_alignment": "left", "shadow": False, "layer": 4,
                   "anchor_from": "left_middle", "anchor_to": "left_middle",
                   "bindings": [{"binding_type": "$title_text_binding_type", "binding_condition": "$title_binding_condition",
                                 "binding_name": "$text_name", "binding_name_override": "$text_name"}]}
for k in ("gsmp_vanilla_long_form@common_dialogs.main_panel_no_buttons", "custom_form@common_dialogs.main_panel_no_buttons"):
    d[k].update(SMOOTH)
    d[k].update({"$use_custom_title_control": True, "$custom_title_label": "server_form.gsmp_title",
                 "$title_size": ["100% - 28px", 12], "$title_max_size": ["100% - 28px", 12], "$title_offset": [0, 8]})

# every screen this file shows (plain menus and the join screens) gets the smooth font through the variables
for c in d["long_form"]["controls"]:
    for v in c.values():
        v.update(SMOOTH)

# the text at the top of a plain menu (Minecraft's own, with the smooth font)
d["long_form_scrolling_content"] = {"type": "stack_panel", "size": ["100% - 4px", "100%c"], "orientation": "vertical",
                                    "anchor_from": "top_left", "anchor_to": "top_left", "controls": [
    {"label_offset_panel": {"type": "panel", "size": ["100%", "100%c"], "controls": [
        {"main_label": {"type": "label", "offset": [4, 2], "color": [0.71, 0.72, 0.84], "size": ["100% - 8px", "default"],
                        "anchor_from": "top_left", "anchor_to": "top_left", "text": "#form_text", "font_type": "smooth"}}]}},
    {"padding": {"type": "panel", "size": ["100%", 6]}},
    {"wrapping_panel": {"type": "panel", "size": ["100%", "100%c"], "controls": [
        {"long_form_dynamic_buttons_panel@server_form.long_form_dynamic_buttons_panel": {}}]}}]}

# a menu row
ROW = {"$default_button_texture": "textures/ui/gsmp_m_row", "$hover_button_texture": "textures/ui/gsmp_m_row_hover",
       "$pressed_button_texture": "textures/ui/gsmp_m_row_pressed", "$locked_button_texture": "textures/ui/gsmp_m_row",
       "$default_text_color": [1, 1, 1], "$hover_text_color": [1, 1, 1], "$pressed_text_color": [0.88, 0.9, 1], "$locked_text_color": [0.55, 0.58, 0.68]}
ICON = 28
TEX_BINDINGS = [dict(COLL("#form_button_texture"), binding_name_override="#texture"),
                dict(COLL("#form_button_texture_file_system"), binding_name_override="#texture_file_system")]
is_modern = "(not ((#texture - 'gsmp_mi_') = #texture))"
d["dynamic_button"] = {"type": "panel", "size": ["100%", 40], "controls": [
    {"form_button@common_buttons.light_text_button": dict(ROW, **{
        "$pressed_button_name": "button.form_button_click", "anchor_from": "top_left", "anchor_to": "top_left", "size": ["100%", 37],
        "layer": 1, "$button_text": "#form_button_text", "$button_text_binding_type": "collection", "$button_text_grid_collection_name": "form_buttons",
        "$font_type": "smooth", "$anchor": "left_middle", "$text_alignment": "left", "$new_ui_label_offset": [ICON + 14, 0],
        "$button_text_max_size": [f"100% - {ICON + 36}px", 22],
        "bindings": [{"binding_type": "collection_details", "binding_collection_name": "form_buttons"}]})},
    {"icon": {"type": "panel", "size": [ICON, ICON], "offset": [5, -1], "anchor_from": "left_middle", "anchor_to": "left_middle", "layer": 10, "controls": [
        # our own icons are drawn large, so they are smoothed; Minecraft item pictures stay sharp pixels
        {"modern": {"type": "image", "size": ["100%", "100%"], "bilinear": True, "layer": 1, "bindings": TEX_BINDINGS + [
            {"binding_type": "view", "source_property_name": is_modern, "target_property_name": "#visible"}]}},
        {"pixel_bg": {"type": "image", "texture": "textures/ui/gsmp_m_tile", "size": ["100%", "100%"], "layer": 1, "bindings": [
            {"binding_type": "view", "source_control_name": "image", "resolve_sibling_scope": True,
             "source_property_name": f"(not ((#texture = '') or (#texture = 'loading') or {is_modern}))", "target_property_name": "#visible"}]}},
        {"image": {"type": "image", "size": ["100% - 6px", "100% - 6px"], "layer": 2, "bindings": TEX_BINDINGS + [
            {"binding_type": "view", "source_property_name": f"(not ((#texture = '') or (#texture = 'loading') or {is_modern}))",
             "target_property_name": "#visible"}]}},
        {"none": {"type": "image", "texture": "textures/ui/gsmp_mi_dot", "size": ["100%", "100%"], "bilinear": True, "layer": 1, "bindings": [
            {"binding_type": "view", "source_control_name": "image", "resolve_sibling_scope": True,
             "source_property_name": "(#texture = '')", "target_property_name": "#visible"}]}},
        {"progress@progress.progress_loading_bars": {"size": [24, 4], "layer": 3, "bindings": [
            {"binding_type": "view", "source_control_name": "image", "resolve_sibling_scope": True, "source_property_name": "(#texture = 'loading')",
             "target_property_name": "#visible"}]}}]}}]}

# the gradient Submit button on input forms
sub = d["custom_form_scrolling_content"]["controls"][2]["submit_button@common_buttons.light_text_button"]
sub.update({"$default_button_texture": "textures/ui/gsmp_m_primary", "$hover_button_texture": "textures/ui/gsmp_m_primary_hover",
            "$pressed_button_texture": "textures/ui/gsmp_m_primary_pressed", "$locked_button_texture": "textures/ui/gsmp_m_primary_pressed",
            "$font_type": "smooth", "size": ["100%", 30]})
d["custom_form_scrolling_content"]["controls"][1]["submit_gap"]["size"] = ["100%", 8]


# the join screens: every label smooth and without the blocky drop shadow, the logo smoothed
def restyle(o):
    if isinstance(o, dict):
        if o.get("type") == "label":
            o["font_type"] = "smooth"
            o["shadow"] = False
        if o.get("texture") == "textures/ui/galaxysmp_logo":
            o["bilinear"] = False      # the real GalaxySMP wordmark is pixel art: keep it sharp
        for v in o.values():
            restyle(v)
    elif isinstance(o, list):
        for v in o:
            restyle(v)


for k, v in d.items():
    if k.startswith("gsmp_"):
        restyle(v)
for k in [k for k in d if k.startswith("gsmp_back@")]:
    d[k]["$button_text"] = "Back"

# 2.116: a quicker Main Menu and joining screen (the same animations, about twice as fast)
SPEED = {"gsmp_in_fade": 0.25, "gsmp_in_logo": 0.3, "gsmp_in_buttons": 0.22, "gsmp_in_tiles": 0.3, "gsmp_in_player": 0.35,
         "gsmp_in_social": 0.28, "gsmp_in_mail": 0.28, "gsmp_in_profile": 0.3, "gsmp_in_fade_quick": 0.15, "gsmp_in_pop": 0.15,
         "gsmp_name_wait": 0.15, "gsmp_name_in": 0.25, "gsmp_bar_grow": 1.1}
for k, v in SPEED.items():
    d[k]["duration"] = v
d["gsmp_in_logo"]["easing"] = "out_cubic"   # no overshoot bounce
d["gsmp_join_flip"]["fps"] = 20             # 24 frames in 1.2 seconds (the plugin waits 24 ticks)

# 2.125: the Main Menu's front page as a launcher: a navy sidebar on the left (logo, a calm tagline, a big Play button,
# then rows with icons and left-aligned text, then the live tiles), your character on the right, a navy tint over the world
TEXB = [{"binding_name": "#form_button_texture", "binding_name_override": "#texture", "binding_type": "collection", "binding_collection_name": "form_buttons"},
        {"binding_name": "#form_button_texture_file_system", "binding_name_override": "#texture_file_system", "binding_type": "collection",
         "binding_collection_name": "form_buttons"}]
ctl = d["gsmp_title_screen"]["controls"]
names = [list(c.keys())[0] for c in ctl]
if "sidebar" not in names:
    i = names.index("middle")
    middle = ctl[i]["middle"]
    ctl[i] = {"sidebar": {"type": "panel", "size": [236, "100% - 42px"], "anchor_from": "top_left", "anchor_to": "top_left", "offset": [12, 12],
                          "layer": 10, "controls": [
        {"card": {"type": "image", "texture": "textures/ui/gsmp_dialog", "size": ["100%", "100%"], "alpha": 0.92, "layer": 0}},
        {"middle": middle}]}}
    ctl.insert(0, {"tint": {"type": "image", "texture": "textures/ui/White", "color": [0.04, 0.05, 0.11], "alpha": 0.35, "size": ["100%", "100%"], "layer": 0}})
middle = next(c for c in ctl if "sidebar" in c)["sidebar"]["controls"][1]["middle"]
middle.update({"size": ["100% - 24px", "100%c"], "anchor_from": "left_middle", "anchor_to": "left_middle", "offset": [12, 0], "layer": 2})
next(c for c in ctl if "sidebar" in c)["sidebar"]["size"] = [236, "100% - 42px"]
kids = {list(c.keys())[0]: list(c.values())[0] for c in middle["controls"]}
logo = kids["logo_row"]["controls"][0]["logo"]
logo.update({"anchor_from": "left_middle", "anchor_to": "left_middle", "size": ["100%", "100%"]})
kids["logo_row"]["size"] = ["100%", 22]
sp = kids["splash_box"]
sp["size"] = ["100%", 14]
for c in sp["controls"]:
    if "splash" in c:
        c["splash"].update({"color": [0.71, 0.72, 0.84], "font_scale_factor": 1.0, "text_alignment": "left", "offset": [0, 0],
                            "anchor_from": "left_middle", "anchor_to": "left_middle"})
    if "accent" in c:
        c["accent"].update({"anchor_from": "bottom_left", "anchor_to": "bottom_left", "size": [60, 1], "offset": [0, 0]})
kids["gap"]["size"] = ["100%", 6]
kids["buttons_box"]["size"] = ["100%", "100%c"]
kids["tiles_gap"]["size"] = ["100%", 6]
kids["tiles_box"]["size"] = ["100%", 28]

# the buttons: 22 tall with a 4 gap, an icon on the left and the text next to it
d["gsmp_mc_button"]["size"] = ["100%", 26]
for c in d["gsmp_mc_button"]["controls"]:
    for v in c.values():
        v["size"] = ["100%", 22]
        for st in v["controls"]:
            for sv in st.values():
                sv["$face_offset"] = [0, 0] if sv["$face_texture"].endswith(("button", "primary")) else [1, 0]
d["gsmp_main_face"] = {"type": "image", "texture": "$face_texture", "size": ["100%", "100%"], "offset": "$face_offset", "controls": [
    {"icon": {"type": "image", "size": [14, 14], "bilinear": True, "anchor_from": "left_middle", "anchor_to": "left_middle", "offset": [9, 0],
              "layer": 2, "bindings": TEXB}},
    {"label": {"type": "label", "text": "#form_button_text", "shadow": False, "color": [1, 1, 1], "text_alignment": "left", "font_type": "smooth",
               "size": ["100% - 36px", "default"], "anchor_from": "left_middle", "anchor_to": "left_middle", "offset": [30, 0], "layer": 2,
               "bindings": [{"binding_name": "#form_button_text", "binding_type": "collection", "binding_collection_name": "form_buttons"}]}}]}
d["gsmp_in_buttons"].update({"from": [-12, 0], "to": [0, 0]})

# 2.126: the Servers, Homes & Warps screen and the info pages in the same calm style
def find(o, name):
    if isinstance(o, dict):
        for k, v in o.items():
            if k.split("@")[0] == name and isinstance(v, dict):
                return v
            r = find(v, name)
            if r is not None:
                return r
    elif isinstance(o, list):
        for v in o:
            r = find(v, name)
            if r is not None:
                return r
hdr = find(d["gsmp_server_card"], "header")
hdr.update({"color": [0.56, 0.6, 0.78], "font_scale_factor": 0.9})
strip = find(d["gsmp_servers_screen"], "strip")
strip.update({"texture": "textures/ui/White", "color": [0.06, 0.07, 0.16], "alpha": 0.8})
title = find(d["gsmp_header"], "title")
title.update({"font_scale_factor": 1.15, "color": [1, 1, 1]})

open(P, "w").write(head + json.dumps(d, indent=1, ensure_ascii=False) + "\n")
print("app-style forms written")
