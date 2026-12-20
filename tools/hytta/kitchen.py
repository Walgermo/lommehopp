"""Rebuild with blender -b --factory-startup -t 2 -P tools/hytta/kitchen.py."""
from functools import lru_cache
from math import cos, sin, tau, hypot
from pathlib import Path
from random import Random

import bmesh
import bpy

bpy.ops.wm.read_factory_settings(use_empty=True)
output = Path(__file__).resolve().parents[2] / 'public/hytta/kitchen.glb'
output.parent.mkdir(parents=True, exist_ok=True)
parts = {}
rng = Random(634)

# Author in game coordinates (x right, y up, z forward), in millimetres.
def part(name):
    global points, polygons, colors
    assert name not in parts
    points, polygons, colors = parts[name] = ([], [], [])


def surface(vertices, faces, color):
    offset = len(points)
    points.extend(vertices)
    polygons.extend(tuple(i + offset for i in face) for face in faces)
    colors.extend([color] * len(vertices))


@lru_cache(None)
def stock(w, h, d, bevel):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(w, h, d), verts=bm.verts[:])
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=1, affect='EDGES')
    bm.verts.index_update()
    verts = [tuple(v.co) for v in bm.verts]
    faces = [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    return verts, faces


def board(x, y, z, w, h, d, color, bevel=0):
    verts, faces = stock(w, h, d, bevel)
    surface([(x+a, y+b, z+c) for a, b, c in verts], faces, color)


def turn(x, y, z, profile, color, n=12, axis='y', ring=False):
    """Turned wood or cast metal. Profile (radius, height) runs base to tip."""
    verts, faces = [], []
    for radius, height in profile:
        for i in range(n):
            a = tau * i / n
            u, v = radius*cos(a), radius*sin(a)
            if axis == 'y':
                verts.append((x+u, y+height, z-v))
            elif axis == 'z':
                verts.append((x+u, y+v, z+height))
            else:
                verts.append((x+height, y+u, z+v))
    for j in range(len(profile) if ring else len(profile) - 1):
        p, q = j*n, ((j+1) % len(profile))*n
        for i in range(n):
            k = (i+1) % n
            faces.append((p+i, p+k, q+k, q+i))
    if not ring:
        faces.extend([range(n-1, -1, -1), range(len(verts)-n, len(verts))])
    surface(verts, faces, color)


def dot(x, y, z, r, color, n=10):
    surface([(x+r*cos(tau*i/n), y+r*sin(tau*i/n), z) for i in range(n)],
            [range(n)], color)


def stroke(x, y, z, path, width, color, steps=10):
    # Cubic brushstroke with tapered ends, flattened against the painted door.
    verts, faces = [], []
    for i in range(steps+1):
        t, s = i/steps, 1-i/steps
        a, b, c, d = path
        px, py = [s**3*a[k] + 3*s*s*t*b[k] + 3*s*t*t*c[k] + t**3*d[k] for k in (0, 1)]
        dx, dy = [s*s*(b[k]-a[k])+2*s*t*(c[k]-b[k])+t*t*(d[k]-c[k]) for k in (0, 1)]
        r = (.5 + .5*width*sin(t*tau/2)**.8) / hypot(dx, dy)
        for j in (-1, 1):
            verts.append((x+px-j*dy*r, y+py+j*dx*r, z))
        k = 2*i
        if i:
            faces.append((k-2, k, k+1, k-1))
    surface(verts, faces, color)


ink, gold, cream = '292331', 'e5a641', 'fff0be'
red, oxblood = 'c33729', '862620'
teal, dark, blue, sage = '29766e', '123941', '185058', '91bf92'
iron, steel, pewter = '252b35', '58606a', '9c9992'
brass, bronze = 'eabb68', 'a56630'


def bouquet(x, y, z):
    # Backbone of an acanthus scroll, with a red tulip at its crown.
    stroke(x,y,z, [(0,-390),(-190,-120),(180,50),(0,285)], 20, gold, 18)
    stroke(x,y,z+1, [(10,-375),(-150,-110),(190,64),(6,270)], 9, cream, 18)
    for sign in (-1, 1):
        def petal(path, w, color, layer=2):
            stroke(x, y, z+layer, [(sign*px, py) for px, py in path], w, color)
        petal([(0,225),(80,255),(88,353),(151,379)], 54, red)
        petal([(0,229),(50,279),(45,349),(93,416)], 39, 'f3683e', 3)
        petal([(0,214),(84,218),(139,297),(143,334)], 22, gold, 4)
        petal([(0,203),(77,200),(162,271),(162,313)], 8, cream, 5)
        petal([(0,-405),(69,-293),(194,-298),(156,-181)], 30, sage)
        petal([(2,-408),(73,-333),(185,-338),(182,-258)], 14, gold, 3)
        petal([(0,-364),(51,-208),(129,-248),(125,-133)], 28, teal, 4)
        for k, r in enumerate((10, 7, 5)):
            dot(x+sign*(126+22*k), y+396-11*k, z+6, r, cream)
            dot(x+sign*(106+24*k), y-371+14*k, z+6, r, gold)
    stroke(x,y,z+5, [(0,236),(-3,300),(-16,371),(0,439)], 65, red)
    stroke(x,y,z+6, [(0,265),(0,300),(-10,357),(0,399)], 14, gold)
    for s in (1, -1):
        def curl(path, w, color, layer):
            stroke(x, y, z+layer, [(s*a, s*b) for a, b in path], w, color, 14)
        curl([(24,51),(-115,-30),(-218,118),(-128,153)], 26, sage, 2)
        curl([(13,40),(-54,-36),(-171,5),(-172,43)], 11, gold, 3)
        curl([(21,60),(-44,30),(-113,89),(-101,129)], 28, teal, 3)
        curl([(44,101),(26,146),(-38,168),(-63,118)], 15, cream, 4)
        dot(x-s*128, y+s*145, z+4, 29, red)
        dot(x-s*128, y+s*145, z+5, 13, gold)
        dot(x-s*128, y+s*145, z+6, 6, cream)
    for i in range(8):
        a = tau*i/8
        stroke(x,y,z+7, [(r*cos(a),r*sin(a)) for r in (0, 25, 40, 73)], 26, red)
    dot(x,y,z+8, 25, gold)
    dot(x,y,z+9, 14, cream)


def cabinet():
    part('cabinet__back')
    for i in range(8):
        board(i*172-602, 1030, -264, 172, 1620, 48, (dark,blue)[i%2], 4)
    part('cabinet__skirt')
    board(0,174,-13,1550,58,546,dark,12)
    board(0,206,-13,1532,14,540,gold,4)
    board(0,236,-13,1560,50,560,teal,10)
    board(0,271,-13,1500,20,520,oxblood,4)
    part('cabinet__shelf')
    board(0,1510,-12,1460,36,518,teal,6)
    board(0,1512,251,1396,10,10,gold)
    board(0,910,165,44,1200,70,dark,5)
    for s, tag in [(-1, 'left'), (1, 'right')]:
        part('cabinet__'+tag+'side')
        board(s*701,1050,-21,78,1560,528,teal,8)
        board(s*739,1030,-34,24,1330,392,dark,7)
        board(s*749,1030,-34,18,1300,364,blue,5)
        for z in (185,-213):
            turn(s*668,0,z, [(62,0),(73,14),(50,37),(76,62),(76,91),(51,120),(66,147)],teal)
            turn(s*668,0,z, [(56,31),(58,44)],bronze)
        # Painted reed moulding and carved corner capitals.
        turn(s*701,280,239, [(49,0),(53,36),(35,88),(48,133),(34,199),
                              (34,1330),(49,1374),(36,1410),(53,1475),(54,1525)], teal)
        for yy in (371,477,1601,1693):
            turn(s*701, yy, 239, [(38,-9),(43,-5),(43,6),(38,10)], gold)
        x = 327*s
        part('cabinet__'+tag+'door')
        board(x,887,211,646,1200,66,dark,9)
        board(x,887,244,636,1180,28,teal,10)
        board(x,887,257,518,1068,18,oxblood,7)
        board(x,887,264,486,1036,16,gold,5)
        board(x,887,270,466,1016,16,blue,6)
        bouquet(x,887,279)
        for yy in (457,1317):
            board(603*s,yy,260,165,33,15,ink,6)
            turn(s*646,yy,262, [(15,-39),(15,39)],ink,8)
            for k in (542,608):
                turn(k*s,yy,266, [(8,0),(6,7)],brass,8,'z')
        turn(48*s,903,256, [(25,0),(25,9),(12,12),(12,26),(26,31),(26,47),(18,54)],brass,12,'z')
        part('cabinet__'+tag+'drawer')
        board(x,1662,3,644,254,462,dark,6)
        board(x,1662,228,636,244,62,teal,9)
        board(x,1662,256,536,151,24,oxblood,9)
        board(x,1662,267,516,131,18,red,7)
        for side in (-1,1):
            dot(x+side*200,1662,277,25,gold)
            dot(x+side*200,1662,278,17,cream)
            turn(x+side*85,1662,272, [(24,0),(24,10),(12,14),(12,26)],bronze,10,'z')
        turn(x,1662,294, [(12,-102),(16,-84),(11,-62),(11,62),(16,84),(12,102)], brass,8,'x')
    part('cabinet__cornice')
    board(0,1821,-14,1500,50,540,dark,10)
    board(0,1852,-14,1540,22,540,gold,6)
    board(0,1906,-14,1530,90,540,oxblood,5)
    for i in range(-8,9):
        x = 84*i
        surface([(x,1873,257),(x+33,1906,257),(x,1939,257),(x-33,1906,257)],[(0,1,2,3)],gold)
        dot(x,1906,258,13,red,8)
    board(0,1960,-14,1590,35,566,teal,8)
    board(0,1980,-10,1600,13,572,cream,4)
    board(0,2011,0,1650,58,620,teal,14)


def barrel():
    # The barrel bulges along its length. Leave a shadowed seam between staves.
    oak = ['a2582a','ae6132','c57a3b','b86830','c27a40','af602d']
    count = 20
    levels = [(0,319),(12,329),(178,364),(333,389),(510,397),
              (687,389),(842,364),(1008,329),(1020,319)]
    for i in range(count):
        a = i*tau/count
        if i%4 == 0:
            part(f'barrel__staves{i//4}')
        def radial(r, y, da):
            return (r*sin(a+da), y, r*cos(a+da))
        width = tau/(2*count)
        vertices, faces = [], []
        for j, (y, r) in enumerate(levels):
            for dr, da in [(-29,-width),(-6,-width),(0,-width+.012),
                           (0,width-.012),(-6,width),(-29,width)]:
                vertices.append(radial(r+dr, y, da))
            if j:
                for k in range(6):
                    u, v = (j-1)*6+k, (j-1)*6+(k+1)%6
                    faces.append((u,v,v+6,u+6))
        faces.extend((range(5,-1,-1),range(len(vertices)-6,len(vertices))))
        color = oak[i%len(oak)]
        surface(vertices,faces,color)
        # Thin uneven grain strokes, parallel to the tangent plane of the stave.
        for _ in range(6):
            y0, y1 = rng.sample([2,3,4,5],2)
            u = rng.uniform(-45,45)
            verts = []
            for j in range(min(y0,y1),max(y0,y1)+1):
                y, r = levels[j]
                x = u + rng.uniform(-4,4)
                w = rng.uniform(1,4)
                depth = r*cos(width-.012)+1
                for dx in (x-w,x+w):
                    verts.append((depth*sin(a)+dx*cos(a), y, depth*cos(a)-dx*sin(a)))
            surface(verts,[(j,j+1,j+3,j+2) for j in range(0,len(verts)-2,2)],
                    rng.choice(['9c5428','d78c49']))
    for i, (y, r, taper) in enumerate([(65,345,7),(300,391,4),(720,391,-4),(955,345,-7)]):
        part(f'barrel__hoop{i}')
        turn(0,y,0, [(r-taper-6,-35),(r-taper+3,-29),(r+taper+3,29),(r+taper-6,35),
                     (r+taper-14,35),(r-taper-14,-35)],iron,32,ring=True)
        for j in range(12):
            a = tau*(j+.25*i)/12
            verts = []
            for depth, radius in [(r+1,12),(r+10,8)]:
                for k in range(6):
                    x = radius*cos(k*tau/6)
                    verts.append((depth*sin(a)+x*cos(a),y+radius*sin(k*tau/6),
                                  depth*cos(a)-x*sin(a)))
            surface(verts,[(k,(k+1)%6,6+(k+1)%6,6+k) for k in range(6)]+[range(6,12)],pewter)
    part('barrel__head')
    turn(0,0,0, [(303,969),(303,1006)],'ba7136',32)
    for x in (-240,-160,-80,0,80,160,240):
        z = (299**2-x*x)**.5
        board(x,1006,0,3,2,2*z,'713816')
    for i in range(8):
        a = i*tau/8
        surface([(u*cos(a)-v*sin(a),1008,u*sin(a)+v*cos(a))
                 for u,v in [(13,0),(87,38),(203,0),(87,-38)]],[(0,1,2,3)],'78401e')
    turn(0,0,0,[(217,1005),(227,1005),(227,1009),(217,1009)],'78401e',32,ring=True)
    part('barrel__foot')
    turn(0,0,0, [(303,10),(303,39)],'8e4a26',24)
    part('barrel__bung')
    turn(0,510,383, [(57,0),(57,22),(48,27)],'6f331a',16,'z')
    turn(0,510,410, [(40,-2),(38,9),(32,14)],'e9ad64',12,'z')


def cookstove():
    part('cookstove__base')
    board(0,181,-43,1114,75,685,iron,14)
    board(0,232,-43,1094,28,666,steel,7)
    for x in (-460,460):
        for z in (-305,221):
            turn(x,0,z, [(61,0),(63,22),(35,54),(52,110),(71,127),(71,153)],iron)
            turn(x,0,z, [(42,64),(46,80)],bronze)
    part('cookstove__back')
    board(0,541,-336,1040,615,64,iron,8)
    for s, tag in [(-1, 'left'), (1, 'right')]:
        part('cookstove__'+tag+'side')
        board(s*507,549,-46,59,611,647,iron,9)
        board(s*537,551,-46,26,509,535,oxblood,9)
        for j in range(-2,3):
            board(s*553,551,j*90-46,23,439,36,iron,10)
        turn(s*517,236,263, [(40,0),(40,44),(26,92),(26,519),(40,560),(40,605)],steel)
        for y in (318,760):
            turn(s*517,y,263, [(32,-14),(32,14)],brass,10)
    part('cookstove__hob')
    board(0,859,-27,1146,48,721,steel,10)
    board(0,894,-27,1154,22,728,brass,6)
    board(0,924,-27,1180,48,756,iron,10)
    # Removable graduated iron rings, with slots for a lifting hook.
    for i, (x,z,r) in enumerate([(-297,124,178),(251,116,171),(-268,-218,134),(278,-218,144)]):
        part(f'cookstove__plate{i}')
        turn(x,948,z,[(r+12,0),(r+9,8),(r+5,13)],steel,24)
        turn(x,960,z,[(r,0),(r-6,7)],ink,24)
        for radius in (r*.66,r*.37):
            turn(x,967,z,[(radius+6,0),(radius+3,3),(radius-2,3),(radius-4,0)],steel,24,ring=True)
        board(x,967,z,48,3,13,steel)
    part('cookstove__rail')
    for x in (-475,475,0):
        turn(x,847,325,[(27,0),(27,17),(14,23),(14,59)],bronze,10,'z')
    turn(0,847,382, [ (23,-546),(23,-515),(15,-505),(15,505),(23,515),(23,546)],brass,12,'x')
    part('cookstove__firebox')
    board(-285,538,230,395,596,107,iron,10)
    board(-285,620,274,367,379,47,steel,12)
    board(-285,620,296,330,342,36,iron,9)
    for k in range(-3,4):
        x = -285+38*k
        h = 242-12*k*k
        board(x,612,314,23,h,14,'d84922',6)
        board(x,594,321,16,h-55,8,'ff9e33',3)
        board(x,574,325,10,h-91,4,'ffdc72')
    for y in (568,657):
        board(-285,y,328,309,18,25,iron,7)
    turn(-427,606,310, [(18,0),(18,18),(12,22),(12,37),(24,40),(22,57)],brass,10,'z')
    part('cookstove__oven')
    board(199,539,219,561,599,134,iron,9)
    board(199,606,288,550,408,56,steel,12)
    board(199,606,312,508,372,35,oxblood,11)
    board(199,606,329,460,329,22,red,10)
    board(199,606,340,426,298,13,oxblood,5)
    for x in (24,374):
        turn(x,723,344, [(23,0),(23,7),(12,12),(12,34)],bronze,10,'z')
        board(x,409,319,74,51,41,steel,7)
    turn(199,723,380, [(16,-192),(16,192)],brass,10,'x')
    # Enamel thermometer with a needle and a hot zone.
    turn(199,574,345, [(89,0),(89,12),(81,19)],brass,24,'z')
    dot(199,574,365,77,cream,24)
    for i in range(-5,6):
        a = i*.38
        dot(199+61*sin(a),574+61*cos(a),366,5,ink if i<3 else red,6)
    stroke(199,574,367, [(-9,-11),(0,0),(21,26),(42,48)],8,red)
    dot(199,574,368,10,iron)
    for x in (36,362):
        for s in (-1,1):
            stroke(x,574,348+s, [(0,0),(32*s,32),(-24*s,35),(0,68)],10,gold)
            stroke(x,574,348+s, [(0,0),(32*s,-32),(-24*s,-35),(0,-68)],10,gold)
    part('cookstove__ashpan')
    for x,w in [(-285,367),(199,540)]:
        board(x,321,293,w,121,55,steel,11)
        board(x,321,319,w-40,82,23,iron,6)
        for dx in (-61,61):
            turn(x+dx,321,328, [(13,0),(13,36)],bronze,8,'z')
        turn(x,321,364, [(12,-78),(12,78)],brass,8,'x')


cabinet()
barrel()
cookstove()

# Account for the asymmetrical bung so the game can place a lantern centrally.
cask = [verts for name, (verts, _, _) in parts.items() if name.startswith('barrel__')]
for axis in (0, 2):
    coords = [v[axis] for verts in cask for v in verts]
    centre = (min(coords) + max(coords)) / 2
    factor = 810 / (max(coords) - min(coords))
    for verts in cask:
        for i, v in enumerate(verts):
            p = list(v)
            p[axis] = (p[axis] - centre) * factor
            verts[i] = tuple(p)

for name, (vertices, faces, paint) in parts.items():
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(x*.001,-z*.001,y*.001) for x,y,z in vertices], [], faces)
    assert not mesh.validate(), name
    attr = mesh.color_attributes.new(name='paint', type='BYTE_COLOR', domain='POINT')
    for col, rgb in zip(attr.data, paint):
        col.color_srgb = (*[c/255 for c in bytes.fromhex(rgb)], 1)
    obj = bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)

bpy.ops.export_scene.gltf(filepath=str(output), export_format='GLB', export_materials='NONE',
                          export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=True,
                          export_texcoords=False, export_animations=False)
