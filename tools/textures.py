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
save('board', board)

# Vaxkornen: matta prickar i en annars blank lack. G-kanalen är ytans grovhet.
n = 1024
speck = np.zeros((n, n), np.float32)
speck[rng.integers(0, n, 5200), rng.integers(0, n, 5200)] = rng.uniform(0.5, 1, 5200)
speck = gaussian_filter(speck, 0.75, mode='wrap')
speck /= speck.max()
smear = gaussian_filter(rng.normal(0, 1, (n, n)), (5, 60), mode='wrap')
smear /= np.abs(smear).max()
rough = np.clip(0.17 + 0.07 * smear + 0.6 * speck, 0, 1)
save('wax', np.stack([speck, rough, np.zeros_like(rough)], 2), 85)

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
