"""Drawing a picture on a map (Logo Signs, the phone's photos, /map).

Endstone's MapCanvas.draw_image reads four bytes for every pixel (red, green, blue, alpha), whatever shape the array has. A
picture with three bytes a pixel isn't refused: it comes out as skewed stripes in wrong colours with a black strip at the
bottom. So every picture goes through here first."""

try:
    import numpy as np
except Exception:   # older Endstone: no maps
    np = None


def rgba(img):
    """A (high, wide, 3 or 4) picture as whole (high, wide, 4) bytes, solid where it had no alpha."""
    img = np.asarray(img, dtype=np.uint8)
    if img.shape[2] == 3:
        img = np.dstack([img, np.full(img.shape[:2], 255, np.uint8)])
    return np.ascontiguousarray(img)


def draw(canvas, img, x=0, y=0):
    canvas.draw_image(x, y, rgba(img))
