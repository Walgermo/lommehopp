"""Freestanding rod hockey, sisal dartboard and ski cup for Hytta.

blender -b --factory-startup -t 2 -P tools/hytta/games.py
Coordinates in metres, Z up and -Y towards the window. Each part owns the
trim that should fly with it. Bake all colour into the mesh for batching.
"""
from math import cos, pi, sin, tau
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
parts = {}
identity = Matrix.Identity(3)
front = Matrix.Rotation(pi / 2, 3, 'X')
right = Matrix.Rotation(pi / 2, 3, 'Y')

ink, black, cream, white = '1d2836', '0f1519', 'ffe7b2', 'fffdf4'
teal, fir, mint = '11786d', '094c48', '4bc89b'
red, ruby, wine = 'ee3433', 'bb1326', '720e20'
blue, navy, ice = '186ad1', '123363', 'b7e8ef'
honey, oak, walnut, bark = 'eaab5c', 'ad5832', '693520', '3e211d'
gold, brass, light, ochre = 'ffc640', 'c88a26', 'fff4a4', '995116'
steel, silver = '8394a2', 'e6f4ff'


def rotation(axis, angle):
    return Matrix.Rotation(angle, 3, axis)


def mesh(points, faces, color, smooth=False):
    vertices, polygons, colors, shading = parts.setdefault(part, ([], [], [], []))
    base = len(vertices)
    vertices.extend(points)
    polygons.extend(tuple(base + index for index in face) for face in faces)
    colors.extend([color]*len(points) if isinstance(color, str) else color)
    shading.extend([smooth]*len(faces))


def rings(points, n, colors, smooth=True):
    end = len(points) - n
    faces = [(i+j, i+(j+1)%n, i+n+(j+1)%n, i+n+j) for i in range(0, end, n) for j in range(n)]
    mesh(points, faces, colors, smooth)
    for offset, step in [(0, -1), (end, 1)]:
        mesh(points[offset:offset+n], [range(n)[::step]],
             colors if isinstance(colors, str) else colors[offset:offset+n])


def turned(p, profile, n=16, r=identity):
    points, colors = [], []
    for h, radius, c in profile:
        for i in range(n):
            a = tau*i/n
            points.append(Vector(p) + r @ Vector((radius*cos(a), radius*sin(a), h)))
            colors.append(c)
    rings(points, n, colors)


def disc(p, radius, height, c, n=12, r=identity):
    turned(p, [(-height/2, radius, c), (height/2, radius, c)], n, r)


def box(p, size, c, bevel=0, r=identity):
    x, y, z = (d/2 for d in size)
    b = min(bevel, .8*x, .8*y, .8*z)
    points = []
    levels = [(-z, 0), (z, 0)] if not b else [(-z, .88*b), (-z+b, 0), (z-b, 0), (z, .88*b)]
    for h, d in levels:
        for a, s in [(1, 1), (-1, 1), (-1, -1), (1, -1)]:
            cuts = [(d, d)] if not b else ([(d, b), (b, d)] if a == s else [(b, d), (d, b)])
            for u, v in cuts:
                points.append(Vector(p) + r @ Vector((a*(x-u), s*(y-v), h)))
    rings(points, 8 if b else 4, c, False)


def tube(path, radius, c, n=8):
    """Sweep a round rail in an XZ plane."""
    pts = list(map(Vector, path))
    vertices = []
    for i, p in enumerate(pts):
        axis = (pts[min(i+1, len(pts)-1)] - pts[max(i-1, 0)]).normalized()
        normal = Vector((axis.z, 0, -axis.x))
        for j in range(n):
            a = tau*j/n
            vertices.append(p + radius*(normal*cos(a) + Vector((0, sin(a), 0))))
    rings(vertices, n, c)


def annulus(p, inner, outer, color, n=36, r=identity, start=0, end=tau):
    points = []
    for i in range(n+1):
        a = start + (end-start)*i/n
        for radius in (inner, outer):
            points.append(Vector(p) + r @ Vector((cos(a)*radius, sin(a)*radius, 0)))
    mesh(points, [(i, i+1, i+3, i+2) for i in range(0, n*2, 2)], color)


def badge(p, radius, c, r=front, tips=8):
    points = []
    for i in range(tips*2):
        a = pi/2 + pi*i/tips
        d = radius*(.38 if i % 2 else 1)
        points.append(Vector(p) + r @ Vector((cos(a)*d, sin(a)*d, 0)))
    mesh(points, [range(len(points))], c)


def digit(p, value, h, c):
    # Vector strokes keep the enamel numbers independent of system fonts.
    segments = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc',
                'afgcd', 'afegcd', 'abc', 'abcdefg', 'abfgcd']
    for k in segments[value]:
        dx, dy, horizontal = [(0,2,1), (1,1,0), (1,-1,0), (0,-2,1),
                              (-1,-1,0), (-1,1,0), (0,0,1)][ord(k)-97]
        x, y, z = p
        w, t = (.64, .126) if horizontal else (.126, .54)
        x, z = x+(dx-(value == 1))*h*.25, z+dy*h*.25
        mesh([(x+a*w*h/2, y, z+b*t*h/2) for a, b in [(-1,-1),(1,-1),(1,1),(-1,1)]],
             [(0,1,2,3)], c)


# Oak backing, brass bezel and the twenty wire-divided scoring beds.
part = 'dartboard__rim'
turned((0,.12,.42), [(0,.399,walnut),(.009,.416,honey),(.016,.42,oak),
       (.046,.42,walnut),(.05,.419,brass),(.058,.415,gold),(.062,.403,cream),
       (.067,.398,ink),(.069,.39,black)], 80, front)
part = 'dartboard__spider'
disc((0,.05,.42), .331,.007, steel,80,front)
for i, number in enumerate((20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5)):
    a = pi/2-i*pi/10
    single, double = (cream,teal) if i%2 else (ink,red)
    for lo, hi, tint in [(.038,.184,single), (.188,.211,double),
                         (.215,.301,single), (.305,.328,double)]:
        annulus((0,.045,.42),lo,hi,tint,4,front,a-pi/20+.005,a+pi/20-.005)
    for j, letter in enumerate(str(number)):
        dx = (j-(len(str(number))-1)/2)*.029
        digit((.36*cos(a)+dx,.049,.42+.36*sin(a)),int(letter),.037,white)
part = 'dartboard__bull'
disc((0,.043,.42), .035,.008,teal,32,front)
disc((0,.039,.42), .019,.007,silver,24,front)
disc((0,.036,.42), .016,.006,red,24,front)

for i, (x, z, dx, dz, color) in enumerate([(.008,.426,-.46,-.19,red),
                                           (-.089,.53,-.35,.28,blue),(.166,.304,.55,.38,red)]):
    part = f'dartboard__dart{i}'
    origin = Vector((x,.055,z))
    r = Vector((dx,-1,dz)).to_track_quat('Z','Y').to_matrix()
    turned(origin, [(0,.001,black),(.044,.003,silver),(.048,.008,brass),(.058,.01,gold),
           (.061,.01,ink),(.065,.01,brass),(.07,.01,cream),(.078,.009,brass),
           (.088,.005,ink),(.145,.004,steel),(.174,.003,color)],10,r)
    for j in range(4):
        q = r @ rotation('Z', j*pi/2+.38)
        points = [origin+q@Vector((d,0,h)) for d,h in
                  [(0,.122),(.028,.147),(.033,.177),(.027,.185),(0,.17)]]
        for face in [(0,1,2,3,4),(4,3,2,1,0)]:
            mesh(points,[face],[cream,color,color,white,color])

# Trestles, skids and through-tenons.
for s in [-1, 1]:
    part = f'tablegame__trestle{s}'
    x = s*.617
    box((x,0,.074),(.174,.977,.107),oak,.022)
    box((x,0,.61),(.169,.9,.118),walnut,.014)
    for k in [-1,1]:
        box((x,k*.39,.025),(.158,.133,.05),bark,.009)
        box((x,k*.327,.36),(.12,.125,.59),honey,.014,rotation('X',k*.181))
        box((x,k*.367,.156),(.13,.141,.064),teal,.008,rotation('X',k*.181))
        box((x,k*.301,.506),(.129,.134,.04),ruby,.007,rotation('X',k*.181))
        disc((x+s*.085,k*.393,.077),.024,.009,brass,8,right)
    box((x,0,.345),(.127,.675,.104),oak,.011)
part = 'tablegame__stretcher'
box((0,0,.35),(1.509,.104,.118),walnut,.014)
for s in [-1,1]:
    box((s*.713,0,.35),(.033,.048,.199),honey,.008,rotation('Y',s*.08))
    box((0,s*.053,.35),(1.1,.004,.025),brass)

# Rounded teal apron. Inlaid snow stars on the two broad faces.
part = 'tablegame__rink'
box((0,0,.751),(1.662,1.06,.211),fir,.031)
box((0,0,.678),(1.674,1.073,.057),oak,.011)
box((0,0,.703),(1.672,1.074,.013),gold)
box((0,0,.802),(1.68,1.08,.092),teal,.01)
box((0,0,.849),(1.63,1.052,.04),white,.005)
for s in [-1,1]:
    face = front if s < 0 else rotation('X',-pi/2)
    for j in range(-6,7):
        badge((j*.105,s*.541,.801),.035 if j%2 == 0 else .021,cream,face,8 if j%2 == 0 else 4)
    for k in [-1,1]:
        box((s*.752,k*.526,.772),(.083,.045,.171),brass,.008)
        for z in [.724,.824]:
            disc((s*.752,k*.55,z),.012,.005,walnut,8,front)
    box((0,s*.514,.898),(1.69,.068,.091),cream,.01)
    box((0,s*.512,.941),(1.69,.076,.029),ruby,.009)
    box((s*.814,0,.898),(.067,.97,.092),cream,.009)
    box((s*.815,0,.941),(.074,.964,.029),ruby,.008)

# Painted ice markings and curved crease around the goal.
for x, c in [(0,red),(-.273,blue),(.273,blue),(-.617,red),(.617,red)]:
    box((x,0,.8696),(.015,.959,.001),c)
annulus((0,0,.871),.133,.149,blue)
disc((0,0,.872),.055,.002,ice,20)
badge((0,0,.874),.05,blue,identity)
for s in [-1,1]:
    disc((s*.616,0,.871),.152,.001,ice,28)
    annulus((s*.616,0,.872),.143,.152,red,28)
    for k in [-1,1]:
        p = (s*.443,k*.249,.871)
        annulus(p,.087,.097,red,24)
        disc(p,.022,.002,red)

# Small red cages and netting. Six miniature tally beads per end.
for s, tint in [(-1,red),(1,blue)]:
    part = f'tablegame__goal{s}'
    x = s*.632
    for k in [-1,1]:
        disc((x,k*.132,.936),.01,.132,red,8)
        disc((s*.69,k*.132,.884),.007,.121,steel,8,right)
        box((s*.694,k*.132,.94),(.011,.011,.168),silver,0,rotation('Y',-s*.79))
        for j in range(1,4):
            box((s*(.632+.015*j),k*.132,.998-.03*j),(.03*j,.005,.005),steel)
    disc((x,0,1),.011,.285,red,10,front)
    for i in range(-5,6):
        box((s*.691,i*.023,.942),(.006,.005,.161),steel,0,rotation('Y',-s*.79))
    for j in range(1,5):
        box((s*(.632+.024*j),0,1-.024*j),(.005,.277,.005),steel)
    for k in [-1,1]:
        box((s*.815,.185*k,.982),(.032,.03,.075),ink,.005)
    disc((s*.815,0,1.006),.006,.364,brass,8,front)
    for j in range(6):
        y = -.149+j*.039 + (.099 if j >= 2+s else 0)
        turned((s*.815,y,1.006),[(-.018,.017,tint),(-.011,.025,tint),
               (.01,.025,white if j == 2 else tint),(.018,.017,tint)],8,front)

# The rods enter just below the ice. The players stand on sliding buttons.
for s, tint, dark in [(-1,red,wine),(1,blue,navy)]:
    part = f'tablegame__rods{s}'
    for j,y in enumerate([0,-.228,.228,.369]):
        y *= s
        p = (s*.851,y,.784)
        turned(p,[(-.01,.027,ink),(.012,.026,steel),(.019,.012,silver),
               (.034+j*.017,.012,silver),(.04+j*.017,.026,dark),(.067+j*.017,.031,tint),
               (.109+j*.017,.031,tint),(.114+j*.017,.03,white),(.12+j*.017,.029,tint),
               (.134+j*.017,.021,dark)],10,rotation('Y',s*pi/2))
    for j,(x,y,angle) in enumerate([(.543,0,.07), (.307,-.19,.74),(.156,.244,-.51),(-.228,-.355,.9)]):
        x, y = s*x, s*y
        if j == 0:
            box((x,0,.874),(.021,.175,.003),ink)
        else:
            box((x,y,.874),(.421,.017,.003),ink)
        part = f'tablegame__line{s}' if j else f'tablegame__keeper{s}'
        origin = Vector((x,y,.875))
        q = rotation('Z',angle + (pi if s > 0 else 0))
        def local(a,b,h):
            return origin + q@Vector((a,b,h))
        disc(origin,.047,.013,black)
        for k in [-1,1]:
            box(local(0,k*.022,.036),(.038,.028,.064),dark,0,q)
            box(local(.011,k*.022,.019),(.053,.03,.014),white,0,q)
            box(local(.03,k*.047,.106),(.073,.025,.032),tint,0,q @ rotation('Y',.39))
            box(local(.064,k*.047,.091),(.025,.029,.03),ink,0,q)
        turned(origin,[(.055,.033,dark),(.075,.038,tint),(.078,.039,white),
               (.087,.04,white),(.091,.041,tint),(.123,.048,tint),(.135,.023,dark)],10)
        turned(local(.009,0,0),[(.128,.018,walnut),(.139,.03,honey),(.155,.033,cream),
               (.166,.03,honey),(.167,.036,dark),(.181,.037,tint),
               (.193,.028,tint),(.198,.012,white)],10)
        box(local(.036,0,.163),(.021,.054,.014),ink,0,q)
        box(local(.082,-.047,.072),(.014,.014,.136),honey,0,q@rotation('Y',-.396))
        box(local(.122,-.023,.017),(.017,.066,.019),ink,0,q@rotation('Z',-.36))
part = 'tablegame__puck'
disc((.11,-.07,.884),.028,.024,ink,16)

# Ski cup. Walnut plinth with a numbered brass cartouche.
part = 'trophy__plinth'
for w, d, lo, hi, c in [(.316,.259,0,.032,bark),(.307,.25,.031,.045,gold),
                         (.287,.23,.042,.136,walnut),(.298,.239,.134,.15,oak),
                         (.268,.221,.148,.16,ink)]:
    box((0,0,(lo+hi)/2),(w,d,hi-lo),c,.009)
box((0,-.116,.089),(.214,.009,.076),brass,.004)
box((0,-.121,.089),(.199,.004,.064),light,.002)
for s in [-1,1]:
    disc((s*.088,-.124,.089),.005,.004,ochre,8,front)
    badge((s*.046,-.124,.089),.019,ochre)
box((0,-.125,.09),(.012,.004,.047),bark)
box((-.01,-.125,.104),(.022,.004,.01),bark,0,rotation('Y',-.56))
box((0,-.125,.07),(.035,.004,.009),bark)

part = 'trophy__stem'
turned((0,0,0),[(.157,.105,ochre),(.163,.111,gold),(.171,.111,light),
       (.18,.101,brass),(.191,.089,gold),(.202,.062,brass),(.219,.044,gold),
       (.245,.032,light),(.292,.029,ochre),(.3,.047,gold),(.31,.049,light),
       (.317,.045,brass),(.319,.05,wine),(.334,.058,ruby),(.351,.057,red),
       (.361,.05,wine),(.364,.05,gold),(.37,.057,light),(.381,.055,ochre),
       (.393,.072,brass),(.402,.091,gold)],32)
part = 'trophy__cup'
turned((0,0,0),[(.393,.081,brass),(.405,.105,light),(.412,.108,ochre),
       (.424,.128,brass),(.446,.147,gold),(.466,.159,gold),(.508,.173,light),
       (.548,.177,gold),(.592,.179,brass),(.613,.181,gold),(.618,.186,light),
       (.624,.186,ochre),(.629,.183,wine),(.639,.183,ruby),(.646,.184,red),
       (.651,.186,ochre),(.656,.19,light),(.661,.189,gold),(.674,.192,brass),
       (.681,.2,gold),(.693,.2,light),(.7,.193,gold),(.7,.186,light),
       (.692,.18,brass),(.684,.181,gold),(.649,.169,ochre),(.568,.162,brass),
       (.509,.155,light),(.466,.134,gold),(.438,.102,ochre),(.423,.073,brass)],40)
for j in range(24):
    t = tau*j/24
    badge((.184*cos(t),.184*sin(t),.639),.009,cream,rotation('Z',t+pi/2)@front,4)

# Deep blue enamel medallion with raised crossed skis and a snow crystal.
part = 'trophy__crest'
turned((0,-.155,.534),[(0,.082,ochre),(.021,.091,brass),(.028,.093,gold),
       (.033,.09,light),(.034,.084,gold),(.032,.08,navy)],32,front)
for s in [-1,1]:
    q = rotation('Y',s*.615)
    origin = Vector((0,-.192-s*.003,.532))
    box(origin,(.014,.005,.132),gold,.002,q)
    box(origin+q@Vector((0,-.001,.066)),(.014,.008,.019),light,.002,q@rotation('X',.39))
    box(origin+q@Vector((0,-.003,-.052)),(.015,.002,.006),red,0,q)
badge((0,-.191,.577),.023,white)
for s in [-1,1]:
    badge((s*.054,-.191,.534),.009,gold,front,4)

# Scroll handles with a folded tricolour ribbon tied around each one.
for s in [-1,1]:
    part = f'trophy__handle{s}'
    path = [(.125,.439),(.164,.443),(.191,.455),(.214,.475),(.244,.516),
            (.263,.559),(.27,.6),(.266,.629),(.255,.649),(.236,.658),
            (.216,.657),(.195,.643),(.172,.626)]
    tube([(s*x,0,z) for x,z in path],.016,gold,12)
    for x,z in [(.208,.47),(.234,.653)]:
        turned((s*x,0,z),[(-.022,.015,brass),(-.016,.025,gold),
               (0,.026,light),(.016,.025,gold),(.022,.015,brass)],12,front)
        disc((s*x,-.022,z),.013,.009,ruby,10,front)
    # Flared tails, with their reverse sides visible in flight.
    for tail in [-1,1]:
        for lo,hi,c in [(-1,-.46,red),(-.46,-.27,white),(-.27,.27,navy),(.27,.46,white),(.46,1,red)]:
            points = []
            for i,(x,y,z) in enumerate([(.261,-.014,.56),(.255,-.032,.53),
                                       (.247,-.044,.465),(.244,-.056,.385),(.248,-.051,.302)]):
                for u in [lo,hi]:
                    dx = .006*i*tail + (.012+.0005*i)*u
                    points.append((s*(x+dx),y+tail*.009+.007*u,z+(.016*u*tail if i==4 else 0)))
            faces = [(i,i+1,i+3,i+2) for i in range(0,8,2)]
            mesh(points,faces,c)
            mesh(points,[f[::-1] for f in faces],c)
    box((s*.26,-.008,.553),(.051,.059,.041),ruby,.009,rotation('Y',.35*s))
    box((s*.26,-.008,.553),(.053,.061,.016),white,.004,rotation('Y',.35*s))
    box((s*.26,-.008,.553),(.055,.063,.009),navy,.003,rotation('Y',.35*s))


def paint(name, metal, roughness):
    material = bpy.data.materials.new(name)
    if bpy.app.version < (5, 0, 0):
        material.use_nodes = True
    nodes = material.node_tree.nodes
    shader = nodes.get('Principled BSDF')
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Roughness'].default_value = roughness
    attr = nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Color'
    material.node_tree.links.new(attr.outputs[0],shader.inputs['Base Color'])
    return material


satin = paint('Lacquer',.08,.43)
polished = paint('Gilt',.59,.255)
counts = {}
for name,(vertices,faces,colors,shading) in parts.items():
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.update()
    for face,smooth in zip(data.polygons,shading):
        face.use_smooth = smooth
    attr = data.color_attributes.new(name='Color', type='BYTE_COLOR', domain='POINT')
    for vertex,c in zip(attr.data,colors):
        vertex.color_srgb = tuple(int(c[i:i+2],16)/255 for i in (0,2,4)) + (1,)
    obj = bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(polished if name.startswith('trophy__') and name != 'trophy__plinth' else satin)
    kind = name.split('__')[0]
    counts[kind] = counts.get(kind,0) + sum(len(f)-2 for f in faces)

# Centre the actual bounds, including the overhang of the dart flights.
for kind in counts:
    group = [obj.data for obj in bpy.context.scene.objects if obj.name.startswith(kind+'__')]
    bounds = [list(axis) for axis in zip(*(v.co for data in group for v in data.vertices))]
    x, y, z = bounds
    offset = Vector(((max(x)+min(x))/2, (max(y)+min(y))/2, min(z)))
    for data in group:
        data.transform(Matrix.Translation(-offset))

print('Triangles:',counts)
output = Path(__file__).resolve().parents[2] / 'public' / 'hytta' / 'games.glb'
output.parent.mkdir(exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(output), export_format='GLB', export_yup=True,
                          export_texcoords=False, export_vertex_color='MATERIAL',
                          export_materials='EXPORT', export_animations=False)
