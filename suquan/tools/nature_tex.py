#!/usr/bin/env python3
"""Material images (Higgsfield) → the scene textures in suquan/src/world/tex/ (reader: suquan/src/world/nature.js).

    python3 -I suquan/tools/nature_tex.py <image dir> <out dir>

Surfaces (dirt grass rock pave wood) are made seamless (the wrapped-over half is cross-faded in along the borders) and
levelled (large blotches flattened, so tiles don't show), 1024² JPEG. Cut-outs (leaf bamboo tuft) lose their magenta
backdrop: alpha from the key distance, spill removed, colour bled into the transparent texels (no pink or dark halos in
the mips), 1024² WebP. Prints each surface's mean linear colour (nature.js MEAN). Needs numpy + scipy + Pillow."""
import sys, os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, distance_transform_edt

src, dst = sys.argv[1:3]; os.makedirs(dst, exist_ok=True)
lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def seamless(a, m=0.18):
    n = a.shape[0]; k = int(n * m); w = np.ones(n); r = 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, k)); w[:k] = r; w[-k:] = r[::-1]
    for ax in (0, 1):                                             # cross-fade each axis with its half-shifted self
        s = [1, 1, 1]; s[ax] = n; ww = w.reshape(s); b = np.roll(a, n // 2, axis=ax); a = a * ww + b * (1 - ww)
        a = np.roll(a, 0, axis=ax)
    return a


for name, flat in (('dirt', 0.8), ('grass', 0.8), ('rock', 0.45), ('pave', 0.6), ('wood', 0.6)):
    a = np.asarray(Image.open(f'{src}/{name}.png').convert('RGB').resize((1024, 1024), Image.LANCZOS)).astype(float) / 255
    low = np.stack([gaussian_filter(a[..., c], 110, mode='wrap') for c in range(3)], -1); a = a - flat * (low - a.mean((0, 1)))
    a = np.clip(seamless(a), 0, 1)
    Image.fromarray((a * 255).astype(np.uint8)).save(f'{dst}/{name}.jpg', quality=88, optimize=True)
    print(name, [round(float(x), 4) for x in lin(a).mean((0, 1))])
for name in ('leaf', 'bamboo', 'tuft'):
    a = np.asarray(Image.open(f'{src}/{name}.png').convert('RGB').resize((1024, 1024), Image.LANCZOS)).astype(float) / 255
    r, g, b = a[..., 0], a[..., 1], a[..., 2]; key = np.clip(np.minimum(r, b) - g, 0, 1)
    al = 1 - np.clip((key - 0.08) / 0.4, 0, 1); sp = key[..., None] * np.array([1, 0, 1.0])
    c = np.clip(a - sp, 0, 1)
    ix = distance_transform_edt(al < 0.9, return_distances=False, return_indices=True); c = np.where((al < 0.9)[..., None], c[ix[0], ix[1]], c)
    out = np.dstack([c, al]); out[0] = out[0] * [1, 1, 1, 0]
    Image.fromarray((out * 255).astype(np.uint8), 'RGBA').save(f'{dst}/{name}.webp', quality=88, method=6, exact=True)
    print(name, [round(float(x), 4) for x in lin(c[al > 0.9]).mean(0)], 'cover', round(float(al.mean()), 2))
