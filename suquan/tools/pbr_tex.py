"""Pack scanned CC0 surfaces and skies for the scenery (world/surface.js, world/sky.js).
  python3 -I suquan/tools/pbr_tex.py <poly haven dir: tex/<id>/{diff,nor,disp,rough,ao}.*, hdri/<id>.hdr> <out dir: suquan/src/world/tex>
<out>/pbr/<name>.a.webp  albedo (cavities darkened by half the scanned AO)   <name>.n.jpg  normal x, normal y (GL), height
<out>/sky/<map>.jpg      upper dome, azimuth × elevation -6°..90°, linear light x stored as sqrt(x / (1 + x)), x = L * gain
Prints the table world/surface.js carries: tile size (m), mean linear albedo, mean roughness."""
import sys, os, json, glob
import numpy as np
from PIL import Image
SRC, OUT = sys.argv[1:3]
S = 1024
# name: (Poly Haven id, tile size in metres)
LAYERS = [('packed', 'dirt_floor', 2.07), ('stony', 'rocky_trail_02', 2.0), ('turf', 'leafy_grass', 2.0), ('mud', 'brown_mud_03', 1.3), ('pave', 'grey_stone_path', 1.8),
          ('burnt', 'burned_ground_01', 1.0), ('plank', 'weathered_brown_planks', 1.8), ('grain', 'fine_grained_wood', 0.6), ('thatch', 'thatch_roof_angled', 0.54), ('tile', 'clay_roof_tiles', 4.0),
          ('clay', 'excavated_soil_wall', 2.0), ('cliff', 'marble_cliff_01', 4.3), ('rock', 'rock_boulder_dry', 1.8), ('weave', 'bamboo_wall_02', 1.7), ('poles', 'bamboo_wall', 2.0),
          ('bark', 'bark_brown_02', 1.0), ('brick', 'worn_brick_wall', 2.0), ('block', 'japanese_stone_wall', 1.9), ('karst', 'marble_cliff_06', 8.1), ('litter', 'forest_leaves_03', 2.3)]
# map: (id, gain, elevation (deg) the sun / glow is lifted by)
SKIES = {'hoalu': 'kloppenheim_06_puresky', 'tayphuliet': 'belfast_sunset_puresky', 'dodong': 'overcast_soil_puresky', 'phongchau': 'kloppenheim_02_puresky'}

def img(p, mode):
    im = Image.open(p)
    if im.mode.startswith('I'): return np.asarray(im, np.float32) / 65535
    return np.asarray(im.convert(mode), np.float32) / 255
def find(d, k): return (glob.glob(f'{SRC}/tex/{d}/{k}.*') or [None])[0]
def lin(c): return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
def fit(a): return a if a.shape[0] == S else np.asarray(Image.fromarray((a * 255).astype('uint8')).resize((S, S), 1), np.float32) / 255

os.makedirs(OUT + '/pbr', exist_ok=True); os.makedirs(OUT + '/sky', exist_ok=True)
table = {}
for name, d, size in LAYERS:
    a, n = fit(img(find(d, 'diff'), 'RGB')), fit(img(find(d, 'nor'), 'RGB'))
    h = fit(img(find(d, 'disp'), 'L')) if find(d, 'disp') else n[..., 2] * 0
    lo, hi = np.percentile(h, [0.5, 99.5]); h = np.clip((h - lo) / max(hi - lo, 1e-4), 0, 1)
    if find(d, 'ao'): a = a * (0.5 + 0.5 * fit(img(find(d, 'ao'), 'L')))[..., None]
    r = float(img(find(d, 'rough'), 'L').mean()) if find(d, 'rough') else .9
    Image.fromarray((a * 255 + .5).astype('uint8')).save(f'{OUT}/pbr/{name}.a.webp', quality=84, method=6)
    Image.fromarray((np.dstack([n[..., 0], n[..., 1], h]) * 255 + .5).astype('uint8')).save(f'{OUT}/pbr/{name}.n.jpg', quality=88, subsampling=0, optimize=True)
    table[name] = [size, [round(float(v), 4) for v in lin(a).mean((0, 1))], round(r, 2)]
print('export const LAYERS = {'); [print(f"  {k}: {json.dumps(v)},") for k, v in table.items()]; print('};')

def rgbe(p):
    b = open(p, 'rb').read(); i = b.index(b'\n\n') + 2; j = b.index(b'\n', i); _, H, _, W = b[i:j].split(); H, W = int(H), int(W); o = j + 1
    d = np.frombuffer(b, np.uint8); out = np.empty((H, W, 4), np.uint8)
    for y in range(H):
        o += 4
        for c in range(4):
            x = 0
            while x < W:
                k = int(d[o]); o += 1
                if k > 128: out[y, x:x + k - 128, c] = d[o]; o += 1; x += k - 128
                else: out[y, x:x + k, c] = d[o:o + k]; o += k; x += k
    return out[..., :3].astype(np.float32) * np.ldexp(1., out[..., 3].astype(int) - 136)[..., None].astype(np.float32)
for m, d in SKIES.items():
    L = rgbe(f'{SRC}/hdri/{d}.hdr'); H, W, _ = L.shape
    up = L[:round(H * 96 / 180)]; lum = up @ [.2126, .7152, .0722]
    s = np.unravel_index(np.argmax(np.asarray(Image.fromarray(lum[:H // 2 + 20].astype(np.float32)).resize((W // 16, (H // 2 + 20) // 16), 4))), (lum[:H // 2 + 20].shape[0] // 16, W // 16))
    el, az = 90 - (s[0] * 16 + 8) / H * 180, (s[1] * 16 + 8) / W
    med = float(np.median(lum[:H // 2])); x = up * (.35 / med); e = np.sqrt(x / (1 + x))
    Image.fromarray((np.clip(e, 0, 1) * 255 + .5).astype('uint8')).save(f'{OUT}/sky/{m}.jpg', quality=90, subsampling=0, optimize=True)
    print(m, d, up.shape, 'sun u %.4f elev %.1f deg' % (az, el), 'median', med, 'mean lin (gained)', x[:H // 2].mean((0, 1)).round(3))
