#!/usr/bin/env python3
"""Renders public/img/bve/forest.jpg: an original voxel render of an autumn poplar forest (own art, no game files).
A small voxel world is ray-marched with per-face pixel texture, sun shadows (dappled light), fog and bloom."""
import numpy as np, sys
from PIL import Image, ImageFilter
rng = np.random.default_rng(5)
W, H = (1600, 900) if len(sys.argv) < 2 else (int(sys.argv[1]), int(sys.argv[2]))
NX, NY, NZ = 140, 40, 150
world = np.zeros((NX, NY, NZ), np.uint8)
def noise2(n, s, oct=3):
    z = np.zeros((n, n))
    for o in range(oct):
        g = rng.random((n // (s >> o) + 2, n // (s >> o) + 2)); k = s >> o
        z += np.kron(g, np.ones((k, k)))[:n, :n] / (2 ** o)
    return z / z.max()
base = noise2(NZ if NZ > NX else NX, 16)[:NX, :NZ]
hm = (3 + base * 7).astype(int)
xs = np.arange(NX)[:, None]; zs = np.arange(NZ)[None, :]
hm = hm + np.clip((xs - 95) // 6, 0, 6)                        # rising stone terraces on the right
hm = np.clip(hm, 2, NY - 20)
for x in range(60, 81):
    wgt = max(0.0, 1 - max(0, abs(x - 70) - 5) / 6)
    hm[x, :] = np.round(hm[x, :] * (1 - wgt) + 5 * wgt).astype(int)
patch = noise2(NZ, 8)[:NX, :NZ]
for x in range(NX):
    for z in range(NZ):
        h = hm[x, z]; world[x, :h, z] = 4
        if x > 100 and h > 8: world[x, h - 3:h, z] = 3; world[x, h - 1, z] = 3
        world[x, h - 1, z] = 1 if patch[x, z] > .38 or x < 90 and patch[x, z] > .3 else 2
        if x > 104: world[x, h - 1, z] = 3 if rng.random() < .8 else 1
def leaf(x, y, z, kind):
    if 0 <= x < NX and 0 <= y < NY and 0 <= z < NZ and world[x, y, z] == 0: world[x, y, z] = kind
trees = []
for _ in range(120):
    x, z = int(rng.integers(6, 100)), int(rng.integers(6, NZ - 6))
    if abs(x - 70) < 8 and z < 135: continue
    if any(abs(x - a) + abs(z - b) < 8 for a, b, _ in trees): continue
    trees.append((x, z, rng.choice([6, 6, 6, 7, 7, 8])))
for x, z, kind in trees:
    y0 = hm[x, z]
    if rng.random() < .12:                                      # spruce
        for k in range(10):
            r = max(0, 4 - k // 2); world[x, y0 + k, z] = 5 if k < 2 else world[x, y0 + k, z]
            for dx in range(-r, r + 1):
                for dz in range(-r, r + 1):
                    if abs(dx) + abs(dz) <= r + 1 and k >= 2: leaf(x + dx, y0 + k, z + dz, 9)
        continue
    th = int(rng.integers(6, 10)); world[x, y0:y0 + th, z] = 5
    R = int(rng.integers(3, 5))
    for dx in range(-R - 1, R + 2):
        for dy in range(-2, 3):
            for dz in range(-R - 1, R + 2):
                if (dx / (R + 1)) ** 2 + (dy / 2.6) ** 2 + (dz / (R + 1)) ** 2 < 1 and rng.random() > .1:
                    k = kind if rng.random() > .25 else int(rng.choice([6, 7, 8]))
                    leaf(x + dx, y0 + th + dy, z + dz, k)
for _ in range(500):                                            # red shrubs and tall grass tufts
    x, z = int(rng.integers(2, 100)), int(rng.integers(2, NZ - 2)); y = hm[x, z]
    if abs(x - 70) < 8: continue
    if world[x, y, z] == 0: world[x, y, z] = 10 if rng.random() < .5 else 11
# palette: id -> (r,g,b)
bx, bz, by = 70, 128, hm[70, 128]
for dx in range(-5, 6):
    for dz in range(-5, 6):
        for dy in range(0, 6):
            edge = abs(dx) == 5 or abs(dz) == 5 or dy == 5
            if edge: world[bx + dx, by + dy, bz + dz] = 14
for dy in range(0, 3):
    for dx in (-1, 0, 1): world[bx + dx, by + dy, bz - 5] = 13 if dx == 0 and dy < 2 else 12
for dx in (-4, 4):
    for dy in (2, 3): world[bx + dx, by + dy, bz - 5] = 13
P = {12: (150, 110, 62), 13: (255, 214, 120), 14: (122, 124, 128), 1: (223, 104, 39), 2: (120, 104, 94), 3: (118, 118, 120), 4: (116, 82, 56), 5: (52, 49, 48), 6: (190, 24, 40), 7: (226, 118, 28),
     8: (234, 184, 38), 9: (40, 112, 92), 10: (196, 40, 44), 11: (225, 120, 40)}
pal = np.zeros((16, 3), np.float32)
for k, v in P.items(): pal[k] = v
def render(cam, yaw, pitch, out_path, W=W, H=H, QUAL=84):
    global N
    fov = 74
    ys, xs_ = np.mgrid[0:H, 0:W]
    u = (xs_ - W / 2) / (W / 2) * np.tan(np.radians(fov / 2)); v = -(ys - H / 2) / (W / 2) * np.tan(np.radians(fov / 2))
    d = np.stack([u + 1e-4, v + 1e-4, np.ones_like(u)], -1); d /= np.linalg.norm(d, axis=-1, keepdims=True)
    cp, sp = np.cos(pitch), np.sin(pitch); d = np.stack([d[..., 0], d[..., 1] * cp + d[..., 2] * sp, -d[..., 1] * sp + d[..., 2] * cp], -1)
    cy, sy_ = np.cos(yaw), np.sin(yaw); d = np.stack([d[..., 0] * cy + d[..., 2] * sy_, d[..., 1], -d[..., 0] * sy_ + d[..., 2] * cy], -1)
    d = d.reshape(-1, 3).astype(np.float32); N = d.shape[0]
    def solid(p):
        i = np.floor(p).astype(int); ok = (i[:, 0] >= 0) & (i[:, 0] < NX) & (i[:, 1] >= 0) & (i[:, 1] < NY) & (i[:, 2] >= 0) & (i[:, 2] < NZ)
        out = np.zeros(len(p), np.uint8); ii = i[ok]; out[ok] = world[ii[:, 0], ii[:, 1], ii[:, 2]]; return out
    def march(o, dirs, steps, dt):
        n = len(dirs); tt = np.full(n, -1.0, np.float32); idx = np.arange(n); t = dt
        for _ in range(steps):
            if len(idx) == 0: break
            p = o[idx] + dirs[idx] * t; s = solid(p); hit = s > 0
            tt[idx[hit]] = t; idx = idx[~hit]; t += dt
        return tt
    o = np.tile(cam.astype(np.float32), (N, 1)); tt = march(o, d, 700, .2)
    hitm = tt > 0
    t_hi = tt.copy(); t_lo = np.where(hitm, tt - .2, 0)
    for _ in range(5):                                              # refine the hit distance
        mid = (t_lo + t_hi) / 2; s = solid(o + d * mid[:, None]) > 0
        t_hi = np.where(hitm & s, mid, t_hi); t_lo = np.where(hitm & ~s, mid, t_lo)
    P_hit = o + d * (t_hi[:, None] + 1e-3); vox = np.floor(P_hit).astype(int)
    bid = solid(P_hit)
    f = P_hit - vox; dist = np.minimum(f, 1 - f); ax = np.argmin(dist, 1)
    sgn = -np.sign(d[np.arange(N), ax])
    nrm = np.zeros((N, 3), np.float32); nrm[np.arange(N), ax] = sgn
    # per-face 16x16 pixel texture
    a1 = np.where(ax == 0, 1, 0); a2 = np.where(ax == 2, 1, 2)
    fu = f[np.arange(N), a1]; fv = f[np.arange(N), a2]
    px = np.floor(fu * 16).astype(int); py = np.floor(fv * 16).astype(int)
    hh = (px.astype(np.uint64) * 374761393 + py.astype(np.uint64) * 668265263 + vox[:, 0].astype(np.uint64) * 1274126177
          + vox[:, 1].astype(np.uint64) * 2246822519 + vox[:, 2].astype(np.uint64) * 3266489917 + ax.astype(np.uint64) * 97) & 0xFFFFFFFF
    hh ^= hh >> 13; hh = (hh * 1274126177) & 0xFFFFFFFF; hh ^= hh >> 16; hh = (hh * 2246822519) & 0xFFFFFFFF; hh ^= hh >> 15
    h = (hh & 0xFFFF).astype(np.int64)
    tex = 0.78 + (h / 65535.0) * 0.44
    col = pal[bid] * tex[:, None]
    top = (ax == 1) & (sgn > 0)
    side_grass = (bid == 1) & ~top
    dirtc = np.array(P[4], np.float32) * tex[:, None]
    col = np.where((side_grass & (fv < .75 - (h % 5) * .04))[:, None] & True, dirtc, col)   # grass side: dirt below a thin orange rim
    col = np.where((side_grass & (f[np.arange(N), 1] > .8))[:, None], pal[1] * tex[:, None], col)
    leafy = np.isin(bid, [6, 7, 8, 9])
    col = np.where((leafy & (h % 7 == 0))[:, None], col * .62, col)  # darker speckle in leaves
    # sun, shadows
    L = np.array([-.42, .72, .55], np.float32); L /= np.linalg.norm(L)
    diff = np.clip(nrm @ L, 0, 1)
    so = P_hit + nrm * 0.02; ls = np.tile(L, (N, 1)); sh = np.zeros(N, bool)
    idx = np.where(hitm)[0]
    tsh = np.zeros(N, np.float32); alive = idx; t = .4
    for _ in range(70):
        if len(alive) == 0: break
        s = solid(so[alive] + ls[alive] * t) > 0; sh[alive[s]] = True; alive = alive[~s]; t += .5
    lit = np.where(sh, 0.0, diff)
    amb = 0.42 + 0.16 * (nrm[:, 1] > .5)
    light = amb[:, None] * np.array([.82, .88, 1.05]) + lit[:, None] * np.array([1.25, 1.05, .78])
    col = col * light
    col = np.where((bid == 13)[:, None], np.array([255, 224, 140], np.float32) * (0.9 + 0.3 * tex[:, None]), col)
    # fog
    tf = np.where(hitm, t_hi, 140); fogc = np.array([248, 205, 150], np.float32)
    fog = 1 - np.exp(-tf * .0105); col = col * (1 - fog[:, None]) + fogc * fog[:, None]
    # sky
    sy = (-(ys.reshape(-1) - H / 2) / H + .5)
    sky = np.zeros((N, 3), np.float32)
    tsky = np.clip(sy * 1.1 - .1, 0, 1)[:, None]
    sky = np.array([250, 214, 160]) * (1 - tsky) + np.array([128, 178, 232]) * tsky
    cl = noise2(512, 64)[:H, :W].reshape(-1) if False else None
    cn = np.array(Image.fromarray((noise2(2048, 128, 4)[:H, :W] * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(6))).reshape(-1) / 255.0
    cmask = np.clip((cn - .55) * 4, 0, 1)[:, None] * np.clip(sy * 2, 0, 1)[:, None]
    sky = sky * (1 - cmask * .8) + np.array([255, 244, 226]) * cmask * .8
    img = np.where(hitm[:, None], col, sky).reshape(H, W, 3)
    # sun glow top-left
    sx, sy0 = .17 * W, .03 * H
    gg = np.exp(-(((xs_ - sx) ** 2 + (ys - sy0) ** 2) / (2 * (.22 * W) ** 2)))[..., None]
    img = img + gg * np.array([255, 225, 150]) * .4
    # light shafts: radial streaks away from the sun
    ang = np.arctan2(ys - sy0, xs_ - sx); rr = np.hypot(xs_ - sx, ys - sy0)
    streak = (np.sin(ang * 26 + 1.3) * .5 + .5) ** 3 * (np.sin(ang * 9) * .5 + .5) * np.exp(-rr / (.55 * W))
    img = img + streak[..., None] * np.array([255, 220, 150]) * .12
    im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
    bl = im.filter(ImageFilter.GaussianBlur(18)); a = np.asarray(im).astype(np.float32); b = np.asarray(bl).astype(np.float32)
    bloom = np.clip(b - 170, 0, 255) * .9
    out = a + bloom * np.array([1, .9, .7])
    # colour grade + vignette
    out = (out - 128) * 1.08 + 128; lum = out.mean(-1, keepdims=True); out = lum + (out - lum) * 1.18
    vig = 1 - .35 * (((xs_ - W / 2) / (W / 2)) ** 2 + ((ys - H / 2) / (H / 2)) ** 2) ** 1.2
    out *= vig[..., None]
    Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).save(out_path, quality=QUAL, optimize=True)


if __name__ == "__main__":
    import os
    from multiprocessing import Pool
    mode = os.environ.get("MODE", "hero")
    if mode == "hero":
        render(np.array([70.0, hm[70, 8] + 3.2, 6.0]), 0.0, -0.1, "/workspace/galaxysmp/public/img/bve/forest.jpg")
    else:
        FR = int(os.environ.get("FRAMES", 48)); os.makedirs("/workspace/galaxysmp/public/img/bve/walk", exist_ok=True)
        def job(i):
            k = i / (FR - 1); e = k * k * (3 - 2 * k) * .35 + k * .65
            z = 6 + e * 112; y = 5 + 3.0 + .12 * np.sin(i * .9)
            render(np.array([70.0 + 1.2 * np.sin(k * 3), y, z]), -0.12 * np.sin(k * 3) * 0.4, -0.1 + .12 * k, f"/workspace/galaxysmp/public/img/bve/walk/{i:02d}.jpg", 1280, 720, 72)
            return i
        with Pool(int(os.environ.get("PROCS", 4))) as p: list(p.imap_unordered(job, range(FR)))
        print("frames", FR)
