# Splits the GalaxySMP wordmark into 6 font glyphs (U+F800 to U+F805) so the logo can be
# shown inside Minecraft menus (the Help menu's Server Information page).
# The plugin shows exactly 6 glyphs, so the logo is scaled to fit inside 6 cells (192 pixels wide, 31 high).
# Usage: python3 draw_logo.py [src/textures/ui/galaxysmp_logo.png] [src/font/glyph_F8.png]
#        (run draw_wordmark.py first: that is the picture this one copies)
import os, sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
CELL = 32          # 512x512 sheet = 16x16 cells of 32 pixels (sharper than 16)
CELLS = 6          # the plugin (helpmenu.py) prints U+F800 .. U+F805
src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "src", "textures", "ui", "galaxysmp_logo.png")
out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "src", "font", "glyph_F8.png")
logo = Image.open(src).convert("RGBA")
logo = logo.crop(logo.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox())
w, h = logo.size
width = CELL * CELLS - 2                                   # leave a pixel of air on each side
height = min(CELL - 1, round(width * h / w))               # same shape as the big logo
logo = logo.resize((width, height), Image.BOX)             # the big logo is made of equal blocks, so BOX keeps the edges crisp
alpha = logo.getchannel("A").point(lambda a: 255 if a > 100 else 0)   # no half-see-through pixels
logo.putalpha(alpha)
sheet = Image.new("RGBA", (CELL * 16, CELL * 16))
sheet.paste(logo, (1, 1))
sheet.save(out)
print(f"logo: {CELLS} glyphs, U+F800 to U+{0xF800 + CELLS - 1:X}, picture {logo.size[0]}x{logo.size[1]}")
