"""Hytta heirlooms. Run blender --background --factory-startup -t 2 -P tools/hytta/finale.py.

Each mesh is one breakable piece. Coordinates in metres, front faces Blender -Y.
"""
from math import cos, sin, pi, tau
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
root = Path(__file__).resolve().parents[2]
parts = {}
ink, dark, oak, pine, honey = '19232d', '4d211e', '984126', 'cf6b31', 'eba451'
verdigris, teal, mint = '123b42', '196461', '63c9b2'
berry, red, coral = '80162a', 'cf2736', 'ff6443'
ivory, cream = 'fff0c1', 'f6ce81'
bronze, copper, brass, gold = '702d1a', 'cf6229', 'e59331', 'ffcf61'
slate, ice, glint = '28536a', '89d0de', 'c2f7ff'
identity = Matrix.Identity(3)
front = Matrix.Rotation(pi/2, 3, 'X')


def add(points, faces, color, smooth=False):
    vs, fs, colors, shading = parts.setdefault(part, ([], [], [], []))
    start = len(vs)
    vs.extend(points)
    fs.extend(tuple(start + i for i in f) for f in faces)
    colors.extend([color] * len(points) if isinstance(color, str) else color)
    shading.extend([smooth] * len(faces))


def loft(rows, color, smooth=False, closed=False):
    """Connect CCW contours in order along a spindle, wood profile or strap."""
    n, k = len(rows[0]), len(rows)
    faces = []
    for i in range(k if closed else k-1):
        a, b = n*i, n*((i+1)%k)
        for j in range(n):
            t = (j+1)%n
            faces.append((a+j, a+t, b+t, b+j))
    if not closed:
        faces.extend((tuple(reversed(range(n))), tuple(range(n*(k-1), n*k))))
    add([p for row in rows for p in row], faces, color, smooth)


def turn(origin, profile, n=12, orient=identity, smooth=True):
    rows, colors = [], []
    for z, radius, c in profile:
        rows.append([Vector(origin) + orient @ Vector((radius*cos(i*tau/n), radius*sin(i*tau/n), z))
                     for i in range(n)])
        colors.extend([c]*n)
    loft(rows, colors, smooth)


def button(origin, radius, color, n=12, depth=.01, orient=front):
    turn(origin, [(0, radius, color), (depth*.75, radius, color), (depth, radius*.84, color)], n, orient)


def tube(path, radius, color, n=6, closed=False):
    path = list(map(Vector, path))
    rows = []
    for i, p in enumerate(path):
        a = path[i-1] if i or closed else p
        b = path[(i+1)%len(path)] if closed or i+1 < len(path) else p
        axis = (b-a).normalized()
        u = (axis.orthogonal() if not i else v.cross(axis)).normalized()
        v = axis.cross(u)
        rows.append([p + radius*(cos(j*tau/n)*u + sin(j*tau/n)*v) for j in range(n)])
    loft(rows, color, True, closed)


def plank(levels, bevel, color, origin=(0, 0, 0), orient=identity):
    """Chamfered plank, levels are height, half width and half depth."""
    rows = []
    for z, x, y in levels:
        b = min(bevel, x*.8, y*.8)
        rows.append([Vector(origin) + orient @ Vector((u, v, z))
                     for u, v in [(x, y-b), (x-b, y), (b-x, y), (-x, y-b),
                                  (-x, b-y), (b-x, -y), (x-b, -y), (x, b-y)]])
    loft(rows, color)


def board(p, w, d, h, color, b=.012, orient=identity):
    b = min(b, min(w, h, d)*.22)
    x, y, z = w/2, d/2, h/2
    plank([(-z, x-b, y-b), (b-z, x, y), (z-b, x, y), (z, x-b, y-b)], b*1.3, color, p, orient)


def petal(p, angle, length, width, color, orient=identity):
    # Almond-shaped raised brushstroke, pointing upward at zero angle.
    m = orient @ Matrix.Rotation(angle, 3, 'Y')
    contour = [(0, 0), (.72, .35), (1, .64), (0, 1), (-1, .64), (-.72, .35)]
    points = [Vector(p) + m @ Vector((x*width, 0, z*length)) for x, z in contour]
    points.append(Vector(p) + m @ Vector((0, -.006, length*.6)))
    add(points, [(i, (i+1)%6, 6) for i in range(6)], color)


def rose(x, y, z, r, orient=identity):
    for i in range(8):
        petal((x, y, z), i*pi/4, r if i%2 == 0 else .73*r,
              .195*r, coral if i%2 == 0 else cream, orient)
    button((x, y, z), r*.265, gold, 10, .012, orient @ front)


# Painted longcase clock with a violin waist, stepped mouldings and moon finial.
part = 'clock__plinth'
for x in (-.29, .29):
    for y in (-.144, .144):
        turn((x, y, 0), [(0, .068, dark), (.03, .073, oak), (.068, .047, pine), (.088, .05, dark)], 8)
for z, w, d, h, c in [(.099, .815, .46, .075, dark), (.145, .79, .445, .029, brass),
                      (.255, .735, .392, .20, teal), (.362, .75, .425, .032, red),
                      (.395, .77, .435, .045, oak), (.423, .734, .415, .019, gold)]:
    board((0, 0, z), w, d, h, c)
rose(0, -.199, .254, .091)
for sign in (-1, 1):
    for i in range(5):
        petal((sign*(.083+i*.045), -.20, .247), sign*(.92 if i%2 else 2.18), .062, .016, mint)

part = 'clock__case'
waist = [(.42, .35), (.48, .33), (.61, .277), (.79, .249), (1.18, .245),
         (1.33, .257), (1.43, .29), (1.5, .348), (1.57, .358)]
plank([(z, x, .176) for z, x in waist], .046, teal)
for sign in (-1, 1):
    for inset, y, r, c in [(.021, -.155, .018, gold), (.064, -.174, .012, mint)]:
        tube([(sign*(x-inset), y, z) for z, x in waist], r, c)
    petal((sign*.177, -.181, .442), sign*.32, .145, .029, coral)
    petal((sign*.16, -.181, 1.524), sign*2.79, .145, .029, cream)
# Dark inset behind the brass pendulum with pale glass reflection.
for inset, y, c in [(0, -.18, brass), (.017, -.19, verdigris)]:
    plank([(z, w-inset, .008) for z, w in [(.50+inset, .084), (.59, .176), (.73, .18),
                                         (.865, .145), (1.29, .145), (1.396-inset, .06)]],
          .005, c, (0, y, 0))
for x, z, length in [(-.102, .959, .109), (-.096, 1.031, .172), (.078, .754, .089)]:
    petal((x, -.199, z), .34, length, .007, slate)

part = 'clock__pendulum'
board((0, -.209, 1.025), .032, .019, .745, brass)
for x in (-.067, .067):
    turn((x, -.208, 0), [(.98+x, .016, bronze), (1+x, .032, brass), (1.21+x, .032, gold),
                         (1.22+x, .006, brass), (1.38, .005, brass)], 8)
turn((0, -.202, .674), [(0, .118, bronze), (.018, .134, brass), (.03, .128, gold),
                        (.033, .105, copper), (.045, .083, gold), (.048, .024, cream)], 24, front)
button((0, -.246, .674), .023, red)

part = 'clock__hood'
for z, w, d, h, c in [(1.513, .727, .426, .068, dark), (1.552, .808, .445, .04, red),
                      (1.58, .86, .465, .035, gold), (1.918, .719, .339, .67, teal),
                      (2.211, .791, .403, .059, dark), (2.252, .825, .428, .04, brass)]:
    board((0, 0, z), w, d, h, c)
# Paired turned pilasters and curled pediment around a guild star.
plank([(2.25, .38, .153), (2.29, .35, .153), (2.34, .218, .153),
       (2.419, .145, .153), (2.467, .052, .153)], .021, teal)
rose(0, -.158, 2.356, .092)
for sign in (-1, 1):
    x = sign*.353
    turn((x, -.161, 0), [(1.59, .052, bronze), (1.628, .058, gold), (1.659, .032, brass),
                          (1.683, .043, oak), (2.112, .036, pine), (2.132, .045, dark),
                          (2.165, .055, gold), (2.198, .049, bronze)])
    for z in (1.646, 2.135):
        turn((x, -.161, z), [(0, .05, brass), (.013, .052, gold)])
    tube([(sign*u, -.148, v) for u, v in [(.366, 2.259), (.32, 2.311), (.223, 2.36),
          (.145, 2.439), (.07, 2.481), (0, 2.497)]], .023, brass)
    turn((x, 0, 2.26), [(0, .053, oak), (.044, .031, dark), (.079, .055, brass),
                        (.109, .041, gold), (.157, .005, brass)])
    for z in (1.683, 2.129):
        rose(sign*.257, -.174, z, .052)

part = 'clock__dial'
turn((0, -.165, 1.908), [(0, .301, dark), (.016, .32, oak), (.034, .311, brass),
     (.045, .304, gold), (.048, .289, bronze), (.04, .281, teal), (.04, .266, brass),
     (.039, .252, cream), (.039, .219, ivory), (.039, .125, ivory), (.039, .122, brass),
     (.039, .118, ivory), (.039, .01, cream)], 48, front)
for i in range(60):
    a = i*tau/60
    petal((.235*sin(a), -.206, 1.908+.235*cos(a)), a, .024 if i%5 == 0 else .014,
          .01 if i%5 == 0 else .004, red if i%5 == 0 else bronze)
# Raised Roman chapter ring.
numerals = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI']
for i, roman in enumerate(numerals):
    m = Matrix.Rotation(i*tau/12, 3, 'Y')
    for j, letter in enumerate(roman):
        x = .032*(j-(len(roman)-1)/2)
        for sign in ([0] if letter == 'I' else [-1, 1]):
            a = sign*(.21 if letter == 'X' else .195)
            p = Vector((0, -.208, 1.908)) + m @ Vector((x + (sign*.006 if letter == 'V' else 0), 0, .19))
            board(p, .011, .006, .063, ink, .001, m @ Matrix.Rotation(a, 3, 'Y'))
for a, length, width in [(-.96, .121, .024), (1.047, .155, .015)]:
    petal((0, -.222, 1.908), a, length, width, ink)
    petal((0, -.222, 1.908), a+pi, .061, .012, ink)
button((0, -.224, 1.908), .026, red, 12, .016)
button((0, -.235, 1.908), .012, gold)

# Hanging copper centre lamp, surrounded by eight sconces and cut crystal drops.
part = 'chandelier__chain'
turn((0, 0, 0), [(5.66, .033, bronze), (5.735, .065, gold), (5.85, .157, copper),
                 (5.87, .184, brass), (5.90, .184, bronze)], 16)
for i in range(27):
    a = .42 + i*pi/2
    tube([(.056*sin(t)*cos(a), .056*sin(t)*sin(a), 1.45+i*.16+.103*cos(t))
          for t in (j*tau/10 for j in range(10))], .018, brass if i%2 else bronze, 5, True)

part = 'chandelier__shade'
turn((0, 0, 0), [(.523, .153, bronze), (.489, .448, brass), (.364, .623, gold),
     (.345, .659, brass), (.362, .685, gold), (.398, .681, brass), (.41, .64, bronze),
     (.451, .609, copper), (.493, .573, copper), (.51, .566, brass), (.54, .546, gold),
     (.557, .532, bronze), (.66, .469, copper), (.757, .356, copper), (.826, .228, brass),
     (.846, .192, bronze), (.876, .216, brass), (.897, .205, gold), (.914, .131, bronze)], 40)
for i in range(16):
    a = i*tau/16
    tube([(r*cos(a), r*sin(a), z) for r, z in [(.54, .545), (.469, .66), (.356, .757),
          (.23, .827)]], .012, brass, 5)
    button((.607*cos(a), .607*sin(a), .458), .022, gold, 8, .016,
           Matrix.Rotation(a+pi/2, 3, 'Z') @ front)

part = 'chandelier__flame_globe'
turn((0, 0, .104), [(0, .048, brass), (.02, .138, 'ffdf7a'), (.102, .24, 'fff8b2'),
     (.201, .292, 'fffad8'), (.337, .284, 'fffac1'), (.435, .208, 'ffdf7a')], 24)
turn((0, 0, 0), [(0, .012, bronze), (.048, .081, gold), (.077, .065, brass),
                 (.105, .115, gold), (.152, .109, copper)], 12)
part = 'chandelier__finial'
turn((0, 0, 0), [(.87, .145, dark), (.934, .169, copper), (.957, .102, gold), (.994, .107, brass),
                 (1.062, .132, bronze), (1.133, .127, copper), (1.182, .071, brass),
                 (1.21, .108, bronze), (1.25, .094, gold), (1.285, .066, brass),
                 (1.36, .043, bronze), (1.39, .07, brass), (1.429, .054, gold)], 20)
for i in range(8):
    a = i*tau/8
    def spoke(r, z):
        return (r*cos(a), r*sin(a), z)

    part = f'chandelier__flame{i}'
    tube([spoke(r, z) for r, z in [(.088, 1.11), (.239, 1.065), (.347, .981), (.477, .812),
          (.59, .665), (.694, .565), (.792, .522), (.886, .531), (.928, .565),
          (.93, .617)]], .033, copper, 8)
    tube([spoke(r, z) for r, z in [(.414, .89), (.519, .822), (.653, .821), (.72, .77),
          (.729, .7), (.703, .632), (.639, .605)]], .015, brass)
    turn(spoke(.93, .59), [(0, .047, bronze), (.032, .073, brass), (.049, .11, copper),
         (.074, .11, gold), (.082, .068, bronze), (.119, .064, gold), (.133, .052, brass)], 12)
    # Keep the wax below the emissive threshold of the flame shader.
    turn(spoke(.93, .72), [(0, .049, cream), (.205, .049, 'fcf0c1'), (.22, .043, cream),
                            (.225, .018, 'fcf0c1'), (.24, .008, bronze)], 10)
    turn(spoke(.93, .952), [(0, .018, 'ffdf77'), (.044, .047, 'fffada'), (.082, .036, 'ffef93'),
                             (.162, .003, 'ffdb54')], 9)
    # Glass teardrops, alternating pale blue and white facets.
    tube([spoke(.83, .521), spoke(.83, .37)], .011, brass, 6)
    turn(spoke(.83, .17), [(0, .005, ice), (.121, .057, glint), (.15, .052, 'fcf8eb'),
                            (.187, .019, ice), (.208, .022, gold)], 6, smooth=False)


# Rocker with turned spindles, bent runners and embroidered Selbu seat.
for side in (-1, 1):
    x = .309*side
    part = 'rocker__' + ('left' if side == -1 else 'right')
    for y in (-.222, .207):
        turn((x, y, 0), [(.053, .036, dark), (.112, .043, oak), (.131, .04, pine),
             (.145, .026, dark), (.225, .019, oak), (.279, .034, pine), (.302, .042, honey),
             (.319, .041, dark), (.352, .036, oak), (.409, .038, pine)], 10)
    # Follow the arc with a continuous chamfered profile along each runner.
    runner = []
    for i in range(21):
        y = (i-10)*.05
        z = .035 + y*y*.529
        runner.append([(x+u, y, z+v) for u, v in [(.037, .023), (.037, -.023),
            (.026, -.035), (-.026, -.035), (-.037, -.023), (-.037, .023),
            (-.026, .035), (.026, .035)]])
    loft(runner, oak)
    tube([(x+.037*side, row[0][1], row[0][2]-.024) for row in runner], .007, honey, 5)
    # Back stiles and small gilt knobs.
    lean = Matrix.Rotation(-.222, 3, 'X')
    turn((x, .179, .403), [(0, .038, dark), (.315, .038, oak), (.333, .041, pine),
         (.373, .027, dark), (.502, .034, pine), (.565, .045, honey), (.6, .035, oak),
         (.71, .039, oak), (.738, .044, honey), (.753, .028, dark), (.788, .055, oak),
         (.815, .05, pine), (.844, .035, honey), (.85, .016, brass)], 10, lean)
    turn((x, -.18, .419), [(0, .039, dark), (.068, .051, pine), (.108, .04, oak),
         (.12, .043, honey), (.145, .03, dark), (.219, .025, oak), (.238, .045, pine),
         (.26, .041, dark)], 10)
    board((x, -.019, .701), .162, .601, .068, oak, .018)
    board((x, -.025, .726), .145, .58, .028, pine, .013)
    button((x, -.315, .704), .021, brass)
    for i in range(3):
        turn((x, -.075+i*.094, .426), [(0, .018, oak), (.062, .024, pine), (.11, .015, dark),
              (.192, .019, oak), (.237, .025, pine), (.259, .016, oak)], 8)

part = 'rocker__seat'
for y in (-.222, .207):
    tube([(-.31, y, .222), (.31, y, .222)], .023, oak, 10)
board((0, -.012, .405), .716, .607, .087, dark, .022)
board((0, -.012, .428), .724, .61, .06, pine, .022)
board((0, -.32, .421), .631, .014, .022, brass, .005)
for i in (-1, 1):
    button((i*.286, -.33, .415), .016, gold)

part = 'rocker__back'
for i in range(-3, 4):
    turn((.077*i, .179, .429), [(0, .019, oak), (.091, .022, pine), (.19, .015, dark),
         (.29, .014, oak), (.307, .021, honey), (.319, .018, oak), (.412, .026, pine),
         (.448, .023, oak), (.474, .014, dark), (.617, .021, oak)], 9, lean)
anchor = Vector((0, .321, 1.067))
plank([(-.082, .312, .028), (-.025, .312, .028), (.046, .252, .028), (.085, .154, .028),
       (.142, .074, .028), (.152, .045, .028)], .009, oak, anchor, lean)
for face in (-1, 1):
    m = lean @ Matrix.Rotation(pi if face == 1 else 0, 3, 'Z')
    board(anchor + m @ Vector((0, -.03, -.007)), .546, .013, .132, teal, .01, m)
    rose(*(anchor + m @ Vector((0, -.039, .013))), .079, m)
    for sign in (-1, 1):
        for i in range(5):
            petal(anchor + m @ Vector((sign*(.084+i*.033), -.04, -.026+.004*i)),
                  sign*(.58 if i%2 == 0 else 1.98), .063, .014,
                  [gold, mint, coral, cream, mint][i], m)

part = 'rocker__cushion'
plank([(.432, .257, .223), (.45, .285, .257), (.486, .298, .262), (.516, .278, .245),
       (.538, .234, .211)], .056, red, (0, -.065, 0))
# Twin rows of woven trim along the front edge.
for x in range(-7, 8):
    petal((x*.03, -.329, .469), 0, .034, .012, cream if x%2 else ivory)
flat = Matrix.Rotation(-pi/2, 3, 'X')
for i in range(8):
    a = i*pi/4
    m = flat @ Matrix.Rotation(a, 3, 'Y')
    center = Vector((0, -.065, .54))
    for sign in (-1, 1):
        petal(center + m @ Vector((sign*.006, 0, .023)), sign*.205, .159, .02, ivory, m)
    petal(center + m @ Vector((0, 0, .059)), .393, .066, .016, cream, m)
button((0, -.065, .537), .026, berry, 12, .009, identity)

# Store one colour per vertex. Normalize the prototype geometry once, before export.
sizes = dict(clock=(.86, .5, 2.52), rocker=(.78, 1., 1.24), chandelier=(2.08, 2.08, 5.9))
for kind, size in sizes.items():
    group = {name: values for name, values in parts.items() if name.startswith(kind+'__')}
    axes = list(zip(*(v for vs, *_ in group.values() for v in vs)))
    base = [(min(a)+max(a))*.5 if i < 2 else min(a) for i, a in enumerate(axes)]
    scale = [d/(max(a)-min(a)) for d, a in zip(size, axes)]
    count = 0
    for name, (vs, fs, colors, shading) in group.items():
        data = bpy.data.meshes.new(name)
        data.from_pydata([tuple((x-b)*s for x, b, s in zip(v, base, scale)) for v in vs], [], fs)
        data.update()
        for face, smooth in zip(data.polygons, shading):
            face.use_smooth = smooth
        attr = data.color_attributes.new(name='Color', type='BYTE_COLOR', domain='POINT')
        for vertex, c in zip(attr.data, colors):
            vertex.color_srgb = tuple(int(c[i:i+2], 16)/255 for i in (0, 2, 4)) + (1,)
        obj = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(obj)
        count += len(data.loop_triangles)
    print(kind, len(group), 'parts,', count, 'triangles')
path = root / 'public/hytta/finale.glb'
bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', export_yup=True,
    export_texcoords=False, export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=True,
    export_materials='NONE', export_animations=False)
print(path.stat().st_size, 'bytes')
