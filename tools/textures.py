"""Bygger bordets texturer av CC0-fanér från Poly Haven.  python3 tools/textures.py <mapp med *_diff_1k.jpg>"""
import sys
import numpy as np
from PIL import Image, ImageFilter
from scipy.ndimage import gaussian_filter, gaussian_filter1d

src, out = sys.argv[1], 'public/textures'
rng = np.random.default_rng(4)


def load(name):
    return np.asarray(Image.open(f'{src}/{name}.jpg').convert('RGB'), np.float32) / 255


def save(name, a, q=88):
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{out}/{name}.webp', quality=q, method=6)


# Spelytan: lönnstavar limmade på högkant, 2 m x 0,508 m. Stavarna löper hela bordets längd.
W, H, STAVES = 2048, 1024, 16
wood = load('cherry_veneer')
wood = np.concatenate([wood, wood], 1)  # 2 m lång, sömlös
gray = wood.mean(2)
grain = gray - gaussian_filter(gray, 40, mode='wrap')
board = np.zeros((H, W, 3), np.float32)
height = np.zeros((H, W), np.float32)
maple = np.array([0.83, 0.655, 0.445])
edge = np.linspace(0, H, STAVES + 1).round().astype(int)
for i in range(STAVES):
    a, b = edge[i], edge[i + 1]
    y0, shift = rng.integers(0, 1024 - (b - a)), rng.integers(0, W)
    g = np.roll(grain[y0:y0 + b - a], shift, 1)
    if rng.random() < 0.5:
        g = g[:, ::-1]
    tone = 1 + rng.normal(0, 0.05)
    tint = maple * tone * (1 + rng.normal(0, 0.012, 3))
    slow = gaussian_filter1d(rng.normal(0, 1, W), 160, mode='wrap')
    stave = tint[None, None] * (1 + 1.5 * g[..., None] * np.array([0.8, 1.0, 1.25])) * (1 + 0.12 * slow[None, :, None])
    seam = np.minimum(np.arange(b - a), np.arange(b - a)[::-1])
    stave *= (1 - 0.2 * np.exp(-seam / 0.9))[:, None, None]
    board[a:b] = stave
# Vaxet: korn som ligger i fläckar och stråk och bryter upp speglingarna, som på bordet i referensklippen.
# G-kanalen är ytans grovhet.
n = 1024
patch = gaussian_filter(rng.normal(0, 1, (n, n)), (9, 26), mode='wrap')
patch = patch / patch.std() + 0.7 * (lambda s: s / s.std())(gaussian_filter(rng.normal(0, 1, (n, n)), (3, 60), mode='wrap'))
patch = 1 / (1 + np.exp(-(patch - 0.5) * 2.6))
grit = rng.random((n, n)) ** 3
speck = gaussian_filter(np.where(grit > 0.93 - 0.35 * patch, 1.0, 0.0), 0.6, mode='wrap')
speck = np.clip(speck * 1.5, 0, 1) * (0.25 + 0.75 * patch)
rough = np.clip(0.1 + 0.1 * patch + 0.4 * speck, 0, 1)
save('wax', np.stack([speck, rough, np.zeros_like(rough)], 2), 85)

# Samma vax syns svagt ljust i färgen.
layer = np.concatenate([speck, speck], 1)[..., None]
save('board', board * (1 - 0.16 * layer) + 0.16 * layer * np.array([0.93, 0.88, 0.78]))

# Sargen: ek betsad till mörk valnöt.
oak = load('mocha_oak_veneer')
g = oak.mean(2)
g = (g - gaussian_filter(g, 60, mode='wrap')) * 3.2
walnut = np.array([0.235, 0.125, 0.07])
save('cabinet', walnut * (1 + 1.6 * g[..., None]) * np.array([1.0, 1, 1]))

# Filten i rännan.
f = sum(gaussian_filter(rng.normal(0, 1, (512, 512)), s, mode='wrap') * s for s in (0.7, 1.5, 4))
f /= f.std()
save('felt', np.array([0.075, 0.08, 0.085]) * (1 + 0.22 * f[..., None]))

# Sandkornen (silikonkulor och majsmjöl). R: skuggad ljushet, G: slumptal per korn, B: täckning. 0,2 m per ruta.
# Kornen ritas större än i verkligheten så att de syns i headsetet.
n = 1024
R, G, B = np.full((n, n), 0.85, np.float32), np.full((n, n), 0.5, np.float32), np.zeros((n, n), np.float32)
yy, xx = np.mgrid[-5:6, -5:6]
for _ in range(26000):
    cy, cx, r = rng.integers(0, n), rng.integers(0, n), rng.choice([1.7, 2.3, 3.0, 4.0], p=[0.45, 0.32, 0.17, 0.06])
    d = np.hypot(yy - rng.uniform(-0.5, 0.5), xx - rng.uniform(-0.5, 0.5)) / r
    cover = np.clip((1.15 - d) * r, 0, 1)
    shade = np.clip(0.8 - 0.22 * (yy + xx) / (2 * r), 0.35, 1) * rng.uniform(0.85, 1.05)
    iy, ix = np.ix_((cy + yy[:, 0]) % n, (cx + xx[0]) % n)
    more = cover > B[iy, ix]
    R[iy, ix] = np.where(more, shade, R[iy, ix])
    G[iy, ix] = np.where(more, rng.random(), G[iy, ix])
    B[iy, ix] = np.maximum(B[iy, ix], cover)
save('sand', np.stack([R, G, B], 2), 90)
