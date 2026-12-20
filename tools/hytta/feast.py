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
mat.use_nodes = True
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
        dye = mesh.color_attributes.new(name="Dye", type="BYTE_COLOR", domain="CORNER")
        for entry, color in zip(dye.data, self.colors):
            entry.color = color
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
    # Ends meet across fracture joints. No dangling fringe at a joint.
    for i in range(5):
        p = Part(f"banquet__runner{i}")
        z = (i-2)*.71
        weave(p, lambda u, v, t: (u, .856+t, z-v), .78, .71, 1)
        p.face(wine, (-.39, .852, z-.355), (.39, .852, z-.355),
               (.39, .852, z+.355), (-.39, .852, z+.355))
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


def spruce():
    # Each whorl has its own centre of mass. Upturned, layered branch
    # fans allow pinpricks of warm light to show between the needles.
    evergreen = list(map(rgb, ("0e392c", "12513a", "236347", "347450")))
    ornaments = [red, brass, straw, rgb("c51124"), rgb("ef8636")]
    trunk = Part("juletre__trunk")
    trunk.lathe(0, 0, [(0, .32, red), (.08, .33, red), (.34, .29, wine),
                       (.4, .33, brass), (.42, .105, brass), (3.93, .031, bark)])
    trunk.build()
    for j in range(11):
        h = .58 + j*.304
        reach = 1.16 - j*.091
        # Keep the lights on the torn boughs when the tree comes apart.
        for k in range(13):
            if k in (0, 4, 9):
                p = Part(f"juletre__bough{j}_{k}")
            angle = (k + rng.uniform(-.23, .23))*tau/13 + j*1.6
            span = reach * rng.uniform(.84, 1.09)
            dx, dz = cos(angle), sin(angle)

            def local(u, v, y):
                return (dx*u - dz*v, y+h, dz*u + dx*v)

            for i in range(8):
                t = i/8
                y = .36*(1-t)**2 + .075*t
                for side in signs:
                    l = span * rng.uniform(.24, .39) * (1-.64*t)
                    b = span * t * .81
                    width = side * l * .56
                    a = local(b, 0, y)
                    c = local(b+l*.79, width, y+rng.uniform(-.072,.05))
                    d = local(b+l*.29, width*.67, y-.09)
                    e = local(b+l*.22, width*.47, y+.056)
                    tone = evergreen[rng.randrange(4)]
                    for face in [(a, e, c), (a, c, d), (c, e, d), (a, d, e)]:
                        p.face(tone, *(face if side < 0 else reversed(face)))
            if (j+k) % 3 == 0:
                x, y, z = local(span*.9, 0, -.018)
                bauble = Part(f"juletre__bauble{j}_{k}")
                r = rng.uniform(.062,.097)
                color = rng.choice(ornaments)
                bauble.lathe(x, z, [(y+r*sin(a), max(.004,r*cos(a)),color)
                                    for a in [(v-3)*tau/12 for v in range(7)]], 9)
                bauble.beam(x,y+r,z,.042,.056,.042,brass)
                bauble.build()
            x, y, z = local(span*.93, .036, .103)
            p.lathe(x,z,[(y-.025,.009,straw),(y,.033,straw),(y+.042,.012,straw)],5)
            if k in (3, 8, 12):
                p.build()
    star = Part("juletre__star")
    for i in range(10):
        def tip(n):
            a = n*tau/10
            r = .28 if n%2==0 else .124
            return (sin(a)*r, 3.94+cos(a)*r, 0)
        star.face(brass, tip(i), tip(i+1), (0,3.94,-.085))
        star.face(straw if i%2 else brass, tip(i+1), tip(i), (0,3.94,.085))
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
