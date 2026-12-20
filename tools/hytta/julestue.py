"""blender -b --factory-startup -t 3 -P tools/hytta/julestue.py

Metal Max's breakable Christmas market pieces. Millimetres, Z up.
Each name after __ is a distinct pivot in the Hytta fracture palette.
"""
from math import sin, cos, tau, pi, atan2
from pathlib import Path
from random import Random
import bpy
import bmesh

bpy.ops.wm.read_factory_settings(use_empty=True)
rng = Random(1324)
milk, white, gold, red, wine = 'f9e9c7', 'fffafa', 'edb449', 'd4122f', '8e1521'
blue, midnight, pine, oak = '165599', '092f61', '0a6241', 'c18343'
ginger, crust, almond = 'bf6025', '864520', 'df994c'
xyz, paint, faces = [], [], []
materials = {}


def emit(name, finish='baked', smooth=True):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(xyz, [], faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    color = mesh.color_attributes.new(name='Col', type='BYTE_COLOR', domain='POINT')
    for point, tint in zip(color.data, paint):
        point.color_srgb = (*(n / 255 for n in bytes.fromhex(tint)), 1)
    for f in mesh.polygons:
        f.use_smooth = smooth
    if finish not in materials:
        mat = bpy.data.materials.new(finish)
        inputs = mat.node_tree.nodes['Principled BSDF'].inputs
        inputs['Base Color'].default_value = (1, 1, 1, 1)
        inputs['Roughness'].default_value = dict(glaze=.18, ruby=.15, brass=.26, wool=.86).get(finish, .58)
        inputs['Metallic'].default_value = .8 if finish == 'brass' else 0
        mat.use_backface_culling = True
        materials[finish] = mat
    mesh.materials.append(materials[finish])
    mesh.update()
    bpy.context.collection.objects.link(bpy.data.objects.new(name, mesh))
    xyz.clear()
    paint.clear()
    faces.clear()


def ring(coords, color):
    base = len(xyz)
    for i, p in enumerate(coords):
        xyz.append(tuple(v * .001 for v in p))
        paint.append(color(i) if callable(color) else color)
    return list(range(base, len(xyz)))


def link(a, b):
    for i in range(len(a)):
        faces.append((a[i-1], a[i], b[i], b[i-1]))


def lathe(rows, x=0, y=0, n=32):
    prev = None
    for r, z, tint in rows:
        pts = [(x + r*cos(tau*i/n), y + r*sin(tau*i/n), z) for i in range(n)]
        curr = ring(pts, tint)
        if prev is not None:
            link(prev, curr)
        else:
            faces.append(curr[::-1])
        prev = curr
    faces.append(prev)


def bead(x, y, z, rx, ry, rz, color, n=12):
    prev = None
    for j in range(n//2+1):
        a = (j*2/n-.5)*(pi-.035)
        curr = ring([(x+rx*cos(a)*cos(tau*i/n), y+ry*cos(a)*sin(tau*i/n), z+rz*sin(a))
                     for i in range(n)], color)
        if prev is not None:
            link(prev, curr)
        else:
            faces.append(curr[::-1])
        prev = curr
    faces.append(prev)


def board(x, y, z, w, d, h, color, pitch=0):
    layers = []
    for k in [-1, 1]:
        layers.append(ring([(x+i*w/2, y+(j*d*cos(pitch)-k*h*sin(pitch))/2,
                             z+(j*d*sin(pitch)+k*h*cos(pitch))/2)
                            for i, j in [(-1,-1),(1,-1),(1,1),(-1,1)]], color))
    link(*layers)
    faces.extend((layers[0][::-1], layers[1]))


def loop(radius, z, thickness, color, waves=0, n=64, tube=8):
    rings = []
    for i in range(n):
        a = tau*i/n
        d = 1 + (rng.uniform(-.048,.048) if not waves else 0)
        coords = []
        for j in range(tube):
            b = tau*j/tube
            r = radius + thickness*d*cos(b) + waves*cos(14*a)
            coords.append((r*cos(a),r*sin(a),z + thickness*d*sin(b)))
        rings.append(ring(coords, color))
    for i in range(n):
        link(rings[i-1], rings[i])


def flag(x, z, k):
    # The Norwegian cross is offset to the hoist, 6:1:2:1:12 across.
    lathe([(1.6,z-40,milk),(1.6,z+17*k,milk)],x,0,10)
    for i, (offset,w,color) in enumerate([(0,22,red),(6,4,white),(7,2,midnight)]):
        board(x+k*(offset+w/2),0,z+8*k,w*k,1+i*.6,16*k,color)
        if i:
            board(x+11*k,0,z+8*k,22*k,1.25+i*.6,w*k,color)


# Kransekake with separate hand-piped rings, flags and a gilt foot.
lathe([(127,0,blue),(148,9,milk),(154,17,gold),(150,21,milk),(129,14,white)])
emit('kransekake__plate','glaze')
for i in range(12):
    r, z = 117-7*i, 25+20*i
    loop(r,z,10.8,lambda j: (ginger, almond, 'e8b06d', 'cf7e37')[min(3,j//3)],n=72,tube=12)
    loop(r,z+10.2,2.4,white,6,112,6)
    for j in range(7):
        a = j*tau/7 + i*.37
        bead((r+10)*cos(a),(r+10)*sin(a),z+4,3,3,4,milk,8)
    emit('kransekake__ring%02d'%i)
flag(-30,277,3.1)
emit('kransekake__flagg','brass',False)

# Pepperkakehus. The ridge, two slopes, gables and sides can come apart.
for sign in [-1,1]:
    y = 81*sign
    board(0,y,54,188,9,108,ginger)
    for i in [-1,1]:
        board(i*57,y+sign*5,60,38,3,39,crust)
        for u in [-1,1]:
            for v in [-1,1]:
                board(i*57+u*8,y+sign*7,60+v*8,13,2,13,'ffc052')
    board(0,y+sign*5,31,34,4,62,crust)
    for i in range(15):
        bead(13*i-91,y+sign*4,107,8,5,6,white,8)
    emit('pepperkakehus__wall'+str(sign),'baked',False)
    x = sign*90
    board(x,0,54,9,155,108,crust)
    a = ring([(x-4,-83,106),(x-4,83,106),(x-4,0,177)],ginger)
    b = ring([(x+4,-83,106),(x+4,83,106),(x+4,0,177)],ginger)
    link(a,b)
    faces.extend((a[::-1],b))
    for j in range(12):
        bead(x+sign*5,14*cos(tau*j/12),129+14*sin(tau*j/12),4,5,5,milk,8)
    emit('pepperkakehus__gable'+str(sign),'baked',False)
    board(0,sign*50,139,222,138,13,ginger,-sign*atan2(79,100))
    for i in range(17):
        bead(i*13-104,sign*101,105,8,7,rng.uniform(7,16),white,10)
    for row in range(4):
        for j in range(9):
            bead(24*j-96,sign*(16+row*23),176-row*18,7,7,7,(red,gold,pine,milk)[(j+row)%4],10)
    emit('pepperkakehus__roof'+str(sign),'baked',False)
for i in range(20):
    bead(11*i-104,0,181,9,9,9,milk,10)
emit('pepperkakehus__snow')

# Red julebrus with a ceramic star label and crimped cap.
ruby='8d031b'
lathe([(24,0,wine),(29,2,ruby),(31,7,'af0525'),(31,30,wine),(31,74,ruby)])
emit('julebrus__base','ruby')
lathe([(31,74,ruby),(31.3,76,gold),(31.5,79,milk),(31.5,86,milk),(31.8,89,red),
       (31.8,119,red),(31.5,121,milk),(31,126,gold),(31,128,ruby)])
for i in range(4):
    a = i*pi/2
    for j in range(8):
        b = j*pi/4
        bead(31*cos(a)-sin(a)*7*cos(b),31*sin(a)+cos(a)*7*cos(b),104+7*sin(b),2,2,3,milk,8)
emit('julebrus__label','ruby')
lathe([(31,128,wine),(30,139,ruby),(26,148,'bc091a'),(16,158,ruby),(12,168,wine),
       (11,197,ruby),(14,200,wine),(14,204,ruby)])
emit('julebrus__neck','ruby')
lathe([(15,204,gold),(15,210,'fada9e'),(12,211,red)],n=24)
for i in range(18):
    bead(14*cos(tau*i/18),14*sin(tau*i/18),206,1.6,1.6,3,gold,8)
emit('julebrus__cap','brass')

# Nordic blue porcelain, a detached saucer, cup, coffee and handle.
lathe([(46,0,blue),(55,2,milk),(72,11,blue),(71,14,gold),(68,14,blue),(59,9,milk),(35,5,white)])
emit('kaffe__saucer','glaze')
lathe([(25,5,blue),(28,11,white),(39,33,milk),(42,57,blue),(43,76,midnight),
       (42,79,gold),(39,78,milk),(38,75,white),(35,34,milk),(24,15,white)])
for i in range(12):
    a = tau*i/12
    for j in range(4):
        b = j*pi/2
        bead(42*cos(a)-sin(a)*5*cos(b),42*sin(a)+cos(a)*5*cos(b),65+5*sin(b),2.4,2.4,3,milk,8)
emit('kaffe__cup','glaze')
lathe([(37,68,'321715'),(38,70,'502014')])
emit('kaffe__saft')
for i in range(16):
    a=(i/15-.5)*pi
    bead(40+21*cos(a),0,48+19*sin(a),5,5,5,milk,10)
emit('kaffe__handle','glaze')

# Wooden fjøsnisse with a knitted hat and a long white beard.
for i in (-1,1):
    bead(i*22,-13,13,21,30,13,'382126')
    emit('nisse__boot'+str(i),'glaze')
lathe([(32,18,wine),(46,43,red),(45,59,wine),(41,78,red),(31,111,'7f151f')])
for i in range(18):
    bead(44*cos(i*tau/18),44*sin(i*tau/18),55,4,4,5,milk,8)
emit('nisse__body','wool')
for i in range(-4,5):
    bead(i*7,-40+abs(i)*2,90+abs(i)*4,9,9,42-abs(i)*6,milk,12)
bead(0,-49,112,14,14,13,'e99e6e',16)
emit('nisse__beard')
lathe([(43,117,wine),(49,123,red),(48,133,wine),(37,157,red),(20,199,'e21e2a'),(3,221,'cf1b19')])
bead(0,0,223,11,11,11,milk,16)
emit('nisse__hat','wool')

# Blown-glass baubles with gold ribs.
for i in range(4):
    lathe([(max(1,40*cos(a)),41+40*sin(a), (red,wine,red,gold)[i])
           for j in range(7) for a in [(i*6+j)*pi/24-pi/2]])
    emit('kule__glass'+str(i),'ruby')
loop(40,41,1.6,gold)
lathe([(9,81,gold),(9,89,gold)])
emit('kule__crown','brass')

# A low slatted, red-painted crate. Its lid supports a dozen bottles.
for i in [-1,1]:
    board(0,i*124,99,334,12,198,wine)
    for j in range(4):
        board(0,i*132,30+j*45,338,5,32,red)
    board(0,i*136,101,165,4,41,milk)
    board(0,i*139,101,165,2,22,midnight)
    emit('bruskasse__side'+str(i),'Bjoerk',False)
    board(i*161,0,99,12,238,198,oak)
    emit('bruskasse__end'+str(i),'Bjoerk',False)
for j in range(4):
    board(0,j*63-94.5,205,334,59,14,oak)
    emit('bruskasse__slat'+str(j),'Bjoerk',False)

# Serinakaker with almond slivers. Two halves split at the scored seam.
for i in [-1,1]:
    bead(i*10,0,6,13,22,6,almond,16)
    for j in range(7):
        bead(i*rng.uniform(5,14),rng.uniform(-12,12),12,2,4,2,milk,8)
    emit('serinakake__half'+str(i))

out = Path(__file__).resolve().parents[2]/'public'/'hytta'/'julestue.glb'
bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB',export_yup=True,
                          export_vertex_color='ACTIVE',export_animations=False)
