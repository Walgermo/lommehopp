"""Build Hytta's vedkurv, painted bookcase and flowering clivia.
blender --background --factory-startup -t 2 --python tools/hytta/decor.py
"""
from math import cos, pi, sin, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector as V

bpy.ops.wm.read_factory_settings(use_empty=True)
target = Path(__file__).resolve().parents[2] / 'public/hytta/decor.glb'
rng = Random(1224)
X, Y, Z = (V(v) for v in ((1, 0, 0), (0, 1, 0), (0, 0, 1)))
verts, faces, colors, smooth = [], [], [], []
finish = bpy.data.materials.new('Painted')
if bpy.app.version < (5, 0, 0):
    finish.use_nodes = True
tree = finish.node_tree
paint = tree.nodes.new('ShaderNodeVertexColor')
paint.layer_name = 'Color'
tree.links.new(paint.outputs['Color'], tree.nodes['Principled BSDF'].inputs['Base Color'])


glaze = finish.copy()
glaze.name = 'Glazed stoneware'
glaze.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.23
soil = finish.copy()
soil.name = 'Potting soil'
soil.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.93


def part(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    attr = mesh.color_attributes.new(name='Color', type='BYTE_COLOR', domain='POINT')
    for c, col in zip(attr.data, colors):
        c.color_srgb = (*[v / 255 for v in bytes.fromhex(col)], 1)
    for poly, flag in zip(mesh.polygons, smooth):
        poly.use_smooth = flag
    material = {'plant__pot': glaze, 'plant__saucer': glaze, 'plant__soil': soil}.get(name, finish)
    mesh.materials.append(material)
    mesh.update()
    bpy.context.collection.objects.link(bpy.data.objects.new(name, mesh))
    for seq in verts, faces, colors, smooth:
        seq.clear()


def point(pos, col):
    verts.append(tuple(pos))
    colors.append(col)
    return len(verts) - 1


def face(ids, rounded=False):
    faces.append(tuple(ids))
    smooth.append(rounded)


def bridge(a, b, rounded=True):
    for j in range(len(a)):
        face((a[j - 1], a[j], b[j], b[j - 1]), rounded)


def loft(rings, rounded=True, loop=False):
    for a, b in zip(rings, rings[1:]):
        bridge(a, b, rounded)
    if loop:
        bridge(rings[-1], rings[0], rounded)
    else:
        face(reversed(rings[0]))
        face(rings[-1])


def turn(pos, profile, n=16, u=X, v=Y):
    dirs = [cos(tau * i / n) * u + sin(tau * i / n) * v for i in range(n)]
    loft([[point(V(pos) + h * u.cross(v) + r * d, c) for d in dirs] for h, r, c in profile])


def tube(path, radius, col, n=6, loop=False, stretch=1):
    rings = []
    for i, p in enumerate(path):
        a = path[i - 1] if i or loop else p
        b = path[(i + 1) % len(path)] if i + 1 < len(path) or loop else p
        t = (b - a).normalized()
        if not i:
            u = Z if abs(t.z) < 0.8 else X
        v = t.cross(u).normalized()
        u = v.cross(t)
        rings.append(
            [
                point(p + radius * (stretch * cos(tau * j / n) * u + sin(tau * j / n) * v), col)
                for j in range(n)
            ]
        )
    loft(rings, loop=loop)


gold, straw, ivory = 'eaa547', 'edc07a', 'ffebbc'
teal, pine, blue = '296963', '133834', '254960'
red, dark, oak = 'b62c21', '48221b', '874324'


def firewood(i, x, y, z):
    # Logs sit end-on. Uneven outlines, dark bark and eccentric growth rings.
    birch = i % 3 == 0 or i == 11
    bark = ('e8d4af', 'b29875', 'eee1bb', '665039') if birch else (dark, '71341d', 'aa6037', '673019')
    axis = V((rng.uniform(-0.12, 0.12), 1, rng.uniform(-0.12, 0.12))).normalized()
    u = axis.cross(Z).normalized()
    n = 11
    dirs = [rng.uniform(0.87, 1.08) * (cos(j * tau / n) * u - sin(j * tau / n) * Z) for j in range(n)]
    radius = rng.uniform(0.076, 0.084)
    length = min(0.255, (0.17 + z * 0.31) * (1 - (x / (0.32 + z * 0.31)) ** 2) ** 0.5 - 0.053)
    seed = [rng.choice(bark) for _ in dirs]
    rings = []
    for h, r, color in (
        (-0.255, 0.09, oak),
        (-0.255, 0.38, straw),
        (-0.255, 0.43, 'a55929'),
        (-0.255, 0.49, straw),
        (-0.255, 0.72, ivory),
        (-0.255, 0.75, 'c28347'),
        (-0.255, 0.91, straw),
        (-0.249, 1, None),
        (0, 1, None),
        (0.23, 1, None),
        (0.235, 0.90, straw),
    ):
        center = V((x, y, z)) + (h * length / 0.255) * axis + (1 - r) * 0.009 * Z
        rings.append([point(center + r * radius * d, color or seed[j]) for j, d in enumerate(dirs)])
    loft(rings)
    if z > 0.29:
        for _ in range(24):
            j = rng.randrange(n)
            p = V((x, y, z)) + axis * rng.uniform(-0.8, 0.8) * length
            left, right = (p + radius * 1.012 * dirs[k] for k in (j - 1, j))
            mark = rng.choice((dark, '382318', '705338') if birch else ('4d251a', '542719', 'af693c'))
            face(
                (
                    point(left, mark),
                    point(right, mark),
                    point(right + 0.009 * axis, mark),
                    point(left + 0.003 * axis, mark),
                )
            )
    part(f'basket__log{i}')


def basket():
    # Steam-bent ash splints. Offset the plait one stake on every course.
    def oval(t, z, offset=0):
        r = 0.303 + 0.30 * z + offset
        return V((r * cos(t), (0.742 * r + 0.25 * offset) * sin(t), z))

    loft(
        [
            [point(oval(tau * j / 36, z), c) for j in range(36)]
            for z, c in ((0, dark), (0.026, oak), (0.04, '5c301d'))
        ]
    )
    for i in range(26):
        tube([oval(tau * i / 26, z) for z in (0.02, 0.43)], 0.009, 'b87439', 6)
    part('basket__stakes')
    for row in range(10):
        z = 0.05 + row * 0.038
        path = [oval(t, z, 0.015 * cos(13 * t + row * pi)) for t in (tau * i / 78 for i in range(78))]
        tube(path, 0.007, rng.choice(('d69549', 'eca95b', 'cc803d', 'f3bf75')), 6, True, 2.65)
        if row % 2:
            part(f'basket__willow{row}')
    for z in (0.025, 0.426):
        for side in (-1, 1):
            path = [
                oval(t, z + 0.008 * sin(18 * t + side * pi / 2), 0.008 * cos(18 * t + side * pi / 2))
                for t in (tau * i / 108 for i in range(108))
            ]
            tube(path, 0.011, 'c6803d' if side < 0 else straw, 6, True)
        part('basket__rim' + str(int(z * 1000)))
    for side in (-1, 1):
        tube(
            [
                V((0.005 * side, 0.317 * cos(t), 0.40 + 0.38 * sin(t)))
                for t in (i * pi / 30 for i in range(31))
            ],
            0.015,
            'b46027',
            7,
        )
    tube(
        [
            V((0, 0.317 * cos(t), 0.40 + 0.38 * sin(t)))
            for t in (pi / 2 + 0.035 * i for i in range(-8, 9))
        ],
        0.024,
        dark,
        9,
    )
    for s in (-1, 1):
        for d in (0.066, 0.078):
            y = d * s
            turn(
                (0, y, 0.78 - 0.19 * (d / 0.317) ** 2),
                [(-0.004, 0.026, gold), (0.004, 0.026, straw)],
                10,
                X,
                -Z,
            )
    part('basket__handle')
    i = 0
    for z, cols in (
        (0.139, (-0.155, 0, 0.155)),
        (0.28, (-0.234, -0.078, 0.078, 0.234)),
        (0.416, (-0.155, 0, 0.155)),
        (0.55, (-0.079, 0.079)),
    ):
        for x in cols:
            firewood(i, x, rng.uniform(-0.014, 0.014), z)
            i += 1


def board(pos, size, col, bevel=0.006):
    w, d, h = (v / 2 for v in size)
    b = bevel
    rings = []
    for z, trim in ((-h, b), (-h + b, 0), (h - b, 0), (h, b)) if b else ((-h, 0), (h, 0)):
        rings.append(
            [
                point(V(pos) + V((sx * (w - trim), sy * (d - trim), z)), col)
                for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))
            ]
        )
    loft(rings, False)


def motif(x, y, z, w, h, c):
    face([point((x + w * dx, y, z + h * dz), c) for dx, dz in ((-1, 0), (0, -1), (1, 0), (0, 1))])


def rose(x, y, z, scale):
    for i in range(8):
        t = tau * i / 8
        p = X * cos(t) + Z * sin(t)
        q = Z * cos(t) - X * sin(t)
        c = ivory if i % 2 else red
        face(
            [
                point(V((x, y, z)) + scale * (a * p + b * q), c)
                for a, b in ((0.18, 0), (0.60, -0.16), (0.97, 0), (0.60, 0.16))
            ]
        )
    motif(x, y, z, scale * 0.19, scale * 0.19, gold)


def volumes(x1, x2, z, lean=0):
    # Cloth bindings with a rounded spine, gilt rules, labels and exposed page block.
    count = round((x2 - x1) / 0.085)
    widths = [rng.uniform(0.061, 0.116) for _ in range(count)]
    x = x1
    for i, width in enumerate(widths):
        w = width * (x2 - x1) / sum(widths)
        h = rng.uniform(0.245, 0.347)
        col = rng.choice((red, blue, teal, '863126', '437763', 'bf7923', '3d3550', '38506a', '822238'))
        y = rng.uniform(-0.19, -0.145)
        if i == count - 1 and lean:
            x += 0.008
        theta = lean if i == count - 1 else 0
        u = X * cos(theta) - Z * sin(theta)
        v = X * sin(theta) + Z * cos(theta)
        p = V((x + w * 0.5, y, z + w * 0.5 * sin(theta)))

        def local(dx, dy, dz):
            return p + dx * w * u + dy * Y + dz * h * v

        loft(
            [
                [
                    point(local(dx, dy, dz), col)
                    for dx, dy in (
                        (-0.48, 0),
                        (-0.31, -0.008),
                        (0.31, -0.008),
                        (0.48, 0),
                        (0.48, 0.244),
                        (-0.48, 0.244),
                    )
                ]
                for dz in (0, 1)
            ],
            False,
        )
        for dz in (0.13, 0.19, 0.865):
            face(
                [
                    point(local(dx, -0.009, dz + j), gold)
                    for dx, j in ((-0.32, 0), (0.32, 0), (0.32, 0.023), (-0.32, 0.023))
                ]
            )
        face(
            [
                point(local(dx, dy, 1.003), ivory)
                for dx, dy in ((-0.36, 0.01), (0.36, 0.01), (0.36, 0.24), (-0.36, 0.24))
            ]
        )
        for side in (-1, 1):
            face(
                [
                    point(local(side * 0.485, dy, dz), straw)
                    for dy, dz in ((0.008, 0.025), (0.241, 0.025), (0.241, 0.975), (0.008, 0.975))[::side]
                ]
            )
        if i % 3:
            face(
                [
                    point(local(dx, -0.009, dz), pine if i % 2 else dark)
                    for dx, dz in ((-0.34, 0.55), (0.34, 0.55), (0.34, 0.79), (-0.34, 0.79))
                ]
            )
            for j in (0.61, 0.67, 0.73):
                face(
                    [
                        point(local(dx, -0.010, dz + j), straw)
                        for dx, dz in ((-0.21, 0), (0.21, 0), (0.21, 0.014), (-0.21, 0.014))
                    ]
                )
        else:
            motif(*tuple(local(0, -0.009, 0.66)), w * 0.23, h * 0.095, gold)
        x += w
        if i % 2 or i == count - 1:
            part(f'bookcase__books{int(z*100)}_{int(x*100)+100}')


def pile(x, z):
    for i, col in enumerate((pine, red, blue, 'a75c24')):
        w = 0.34 - i * 0.018
        cx = x + rng.uniform(-0.03, 0.03)
        cy = rng.uniform(-0.06, -0.023)
        board((cx, cy, z + 0.032), (w - 0.018, 0.238, 0.05), ivory, 0)
        for h in (0.005, 0.059):
            board((cx, cy, z + h), (w, 0.25, 0.010), col, 0)
        board((cx - w / 2, cy, z + 0.032), (0.018, 0.25, 0.064), col, 0)
        part(f'bookcase__stack{round(100*z)}')
        z += 0.064


def portrait():
    # Miniature snowy fjord painting, propped against the back of the shelf.
    x, z = -0.035, 1.58
    board((x, -0.06, z), (0.46, 0.036, 0.30), dark)
    for s in (-1, 1):
        board((x, -0.091, z + s * 0.135), (0.46, 0.028, 0.03), gold)
        board((x + s * 0.215, -0.091, z), (0.03, 0.028, 0.27), gold)
    board((x, -0.08, z), (0.41, 0.009, 0.25), '7eabb7', 0)

    def patch(points, y, col):
        face([point((x + u, -0.085 - y, z + v), col) for u, v in points])

    patch(
        [(0.103 + 0.042 * cos(tau * i / 16), 0.056 + 0.042 * sin(tau * i / 16)) for i in range(16)],
        0.001,
        'ffda83',
    )
    for i, (a, b, c) in enumerate(((-0.20, -0.085, 0.065), (-0.10, 0.06, 0.20), (-0.19, -0.02, 0.20))):
        h = (0.103, 0.06, 0.035)[i]
        patch([(a, -0.055), (c, -0.055), (b, h)], 0.002 + i * 0.002, ('385267', '536a7a', '284658')[i])
        patch(
            [
                ((a + b) * 0.5, (h - 0.055) * 0.5),
                (b - 0.015, h - 0.043),
                (b + 0.018, h - 0.062),
                ((b + c) * 0.5, (h - 0.055) * 0.5),
                (b, h),
            ],
            0.003 + i * 0.002,
            ivory,
        )
    patch([(-0.20, -0.12), (0.20, -0.12), (0.20, -0.049), (-0.20, -0.049)], 0.009, '447c8d')
    for i in range(5):
        a = -0.18 + i * 0.03
        patch([(a - 0.025, -0.11), (a + 0.025, -0.11), (a, 0.003 - 0.018 * i)], 0.010 + 0.001 * i, pine)
    part('bookcase__fjord')


def bookcase():
    for s in (-1, 1):
        for back in (-1, 1):
            turn(
                (s * 0.72, back * 0.143, 0),
                [
                    (0, 0.065, dark),
                    (0.023, 0.069, oak),
                    (0.065, 0.05, dark),
                    (0.093, 0.067, oak),
                    (0.12, 0.061, oak),
                ],
                12,
            )
        board((s * 0.75, 0, 1.178), (0.076, 0.403, 2.13), oak)
        board((s * 0.75, -0.201, 1.18), (0.088, 0.032, 2.105), teal)
        for dx in (-0.030, 0.030):
            board((s * 0.75 + dx, -0.218, 1.18), (0.008, 0.005, 2.02), gold, 0)
        for z in (0.205, 0.57, 1.365, 2.135):
            board((s * 0.75, -0.21, z), (0.107, 0.036, 0.084), pine)
            motif(s * 0.75, -0.230, z, 0.03, 0.03, gold)
        part(f'bookcase__post{s}')
    for j in range(9):
        board(
            ((j - 4) * 0.158, 0.178, 1.18), (0.157, 0.034, 2.09), rng.choice((dark, '602a1b', '54231b'))
        )
        if j % 3 == 2:
            part(f'bookcase__panel{j}')
    for h, w, d, t, c in (
        (0.13, 1.64, 0.45, 0.065, oak),
        (0.175, 1.59, 0.425, 0.03, dark),
        (2.23, 1.615, 0.421, 0.075, pine),
        (2.28, 1.654, 0.45, 0.038, gold),
        (2.308, 1.67, 0.46, 0.028, dark),
        (2.342, 1.70, 0.48, 0.036, oak),
    ):
        board((0, 0, h), (w, d, t), c)
        if h == 0.175:
            part('bookcase__base')
    for j in range(-9, 10):
        motif(j * 0.081, -0.212, 2.23, 0.024, 0.023, ivory if j % 2 else gold)
    part('bookcase__crown')
    for s in (-1, 1):
        x = s * 0.353
        board((x, -0.15, 0.37), (0.695, 0.058, 0.37), teal)
        board((x, -0.185, 0.37), (0.608, 0.019, 0.289), gold)
        board((x, -0.194, 0.37), (0.585, 0.019, 0.27), pine)
        rose(x, -0.206, 0.37, 0.125)
        for j in (-1, 1):
            rose(x + j * 0.179, -0.206, 0.37, 0.052)
        turn(
            (s * 0.072, -0.204, 0.37),
            [(0, 0.022, dark), (0.025, 0.014, oak), (0.033, 0.036, gold), (0.054, 0.026, straw)],
            10,
            X,
            Z,
        )
        part(f'bookcase__door{s}')
    for j in range(4):
        z = 0.61 + 0.41 * j
        board((0, -0.02, z - 0.027), (1.432, 0.369, 0.054), oak)
        board((0, -0.206, z - 0.031), (1.433, 0.009, 0.012), 'cf8747', 0)
        part(f'bookcase__shelf{j}')
    volumes(-0.70, 0.18, 0.61, 0.26)
    pile(0.485, 0.61)
    pile(-0.49, 1.02)
    volumes(-0.245, 0.695, 1.02)
    volumes(-0.70, -0.31, 1.43)
    portrait()
    volumes(0.236, 0.697, 1.43)
    volumes(-0.70, 0.415, 1.84, 0.29)
    turn(
        (0.59, -0.062, 1.84),
        [
            (0, 0.079, dark),
            (0.021, 0.09, gold),
            (0.051, 0.041, oak),
            (0.084, 0.060, gold),
            (0.144, 0.026, gold),
            (0.16, 0.075, straw),
            (0.172, 0.078, gold),
            (0.19, 0.04, oak),
        ],
    )
    turn((0.59, -0.062, 1.84), [(0.18, 0.032, red), (0.31, 0.033, 'de4931'), (0.317, 0.03, red)], 12)
    turn((0.59, -0.062, 1.84), [(0.315, 0.004, dark), (0.334, 0.004, dark)], 6)
    part('bookcase__candle')


def leaf(index):
    t = index * 2.40
    reach = 0.50 - 0.010 * index + rng.uniform(-0.037, 0.036)
    height = 0.25 + 0.015 * index + rng.uniform(-0.07, 0.06)
    drop = (0.28 - 0.009 * index) * rng.uniform(0.78, 1.24)
    width = rng.uniform(0.036, 0.066)
    shade, light = rng.choice((('164736', '61a842'), ('164c36', '86bb48'), ('155347', '5ba65b')))
    rings = []
    for i in range(10):
        f = i / 9
        u = cos(t + 0.22 * f) * X + sin(t + 0.22 * f) * Y
        v = Z.cross(u)
        mid = u * (reach * (0.13 + 0.87 * f**1.47)) + Z * (
            0.345 + height * sin(1.72 * f) - drop * f**4
        )
        w = width * (0.28 + 0.82 * sin(pi * f * 0.83)) if i < 9 else 0.002
        across = v * w + Z * w * 0.39 * sin(t + 5 * f)
        # Fold follows the arch, so even hanging blade tips catch the light.
        up = (
            0.87 * reach * f**0.47 * 1.47 * Z - (1.72 * height * cos(1.72 * f) - 4 * drop * f**3) * u
        ).normalized()
        rings.append(
            [
                point(mid + a * across + b * w * up, c if i else pine)
                for a, b, c in (
                    (-1, 0.24, light),
                    (-0.06, 0, shade),
                    (0, 0.07, light),
                    (0.06, 0, shade),
                    (1, 0.24, light),
                    (0, -0.09, shade),
                )
            ][::-1]
        )
    loft(rings)
    if index % 6 == 5:
        part(f'plant__leaves{index}')


def umbel(index, pos):
    # A clivia bears clusters of flared orange trumpets on a single fleshy stalk.
    tube([0.34 * Z, V((pos.x * 0.3, pos.y * 0.3, 0.7)), pos], 0.012, '6c9c35', 8)
    for i in range(12):
        t = i * 2.4
        axis = V((cos(t), sin(t), 1.1 - 0.08 * i)).normalized()
        root = pos + axis * rng.uniform(0.06, 0.093)
        tube([pos, root], 0.004, '93b64c', 5)
        u = axis.cross(Z).normalized()
        v = axis.cross(u)
        rings = []
        for z, r, c in (
            (0, 0.009, 'c94314'),
            (0.045, 0.018, 'e85413'),
            (0.073, 0.042, 'fd7624'),
            (0.070, 0.039, 'ffa338'),
            (0.037, 0.013, 'ffce39'),
        ):
            ring = []
            for k in range(12):
                d = u * cos(k * tau / 12) + v * sin(k * tau / 12)
                lobe = k % 2 and z >= 0.07
                ring.append(point(root + axis * (z - 0.013 * lobe) + r * (1 - 0.28 * lobe) * d, c))
            rings.append(ring)
        loft(rings)
        turn(root, [(0.041, 0.005, 'fff078'), (0.078, 0.004, 'ffdd57')], 5, u, v)
    part(f'plant__umbel{index}')


def plant():
    turn(
        (0, 0, 0),
        [(0, 0.17, pine), (0.018, 0.196, blue), (0.028, 0.197, ivory), (0.046, 0.179, blue)],
        32,
    )
    part('plant__saucer')
    turn(
        (0, 0, 0),
        [
            (0.034, 0.154, pine),
            (0.07, 0.182, blue),
            (0.087, 0.189, ivory),
            (0.108, 0.194, teal),
            (0.126, 0.196, ivory),
            (0.133, 0.198, blue),
            (0.28, 0.22, blue),
            (0.29, 0.222, ivory),
            (0.308, 0.224, teal),
            (0.319, 0.226, ivory),
            (0.327, 0.228, blue),
            (0.338, 0.242, teal),
            (0.374, 0.242, blue),
            (0.383, 0.236, ivory),
            (0.383, 0.215, ivory),
            (0.337, 0.212, blue),
        ],
        48,
    )
    # Repeat a painted eight-petal border around the tapered vessel.
    for i in range(10):
        for j in range(8):
            t = tau * j / 8
            poly = []
            for x, y in ((0.11, 0), (0.58, -0.18), (1, 0), (0.58, 0.18)):
                a = i * tau / 10 + 0.30 * (x * cos(t) - y * sin(t))
                z = 0.207 + 0.063 * (x * sin(t) + y * cos(t))
                r = 0.205 + 0.15 * (z - 0.133)
                poly.append(point((r * cos(a), r * sin(a), z), ivory if j % 2 else gold))
            face(poly)
    part('plant__pot')
    turn((0, 0, 0), [(0.33, 0.21, '241618'), (0.357, 0.216, '46211c'), (0.372, 0.102, '281318')], 24)
    part('plant__soil')
    for i in range(24):
        leaf(i)
    umbel(1, V((-0.105, 0.04, 1.05)))
    umbel(2, V((0.145, -0.03, 0.872)))


basket()
bookcase()
plant()
target.parent.mkdir(parents=True, exist_ok=True)
for kind in ('basket', 'bookcase', 'plant'):
    meshes = [o.data for o in bpy.context.scene.objects if o.name.startswith(kind + '__')]
    coords = [v.co for m in meshes for v in m.vertices]
    print(
        kind,
        len(meshes),
        sum(len(m.loop_triangles) for m in meshes),
        [(min(v[k] for v in coords), max(v[k] for v in coords)) for k in range(3)],
    )
bpy.ops.export_scene.gltf(
    filepath=str(target),
    export_format='GLB',
    export_vertex_color='ACTIVE',
    export_animations=False,
    export_yup=True,
)
