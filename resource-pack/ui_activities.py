# Activity picture cards on the Play > Servers screen (like a big picture + title, subtitle and text).
# The plugin sends each activity of the chosen server as a button whose text has "§j§v"; these cards show only those.
# (This script only wires the cards into src/ui/server_form.json, once. The preset activity pictures
# textures/ui/gsmp_act_*.png, 64x64, are drawn by draw_activities.py.)
# Run once: python3 ui_activities.py
import json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
P = os.path.join(HERE, "src", "ui", "server_form.json")
s = open(P).read()
head = "".join(l for l in s.splitlines(True) if l.lstrip().startswith("//"))
d = json.loads(re.sub(r"^\s*//.*$", "", s, flags=re.M))

COL = {"binding_name": "#form_button_text", "binding_type": "collection", "binding_collection_name": "form_buttons"}
TEX = [{"binding_name": "#form_button_texture", "binding_name_override": "#texture", "binding_type": "collection", "binding_collection_name": "form_buttons"},
       {"binding_name": "#form_button_texture_file_system", "binding_name_override": "#texture_file_system", "binding_type": "collection",
        "binding_collection_name": "form_buttons"}]
HAS_V = {"binding_type": "view", "source_property_name": "(not ((#form_button_text - '§j§v') = #form_button_text))", "target_property_name": "#visible"}

d["gsmp_activity_card"] = {"type": "panel", "size": ["100%", 74], "bindings": [COL, HAS_V], "controls": [
    {"row": {"type": "stack_panel", "orientation": "horizontal", "size": ["100% - 6px", 66], "anchor_from": "top_left", "anchor_to": "top_left",
             "offset": [3, 4], "controls": [
        {"frame": {"type": "image", "texture": "textures/ui/Black", "alpha": 0.55, "size": [66, 66], "controls": [
            {"picture": {"type": "image", "size": [64, 64], "bilinear": False, "layer": 1, "anchor_from": "center", "anchor_to": "center", "bindings": TEX}}]}},
        {"gap": {"type": "panel", "size": [8, "100%"]}},
        {"text": {"type": "panel", "size": ["fill", "100%"], "controls": [
            {"label": {"type": "label", "text": "#form_button_text", "shadow": True, "color": [1, 1, 1], "size": ["100%", "default"],
                       "anchor_from": "top_left", "anchor_to": "top_left", "bindings": [COL]}}]}}]}}]}
d["gsmp_activity_cards"] = {"type": "stack_panel", "orientation": "vertical", "size": ["100%", "100%c"],
                            "factory": {"name": "buttons", "control_ids": {"button": "@server_form.gsmp_activity_card"}},
                            "collection_name": "form_buttons",
                            "bindings": [{"binding_name": "#form_button_contents", "binding_name_override": "#collection_length"}]}
d["gsmp_detail_content"] = {"type": "stack_panel", "orientation": "vertical", "size": ["100%", "100%c"], "controls": [
    {"text@server_form.gsmp_text": {}}, {"cards@server_form.gsmp_activity_cards": {}}]}


def swap(node):
    if isinstance(node, dict):
        for k, v in node.items():
            if k.startswith("scroll@common.scrolling_panel") and isinstance(v, dict) and v.get("$scrolling_content") == "server_form.gsmp_text":
                v["$scrolling_content"] = "server_form.gsmp_detail_content"
                return True
            if swap(v):
                return True
    elif isinstance(node, list):
        return any(swap(x) for x in node)
    return False


assert swap(d["gsmp_servers_screen"]), "description scroll not found"
open(P, "w").write(head + json.dumps(d, indent=1, ensure_ascii=False) + "\n")

print("activity cards added (the pictures are drawn by draw_activities.py)")
