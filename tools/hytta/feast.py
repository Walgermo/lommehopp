"""Hytta feast furniture. Run blender -b --factory-startup -t 2 -P tools/hytta/feast.py"""
from math import cos, sin, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

bpy.ops.wm.read_factory_settings(use_empty=True)
rng = Random(1952)
signs = (-1, 1)


def rgb(code):
    return tuple(((v / 255 + 0.055) / 1.055) ** 2.4 for v in bytes.fromhex(code))


def tint(color, light):
    return tuple(min(1, v * light) for v in color)


pine, oak, dark, bark, wax = map(rgb, ("bd8455", "92562f", "66391e", "5e301f", "f2b96f"))
oxide, lake, straw, brass = map(rgb, ("8d2426", "235358", "ffe8b5", "e6a540"))
red, wine, coral, ink = map(rgb, ("b81e30", "711529", "f46949", "173447"))

mat = bpy.data.materials.new("Linseed and wool")
shader = mat.node_tree.nodes.get("Principled BSDF")
shader.inputs["Roughness"].default_value = .73
attr = mat.node_tree.nodes.new("ShaderNodeVertexColor")
attr.layer_name = "Dye"
mat.node_tree.links.new(attr.outputs[0], shader.inputs["Base Color"])


class Part:
    """Model in game axes, generating one mesh per independently thrown piece."""
    def __init__(self, name):
        self.name = name
        self.points, self.faces, self.colors = [], [], []
        self.indices = {}

    def point(self, xyz):
        if xyz not in self.indices:
            self.indices[xyz] = len(self.points)
            x, y, z = xyz
            self.points.append((x, -z, y))
        return self.indices[xyz]

    def face(self, color, *points):
        self.faces.append([self.point(p) for p in points])
        self.colors.extend((*color, 1) for _ in points)

    def build(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.points, [], self.faces)
        if self.name.startswith(("juletre__bough", "juletre__bauble")):
            # Share vertices in a spray. Bake the root-to-tip colour ramp
            # on the points to avoid splitting every needle at every edge.
            dye = mesh.color_attributes.new(name="Dye", type="BYTE_COLOR", domain="POINT")
            values = [Vector((0, 0, 0)) for _ in mesh.vertices]
            count = [0 for _ in mesh.vertices]
            for loop, color in zip(mesh.loops, self.colors):
                k = loop.vertex_index
                values[k] += Vector(color[:3])
                count[k] += 1
            for k, entry in enumerate(dye.data):
                entry.color = (*(values[k] / count[k]), 1)
            for face in mesh.polygons:
                face.use_smooth = True
        else:
            dye = mesh.color_attributes.new(name="Dye", type="BYTE_COLOR", domain="CORNER")
            for entry, color in zip(dye.data, self.colors):
                entry.color = color
            if self.name.startswith("banquet__runner"):
                # Keep the seam caps flat so their normals do not darken
                # the upper surface across each breakaway joint.
                for polygon in mesh.polygons:
                    polygon.use_smooth = abs(polygon.normal.z) > .7
        mesh.materials.append(mat)
        mesh.update()
        assert not mesh.validate(), self.name
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)

    def loft(self, rings, colors):
        self.face(tint(colors[0], .6), *reversed(rings[0]))
        for low, high, color in zip(rings, rings[1:], colors):
            for i in range(len(low)):
                self.face(color, low[i-1], low[i], high[i], high[i-1])
        self.face(colors[-1], *rings[-1])

    def beam(self, x, y, z, w, h, d, color, bevel=.008):
        b = min(bevel, w*.22, d*.22, h*.39)
        levels = [(-h/2, b), (-h/2+b, 0), (h/2-b, 0), (h/2, b)]
        rings = []
        for dy, cut in levels:
            u, v, c = w/2-cut, d/2-cut, b-cut*.54
            rings.append([(x+i, y+dy, z+j) for i, j in (
                (-u, -v+c), (-u, v-c), (-u+c, v), (u-c, v),
                (u, v-c), (u, -v+c), (u-c, -v), (-u+c, -v))])
        self.loft(rings, [tint(color, .64), tint(color, .84), color])

    def lathe(self, x, z, profile, sides=10):
        rings = [[(x+r*cos(a*tau/sides), h, z-r*sin(a*tau/sides))
                  for a in range(sides)] for h, r, _ in profile]
        self.loft(rings, [c for _, _, c in profile[1:]])

    def plank(self, x, y, w, h, d, color):
        self.beam(x, y-h/2, 0, w, h, d, color, .012)
        # End pegs are flush with the oak. The scanned grain wraps the bevels.
        for sign in signs:
            self.lathe(x, sign*(d/2-.092), [(y-.003, .015, bark), (y+.001, .015, bark),
                                             (y+.003, .011, dark)], 8)


def selbu(part, surface, x, y, size):
    """Eight lozenges, a central eye and the small cross stitches between rays."""
    for i in range(8):
        a = tau * i/8
        r = size * (1 if i%2 else .89)

        def petal(u, v, lift=.002):
            return surface(x+r*(u*cos(a)-v*sin(a)), y+r*(u*sin(a)+v*cos(a)), lift)

        part.face(straw, petal(.14, 0), petal(.53, -.19), petal(1, 0), petal(.53, .19))
        part.face(red, petal(.36, 0, .003), petal(.53, -.061, .003),
                  petal(.76, 0, .003), petal(.53, .061, .003))
        part.face(wax, petal(.63, .26), petal(.73, .25), petal(.78, .32), petal(.68, .33))
    part.face(straw, *(surface(x+.096*size*cos(i*tau/8), y+.096*size*sin(i*tau/8),
                               .002) for i in range(8)))


def weave(part, surface, width, length, count):
    """Wool runner in local UV coordinates. All inlays share its breakaway mesh."""
    w, h = width/2, length/2

    def quad(color, x, y, u, v, lift=0):
        part.face(color, surface(x, y, lift), surface(u, y, lift),
                  surface(u, v, lift), surface(x, v, lift))

    quad(red, -w, -h, w, h)
    for s in signs:
        for left, right, color in ((.62, .65, coral), (.67, .71, straw), (.71, .88, ink),
                                   (.88, .91, straw), (.91, .95, wine), (.95, .97, coral),
                                   (.97, 1, wine)):
            lo, hi = sorted((left*w*s, right*w*s))
            quad(color, lo, -h, hi, h, .001)
        n = max(1, round(length/(w*.22)))
        for i in range(n):
            v, u = (i+.5)*length/n-h, w*.795*s
            part.face(straw if i%2 else brass,
                      surface(u-.056*w, v, .002), surface(u, v-.081*w, .002),
                      surface(u+.056*w, v, .002), surface(u, v+.081*w, .002))
    for i in range(count):
        center = (i+.5)*length/count-h
        radius = min(w*.6, length/count*.49)
        selbu(part, surface, 0, center, radius)
        if i:
            v = i*length/count-h
            for j in range(-2, 3):
                u = j*w*.208
                side = w*(.077 if j%2 == 0 else .042)
                part.face(straw, surface(u-side, v, .002), surface(u, v-side, .002),
                          surface(u+side, v, .002), surface(u, v+side, .002))


def runner():
    # A continuous roll of wool. Join each panel on the same raised hem
    # profile so pulling one away exposes a woven edge, not a paper plane.
    w, h = .39, .355
    xs = [0, .31, .54, .62, .65, .67, .71, .795, .88, .91, .95, .97, .99, 1]
    xs = [-u for u in xs[:0:-1]] + xs
    ys = [h * (j / 4 - 1) for j in range(9)]
    border = [
        (.62, red), (.65, coral), (.67, red), (.71, straw), (.88, ink),
        (.91, straw), (.95, wine), (.97, coral), (1, wine),
    ]
    for i in range(5):
        p = Part(f"banquet__runner{i}")
        z = (i-2)*.71

        def cloth(u, v, lift=0):
            # The weight of the platter damps the folds in the middle.
            # The selvages gather a few mm and drift left and right in plan.
            d = z - v
            a = abs(u) / w
            wave = tau*d/3.55
            seam = max(0, min(1, (a-.6)/.4))
            crimp = sin(12*wave+16*u) + .48*sin(19*wave-31*u)
            wrinkle = .0016 * seam * crimp + .00036 * cos(7*wave+14*u)
            roll = .0017 * max(0, 1-abs(a-.97)*32)
            x = u + .004 * cos(3*wave) + .0011 * seam * sin(11*wave+12*u)
            return x, .855 + wrinkle + roll + lift, d

        def shade(u, v):
            wave = tau*(z-v)/3.55
            return .95 + .056*sin(12*wave+16*u) + .026*cos(7*wave-36*u)

        for left, right in zip(xs, xs[1:]):
            a, b = left*w, right*w
            pigment = next(c for limit, c in border if abs(.5*(left+right)) < limit)
            for lo, hi in zip(ys, ys[1:]):
                p.face(pigment, cloth(a,lo), cloth(b,lo), cloth(b,hi), cloth(a,hi))
                # Corner tints preserve crisp dyed bands but soften the
                # corrugations and pick out a warmer raised selvage.
                for k, (x, y) in enumerate(((a, lo), (b, lo), (b, hi), (a, hi))):
                    gain = shade(x,y) + (.21 if abs(x) == w*.97 else 0)
                    p.colors[-4+k] = (*tint(pigment, gain), 1)
            # The reverse of the weave shows the warp when it comes loose.
            for lo, hi in zip(ys,ys[1:]):
                p.face(tint(pigment, .57), cloth(a,hi,-.003), cloth(b,hi,-.003),
                       cloth(b,lo,-.003), cloth(a,lo,-.003))
            for s in signs:
                p.face(wine, cloth(s*a,s*h), cloth(s*b,s*h),
                       cloth(s*b,s*h,-.003), cloth(s*a,s*h,-.003))

        selbu(p, cloth, 0, 0, .227)
        for s in signs:
            for lo, hi in zip(ys,ys[1:]):
                p.face(wine, cloth(w*s,hi*s), cloth(w*s,lo*s),
                       cloth(w*s,lo*s,-.003), cloth(w*s,hi*s,-.003))
            for j in range(8):
                v, u = (j+.5)*h/4-h, w*.795*s
                p.face(straw if j%2 else brass,
                       cloth(u-.056*w,v,.002), cloth(u,v-.081*w,.002),
                       cloth(u+.056*w,v,.002), cloth(u,v+.081*w,.002))
                # Short cream blanket stitches above the welt.
                for k in range(3):
                    a = v + (k-1)*h/12
                    x = s*w*.974
                    p.face(straw, cloth(x-.004,a-.004,.0013), cloth(x+.005,a+.001,.0013),
                           cloth(x+.005,a+.004,.0013), cloth(x-.004,a-.001,.0013))
            for j in range(-2, 3):
                a, v = j*w*.19, .295*s
                r = w*(.062 if j%2 == 0 else .036)
                p.face(straw, cloth(a-r,v,.002), cloth(a,v-r,.002),
                       cloth(a+r,v,.002), cloth(a,v+r,.002))
        p.build()


def trestles(bench):
    kind = "bench" if bench else "banquet"
    depth, reach, top = (.90, .215, .412) if bench else (.88, .89, .751)
    scale = .60 if bench else 1
    for s in signs:
        z = s*depth
        p = Part(f"{kind}__trestle{s}")
        for side in signs:
            p.beam(side*reach*.78, .025, z, reach*.36, .05, .19*scale, dark)
        p.beam(0, .082, z, reach*2, .095, .19*scale, oak, .016)
        p.beam(0, .135, z, reach*1.89, .032, .177*scale, pine)
        p.beam(0, top-.04, z, reach*2, .08, .182*scale, oak)
        p.beam(0, top-.085, z, reach*1.84, .026, .174*scale, dark)
        p.build()
        for u in (0,) if bench else signs:
            post = Part(f"{kind}__baluster{s}_{u}")
            x = u*reach*.63
            profile = [(0,.121,oak), (.13,.121,oak), (.16,.128,pine), (.21,.128,oxide),
                       (.236,.092,dark), (.26,.099,brass), (.31,.081,lake), (.4,.078,lake),
                       (.53,.106,lake), (.62,.113,lake), (.7,.107,lake), (.77,.079,lake),
                       (.79,.085,brass), (.81,.086,dark), (.83,.116,pine), (.88,.116,oxide),
                       (.90,.11,dark), (1,.11,oak)]
            post.lathe(x, z, [(.145+h*(top-.224), r*scale, c) for h, r, c in profile])
            post.build()
    for u in (0,) if bench else signs:
        x = u*reach*.63
        p = Part(f"{kind}__stretcher{u}")
        p.beam(x, .128, 0, .102*scale, .097*scale, 2*(depth+.181*scale), oak)
        for s in signs:
            p.beam(x, .138, s*(depth+.127*scale), .144*scale, .155*scale, .042*scale, dark)
        p.build()


def longboards(bench):
    kind = "bench" if bench else "banquet"
    w, h, d, n = (.48, .477, 2.42, 2) if bench else (2.16, .85, 3.55, 8)
    for i in range(n):
        board = Part(f"{kind}__board{i}")
        board.plank(w*((i+.5)/n-.5), h, w/n-.002, .066 if bench else .10, d,
                    tint(rgb("a36543"), (1, .86, .98, .87, 1.05, .91, .98, .86)[i]))
        board.build()
    trestles(bench)
    if not bench:
        runner()


def chair():
    seat = Part("chair__seat")
    seat.beam(0, .432, 0, .55, .074, .57, pine, .021)
    seat.beam(0, .388, 0, .519, .035, .518, oak)
    seat.beam(0, .477, .028, .484, .046, .444, oxide, .023)
    seat.beam(0, .497, .028, .462, .026, .422, red, .016)
    seat.build()
    for s in signs:
        for end in signs:
            p = Part(f"chair__foot{s}_{end}")
            p.lathe(.207*s, .21*end, [
                (0,.028,dark), (.026,.032,oak), (.034,.03,pine),
                (.042,.024,dark), (.11,.031,oak), (.19,.033,oak),
                (.20,.038,dark), (.21,.038,brass), (.22,.032,oxide),
                (.258,.045,lake), (.291,.047,lake), (.323,.032,lake),
                (.334,.041,pine), (.35,.041,oak), (.356,.036,dark), (.404,.036,oak)])
            if end == 1:
                p.beam(.207*s, .139, 0, .039, .048, .426, oak)
            else:
                p.beam(0, .155, .21*s, .426, .046, .039, oak)
            p.build()
        p = Part(f"chair__upright{s}")
        x = .211*s
        p.beam(x, .748, -.21, .078, .657, .08, oak, .015)
        p.lathe(x, -.21, [(1.053,.048,oak), (1.073,.049,oak),
                          (1.086,.036,pine), (1.092,.029,dark), (1.103,.03,brass),
                          (1.119,.043,oak), (1.14,.04,pine), (1.153,.028,pine),
                          (1.164,.013,wax)])
        p.build()
    # A scalloped crown, framed by two turned finials.
    crown = Part("chair__crest")
    rings = []
    levels = [(.954,.215), (1.048,.215), (1.076,.193), (1.082,.137), (1.096,.106),
              (1.128,.083), (1.151,.059), (1.167,.032), (1.17,.021)]
    for y, w in levels:
        rings.append([(x, y, -.21+dz) for x,dz in (
            (-w,-.021), (-w,.021), (-w+.009,.03), (w-.009,.03),
            (w,.021), (w,-.021), (w-.009,-.03), (-w+.009,-.03))])
    crown.loft(rings, [oak, pine, pine, pine, pine, pine, wax, wax])
    crown.beam(0, .604, -.21, .411, .057, .05, pine)
    crown.beam(0, .806, -.21, .348, .373, .047, oxide)
    for s in signs:
        selbu(crown, lambda u, v, t: (s*u, v, -.21+s*(.03+t)), 0, 1.09, .063)
        # The wool cushion is tied over the rails on both faces.
        crown.beam(0, .807, -.21+s*.035, .36, .361, .035, wine, .014)
        weave(crown, lambda u, v, t: (s*u, .807+v, -.21+s*(.053+t)), .342, .332, 1)
    crown.build()


def frond(part, base, tip, radius, color):
    """Split fan of flattened spruce sprays with a drooping underside."""
    u = Vector(tip) - Vector(base)
    side = Vector((-u.z, 0, u.x)).normalized() * radius
    lift = Vector((0, radius, 0))
    start = Vector(base)

    def pos(t, w, h):
        return tuple(start + u * t + side * w + lift * h)

    a = pos(0, 0, -0.03)
    c = pos(0.51, 0, 0.34)
    d = pos(0.45, 0, -0.39)
    b = pos(1.07, 0, 0.18)
    # The upward faces catch skylight while the underside stays dark
    # against other boughs. Reverse the winding for the left comb.
    for sign in signs:

        def face(rgb, x, y, z):
            part.face(rgb, x, y if sign < 0 else z, z if sign < 0 else y)

        root = pos(0.3, sign * 0.67, -0.2)
        edge = pos(0.65, sign * 0.58, -0.38)
        face(tint(color, 0.62), a, c, root)
        face(tint(color, 1.18), edge, c, b)
        face(tint(color, 0.32), a, root, d)
        face(tint(color, 0.49), root, edge, d)
        face(tint(color, 0.65), edge, b, d)
        # A tapered needle clump at each shoulder breaks
        # the silhouette up into slender tapering tips instead of a cone.
        end = pos(rng.uniform(0.77, 0.95), sign * rng.uniform(1.08, 1.85), rng.uniform(-1.22, 0.48))
        face(tint(color, 0.81), edge, root, end)
        face(tint(color, 1.23), c, edge, end)
        face(tint(color, 0.53), root, c, end)


def spruce():
    greens = list(map(rgb, ("224934", "285638", "38643d", "19402e", "37664c", "3a5d35")))
    ornaments = [red, brass, straw, rgb("980a14"), rgb("ed5329"), rgb("8d111a")]
    trunk = Part("juletre__trunk")
    trunk.lathe(
        0,
        0,
        [
            (0, 0.305, wine),
            (0.035, 0.34, wine),
            (0.08, 0.34, red),
            (0.094, 0.342, brass),
            (0.11, 0.34, red),
            (0.33, 0.29, wine),
            (0.345, 0.295, brass),
            (0.365, 0.294, brass),
            (0.382, 0.265, wine),
            (0.392, 0.109, bark),
            (0.49, 0.10, dark),
            (2.1, 0.061, bark),
            (3.71, 0.038, bark),
            (4, 0.019, brass),
        ],
        16,
    )
    trunk.build()
    # Stagger each whorl by the golden angle. Freshest boughs stand up
    # near the crown. Older ones bend down under the baubles.
    for j in range(13):
        height = 0.96 + j * 0.234
        t = j / 12
        reach = 1.205 * (1 - 0.909 * t**1.29)
        count = 13 - j // 2
        for k in range(count):
            segment = k * 3 // count
            if k == 0 or (k - 1) * 3 // count != segment:
                p = Part(f"juletre__bough{j}_{segment}")
            a = (k + rng.uniform(-0.23, 0.23)) * tau / count + j * 2.39996
            dx, dz = cos(a), sin(a)
            span = reach * rng.uniform(0.86, 1.05)
            start = height + rng.uniform(-0.067, 0.067)
            weight = 0.31 - 0.234 * t + rng.uniform(-0.09, 0.06)
            curl = 0.036 + 0.039 * t + rng.uniform(-0.035, 0.032)
            arc = rng.uniform(-0.106, 0.106)

            def on(u, side=0, y=0):
                s = u * span
                r = side + sin(u * 2.3) * arc * span
                drop = weight * sin(u * 1.56) + 0.029 * sin(u * 4.3)
                return (dx * s - dz * r, start - drop + curl * u**3 + y, dz * s + dx * r)

            # Thick, tapered twigs continue the trunk into each spray.
            twig = [
                [
                    (on(u, 0.018 * r * cos(a), 0.018 * r * sin(a)))
                    for a in [-n * tau / 4 for n in range(4)]
                ]
                for u, r in [(0, 1.46), (0.29, 1.04), (0.63, 0.74), (0.91, 0.24)]
            ]
            p.loft(twig, [bark, tint(dark, 0.6), tint(lake, 0.6)])
            n = 8 - j // 4
            for i in range(n):
                u = i / n * 0.91
                for side in signs:
                    q = u + rng.uniform(-0.03, 0.035)
                    u1 = min(1, q + (0.15 + 0.13 * (1 - u)) * rng.uniform(0.78, 1.13))
                    reach_side = (0.22 - 0.127 * q) * span * side * rng.uniform(0.66, 1.24)
                    dip = rng.uniform(-0.118, 0.065) + t * 0.055 + 0.043 * q
                    base = on(q)
                    tip = on(u1, reach_side, dip)
                    shade = tint(rng.choice(greens), 0.41 + 0.65 * q + 0.15 * t)
                    frond(p, base, tip, rng.uniform(0.046, 0.071) * (1 - 0.48 * t), shade)
                if i % 2 == 0:
                    frond(
                        p,
                        on(u),
                        on(min(1.01, u + 0.29), rng.uniform(-0.04, 0.04), 0.09 + 0.055 * t),
                        0.072 * (1 - 0.45 * t),
                        tint(rng.choice(greens), 0.66 + 0.55 * u),
                    )
            # A terminal bud cups each bulb and gives the baubles a twig
            # to hang from instead of a gap between neighbouring sprays.
            frond(p, on(0.74), on(1.036, 0.026, 0.054), 0.054 * (1 - 0.35 * t), rng.choice(greens))
            x, y, z = on(0.926, 0.014)
            if (j + k) % 3 == 0 and j < 11:
                bauble = Part(f"juletre__bauble{j}_{k}")
                r = rng.uniform(0.058, 0.09)
                col = rng.choice(ornaments)
                y -= r + 0.052
                bauble.lathe(
                    x,
                    z,
                    [
                        (y + r * sin(a), max(0.003, r * cos(a)), tint(col, 0.87 + 0.12 * sin(a)))
                        for a in [(v - 4) * tau / 16 for v in range(9)]
                    ],
                    14,
                )
                bauble.lathe(
                    x,
                    z,
                    [
                        (y + r * 0.9, 0.018, brass),
                        (y + r + 0.022, 0.015, brass),
                        (y + r + 0.025, 0.004, brass),
                        (y + r + 0.092, 0.003, brass),
                    ],
                    6,
                )
                if (j + 2 * k) % 4 == 0:
                    # Gold trim follows the sphere on a narrow equatorial band.
                    band = [
                        (x + (r + 0.001) * cos(i * tau / 14), y, z - (r + 0.001) * sin(i * tau / 14))
                        for i in range(14)
                    ]
                    for i in range(14):
                        a, b = band[i - 1], band[i]
                        bauble.face(
                            straw,
                            (a[0], y - 0.007, a[2]),
                            (b[0], y - 0.007, b[2]),
                            (b[0], y + 0.007, b[2]),
                            (a[0], y + 0.007, a[2]),
                        )
                bauble.build()
            # The warm bulbs stay on their bough during a crash. Their
            # unshaded straw colour is also the game's emission mask.
            x, y, z = on(0.958, 0.019, 0.032)
            p.lathe(
                x,
                z,
                [
                    (y - 0.033, 0.009, lake),
                    (y - 0.015, 0.014, lake),
                    (y, 0.021, straw),
                    (y + 0.028, 0.02, straw),
                    (y + 0.041, 0.009, straw),
                ],
                5,
            )
            if k == count - 1 or (k + 1) * 3 // count != segment:
                p.build()
    star = Part("juletre__star")

    def tip(i):
        a = i * tau / 10
        r = 0.27 if i % 2 == 0 else 0.108
        return (sin(a) * r, 3.97 + cos(a) * r, 0)

    for i in range(10):
        star.face(brass if i % 2 else straw, tip(i), tip(i + 1), (0, 3.97, -0.08))
        star.face(straw if i % 2 else brass, tip(i + 1), tip(i), (0, 3.97, 0.08))
    star.build()


def joint_shade(kind):
    """Bake the short-range shadows between rails, stretchers and feet."""
    meshes = [o.data for o in bpy.data.objects if o.name.startswith(kind + "__")]
    points, faces = [], []
    for m in meshes:
        faces.extend(tuple(j + len(points) for j in face.vertices) for face in m.loop_triangles)
        points.extend(v.co.copy() for v in m.vertices)
    tree = BVHTree.FromPolygons(points, faces, all_triangles=True)
    rays = []
    for i in range(20):
        t = (i + .5) / 20
        rays.append(Vector((t**.5*cos(2.4*i), t**.5*sin(2.4*i), (1-t)**.5)))
    for mesh in meshes:
        if "runner" in mesh.name:
            continue
        dye = mesh.color_attributes["Dye"].data
        for poly in mesh.polygons:
            orient = poly.normal.to_track_quat("Z", "Y")
            for j in poly.loop_indices:
                pos = mesh.vertices[mesh.loops[j].vertex_index].co
                origin = pos.lerp(poly.center, .036) + poly.normal*.002
                gain = 1
                for ray in rays:
                    distance = tree.ray_cast(origin, orient @ ray, .19)[3]
                    if distance is not None:
                        gain -= .039*(1-distance/.19)
                dye[j].color = (*tint(dye[j].color[:3], gain), 1)


spruce()
longboards(False)
longboards(True)
chair()
for name in ("banquet", "chair", "bench"):
    joint_shade(name)
path = Path(__file__).resolve().parents[2] / "public" / "hytta" / "feast.glb"
path.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB",
                          export_vertex_color="ACTIVE", export_texcoords=False)
