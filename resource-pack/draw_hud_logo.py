# The small GalaxySMP logo in the top-right corner of every player's screen (the picture part).
# Usage: python3 draw_hud_logo.py [height_in_ui_units]      (default 10: a small corner badge; the hotbar is 22 tall)
# Makes src/textures/ui/gsmp_hud_logo.png from the website wordmark (8 pixels per UI unit, so it stays sharp on big screens).
# The HUD file (src/ui/hud_screen.json, "galaxysmp_corner_logo") must use the same size: this prints it.
import sys
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent
SRC = HERE / "src/textures/ui/galaxysmp_logo.png"
OUT = HERE / "src/textures/ui/gsmp_hud_logo.png"
height = int(sys.argv[1]) if len(sys.argv) > 1 else 10

logo = Image.open(SRC).convert("RGBA")
box = logo.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox()
logo = logo.crop(box)
units_w = round(height * logo.width / logo.height)
out = logo.resize((units_w * 8, height * 8), Image.LANCZOS)
out.save(OUT, optimize=True)
print(f"{OUT.name}: {out.size[0]}x{out.size[1]} px  ->  size [{units_w}, {height}] in hud_screen.json")
