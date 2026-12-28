"""Pack the baked plants (tools/flora_bake.html, Poly Haven CC0 models) for world/flora.js.
  python3 -I suquan/tools/flora_pack.py <bake dir> <suquan/src/world>
tex/flora.a.webp / flora.n.jpg  4096 × 2048, 512 px tiles: rows small0-7, isle0-7, jaca0-7, then shrub0-3 fern weed bush0 bush2
tex/grass.a.webp                2048 × 1024: ga | gb / rice | ga mirrored
flora.data.js                   trunks, leaf clusters and rocks, quantised"""
import sys, json, base64
import numpy as np
from PIL import Image
from scipy.ndimage import uniform_filter
B, O = sys.argv[1:3]
def pic(n, w, h, k):
    a = np.asarray(Image.open(f'{B}/{n}.{k}.png').convert('RGBA'), np.float32) / 255; a[..., :3] *= a[..., 3:]
    im = [np.asarray(Image.fromarray(a[..., c]).resize((w, h), Image.BOX if a.shape[1] % w == 0 else Image.LANCZOS)) for c in range(4)]
    return np.clip(np.dstack(im), 0, 1)
def bleed(p):                                                       # colour under the transparent texels: spread from the leaves
    rgb, al = p[..., :3].copy(), p[..., 3:].copy(); acc, w = rgb.copy(), al.copy()
    for r in (1, 2, 4, 8, 16, 40):
        f = lambda x: uniform_filter(x, (2 * r + 1, 2 * r + 1, 0))
        acc += f(rgb) * 0.02 ** (r ** .3); w += f(al) * 0.02 ** (r ** .3)
    return acc / np.maximum(w, 1e-6)
def atlas(W, H, items, name, normals, q):
    a = np.zeros((H, W, 4), np.float32); n = np.zeros((H, W, 3), np.float32) + [.5, .5, 1]
    for nm, x, y, w, h, flip in items:
        p = pic(nm, w, h, 'a') if nm not in WIDE else np.pad(pic(nm, w, h // 2, 'a'), ((h - h // 2, 0), (0, 0), (0, 0))); p = p[:, ::-1] if flip else p; a[y:y + h, x:x + w, 3] = p[..., 3]; a[y:y + h, x:x + w, :3] = bleed(p)
        if normals: n[y:y + h, x:x + w] = bleed(pic(nm, w, h, 'n') if nm not in WIDE else np.pad(pic(nm, w, h // 2, 'n'), ((h - h // 2, 0), (0, 0), (0, 0))))
    Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype('uint8')).save(f'{O}/tex/{name}.a.webp', quality=86, alpha_quality=90, method=6, exact=True)
    if normals: Image.fromarray((np.clip(n, 0, 1) * 255 + .5).astype('uint8')).resize((W // 2, H // 2), Image.BOX).save(f'{O}/tex/{name}.n.jpg', quality=88, subsampling=0)
WIDE = ('fern', 'weed')                                             # 2 : 1 pictures standing at the foot of their tile
T = [(f'{k}{i}', i * 512, r * 512, 512, 512, 0) for r, k in enumerate(['small', 'isle', 'jaca']) for i in range(8)]
T += [(k, i * 512, 1536, 512, 512, 0) for i, k in enumerate(['shrub0', 'shrub1', 'shrub2', 'shrub3', 'fern', 'weed', 'bush0', 'bush2'])]
atlas(4096, 2048, T, 'flora', True, 84)
atlas(2048, 1024, [('ga', 0, 0, 1024, 512, 0), ('gb', 1024, 0, 1024, 512, 0), ('rice', 0, 512, 1024, 512, 0), ('ga', 1024, 512, 1024, 512, 1)], 'grass', False, 86)
b64 = lambda a: base64.b64encode(a.tobytes()).decode()
def geo(gs):
    p, n, i, o = [], [], [], 0
    for g in gs: p += g['pos']; n += g['nor']; i += [v + o for v in g['idx']]; o += len(g['pos']) // 3
    p = np.array(p, np.float32); k = float(np.abs(p).max()) / 32767
    return {'k': k, 'p': b64(np.round(p / k).astype('<i2')), 'n': b64(np.round(np.array(n) * 127).clip(-127, 127).astype('i1')), 'i': b64(np.array(i, '<u2'))}
D = {}
for t in ['small', 'isle', 'jaca']:
    j = json.load(open(f'{B}/{t}.json')); D[t] = {'cl': j['cl'], 'wood': [geo([w for w in j['wood'] if w['lod'] == l]) for l in (0, 1)]}
D['rocks'] = [geo([g]) for f in 'AB' for g in json.load(open(f'{B}/rock{f}.json'))]
open(O + '/flora.data.js', 'w').write('// suquan/tools/flora_pack.py — generated data, do not edit by hand. Models: Poly Haven (CC0).\nexport default ' + json.dumps(D, separators=(',', ':')) + ';\n')
