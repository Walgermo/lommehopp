"""Blender 5.3: blender --background --factory-startup -t 2 --python tools/hytta/food.py

Dimensions in millimetres. Each named piece leaves the table as one rigid body.
"""
from pathlib import Path
from math import cos, sin, pi, tau, acos
from random import Random

import bpy
from mathutils import Matrix, Vector, geometry

bpy.ops.wm.read_factory_settings(use_empty=True)
rng = Random(371)

# Painted porcelain, gold leaf, and the two fruit colours repeat across the set.
china = "f4f7eb"
blue = "194980"
gold = "e6a13e"
white = "fff9e2"
red = "e72330"
navy = "283e67"


def finish(name, roughness, metallic=0):
    m = bpy.data.materials.new(name)
    inputs = m.node_tree.nodes.get("Principled BSDF").inputs
    inputs["Base Color"].default_value = (1, 1, 1, 1)
    inputs["Roughness"].default_value = roughness
    inputs["Metallic"].default_value = metallic
    m.use_backface_culling = True
    return m


baked = finish("Bakst", 0.78)
glaze = finish("Glasur", 0.32)
steel = finish("Staal", 0.25, 0.78)
wood = finish("Bjoerk", 0.57)


def move(x=0, y=0, z=0):
    return Matrix.Translation(Vector((x, y, z)))


def turn(a, axis="Z"):
    return Matrix.Rotation(a, 4, axis)


def circle(n):
    return [i * tau / n for i in range(n)]


def rectangle(w, d, r, steps=3):
    return [
        (sx * (w / 2 - r) + r * cos(a), sy * (d / 2 - r) + r * sin(a))
        for i, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1)))
        for j in range(steps + 1)
        for a in [(i + j / steps) * pi / 2]
    ]


class Piece:
    def __init__(self, name, material):
        self.name, self.material = name, material
        self.v, self.colours, self.f, self.shading = [], [], [], []

    def loop(self, mat, points, colour):
        start = len(self.v)
        for i, p in enumerate(points):
            self.v.append(mat @ Vector(p) * 0.001)
            self.colours.append(colour(i) if callable(colour) else colour)
        return list(range(start, len(self.v)))

    def face(self, ids, smooth=False):
        self.f.append(ids)
        self.shading.append(smooth)

    def loft(self, mat, layers, cap=True, smooth=True):
        last = None
        for coords, colour in layers:
            ids = self.loop(mat, coords, colour)
            if last is None:
                if cap:
                    self.face(ids[::-1])
            else:
                assert len(last) == len(ids)
                for i in range(len(ids)):
                    self.face([last[i - 1], last[i], ids[i], ids[i - 1]], smooth)
            last = ids
        if cap:
            self.face(last)
        return last

    def lathe(self, mat, n, profile):
        self.loft(
            mat,
            [
                ([(r * cos(a), r * sin(a), z) for a in circle(n)], c)
                for z, r, c in profile
            ],
        )

    def block(self, mat, w, d, h, r, b, palette):
        layers = []
        for (z, inset), colour in zip(
            (
                (0, b),
                (0.3 * b, 0.3 * b),
                (b, 0),
                (h - b, 0),
                (h - 0.3 * b, 0.3 * b),
                (h, b),
            ),
            palette,
        ):
            layers.append(
                (
                    [
                        (x, y, z)
                        for x, y in rectangle(
                            w - 2 * inset, d - 2 * inset, r - inset, 4
                        )
                    ],
                    colour,
                )
            )
        self.loft(mat, layers)

    def emit(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.v, [], self.f)
        mesh.materials.append(self.material)
        attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="POINT")
        for v, colour in zip(attr.data, self.colours):
            v.color_srgb = (*(n / 255 for n in bytes.fromhex(colour)), 1)
        for poly, smooth in zip(mesh.polygons, self.shading):
            poly.use_smooth = smooth
        mesh.update()
        ob = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(ob)


def platter(kind, radius, pedestal):
    p = Piece(kind + "__porcelain", glaze)
    if pedestal:
        foot = [
            (0, 117, blue),
            (4, 122, blue),
            (9, 121, gold),
            (12, 116, china),
            (19, 88, china),
            (32, 55, blue),
            (41, 48, blue),
            (44, 48, gold),
            (48, 48, gold),
            (51, 48, blue),
            (63, 55, blue),
            (78, 105, china),
        ]
        z = 85
    else:
        foot = [(0, 141, blue), (7, 144, blue)]
        z = 14
    r = radius
    rim = [
        (-4, r - 54, china),
        (7, r - 19, china),
        (11, r - 6, blue),
        (14, r, blue),
        (18, r, gold),
        (20, r - 3, gold),
        (20, r - 6, blue),
        (19, r - 9, blue),
        (19, r - 10, china),
        (11, r - 39, china),
        (11, r - 40, blue),
        (10, r - 44, blue),
        (10, r - 45, china),
        (9, r - 50, china),
    ]
    p.lathe(move(), 48, foot + [(z + dz, x, c) for dz, x, c in rim])
    # Alternating cobalt leaves and red lozenges on the tilted lip.
    for i, a in enumerate(circle(48)):
        t = turn(a) @ move(r - 24, 0, z + 15.7) @ turn(-0.266, "Y")
        for j in (-1, 0, 1):
            pts = [(-10, 0, 0), (0, -4, 0), (10, 0, 0), (0, 4, 0)]
            p.face(
                p.loop(
                    t @ move(0, j * 8, 0) @ turn(0.57 * j),
                    pts,
                    red if j == 0 and i % 2 else blue,
                )
            )
    p.emit()


def rosette(p, mat, h, r):
    # A twisted fluted nozzle leaves six curls meeting in an off-centre peak.
    rows = []
    for f, scale, c in [
        (0, 0.81, "e8c18c"),
        (0.18, 1, white),
        (0.51, 0.8, "fff7da"),
        (0.78, 0.44, white),
        (1, 0.055, white),
    ]:
        pts = []
        for i, a in enumerate(circle(12)):
            s = r * scale * (0.69 if i % 2 else 1.13)
            pts.append((r * 0.32 * f**3 + s * cos(a + f), s * sin(a + f), f * h))
        rows.append((pts, c))
    p.loft(mat, rows)


def blueberry(p, mat, r):
    p.lathe(
        mat,
        8,
        [
            (-0.8 * r, 0.55 * r, "152039"),
            (-0.25 * r, r, navy),
            (0.36 * r, 0.94 * r, "516597"),
            (0.78 * r, 0.57 * r, "667cab"),
            (0.8 * r, 0.32 * r, navy),
            (0.61 * r, 0.25 * r, "162045"),
        ],
    )


def strawberry(p, mat, r):
    # Berries sit on their leafy ends, with the pointed ends leaning outwards.
    p.lathe(
        mat,
        12,
        [
            (0, 0.61 * r, "990820"),
            (0.28 * r, 0.94 * r, "c60923"),
            (0.73 * r, r, red),
            (1.21 * r, 0.79 * r, "ff4030"),
            (1.76 * r, 0.39 * r, red),
            (1.91 * r, 0.14 * r, red),
        ],
    )
    for k, (z, rad) in enumerate(((0.51, 0.982), (0.98, 0.915), (1.42, 0.65))):
        for a in circle(7 - k):
            m = mat @ turn(a + k * 0.46) @ move(rad * r, 0, z * r)
            pts = [
                (0, -0.054 * r, 0),
                (0.07 * r, 0, 0),
                (0, 0.054 * r, 0),
                (-0.02 * r, 0, 0.095 * r),
                (0.025 * r, 0, -0.075 * r),
            ]
            ids = p.loop(m, pts, "ffcc65")
            for ix in ((0, 1, 3), (1, 2, 3), (0, 4, 1), (1, 4, 2)):
                p.face([ids[i] for i in ix])
    for a in circle(6):
        m = mat @ turn(a)
        pts = [
            (0, 0, 0),
            (0.68 * r, -0.26 * r, 0.04 * r),
            (1.23 * r, 0, 0.32 * r),
            (0.68 * r, 0.26 * r, 0.04 * r),
        ]
        ids = p.loop(m, pts, "6b9629")
        p.face(ids)
        p.face(ids[::-1])


def heart(p, mat, tint):
    # Two tangent circular lobes. Keep an uninterrupted baked lip around the iron marks.
    arc = [
        (44 + 47 * cos(a), 119 + 47 * sin(a))
        for a in [-0.74 + i * (acos(-44 / 47) + 0.74) / 10 for i in range(11)]
    ]
    outline = [(0, 0)] + arc + [(-x, y) for x, y in reversed(arc[:-1])]
    layers = []
    for z, s, c in [
        (0, 0.94, "b95117"),
        (4, 0.99, "e78027"),
        (14, 1, "ffc969"),
        (24, 0.995, tint),
        (30, 0.96, "c86819"),
        (31, 0.915, "ffbe51"),
    ]:
        ring = [(x * s * 0.92, 100 + (y - 100) * s, z) for x, y in outline]
        layers.append((ring, c))
    start = len(p.v)
    lip = p.loft(mat, layers, cap=False)
    p.face(list(reversed(range(start, start + len(lip)))))
    paths = [lip]
    for j, count in enumerate((1, 2, 3, 4, 5, 4, 2)):
        for i in range(count):
            x, y = (i - (count - 1) * 0.5) * 26, 33 + j * 19
            if j == 5:
                x += 1 if x > 0 else -1
            if j == 6:
                x, y = (-27 if i == 0 else 27), 143
            edges = [(11, 0), (0, 14), (-11, 0), (0, -14)]
            pocket = []
            for z, s, c in [
                (21, 0.65, rng.choice(("89360e", "a4490d", "b45210"))),
                (31, 1, tint),
            ]:
                pocket.append(
                    ([(x + dx * s, y + dy * s, z) for dx, dy in reversed(edges)], c)
                )
            paths.append(p.loft(mat, pocket, cap=False, smooth=False))
            p.face([k - 4 for k in reversed(paths[-1])])
    # Fill the perforated upper skin, leaving real recessed pockets on the flying pieces.
    indices = [v for path in paths for v in path]
    xy = [p.v[i].xy for i in indices]
    faces = []
    for path in paths:
        start = indices.index(path[0])
        faces.append(list(range(start, start + len(path))))
    _, _, tris, source, _, owners = geometry.delaunay_2d_cdt(
        xy, [], [faces[0]] + [f[::-1] for f in faces[1:]], 1, 1e-8
    )
    for tri, owner in zip(tris, owners):
        if owner == [0]:
            p.face([indices[source[i][0]] for i in tri])


def waffles():
    platter("waffles", 230, False)
    for layer in range(5):
        base = move(rng.uniform(-6, 6), rng.uniform(-6, 6), 23 + layer * 30)
        if layer < 4:
            p = Piece(f"waffles__iron{layer}", baked)
        for i, a in enumerate(circle(5)):
            if layer == 4:
                p = Piece(f"waffles__heart{i}", baked)
            mat = base @ turn(a + 0.46 * layer - 0.22) @ move(0, 18)
            heart(p, mat, rng.choice(["f7a639", "ffba4e", "ee922a"]))
            if layer == 4:
                p.emit()
        if layer < 4:
            p.emit()
    p = Piece("waffles__berries", glaze)
    rosette(p, move(5, 17, 164), 126, 61)
    strawberry(p, move(-31, -26, 170) @ turn(0.32, "Y"), 33)
    strawberry(p, move(41, -39, 169) @ turn(0.48, "X"), 26)
    for x, y in [(-69, 6), (13, -57), (9, -75), (69, -5), (-52, -63)]:
        blueberry(p, move(x, y, 184), 16)
    p.emit()


def cheese():
    board = Piece("cheese__board", wood)
    board.block(
        move(),
        480,
        360,
        37,
        31,
        7,
        ["633216", "804728", "a96936", "a96936", "ca8a4d", "e2a265"],
    )
    # Inlaid border and short streaks of grain, clipped back from the rounded corners.
    board.loft(
        move(),
        [
            ([(x, y, 37.2) for x, y in rectangle(w, d, r, 6)], "7a4126")
            for w, d, r in [(457, 337, 22), (451, 331, 19)]
        ],
        cap=False,
    )
    for i in range(68):
        x = rng.uniform(-151, 151)
        y = rng.uniform(-157, 157)
        w = rng.uniform(12, 65)
        tone = rng.choice(["da955c", "eeb177", "cf864e"])
        board.face(
            board.loop(
                move(x, y, 37.1),
                [(-w, 0, 0), (0, -rng.uniform(1, 4), 0), (w, 0.5, 0), (0, 1, 0)],
                tone,
            )
        )
    board.emit()

    p = Piece("cheese__brunost", glaze)
    block = move(-74, 65, 37) @ turn(-0.05)
    p.block(
        block,
        208,
        168,
        155,
        21,
        12,
        ["a14b1c", "ab4817", "bf5a20", "d8752c", "ec923a", "ffc16a"],
    )
    # The top has lighter tracks where the plane has cut through the dark crust.
    for i in range(2):
        p.block(
            block @ move(-44 + i * 88, 0, 154),
            87,
            150,
            2.3,
            8,
            0.9,
            ["e99040"] * 4 + ["fbb259", "f6a64c"],
        )
    p.emit()

    for i in range(3):
        p = Piece(f"cheese__slice{i}", glaze)
        mat = move(-55 - i * 26, -87 - 3 * i, 37 + 9 * i) @ turn(0.28 - i * 0.28)
        p.block(
            mat,
            147,
            115,
            10,
            10,
            3,
            ["b45b26", "cf6825", "e49037", "f9af50", "ffbf5f", "f9ab45"],
        )
        p.emit()

    curl = Piece("cheese__curl", glaze)
    # Wrap a thin ribbon around an open spiral. Its straight tail touches the shaved top.
    sections = []
    for i in range(22):
        a = i * 0.26
        radius = 19.2 - i * 0.42
        y = radius * sin(a)
        z = 19.2 - radius * cos(a)
        sections.append([(y + v * sin(a), z - v * cos(a)) for v in (-2.5, 2.5)])
    sections.insert(0, [(-73, 2.5), (-73, -2.5)])
    rows = []
    for section in sections:
        coords = [(sx, *section[j]) for sx, j in ((-42, 0), (42, 0), (42, 1), (-42, 1))]
        rows.append((coords, lambda j: "ffbe66" if j < 2 else "df812e"))
    curl.loft(block @ move(44, 8, 157), rows)
    curl.emit()

    p = Piece("cheese__ostehovel", steel)
    # Hollow slot between the lifted cutting lip and the heel, with polished shoulders.
    mat = move(133, 5, 38) @ turn(0.27)
    edge = "93aabb"
    bright = "f4fbff"

    def body(points, height):
        p.loft(
            mat,
            [
                ([(x, y, z) for x, y, z in points], edge),
                ([(x, y, z + height) for x, y, z in points], bright),
            ],
            smooth=False,
        )

    body(
        [
            (-12, 0, 14),
            (12, 0, 14),
            (39, 18, 12),
            (57, 34, 11),
            (64, 45, 10),
            (64, 56, 10),
            (-64, 56, 10),
            (-64, 45, 10),
            (-57, 34, 11),
            (-39, 18, 12),
        ],
        5,
    )
    for x in (-64, 53):
        body([(x, 55, 10), (x + 11, 55, 10), (x + 11, 75, 7), (x, 75, 7)], 5)
    body(
        [
            (-64, 74, 7),
            (64, 74, 7),
            (64, 127, 1),
            (60, 140, 0),
            (51, 145, 0),
            (-51, 145, 0),
            (-60, 140, 0),
            (-64, 127, 1),
        ],
        5,
    )
    body([(-52, 65, 17), (52, 65, 17), (53, 75, 8), (-53, 75, 8)], 3)
    grip = mat @ move(0, 8, 18) @ turn(pi / 2, "X")
    p.lathe(
        grip,
        16,
        [
            (0, 10, edge),
            (19, 10, bright),
            (20, 14, gold),
            (26, 14, gold),
            (27, 15, "432618"),
            (42, 13, "713718"),
            (130, 18, "8f4020"),
            (145, 18, "572610"),
            (147, 18, gold),
            (151, 18, gold),
            (152, 18, "4f2412"),
            (160, 14, "8b461d"),
            (162, 7, "602d11"),
        ],
    )
    p.emit()


def cake():
    platter("cake", 250, True)
    for i in range(3):
        sponge = Piece(f"cake__layer{i}", baked)
        z = 94 + i * 73
        sponge.lathe(
            move(z=z),
            48,
            [
                (0, 180, "994214"),
                (4, 187, "b2571f"),
                (10, 190, "dc8935"),
                (19, 191, "f9ba64"),
                (40, 190, "f8af4d"),
                (45, 188, "bd6127"),
                (49, 184, "a64c18"),
            ],
        )
        if i != 2:
            sponge.lathe(
                move(z=z),
                48,
                [
                    (46, 186, "edcc91"),
                    (51, 194, white),
                    (55, 195, white),
                    (59, 188, "ffdfb2"),
                    (59, 187, "a50c19"),
                    (63, 191, red),
                    (66, 188, "ae081e"),
                    (67, 187, "efd9bc"),
                    (70, 194, white),
                    (74, 194, white),
                    (79, 187, "e0b986"),
                ],
            )
        sponge.emit()

    icing = Piece("cake__icing", glaze)
    rings = []
    # Vary the drip depth instead of stamping the same scallop around the cake.
    for r, z, f, c in [
        (182, 277, 1, "e9c498"),
        (191, 274, 1, "f2d3ac"),
        (196, 277, 1, white),
        (197, 283, 0.92, white),
        (197, 301, 0, white),
        (193, 308, 0, white),
        (186, 311, 0, white),
    ]:
        pts = []
        for a in circle(84):
            drip = (16 + 8 * sin(5 * a) + 5 * sin(3 * a)) * (
                0.5 + 0.5 * cos(14 * a)
            ) ** 1.5
            pts.append((r * cos(a), r * sin(a), z - drip * f))
        rings.append((pts, c))
    icing.loft(move(), rings)
    icing.lathe(move(z=310), 40, [(0, 103, "9c0522"), (4, 101, red), (6, 96, "c7112b")])
    icing.emit()

    for i, a in enumerate(circle(8)):
        p = Piece(f"cake__topping{i}", glaze)
        berry = turn(a) @ move(148, 0, 307)
        strawberry(p, berry @ turn(0.2, "Y"), 31)
        rosette(p, turn(a + pi / 8) @ move(154, 0, 307), 62, 31)
        rosette(p, turn(a) @ move(99, 0, 309), 32, 23)
        for j in range(3):
            blueberry(
                p, turn(a + j * pi / 12) @ move(59 + rng.uniform(-6, 6), 0, 323), 14
            )
        for j in (-1, 1):
            blueberry(p, berry @ move(30, j * 29, 13), 13)
        p.emit()

    p = Piece("cake__flag", glaze)
    mat = move(-65, -2, 311) @ turn(0.12)
    p.lathe(
        mat,
        12,
        [
            (0, 4, "b47226"),
            (191, 4, "f7c75e"),
            (192, 8, "b26a21"),
            (199, 11, gold),
            (205, 9, "f6c75a"),
            (209, 4, gold),
        ],
    )
    # 6:1:2:1:12 split along the length. Each side has the same stitched cross.
    xs = [0, 2, 4, 6, 7, 9, 10, 12, 14, 16, 18, 20, 22]
    ys = [0, 6, 7, 9, 10, 16]

    def corner(x, y):
        return (
            x * 8,
            14 * sin(0.42 * x + 0.05 * y) * x / 22,
            51 + y * 8 + 6 * sin(0.43 * x) * x / 22,
        )

    for x, u in zip(xs, xs[1:]):
        for y, v in zip(ys, ys[1:]):
            c = (
                "072c59"
                if x == 7 or y == 7
                else "fffafa"
                if x in (6, 9) or y in (6, 9)
                else "db0f31"
            )
            pts = [corner(x, y), corner(u, y), corner(u, v), corner(x, v)]
            p.face(p.loop(mat, pts, c))
            p.face(p.loop(mat, pts[::-1], c))
    p.emit()


waffles()
cheese()
cake()

for kind in ("waffles", "cheese", "cake"):
    meshes = [o.data for o in bpy.data.objects if o.name.startswith(kind + "__")]
    tris = sum(len(m.loop_triangles) for m in meshes)
    print(kind, len(meshes), "pieces", tris, "triangles")
    assert tris <= 20000

out = Path(__file__).resolve().parents[2] / "public" / "hytta" / "food.glb"
out.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=str(out),
    export_format="GLB",
    export_yup=True,
    export_vertex_color="ACTIVE",
    export_animations=False,
)
assert out.stat().st_size < 1_800_000
