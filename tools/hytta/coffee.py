"""blender --background --factory-startup -t 2 --python tools/hytta/coffee.py

The patterns, rims and handles travel with their parts when they break.
Profiles use millimetres in Blender's XZ plane. Front is -Y.
"""

from math import atan2, cos, sin, tau
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

bpy.ops.wm.read_factory_settings(use_empty=True)

# Enamel, dark oak, aged silver, chased copper and polished highlights.
cream, milk, pearl = 'fff0c9', 'fffcf1', 'e3cba8'
blue, navy, indigo = '204c9f', '182443', '2e72c4'
red, wine, poppy = 'bd1724', '771223', 'ec3432'
coal, oak, walnut = '201723', '592820', '341720'
steel, silver, tin = 'c1c8c9', 'f6f3df', '718493'
copper, patina, russet = 'df723e', '662d25', '9f4028'
brass, gold, gleam = 'e89f44', 'ffd87d', 'ffedb2'
teal, jade = '14504d', '36a596'


def linear(hex_color):
    return tuple(((c / 255 + .055) / 1.055) ** 2.4 for c in bytes.fromhex(hex_color)) + (1,)


def around(angle, r, z):
    return r * sin(angle), -r * cos(angle), z


class Part:
    def __init__(self, name):
        self.name = name
        self.points = []
        self.faces = []
        self.colors = []

    def ring(self, points):
        start = len(self.points)
        self.points.extend(points)
        return list(range(start, len(self.points)))

    def face(self, ring, color):
        self.faces.append(ring)
        self.colors.append(color)

    def stitch(self, bottom, top, color):
        for i in range(max(len(bottom), len(top))):
            edge = bottom if len(bottom) == 1 else [bottom[i-1], bottom[i]]
            edge = edge + (top if len(top) == 1 else [top[i], top[i-1]])
            self.face(edge, color)

    def lathe(self, profile, count=36):
        # Each row specifies the colour of the strip ending there.
        previous = None
        for r, z, *color in profile:
            loop = self.ring(around(i * tau / count, r, z) for i in range(count if r else 1))
            if previous:
                self.stitch(previous, loop, color[0])
            previous = loop

    def tube(self, path, count=12):
        """Sweep a varying radius along a handle or the gooseneck spout."""
        previous = None
        for j, (x, z, r, color, *override) in enumerate(path):
            a, b = path[max(0, j - 1)], path[min(len(path) - 1, j + 1)]
            angle = override[0] if override else atan2(b[1]-a[1], b[0]-a[0])
            loop = self.ring((x + r*sin(angle)*cos(t), r*sin(t), z - r*cos(angle)*cos(t))
                             for t in (i * tau/count for i in range(count if r else 1)))
            if previous:
                self.stitch(previous, loop, color)
            previous = loop

    def paint(self, angle, radius, z, polygon, color):
        """Wrap a convex motif around the curved wall."""
        points = [around(angle + x / radius(z), radius(z+y), z+y) for x, y in polygon]
        if (Vector(points[1])-Vector(points[0])).cross(Vector(points[2])-Vector(points[0])).dot(
                Vector(around(angle, 1, 0))) < 0:
            points.reverse()
        self.face(self.ring(points), color)

    def star(self, angle, radius, z, size, color, center):
        for i in range(8):
            a = i * tau / 8
            self.paint(angle, radius, z,
                       [(size*(x*cos(a)-y*sin(a)), size*(x*sin(a)+y*cos(a)))
                        for x, y in [(.14, 0), (.6, -.21), (1, 0), (.6, .21)]], color)
        self.paint(angle, radius, z,
                   [(size*.14*cos(i*tau/8), size*.14*sin(i*tau/8)) for i in range(8)], center)

    def finish(self, gloss=False, lift=0, spin=0):
        mesh = bpy.data.meshes.new(self.name)
        rot = Matrix.Rotation(spin, 3, 'Z')
        mesh.from_pydata([(rot @ Vector(p) + Vector((0, 0, lift))) * .001
                          for p in self.points], [], self.faces)
        mesh.update()
        assert not mesh.validate(), self.name
        attr = mesh.color_attributes.new(name='Color', type='FLOAT_COLOR', domain='CORNER')
        palette = {color: linear(color) for color in set(self.colors)}
        for face, color in zip(mesh.polygons, self.colors):
            face.use_smooth = True
            for i in face.loop_indices:
                attr.data[i].color = palette[color]
        mat_name = 'Polished metal' if gloss else 'Glazed ceramic'
        if mat_name not in bpy.data.materials:
            mat = bpy.data.materials.new(mat_name)
            shader = mat.node_tree.nodes.get('Principled BSDF')
            shader.inputs['Base Color'].default_value = (1, 1, 1, 1)
            shader.inputs['Metallic'].default_value = .7 if gloss else .04
            shader.inputs['Roughness'].default_value = .24 if gloss else .18
            mat.use_backface_culling = True
        mesh.materials.append(bpy.data.materials[mat_name])
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)


def kettle():
    # Rounded belly, a chased band, high tapering waist and rolled top lip.
    pot = Part('kettle__belly')
    pot.lathe([
        (0, 6), (113, 6, patina), (126, 0, russet), (135, 0, patina),
        (139, 4, brass), (140, 9, copper), (136, 14, gold), (133, 16, russet),
        (133, 24, copper), (141, 36, copper), (155, 53, copper),
        (159, 65, copper), (159, 68, gold), (158, 71, patina),
        (158, 80, brass), (158, 124, teal), (158, 130, brass),
        (160, 132, patina), (160, 136, gold), (157, 141, copper),
        (141, 164, copper), (125, 196, copper), (114, 231, copper),
        (110, 256, copper), (109, 268, copper), (110, 271, brass),
        (110, 275, gleam), (108, 279, russet), (107, 309, copper),
        (109, 320, copper), (114, 325, gold), (115, 330, brass),
        (112, 335, gold), (105, 335, copper), (103, 329, patina),
        (102, 304, russet), (0, 304, walnut)
    ], 48)
    for i in range(16):
        a = i * tau / 16
        pot.star(a, lambda z: 159, 102, 20, gold, jade)
        pot.paint(a + tau/32, lambda z: 159, 102, [(-9, 0), (0, 14), (9, 0), (0, -14)], jade)
    pot.finish(True)

    lid = Part('kettle__lid')
    lid.lathe([
        (0, 322), (97, 322, patina), (99, 326, russet), (99, 334, russet),
        (116, 335, patina), (120, 339, copper), (120, 344, brass),
        (116, 350, gold), (108, 352, copper), (105, 353, patina),
        (102, 358, copper), (98, 368, copper), (87, 382, copper),
        (74, 392, copper), (52, 401, copper), (39, 404, copper),
        (39, 409, brass), (32, 413, gleam), (23, 414, copper),
        (19, 419, brass), (16, 433, russet), (21, 440, gold),
        (29, 446, walnut), (35, 457, oak), (36, 466, oak),
        (33, 476, walnut), (25, 485, oak), (14, 490, oak),
        (13, 496, brass), (7, 500, gold), (0, 500, gleam)
    ], 36)
    lid.finish(True)

    # The lip doubles back inside so the mouth stays hollow from above.
    spout = Part('kettle__spout')
    lip = 2.72
    spout.tube([
        (-103, 133, 0, None), (-109, 135, 61, patina), (-132, 146, 66, russet),
        (-148, 156, 64, brass), (-155, 161, 60, gold),
        (-161, 166, 55, russet), (-173, 178, 48, copper),
        (-188, 198, 40, copper), (-204, 226, 34, copper),
        (-220, 258, 29, copper), (-236, 285, 25, copper),
        (-254, 308, 22, copper), (-275, 325, 21, copper),
        (-295, 335, 21, copper), (-316, 342, 23, copper),
        (-324, 345, 25, brass), (-331, 348, 29, gold, lip),
        (-336, 350, 29, brass, lip), (-339, 351, 26, gold, lip),
        (-338, 351, 22, gleam, lip), (-327, 346, 20, russet, lip),
        (-312, 340, 16, patina, lip), (-295, 334, 0, coal, lip)
    ], 24)
    spout.finish(True)

    handle = Part('kettle__handle')
    handle.tube([
        (112, 76, 0, None), (136, 76, 31, patina), (161, 76, 32, brass),
        (170, 77, 28, gold), (180, 81, 16, brass), (198, 93, 12, copper),
        (208, 109, 12, gold), (216, 131, 13, brass), (220, 140, 17, gold),
        (224, 148, 16, brass), (238, 168, 17, walnut), (258, 190, 20, oak),
        (275, 217, 22, oak), (284, 246, 23, oak), (286, 270, 23, oak),
        (278, 297, 23, oak), (262, 317, 21, oak), (237, 329, 19, oak),
        (213, 330, 17, oak), (191, 324, 15, walnut), (182, 320, 18, gold),
        (175, 314, 17, brass), (165, 301, 12, copper), (150, 297, 12, brass),
        (139, 297, 17, gold), (134, 297, 27, copper), (129, 297, 29, brass),
        (120, 297, 29, gold), (98, 297, 29, patina), (95, 297, 0, patina)
    ], 16)
    handle.finish(True)


def garland(cup, angle):
    # Cobalt flower sprays with two curling branches. Keep the paint just
    # above the tapered ceramic and split the longer strokes along the curve.
    def radius(z):
        return 67.3 + .25*(z-40)

    cup.star(angle, radius, 88, 23, blue, gold)
    for sign in [-1, 1]:
        def paint(polygon, color):
            cup.paint(angle, radius, 0, [(sign*x, y) for x, y in polygon], color)

        path = [(0, 65), (7, 58), (16, 56), (25, 62), (30, 74), (34, 85),
                (41, 91), (49, 90), (53, 84), (50, 78), (45, 79), (46, 84)]
        for (x, y), (u, v) in zip(path, path[1:]):
            a = atan2(v-y, u-x)
            dx, dy = -2*sin(a), 2*cos(a)
            paint([(x-dx, y-dy), (u-dx, v-dy), (u+dx, v+dy), (x+dx, y+dy)], blue)
        paint([(14, 56), (21, 49), (33, 50), (24, 56)], blue)
        paint([(28, 67), (37, 59), (48, 60), (38, 68)], indigo)
        paint([(31, 78), (25, 90), (28, 108), (34, 94)], blue)
        paint([(38, 91), (42, 103), (58, 113), (53, 101)], blue)
        paint([(1, 47), (6, 51), (1, 55), (-2, 51)], indigo)


def cupstack():
    saucer = Part('cupstack__saucer')
    saucer.lathe([
        (0, 6), (56, 6, pearl), (60, 0, pearl), (66, 0, cream), (72, 6, cream),
        (99, 11, cream), (126, 23, milk), (138, 30, blue), (140, 34, gold),
        (138, 38, gold), (131, 38, blue), (124, 35, blue), (118, 32, milk),
        (113, 29, indigo), (90, 20, milk), (68, 18, cream), (0, 18, cream)
    ], 36)
    saucer.finish()

    for i, spin in enumerate([.25, 2.91, -.19]):
        cup = Part(f'cupstack__cup{i + 1}')
        cup.lathe([
            (0, 5), (40, 5, pearl), (42, 0, pearl), (50, 0, cream), (52, 3, blue),
            (52, 9, blue), (49, 12, gold), (50, 18, cream), (59, 28, cream),
            (63, 33, blue), (66, 40, milk), (86, 120, milk), (87, 124, blue),
            (89, 130, cream), (92, 138, blue), (94, 143, blue), (94, 146, gold),
            (90, 148, gold), (86, 146, milk), (81, 131, cream), (78, 120, cream),
            (68, 115, cream), (58, 111, cream), (50, 109, cream), (46, 42, cream),
            (50, 34, pearl), (40, 32, cream), (0, 32, cream)
        ], 32)
        cup.tube([
            (61, 46, 0, None), (68, 46, 12, pearl), (78, 47, 11, milk),
            (86, 52, 9, blue), (99, 62, 8, cream), (116, 71, 9, milk),
            (134, 79, 10, milk), (147, 93, 10, milk), (152, 109, 10, milk),
            (149, 124, 10, milk), (137, 136, 10, milk), (123, 139, 10, gold),
            (110, 136, 10, milk), (102, 127, 9, milk), (99, 118, 9, blue),
            (92, 114, 11, milk), (82, 114, 12, cream), (79, 114, 0, cream)
        ], 10)
        for j in [0, 2, 3]:
            garland(cup, j*tau/4)
        if i == 2:
            cup.lathe([(80, 127), (78, 126, russet), (75, 125, oak), (0, 125, walnut)], 32)
        cup.finish(lift=18 + i*109, spin=spin)


def thermos():
    flask = Part('thermos__flask')
    flask.lathe([
        (0, 24), (86, 24, wine), (91, 29, wine), (91, 64, wine),
        (91, 73, gold), (91, 123, red), (91, 126, cream), (91, 139, red),
        (91, 144, cream), (91, 161, navy), (91, 166, cream), (91, 264, red),
        (91, 269, cream), (91, 286, navy), (91, 291, cream), (91, 304, red),
        (91, 307, cream), (91, 373, red), (91, 379, wine), (91, 382, gold),
        (90, 395, red), (85, 406, red), (73, 418, red), (64, 422, red),
        (62, 429, wine), (64, 435, steel), (64, 439, silver), (55, 441, tin),
        (0, 441, steel)
    ], 36)
    for i in range(6):
        a = i*tau/6
        flask.star(a, lambda z: 93, 215, 43, cream, navy)
        for offset, half in [(0, 8), (-26, 4), (26, 4)]:
            flask.paint(a+tau/12, lambda z: 92, 215+offset,
                        [(-half, 0), (0, 1.8*half), (half, 0), (0, -1.8*half)], cream)
    for i in range(24):
        for z in [152.5, 277.5]:
            flask.paint(i*tau/24, lambda z: 92, z,
                        [(-9, 0), (0, 7), (9, 0), (0, -7)], cream)
    flask.finish()

    shoe = Part('thermos__base')
    shoe.lathe([
        (0, 7), (74, 7, tin), (78, 0, coal), (88, 0, navy), (93, 3, coal),
        (95, 10, tin), (95, 17, steel), (95, 20, silver), (94, 23, tin),
        (94, 44, steel), (95, 48, silver), (95, 55, steel), (91, 60, tin),
        (86, 60, silver), (85, 19, tin), (0, 19, steel)
    ])
    shoe.finish(True)

    cap = Part('thermos__lid')
    cap.lathe([
        (0, 545), (66, 545, steel), (75, 537, tin), (76, 432, tin),
        (80, 428, silver), (88, 428, steel), (91, 432, silver), (91, 441, steel),
        (88, 444, tin), (88, 448, navy), (88, 456, poppy), (88, 459, navy),
        (87, 527, steel), (87, 537, silver), (85, 544, steel),
        (79, 549, silver), (72, 550, tin), (70, 555, wine),
        (64, 560, poppy), (0, 560, red)
    ])
    cap.finish(True)

    handle = Part('thermos__grip')
    handle.tube([
        (76, 91, 0, None), (83, 91, 23, tin), (97, 91, 23, steel),
        (101, 91, 21, silver), (112, 91, 17, navy), (128, 96, 17, navy),
        (140, 109, 16, navy), (144, 130, 16, navy), (144, 154, 16, navy),
        (144, 160, 18, tin), (144, 289, 18, navy), (144, 295, 16, tin),
        (144, 323, 16, navy), (139, 342, 16, navy), (126, 354, 17, navy),
        (111, 357, 17, navy), (101, 357, 21, navy), (97, 357, 23, silver),
        (82, 357, 23, steel), (76, 357, 0, tin)
    ])
    handle.finish()


def export():
    for kind in ('kettle', 'cupstack', 'thermos'):
        pieces = [obj for obj in bpy.context.scene.objects if obj.name.startswith(kind + '__')]
        points = [v.co for obj in pieces for v in obj.data.vertices]
        low = Vector(map(min, zip(*points)))
        high = Vector(map(max, zip(*points)))
        offset = Vector(((low.x+high.x)/2, (low.y+high.y)/2, low.z))
        for obj in pieces:
            obj.data.transform(Matrix.Translation(-offset))
        tris = sum(len(obj.data.loop_triangles) for obj in pieces)
        print(kind, high-low, tris, 'triangles')
        assert tris <= 20000
    output = Path(__file__).resolve().parents[2] / 'public/hytta/coffee.glb'
    output.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(output), export_format='GLB', export_vertex_color='ACTIVE',
                              export_animations=False, export_texcoords=False, export_yup=True)
    assert output.stat().st_size <= 1_800_000


kettle()
cupstack()
thermos()
export()
