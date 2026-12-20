"""Window decorations in metres. Run blender -b --factory-startup -P tools/hytta/advent.py"""
from math import cos, pi, sin, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)


class Model:
    """Local Y faces up, Z faces the room. Bake the folds into vertex colours."""

    def __init__(self, name):
        self.name = name
        self.points, self.tint, self.faces = [], [], []

    def point(self, p, colour, light=1):
        x, y, z = p
        self.points.append((x, -z, y))
        self.tint.append(tuple(light * (v / 255) ** 2.2 for v in colour.to_bytes(3, "big")))
        return len(self.points) - 1

    def ring(self, points, colour, previous=None):
        row = [self.point(p, colour) for p in points]
        if previous:
            for j in range(len(row)):
                self.faces.append((previous[j - 1], previous[j], row[j], row[j - 1]))
        return row

    def turn(self, x, z, profile, n=10):
        row = None
        for y, r, colour in profile:
            row = self.ring([(x+r*cos(tau*j/n), y, z-r*sin(tau*j/n)) for j in range(n)], colour, row)

    def beam(self, x, y, w, h, d, colour):
        row = None
        for z, inset in [(-d/2, 0), (d/2-.003, 0), (d/2, .003)]:
            row = self.ring([(x + i*(w/2-inset), y + j*(h/2-inset), z)
                             for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))], colour, row)
            if z < 0:
                self.faces.append(row[::-1])
        self.faces.append(row)

    def finish(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.points, [], self.faces, shade_flat=False)
        dye = mesh.color_attributes.new(name="Patina", type="BYTE_COLOR", domain="POINT")
        for index, item in enumerate(dye.data):
            item.color = (*self.tint[index], 1)
        uv = mesh.uv_layers.new(name="Grain")
        for i, loop in enumerate(mesh.loops):
            x, z, y = self.points[loop.vertex_index]
            uv.data[i].uv = (x*.3 + z*.1, .03 + y*.1)
        mesh.update()
        assert not mesh.validate(), self.name
        bpy.context.collection.objects.link(bpy.data.objects.new(self.name, mesh))


def advent():
    # Seven electric tapers in a stepped, red lacquered pine stand.
    arch, flames = Model("arch"), Model("flames")
    red, foot, brass = 0xba3422, 0x702015, 0xeaad54
    arch.beam(0, .031, .516, .036, .057, red)
    for side in [-1, 1]:
        arch.beam(.192*side, .008, .047, .016, .103, foot)
    for i in range(-3, 4):
        x = i*.07
        y = .084 + (3-abs(i))*.053
        arch.beam(x, (y+.049)/2, .07, y-.049, .043, red)
        arch.turn(x, 0, [(y, .023, foot), (y+.009, .024, brass), (y+.012, .016, brass),
                         (y+.012, .012, 0xddd5b1), (y+.132, .011, 0xfff1c9),
                         (y+.133, .007, 0xffcb78)], 8)
        flames.turn(x, 0, [(y+.132, .005, 0xf59e38), (y+.144, .01, 0xffdc81),
                           (y+.156, .007, 0xfff6e2), (y+.169, .0006, 0xffae4f)], 7)
    arch.finish()
    flames.finish()


def paper():
    # Three-dimensional folded seven-point paper shade. Distinct radiance
    # on alternating facets and tiny punched diamonds along the creases.
    star = Model("paper")
    def radial(a, r, z):
        return Vector((r*sin(a), r*cos(a), z))
    for i in range(7):
        a = i*tau/7
        root = Vector((0, 0, .097))
        tip = radial(a, .435, 0)
        for side in (-1, 1):
            neck = radial(a+side*pi/7, .136, .017)
            fold = [star.point(p, c) for p, c in zip((tip, root, neck),
                    (0xc97633, 0xffd679, 0xda702a) if side > 0 else (0x8c4218, 0xffab41, 0x8a3013))]
            star.faces.append(fold if side > 0 else fold[::-1])
            for t in (.17, .34, .51, .68):
                p = tip*t + root*(1-t)*.59 + neck*(1-t)*.41
                u = (tip-root)*(.045-.026*t)
                v = (neck-root)*(.086-.05*t)
                mark = [star.point(p+d+Vector((0, 0, .001)), 0xfff4c3)
                        for d in [u, -v, -u, v]]
                star.faces.append(mark if side > 0 else mark[::-1])
    star.finish()


def poinsettia():
    flower = Model("poinsettia")
    random = Random(1913)
    gold, china, red = 0xd7a54c, 0xffebcc, 0xa21818
    flower.turn(0, 0, [(0, .073, 0x78452b), (.012, .077, gold), (.018, .077, china),
                        (.103, .087, china), (.109, .089, red), (.121, .09, red),
                        (.127, .09, gold), (.134, .09, china), (.138, .094, china),
                        (.144, .094, gold), (.144, .085, gold), (.131, .083, 0x36211a),
                        (.131, .001, 0x27160f)], 16)
    for i in range(16):
        a = tau*i/16
        flower.faces.append([flower.point((r*sin(a+b), y, r*cos(a+b)), red)
                             for b, y, r in [(0, .033, .08), (.102, .06, .083),
                                              (0, .087, .086), (-.102, .06, .083)]])
    # Central vein and uneven curved margins. Leaves have a distinct darker underside.
    def leaf(origin, angle, length, rise, tone):
        axis = Vector((cos(angle), 0, sin(angle)))
        cross = Vector((-sin(angle), 0, cos(angle)))
        for side in [1, -1]:
            rows = []
            for t, width in [(0, 0), (.36, .27), (.67, .19), (1, 0)]:
                center = origin + axis*length*t + Vector((0, rise*t+length*.22*sin(pi*t), 0))
                row = []
                for j in ([-1, 0, 1] if width else [0]):
                    p = center + cross*(width*j*length) + Vector((0, width*abs(j)*.22*length, 0))
                    row.append(flower.point(p, tone, (.6 if side < 0 else 1) *
                                             ((.77 if j == 0 else 1.02) if t else .43)))
                rows.append(row)
            a, b, c, d = rows
            for j in range(2):
                for face in [(a[0], b[j+1], b[j]), (b[j], b[j+1], c[j+1], c[j]),
                             (c[j], c[j+1], d[0])]:
                    flower.faces.append(face if side > 0 else face[::-1])

    for k, (x, z, h) in enumerate([(-.048, .019, .301), (.048, .016, .269), (.008, -.033, .375)]):
        flower.turn(x, z, [(.13, .004, 0x376133), (h, .002, 0x658338)], 5)
        for j in range(7):
            leaf(Vector((x, .172 + j*(h-.183)/7, z)), 2.4*j+k,
                 random.uniform(.097, .137), random.uniform(-.057, .027), random.choice([0x28572f, 0x386f39]))
        for j in range(10):
            leaf(Vector((x, h+.001*j, z)), 2.4*j, .106-j*.007, .011+j*.003,
                 random.choice([0xe0221e, 0xc90621, 0xfc312c]))
        flower.turn(x, z, [(h, .004, 0x668228), (h+.016, .009, 0xeeb22b), (h+.02, .001, gold)], 6)
    flower.finish()


advent()
paper()
poinsettia()
out = Path(__file__).resolve().parents[2] / "public/hytta/advent.glb"
bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_materials="NONE",
                          export_vertex_color="ACTIVE", export_texcoords=True)
