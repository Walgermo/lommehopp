"""Blender -b -P tools/fjordrush.py. Reusable, vertex-painted hill props."""
from pathlib import Path
from math import cos, sin, pi, sqrt
from random import Random
import bpy
from mathutils import Vector

root = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
rng = Random(413)
pick = rng.uniform
snow = 'fffaff'
shade = '97afd6'
verts, faces, colors = [], [], []


def paint(name, smooth=True):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(ob)
    for face in mesh.polygons:
        face.use_smooth = smooth
    attr = mesh.color_attributes.new(name='Color', type='BYTE_COLOR', domain='POINT')
    for point, c in zip(attr.data, colors):
        point.color_srgb = tuple(bytes.fromhex(c)[i]/255 for i in range(3)) + (1,)
    verts.clear()
    faces.clear()
    colors.clear()


def rings(rows, n, point, cap=True):
    start = len(verts)
    for j in range(rows):
        for i in range(n):
            v, c = point(j, i*2*pi/n)
            verts.append(v)
            colors.append(c)
            if j:
                a = start + (j-1)*n
                b = a + (i+1) % n
                faces.append((a+i, b, b+n, a+i+n))
    if cap:
        faces.append(tuple(reversed(range(start, start+n))))
        end = start + (rows-1)*n
        faces.append(tuple(range(end, end+n)))


def twig(p, q, width, c, tip, n=5, taper=.45):
    axis = (q-p).normalized()
    u = axis.orthogonal().normalized()
    v = axis.cross(u)
    if n == 3:
        i = len(verts)
        verts.extend([p + width*(u*cos(a)+v*sin(a)) for a in (0,2*pi/3,4*pi/3)] + [q])
        colors.extend([c, c, c, tip])
        faces.extend([(i,i+1,i+3), (i+1,i+2,i+3), (i+2,i,i+3)])
        return
    rings(2, n, lambda j, a: (p.lerp(q, j) + (u*cos(a)+v*sin(a))*width*(taper if j else 1),
                               tip if j else c))


def lump(p, size, c, top, n=7):
    def shape(j, a):
        z = [-.86, -.08, .57, .91][j]
        r = sqrt(1-z*z)*pick(.84, 1.13)
        return (p + Vector((size[0]*r*cos(a), size[1]*r*sin(a), size[2]*z)),
                c if j == 0 else top)
    rings(4, n, shape)


# Overlapping scales curl outward. Dark roots and a pale lip on each one.
twig(Vector((0, 0, -.14)), Vector((0, 0, 1.03)), .21, '371b15', '58341d', 10)
for k in range(72):
    h = k/72
    a = k*2.399963 + pick(-.08, .08)
    radial = Vector((cos(a), sin(a), 0))
    tangent = Vector((-sin(a), cos(a), 0))
    size = sqrt(1-(h*1.62-.66)**2)
    end = pick(.36, .42)*size
    rim = rng.choice(['c08049', 'ae6237', '9a512c', 'cb8653'])

    def scale(j, theta):
        r = [.08, end*.82, end][j]
        u = cos(theta)*size*[.04, .125, .091][j]
        z = h + [.0, .105, .18][j] + .046*sin(theta) + 2.5*u*u
        return radial*r + tangent*u + Vector((0, 0, z)), ['3d2017', '824026', rim][j]

    rings(3, 5, scale)
    if rng.random() < .16 + h*.27 or k > 65:
        lump(radial*(end-.06) + Vector((0, 0, h+.225)), (.101, .10, .053), shade, snow, 5)
paint('Kongle')

# A clipping with secondary shoots, radial needles, berries and pillows of snow.
base = Vector((0, 0, -.23))
top = Vector((.18, .06, 1.35))
twig(base, top, .052, '492519', 'aa5d31')
for k in range(8):
    angle = 2.4*k
    start = base.lerp(top, .13 + .096*k)
    reach = Vector((cos(angle)*.52, sin(angle)*.52, .42))
    end = start + reach
    twig(start, end, .026, '422513', '995629')
    u = reach.orthogonal().normalized()
    v = reach.normalized().cross(u)
    for i in range(27):
        a = i*2.4
        rootlet = start.lerp(end, i/27)
        tip = rootlet + (u*cos(a)+v*sin(a))*pick(.11, .22) + reach*pick(.19, .36)
        twig(rootlet, tip, .022, '0f3021', rng.choice(['64954c', '426e37', '255637', '90ab5b']), 3, .09)
    for t in (.32, .68, .84):
        lump(start + reach*t + Vector((0, 0, .15)), (.17, .16, .109), shade, snow, 5)
    if k in (2, 5):
        for i in range(5):
            lump(end + Vector((.1*cos(2*i), .11*sin(2*i), i*.032)), (.065,)*3, '720f0a', 'e23717', 6)
paint('Granbar')

# Red plank boathouse. Ground datum is at the foot of the doors.
def box(x, y, z, w, d, h, color, pitch=0):
    i = len(verts)
    for k in range(8):
        u, v, t = ((k & 1)-.5)*w, (((k>>1) & 1)-.5)*d, ((k>>2)-.5)*h
        verts.append((x+u*cos(pitch)-t*sin(pitch), y+v, z+t*cos(pitch)+u*sin(pitch)))
        colors.append(color)
    for f in [(0,2,3,1), (4,5,7,6), (0,1,5,4), (3,2,6,7), (2,0,4,6), (1,3,7,5)]:
        faces.append(tuple(i+a for a in f))


trim = 'fff1d7'
box(0, 0, -1.12, 3.98, 5, 2.2, '4b3831')
box(0, 0, 1.21, 3.98, 5, 2.5, '68201a')
for i in range(21):
    x = (i-10)*.19
    h = 3.85 - .71*abs(x)
    box(x, 0, h/2, .181, 5.04, h, rng.choice(['a32416', 'bc3522', '8d221b']))
for side in (-1, 1):
    pitch = -side*.62
    for z, height, c in [(3.14,.19,'482822'), (3.34,.28,snow)]:
        box(side*1.1, 0, z, 2.86, 5.7, height, c, pitch)
    for y in (-2.83, 2.83):
        box(side*1.1, y, 3.07, 2.86, .16, .17, trim, pitch)
    for y in (-2.48, 2.48):
        box(side*1.96, y, 1.18, .16, .19, 2.5, trim)
    for y in (-1.35, 1.35):
        box(side*2.01, y, 1.43, .13, 1.02, 1.26, trim)
        box(side*2.10, y, 1.43, .07, .83, 1.03, 'ffac39')
        box(side*2.16, y, 1.43, .06, .82, .055, trim)
        box(side*2.16, y, 1.43, .06, .055, 1.06, trim)
    box(side*.65, -2.56, 1.08, 1.29, .09, 2.18, '75241a')
    for z in (.24, 1.95):
        box(side*.65, -2.64, z, 1.24, .11, .12, 'c86338')
    box(side*.65, -2.64, 1.1, 2.06, .11, .11, 'c86338', side*.98)
    box(side*1.36, -2.63, 1.1, .15, .14, 2.2, trim)
box(0, -2.63, 2.24, 2.88, .15, .16, trim)
box(0, -2.56, 2.92, .77, .16, .78, trim)
box(0, -2.68, 2.92, .60, .12, .62, 'ffac39')
box(0, -2.76, 2.92, .06, .05, .62, trim)
box(0, -2.76, 2.92, .61, .05, .06, trim)
paint('Naust', False)

# A log cabin overlooking the course, with deep snow on the ridge and a
# staggered stone footing. The wall facing uphill has a pair of lit windows.
for j in range(8):
    box(0, 0, -3.75+.5*j, 4.08, 4.05, .52, '534745')
    for i in range(5):
        box((i-2)*.8+.15*(j%2), -2.06, -3.75+.5*j, .78, .13, .48,
            rng.choice(['81716a', '706460', '605758']))
for i in range(21):
    x=(i-10)*.19
    h=3.67-.58*abs(x)
    box(x, 0, h/2, .19, 4, h, '60271a')
for i in range(12):
    box(0, 0, .11+.21*i, 4.29, 4.09, .19, rng.choice(['983b21','883222','a34421']))
for side in (-1,1):
    box(side*1.1,0,3.08,2.76,4.85,.17,'4a281b', -side*.53)
    box(side*1.1,0,3.27,2.88,4.95,.27,snow, -side*.53)
    box(side*1.1,-2.43,3.06,2.82,.13,.17,trim, -side*.53)
    box(side*1.97,0,1.23,.19,4.32,2.51,trim)
    x=side*.94
    box(x,-2.12,1.34,1.25,.14,1.56,trim)
    box(x,-2.22,1.34,1.04,.12,1.3,'ffac39')
    box(x,-2.3,1.34,.064,.06,1.34,'754525')
    for z in (1.11,1.57):
        box(x,-2.3,z,1.04,.06,.059,'754525')
    box(x,-2.31,.59,1.4,.42,.14,snow)
box(.91,.72,3.69,.62,.62,1.6,'413838')
box(.91,.72,4.51,.78,.78,.16,snow)
paint('Hytte',False)

# Cheese plane in ski units. +Y follows the run, Z=0 is the bearing face.
# Stamp the shoulders, rolled rim and raised cutting edge from one sheet.
def cheese_plane():
    # Distance from the socket, half width and folded height at the outer rim.
    profile = [
        (-.24,.10,-.035), (0,.147,0), (.23,.178,.009), (.36,.223,.017),
        (.46,.326,.026), (.55,.49,.035), (.75,.94,.045), (.84,1.08,.045),
        (.92,1.18,.046), (1,1.235,.045), (1.12,1.27,.043), (1.30,1.29,.04),
        (1.48,1.30,.032), (1.62,1.304,.027), (1.68,1.306,.025),
        (1.70,1.307,.025), (1.74,1.308,.025), (1.84,1.31,.025),
        (1.88,1.311,.025), (1.90,1.312,.025), (1.93,1.313,.026),
        (2,1.315,.027), (2.20,1.32,.031), (2.58,1.325,.035),
        (3,1.318,.036), (3.48,1.305,.032), (3.67,1.288,.025),
        (3.77,1.26,.017), (3.85,1.21,.01), (3.91,1.134,.006),
        (3.95,1.04,.002), (3.98,.85,0), (4,.62,-.012),
    ]
    sheet = []
    for y, w, roll in profile:
        # A rounded punch leaves two thin side bridges at the slot.
        throat = {1.70:1.09, 1.74:1.11, 1.84:1.11, 1.88:1.09}.get(y,1.045)
        inside = min(throat,.86*w)
        lip = {1.48:-.012, 1.62:-.035, 1.68:-.043, 1.9:.048, 1.93:.044, 2:.027}.get(y,0)
        # The pressed stiffening ribs fan out from the handle into the blade.
        rib = .038 * max(0, 1-((y-.81)/.62)**2)
        side = [(inside*.39,lip+rib*.08), (inside*.47,lip+rib),
                (inside*.54,lip+rib*.12), (inside*.73,lip),
                (inside*.9,lip*.91), (inside,lip*.42),
                (inside+.40*(w-inside),.20*roll), (w*.961,roll),
                (w*.992,roll-.004), (w,roll-.018)]
        row = [(-x,z) for x,z in reversed(side)] + [(0,lip)] + side
        # Extrude each side of the slot separately. Avoid orphan vertices.
        strip = {}
        for i,(x,z) in enumerate(row):
            if 1.68 < y < 1.90 and abs(i-len(side))<3:
                continue
            strip[i] = len(verts)
            edge = y == 1.90 and abs(i-len(side))<=3
            verts.extend([(x,y,z), (x,y,z-(.012 if edge else .038))])
            colors.extend(['fafcff' if edge or abs(i-len(side))==len(side)-1 else 'a6b8c8','8799ad'])
        if sheet:
            prev = sheet[-1]
            for i in range(len(row)-1):
                if all(i in r and i+1 in r for r in (prev,strip)):
                    faces.append((prev[i],prev[i+1],strip[i+1],strip[i]))
        sheet.append(strip)
    # Pair the top and underside and close every boundary including the mouth.
    borders = set()
    for face in faces.copy():
        faces.append(tuple(i+1 for i in reversed(face)))
        for a,b in zip(face,face[1:]+face[:1]):
            if (b,a) in borders:
                borders.remove((b,a))
            else:
                borders.add((a,b))
    for a,b in sorted(borders):
        faces.append((b,a,a+1,b+1))

    # Turned oiled wood, dark incised rings and a crimped stainless ferrule.
    # The handle beds into the snow with its crown just above the surface.
    def turn(shape):
        def point(j,a):
            y,r,c = shape[j]
            return ((r*cos(a),y,-.145+.037*y-r*.83*sin(a)),c)
        rings(len(shape),24,point)

    wood, dark, end = 'a65c2c', '532610', 'ca8549'
    turn([(-3.79,.09,dark),(-3.77,.17,wood),(-3.71,.247,wood),(-3.63,.292,end),
          (-3.49,.318,wood),(-3.41,.318,wood),(-3.39,.309,dark),(-3.35,.309,dark),
          (-3.33,.318,wood),(-3.26,.317,wood),(-3.24,.308,dark),(-3.21,.308,dark),
          (-3.19,.317,wood),(-2.8,.31,wood),(-2.2,.286,wood),(-1.62,.243,wood),
          (-1.15,.211,wood),(-.93,.211,wood),(-.76,.23,wood),(-.70,.23,dark),
          (-.64,.21,dark)])
    turn([(-.71,.22,'748697'),(-.692,.238,'d3dce5'),(-.646,.238,'ecf4ff'),
          (-.626,.226,'8c9aaa'),(-.35,.218,'bfccd7'),(-.315,.214,'f4f7fb'),
          (-.30,.185,'92a1ac'),(-.29,.145,'8499ac'),(-.18,.14,'cbd5df'),
          (-.09,.123,'98a9ba'),(.025,.096,'aabfcd')])
    paint('Slicer')


cheese_plane()

(root/'model').mkdir(exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=str(root/'model/Fjordrush.blend'))
bpy.ops.export_scene.gltf(filepath=str(root/'public/fjordrush.glb'), export_format='GLB',
                          export_vertex_color='ACTIVE', export_materials='NONE',
                          export_texcoords=False, export_animations=False)
