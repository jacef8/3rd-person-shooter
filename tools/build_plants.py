# Draws the plant textures, in code (no downloads):
#   client/textures/foliage.webp   four 512 px cells side by side: broad leaves, pine needle tufts,
#                                   Spanish moss, a saw palmetto fan
#   client/textures/grasstuft.webp four 512 px grass tufts, 2 x 2, each standing on its cell's bottom edge
# Everything is drawn at twice the size and scaled down, so edges are smooth; the colour is bled out
# under the transparent parts, so nothing gets a dark or pale fringe when the picture is drawn small.
# Usage: python3 tools/build_plants.py client/textures
import sys, math, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

out = sys.argv[1] if len(sys.argv) > 1 else 'client/textures'
S, SS = 512, 2
W = S * SS

def lerp(a, b, t): return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))
def col(c, k=1.0, a=255): return (max(0, min(255, int(c[0] * k))), max(0, min(255, int(c[1] * k))), max(0, min(255, int(c[2] * k))), a)

def ribbon(d, pts, w0, w1, c0, c1, shade=1.0):
    """A tapering ribbon along pts, colour c0 at its foot to c1 at its tip."""
    n = len(pts)
    for i in range(n - 1):
        (x0, y0), (x1, y1) = pts[i], pts[i + 1]
        dx, dy = x1 - x0, y1 - y0; l = math.hypot(dx, dy) or 1; nx, ny = -dy / l, dx / l
        ta, tb = i / (n - 1), (i + 1) / (n - 1)
        wa, wb = (w0 + (w1 - w0) * ta) / 2, (w0 + (w1 - w0) * tb) / 2
        d.polygon([(x0 + nx * wa, y0 + ny * wa), (x1 + nx * wb, y1 + ny * wb), (x1 - nx * wb, y1 - ny * wb), (x0 - nx * wa, y0 - ny * wa)], fill=col(lerp(c0, c1, (ta + tb) / 2), shade))

def bezier(p0, p1, p2, n=9):
    return [((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0], (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]) for t in (i / n for i in range(n + 1))]

def leaf_shape(d, x, y, ang, ln, wd, c, rib):
    """One pointed oval leaf from (x, y) heading ang."""
    ca, sa = math.cos(ang), math.sin(ang); pts = []
    for i in range(9):
        t = i / 8; w = math.sin(math.pi * t ** 0.85) * wd / 2
        pts.append((x + ca * ln * t - sa * w, y + sa * ln * t + ca * w))
    for i in range(8, -1, -1):
        t = i / 8; w = math.sin(math.pi * t ** 0.85) * wd / 2
        pts.append((x + ca * ln * t + sa * w, y + sa * ln * t - ca * w))
    d.polygon(pts, fill=c)
    d.line([(x, y), (x + ca * ln * 0.92, y + sa * ln * 0.92)], fill=rib, width=max(1, int(wd * 0.09)))

def finish(im):
    """Scale down, then bleed colour under the transparent parts."""
    im = im.resize((im.size[0] // SS, im.size[1] // SS), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32); al = a[..., 3:4] / 255.0
    rgb = a[..., :3]; acc = rgb * al; wsum = al.copy(); res = rgb.copy(); have = (al[..., 0] > 0.6)
    for r in (2, 4, 8, 16, 32, 64, 128):
        pm = np.asarray(Image.fromarray(np.clip(acc, 0, 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(r))).astype(np.float32)
        ws = np.asarray(Image.fromarray(np.clip(wsum[..., 0] * 255, 0, 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(r))).astype(np.float32) / 255.0
        ok = (~have) & (ws > 0.02)
        res[ok] = (pm[ok] / ws[ok][:, None])
        have |= ok
    if (~have).any(): res[~have] = rgb[al[..., 0] > 0.6].mean(0)
    outp = np.concatenate([np.clip(res, 0, 255), a[..., 3:4]], axis=2).astype(np.uint8)
    return Image.fromarray(outp, 'RGBA')

# ------------------------------------------------------------------ broad leaves (oak, gum)
def cell_leaves(seed):
    R = random.Random(seed); im = Image.new('RGBA', (W, W), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    dark, mid, lite = (30, 52, 20), (58, 92, 36), (104, 136, 58)
    # the inside of the clump first: leaves in the shade of the ones over them, so the middle is full
    for k in range(260):
        a = R.random() * math.tau; rr = R.random() ** 0.6 * W * 0.33
        L = W * R.uniform(0.045, 0.065)
        leaf_shape(d, W / 2 + math.cos(a) * rr, W / 2 + math.sin(a) * rr * 0.95, R.random() * math.tau, L, L * R.uniform(0.42, 0.56), col(lerp(dark, mid, R.random() * 0.45), 0.8), col(dark, 1.25))
    # twigs out from the middle; leaves along each, the inner (deeper) ones darker
    sprays = []
    for k in range(52):
        a = R.random() * math.tau; r0 = R.random() ** 0.7 * W * 0.22; ln = W * (0.16 + R.random() * 0.2)
        sprays.append((R.random(), a, W / 2 + math.cos(a) * r0, W / 2 + math.sin(a) * r0 * 0.92, ln))
    sprays.sort()
    for depth, a, x, y, ln in sprays:
        a2 = a + R.uniform(-0.5, 0.5); ex, ey = x + math.cos(a2) * ln, y + math.sin(a2) * ln
        d.line([(x, y), (ex, ey)], fill=col((52, 44, 30)), width=3)
        n = int(ln / 9)
        for i in range(n):
            t = (i + R.random()) / n; px, py = x + (ex - x) * t, y + (ey - y) * t
            edge = math.hypot(px - W / 2, py - W / 2) / (W * 0.46)
            if edge > 1.0: continue
            side = 1 if i % 2 else -1
            la = a2 + side * R.uniform(0.6, 1.3) + R.uniform(-0.2, 0.2)
            L = W * R.uniform(0.045, 0.07); wd = L * R.uniform(0.42, 0.56)
            k = 0.25 + 0.75 * (0.55 * depth + 0.45 * edge) + R.uniform(-0.12, 0.12)
            c = lerp(dark, mid, min(1, k * 1.5)) if k < 0.66 else lerp(mid, lite, (k - 0.66) * 3)
            if R.random() < 0.04: c = (128, 118, 52)   # a yellowing leaf here and there
            leaf_shape(d, px, py, la, L, wd, col(c), col(c, 1.28))
    return finish(im)

# ------------------------------------------------------------------ pine needle tufts
def cell_needles(seed):
    R = random.Random(seed); im = Image.new('RGBA', (W, W), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    base, tipc, dry = (30, 54, 24), (98, 132, 56), (120, 96, 48)
    tufts = [(W * 0.5, W * 0.5, 0.0)]
    for k in range(8):
        a = k / 8 * math.tau + R.uniform(-0.3, 0.3); r = W * R.uniform(0.2, 0.3)
        tufts.append((W / 2 + math.cos(a) * r, W / 2 + math.sin(a) * r, a))
    R.shuffle(tufts)
    for (cx, cy, a) in tufts:   # the twig each tuft sits on, back toward the middle
        d.line([(W / 2, W / 2), (cx, cy)], fill=col((66, 50, 34)), width=7)
    for ti, (cx, cy, a) in enumerate(tufts):
        shade = 0.78 + 0.3 * ti / len(tufts)
        n = 230
        for i in range(n):
            # long needles bursting out of the twig's end, drooping a little under their own weight
            na = R.random() * math.tau; ln = W * R.uniform(0.12, 0.21)
            mx, my = cx + math.cos(na) * ln * 0.55, cy + math.sin(na) * ln * 0.55 + ln * 0.06
            ex, ey = cx + math.cos(na) * ln, cy + math.sin(na) * ln + ln * 0.2
            c1 = dry if R.random() < 0.05 else lerp(tipc, (128, 150, 66), R.random() * 0.5)
            ribbon(d, bezier((cx, cy), (mx, my), (ex, ey), 5), 4.6, 1.6, lerp(base, tipc, R.random() * 0.35), c1, shade * R.uniform(0.85, 1.12))
    return finish(im)

# ------------------------------------------------------------------ Spanish moss
def cell_moss(seed):
    R = random.Random(seed); im = Image.new('RGBA', (W, W), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    c0, c1 = (92, 98, 82), (158, 162, 140)
    beards = sorted([(R.random(), W * R.uniform(0.12, 0.88), W * R.uniform(0.38, 0.96), W * R.uniform(0.05, 0.11)) for _ in range(11)])
    for depth, x, ln, wd in beards:
        for s in range(46):   # each beard: a bundle of wavy strands, thick at the top, trailing off to wisps
            sx = x + R.gauss(0, wd * 0.5); sl = ln * R.uniform(0.45, 1.0); ph = R.random() * 6.28; amp = R.uniform(2, 7)
            pts = [(sx + math.sin(ph + t * 9) * amp * (0.4 + t) + (x - sx) * t * 0.5, t * sl) for t in (i / 14 for i in range(15))]
            ribbon(d, pts, R.uniform(5, 9), 1.5, lerp(c0, c1, R.random() * 0.6), lerp(c0, c1, 0.5 + R.random() * 0.5), 0.72 + 0.4 * depth)
    return finish(im)

# ------------------------------------------------------------------ saw palmetto fan
def cell_palmetto(seed):
    """A saw palmetto leaf: a round fan of folded blades about the end of its stalk (which the game
    draws itself), in the middle of the cell a little under half-way up: PALM_JOINT in client/worldview.js."""
    R = random.Random(seed); im = Image.new('RGBA', (W, W), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    ox, oy = W * 0.5, W * 0.56
    dk, lt, tip = (40, 72, 32), (92, 128, 58), (140, 154, 82)
    rad = W * 0.43; N = 34; span = math.radians(138)
    blades = []
    for i in range(N):
        t = i / (N - 1) * 2 - 1; ang = -math.pi / 2 + t * span + R.uniform(-0.025, 0.025)
        blades.append((abs(t), ang, rad * (1.0 - 0.22 * abs(t) ** 1.5) * R.uniform(0.9, 1.0)))
    for _, ang, ln in sorted(blades, reverse=True):   # the low side blades first, the upper ones over them
        ca, sa = math.cos(ang), math.sin(ang); wd = ln * 0.085
        ex, ey = ox + ca * ln, oy + sa * ln + ln * 0.05 * abs(ca)
        mxp, myp = ox + ca * ln * 0.55, oy + sa * ln * 0.55
        # two halves, one in light and one in shade: each blade is folded along its rib
        for side, cc in ((1, lt), (-1, dk)):
            px, py = -sa * wd * side, ca * wd * side
            d.polygon([(ox, oy), (mxp + px, myp + py), (ex, ey), (mxp, myp)], fill=col(lerp(cc, tip, 0.1), R.uniform(0.88, 1.1)))
        d.line([(ox, oy), (ex, ey)], fill=col(tip, 1.02), width=2)
    # the heart of the fan, where the blades are still joined: pleats, light and dark by turns
    M = N * 2
    for i in range(M):
        a0 = -math.pi / 2 - span + (2 * span) * i / M; a1 = -math.pi / 2 - span + (2 * span) * (i + 1) / M
        r = rad * 0.4
        d.polygon([(ox, oy), (ox + math.cos(a0) * r, oy + math.sin(a0) * r), (ox + math.cos(a1) * r, oy + math.sin(a1) * r)], fill=col(lt if i % 2 else dk, 0.97))
    return finish(im)

# ------------------------------------------------------------------ grass tufts
def cell_grass(seed, kind):
    R = random.Random(seed); im = Image.new('RGBA', (W, W), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    foot, mid, tip, dry = (50, 76, 30), (80, 116, 42), (136, 160, 74), (166, 152, 96)
    n = {'lawn': 120, 'tall': 90, 'wild': 100, 'seed': 95}[kind]
    blades = []
    for i in range(n):
        x0 = W * (0.5 + R.gauss(0, 0.13)); x0 = max(W * 0.12, min(W * 0.88, x0))
        hgt = W * {'lawn': R.uniform(0.3, 0.62), 'tall': R.uniform(0.45, 0.95), 'wild': R.uniform(0.3, 0.85), 'seed': R.uniform(0.35, 0.8)}[kind]
        lean = R.gauss(0, 0.33) + (x0 / W - 0.5) * 1.1
        blades.append((R.random(), x0, hgt, lean))
    blades.sort()
    for depth, x0, hgt, lean in blades:
        bend = lean * hgt * R.uniform(0.5, 1.3)
        p0 = (x0, W * 1.0); p1 = (x0 + bend * 0.25, W - hgt * 0.6); p2 = (x0 + bend, W - hgt + abs(bend) * 0.25)
        k = 0.7 + 0.42 * depth
        isdry = R.random() < 0.1
        ribbon(d, bezier(p0, p1, p2, 8), R.uniform(9, 15), 1.6, foot, dry if isdry else lerp(mid, tip, R.random()), k)
    if kind == 'seed':   # a few seed stalks standing over the tuft
        for i in range(7):
            x0 = W * (0.5 + R.gauss(0, 0.1)); top = W * R.uniform(0.04, 0.2); lean = R.gauss(0, 30)
            pts = bezier((x0, W), (x0 + lean * 0.3, W * 0.5), (x0 + lean, top), 8)
            ribbon(d, pts, 4, 2.5, (96, 104, 52), (168, 158, 98))
            ex, ey = pts[-1]
            for j in range(9):
                jx = ex + R.uniform(-7, 7)
                d.ellipse([jx - 4, ey + j * 9 - 5, jx + 4, ey + j * 9 + 7], fill=col((176, 162, 104)))
    return finish(im)

sheet = Image.new('RGBA', (S * 4, S), (0, 0, 0, 0))
for i, c in enumerate([cell_leaves(3), cell_needles(5), cell_moss(8), cell_palmetto(2)]): sheet.paste(c, (i * S, 0))
# (WebP: a quarter the size of the PNGs to download, the cut-out kept exactly and the colour under the
# clear parts kept too, so the smaller copies drawn far off still don't fringe.)
WEBP = dict(quality=90, method=6, alpha_quality=100, exact=True)
sheet.save(f'{out}/foliage.webp', **WEBP)
g = Image.new('RGBA', (S * 2, S * 2), (0, 0, 0, 0))
for i, kind in enumerate(['lawn', 'tall', 'wild', 'seed']): g.paste(cell_grass(20 + i, kind), ((i % 2) * S, (i // 2) * S))
g.save(f'{out}/grasstuft.webp', **WEBP)
def lin(v): v = v / 255.0; return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)
for name, im, cells in (('foliage', sheet, 4), ('grasstuft', g, 1)):
    a = np.asarray(im).astype(np.float32); al = a[..., 3] / 255.0
    print(name, im.size, 'coverage', ' '.join('%.2f' % (al[:, i * im.size[0] // cells:(i + 1) * im.size[0] // cells] > 0.5).mean() for i in range(cells)),
          'average colour (linear, by cover)', np.round((lin(a[..., :3]) * al[..., None]).sum((0, 1)) / al.sum(), 3).tolist())
