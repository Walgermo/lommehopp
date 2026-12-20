"""Blender 5.3 | blender -b --factory-startup -t 2 -P tools/hytta/presents.py

Breakaway gift boxes, modelled in millimetres. Use a separate mesh for
each throw, keeping the printed motifs attached to the wrapping paper.
"""
from math import cos, sin, tau, pi
from pathlib import Path
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, rough, metal):
    m = bpy.data.materials.new(name)
    inp = m.node_tree.nodes["Principled BSDF"].inputs
    inp["Base Color"].default_value = (1, 1, 1, 1)
    inp["Roughness"].default_value = rough
    inp["Metallic"].default_value = metal
    m.use_backface_culling = True
    return m


paper = material("Gavepapir", 0.52, 0.04)
silk = material("Silkebaand", 0.28, 0.53)
kraft = material("Julekort", 0.72, 0)
foil = material("Metalltrykk", 0.27, 0.68)
gold = ("855012", "d79528", "ffdb73", "fff6be")
red = ("50081b", "9a0f26", "ed3440", "ffab81")
green = ("053128", "125348", "248767", "83c9a3")
ivory = ("c2a27b", "ecce9b", "fff2d4", "ffffff")
blue = ("112438", "1d3858", "245576", "94bbce")


def transform(x=0, y=0, z=0, a=0):
    return Matrix.Translation((x, y, z)) @ Matrix.Rotation(a, 4, "Z")


def rot(a, axis):
    return Matrix.Rotation(a, 4, axis)


class Part:
    def __init__(self, name, mat):
        self.name = name
        self.mat = mat
        self.verts = []
        self.colors = []
        self.faces = []

    def ring(self, t, points, colors):
        start = len(self.verts)
        for i, v in enumerate(points):
            self.verts.append(t @ Vector(v) * 0.001)
            self.colors.append(colors if isinstance(colors, str) else colors[i])
        return list(range(start, len(self.verts)))

    def face(self, t, pts, c):
        self.faces.append(self.ring(t, pts, c))

    def join(self, a, b, closed=True):
        for i in range(0 if closed else 1, len(a)):
            self.faces.append([a[i - 1], a[i], b[i], b[i - 1]])

    def box(self, t, w, d, h, c):
        prev = None
        for z, b, k in [(0, 5, 0), (5, 0, 1), (h - 5, 0, 1), (h, 5, 2)]:
            x = w / 2 - b
            y = d / 2 - b
            ids = self.ring(
                t,
                [
                    (u, v, z)
                    for u, v in [
                        (x, y - 4),
                        (x - 4, y),
                        (-x + 4, y),
                        (-x, y - 4),
                        (-x, -y + 4),
                        (-x + 4, -y),
                        (x - 4, -y),
                        (x, -y + 4),
                    ]
                ],
                c[k],
            )
            if prev is None:
                self.faces.append(ids[::-1])
            else:
                self.join(prev, ids)
            prev = ids
        self.faces.append(ids)

    def emit(self):
        g = bpy.data.meshes.new(self.name)
        g.from_pydata(self.verts, [], self.faces)
        g.materials.append(self.mat)
        dye = g.color_attributes.new(name="Ink", type="BYTE_COLOR", domain="POINT")
        for v, c in zip(dye.data, self.colors):
            v.color_srgb = (*(n / 255 for n in bytes.fromhex(c)), 1)
        g.update()
        assert not g.validate(), self.name
        obj = bpy.data.objects.new(self.name, g)
        bpy.context.collection.objects.link(obj)


def star(p, t, x, y, r, n, c):
    for i in range(n):
        a = i * tau / n
        p.face(
            t @ transform(x, y, 0.8, a),
            [(0, 0, 0), (0.4 * r, -0.17 * r, 0), (r, 0, 0), (0.4 * r, 0.17 * r, 0)],
            c,
        )


def motifs(p, lid, t, w, d, h, ink, pattern):
    # Each panel is a plane with local U and V along the fold lines.
    for j in range(4):
        a, b = (w, d) if j % 2 == 0 else (d, w)
        side = (
            t @ transform(a=j * pi / 2) @ transform(0, -b / 2, h / 2) @ rot(pi / 2, "X")
        )
        if pattern == 0:
            for row in (-1, 0, 1):
                for i in (-3, -1, 1, 3):
                    x = i * a * 0.119
                    if row == 0:
                        star(p, side, x, 0, min(a * 0.076, h * 0.154), 8, ink)
                    else:
                        star(
                            p,
                            side,
                            x,
                            h * 0.29 * row,
                            min(a * 0.033, h * 0.071),
                            4,
                            ink,
                        )
        elif pattern == 1:
            # Tiny pine trees and the dotted snow above them.
            for i in (-3, -1, 1, 3):
                x = i * a * 0.118
                v = 0.098 * h * (-1 if abs(i) == 3 else 1)
                star(
                    p,
                    side,
                    x + 0.013 * a,
                    v + 0.228 * h,
                    min(a * 0.026, h * 0.06),
                    4,
                    ink,
                )
                for k in range(3):
                    reach = a * (0.074 - 0.012 * k)
                    z = v + h * (k * 0.082 - 0.196)
                    p.face(
                        side,
                        [(x - reach, z, 1), (x + reach, z, 1), (x, z + h * 0.17, 1)],
                        ink,
                    )
        else:
            for sign in (-1, 1):
                for y in (0.25, 0.33):
                    z = h * y * sign
                    p.face(
                        side,
                        [
                            (-a * 0.48, z - 3, 1),
                            (a * 0.48, z - 3, 1),
                            (a * 0.48, z + 3, 1),
                            (-a * 0.48, z + 3, 1),
                        ],
                        ink,
                    )
                star(p, side, a * 0.25 * sign, 0, min(a * 0.1, h * 0.21), 8, ink)
    for u in [-1, 1]:
        for v in [-1, 1]:
            star(
                lid,
                t @ transform(z=h + 8),
                w * 0.32 * u,
                d * 0.32 * v,
                min(w, d) * 0.08,
                8,
                ink,
            )


def stripe(p, t, w, d, h, b, c):
    # The lighter selvage bends over the lid, including the underside.
    path = [
        (-d / 2 - 2, 2),
        (-d / 2 - 2, h - 4),
        (-d / 2 + 3, h + 2),
        (d / 2 - 3, h + 2),
        (d / 2 + 2, h - 4),
        (d / 2 + 2, 2),
    ]
    last = None
    for y, z in path:
        ids = p.ring(
            t,
            [(u * b, y, z) for u in [-0.5, -0.461, -0.42, 0.42, 0.461, 0.5]],
            [c[1], c[3], c[1], c[2], c[3], c[1]],
        )
        if last is not None:
            p.join(last, ids, False)
        last = ids


def satin(p, t, scale, c):
    # Model both sides of the returning loop as the bow turns back upon
    # itself. The rolled edge picks up the light along the entire knot.
    for i in range(4):
        frame = t @ transform(a=0.22 + i * pi / 2)
        previous = None
        for j in range(14):
            a = tau * j / 13
            x = (0.125 - 0.126 * cos(a)) * scale
            z = scale * (0.07 - 0.056 * cos(a) + 0.071 * sin(a) * sin(a / 2))
            twist = 0.33 * sin(a + i)
            points = []
            for u in [-0.5, -0.44, 0.44, 0.5]:
                points.append(
                    (
                        x,
                        0.112 * scale * u,
                        z + scale * (u * twist * 0.09 + 0.032 * u * u),
                    )
                )
            row = p.ring(frame, points, [c[3], c[1], c[2], c[3]])
            rear = p.ring(frame, points, [c[2], c[0], c[1], c[2]])
            if previous is not None:
                p.join(row, previous, False)
                p.join(previous_back, rear, False)
            previous_back = rear
            previous = row
    for a in [0.91, 3.92]:
        tr = t @ transform(z=7, a=a)
        w = scale * 0.067
        p.face(
            tr,
            [
                (0, -w, 0),
                (scale * 0.354, -w, 0),
                (scale * 0.30, 0, 0),
                (scale * 0.354, w, 0),
                (0, w, 0),
            ],
            c[2],
        )
    p.box(t, scale * 0.12, scale * 0.145, scale * 0.09, c)


def gift_tag(p, t, size):
    t = t @ transform(0.065 * size, -0.04 * size, -2, -0.75)
    w = size * 0.23
    d = size * 0.073
    p.face(
        t,
        [(0, 0, 0), (w * 0.2, -d, 0), (w, -d, 0), (w, d, 0), (w * 0.2, d, 0)],
        "fff2ce",
    )
    star(p, t, 0.645 * w, 0, d * 0.83, 8, red[1])
    star(p, t, 0.20 * w, 0, d * 0.22, 6, gold[1])


def gift(kind, i, x, y, z, angle, w, d, h, palette, ribbon, ink, pattern, bow):
    t = transform(x, y, z, angle)
    box = Part(kind + "__paper" + str(i), paper)
    box.box(t, w - 5, d - 5, h, palette)
    lid = box if kind == "gaver" else Part(kind + "__lid" + str(i), paper)
    motifs(box, lid, t, w - 5, d - 5, h, ink, pattern)
    lid.box(t @ transform(z=h - 31), w, d, 39, palette)
    if box is not lid:
        lid.emit()
    box.emit()
    bands = Part(kind + "__silk" + str(i), silk)
    width = min(w, d) * 0.13
    stripe(bands, t, w, d, h + 8, width, ribbon)
    stripe(bands, t @ transform(a=pi / 2), d, w, h + 9, width, ribbon)
    bands.emit()
    if bow:
        top = t @ transform(z=h + 13)
        knot = Part(kind + "__bow" + str(i), foil)
        satin(knot, top, min(w, d), ribbon)
        knot.emit()
        label = Part(kind + "__tag" + str(i), kraft)
        gift_tag(label, top, min(w, d))
        label.emit()


gift("gaver", 0, -270, 11, 0, -0.04, 758, 803, 320, green, gold, ivory[1], 1, False)
gift("gaver", 1, -294, 27, 333, 0.138, 572, 492, 386, ivory, red, green[1], 2, True)
gift("gaver", 2, 416, -44, 0, -0.127, 491, 589, 483, blue, ivory, gold[2], 0, True)
gift("pakke", 0, 0, 0, 0, 0, 665, 645, 472, red, gold, ivory[2], 0, True)


def bake(kind):
    meshes = [ob.data for ob in bpy.data.objects if ob.name.startswith(kind + "__")]
    verts = []
    tris = []
    for mesh in meshes:
        tris.extend(
            tuple(i + len(verts) for i in tri.vertices) for tri in mesh.loop_triangles
        )
        verts.extend(v.co.copy() for v in mesh.vertices)
    assert 4 <= len(meshes) <= 10 and len(tris) < 3300
    print(kind, len(meshes), len(tris))
    tree = BVHTree.FromPolygons(verts, tris, all_triangles=True)
    directions = []
    for j in range(16):
        r = (j + 0.5) / 16
        directions.append(
            Vector((r**0.5 * cos(j * 2.4), r**0.5 * sin(j * 2.4), (1 - r) ** 0.5))
        )
    for mesh in meshes:
        dye = mesh.color_attributes.active_color.data
        for v in mesh.vertices:
            rotation = v.normal.to_track_quat("Z", "Y")
            gain = 1.0
            for ray in directions:
                hit = tree.ray_cast(v.co + v.normal * 0.002, rotation @ ray, 0.11)[3]
                if hit is not None:
                    gain -= 0.044 * (1 - hit / 0.11)
            c = dye[v.index]
            c.color = (*(x * gain for x in c.color[:3]), 1)


bake("gaver")
bake("pakke")
out = Path(__file__).resolve().parents[2] / "public" / "hytta" / "presents.glb"
bpy.ops.export_scene.gltf(
    filepath=str(out),
    export_format="GLB",
    export_yup=True,
    export_vertex_color="ACTIVE",
    export_animations=False,
)
