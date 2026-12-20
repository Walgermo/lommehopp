"""Blender 5.3 | blender -b --factory-startup -t 2 -P tools/hytta/jul.py

Julemiddag. Work in mm. Each kind__part node can detach independently.
Vertex paint supplies gradients, browned edges and flecks at both LODs.
"""
from math import cos, sin, pi, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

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
glass = finish("Krystall", 0.065)
drink = finish("Julebrus", 0.18)
ornament = finish("Julekule", 0.18, 0.62)
sauce = finish("BrunSaus", 0.27)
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
                    ((0.30, -0.96), (0.96, -0.32), (0.96, 0.32), (0.30, 0.96)), colors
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


def color(c, value):
    return bytes(max(0, min(255, round(k * value))) for k in bytes.fromhex(c)).hex()


def signpow(u, p):
    return abs(u) ** p if u >= 0 else -abs(u) ** p


def blister(p, t, w, d, h, shade, lit):
    base = p.loop(t, [(w * cos(a), d * sin(a), -h) for a in circle(4)], shade)
    edge = p.loop(
        t,
        [(w * 0.87 * cos(a), d * 0.87 * sin(a), 0.55 * h) for a in circle(4)],
        lambda k: color(lit, rng.uniform(0.66, 1)),
    )
    p.connect(base, edge)
    tip = p.loop(t, [(0, 0, h)], lit)[0]
    for k in range(4):
        p.face([edge[k - 1], edge[k], tip], True)


def potato_piece(p, t, w, d, h, large):
    rings = []
    for i, a in enumerate([-0.48, -0.31, -0.09, 0.095, 0.32, 0.47]):
        c = ["a85c0f", "d78721", "e6ad44", "f5d57c", "ffe6aa", "ffdf86"][i]
        rings.append(
            (
                [
                    (
                        w * cos(a * pi) * cos(b) * (1 + 0.08 * sin(5 * b + i)),
                        d * cos(a * pi) * sin(b),
                        h * sin(a * pi) * rng.uniform(0.94, 1.04),
                    )
                    for b in circle(10 if large else 7)
                ],
                lambda k, c=c: color(c, rng.uniform(0.78, 1.08)),
            )
        )
    p.loft(t, rings)
    for _ in range(10 if large else 4):
        tr = (
            t
            @ at(a=rng.random() * tau)
            @ tilt(rng.random() * 0.93)
            @ at(z=h * 0.99, a=rng.random() * tau)
        )
        ids = p.loop(
            tr, [(-5, -2, 0), (3, -3, 1), (6, 3, 0), (-4, 2, 0)], rng.choice(herb)
        )
        p.leaf(ids)


def roast(p, t, width, depth, height, nx, ny, edge=0):
    w, d = width / 2, depth / 2
    hero = nx > 2
    phase = rng.random() * tau

    def top(u, v):
        # Rendered fat domes in the middle and curls up at the scored edges.
        return (
            0.86
            - 0.165 * v * v
            - 0.064 * u * u
            - 0.059 * edge * u
            + 0.024 * sin(7 * v + u + phase)
            + 0.018 * cos(9 * u - 3 * v + phase)
        )

    def bend(u, v):
        return (
            w
            * (
                u * (1 - 0.124 * abs(v) ** 5)
                + 0.092 * sin(4 * v + phase)
                + 0.022 * cos(12 * v)
            ),
            d * (v * (1 - 0.116 * abs(u) ** 5) + 0.047 * cos(5 * u + phase)),
        )

    # The exposed end is caramelized. The interior cut faces have pale
    # muscle fibres interspersed with tapered ribbons of rendered fat.
    rings = []
    widths = [0.73, 0.89, 0.94, 0.97, 0.99, 1, 0.99, 0.97, 0.99, 1, 0.99, 0.98, 0.98]
    levels = [0, 0.065, 0.18, 0.24, 0.27, 0.31, 0.4, 0.49, 0.55, 0.59, 0.68, 0.76, 0.81]
    cut = [
        "522210",
        "89411e",
        "bc8660",
        "deb890",
        "f7d59e",
        "c48a58",
        "945237",
        "ba7852",
        "e2a66b",
        "e9bb83",
        "f3c989",
        "a45621",
        "57210b",
    ]
    skin = [
        "321506",
        "602509",
        "86310b",
        "95370a",
        "bb5c1c",
        "9e3808",
        "742506",
        "85300b",
        "b55419",
        "cb701c",
        "dd8635",
        "883504",
        "361402",
    ]
    n = 44 if hero else 28
    for j, z in enumerate(levels):
        points = []
        paint = []
        for a in circle(n):
            # Sample by polar angle so the cut faces retain fibres across
            # the middle rather than bunching them all into the corners.
            norm = (cos(a)**6 + sin(a)**6)**(-1/6)
            u, v = norm*cos(a), norm*sin(a)
            crust = abs(v) > .945 + .025*sin(7*u+phase) or edge * u > 0.91
            span = widths[j] * (
                1.015 + 0.042 * sin(4 * a + phase + z * 4)
                + 0.081 * sin(3.85*z) + rng.uniform(-0.026, 0.026)
            )
            x, y = bend(u * span, v * span)
            fat = (
                0.043 * sin(4 * a + phase + z * 7)
                + 0.037 * cos(7 * a + phase - z * 5)
                + 0.014 * sin(13 * a + z * 10)
            )
            zz = z + z * (top(u, v) - 0.83) + fat * (1 - abs(z - 0.43) * 2)
            points.append((x, y, height * max(0, zz + rng.uniform(-0.018, 0.018))))
            shade = skin[j] if crust else cut[j]
            if j in (2, 3, 4, 5, 6, 7, 8) and not crust:
                # Tiny longitudinal streaks at the cut ends suggest pulled fibres.
                tint = sin(16 * a + 4 * z + phase)
                shade = color(shade, 0.87 + 0.23 * tint)
            if crust:
                # A dark, sticky edge and a streak of rendered fat descend
                # from each scored cut. Keep the sear away from the flesh.
                glaze = cos(3*pi*u+phase+.63*sin(z*8))
                shade = color(shade, 1.08 + .28*glaze)
                if j in (8, 9, 10) and glaze > .81:
                    shade = "eb9650"
            if (
                not crust
                and j in (3, 4, 5, 9, 10)
                and sin(3 * a + phase + z * 8) < -0.4
            ):
                shade = cut[j - 2]
            paint.append(color(shade, rng.uniform(0.73, 1.19)))
        rings.append((points, lambda k, paint=paint: paint[k]))
    p.loft(t, rings)
    # Small islands of blistered, caramelised fat along the two ends.
    # Anchor on the deformed surface instead of the nominal cuboid.
    for side in (-1, 1):
        for j in (4, 8, 10):
            for offset in (-3, 0, 3):
                k = (side*n//4 + offset + j%3) % n
                center = rings[j][0][k]
                r = w*rng.uniform(.041, .091)
                tr = t @ at(*center) @ tilt(-side*pi/2, "X")
                blister(p, tr, r*1.35, r*.69, r*.67, "6e2206",
                        rng.choice(["ea8431", "b54d08", "f5b465"]))
    # Each knife cut has irregular shoulders around a deep brown groove.
    # Smaller bubbles sit proud of the skin, even along the outside edges.
    for i in range(nx):
        for j in range(ny):
            u = (i + 0.5) * 2 / nx - 1
            v = (j + 0.5) * 2 / ny - 1
            crown = rng.uniform(0.067, 0.134)
            turn = rng.uniform(-0.12, 0.12)
            shift = rng.uniform(-0.12, 0.12)
            pale = rng.choice(
                ["eea04b", "f6ae48", "efa433", "b6530c", "dd7118", "b94904"]
            )
            mid = rng.choice(["802804", "a63306", "c16b13", "b55314"])

            def point(q, r, z):
                ux = u + (q + turn * r + 0.052 * sin(j + i)) / nx
                vy = v + (r + shift * q + 0.061 * cos(i + j)) / ny
                vy += .126 * ux * (1 - vy * vy)
                x, y = bend(0.978 * ux, 0.967 * vy)
                return x, y, height * (top(ux, vy) + z * crown)

            layers = []
            for radius, z, c in [
                (1.08, -1.13, "501907"),
                (1.025, 0.06, "6c2204"),
                (0.965, 0.62, mid),
                (0.77, 0.92, pale),
                (0.4, 1, pale),
            ]:
                pts = []
                cols = []
                for a in circle(10 if hero else 8):
                    q = radius * signpow(cos(a), 0.57)
                    r = radius * signpow(sin(a), 0.57)
                    pts.append(point(q, r, z + rng.uniform(-0.13, 0.13)))
                    cols.append(color(c, rng.uniform(0.53, 1.19)))
                layers.append((pts, lambda k, cols=cols: cols[k]))
            p.loft(t, layers)
            for _ in range(3 if hero else 2):
                q, r = rng.uniform(-0.81, 0.81), rng.uniform(-0.81, 0.81)
                loc = point(q, r, 0.985 - 0.22 * max(abs(q), abs(r)) ** 2)
                size = rng.uniform(0.07, 0.29) * w / nx
                blister(
                    p,
                    t @ at(*loc),
                    size,
                    size * rng.uniform(0.72, 1.5),
                    size * 0.75,
                    "8b3a0a",
                    rng.choice(["ffc16b", "e68521", "8b3207", "ffac2a"]),
                )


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
        # Tiny hand-painted scallops around the border. Keep a crisp gold
        # key line on each side of the red band through mip changes.
        for i in range(steps):
            angle = tau * (j + (i + 0.5) / steps) / 3
            coords = []
            for theta, r, z in [
                (-0.028, 0.900, 0.899),
                (0, 0.880, 0.864),
                (0.028, 0.900, 0.899),
                (0, 0.921, 0.947),
            ]:
                a = angle + theta
                coords.append((w * r * cos(a), d * r * sin(a), z * h))
            ids = p.loop(at(), coords, "fdd685")
            p.face(ids)
        if j == 0:
            p.lathe(at(), [(0, 0.05 * w, "bcad9c"), (0.28 * h, 0.05 * w, "c6b5a6")], 9)
        p.emit()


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
    # Purple cabbage falls into a tangle of folded ribbons. Thin, bright
    # cut edges break up the silhouette and curl down the sides of the heap.
    p.berry(t, size*.9, size*.72, size*.47, ["300217", "530a2a", "661035", "6d0c40"])
    for j in range(n):
        a = 2.4 * j
        r = size * .83 * (j / n) ** .5
        tr = t @ at(r*cos(a), r*.86*sin(a), size*(.58-.4*(j/n)**2), a+1.5)
        length = rng.uniform(.31, .56) * size
        width = rng.uniform(.038, .092) * size
        shade = rng.choice(["781033", "ad1849", "9d1234", "5e072b"])
        # A triangular profile keeps a visible edge even seen end-on.
        layers = []
        for k in (-1, -.5, 0, .5, 1):
            y = size * (.15*sin(4*k+j) + .13*k*k)
            z = size * (.105*cos(3*k+j) - .15*k*k)
            roll = .81 * sin(k*2.3+j)
            layers.append(([
                (k*length, y+width*cos(roll+b), z+width*sin(roll+b))
                for b in (-.12, .12, pi)
            ], lambda i, k=k: color(shade, (1.45 if i==1 else .96) * (1-.18*k*k))))
        p.loft(tr, layers)


def sausage(p, t, length, radius):
    layers = []
    colors = [
        "7a2104",
        "bd5921",
        "db7928",
        "9f2e0b",
        "632405",
        "943411",
        "d9782e",
        "682007",
        "8a300d",
        "551208",
        "601c09",
        "752007",
    ]
    # A crimp on both ends. Only score the upper half of the casing,
    # opening pale seams of meat inside toasted lips of puckered skin.
    arch = rng.uniform(.49,.92)
    phase = rng.random() * tau
    for i, (f, r) in enumerate(
        [
            (0, 0.19),
            (0.026, 0.21),
            (0.049, 0.68),
            (0.11, 0.93),
            (0.17, 1),
            (0.24, 1),
            (0.25, 0.959),
            (0.27, 1),
            (0.42, 1),
            (0.43, 0.965),
            (0.45, 1),
            (0.59, 1),
            (0.60, 0.976),
            (0.62, 1),
            (0.80, 1),
            (0.86, 0.96),
            (0.94, 0.63),
            (0.966, 0.23),
            (1, 0.17),
        ]
    ):
        pts = []
        cols = []
        for k, a in enumerate(circle(12)):
            opening = max(0, sin(a+.16*sin(phase))) ** 1.5
            dx = .052 * cos(a) if .17 < f < .80 else 0
            if i in (5, 8, 11):
                dx -= .013 * opening
            if i in (7, 10, 13):
                dx += .013 * opening
            radius_gain = 1 + .023*sin(4*a+phase+f*7) + .014*cos(7*a+f*31)
            if i in (6, 9, 12):
                radius_gain -= .17 * opening
            if i in (5, 7, 8, 10, 11, 13):
                radius_gain += .036 * opening
            rr = r * radius * radius_gain
            pts.append(
                (
                    (f + dx) * length,
                    rr * cos(a) + sin(f * pi) * radius * arch,
                    rr * sin(a) + 0.2 * sin(pi * f) * radius,
                )
            )
            c = colors[k]
            if opening > .19:
                c = "ffc184" if i in (6, 9, 12) else "a54112"
            if opening > .25 and i in (5, 7, 8, 10, 11, 13):
                c = "692207"
            cols.append(color(c, rng.uniform(.8, 1.2)))
        layers.append((pts, lambda k, cols=cols: cols[k]))
    p.loft(t, layers)


berry = ["60041c", "a50023", "da0520", "ff6252"]
herb = ["284413", "347224", "afca33", "6e9b23"]


def apple(p, t):
    # A wedge cut through the blush side, with a pale core and red skin.
    layers = []
    for j, (y, r) in enumerate(
        [(-40, 0.76), (-31, 0.89), (0, 1), (31, 0.89), (40, 0.76)]
    ):
        pts = [(0, y, 2)]
        cols = ["d8932a"]
        for a in [-1.3, -1.18, -0.77, -0.38, 0, 0.4, 0.8, 1.19, 1.3]:
            pts.append((r * 76 * sin(a), y, 64 * r * cos(a)))
            cols.append(
                rng.choice(["ad0910", "e33011", "e7a124"])
                if j in (1, 2, 3)
                else "fbc06b"
            )
        layers.append((pts, lambda k, cols=cols: cols[k]))
    p.loft(t, layers)
    for s in [-1, 1]:
        pts = [(0, 40 * s, 2)] + [
            (0.68 * 76 * sin(a), 40.5 * s, 0.68 * 64 * cos(a))
            for a in [-1.3, -0.95, -0.45, 0, 0.45, 0.95, 1.3]
        ]
        ids = p.loop(t, pts, lambda k: "f7e9bc" if k else "b7822d")
        p.face(ids if s > 0 else ids[::-1])


def medister(p, t):
    layers = []
    for i in range(9):
        a = pi * (i + 0.25) / 8.5 - pi / 2
        pts = []
        cols = []
        for b in circle(12):
            r = rng.uniform(0.92, 1.12)
            pts.append(
                (r * 66 * cos(a) * cos(b), r * 67 * cos(a) * sin(b), 58 * sin(a) * r)
            )
            cols.append(
                rng.choice(
                    [
                        "6e2304",
                        "652203",
                        "341203",
                        "a65629",
                        "b05b28",
                        "a24d15",
                        "813319",
                    ]
                )
            )
        layers.append((pts, lambda k, cols=cols: cols[k]))
    p.loft(t, layers)
    for j in range(7):
        a = 2.4 * j
        tr = t @ at(a=a) @ tilt(0.19 + 0.18 * j) @ at(0, 0, 60, a)
        blister(p, tr, 11, 9, 6, "6c2508", "c37428")


def platter():
    plate("ribbe", 500, 370, 74, 20)
    for i in range(4):
        p = Piece("ribbe__cut" + str(i), baked)
        # Fan the outside cut slightly away from the main roast and rest
        # its upper edge against the next slice.
        x, y, z, yaw, pitch, h = [
            (-222, -19, 40, -0.285, -0.24, 176),
            (-86, 6, 34, -0.095, -0.065, 258),
            (54, 22, 41, -0.035, 0.069, 280),
            (191, 5, 37, 0.109, 0.172, 202),
        ][i]
        t = at(x, y, z, yaw) @ tilt(pitch)
        roast(p, t, 143, 343, h, 3, 6, -1 if i == 0 else 1 if i == 3 else 0)
        if i == 2:
            sprig(p, t @ at(-59, -16, 273, 0.36) @ tilt(0.14), 162, herb)
            sprig(p, t @ at(-58, -14, 273, -0.14) @ tilt(0.19), 117, herb)

        p.emit()
    for i in range(2):
        p = Piece("ribbe__potet" + str(i), baked)
        for x, y, z in [
            [(315, 52, 104), (362, -33, 96)],
            [(286, -89, 96), (337, 136, 105), (340, 16, 172)],
        ][i]:
            t = at(x, y, z, x) @ tilt(0.28)
            potato_piece(p, t, 71, 55, 59, True)

        p.emit()
    p = Piece("ribbe__medister", baked)
    for x, y, z in [
        (-348, -53, 108),
        (-296, -138, 107),
        (-324, 61, 104),
        (-345, 4, 171),
    ]:
        medister(p, at(x - 12, y + 12, z, x))

    p.emit()
    p = Piece("ribbe__julepoelse", baked)
    sausage(p, at(-162, -271, 75, 0.085), 310, 48)
    sausage(p, at(-118, -234, 155, -0.15) @ tilt(.11), 278, 44)
    p.emit()
    p = Piece("ribbe__roedkaal", baked)
    cabbage(p, at(-83, 203, 94), 115, 15)
    cabbage(p, at(100, 205, 98), 118, 13)
    p.emit()
    for j, t in enumerate([at(-216, -207, 94, 0.45), at(246, -187, 94, 1.9)]):
        p = Piece("ribbe__tyttebaer" + str(j))
        apple(p, t @ at(-33, 26, 5, 0.28) @ tilt(0.42, "X"))
        p.berry(
            t @ at(-47, 28, -6), 38, 41, 36, ["140b15", "290f1d", "351329", "572b36"], 8
        )
        sprig(p, t @ at(-60, 40, 24, 2.9), 124, herb)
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
    plate("julplate", 205, 205, 34, 11)
    p = Piece("julplate__svor", baked)
    roast(p, at(-48, -1, 18, -0.29) @ tilt(-0.11), 120, 206, 116, 2, 4, 1)
    p.emit()
    p = Piece("julplate__potet", baked)
    for pos in [(58, 66, 53), (111, 14, 55)]:
        potato_piece(p, at(*pos), 43, 40, 39, False)
    p.emit()
    p = Piece("julplate__medister", baked)
    medister(p, at(56, -14, 56) @ Matrix.Scale(0.72, 4))
    p.emit()
    p = Piece("julplate__siderett")
    cabbage(p, at(56, -89, 52), 59, 10)
    for x, y in [(112, -81), (85, -45), (99, -59)]:
        p.berry(at(x, y, 66), 15, 15, 15, berry, 5)
    p.emit()
    p = Piece("julplate__sjy", sauce)
    p.lathe(
        at(-8, 0, 11, 0.65) @ Matrix.Diagonal((1, 0.79, 1, 1)),
        [(0, 127, "541b06"), (2, 139, "713108"), (5, 114, "5a2403")],
        16,
    )
    p.emit()


def goblet():
    p = Piece("julglass__foot", glass)
    p.lathe(
        at(),
        [
            (0, 58, "becedb"),
            (1, 63, "ecf6fd"),
            (4, 63, "ffffff"),
            (7, 52, "c4d1d9"),
            (9, 21, "e4ecee"),
            (15, 8, "bdcacc"),
        ],
        18,
    )
    p.emit()
    p = Piece("julglass__stem", glass)
    p.lathe(
        at(),
        [
            (11, 16, "d1dfe6"),
            (22, 7, "e7f3f1"),
            (55, 5, "ffffff"),
            (108, 5, "e3eaef"),
            (128, 8, "ffffff"),
            (138, 21, "e9f5fd"),
        ],
        9,
    )
    p.emit()
    # Red julebrus has a meniscus and a warm edge where it thins.
    p = Piece("julglass__saft", drink)
    p.lathe(
        at(),
        [
            (139, 14, "381526"),
            (147, 36, "4b0716"),
            (158, 53, "78041e"),
            (174, 66, "8e0011"),
            (196, 74, "bb041c"),
            (224, 75, "9e0613"),
            (227, 75, "ef4150"),
            (225, 71, "cd1021"),
            (224, 57, "75020c"),
        ],
        21,
    )
    p.emit()
    # A tulip bowl fractures into three shell fragments. The walls extend
    # below the liquid so the shader can refract both the air and drink.
    profile = [
        (10, 133),
        (33, 140),
        (51, 149),
        (67, 165),
        (76, 181),
        (80, 204),
        (79, 228),
        (74, 257),
        (57, 307),
        (57, 310),
        (54, 310),
        (54, 307),
        (71, 257),
        (76, 228),
        (77, 204),
        (73, 182),
        (64, 167),
        (49, 153),
        (31, 144),
        (10, 139),
    ]
    for i in range(3):
        p = Piece("julglass__lip" + str(i), glass)
        prev = None
        for j in range(8):
            a = (i * 7 + j) * tau / 21
            ids = p.loop(
                at(),
                [(r * cos(a), r * sin(a), h) for r, h in profile],
                lambda k: "ffffff" if 8 <= k <= 11 else "e4eef4",
            )
            if prev is not None:
                p.connect(ids, prev)
            else:
                p.face(ids)
            prev = ids
        p.face(prev[::-1])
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
                (0, 42, "610017"),
                (79, 46, "bf0321"),
                (h - 6, 46, "e91f27"),
                (h, 43, "fe6a35"),
                (h - 5, 23, "fd9834"),
            ],
            10,
        )
        for j in range(6):
            a = j * 2.4 + i
            drip = 12 + 19 * (1 + sin(5 * a))
            p.berry(
                t @ at(44 * cos(a), 44 * sin(a), h - 0.52 * drip - 2),
                4.4,
                4.4,
                0.56 * drip,
                ["92061a", "d91822", "f43627", "ff7527"],
                5,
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
        p = Piece("jullys__kule" + str(j), ornament)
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
        for k in range(11):
            a = tau * (j * 10 + k) / 30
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
    p = Piece("saus__sjy", sauce)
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


def bake_contacts(kind):
    # Bake hemisphere occlusion separately for each assembled prop. A
    # bounded radius catches crevices and the food's contact with the plate
    # without baking in the lights or position of a particular table.
    meshes = [o.data for o in bpy.data.objects if o.name.startswith(kind + "__")]
    vertices = []
    faces = []
    for mesh in meshes:
        start = len(vertices)
        vertices.extend(v.co.copy() for v in mesh.vertices)
        faces.extend([i + start for i in t.vertices] for t in mesh.loop_triangles)
    tree = BVHTree.FromPolygons(vertices, faces, all_triangles=True)
    samples = 24
    radius = 0.085 if kind == "ribbe" else 0.045
    rays = []
    for i in range(samples):
        phi = i * 2.399963
        z = (i + 0.5) / samples
        rays.append(Vector((z**0.5 * cos(phi), z**0.5 * sin(phi), (1 - z) ** 0.5)))
    for mesh in meshes:
        for v, paint in zip(mesh.vertices, mesh.color_attributes.active_color.data):
            if mesh.name.startswith("jullys__flame") and paint.color[0] > 0.99:
                continue
            rotation = v.normal.to_track_quat("Z", "Y")
            origin = v.co + v.normal * 0.001
            occlusion = 0
            for ray in rays:
                _, _, _, distance = tree.ray_cast(origin, rotation @ ray, radius)
                if distance is not None:
                    occlusion += 1 - distance / radius
            gain = max(0.42, (1 - 0.82 * occlusion / samples) ** 1.4)
            paint.color = (*(c * gain for c in paint.color[:3]), 1)


platter()
service()
goblet()
arrangement()
gravy()

budgets = {
    "ribbe": 22000,
    "julplate": 4000,
    "julglass": 1650,
    "jullys": 3000,
    "saus": 1300,
}
for kind, budget in budgets.items():
    meshes = [o.data for o in bpy.data.objects if o.name.startswith(kind + "__")]
    tris = sum(len(m.loop_triangles) for m in meshes)
    print(kind, len(meshes), "pieces", tris, "triangles")
    assert 6 <= len(meshes) <= 14 and tris <= budget
    if kind in ("ribbe", "julplate", "jullys", "saus"):
        bake_contacts(kind)

out = Path(__file__).resolve().parents[2] / "public" / "hytta" / "jul.glb"
bpy.ops.export_scene.gltf(
    filepath=str(out),
    export_format="GLB",
    export_yup=True,
    export_vertex_color="ACTIVE",
    export_animations=False,
)
