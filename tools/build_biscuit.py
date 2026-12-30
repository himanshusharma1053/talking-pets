#!/usr/bin/env python3
"""Sculpts Biscuit the puppy and writes models/biscuit.glb.

The shape is original: it is described below as soft blobs that melt into each
other (signed distance fields), turned into one seamless skin, then given
bones, colours and fur. Nothing is taken from another model, so there is no
licence to follow.

    pip install numpy scikit-image fast-simplification
    python3 tools/build_biscuit.py

Units and joint positions match the pet rig in js/pet3d.js.
"""
import json
import struct
from pathlib import Path

import fast_simplification
import numpy as np
from skimage.measure import marching_cubes

HEAD_AT, HEAD_SCALE = np.array([0, 2.0, 0]), 1.15
ARM_X, ARM_Y, ARM_Z, ARM_OUT = 0.62, 1.72, 0.05, 0.95  # shoulder, and how far out arms are sculpted
JAW_AT, JAW_OPEN = np.array([0, 0.44, 0.3]), 0.42  # hinge in head space, sculpted open
EYE = np.array([0.37, 0.95, 0.6])
EYE_R = 0.27
JOINTS = ['root', 'torso', 'head', 'jaw', 'armL', 'armR', 'tail', 'earL', 'earR']
REGIONS = ['head:fur', 'head:dark', 'head:belly', 'belly:fur', 'belly:belly', 'belly:limb', 'feet:limb',
           'tail:fur', 'tail:belly', 'mouth', 'lip', 'nose', 'tongue']
R = {name: i for i, name in enumerate(REGIONS)}

# ---- soft shapes -----------------------------------------------------------
def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

def melt(a, b, k):  # join two shapes with a soft fillet
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)

def carve(a, b, k):  # cut b out of a
    return -melt(-a, b, k)

def ball(p, c, r):
    r = np.broadcast_to(np.asarray(r, float), 3)
    q = p - np.asarray(c, float)
    k0 = np.linalg.norm(q / r, axis=-1)
    k1 = np.linalg.norm(q / (r * r), axis=-1)
    return k0 * (k0 - 1) / np.maximum(k1, 1e-6)

def limb(p, a, b, ra, rb):
    a, b = np.asarray(a, float), np.asarray(b, float)
    t = np.clip(((p - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
    return np.linalg.norm(p - a - t[..., None] * (b - a), axis=-1) - (ra + (rb - ra) * t)

def turn_x(p, at, angle):
    q = p - at
    c, s = np.cos(angle), np.sin(angle)
    return np.stack([q[..., 0], c * q[..., 1] - s * q[..., 2], s * q[..., 1] + c * q[..., 2]], -1) + at

def turn_z(p, angle):
    c, s = np.cos(angle), np.sin(angle)
    return np.stack([c * p[..., 0] - s * p[..., 1], s * p[..., 0] + c * p[..., 1], p[..., 2]], -1)

mirror = lambda p: np.stack([np.abs(p[..., 0]), p[..., 1], p[..., 2]], -1)
to_head = lambda p: (p - HEAD_AT) / HEAD_SCALE
to_jaw = lambda h: turn_x(h, JAW_AT, -JAW_OPEN)

# ---- the puppy -------------------------------------------------------------
def lips(q):  # height of the mouth line: a gentle smile
    x = np.abs(q[..., 0])
    return 0.375 + 0.95 * np.minimum(x, 0.45) ** 2 - 0.03 * np.exp(-(x / 0.05) ** 2)

def head_closed(h):
    m = mirror(h)
    d = ball(h, [0, 0.9, -0.04], [0.98, 0.86, 0.84])
    d = melt(d, ball(m, [0.46, 0.5, 0.26], [0.5, 0.42, 0.46]), 0.25)  # chubby cheeks
    d = melt(d, ball(m, [0.33, 1.3, 0.5], [0.24, 0.12, 0.2]), 0.2)  # brows
    d = melt(d, ball(h, [0, 0.62, 0.74], [0.3, 0.24, 0.4]), 0.16)  # bridge of the muzzle
    d = melt(d, ball(m, [0.17, 0.5, 0.86], [0.25, 0.2, 0.27]), 0.09)  # puffy upper lips
    return d

def chin(q):
    return ball(q, [0, 0.33, 0.73], [0.31, 0.19, 0.37])

def wedge(h):  # the open mouth: the gap between upper lip and dropped jaw
    j = to_jaw(h)
    gap = np.maximum(h[..., 1] - lips(h), lips(j) - j[..., 1])
    sides = np.abs(h[..., 0]) - 0.3
    back = 0.42 - h[..., 2]
    return -melt(melt(-gap, -sides, 0.05), -back, 0.05)

def head_parts(p):
    h = to_head(p)
    upper = head_closed(h)
    lower = chin(to_jaw(h))
    d = melt(upper, lower, 0.1)
    d = carve(d, wedge(h), 0.02)
    d = carve(d, ball(mirror(h), EYE, EYE_R + 0.012), 0.05)
    return d * HEAD_SCALE

def body(p):
    m = mirror(p)
    d = ball(p, [0, 1.0, 0.02], [0.74, 0.72, 0.64])
    d = melt(d, ball(p, [0, 1.6, 0.02], [0.56, 0.52, 0.48]), 0.3)
    d = melt(d, ball(p, [0, 1.1, 0.3], [0.52, 0.55, 0.42]), 0.2)  # round tummy
    d = melt(d, limb(p, [0, 1.8, 0], [0, 2.2, 0], 0.42, 0.42), 0.2)
    return d

def legs(p):
    m = mirror(p)
    d = limb(m, [0.36, 0.72, 0.05], [0.42, 0.26, 0.1], 0.33, 0.25)
    d = melt(d, ball(m, [0.43, 0.2, 0.32], [0.3, 0.205, 0.4]), 0.12)
    for x in (-0.095, 0.095):  # gaps between the toes
        d = carve(d, limb(m, [0.43 + x, 0.42, 0.68], [0.43 + x, 0.1, 0.8], 0.028, 0.028), 0.06)
    return np.maximum(d, 0.0 - p[..., 1])

def arm(p, s):
    q = turn_z(p - np.array([s * ARM_X, ARM_Y, ARM_Z]), -s * ARM_OUT)  # arm hanging straight down
    d = limb(q, [-s * 0.08, 0.02, -0.02], [0, -0.62, 0], 0.21, 0.175)
    d = melt(d, ball(q, [0, -0.76, 0.03], [0.23, 0.215, 0.22]), 0.1)
    for x in (-0.075, 0.075):
        d = carve(d, limb(q, [x, -0.92, 0.26], [x, -1.02, 0.08], 0.022, 0.022), 0.05)
    return d

def whole(p):
    d = melt(head_parts(p), body(p), 0.1)
    d = melt(d, legs(p), 0.14)
    for s in (-1, 1):
        d = melt(d, arm(p, s), 0.14)
    return d

EAR_AT, EAR_TILT = np.array([0.84, 1.3, -0.02]), 0.3
def ear_local(p, s):
    h = to_head(p)
    return turn_z(h - EAR_AT * [s, 1, 1], -s * EAR_TILT)

def ear(s):
    def f(p):
        q = ear_local(p, s)
        d = ball(q, [s * 0.02, -0.12, 0], [0.17, 0.28, 0.24])
        d = melt(d, ball(q, [s * 0.07, -0.55, 0.04], [0.13, 0.42, 0.33]), 0.2)
        return d * HEAD_SCALE
    return f

TAIL = np.array([[0, 0.8, -0.5], [0.42, 0.86, -0.82], [0.8, 1.15, -0.85], [0.95, 1.55, -0.72], [0.84, 1.82, -0.6]])
def tail(p):
    d = None
    r = [0.15, 0.17, 0.2, 0.18, 0.09]
    for i in range(4):
        piece = limb(p, TAIL[i], TAIL[i + 1], r[i], r[i + 1])
        d = piece if d is None else melt(d, piece, 0.06)
    return d

NOSE = np.array([0, 0.7, 1.1])
def nose(p):
    h = to_head(p)
    m = mirror(h)
    d = ball(h, NOSE, [0.155, 0.1, 0.1])
    d = melt(d, ball(h, NOSE - [0, 0.06, 0.0], [0.075, 0.08, 0.085]), 0.05)
    d = carve(d, ball(m, NOSE + [0.07, -0.02, 0.1], [0.03, 0.022, 0.04]), 0.02)
    return d * HEAD_SCALE

def tongue(p):
    j = to_jaw(to_head(p))
    d = ball(j, [0, 0.325, 0.7], [0.17, 0.06, 0.27])
    return carve(d, limb(j, [0, 0.41, 0.5], [0, 0.405, 1.0], 0.022, 0.022), 0.03) * HEAD_SCALE


# ---- from soft shape to skin -----------------------------------------------
def gradient(f, p, e=0.006):
    g = np.stack([f(p + e * axis) - f(p - e * axis) for axis in np.eye(3)], -1)
    return g / np.maximum(np.linalg.norm(g, axis=-1, keepdims=True), 1e-9)

def skin(f, lo, hi, step, triangles):
    axes = [np.arange(a, b + step, step) for a, b in zip(lo, hi)]
    grid = np.stack(np.meshgrid(*axes, indexing='ij'), -1)
    field = np.stack([f(plane) for plane in grid])
    v, tri, _, _ = marching_cubes(field, 0, spacing=(step,) * 3)
    v += lo
    if len(tri) > triangles:
        v, tri = fast_simplification.simplify(v.astype(np.float32), tri.astype(np.int32), 1 - triangles / len(tri))
    v = v.astype(float)
    for _ in range(2):  # settle every point exactly on the surface
        v -= np.clip(f(v), -0.02, 0.02)[:, None] * gradient(f, v)
    n = gradient(f, v)
    a, b, c = v[tri[:, 0]], v[tri[:, 1]], v[tri[:, 2]]
    face = np.cross(b - a, c - a)
    if np.sum(face * n[tri[:, 0]]) < 0:
        tri = tri[:, ::-1]
    return v, n, tri

def shade(f, v, n):  # soft shadow in creases
    dark = np.zeros(len(v))
    for i, reach in enumerate((0.04, 0.09, 0.17, 0.3)):
        dark += np.clip(reach - f(v + n * reach), 0, None) / reach * (0.5 ** i)
    return np.clip(1 - 0.55 * dark, 0.3, 1)

def paint(count, base):
    return {'a': np.full(count, R[base]), 'b': np.full(count, R[base]), 'mix': np.zeros(count)}

def over(c, name, amount):  # lay a colour on top; each point keeps its two strongest
    amount = np.clip(amount, 0, 1)
    full = amount > 0.985
    part = (amount > 0.015) & ~full
    under = np.where(c['mix'] > 0.5, c['b'], c['a'])
    c['a'] = np.where(full, R[name], np.where(part, under, c['a']))
    c['b'] = np.where(full | part, R[name], c['b'])
    c['mix'] = np.where(full, 0, np.where(part, amount, c['mix']))

def flat_along(direction, n):  # the way hair lies: a direction pressed onto the skin
    d = direction - np.sum(direction * n, -1, keepdims=True) * n
    return d / np.maximum(np.linalg.norm(d, axis=-1, keepdims=True), 0.25)

def make_body():
    v, n, tri = skin(whole, [-1.7, -0.05, -1.15], [1.7, 4.2, 1.6], 0.026, 26000)
    h, count = to_head(v), len(v)
    m = mirror(h)
    # Bones: whichever shape a point is nearest to, blended where they meet.
    near = np.stack([body(v), head_parts(v), arm(v, -1), arm(v, 1), legs(v)], -1)
    pull = np.exp(-np.clip(near - near.min(-1, keepdims=True), 0, 1) / 0.055)
    pull /= pull.sum(-1, keepdims=True)
    w = np.zeros((count, len(JOINTS)))
    w[:, 0], w[:, 1], w[:, 2], w[:, 4], w[:, 5] = pull[:, 4], pull[:, 0], pull[:, 1], pull[:, 2], pull[:, 3]
    j = to_jaw(h)
    top, low = lips(h) - h[:, 1], lips(j) - j[:, 1]
    t = np.clip(top / np.maximum(top - low, 1e-3), 0, 1)
    t = np.where(top <= 0, 0, np.where(low >= 0, 1, t))
    hinge = smooth(0, 1, t) * (1 - smooth(0.3, 0.5, np.abs(h[:, 0]))) * smooth(0.28, 0.5, h[:, 2])
    w[:, 3] = w[:, 2] * hinge
    w[:, 2] -= w[:, 3]
    # Colours.
    part = pull.argmax(-1)
    c = paint(count, 'belly:fur')
    is_head = pull[:, 1]
    front = smooth(-0.02, 0.22, v[:, 2])
    tummy = ball(v, [0, 1.15, 0.6], [0.5, 0.72, 0.5])
    over(c, 'belly:belly', (1 - smooth(-0.04, 0.05, tummy)) * front)
    arms = np.maximum(pull[:, 2], pull[:, 3])
    over(c, 'belly:limb', smooth(0.3, 0.7, arms))
    for s in (-1, 1):
        q = turn_z(v - np.array([s * ARM_X, ARM_Y, ARM_Z]), -s * ARM_OUT)
        over(c, 'belly:belly', smooth(0.56, 0.66, -q[:, 1]) * (np.abs(q[:, 0]) < 0.4) * smooth(0.5, 0.8, pull[:, 2 if s < 0 else 3]))
    over(c, 'feet:limb', (1 - smooth(0.34, 0.46, v[:, 1])) * pull[:, 4])
    over(c, 'head:fur', smooth(0.35, 0.65, is_head))
    patch = ball(h, [0.42, 1.02, 0.6], [0.44, 0.44, 0.6])
    over(c, 'head:dark', (1 - smooth(-0.03, 0.03, patch)) * is_head)
    blaze = np.abs(h[:, 0]) - 0.05 - 0.1 * smooth(1.55, 0.9, h[:, 1])
    over(c, 'head:belly', (1 - smooth(-0.03, 0.03, blaze)) * smooth(0.7, 0.9, h[:, 1]) * (1 - smooth(1.45, 1.65, h[:, 1])) * (h[:, 2] > 0.3) * is_head)
    muzzle = np.minimum(ball(h, [0, 0.47, 0.85], [0.5, 0.34, 0.5]), ball(h, [0, 0.2, 0.7], [0.5, 0.3, 0.55]))
    over(c, 'head:belly', (1 - smooth(-0.04, 0.05, muzzle)) * is_head)
    # The inside of the mouth is whatever the wedge cut out of the closed head.
    depth = np.minimum(head_closed(h), chin(j))
    cut = np.abs(wedge(h))
    inside = (cut < 0.02) & (is_head > 0.5)
    over(c, 'lip', inside * smooth(0.008, 0.024, -depth))
    over(c, 'mouth', inside * smooth(0.05, 0.08, -depth))
    # Fur: longest on cheeks, chest and tummy; none on lips, paw tips and eye rims.
    length = np.full(count, 0.075)
    length += 0.05 * smooth(0.45, 0.85, m[:, 0]) * is_head * (1 - smooth(0.5, 1.0, h[:, 1]))
    length += 0.035 * smooth(1.35, 1.75, v[:, 1]) * front * pull[:, 0]
    length += 0.04 * (1 - smooth(0.0, 0.2, ball(h, [0, 1.72, 0.1], [0.2, 0.2, 0.3]))) * is_head
    length *= 1 - 0.68 * (1 - smooth(-0.05, 0.25, muzzle)) * is_head
    rim = ball(m, EYE, EYE_R)
    length *= 0.12 + 0.88 * smooth(0.02, 0.2, rim)
    length *= 1 - 0.45 * smooth(0.4, 0.8, pull[:, 4]) * (1 - smooth(0.2, 0.5, v[:, 1]))
    length *= smooth(0.0, 0.07, np.where(is_head > 0.5, np.maximum(cut, np.where(m[:, 0] < 0.4, 0, 1)), 1))
    length *= smooth(0.01, 0.1, np.linalg.norm((h - NOSE) / [1.5, 1, 1], axis=-1) - 0.08)
    away = h - np.array([0, 0.72, 1.15])
    down = np.tile([0, -1.0, 0.0], (count, 1))
    for s, part in ((-1, 2), (1, 3)):  # along the arm, towards the paw
        down[pull[:, part] > 0.5] = [s * np.sin(ARM_OUT), -np.cos(ARM_OUT), 0]
    lie = flat_along(np.where(is_head[:, None] > 0.5, away * [1, 1, 1] + [0, -0.25, 0], down), n)
    return v, n, tri, w, c, length, lie, shade(whole, v, n)

def simple(f, lo, hi, step, triangles, weights, base, length=0.0, lie=(0, -1, 0)):
    v, n, tri = skin(f, lo, hi, step, triangles)
    w = np.zeros((len(v), len(JOINTS)))
    for joint, amount in weights.items():
        w[:, JOINTS.index(joint)] = amount
    return [v, n, tri, w, paint(len(v), base), np.full(len(v), length),
            flat_along(np.broadcast_to(np.asarray(lie, float), v.shape), n), shade(f, v, n)]

parts = [make_body()]
for s, joint in ((-1, 'earL'), (1, 'earR')):
    lo, hi = sorted([s * 0.75, s * 1.6])
    piece = simple(ear(s), [lo, 2.0, -0.6], [hi, 3.75, 0.7], 0.03, 2400, {joint: 1}, 'head:dark', 0.095)
    q = ear_local(piece[0], s)
    piece[5] *= 0.55 + 0.45 * smooth(-0.1, -0.7, q[:, 1])
    parts.append(piece)
piece = simple(tail, [-0.3, 0.5, -1.2], [1.3, 2.05, -0.2], 0.03, 2000, {'tail': 1}, 'tail:fur', 0.13)
along = np.linalg.norm(piece[0] - TAIL[-1], axis=-1)
over(piece[4], 'tail:belly', 1 - smooth(0.36, 0.5, along))
piece[6] = flat_along(np.stack([smooth(1.7, 0.8, piece[0][:, 1]) , np.ones(len(along)), 0 * along], -1), piece[1])
parts.append(piece)
parts.append(simple(nose, [-0.3, 2.5, 1.05], [0.3, 3.05, 1.5], 0.014, 1600, {'head': 1}, 'nose'))
parts.append(simple(tongue, [-0.3, 1.9, 0.4], [0.3, 2.6, 1.4], 0.016, 700, {'jaw': 1}, 'tongue'))

# ---- write the .glb ---------------------------------------------------------
cat = lambda i: np.concatenate([part[i] for part in parts])
offsets = np.cumsum([0] + [len(part[0]) for part in parts[:-1]])
index = np.concatenate([part[2] + o for part, o in zip(parts, offsets)]).astype(np.uint16 if offsets[-1] < 60000 else np.uint32)
position, normal, weight = cat(0).astype(np.float32), cat(1), cat(3)
order = np.argsort(-weight, 1)[:, :4]
top = np.take_along_axis(weight, order, 1)
top /= top.sum(1, keepdims=True)
byte = np.round(top * 255).astype(int)
byte[:, 0] += 255 - byte.sum(1)
order = np.where(byte > 0, order, 0)
colour = np.stack([np.concatenate([part[4][k] for part in parts]) for k in ('a', 'b')] +
                  [np.round(np.concatenate([part[4]['mix'] for part in parts]) * 255), np.round(cat(7) * 255)], -1)
signed = lambda a: np.concatenate([np.round(np.clip(a, -1, 1) * 127), np.zeros((len(a), 1))], -1).astype(np.int8)
lie = cat(6)
hair = np.concatenate([np.round(np.clip(lie, -1, 1) * 127), np.round(cat(5)[:, None] / 0.2 * 127)], -1).astype(np.int8)

blob, views, accessors = b'', [], []
def store(data, kind, component, target=None, normalized=False, bounds=False):
    global blob
    raw = np.ascontiguousarray(data).tobytes()
    view = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(raw)}
    if target: view['target'] = target
    views.append(view)
    blob += raw + b'\0' * (-len(raw) % 4)
    a = {'bufferView': len(views) - 1, 'componentType': component, 'count': len(data), 'type': kind}
    if normalized: a['normalized'] = True
    if bounds: a['min'], a['max'] = data.min(0).tolist(), data.max(0).tolist()
    accessors.append(a)
    return len(accessors) - 1

def normal_view():  # glTF wants 4-byte steps for a 3-byte normal
    i = store(signed(normal), 'VEC3', 5120, 34962, True)
    views[-1]['byteStride'] = 4
    return i

attributes = {
    'POSITION': store(position, 'VEC3', 5126, 34962, bounds=True),
    'NORMAL': normal_view(),
    'JOINTS_0': store(order.astype(np.uint8), 'VEC4', 5121, 34962),
    'WEIGHTS_0': store(byte.astype(np.uint8), 'VEC4', 5121, 34962, True),
    '_COLOURS': store(colour.astype(np.uint8), 'VEC4', 5121, 34962),  # region, region, mix, shade
    '_HAIR': store(hair, 'VEC4', 5120, 34962, True),  # the way it lies, and its length
}
indices = store(index.reshape(-1), 'SCALAR', 5123 if index.dtype == np.uint16 else 5125, 34963)
at = {'root': [0, 0, 0], 'torso': [0, 0, 0], 'head': HEAD_AT, 'jaw': HEAD_AT + JAW_AT * HEAD_SCALE,
      'armL': [-ARM_X, ARM_Y, ARM_Z], 'armR': [ARM_X, ARM_Y, ARM_Z], 'tail': [0, 0.75, -0.65],
      'earL': HEAD_AT + EAR_AT * [-1, 1, 1] * HEAD_SCALE, 'earR': HEAD_AT + EAR_AT * HEAD_SCALE}
nodes = [{'name': name, 'translation': [round(float(x), 5) for x in at[name]]} for name in JOINTS]
inverse = []
for name in JOINTS:
    matrix = np.eye(4, dtype=np.float32)
    matrix[3, :3] = -np.asarray(at[name], float)
    inverse.append(matrix.reshape(-1))
inverse_id = store(np.array(inverse, np.float32), 'MAT4', 5126)
nodes.append({'name': 'biscuit', 'mesh': 0, 'skin': 0})
document = {
    'asset': {'version': '2.0', 'generator': 'talking-pets tools/build_biscuit.py'},
    'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes,
    'meshes': [{'name': 'biscuit', 'primitives': [{'attributes': attributes, 'indices': indices}]}],
    'skins': [{'joints': list(range(len(JOINTS))), 'inverseBindMatrices': inverse_id}],
    'extras': {'regions': REGIONS, 'armOut': ARM_OUT, 'jawOpen': JAW_OPEN},
    'buffers': [{'byteLength': len(blob)}], 'bufferViews': views, 'accessors': accessors,
}
text = json.dumps(document, separators=(',', ':')).encode()
text += b' ' * (-len(text) % 4)
out = Path(__file__).resolve().parent.parent / 'models' / 'biscuit.glb'
out.write_bytes(struct.pack('<III', 0x46546C67, 2, 28 + len(text) + len(blob)) +
                struct.pack('<II', len(text), 0x4E4F534A) + text + struct.pack('<II', len(blob), 0x004E4942) + blob)
print(f'{out.name}: {len(position)} points, {len(index)} triangles, {out.stat().st_size // 1024} KB')
