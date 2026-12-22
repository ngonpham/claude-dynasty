#!/usr/bin/env python3
"""Rigged GLB (Higgsfield / Meshy image-to-3D, A-pose, humanoid skin) → a smooth textured body on the engine's rig.

    python3 -I suquan/tools/glb2mesh.py model.glb out.js out.jpg --meshopt <node_modules/meshoptimizer> [--tris 40000]
                                        [--tex 2048] [--crowd] [--name ID]

The engine's officers ride one shared rig (src/hero/rig.js), every joint at rest axis-aligned with the root (+x the
officer's left, +y up, +z forward), limbs hanging straight down. The mesh keeps its own A-pose vertices; what is baked is
one affine map L[joint] per engine joint (bind world → that joint's local frame: the limb turned straight down, scaled to
the engine's height and stretched so elbows, wrists, knees and ankles land on the rig's). At run time the skin matrix of
a joint is joint.matrixWorld · L[joint] (suquan/src/chars/skin.js: a THREE.SkinnedMesh with L as its inverse binds), so
bends are smooth and hands still meet the weapon.
  1. the GLB is read by hand (JSON + BIN; positions, normals, uv, JOINTS_0 / WEIGHTS_0, inverse binds, base colour);
  2. Meshy bones are merged onto engine joints (engine_joint), weights re-normalised to the four strongest;
  3. the open A-pose hands are closed: the fingers are wrapped round the joint's local Z (the weapon's shaft);
  4. meshoptimizer decimates to --tris (tools/simplify.mjs; decimate()), attributes are quantised and written as a base64 ES module
     (JS + JPEG load anywhere the page does, unlike .bin / .glb).
--crowd writes a soldier for suquan/src/crowd/view.js instead: the crowd skeleton (CJ below), three LODs in one module.
Needs numpy + scipy + Pillow + node."""
import base64, io, json, os, struct, subprocess, sys, tempfile
import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

DIM = dict(thigh=0.44, shin=0.44, upper=0.29, fore=0.27, spine=0.12, chest=0.2, neck=0.24, headUp=0.04,
           shoulderX=0.235, shoulderY=0.2, hipX=0.11, hipY=-0.05)
REST = {'hips': np.array([0, 0.9, 0.0])}
REST['spine'] = REST['hips'] + [0, 0.06, 0]
REST['chest'] = REST['spine'] + [0, DIM['spine'] + 0.08, 0]
REST['neck'] = REST['chest'] + [0, DIM['neck'], 0]
REST['head'] = REST['neck'] + [0, DIM['headUp'], 0]
for s, sx in (('R', -1), ('L', 1)):
    REST['upperArm' + s] = REST['chest'] + [sx * DIM['shoulderX'], DIM['shoulderY'], -0.01]
    REST['foreArm' + s] = REST['upperArm' + s] + [0, -DIM['upper'], 0]
    REST['hand' + s] = REST['foreArm' + s] + [0, -DIM['fore'], 0]
    REST['thigh' + s] = REST['hips'] + [sx * DIM['hipX'], DIM['hipY'], 0]
    REST['shin' + s] = REST['thigh' + s] + [0, -DIM['thigh'], 0]
    REST['foot' + s] = REST['shin' + s] + [0, -DIM['shin'], 0]
ORDER = list(REST)
HEAD_TOP = 1.70          # crown (pose units) ≈ 1.84 m at HERO_SCALE 1.08
PALM = 0.066             # wrist → shaft centre: the joint sits in the closed fist, not in the wrist
SHAFT_R = 0.034          # shaft centre → middle of the hand's thickness


def engine_joint(name):
    n = name.lower().replace('mixamorig', '').replace(':', '').replace('_', '').replace(' ', '')
    side = 'L' if 'left' in n else 'R' if 'right' in n else ''
    c = n.replace('left', '').replace('right', '')
    if 'head' in c: return 'head'
    if 'neck' in c: return 'neck'
    if 'shoulder' in c or 'clavicle' in c: return 'chest'
    if 'spine' in c or 'chest' in c: return 'chest'
    if 'hip' in c or 'pelvis' in c: return 'hips'
    for keys, e in ((('toe', 'foot'), 'foot'), (('upleg', 'thigh'), 'thigh'), (('leg', 'calf', 'shin'), 'shin'),
                    (('forearm',), 'foreArm'), (('hand', 'thumb', 'index', 'middle', 'ring', 'pinky'), 'hand'), (('arm',), 'upperArm')):
        if side and any(k in c for k in keys): return e + side
    return None


CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def read_glb(path):
    d = open(path, 'rb').read()
    assert struct.unpack_from('<I', d, 0)[0] == 0x46546C67, 'not a GLB'
    off, js, bin_ = 12, None, None
    while off < len(d):
        n, t = struct.unpack_from('<II', d, off)
        if t == 0x4E4F534A: js = json.loads(d[off + 8:off + 8 + n])
        elif t == 0x004E4942: bin_ = d[off + 8:off + 8 + n]
        off += 8 + n
    return js, bin_


def accessor(js, bin_, i):
    a = js['accessors'][i]; bv = js['bufferViews'][a['bufferView']]
    dt = np.dtype(CT[a['componentType']]); nc = NC[a['type']]
    start = bv.get('byteOffset', 0) + a.get('byteOffset', 0); stride = bv.get('byteStride') or dt.itemsize * nc
    raw = np.frombuffer(bin_, np.uint8, stride * (a['count'] - 1) + dt.itemsize * nc, start)
    arr = np.lib.stride_tricks.as_strided(raw, (a['count'], dt.itemsize * nc), (stride, 1)).copy().view(dt).reshape(a['count'], nc)
    return arr.astype(np.float64) / np.iinfo(dt).max if a.get('normalized') else arr


def rot_between(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b); v = np.cross(a, b); c = float(a @ b)
    if np.linalg.norm(v) < 1e-9: return np.eye(3)
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def aff(A, t):
    M = np.eye(4); M[:3, :3] = A; M[:3, 3] = t
    return M


def load(path):
    js, bin_ = read_glb(path)
    skin = js['skins'][0]; joints = skin['joints']
    names = [js['nodes'][j].get('name', str(j)) for j in joints]
    IB = accessor(js, bin_, skin['inverseBindMatrices']).astype(np.float64).reshape(-1, 4, 4).transpose(0, 2, 1)
    jpos = np.linalg.inv(IB)[:, :3, 3]
    eng = [engine_joint(n) for n in names]
    # spine chains are named either way up: the lowest spine bone is the engine's spine, the rest its chest
    for k, i in enumerate(sorted([i for i, n in enumerate(names) if 'spine' in n.lower()], key=lambda i: jpos[i][1])): eng[i] = 'spine' if k == 0 else 'chest'
    parent = {c: i for i, n in enumerate(js['nodes']) for c in n.get('children', [])}
    prim = [p for m in js['meshes'] for p in m['primitives']]
    assert len(prim) == 1, 'one primitive expected'
    A = prim[0]['attributes']; g = lambda k: accessor(js, bin_, A[k])
    P, N, UV = g('POSITION').astype(np.float64), g('NORMAL').astype(np.float64), g('TEXCOORD_0').astype(np.float64)
    J, Wt = g('JOINTS_0').astype(int), g('WEIGHTS_0').astype(np.float64)
    I = accessor(js, bin_, prim[0]['indices']).reshape(-1).astype(np.uint32)
    t = js['materials'][prim[0]['material']]['pbrMetallicRoughness']['baseColorTexture']['index']
    bv = js['bufferViews'][js['images'][js['textures'][t]['source']]['bufferView']]; o = bv.get('byteOffset', 0)
    img = Image.open(io.BytesIO(bin_[o:o + bv['byteLength']])).convert('RGB')
    W = np.zeros((len(P), len(ORDER)))
    for k in range(J.shape[1]):
        e = np.array([ORDER.index(eng[i]) if eng[i] else 0 for i in range(len(names))])[J[:, k]]
        np.add.at(W, (np.arange(len(P)), e), Wt[:, k])
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9)

    def head_of(e):
        for i in [i for i, x in enumerate(eng) if x == e]:
            pj = parent.get(joints[i])
            if pj is None or pj not in joints or eng[joints.index(pj)] != e: return jpos[i]
    return P, N, UV, W, I, img, {e: head_of(e) for e in REST}


def maps(P, W, H):
    """L[joint]: bind world → joint-local rest frame."""
    y0 = P[:, 1].min(); g = HEAD_TOP / (P[:, 1].max() - y0); L = {}
    my0 = (H['thighL'][1] + H['thighR'][1]) / 2; my1 = (H['upperArmL'][1] + H['upperArmR'][1]) / 2
    ey0, ey1 = REST['thighL'][1], REST['upperArmL'][1]
    kT = (ey1 - ey0) / ((my1 - my0) * g)
    kx = float(np.clip(DIM['shoulderX'] / ((H['upperArmL'][0] - H['upperArmR'][0]) / 2 * g), 0.85, 1.3))
    A = np.diag([g * kx, g * kT, g]); t = np.array([-H['hips'][0] * g * kx, ey0 - my0 * g * kT, -H['hips'][2] * g])
    for e in ('hips', 'spine', 'chest', 'neck'): L[e] = aff(A, t - REST[e])
    hy = A @ H['head'] + t
    L['head'] = aff(np.eye(3) * g, -H['head'] * g + [hy[0], hy[1] - REST['head'][1], hy[2]])
    down = np.array([0, -1.0, 0])
    for s, sx in (('L', 1), ('R', -1)):
        for top, mid, end, l0, l1 in (('upperArm', 'foreArm', 'hand', DIM['upper'], DIM['fore'] - PALM), ('thigh', 'shin', 'foot', DIM['thigh'], DIM['shin'])):
            a, b, c = H[top + s], H[mid + s], H[end + s]
            R0, R1 = rot_between(b - a, down), rot_between(c - b, down)
            k0 = float(np.clip(l0 / (np.linalg.norm(b - a) * g), 0.7, 1.4)); k1 = float(np.clip(l1 / (np.linalg.norm(c - b) * g), 0.7, 1.4))
            for e, h, R, k in ((top, a, R0, k0), (mid, b, R1, k1)):
                M = np.diag([g, g * k, g]) @ R
                L[e + s] = aff(M, -M @ h)
            if end == 'foot':
                fk = float(np.clip(0.0875 / max(1e-3, (c[1] - y0) * g), 0.5, 1.2)); M = np.diag([g, g * fk, g])
                L[end + s] = aff(M, -M @ c)
            else:
                # turn the hand about the forearm until its thin axis (palm normal) is the rig's x, palm inwards
                w = W[:, ORDER.index('hand' + s)] > 0.7
                q = (P[w] - c) @ R1.T; xz = q[:, [0, 2]] - q[:, [0, 2]].mean(0)
                _, v = np.linalg.eigh(xz.T @ xz); n = v[:, 0] * (1 if v[0, 0] >= 0 else -1)
                ph = float(np.clip(np.arctan2(n[1], n[0]), -1.2, 1.2))
                Ry = np.array([[np.cos(ph), 0, np.sin(ph)], [0, 1, 0], [-np.sin(ph), 0, np.cos(ph)]])
                M = g * Ry @ R1; m = (P[w] - c) @ M.T
                L[end + s] = aff(M, -M @ c + [sx * SHAFT_R - np.median(m[:, 0]), PALM, -np.median(m[m[:, 1] > -0.06][:, 2])])
    return L, dict(g=round(g, 3), kT=round(kT, 3), kx=round(kx, 3))


# crowd skeleton (src/crowd/view.js J): pelvis .86, waist +.04, neck +.5, shoulders ±.235 @ +.43, hips ±.095 @ −.02,
# knee −.42, sole −.42, hand −.5 below the shoulder; the arm is given an elbow (two .265 links, bent at run time)
CJ = ['hips', 'torso', 'head'] + [k + s for s in 'LR' for k in ('upperArm', 'foreArm', 'hand', 'thigh', 'shin')]
CLINK = 0.265


def crowd_maps(P, W, H):
    y0 = P[:, 1].min(); ty = (H['thighL'][1] + H['thighR'][1]) / 2; sy = (H['upperArmL'][1] + H['upperArmR'][1]) / 2
    g = 0.84 / (ty - y0); kT = 0.49 / ((sy - ty) * g); kx = float(np.clip(0.235 / ((H['upperArmL'][0] - H['upperArmR'][0]) / 2 * g), 0.9, 1.3))
    A = np.diag([g * kx, g * kT, g * 1.05]); t = np.array([-H['hips'][0] * g * kx, 0.84 - ty * g * kT, -H['hips'][2] * g]); L = {}
    L['hips'] = aff(A, t - [0, 0.86, 0]); L['torso'] = aff(A, t - [0, 0.9, 0])
    hy = A @ H['head'] + t; L['head'] = aff(np.eye(3) * g * 1.06, -H['head'] * g * 1.06 + hy - [0, 1.4, 0])
    down = np.array([0, -1.0, 0]); full, _ = maps(P, W, H)
    for s in 'LR':
        a, b, c = H['upperArm' + s], H['foreArm' + s], H['hand' + s]
        for e, p, q, l in (('upperArm', a, b, CLINK), ('foreArm', b, c, CLINK - 0.06)):
            M = np.diag([g, l / np.linalg.norm(q - p), g]) @ rot_between(q - p, down); L[e + s] = aff(M, -M @ p)
        L['hand' + s] = full['hand' + s]
        a, b, c = H['thigh' + s], H['shin' + s], H['foot' + s]
        M = np.diag([g, 0.42 / np.linalg.norm(b - a), g]) @ rot_between(b - a, down); L['thigh' + s] = aff(M, -M @ a)
        R = rot_between(c - b, down); lowest = ((P[W[:, ORDER.index('foot' + s)] > 0.5] - b) @ R.T)[:, 1].min()
        M = np.diag([g, 0.42 / -lowest, g]) @ R; L['shin' + s] = aff(M, -M @ b)
    return L, dict(g=round(float(g), 3), kT=round(float(kT), 3), kx=round(kx, 3))


def crowd_weights(W):
    to = {'spine': 'torso', 'chest': 'torso', 'neck': 'torso', 'footL': 'shinL', 'footR': 'shinR'}
    o = np.zeros((len(W), len(CJ)))
    for i, e in enumerate(ORDER): o[:, CJ.index(to.get(e, e))] += W[:, i]
    return o


def close_hands(P, N, W, L):
    """Wrap the fingers (hand-local y < 0) round the shaft axis (local z), toward the palm."""
    P, N = P.copy(), N.copy()
    for s, sx in (('L', 1), ('R', -1)):
        w = W[:, ORDER.index('hand' + s)]; sel = np.where(w > 0.5)[0]
        M = L['hand' + s]; Mi = np.linalg.inv(M); A = M[:3, :3] / np.cbrt(np.linalg.det(M[:3, :3]))
        q = P[sel] @ M[:3, :3].T + M[:3, 3]; n = N[sel] @ A.T
        th = np.clip(-q[:, 1] / SHAFT_R, 0, 3.7); rad = np.maximum(sx * q[:, 0], 0.012)
        c, si = np.cos(th), np.sin(th); over = th > 0
        q[over, 0] = sx * rad[over] * c[over]; q[over, 1] = -rad[over] * si[over]
        nx = sx * n[:, 0]; nr = nx * c + n[:, 1] * si; ny = -nx * si + n[:, 1] * c
        n[over, 0], n[over, 1] = sx * nr[over], ny[over]
        P[sel] = (q - M[:3, 3]) @ np.linalg.inv(M[:3, :3]).T; N[sel] = n @ A
    return P, N


def simplify(meshopt, P, N, I, tris, lock=None):
    here = os.path.dirname(os.path.abspath(__file__))
    with tempfile.TemporaryDirectory() as d:
        a, b = d + '/a', d + '/b'
        with open(a, 'wb') as f:
            f.write(struct.pack('<II', len(P), len(I)))
            for x in (P, N): f.write(x.astype('<f4').tobytes())
            f.write(I.astype('<u4').tobytes())
            f.write((np.zeros(len(P)) if lock is None else lock).astype('u1').tobytes())
        subprocess.run(['node', here + '/simplify.mjs', meshopt, a, b, str(tris)], check=True)
        return np.fromfile(b, '<u4')


def decimate(meshopt, P, N, UV, W, I, tris, lock=None):
    """Decimate across uv seams (a textured scan is all seams: locking them stops at half the wanted reduction): simplify
    the position-welded mesh, then give every corner back the uv its vertex has in the chart the triangle came from.
    lock: vertices that must stay (the face: its triangles keep the scan's own corners, seams and all)."""
    key, first, weld = np.unique(P.round(6), axis=0, return_index=True, return_inverse=True); weld = weld.reshape(-1)
    n = np.zeros((len(key), 3)); np.add.at(n, weld, N); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    T = weld[I].reshape(-1, 3); ok = (T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2])
    out = simplify(meshopt, key, n, T[ok].reshape(-1).astype(np.uint32), tris, None if lock is None else np.bincount(weld, lock, len(key)) > 0).reshape(-1, 3)
    t = I.reshape(-1, 3)
    G = coo_matrix((np.ones(len(t) * 2), (np.r_[t[:, 0], t[:, 1]], np.r_[t[:, 1], t[:, 2]])), shape=(len(P), len(P)))
    chart = connected_components(G, directed=False)[1]
    fn = np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]]); fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)
    c = key[out].mean(1); cn = np.cross(key[out[:, 1]] - key[out[:, 0]], key[out[:, 2]] - key[out[:, 0]]); cn /= np.maximum(np.linalg.norm(cn, axis=1, keepdims=True), 1e-12)
    _, near = cKDTree(P[t].mean(1)).query(c, k=16)                                   # source triangle: close and facing the same way
    # nearest by distance in triangle sizes, among those facing the same way (a cape lies a finger from the armour behind it)
    size = np.sqrt(np.linalg.norm(np.cross(key[out[:, 1]] - key[out[:, 0]], key[out[:, 2]] - key[out[:, 0]]), axis=1)) + 1e-4
    far = np.linalg.norm(P[t].mean(1)[near] - c[:, None], axis=2) / size[:, None]; far += np.abs(np.einsum('ijk,ik->ij', P[t].mean(1)[near] - c[:, None], cn)) / size[:, None] * 3
    pick = near[np.arange(len(c)), np.argmin(far + 4 * (1 - np.einsum('ijk,ik->ij', fn[near], cn)), axis=1)]
    ch = chart[t[pick, 0]]
    src = np.full(out.shape, -1)
    order = np.argsort(chart, kind='stable'); lo = np.searchsorted(chart[order], np.arange(chart.max() + 2))
    for q in np.unique(ch):
        v = order[lo[q]:lo[q + 1]]; r = np.where(ch == q)[0]
        src[r] = v[cKDTree(P[v]).query(key[out[r]])[1]]
    # triangles that came through whole keep their own three corners
    was = {tuple(np.roll(a, -int(np.argmin(a)))): k for k, a in enumerate(T)}
    for r, a in enumerate(out):
        j = int(np.argmin(a)); k = was.get(tuple(np.roll(a, -j)))
        if k is not None: src[r] = np.roll(np.roll(t[k], -int(np.argmin(T[k]))), j)
    # vertex = (welded position, uv source)
    pair, inv = np.unique(np.stack([out.reshape(-1), src.reshape(-1)], 1), axis=0, return_inverse=True); inv = inv.reshape(-1)
    # n: smooth normals (the welded mesh: the scan's own split normals mostly just mark uv seams), except where the weld
    # joined surfaces that face different ways (a folded sliver blackens a cheek, a hard edge smears): the scan's own there
    nn = n[pair[:, 0]]; own = N[pair[:, 1]]; bad = np.einsum('ij,ij->i', nn, own) < 0.75; nn[bad] = own[bad]
    return key[pair[:, 0]], nn, UV[pair[:, 1]], W[first[pair[:, 0]]], inv.astype(np.uint32)


def pack(P, N, UV, I, W4=None, J4=None):
    lo, hi = P.min(0), P.max(0)
    N = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    r = dict(nv=len(P), ni=len(I), lo=[round(float(x), 5) for x in lo], ext=[round(float(x), 5) for x in hi - lo],
             pos=((P - lo) / (hi - lo) * 65535).round().astype('<u2'), nor=(N * 127).round().astype('i1'),
             uv=(np.clip(UV, 0, 1) * 65535).round().astype('<u2'), idx=I.astype('<u2' if len(P) < 65536 else '<u4'))
    if W4 is not None: r['w'] = W4; r['j'] = J4
    return {k: base64.b64encode(v.tobytes()).decode() if isinstance(v, np.ndarray) else v for k, v in r.items()}


HEAD = '// {}: generated by suquan/tools/glb2mesh.py from a Higgsfield (Meshy image-to-3D) rigged GLB; do not edit. Reader: {}.\n'


def record(P, N, UV, W, I):
    J4 = np.argsort(-W, axis=1)[:, :4]; w = np.take_along_axis(W, J4, 1); w /= w.sum(1, keepdims=True)
    q = np.floor(w * 255).astype(int); q[:, 0] += 255 - q.sum(1)
    return pack(P, N, UV, I, q.astype(np.uint8), J4.astype(np.uint8))


def main():
    a = sys.argv[1:]; opt = lambda k, d=None: a[a.index(k) + 1] if k in a else d
    src, dst, tex = a[:3]; name = opt('--name', os.path.splitext(os.path.basename(dst))[0]); crowd = '--crowd' in a
    P, N, UV, W, I, img, H = load(src)
    L, info = maps(P, W, H)
    P, N = close_hands(P, N, W, L)
    joints = ORDER
    if crowd: (L, info), W, joints = crowd_maps(P, W, H), crowd_weights(W), CJ
    sz = int(opt('--tex', 2048))
    if img.size[0] != sz: img = img.resize((sz, sz), Image.LANCZOS)
    img.save(tex, quality=int(opt('--q', 88)), optimize=True, progressive=True)
    tris = [int(t) for t in opt('--tris', '7000,1800,450' if crowd else '60000').split(',')]
    lods = []
    for t in tris:
        p, n, uv, w, i = decimate(opt('--meshopt'), P, N, UV, W, I, t, None if crowd else W[:, ORDER.index('head')] > 0.6); lods.append(record(p, n, uv, w, i))
    rec = {'lods': lods} if crowd else lods[0]
    rec['joints'] = joints; rec['L'] = [[round(float(x), 5) for x in L[e].T.reshape(-1)] for e in joints]   # column-major
    with open(dst, 'w') as f: f.write(HEAD.format(name, 'suquan/src/chars/skin.js') + 'export const SKIN = ' + json.dumps(rec, separators=(',', ':')) + ';\n')
    print(f'{dst}: {[(r["nv"], r["ni"] // 3) for r in lods]} verts/tris, {os.path.getsize(dst) // 1024} KB {info}')


if __name__ == '__main__': main()
