"""Rebuild the Hytta wood rack, storm lamp and hanging bell.
blender --background --factory-startup -t 2 --python tools/hytta/hearth.py
"""
from math import cos, pi, sin, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
target = Path(__file__).resolve().parents[2] / 'public' / 'hytta' / 'hearth.glb'
rng = Random(4638)
X, Y, Z = (Vector(v) for v in ((1, 0, 0), (0, 1, 0), (0, 0, 1)))
brass, gold, shine, shade = 'ab5627', 'eda744', 'ffe399', '713921'
iron, steel = '302a30', '615661'
red, scarlet, wine = 'b12820', 'e34026', '661921'
pine, teal = '143734', '29685d'
materials = {}


def part(name, finish='metal'):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    attr = mesh.color_attributes.new(name='Color', type='BYTE_COLOR', domain='POINT')
    for c, rgb in zip(attr.data, colors):
        c.color_srgb = (*rgb, 1)
    for poly, smooth in zip(mesh.polygons, smoothing):
        poly.use_smooth = smooth
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if finish not in materials:
        mat = bpy.data.materials.new('hearth_' + finish)
        if bpy.app.version < (5, 0, 0):
            mat.use_nodes = True
        graph = mat.node_tree
        shader = graph.nodes.get('Principled BSDF')
        color = graph.nodes.new('ShaderNodeVertexColor')
        color.layer_name = 'Color'
        graph.links.new(color.outputs['Color'], shader.inputs['Base Color'])
        shader.inputs['Metallic'].default_value = 0.52 if finish == 'metal' else 0
        shader.inputs['Roughness'].default_value = 0.32 if finish == 'metal' else 0.75
        if finish == 'glow':
            graph.links.new(color.outputs['Color'], shader.inputs['Emission Color'])
            shader.inputs['Emission Strength'].default_value = 1.45
        materials[finish] = mat
    mesh.materials.append(materials[finish])
    vertices.clear()
    colors.clear()
    faces.clear()
    smoothing.clear()


vertices, colors, faces, smoothing = [], [], [], []


def vertex(pos, col):
    vertices.append(tuple(pos))
    colors.append(tuple(c / 255 for c in bytes.fromhex(col)))
    return len(vertices) - 1


def face(indices, smooth=False):
    faces.append(tuple(indices))
    smoothing.append(smooth)


def bridge(a, b, smooth=True):
    for i in range(len(a)):
        face((a[i - 1], a[i], b[i], b[i - 1]), smooth)


def turn(profile, n=32, origin=(0, 0, 0), u=X, v=Y, aspect=1, power=1, caps=True):
    """Surface of revolution, allowing flattened rounded-rectangle sections."""

    def curve(t):
        return (1 if t > 0 else -1) * abs(t) ** power

    axis = u.cross(v)
    dirs = [curve(cos(i * tau / n)) * u + curve(sin(i * tau / n)) * aspect * v for i in range(n)]
    prev = None
    for h, r, color in profile:
        center = Vector(origin) + h * axis
        ring = [vertex(center + r * d, color) for d in dirs]
        if prev is not None:
            bridge(prev, ring)
        elif caps:
            face(reversed(ring))
        prev = ring
    if caps:
        face(ring)


def ball(center, r, color, n=10, depth=1):
    turn(
        [(sin(t) * r * depth, cos(t) * r, color) for t in (-1.38, -0.85, -0.32, 0.32, 0.85, 1.38)],
        n,
        center,
    )


def wire(points, r, color, n=8, loop=False):
    path = [Vector(p) for p in points]
    prev = None
    for i, pt in enumerate(path):
        a = path[i - 1] if loop or i else pt
        b = path[(i + 1) % len(path)] if loop or i + 1 < len(path) else pt
        t = ((pt - a).normalized() + (b - pt).normalized()).normalized()
        if not i:
            u = t.orthogonal().normalized()
        v = t.cross(u).normalized()
        u = v.cross(t)
        ring = [vertex(pt + r * (cos(tau * j / n) * u + sin(tau * j / n) * v), color) for j in range(n)]
        if prev is not None:
            bridge(prev, ring)
        else:
            first = ring
        prev = ring
    if loop:
        bridge(prev, first)
    else:
        face(reversed(first))
        face(prev)


def board(center, size, col, edge=0.006, u=X, v=Y):
    x, y, z = (s / 2 for s in size)
    axis = u.cross(v)
    b = edge
    prev = None
    for h, trim in ((-z, 0.85 * b), (-z + b, 0), (z - b, 0), (z, 0.85 * b)):
        ring = []
        for sx, sy in ((1, -1), (1, 1), (-1, 1), (-1, -1)):
            corners = ((x - b, y - trim), (x - trim, y - b))
            for dx, dy in corners[:: (-sx * sy)]:
                ring.append(vertex(Vector(center) + sx * dx * u + sy * dy * v + h * axis, col))
        if prev is not None:
            bridge(prev, ring, False)
        else:
            face(reversed(ring))
        prev = ring
    face(ring)


def rack():
    # Spruce frame with paired strap irons, enamelled feet and turned finials.
    for side in (-1, 1):
        for end in (-1, 1):
            x, y = 0.83 * side, 0.262 * end
            board((x, y, 0.558), (0.095, 0.095, 1.10), '8b4825')
            board((x, y, 0.083), (0.13, 0.13, 0.166), pine)
            for z in (0.15, 0.954, 1.086):
                board((x, y, z), (0.113, 0.113, 0.029), brass)
            board((x, y, 1.02), (0.109, 0.109, 0.103), teal)
            ball((x, y, 1.126), 0.058, gold, depth=0.81)
            for z in (0.077, 1.013):
                ball((x, y + 0.054 * end, z), 0.023, gold, 8)
        for z in (0.09, 0.495, 0.945):
            board((side * 0.83, 0, z), (0.072, 0.54, 0.08), '67301d')
        part('logpile__end' + str(side), 'wood')
    for y in (-0.252, 0.252):
        board((0, y, 0.098), (1.63, 0.113, 0.11), '984522')
        board((0, y * 1.205, 0.095), (1.61, 0.023, 0.051), teal)
        for x in (-0.675, -0.625, 0.625, 0.675):
            ball((x, y * 1.25, 0.094), 0.015, gold, 8)
    part('logpile__cradle', 'wood')


def log(number, x, z):
    # One irregular silhouette per round. The rings drift off centre as
    # the cut approaches the pith. Bright peeled bark alternates with pine.
    light = rng.random() < 0.27
    bark = (
        ('c1a989', 'f2e3c3', '99866e')
        if light
        else rng.choice(
            (
                ('522817', '834525', '361e17'),
                ('663321', 'ab5a2d', '402019'),
                ('39241c', '725238', '231817'),
            )
        )
    )
    heart, ring = rng.choice((('efaf64', 'c47c40'), ('f3c689', 'cf9553'), ('df9650', 'b86832')))
    r = rng.uniform(0.124, 0.132)
    angle = rng.uniform(0, tau)
    outline = [
        (cos(a) * rr, sin(a) * rr)
        for a, rr in ((angle + i * tau / 12, r * rng.uniform(0.943, 1.05)) for i in range(12))
    ]
    back, front = rng.uniform(0.301, 0.372), -rng.uniform(0.294, 0.374)
    dx, dz = rng.uniform(-0.021, 0.021), rng.uniform(-0.015, 0.015)
    prev = None
    sections = (
        (back, 0.49, ring),
        (back, 0.77, heart),
        (back, 0.9, heart),
        (back - 0.007, 1, None),
        (front + 0.008, 1, None),
        (front, 0.926, bark[0]),
        (front, 0.884, heart),
        (front, 0.72, heart),
        (front, 0.68, ring),
        (front, 0.6, heart),
        (front, 0.41, heart),
        (front, 0.375, ring),
        (front, 0.28, heart),
        (front, 0.105, ring),
    )
    strips = rng.choices(bark, k=len(outline))
    for y, factor, col in sections:
        row = [
            vertex(
                (x + px * factor + dx * (1 - factor), y, z + pz * factor + dz * (1 - factor)),
                col or strips[i],
            )
            for i, (px, pz) in enumerate(outline)
        ]
        if prev is not None:
            bridge(prev, row, False)
        else:
            face(reversed(row))
        prev = row
    face(row)
    # Narrow checking and broken bark at different angles.
    for _ in range(rng.choice((1, 1, 2))):
        a = rng.random() * tau
        u, v = cos(a) * X + sin(a) * Z, -sin(a) * X + cos(a) * Z
        c = Vector((x, front - 0.0007, z))
        tip = c + rng.uniform(0.015, 0.074) * u
        face([vertex(p, '8b4d30') for p in (tip, c + 0.113 * u - 0.004 * v, c + 0.112 * u + 0.004 * v)])
    for _ in range(7):
        i = rng.randrange(12)
        a, b = (Vector((x + 1.007 * px, 0, z + 1.007 * pz)) for px, pz in (outline[i - 1], outline[i]))
        m, y = rng.uniform(0.13, 0.7), rng.uniform(-0.245, 0.245)
        w, h = (0.2, 0.014) if light else (0.09, 0.04)
        col = '433732' if light else rng.choice(bark)
        face(
            [
                vertex(a.lerp(b, f) + d * Y, col)
                for f, d in ((m - w, y), (m, y + h), (m + w, y), (m + 0.02, y - h))
            ]
        )
    part(f'logpile__round{number:02}', 'wood')


rack()
serial = 0
for row, count in enumerate((6, 5, 6, 5, 4)):
    for i in range(count):
        serial += 1
        log(
            serial,
            (i - (count - 1) / 2) * 0.258 + rng.uniform(-0.005, 0.005),
            0.277 + row * 0.224 + rng.uniform(-0.006, 0.006),
        )


def rose(scale, side, color):
    center = Vector((0, 0, 0))
    for i in range(8):
        a = i * tau / 8
        u = (cos(a) * X + sin(a) * Z) * scale
        v = (-sin(a) * X + cos(a) * Z) * scale * side
        border = [
            center + 0.077 * u,
            center + 0.555 * u - 0.178 * v,
            center + u,
            center + 0.555 * u + 0.178 * v,
        ]
        peak = vertex(center + 0.55 * u - side * 0.085 * scale * Y, shine)
        ring = [vertex(point, color) for point in border]
        for j in range(4):
            face((ring[j - 1], ring[j], peak))
        ball(center + 0.71 * u + 0.294 * v, 0.053 * scale, gold, 6)


def lamp():
    # Rolled edges and red enamel on a spun tank.
    turn(
        [
            (0, 0.122, wine),
            (0.002, 0.135, red),
            (0.008, 0.143, scarlet),
            (0.014, 0.144, red),
            (0.018, 0.14, wine),
            (0.019, 0.134, brass),
            (0.024, 0.134, gold),
            (0.026, 0.132, wine),
            (0.066, 0.118, red),
            (0.084, 0.108, scarlet),
            (0.096, 0.08, red),
            (0.099, 0.068, wine),
            (0.104, 0.066, brass),
            (0.108, 0.068, gold),
            (0.111, 0.066, shade),
            (0.112, 0.059, brass),
            (0.126, 0.054, gold),
            (0.131, 0.049, iron),
        ]
    )
    turn(
        [
            (0.12, 0.059, iron),
            (0.124, 0.083, steel),
            (0.129, 0.087, iron),
            (0.14, 0.088, brass),
            (0.144, 0.087, shine),
            (0.146, 0.077, shade),
        ]
    )
    for side in (-1, 1):
        turn(
            [(0, 0.028, shade), (0.003, 0.031, gold), (0.006, 0.028, shine), (0.007, 0.026, wine)],
            20,
            (0, -0.119 * side, 0.056),
            X,
            (0.955 * side * Z + 0.296 * Y),
        )
        start = len(vertices)
        rose(0.021, side, gold)
        for i in range(start, len(vertices)):
            x, y, z = vertices[i]
            vertices[i] = (
                x,
                -0.127 * side + 0.296 * side * z + 0.955 * y,
                0.058 + 0.955 * z - 0.296 * side * y,
            )
    part('lantern__reservoir')

    # Burner and knurled wick adjuster.
    turn(
        [
            (0, 0.019, shade),
            (0.018, 0.021, gold),
            (0.021, 0.022, shade),
            (0.024, 0.026, brass),
            (0.036, 0.026, gold),
            (0.038, 0.023, shine),
        ],
        16,
        (0.07, -0.067, 0.077),
        (0.866 * X - 0.5 * Z),
        (0.25 * X + 0.866 * Y + 0.433 * Z),
    )
    wire([(0, -0.052, 0.117), (0, -0.112, 0.117)], 0.005, iron)
    turn(
        [
            (0.104, 0.01, iron),
            (0.109, 0.016, brass),
            (0.117, 0.016, gold),
            (0.119, 0.009, shade),
            (0.121, 0.005, shine),
        ],
        12,
        (0, 0, 0.117),
        X,
        Z,
    )
    part('lantern__burner')

    turn(
        [
            (0.14, 0.067, 'eb7420'),
            (0.149, 0.081, 'ff9731'),
            (0.168, 0.094, 'ffba48'),
            (0.192, 0.102, 'ffdd74'),
            (0.217, 0.103, 'fff5b2'),
            (0.244, 0.099, 'ffffdd'),
            (0.29, 0.086, 'fff6be'),
            (0.34, 0.078, 'ffda71'),
            (0.374, 0.077, 'ffb749'),
            (0.39, 0.075, 'ef7824'),
        ]
    )
    part('lantern__glow', 'glow')

    # Heat guards spiral in opposite directions around the globe.
    for side in range(4):
        for twist in (-1, 1):
            path = []
            for h, r in (
                (0.14, 0.085),
                (0.163, 0.098),
                (0.19, 0.106),
                (0.219, 0.11),
                (0.25, 0.106),
                (0.29, 0.099),
                (0.325, 0.091),
                (0.36, 0.086),
                (0.393, 0.081),
            ):
                a = side * pi / 2 + twist * (h - 0.14) * 5.7
                path.append((r * cos(a), r * sin(a), h))
            wire(path, 0.0029, iron, 6)
    for h, r in ((0.223, 0.112), (0.332, 0.091)):
        wire(
            [(r * cos(tau * i / 24), r * sin(tau * i / 24), h) for i in range(24)],
            0.0033,
            brass,
            6,
            True,
        )
    part('lantern__basket')
    for side in (-1, 1):
        frame = [
            (x * side, 0, z)
            for x, z in (
                (0.09, 0.058),
                (0.129, 0.082),
                (0.146, 0.103),
                (0.152, 0.135),
                (0.153, 0.357),
                (0.149, 0.385),
                (0.134, 0.406),
                (0.108, 0.423),
                (0.061, 0.431),
            )
        ]
        wire(frame, 0.022, red, 12)
        for h in (0.128, 0.355):
            turn(
                [
                    (h - 0.01, 0.022, wine),
                    (h - 0.006, 0.024, gold),
                    (h, 0.024, brass),
                    (h + 0.004, 0.022, wine),
                ],
                16,
                (0.152 * side, 0, 0),
            )
        turn(
            [(0.157, 0.023, wine), (0.176, 0.023, brass), (0.182, 0.018, gold), (0.185, 0.012, shade)],
            16,
            (0, 0, 0.363),
            side * Y,
            Z,
        )
        part('lantern__pipe' + str(side))
    # Vent cap, stamped slots and a small finger loop.
    turn(
        [
            (0.379, 0.077, iron),
            (0.383, 0.092, steel),
            (0.388, 0.097, red),
            (0.394, 0.097, scarlet),
            (0.396, 0.091, wine),
            (0.402, 0.083, red),
            (0.416, 0.073, red),
            (0.42, 0.071, wine),
            (0.424, 0.078, brass),
            (0.429, 0.078, gold),
            (0.431, 0.069, iron),
            (0.45, 0.068, iron),
            (0.451, 0.092, wine),
            (0.456, 0.096, red),
            (0.461, 0.095, scarlet),
            (0.472, 0.065, red),
            (0.474, 0.058, wine),
            (0.495, 0.056, red),
            (0.499, 0.062, scarlet),
            (0.506, 0.061, red),
            (0.516, 0.043, scarlet),
            (0.52, 0.026, wine),
            (0.521, 0.019, shade),
            (0.527, 0.018, gold),
            (0.529, 0.013, shine),
        ]
    )
    for h, radius, color in ((0.44, 0.068, red), (0.484, 0.057, iron)):
        for i in range(16):
            a = i * tau / 16
            board(
                (radius * cos(a), radius * sin(a), h),
                (0.008, 0.004, 0.014),
                color,
                0.0017,
                sin(a) * X - cos(a) * Y,
                cos(a) * X + sin(a) * Y,
            )
    wire(
        [(0.028 * cos(pi * i / 12), 0, 0.52 + 0.05 * sin(pi * i / 12)) for i in range(13)],
        0.0048,
        brass,
    )
    part('lantern__cap')
    wire(
        [(0.177, 0, 0.36), (0.177, 0, 0.504)]
        + [(0.177 * cos(pi * i / 20), 0, 0.504 + 0.17 * sin(pi * i / 20)) for i in range(1, 21)]
        + [(-0.177, 0, 0.36)],
        0.0057,
        steel,
    )
    part('lantern__bail')


lamp()


def bell():
    # Rolled lip runs up into a shadowed hollow. The crown is flattened
    # front and back like a hammered cowbell, rather than a round church bell.
    def cast(stations):
        turn(stations, 40, aspect=0.7619, power=0.702)

    cast(
        [
            (1.012, 0.18, iron),
            (0.964, 0.295, '48302b'),
            (0.88, 0.34, '5e3320'),
            (0.407, 0.426, shade),
            (0.272, 0.476, brass),
            (0.198, 0.548, 'c57c32'),
            (0.171, 0.59, gold),
            (0.166, 0.616, shine),
            (0.179, 0.63, gold),
            (0.204, 0.63, brass),
            (0.217, 0.619, shine),
            (0.223, 0.599, gold),
            (0.251, 0.557, brass),
            (0.292, 0.531, gold),
            (0.304, 0.506, shade),
            (0.365, 0.488, brass),
            (0.418, 0.472, shine),
            (0.435, 0.466, gold),
            (0.461, 0.458, brass),
            (0.83, 0.392, 'e99d3d'),
            (0.909, 0.381, shine),
            (0.945, 0.375, gold),
            (0.981, 0.362, brass),
            (1.033, 0.331, gold),
            (1.074, 0.257, shine),
            (1.091, 0.188, gold),
            (1.1, 0.128, brass),
        ]
    )
    part('bell__body')
    cast(
        [
            (0.288, 0.525, shade),
            (0.294, 0.532, gold),
            (0.306, 0.528, shine),
            (0.31, 0.52, shade),
            (0.319, 0.518, pine),
            (0.391, 0.485, teal),
            (0.396, 0.483, shade),
            (0.4, 0.492, gold),
            (0.41, 0.49, shine),
            (0.418, 0.477, gold),
        ]
    )
    cast(
        [
            (0.881, 0.385, brass),
            (0.89, 0.397, gold),
            (0.899, 0.397, shine),
            (0.901, 0.392, shade),
            (0.914, 0.39, red),
            (0.949, 0.384, wine),
            (0.953, 0.39, brass),
            (0.963, 0.387, shine),
            (0.966, 0.377, brass),
        ]
    )

    # Diamond punches track the lip taper even across the corners.
    def point(t, h, relief):
        def signed(a):
            return (1 if a > 0 else -1) * abs(a) ** 0.702

        r = 0.501 - (h - 0.355) * 0.45 + relief
        return Vector((r * signed(cos(t)), r * 0.7619 * signed(sin(t)), h))

    for i in range(32):
        a = (i + 0.5) * tau / 32
        rim = [
            vertex(point(t, h, 0.002), gold)
            for t, h in ((a - 0.071, 0.355), (a, 0.321), (a + 0.071, 0.355), (a, 0.389))
        ]
        center = vertex(point(a, 0.355, 0.016), shine)
        for j in range(4):
            face((rim[j - 1], rim[j], center))
    part('bell__filigree')
    # Two enamel medallions with raised, eight-pointed Selbu stars.
    for side in (-1, 1):
        center = Vector((0, -0.316 * side, 0.655))
        axis = (Z + 0.165 * side * Y).normalized()
        normal = (side * X).cross(axis)
        turn(
            [
                (-0.032, 0.182, shade),
                (0.001, 0.207, brass),
                (0.015, 0.205, gold),
                (0.019, 0.199, shine),
                (0.02, 0.185, brass),
                (0.023, 0.179, shade),
                (0.026, 0.174, red),
                (0.028, 0.162, wine),
            ],
            32,
            center,
            side * X,
            axis,
        )
        start = len(vertices)
        rose(0.153, 1, shine)
        ball((0, -0.008, 0), 0.024, gold)
        for i in range(start, len(vertices)):
            x, y, z = vertices[i]
            vertices[i] = tuple(center + x * side * X + axis * z + normal * (0.03 - y))
        for sign in (-1, 1):
            for h in (0.513, 0.663, 0.814):
                r = 0.458 - 0.18 * (h - 0.461)
                ball((sign * r * 0.759, -side * r * 0.614, h), 0.024, gold, 8)
        part('bell__rose' + str(side))

    # Free iron clapper and broad forged hanger.
    turn(
        [
            (0, 0.04, iron),
            (0.023, 0.091, steel),
            (0.075, 0.122, iron),
            (0.148, 0.127, '473b30'),
            (0.193, 0.115, brass),
            (0.207, 0.114, gold),
            (0.221, 0.107, iron),
            (0.249, 0.055, iron),
            (0.844, 0.044, '241f20'),
            (0.9, 0.075, brass),
            (1.04, 0.07, iron),
        ],
        24,
    )
    part('bell__clapper')
    turn(
        [
            (1.079, 0.174, shade),
            (1.094, 0.182, gold),
            (1.105, 0.182, shine),
            (1.121, 0.142, brass),
            (1.13, 0.135, gold),
        ],
        24,
        aspect=0.67,
    )
    wire(
        [
            (0.121, 0, 1.09),
            (0.121, 0, 1.325),
            (0.105, 0, 1.373),
            (0.061, 0, 1.396),
            (-0.061, 0, 1.396),
            (-0.105, 0, 1.373),
            (-0.121, 0, 1.325),
            (-0.121, 0, 1.09),
        ],
        0.044,
        brass,
        12,
    )
    for side in (-1, 1):
        turn(
            [(1.112, 0.046, shade), (1.123, 0.05, gold), (1.15, 0.05, shine), (1.16, 0.046, brass)],
            16,
            (side * 0.121, 0, 0),
        )
    part('bell__hanger')

    for i in range(23):
        z = 1.466 + i * 0.23
        a = pi / 2 * (i + 1) + 0.32
        u = cos(a) * X + sin(a) * Y
        path = []
        for j in range(16):
            t = j * tau / 16
            path.append(0.073 * cos(t) * u + (z + 0.137 * sin(t)) * Z)
        wire(path, 0.022, steel if i % 2 else iron, 7, True)
    turn(
        [
            (6.631, 0.062, iron),
            (6.653, 0.096, steel),
            (6.663, 0.137, brass),
            (6.676, 0.146, gold),
            (6.7, 0.146, iron),
        ],
        16,
    )
    part('bell__chain')


bell()
target.parent.mkdir(parents=True, exist_ok=True)
for prefix in ('bell', 'logpile', 'lantern'):
    meshes = [o.data for o in bpy.context.scene.objects if o.name.startswith(prefix + '__')]
    coords = [v.co for m in meshes for v in m.vertices]
    bounds = [(min(v[k] for v in coords), max(v[k] for v in coords)) for k in range(3)]
    print(prefix, sum(len(m.loop_triangles) for m in meshes), bounds)
bpy.ops.export_scene.gltf(
    filepath=str(target),
    export_format='GLB',
    export_vertex_color='ACTIVE',
    export_animations=False,
    export_yup=True,
    export_cameras=False,
)
