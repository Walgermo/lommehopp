"""Blender 5.3 | blender -b --factory-startup -t 2 -P tools/hytta/jul.py

Julemiddag. Work in mm. Each kind__part node can detach independently.
Vertex paint supplies gradients, browned edges and flecks at both LODs.
"""
from math import cos, sin, pi, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector, Matrix

bpy.ops.wm.read_factory_settings(use_empty=True)
rng = Random(2412)


def finish(name, rough, metal=0):
    m = bpy.data.materials.new(name)
    inp = m.node_tree.nodes["Principled BSDF"].inputs
    inp["Base Color"].default_value = (1, 1, 1, 1)
    inp["Roughness"].default_value = rough
    inp["Metallic"].default_value = metal
    m.use_backface_culling = True
    return m


china = finish("Julestell", 0.23)
baked = finish("Stekeskorpe", 0.45)
leaf = finish("Granbar", 0.68)
silver = finish("Bestikk", 0.24, 0.83)
glass = finish("Krystall", 0.15, 0.14)
wax = finish("Stearin", 0.52)


def at(x=0, y=0, z=0, a=0):
    return Matrix.Translation((x, y, z)) @ Matrix.Rotation(a, 4, "Z")


def tilt(a, axis="Y"):
    return Matrix.Rotation(a, 4, axis)


def circle(n):
    return [tau * i / n for i in range(n)]


class Piece:
    def __init__(self, name, mat=china):
        self.name = name
        self.mat = mat
        self.v = []
        self.f = []
        self.col = []
        self.smooth = []

    def loop(self, t, pts, col):
        first = len(self.v)
        for i, p in enumerate(pts):
            self.v.append(t @ Vector(p) * 0.001)
            self.col.append(col(i) if callable(col) else col)
        return list(range(first, len(self.v)))

    def face(self, f, smooth=False):
        self.f.append(f)
        self.smooth.append(smooth)

    def leaf(self, ids):
        # Separate vertices keep the GLB exporter from dropping the back
        # as a duplicate polygon. Hytta renders opaque front faces only.
        self.face(ids)
        start = len(self.v)
        for i in [ids[0], *reversed(ids[1:])]:
            self.v.append(self.v[i].copy())
            self.col.append(self.col[i])
        self.face(list(range(start, len(self.v))))

    def connect(self, a, b, smooth=True):
        for i in range(len(a)):
            self.face([a[i - 1], a[i], b[i], b[i - 1]], smooth)

    def loft(self, t, layers, smooth=True, top=True):
        last = None
        for pts, c in layers:
            ids = self.loop(t, pts, c)
            if last is None:
                self.face(ids[::-1])
            else:
                self.connect(last, ids, smooth)
            last = ids
        if top:
            self.face(last)
        return last

    def lathe(self, t, profile, n=10):
        self.loft(
            t,
            [
                ([(r * cos(a), r * sin(a), z) for a in circle(n)], c)
                for z, r, c in profile
            ],
        )

    def berry(self, t, x, y, z, colors, n=7):
        self.loft(
            t,
            [
                ([(x * r * cos(a), y * r * sin(a), z * h) for a in circle(n)], color)
                for (r, h), color in zip(
                    ((0.42, -0.94), (0.95, -0.34), (0.95, 0.33), (0.42, 0.95)), colors
                )
            ],
        )

    def emit(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.v, [], self.f)
        mesh.materials.append(self.mat)
        attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="POINT")
        for v, c in zip(attr.data, self.col):
            v.color_srgb = (*(x / 255 for x in bytes.fromhex(c)), 1)
        for poly, s in zip(mesh.polygons, self.smooth):
            poly.use_smooth = s
        mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)


def blister(p, t, w, d, h, shade, lit):
    base = p.loop(t, [(w, 0, -h), (0, d, -h), (-w, 0, -h), (0, -d, -h)], shade)
    peak = p.loop(t, [(0, 0, h)], lit)[0]
    for i in range(4):
        p.face([base[i - 1], base[i], peak])


# Red festive band, two fine gilt circles, glazed ivory. Model curved
# porcelain sectors with fracture faces instead of spinning a whole plate.
def plate(name, w, d, h, steps):
    profile = [
        (0.04, 0.0, "bcad9c"),
        (0.65, 0.0, "d3c7ab"),
        (0.98, 0.72, "efe6da"),
        (1, 0.94, "cd801c"),
        (0.986, 1, "ffe282"),
        (0.946, 0.98, "faf0d8"),
        (0.921, 0.93, "9a0c22"),
        (0.878, 0.84, "c41730"),
        (0.863, 0.8, "f8d999"),
        (0.813, 0.65, "fffaf0"),
        (0.66, 0.28, "fff6e2"),
        (0.04, 0.28, "c6b5a6"),
    ]
    for j in range(3):
        p = Piece(name + "__rim" + str(j))
        prev = None
        for i in range(steps + 1):
            a = tau * (j + i / steps) / 3
            ids = p.loop(
                at(),
                [
                    (
                        w * r * cos(a + 0.11 * (1 - r)),
                        d * r * sin(a + 0.11 * (1 - r)),
                        h * z,
                    )
                    for r, z, c in profile
                ],
                lambda k: profile[k][2],
            )
            if prev is not None:
                p.connect(ids, prev)
            else:
                p.face(ids)
            prev = ids
        p.face(prev[::-1])
        if j == 0:
            p.lathe(at(), [(0, 0.05 * w, "bcad9c"), (0.28 * h, 0.05 * w, "c6b5a6")], 9)
        p.emit()


def bevel(w, d, r, z):
    return [
        (x, y, z)
        for x, y in [
            (w, d - r),
            (w - r, d),
            (-w + r, d),
            (-w, d - r),
            (-w, -d + r),
            (-w + r, -d),
            (w - r, -d),
            (w, -d + r),
        ]
    ]


# Separated cuts share the same arched roast profile. Every scoring cut
# reveals a thin strip of dark rind between blistered squares of crackling.
def roast(p, t, width, depth, height, nx, ny):
    w, d = width / 2, depth / 2
    rings = []
    for k, (z, r, c) in enumerate(
        [
            (0, 0.78, "582114"),
            (0.08, 0.96, "8f391a"),
            (0.24, 1, "c3704c"),
            (0.29, 1, "ffd194"),
            (0.34, 1, "f8bd87"),
            (0.41, 1, "762908"),
            (0.63, 0.99, "aa431f"),
            (0.67, 1, "ffe1a5"),
            (0.77, 1, "f3a359"),
            (0.84, 1, "76220b"),
        ]
    ):
        pts = bevel(w * r, d * r, w * 0.14, z * height)
        rings.append(
            (
                [
                    (x, y, h + height * 0.025 * sin(0.9 * k + i * 2.1))
                    for i, (x, y, h) in enumerate(pts)
                ],
                c,
            )
        )
    p.loft(t, rings)
    for i in range(nx):
        for j in range(ny):
            x = (i + 0.5) * width / nx - w
            y = (j + 0.5) * depth / ny - d
            a = width / nx * 0.496
            b = depth / ny * 0.496
            crown = height * (
                0.114 + 0.071 * cos(pi * y / depth) + rng.uniform(-0.021, 0.041)
            )
            scorch = rng.choice(["631903", "902f03", "a33201", "652104"])
            glint = rng.choice(["e88321", "bf4803", "f4a43a", "d66915", "ed7918"])
            tile = t @ at(x, y, height * 0.815, rng.uniform(-0.055, 0.055))
            ids = p.loft(
                tile,
                [
                    (bevel(a, b, a * 0.26, 0), "461703"),
                    (bevel(a * 0.96, b * 0.97, a * 0.24, crown * 0.59), scorch),
                    (
                        [
                            (x, y, z + rng.uniform(-0.12, 0.08) * crown)
                            for x, y, z in bevel(
                                a * 0.76, b * 0.78, a * 0.21, crown * 0.9
                            )
                        ],
                        lambda k: rng.choice([glint, glint, "9f3803", "ed8015"]),
                    ),
                ],
                top=False,
            )
            peak = p.loop(
                tile,
                [
                    (
                        a * rng.uniform(-0.2, 0.2),
                        b * rng.uniform(-0.18, 0.18),
                        crown * 1.08,
                    )
                ],
                rng.choice([glint, "d45f05", "ffab3f", "a04304"]),
            )[0]
            for k in range(len(ids)):
                p.face([ids[k - 1], ids[k], peak], True)
            if (i + j) % 2:
                for _ in range(2):
                    px = a * rng.uniform(-0.5, 0.48)
                    py = b * rng.uniform(-0.52, 0.45)
                    blister(
                        p,
                        tile @ at(px, py, crown * 1.01),
                        a * 0.23,
                        b * 0.19,
                        crown * 0.16,
                        "a74804",
                        "ffce5f",
                    )


def sprig(p, t, length, green):
    for i in range(6):
        for side in (-1, 1):
            tr = t @ at(i * length * 0.125, 0, 0, side * (1.16 - i * 0.13))
            ids = p.loop(
                tr,
                [
                    (0, 0, 0),
                    (0.15 * length, -0.045 * length, 0.05 * length),
                    (0.36 * length, 0, 0.1 * length),
                    (0.15 * length, 0.045 * length, 0.04 * length),
                ],
                lambda k: green[k],
            )
            p.leaf(ids)


def cabbage(p, t, size, n):
    p.berry(t, size, size * 0.82, size * 0.53, ["45072c", "6d0b40", "861039", "b82061"])
    for j in range(n):
        a = 2.4 * j
        r = size * 0.62 * (j / n) ** 0.5
        tr = t @ at(
            r * cos(a), r * 0.86 * sin(a), size * (0.51 - 0.21 * j / n), a + 1.5
        )
        p.loft(
            tr,
            [
                (
                    [
                        (
                            k * 0.28 * size,
                            size * (0.08 * sin(4 * k + j) + w),
                            size * (0.06 * cos(2 * k + j) + z),
                        )
                        for w, z in [(0, -0.055), (0.085, 0.036), (-0.085, 0.068)]
                    ],
                    rng.choice(["ae1545", "cd2559", "801234", "f06583"]),
                )
                for k in [-1, 0, 1]
            ],
        )


def sausage(p, t, length, radius):
    layers = []
    for f, r in [
        (0, 0.25),
        (0.05, 0.8),
        (0.16, 1),
        (0.4, 1),
        (0.6, 1),
        (0.85, 1),
        (0.96, 0.75),
        (1, 0.28),
    ]:
        layers.append(
            (
                [
                    (
                        f * length,
                        r * radius * cos(a) + sin(f * pi) * radius * 0.55,
                        r * radius * sin(a),
                    )
                    for a in circle(8)
                ],
                lambda k: [
                    "a0360d",
                    "e98e4c",
                    "ffbc64",
                    "c7531b",
                    "842c0c",
                    "63200c",
                    "651909",
                    "77240e",
                ][k],
            )
        )
    p.loft(t, layers)


potato = ["be6514", "e6a337", "fadd6f", "fff6bb"]
meat = ["461605", "712707", "a04518", "c37428"]
berry = ["60041c", "a50023", "da0520", "ff6252"]
herb = ["284413", "347224", "afca33", "6e9b23"]


def platter():
    plate("ribbe", 500, 370, 91, 12)
    for i in range(4):
        p = Piece("ribbe__cut" + str(i), baked)
        t = at(
            (i - 1.5) * 130, 10 + 16 * sin(i * 2), 30 + 3 * cos(i * 2), 0.027 * sin(i)
        ) @ tilt((i - 1.5) * 0.028)
        roast(p, t, 125, 342, 291 + 21 * sin(i), 2, 5)
        if i == 2:
            sprig(p, t @ at(-80, -38, 321, 0.56), 155, herb)
        p.emit()
    for i in range(2):
        p = Piece("ribbe__potet" + str(i), baked)
        for x, y, z in [
            [(315, 52, 104), (362, -33, 96)],
            [(286, -89, 96), (337, 136, 105), (340, 16, 172)],
        ][i]:
            t = at(x, y, z, x) @ tilt(0.28)
            p.berry(t, 78, 56, 62, potato)
            for k in range(7):
                tr = t @ at(27 * sin(k * 2.4), 15 * cos(k * 2.4), 59, k)
                ids = p.loop(
                    tr, [(-6, -3, 0), (5, -3, 1), (6, 4, 0), (-5, 3, 0)], herb[k % 4]
                )
                p.leaf(ids)
        p.emit()
    p = Piece("ribbe__medister", baked)
    for x, y, z in [
        (-348, -53, 108),
        (-296, -138, 107),
        (-324, 61, 104),
        (-345, 4, 171),
    ]:
        p.berry(at(x, y, z), 66, 67, 58, meat, 8)
        for j in range(8):
            a = 2.4 * j
            t = at(x, y, z, a) @ tilt(0.19 + 0.14 * j) @ at(0, 0, 57, a)
            blister(p, t, 15, 10, 8, "6c2508", "c37428")
    p.emit()
    p = Piece("ribbe__julepoelse", baked)
    sausage(p, at(-155, -212, 95, -0.03), 310, 48)
    sausage(p, at(-96, -254, 144, 0.1), 278, 44)
    p.emit()
    p = Piece("ribbe__roedkaal", baked)
    cabbage(p, at(-83, 203, 94), 115, 15)
    cabbage(p, at(100, 205, 98), 118, 13)
    p.emit()
    for j, t in enumerate([at(-217, -202, 104, 0.45), at(233, -202, 98, 1.9)]):
        p = Piece("ribbe__tyttebaer" + str(j))
        sprig(p, t @ at(-40, 0, 22, 2.9), 124, herb)
        for i in range(7):
            p.berry(
                t @ at(49 * sin(i * 2.4), 33 * cos(i * 2.4), 20 + 12 * sin(i * 4)),
                20,
                20,
                21,
                berry,
                5,
            )
        p.emit()


def service():
    plate("julplate", 205, 205, 42, 7)
    p = Piece("julplate__svor", baked)
    roast(p, at(-52, 3, 14, -0.25), 120, 206, 119, 2, 3)
    p.emit()
    p = Piece("julplate__potet", baked)
    for pos in [(58, 66, 53), (111, 14, 55), (58, -21, 53)]:
        p.berry(at(*pos), 43, 40, 39, potato, 6)
    p.emit()
    p = Piece("julplate__siderett")
    cabbage(p, at(56, -89, 48), 59, 6)
    for x, y in [(112, -81), (85, -45), (99, -59)]:
        p.berry(at(x, y, 66), 15, 15, 15, berry, 5)
    p.emit()
    for side, name in [(-1, "fork"), (1, "knife")]:
        p = Piece("julplate__utensil_" + name, silver)
        t = at(side * 231, 0, 0)
        p.loft(
            t,
            [
                (bevel(13, 102, 5, 0), "5e6672"),
                (bevel(14, 102, 6, 7), "bd9955"),
                (bevel(10, 99, 4, 11), "ffeaa8"),
            ],
        )
        if side < 0:
            p.loft(
                t @ at(0, 94, 5),
                [(bevel(19, 21, 4, 0), "78869a"), (bevel(19, 21, 4, 8), "e6f7ff")],
            )
            for x in [-16, -5, 5, 16]:
                p.loft(
                    t @ at(x, 135, 9),
                    [(bevel(3, 24, 2, 0), "939d9f"), (bevel(2, 24, 1, 4), "ffffff")],
                )
        else:
            p.loft(
                t @ at(0, 128, 5),
                [
                    (
                        [
                            (-18, -52, z),
                            (10, -52, z),
                            (10, 49, z),
                            (0, 49, z),
                            (-14, 38, z),
                        ],
                        c,
                    )
                    for z, c in [(0, "657885"), (7, "f9f9fb")]
                ],
            )
        p.emit()


def goblet():
    p = Piece("julglass__foot", glass)
    p.lathe(
        at(),
        [(0, 58, "8698ac"), (4, 64, "e6ffff"), (9, 57, "afcce7"), (12, 16, "a1b4c1")],
        10,
    )
    p.emit()
    p = Piece("julglass__stem", glass)
    p.lathe(
        at(),
        [
            (10, 16, "8290a3"),
            (29, 7, "fffbea"),
            (107, 6, "97c1dd"),
            (123, 22, "fffaf4"),
        ],
        6,
    )
    p.emit()
    # Cut crystal facets hold reflected highlights even without transmission.
    p = Piece("julglass__saft", glass)
    p.lathe(
        at(),
        [
            (121, 22, "687788"),
            (140, 55, "53132f"),
            (194, 80, lambda k: "ec4460" if k % 6 == 2 else "980424"),
            (247, 75, "980722"),
            (252, 75, "ed3753"),
            (253, 68, "760622"),
        ],
        14,
    )
    p.emit()
    for i in range(3):
        p = Piece("julglass__lip" + str(i), glass)
        last = None
        for j in range(6):
            a = (i * 5 + j) * tau / 15
            pts = [
                (75, 251, "ad2034"),
                (67, 307, "d2ad61"),
                (65, 310, "fff0ba"),
                (61, 309, "e2c17d"),
                (69, 251, "a63a50"),
            ]
            ids = p.loop(
                at(),
                [(r * cos(a), r * sin(a), z) for r, z, c in pts],
                lambda k: "f2eee0" if k == 0 and j == 2 else pts[k][2],
            )
            if last is not None:
                p.connect(ids, last)
            else:
                p.face(ids)
            last = ids
        p.face(last[::-1])
        p.emit()


def arrangement():
    p = Piece("jullys__holder", silver)
    p.lathe(
        at() @ Matrix.Diagonal((1, 0.72, 1, 1)),
        [
            (0, 185, "522410"),
            (16, 200, "d3801c"),
            (55, 246, "91451b"),
            (64, 249, "ffdb84"),
            (67, 211, "b86828"),
        ],
        14,
    )
    p.emit()
    for i in range(4):
        p = Piece("jullys__gran" + str(i), leaf)
        for j in range(4):
            a = i * pi / 2 + j * pi / 8
            t = at(0, 0, 52, a) @ Matrix.Diagonal((1 - 0.29 * sin(a) ** 2, 1, 1, 1))
            sprig(
                p, t @ at(35, 0, 0, 0.18), 252, ["09311f", "16513c", "377850", "216645"]
            )
            if j % 2 == 0:
                sprig(
                    p,
                    t @ at(26, 0, 20, -0.17) @ tilt(-0.28),
                    204,
                    ["052921", "0e4523", "4d9051", "256039"],
                )
        p.emit()
    for i, (x, y, h) in enumerate([(-117, -12, 300), (0, 64, 410), (103, -48, 245)]):
        p = Piece("jullys__flame" + str(i), wax)
        t = at(x, y, 62)
        p.lathe(
            t,
            [
                (0, 45, "6c0718"),
                (79, 46, "bf0321"),
                (h - 6, 46, "e91f27"),
                (h, 43, "fe6a35"),
                (h - 5, 23, "fd9834"),
            ],
            10,
        )
        p.lathe(t, [(h - 6, 4, "331708"), (h + 11, 3, "38160c")], 5)
        p.loft(
            t,
            [
                ([(x + r * cos(a), r * sin(a), h + z) for a in circle(6)], c)
                for x, r, z, c in [
                    (0, 7, 6, "ff912b"),
                    (0, 16, 22, "fff5be"),
                    (2, 12, 37, "ffe38a"),
                    (-6, 1, 68, "ffe26c"),
                ]
            ],
        )
        p.emit()
    for j in range(3):
        p = Piece("jullys__kule" + str(j), glass)
        for k in range(3):
            a = (j * 3 + k) * tau / 9
            t = at(cos(a) * 204, sin(a) * 154, 111 + 8 * sin(a * 5), a)
            color = (
                ["5f0019", "a7031d", "df1432", "ff6148"]
                if k % 2
                else ["7f460d", "d2830b", "f7ba37", "fff189"]
            )
            p.berry(t, 35, 35, 35, color, 6)
        p.emit()


def gravy():
    p = Piece("saus__foot", china)
    stretch = Matrix.Diagonal((1, 0.72, 1, 1))
    p.lathe(
        stretch,
        [(0, 88, "bfae98"), (13, 95, "ffd775"), (23, 73, "e0d1b5"), (62, 50, "f6e6dc")],
        12,
    )
    p.emit()
    for j in range(3):
        p = Piece("saus__porcelain" + str(j))
        last = None
        for k in range(7):
            a = tau * (j * 6 + k) / 18
            tip = max(0, cos(a)) ** 8
            prof = [
                (0.15, 47, "aaa28b"),
                (0.81, 76, "e2dccf"),
                (0.96, 131, "fff5e6"),
                (0.96, 155, "a31a25"),
                (1, 171, "fff5df"),
                (1.03, 184, "ffce6d"),
                (0.97, 191, "f6d394"),
                (0.89, 163, "fff8ed"),
                (0.7, 81, "ded0ba"),
                (0.15, 63, "ac9081"),
            ]
            ids = p.loop(
                at(),
                [
                    (
                        r * cos(a) * (144 + 70 * tip * r),
                        r * sin(a) * 115,
                        z + 42 * tip * r**3,
                    )
                    for r, z, c in prof
                ],
                lambda n: prof[n][2],
            )
            if last is not None:
                p.connect(ids, last)
            else:
                p.face(ids)
            last = ids
        p.face(last[::-1])
        p.emit()
    p = Piece("saus__sjy", baked)
    p.lathe(
        stretch,
        [
            (66, 85, "351205"),
            (150, 140, "4d1708"),
            (155, 135, "943b09"),
            (151, 127, "481700"),
        ],
        18,
    )
    p.emit()
    p = Piece("saus__handle", china)
    t = at(-119, 0, 128) @ tilt(pi / 2, "X")
    p.loft(
        t,
        [
            (
                [
                    (r * cos(a), r * sin(a), 11 * sin(b))
                    for b in circle(7)[::-1]
                    for r in [60 + 11 * cos(b)]
                ],
                lambda k: "ffcd65" if k == 0 else "f5edde",
            )
            for a in [1.1 + i * 0.39 for i in range(11)]
        ],
    )
    p.emit()


platter()
service()
goblet()
arrangement()
gravy()

budgets = {
    "ribbe": 6000,
    "julplate": 2050,
    "julglass": 600,
    "jullys": 2400,
    "saus": 1000,
}
for kind, budget in budgets.items():
    meshes = [o.data for o in bpy.data.objects if o.name.startswith(kind + "__")]
    tris = sum(len(m.loop_triangles) for m in meshes)
    print(kind, len(meshes), "pieces", tris, "triangles")
    assert 6 <= len(meshes) <= 14 and tris <= budget

out = Path(__file__).resolve().parents[2] / "public" / "hytta" / "jul.glb"
bpy.ops.export_scene.gltf(
    filepath=str(out),
    export_format="GLB",
    export_yup=True,
    export_vertex_color="ACTIVE",
    export_animations=False,
)
