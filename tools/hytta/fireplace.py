"""Build the Hytta hearth. blender -b --factory-startup -P tools/hytta/fireplace.py"""
from math import cos, sin, sqrt, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

bpy.ops.wm.read_factory_settings(use_empty=True)
rng = Random(1894)
u = rng.uniform
# Patches inside individual slate faces on the scanned 1024px sheet.
facets = [
    (175, 53, 321, 84),
    (446, 51, 535, 77),
    (369, 110, 425, 130),
    (458, 106, 558, 129),
    (495, 258, 580, 284),
    (145, 445, 224, 514),
    (283, 517, 418, 539),
    (688, 62, 798, 88),
    (592, 601, 676, 621),
    (801, 444, 856, 493),
    (284, 784, 331, 817),
    (702, 838, 807, 853),
]
stone = [0xEFE7DB, 0xE6EDFF, 0xDCDCE3, 0xDBD6CF, 0xFAF9FA, 0xBFC6CD, 0xD6D2C9]
iron, bronze, coal = 0x494440, 0xC29052, 0x282326


class Batch:
    def __init__(self, name):
        self.name = name
        self.pos, self.faces, self.tint, self.uv = [], [], [], []

    def face(self, ring, color, gain=1, uv=None):
        start = len(self.pos)
        self.pos.extend((x, -z, y) for x, y, z in ring)
        self.faces.append(tuple(range(start, len(self.pos))))
        self.uv.extend(uv or [(0, 0)] * len(ring))
        rgb = tuple(((c / 255 + 0.055) / 1.055) ** 2.4 * gain for c in color.to_bytes(3, "big"))
        self.tint.extend([rgb] * len(ring))

    def bake(self, tree):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.pos, [], self.faces)
        dye = mesh.color_attributes.new(name="Patina", type="BYTE_COLOR", domain="CORNER")
        uv = mesh.uv_layers.new(name="Rock")
        # Sample the cosine hemisphere per face corner. Let overhangs, iron
        # tools and stones all occlude one another across material boundaries.
        rays = []
        for i in range(16):
            radius = sqrt((i + 0.5) / 16)
            rays.append(Vector((radius * cos(i * 2.4), radius * sin(i * 2.4), sqrt(1 - radius * radius))))
        for f in mesh.polygons:
            n = f.normal
            rot = Vector((0, 0, 1)).rotation_difference(n)
            dirs = [rot @ r for r in rays]
            for j in f.loop_indices:
                p = Vector(self.pos[j])
                origin = p.lerp(f.center, 0.045) + n * 0.003
                shade = 1
                for d in dirs:
                    distance = tree.ray_cast(origin, d, 0.46)[3]
                    if distance is not None:
                        shade -= 0.049 * (1 - distance / 0.46)
                shade *= min(1, 0.61 + 3.4 * max(0, p.z))
                dye.data[j].color = (*[v * shade for v in self.tint[j]], 1)
                uv.data[j].uv = self.uv[j]
        mesh.update()
        assert not mesh.validate(), self.name
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)


slate, oak, metal = batches = [Batch(name) for name in ("slate", "oak", "hardware")]


def section(batch, coords, back, front, color, bevel=0.01, rough=False, gain=1):
    """Counterclockwise outline seen from the room. Leave a chipped arris."""
    cx = sum(x for x, y in coords) / len(coords)
    cy = sum(y for x, y in coords) / len(coords)
    w = max(x for x, y in coords) - min(x for x, y in coords)
    h = max(y for x, y in coords) - min(y for x, y in coords)
    if batch == oak:
        a, b = u(-0.1, 0.1), u(0.01, 0.02)
        c, d = a + w / 3.8, b + h / 4
    else:
        a, b, c, d = [v / 1024 for v in rng.choice(facets)]
        if rng.random() < 0.5:
            a, c = c, a

    def draw(ring, exposure):
        tex = [
            (
                a + (c - a) * (0.5 + (x - cx) / w + (front - z) / max(1, w)),
                b + (d - b) * (0.5 - (y - cy) / h + (front - z) / max(1, h)),
            )
            for x, y, z in ring
        ]
        batch.face(ring, color, exposure * gain, tex)

    rim = [(x, y, front - bevel) for x, y in coords]
    base = [(x, y, back) for x, y in coords]
    face = []
    for x, y in coords:
        k = bevel * (u(0.7, 1.52) if rough else 1)
        face.append(
            (
                x + (cx - x) * k * 2 / w,
                y + (cy - y) * k * 2 / h,
                front + (u(-0.009, 0.012) if rough else 0),
            )
        )
    for i in range(len(coords)):
        draw([base[i - 1], base[i], rim[i], rim[i - 1]], 0.73)
        draw([rim[i - 1], rim[i], face[i], face[i - 1]], 1.08)
    if rough:
        center = (cx + u(-0.14, 0.14) * w, cy + u(-0.09, 0.09) * h, front + u(0.008, 0.025))
        for i in range(len(coords)):
            draw([face[i - 1], face[i], center], u(0.92, 1.04))
    else:
        draw(face, 1)


def slab(batch, x, y, z, w, h, depth, color, bevel=0.008):
    section(
        batch,
        [(x + i * w / 2, y + j * h / 2) for i, j in [(-1, -1), (1, -1), (1, 1), (-1, 1)]],
        z - depth,
        z,
        color,
        min(bevel, w * 0.18, h * 0.18, depth * 0.32),
    )


def rock(x0, x1, y0, y1, z, base, drift=0, shade=1):
    # Each block has its own rake and two different corner breaks.
    a, b = u(0.018, 0.058), u(0.015, 0.038)
    tilt = u(-0.018, 0.018)
    coords = [
        (x0 + a, y0),
        (x1 - b, y0 + tilt),
        (x1, y0 + b),
        (x1 + drift, y1 - a),
        (x1 + drift - a, y1),
        (x0 + drift + b, y1 + tilt),
        (x0 + drift, y1 - b),
        (x0, y0 + a),
    ]
    section(slate, coords, base, z, rng.choice(stone), u(0.012, 0.025), True, shade)


def courses(a, b, left, right, z, step=0):
    section(
        slate, [(left, a), (right, a), (right + step, b), (left - step, b)], 0.04, z - 0.096, 0x958E86
    )
    y = a
    while y < b - 0.01:
        end = min(y + u(0.155, 0.332), b)
        if b - end < 0.158:
            end = b
        x = left - step * (y - a) / (b - a)
        limit = right + step * (y - a) / (b - a)
        while x < limit - 0.01:
            last = min(limit, x + u(0.25, 0.79))
            if limit - last < 0.24:
                last = limit
            shade = 0.64 if y < 3.08 and abs(x) < 1.85 else 1
            slope = step * (end - y) / (b - a) * ((x + last - left - right) / (limit * 2)) if step else 0
            rock(
                x + 0.007, last - 0.007, y + 0.007, end - 0.007, z + u(-0.038, 0.028), 0.105, slope, shade
            )
            x = last
        y = end


# Plinth with overhanging, chamfered flagstones and a narrow raised lip.
slab(slate, 0, 0.112, 1.522, 5.26, 0.224, 1.49, 0x969595)
for i in range(8):
    rock(-2.632 + i * 0.66, -1.985 + i * 0.66, 0.017, 0.203, 1.55, 0.07)
for i in range(5):
    slab(slate, (i - 2) * 1.074, 0.256, 1.62, 1.069, 0.092, 1.57, 0xBABDC2, 0.017)
slab(metal, 0, 0.31, 1.28, 2.91, 0.03, 0.98, coal)

# Blackened firebrick lining behind the embers.
slab(metal, 0, 1.38, 0.218, 3.32, 2.22, 0.12, 0x100E0B)
for row in range(10):
    for i in range(8):
        x = (i - 3.5) * 0.462 + (row % 2 - 0.5) * 0.231
        shade = 0.28 + (0.16 if row < 3 else 0) + 0.06 * abs(x)
        section(
            slate,
            [
                (x + 0.227 * a, 0.41 + row * 0.218 + 0.102 * b)
                for a, b in [(-1, -1), (1, -1), (1, 1), (-1, 1)]
            ],
            0.18,
            0.242,
            0x90533D,
            0.009,
            False,
            shade,
        )
for sign in [-1, 1]:
    courses(0.296, 3.04, 2.074 * sign - 0.47, 2.074 * sign + 0.47, 1.102)
    slab(metal, 1.591 * sign, 1.37, 1.099, 0.064, 2.14, 0.882, coal)
    slab(metal, 1.587 * sign, 1.4, 1.146, 0.079, 2.2, 0.085, iron)
    slab(metal, 1.562 * sign, 1.4, 1.152, 0.014, 2.2, 0.015, bronze)
slab(metal, 0, 2.435, 1.12, 3.29, 0.098, 0.923, coal)
slab(slate, 0, 2.762, 1.004, 3.36, 0.611, 0.952, 0x463333)
# Fan of wedge-shaped lintel stones terminating in a projecting key.
for i in range(-4, 5):
    coords = []
    for sign, upper in [(-1, 0), (1, 0), (1, 1), (-1, 1)]:
        x = (i + 0.484 * sign) * (0.35 + upper * 0.045)
        coords.append((x, 3.047 if upper else 2.492 - 0.107 * (x / 1.58) ** 2 - (0.052 if not i else 0)))
    section(
        slate, coords, 0.127, 1.17 if not i else u(1.077, 1.125), rng.choice(stone), 0.023, True, 0.57
    )
courses(3.325, 5.713, -2.381, 2.381, 0.867, -0.973)
courses(5.713, 9.76, -1.408, 1.408, 0.867)
# Worn mantel, relief strips, dark iron straps and wooden corbels.
slab(oak, 0, 3.158, 1.29, 5.49, 0.244, 1.21, 0xB48661, 0.034)
slab(oak, 0, 3.305, 1.407, 5.72, 0.089, 1.35, 0xF2D8AC, 0.016)
slab(oak, 0, 3.235, 1.352, 5.58, 0.042, 0.25, 0xDBA570)
slab(oak, 0, 3.055, 1.322, 5.52, 0.052, 0.27, 0x866247)
for side in (-1, 1):
    slab(oak, 2.126 * side, 2.843, 1.238, 0.238, 0.414, 0.254, 0x986345, 0.031)
    slab(metal, 2.126 * side, 3.15, 1.327, 0.121, 0.209, 0.066, iron)
    for y in [3.103, 3.198]:
        slab(metal, 2.126 * side, y, 1.343, 0.036, 0.036, 0.023, bronze)


def turned(x, z, profile):
    rings = []
    for y, r, color in profile:
        ring = [(x + r * cos(i * tau / 16), y, z - r * sin(i * tau / 16)) for i in range(16)]
        if rings:
            for i in range(16):
                metal.face([rings[-1][i - 1], rings[-1][i], ring[i], ring[i - 1]], color)
        else:
            metal.face(ring[::-1], color)
        rings.append(ring)
    metal.face(ring, color)


# Forged andirons, grate and turned brass finials.
for x in [-1.09, 1.09]:
    slab(metal, x, 0.346, 1.192, 0.102, 0.08, 0.87, iron)
    turned(
        x,
        1.145,
        [
            (0.31, 0.081, iron),
            (0.38, 0.063, iron),
            (0.412, 0.041, iron),
            (0.677, 0.031, iron),
            (0.705, 0.048, bronze),
            (0.742, 0.036, iron),
            (0.761, 0.06, bronze),
            (0.786, 0.073, bronze),
            (0.811, 0.08, bronze),
            (0.838, 0.077, bronze),
            (0.863, 0.063, bronze),
            (0.879, 0.043, bronze),
            (0.895, 0.013, bronze),
        ],
    )
for i in range(11):
    slab(metal, (i - 5) * 0.192, 0.338, 1.167, 0.04, 0.044, 0.83, iron)
slab(metal, 0, 0.422, 1.176, 2.18, 0.044, 0.046, coal)

# Wall-mounted poker, tongs and ash shovel with brass grips and hooks.
slab(metal, 2.087, 1.61, 1.226, 0.713, 0.076, 0.146, iron)
for i in range(3):
    x = 1.854 + i * 0.228
    turned(
        x,
        1.271,
        [
            (0.513, 0.014, iron),
            (1.41, 0.013, iron),
            (1.429, 0.036, bronze),
            (1.46, 0.023, bronze),
            (1.618, 0.028, iron),
            (1.653, 0.042, bronze),
            (1.694, 0.02, bronze),
        ],
    )
    slab(metal, x, 1.592, 1.284, 0.032, 0.031, 0.087, bronze)
    if i == 0:
        section(
            metal,
            [(x - 0.095, 0.382), (x + 0.095, 0.382), (x + 0.065, 0.552), (x - 0.065, 0.552)],
            1.248,
            1.27,
            iron,
        )
        for k in [-1, 1]:
            slab(metal, x + 0.067 * k, 0.472, 1.299, 0.012, 0.141, 0.042, iron)
    if i == 1:
        slab(metal, x - 0.036, 0.535, 1.279, 0.08, 0.026, 0.021, iron)
    if i == 2:
        for k in [-1, 1]:
            slab(metal, x + 0.037 * k, 0.63, 1.277, 0.019, 0.445, 0.021, iron)
        slab(metal, x, 0.846, 1.284, 0.09, 0.034, 0.036, bronze)

points, polys = [], []
for batch in batches:
    polys.extend(tuple(i + len(points) for i in face) for face in batch.faces)
    points.extend(batch.pos)
tree = BVHTree.FromPolygons(points, polys)
for batch in batches:
    batch.bake(tree)
path = Path(__file__).resolve().parents[2] / "public" / "hytta" / "fireplace.glb"
bpy.ops.export_scene.gltf(
    filepath=str(path),
    export_format="GLB",
    export_vertex_color="ACTIVE",
    export_texcoords=True,
    export_materials="NONE",
)
