"""Cabin light fixtures and gathered linen. blender -b --factory-startup -P tools/hytta/fittings.py"""
from math import cos, exp, pi, sin, tau
from pathlib import Path

import bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
iron, copper, brass, enamel = "39302a", "c3784a", "d7a765", "f1dfc7"


class Surface:
    """Indexed surfaces in local metres, Y up and Z facing the room."""

    def __init__(self, name):
        self.name = name
        self.vertices, self.faces, self.tint, self.uv = [], [], [], []

    def point(self, xyz, color, light=1, uv=(0, 0)):
        x, y, z = xyz
        self.vertices.append((x, -z, y))
        self.tint.append(tuple(light * ((v / 255 + .055) / 1.055)**2.4 for v in bytes.fromhex(color)))
        self.uv.append(uv)
        return len(self.vertices) - 1

    def join(self, a, b, closed=True):
        for j in range(0 if closed else 1, len(a)):
            self.faces.append((a[j-1], a[j], b[j], b[j-1]))

    def turn(self, x, z, profile, count=24, flute=0):
        last = None
        for h, radius, color in profile:
            row = []
            for i in range(count):
                a = i*tau/count
                r = radius * (1 + flute*cos(a*12))
                row.append(self.point((x + r*cos(a), h, z - r*sin(a)), color))
            if last:
                self.join(last, row)
            last = row

    def tube(self, points, radius, color, count=6):
        rings = []
        for i, p in enumerate(points):
            tangent = Vector(points[min(i+1, len(points)-1)]) - Vector(points[max(0, i-1)])
            normal = tangent.normalized()
            across = normal.cross(Vector((1, 0, 0))).normalized()
            up = normal.cross(across)
            row = []
            for j in range(count):
                a = j*tau/count
                row.append(self.point(Vector(p)+radius*(cos(a)*across+sin(a)*up), color))
            if rings:
                self.join(rings[-1], row)
            rings.append(row)

    def build(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.vertices, [], self.faces, shade_flat=False)
        dye = mesh.color_attributes.new(name="Finish", type="BYTE_COLOR", domain="POINT")
        for i, entry in enumerate(dye.data):
            entry.color = (*self.tint[i], 1)
        uv = mesh.uv_layers.new(name="Thread")
        for i, loop in enumerate(mesh.loops):
            uv.data[i].uv = self.uv[loop.vertex_index]
        mesh.update()
        assert not mesh.validate(), self.name
        bpy.context.collection.objects.link(bpy.data.objects.new(self.name, mesh))


def curtains():
    linen = Surface("folds")
    rod = Surface("rings")
    # Narrow heading, release below the tie, weighted hem. Pinch and
    # twist vary along each pleat. The colour falloff sits in the folds.
    last = None
    for v in [0, .007, .012, .03, .15, .3, .46, .56,
              .615, .67, .77, .88, .969, .983, 1]:
        row = []
        gather = exp(-((v-.615)*6)**2)
        for i in range(37):
            u = i/36
            a = 12*pi*u + .52*sin(9*v+6*u) + .16*sin(17*u-8*v)
            wave = cos(a) + .13*cos(2*a)
            x = (u-.5)*(1-.61*gather) + .23*gather + .035*sin(4*v)*sin(pi*v)
            z = .112*wave*(1-.65*gather) + .04*sin(5*u+v*3) + .024*sin(21*v+8*u)*gather
            y = -v - .004*(1-wave) - .007*v*sin(9*u)
            color = "a58365" if i == 1 or v in (.012, .983) else "ebe2cf"
            light = (.74+.24*wave)*(1-.26*gather)*(.85 if v in (.03, .969) else 1)
            row.append(linen.point((x, y, z), color, light, (u*2.6, v*8)))
        if last:
            linen.join(row, last, False)
        last = row
    for i in range(7):
        x = i/6-.5
        rod.tube([(x, .052+.068*cos(j*tau/8), -.048+.068*sin(j*tau/8)) for j in range(9)],
                 .009, brass, 4)
    cord = Surface("cord")
    for k in range(3):
        # The back of the rope disappears into the folds.
        last = None
        for j in range(17):
            a = tau*j/16
            row = []
            for i in range(4):
                b = tau*i/4
                row.append(cord.point(((.247+.016*cos(b))*cos(a),
                                       .03*(k-1)+.016*sin(b)-.036*sin(a),
                                       (.122+.016*cos(b))*sin(a)), brass if k == 1 else copper))
            if last:
                cord.join(row, last)
            last = row
    cord.turn(-.07, .13, [(-.31,.046,copper),(-.29,.048,brass),(-.26,.04,copper),
                           (-.14,.019,brass),(-.13,.033,brass),(-.1,.032,brass),
                           (-.09,.015,copper),(-.028,.008,copper)], 12)
    for model in (linen, rod, cord):
        model.build()


def lamps():
    lamp = Surface("pendant")
    # A continuous profile rolls back underneath to the enamel reflector.
    lamp.turn(0, 0, [(6.08,.17,enamel), (5.98,.32,enamel), (5.88,.46,enamel),
              (5.72,.57,enamel), (5.62,.71,enamel), (5.51,.866,enamel),
              (5.49,.886,brass), (5.49,.908,brass), (5.519,.919,copper),
              (5.54,.899,copper), (5.545,.88,copper), (5.57,.86,copper),
              (5.67,.72,copper), (5.76,.61,copper), (5.92,.49,copper),
              (6.02,.36,copper), (6.07,.28,copper), (6.09,.22,brass),
              (6.11,.22,brass), (6.13,.16,iron), (6.17,.145,iron),
              (6.2,.14,brass), (6.21,.09,brass), (6.32,.062,iron),
              (6.34,.026,iron), (9.27,.02,iron), (9.31,.17,iron), (9.4,.2,copper)], 72, .005)
    lamp.turn(0, 0, [(5.56,.07,iron),(5.59,.12,brass),(5.68,.128,iron),
                     (5.7,.13,brass),(5.98,.134,iron),(6.08,.2,iron)])
    glass = Surface("opal")
    glass.turn(0, 0, [(5.22,.001,enamel),(5.23,.078,enamel),(5.27,.144,enamel),
                      (5.34,.178,enamel),(5.44,.176,enamel),(5.54,.123,enamel),(5.59,.09,enamel)])
    sconce = Surface("sconce")
    sconce.tube([(0,3.51,.27),(0,3.51,.36),(0,3.41,.43),(0,3.32,.51),
                 (0,3.29,.63),(0,3.3,.68),(0,3.38,.68)], .041, iron, 10)
    sconce.turn(0,.68, [(3.29,.04,iron),(3.31,.11,iron),(3.34,.15,brass),(3.35,.17,brass),
                  (3.37,.17,iron),(3.4,.14,iron),(3.42,.118,brass),(3.45,.12,brass)],16)
    sconce.turn(0,.68, [(3.87,.11,iron),(3.89,.193,enamel),(3.9,.214,brass),(3.925,.212,brass),
                  (3.936,.19,iron),(3.99,.124,iron),(4.04,.089,iron),(4.07,.09,brass),
                  (4.08,.034,brass),(4.12,.027,iron),(4.14,.005,iron)],20)
    for side in [-1,1]:
        sconce.tube([(side*x,y,.68) for x,y in [(.12,3.34),(.17,3.41),(.184,3.49),
                     (.186,3.8),(.142,3.97)]], .016, iron)
    globe = Surface("chimney")
    globe.turn(0,.68, [(3.427,.105,"ffaf56"),(3.48,.142,"ffc270"),(3.55,.151,"ffdc95"),
                 (3.61,.134,"fff5da"),(3.68,.101,"ffdf9c"),(3.79,.09,"ffbb68"),
                 (3.85,.103,"ffab54"),(3.9,.102,"ffb24f")],16)
    for model in (lamp, glass, sconce, globe):
        model.build()


curtains()
lamps()
out = Path(__file__).resolve().parents[2] / "public/hytta/fittings.glb"
bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_materials="NONE",
                          export_vertex_color="ACTIVE", export_texcoords=True)
