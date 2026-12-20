"""Fixed fittings. Run blender -b --factory-startup -P tools/hytta/kitchenwall.py"""
from math import cos, sin, sqrt, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

bpy.ops.wm.read_factory_settings(use_empty=True)
rng = Random(1963)
iron, black, pewter = 0x3E4143, 0x232329, 0xAFB5BA
copper, lip, brass = 0xCA6933, 0x7B422A, 0xE2AE5C
pine, heart = 0xE8B781, 0x916045
leaf, enamel, berry = 0x245A4E, 0xFBF0D8, 0x9C3123


class Kit:
    def __init__(self, name):
        self.name = name
        self.points, self.faces, self.colors, self.uv = [], [], [], []

    def face(self, points, tint, gain=1):
        # Position along the wall, elevation, then projection into the room.
        # Reflect the winding here as the stove is against the right wall.
        begin = len(self.points)
        rgb = [(v / 255) ** 2.2 for v in tint.to_bytes(3, "big")]
        for s, y, d in reversed(points):
            self.points.append((10 - d, s, y))
            self.uv.append((s / 4.6 + d * 0.13, y / 4.7 - d * 0.048))
            self.colors.append(tuple(k * gain for k in rgb))
        self.faces.append(tuple(range(begin, len(self.points))))

    def loft(self, rings, tints):
        self.face(rings[0][::-1], tints[0], 0.75)
        for a, b, tint in zip(rings, rings[1:], tints):
            for i in range(len(b)):
                self.face([a[i - 1], a[i], b[i], b[i - 1]], tint)
        self.face(rings[-1], tints[-1])

    def beam(self, s, y, d, w, h, thick, tint, edge=0.006):
        edge = min(edge, h * 0.23, w * 0.23, thick * 0.25)
        rings = []
        for z, e in [(d - thick, 0), (d - edge, 0), (d, edge)]:
            rings.append(
                [
                    (s + i * (w / 2 - e), y + j * (h / 2 - e), z)
                    for i, j in [(-1, -1), (1, -1), (1, 1), (-1, 1)]
                ]
            )
        self.loft(rings, [tint, tint])

    def turned(self, s, y, d, profile, n=16, axis="y"):
        rings = []
        for offset, radius, tint in profile:
            ring = []
            for i in range(n):
                u, v = cos(i * tau / n) * radius, sin(i * tau / n) * radius
                if axis == "y":
                    p = s + u, y + offset, d - v
                elif axis == "s":
                    p = s + offset, y + u, d + v
                else:
                    p = s + u, y + v, d + offset
                ring.append(p)
            rings.append(ring)
        self.loft(rings, [row[2] for row in profile[1:]])

    def bake(self, tree):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.points, [], self.faces)
        dye = mesh.color_attributes.new(name="Patina", type="BYTE_COLOR", domain="CORNER")
        uv = mesh.uv_layers.new(name="Grain")
        # Retain contact shadows around the shelf brackets, pots and hood
        # independently of the moving kitchen units and the firelight.
        rays = []
        for i in range(12):
            r = sqrt((i + 0.5) / 12)
            rays.append(Vector((r * cos(i * 2.4), r * sin(i * 2.4), sqrt(1 - r * r))))
        for f in mesh.polygons:
            n = f.normal
            align = Vector((0, 0, 1)).rotation_difference(n)
            directions = [align @ r for r in rays]
            for j in f.loop_indices:
                p = Vector(self.points[j]).lerp(f.center, 0.043) + n * 0.001
                ao = 1
                for ray in directions:
                    hit = tree.ray_cast(p, ray, 0.285)[3]
                    if hit is not None:
                        ao -= 0.065 * (1 - hit / 0.285)
                if self.name == "bulbs":
                    ao = 1
                dye.data[j].color = (*[v * ao for v in self.colors[j]], 1)
                uv.data[j].uv = self.uv[j]
        mesh.update()
        assert not mesh.validate()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)


wood, metal, ware, light = sets = [Kit(k) for k in ["oak", "hardware", "ceramics", "bulbs"]]


# Staggered Norwegian green glazed splashback with bone grout. The lower
# course continues under the window where the kettle and sink sit.
def tiles(start, end, bottom, count, depth):
    pitch = 0.131
    ware.beam(
        (start + end) / 2,
        bottom + count * pitch / 2,
        depth - 0.019,
        end - start,
        count * pitch,
        0.236,
        0xB7AAA0,
    )
    for j in range(count):
        s = start
        while s < end - 0.01:
            width = min(end - s, 0.146 if j % 2 and s == start else 0.291)
            tint = rng.choice([0x31695E, 0x3F756A, 0x41796F, 0x2D5A50, 0x3C6B64])
            if j == 0:
                tint = 0x295048
            ware.beam(
                s + width / 2,
                bottom + (j + 0.5) * pitch,
                depth + rng.uniform(-0.002, 0.002),
                width - 0.004,
                pitch - 0.004,
                0.026,
                tint,
                0.006,
            )
            s += width
    metal.beam(
        (start + end) / 2,
        bottom + count * pitch + 0.009,
        depth + 0.006,
        end - start,
        0.017,
        0.052,
        brass,
    )


tiles(22.1, 27.47, 0.873, 3, 0.425)
tiles(25.30, 27.47, 1.266, 6, 0.425)
# Stone-coloured painted flue cheeks slope up into an enamelled black duct.
center = 26.86
hood = []
for y, width, depth, r in [
    (1.904, 1.144, 1.064, 0.061),
    (1.965, 1.142, 1.065, 0.06),
    (2.076, 1.108, 1.022, 0.06),
    (2.593, 0.583, 0.691, 0.042),
    (2.736, 0.526, 0.647, 0.04),
]:
    u = width * 0.5
    hood.append(
        [
            (center + x, y, z)
            for x, z in [
                (-u, 0.24),
                (-u, depth - r),
                (-u + r, depth),
                (u - r, depth),
                (u, depth - r),
                (u, 0.24),
            ]
        ]
    )
metal.loft(hood, [black, iron, 0x455652, iron])
for y, width, d, t, h in [
    (1.913, 1.181, 1.077, brass, 0.037),
    (1.963, 1.175, 1.076, black, 0.059),
    (2.056, 1.138, 1.049, copper, 0.036),
    (2.688, 0.593, 0.702, iron, 0.12),
    (2.735, 0.623, 0.722, brass, 0.022),
]:
    metal.beam(center, y, d, width, h, d - 0.252, t)
for i in range(-6, 7):
    metal.turned(center + i * 0.088, 1.97, 1.075, [(0, 0.011, brass), (0.009, 0.01, brass)], 8, "d")
# Intake filter fins and paired opal work lamps.
for j in range(22):
    metal.beam(26.53 + j * 0.031, 1.896, 0.985, 0.018, 0.024, 0.51, pewter)
for x in (26.42, 27.30):
    metal.turned(x, 1.874, 0.845, [(0, 0.067, iron), (0.033, 0.092, pewter)])
    light.turned(x, 1.87, 0.845, [(0, 0.045, enamel), (0.008, 0.063, enamel)])
metal.turned(
    center,
    2.74,
    0.495,
    [(0, 0.19, black), (0.059, 0.19, iron), (0.062, 0.158, black), (4.086, 0.158, iron)],
    22,
)
for y in [2.838, 3.91, 5.334, 6.712]:
    metal.turned(
        center,
        y,
        0.495,
        [(0, 0.172, iron), (0.013, 0.178, brass), (0.045, 0.178, black), (0.051, 0.17, brass)],
        20,
    )
# Brass inspection cover and dial in the slant of the brass-trimmed hood.
metal.turned(
    center, 2.291, 0.909, [(0, 0.109, black), (0.075, 0.118, brass), (0.085, 0.095, iron)], 22, "d"
)
for i in range(11):
    a = (i - 5) * 0.388
    metal.turned(
        center + 0.076 * sin(a),
        2.291 + 0.076 * cos(a),
        0.993,
        [(0, 0.006, brass), (0.006, 0.005, brass)],
        6,
        "d",
    )
metal.face(
    [(center - 0.009, 2.287, 1.002), (center + 0.009, 2.291, 1.002), (center - 0.048, 2.351, 1.002)],
    brass,
)
metal.turned(center, 2.291, 0.998, [(0, 0.016, brass), (0.01, 0.012, brass)], 10, "d")

# A fitted spice ledge and an iron rail of well-used copper pans.
wood.beam(25.478, 2.024, 0.768, 1.418, 0.089, 0.609, pine, 0.012)
wood.beam(25.478, 1.984, 0.785, 1.451, 0.028, 0.094, heart)
light.beam(25.486, 1.971, 0.691, 1.263, 0.017, 0.073, enamel)
for x in [25.19, 26.043]:
    metal.beam(x, 1.871, 0.449, 0.053, 0.239, 0.27, iron)
    metal.beam(x, 1.947, 0.728, 0.053, 0.038, 0.284, iron)
    metal.beam(x, 1.816, 0.662, 0.044, 0.05, 0.24, black)
    metal.turned(x, 1.814, 0.664, [(0, 0.027, brass), (0.028, 0.018, brass)], 10, "d")
metal.turned(
    24.82,
    1.821,
    0.631,
    [
        (0, 0.019, brass),
        (0.038, 0.021, brass),
        (0.052, 0.012, iron),
        (1.26, 0.012, iron),
        (1.272, 0.022, brass),
        (1.306, 0.02, brass),
    ],
    12,
    "s",
)
for j, (x, r) in enumerate([(25.092, 0.142), (25.472, 0.179), (25.866, 0.137)]):
    y = 1.543 - r * 0.51
    metal.beam(x, 1.663, 0.669, 0.041, 0.328, 0.025, iron)
    metal.beam(x, 1.799, 0.687, 0.054, 0.091, 0.043, brass)
    metal.turned(x, 1.809, 0.686, [(0, 0.015, iron), (0.005, 0.014, iron)], 8, "d")
    metal.turned(
        x,
        y,
        0.59,
        [
            (0, r, lip),
            (0.018, r + 0.006, brass),
            (0.026, r, copper),
            (0.12, r - 0.028, copper),
            (0.13, r - 0.04, lip),
            (0.136, r - 0.049, 0xBD612D),
        ],
        24,
        "d",
    )
    metal.turned(
        x, y, 0.725, [(0, r * 0.459, lip), (0.002, r * 0.44, lip), (0.003, r * 0.41, copper)], 18, "d"
    )
    metal.turned(x, y, 0.728, [(0, 0.015, lip), (0.003, 0.013, lip)], 9, "d")
# Blue-painted porcelain crocks with wooden lids, small turned pepper mill.
for j, x in enumerate((24.943, 25.205, 25.462, 25.706)):
    h = 0.27 if j < 2 else 0.214
    r = 0.103 if j < 2 else 0.091
    t = [0x3B6082, berry, leaf, 0x3B6082][j]
    ware.turned(
        x,
        2.068,
        0.612,
        [
            (0, r * 0.88, enamel),
            (0.017, r, enamel),
            (0.026, r, t),
            (h - 0.056, r, enamel),
            (h - 0.047, r, t),
            (h - 0.025, r * 0.84, enamel),
            (h - 0.009, r * 0.87, enamel),
        ],
        14,
    )
    wood.turned(
        x,
        2.068 + h - 0.009,
        0.612,
        [(0, r, heart), (0.019, r, pine), (0.025, 0.018, heart), (0.057, 0.024, pine)],
        12,
    )
    # Eight-petal selburose stamped onto the glazed crocks.
    for k in range(8):
        a = k * tau / 8
        petal = []
        for dx, dy in ((0.009, 0), (0.027, -0.009), (0.049, 0), (0.027, 0.009)):
            px = cos(a) * dx - sin(a) * dy
            py = sin(a) * dx + cos(a) * dy
            petal.append((x + px, 2.068 + h * 0.42 + py, 0.614 + sqrt(r * r - px * px)))
        ware.face(petal, t)
    ware.turned(x, 2.068 + h * 0.42, 0.611 + r, [(0, 0.011, t), (0.005, 0.009, t)], 8, "d")
wood.turned(
    25.975,
    2.068,
    0.627,
    [
        (0, 0.064, heart),
        (0.029, 0.069, heart),
        (0.039, 0.052, pine),
        (0.147, 0.031, heart),
        (0.19, 0.061, heart),
        (0.209, 0.058, pine),
        (0.224, 0.039, heart),
        (0.25, 0.061, heart),
        (0.296, 0.058, pine),
        (0.327, 0.031, heart),
    ],
    14,
)
metal.turned(25.975, 2.395, 0.627, [(0, 0.012, brass), (0.016, 0.012, brass)], 10)

points, faces = [], []
for kit in sets:
    faces.extend(tuple(i + len(points) for i in face) for face in kit.faces)
    points.extend(kit.points)
tree = BVHTree.FromPolygons(points, faces)
for kit in sets:
    kit.bake(tree)
path = Path(__file__).resolve().parents[2] / "public" / "hytta" / "kitchenwall.glb"
bpy.ops.export_scene.gltf(
    filepath=str(path),
    export_format="GLB",
    export_vertex_color="ACTIVE",
    export_texcoords=True,
    export_materials="NONE",
)
