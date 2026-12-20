"""blender --background --factory-startup -t 2 -P tools/hytta/pantry.py"""
from math import sin, cos, pi, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector, Matrix

# Millimetres, working in game coordinates, front faces +Z.
bpy.ops.wm.read_factory_settings(use_empty=True)
out = Path(__file__).resolve().parents[2] / 'public/hytta/pantry.glb'
rng = Random(356)
pieces = {}
origin = Matrix.Identity(4)


def start(name):
    global points, faces, paint, smooth, origin
    origin = Matrix.Identity(4)
    key = f'{kind}__{name}'
    assert key not in pieces
    points, faces, paint, smooth = pieces[key] = ([], [], [], [])


def at(x, y, z, yaw=0, tilt=0):
    global origin
    origin = (Matrix.Translation((x,y,z)) @ Matrix.Rotation(yaw,4,'Y')
              @ Matrix.Rotation(tilt,4,'Z'))


def verts(coords, color):
    offset = len(points)
    for i, v in enumerate(coords):
        points.append(origin @ Vector(v))
        paint.append(color if isinstance(color,str) else color[i])
    return offset


def face(ids, soft=False):
    faces.append(tuple(ids))
    smooth.append(soft)


def loft(layers, soft=False, caps=True):
    """Rings wind counterclockwise when seen from the finished face."""
    for j, (coords, color) in enumerate(layers):
        n = len(coords)
        offset = verts(coords, color)
        if j == 0:
            if caps:
                face(reversed(range(offset,offset+n)))
        else:
            for k in range(n):
                a,b = offset+k, offset+(k+1)%n
                face((a-n,b-n,b,a),soft)
    if caps:
        face(range(offset,offset+n))


def profile(x,y,z,rings,axis='z',sides=0):
    # Squared or radiused rectangular cross sections.
    def layer(width, height, depth, radius, color):
        coords = []
        for j,(sx,sy) in enumerate(((1,1),(-1,1),(-1,-1),(1,-1))):
            for k in range(sides+1):
                a = (j + k/max(1,sides))*pi/2
                u = (width/2-radius)*sx + radius*cos(a)
                v = (height/2-radius)*sy + radius*sin(a)
                if axis=='y':
                    coords.append((x+u,y+depth,z-v))
                else:
                    coords.append((x+u,y+v,z+depth))
        return coords,color
    loft(layer(*row) for row in rings)


def board(x,y,z,w,h,d,color,b=0):
    shape = [(w,h,-d/2+b,0,color),(w,h,d/2-b,0,color)]
    if b:
        shape.insert(0,(w-b*2,h-b*2,-d/2,0,color))
        shape.append((w-b*2,h-b*2,d/2,0,color))
    profile(x,y,z,shape)


def lathe(x,y,z,rings,color,n=12,axis='y',caps=True):
    def layer(row):
        r,h = row[:2]
        coords = []
        for i in range(n):
            a = tau*i/n
            u,v = r*cos(a),r*sin(a)
            if axis=='x':
                coords.append((x+h,y+u,z+v))
            elif axis=='z':
                coords.append((x+u,y+v,z+h))
            else:
                coords.append((x+u,y+h,z-v))
        return coords, row[2] if len(row)>2 else color
    loft((layer(row) for row in rings),True,caps)


# Dark walnut with lighter wear along milled edges, antique brass fittings.
black, shadow, umber = '211715','36211c','4e3024'
wood, edge, light = '69412b','8c5838','aa7145'
brass, tarnish, shine = 'da9e52','885127','f4d898'
stone, coal, ash = '42474b','24282c','626665'
chalk, milk, snow = 'bcbcb1','e8e1cc','fffbee'
red, green = 'ac3021','256363'


def handle(x,y):
    for s in (-1,1):
        lathe(x+s*77,y,0,[(21,0,tarnish),(22,5),(13,10),(10,33,tarnish)],brass,8,'z')
    lathe(x,y,33,[(10,-95),(14,-89,shine),(12,-76),(9,-61,tarnish),
                  (9,61),(12,76),(14,89,shine),(10,95)],brass,10,'x')


def panel(x,y,z,w,h,hardware=None,stain=wood):
    at(x,y,z)
    # Raised field, quirk, ovolo and stiles, as one continuous surface.
    border = min(58,h*.21)
    profile(0,0,0,[(w-i*2,h-i*2,d,0,c) for i,d,c in [
        (2,-34,shadow),(0,-15,umber),(5,0,edge),(10,1,stain),
        (border-14,1,stain),(border-8,-1,edge),(border,-11,umber),
        (border+4,-15,shadow),(border+10,-14,umber),
        (border+18,-6,edge),(border+24,-5,stain)]])
    # Subtle grain, tapering toward each end, contained in the inset field.
    width,height = w-2*border-56,h-2*border-56
    for i in range(int(width/39)):
        u = rng.uniform(-width*.46,width*.46)
        v = rng.uniform(-height*.25,height*.25)
        r = rng.uniform(.08,.25)*height
        d = rng.uniform(.9,3)
        p = verts([(u,v-r,-4.3),(u+d,v,-4.3),(u-1,v+r,-4.3),(u-d,v,-4.3)],
                  rng.choice([umber,'805133']))
        face(range(p,p+4))
    if hardware=='pull':
        handle(0,0)
    if hardware in (-1,1):
        lathe(hardware*(w/2-37),h/2-86,0,[(22,0,tarnish),(23,5),(10,12),
              (9,23,tarnish),(21,30),(21,39,shine),(15,45)],brass,12,'z')


def counter(name,x,z,w,d):
    start(name)
    profile(x,0,z,[(w-16,d-16,862,9,coal),(w,d,872,14,stone),
                   (w,d,912,14,'373b40'),(w-12,d-12,920,9,ash),
                   (w-23,d-23,920,6,stone)],'y',2)
    # Mineral streaks in honed slate, with broken feathered edges.
    for _ in range(int(w*d/37000)):
        length = rng.uniform(50,min(w*.76,650))
        a = x+rng.uniform(-1,1)*(w/2-length/2-25)
        b = z+rng.uniform(-1,1)*(d/2-length*.11-40)
        c = rng.choice(['50565a','33373b','55595b','3a3e43'])
        for i in range(7):
            t = i/6-.5
            u = a+t*length
            v = b-t*length*.2+rng.uniform(-10,10)
            r = rng.uniform(.4,3.1) if i not in (0,6) else .15
            p = verts([(u,920.4,v-r),(u,920.4,v+r)],c)
            if i:
                face((p-2,p-1,p+1,p))


def carcass(w,d):
    # Toe kick sits behind the plinth. Front panels seat 60 mm behind the lip.
    start('plinth')
    board(0,52,0,w-220,104,d-230,shadow,7)
    board(0,111,0,w-72,38,d-90,umber,6)
    board(0,137,0,w-99,16,d-114,edge,4)
    start('rail')
    if kind == 'sink':
        for s in (-1,1):
            board(s*633,841,0,444,42,d-130,shadow,7)
            board(s*633,851,0,452,14,d-105,wood,3)
    else:
        board(0,841,0,w-90,42,d-130,shadow,7)
        board(0,851,0,w-80,14,d-105,wood,3)
    start('back')
    at(0,0,0,pi)
    board(0,482,d/2-82,w-120,680,32,shadow,4)
    count = int(w/116)
    step = (w-180)/count
    for j in range(count):
        board((j-(count-1)/2)*step,482,d/2-60,step-1,675,20,
              rng.choice([wood,'734730','5a3929']),4)
    for i in (-1,1):
        start('gable'+str(i))
        panel(0,485,0,d-260,669)
        at(0,0,0)
        # Face outward before translating to the gable.
        for k,p in enumerate(points):
            points[k] = Vector((i*(w/2-53+p.z),p.y,-i*p.x))
        for s in (-1,1):
            board(i*(w/2-83),484,s*(d/2-96),75,685,78,wood,8)
            board(i*(w/2-83),170,s*(d/2-96),88,48,85,edge,7)
            board(i*(w/2-83),794,s*(d/2-96),88,53,85,edge,7)
            for j in (-1,0,1):
                board(i*(w/2-83)+j*17,480,s*(d/2-56),8,526,5,umber,2)
    start('shelf')
    board(0,415,0,w-163,24,d-198,wood,4)
    h = 537 if kind=="sink" else 686
    board(0,139+h/2,d/2-103,w-217,h,22,black)


def cabinetry():
    carcass(w,d)
    counter('slab',0,0,w,d)
    count = 4
    step = (w-242)/count
    for i in range(count):
        x = (i-1.5)*step
        start(f'drawer{i}')
        panel(x,725,d/2-60,step-7,178,'pull')
        if i in (1,2) and kind=='sideboard':
            for j in range(2):
                start(f'pan{i}_{j}')
                panel(x,266+j*242,d/2-60,step-7,235,'pull','64402d')
        else:
            start(f'door{i}')
            panel(x,388,d/2-60,step-7,478,(-1)**i)


kind, w, d = 'sideboard',2400,720
cabinetry()
kind, w, d = 'island',2200,1160
cabinetry()

start('choppingBlock')
at(-410,0,170,.17)
profile(0,0,0,[(676,420,920,21,'865126'),(684,428,928,25,'c58948'),
               (684,428,958,25,'ce965b'),(674,418,963,20,'e5b676')],'y',3)
for i in range(-6,7):
    board(i*51,963,0,51,1,402,rng.choice(['c18444','ca9057','edbd80','da9e5b']))
for i in (-1,1):
    board(i*273,964,0,10,1,402,'7b481f')

start('rollingPin')
at(-396,965,212,-.10)
lathe(0,42,0,[(12,-242),(22,-231),(18,-190),(12,-181),(12,-150),
              (12,150),(12,181),(18,190),(22,231),(12,242)],'884626',12,'x')
lathe(0,42,0,[(36,-161),(42,-155),(42,155),(36,161)],'edc18c',20,'x')

# Turned ceramic bowl with slip bands, red and green apples.
start('bowl')
lathe(-396,920,-282,[(75,0,green),(83,8),(84,24),(135,52),(169,98,green),
      (177,119,green),(180,127),(181,142),(174,146,green),(164,139),
      (155,107),(126,69),(68,38)],milk,24)
for i,(x,y,z,col) in enumerate([(-462,1020,-320,'a83315'),(-347,1021,-335,'bfb338'),
                               (-413,1024,-218,'b63012'),(-303,1024,-234,'ca3e16'),
                               (-405,1104,-279,'da411e')]):
    start(f'apple{i}')
    at(x,y,z,i*1.8,.2*i)
    lathe(0,0,0,[(25,-43),(44,-28),(54,7),(47,35),(29,46),(9,37)],col,12)
    lathe(0,30,0,[(4,0),(3,31)],umber,6)
    p = verts([(0,50,0),(27,59,14),(55,66,0),(27,59,-14)],'718431')
    face(range(p,p+4))

start('jar')
lathe(-845,920,-240,[(75,0),(94,14),(96,143),(82,164),(84,182),(91,187),
      (90,200),(76,204),(72,185),(74,130),(54,40)],milk,22)
for y,r,b in [(952,95,8),(978,95,17),(1044,96,10),(1105,91,8)]:
    lathe(-845,y,-240,[(r,-1),(r+2,0),(r+2,b),(r,b+1)],red,22,caps=False)
for i,(dx,tilt,top) in enumerate([(-37,.33,1234),(0,.05,1190),(33,-.36,1216)]):
    start(f'utensil{i}')
    at(-845+dx,1060,-240+i*20-20,i*.44,tilt)
    c = ('d99b5a','a56432','eac18a')[i]
    lathe(0,0,0,[(9,-100),(9,85)],c,9)
    if i==1:
        board(0,98,0,56,79,10,c,4)
    else:
        lathe(0,0,0,[(9,65),(26,87),(34,119),(29,144),(16,top-1060)],c)
        for k,p in enumerate(points):
            local = origin.inverted() @ p
            if local.y>64:
                local.z *= .36
                points[k] = origin @ local

kind, w, d = 'sink',1800,780
carcass(w,d)
for i in (-1,1):
    counter('slab'+str(i),i*655,0,490,d)
    start('door'+str(i))
    panel(i*206,404,330,405,514,-i)
    start('end'+str(i))
    panel(i*596,481,330,356,667,-i)
    start('infill'+str(i))
    board(i*597,823,291,358,58,39,shadow,4)
start('tapDeck')
board(0,891,-292,821,58,196,stone,6)

# One continuous glazed surface, from the exterior apron over the lip
# and down into the bowl. Darken the rounded cove around the bottom.
start('basin')
profile(0,0,98,[
    (765,544,672,46,chalk),(806,578,696,52,milk),(818,584,910,54,milk),
    (810,577,923,53,snow),(791,558,928,52,snow),(729,492,928,64,milk),
    (712,474,918,75,snow),(692,453,792,84,milk),(669,430,761,92,chalk),
    (624,381,736,96,'c8c8bd'),(562,321,728,96,milk)],'y',6)
for i in range(-6,7):
    lathe(i*53,0,380,[(4,709),(10,719),(10,882),(4,892)],milk,8)
lathe(0,728,32,[(51,0),(48,3),(39,3),(34,2,coal)],'918475',24)
for i in range(4):
    board(0,731,32+i*13-19,55,2,5,'acaaa8')

copper, polished, patina = 'bf683e','f7b27a','733923'
start('gooseneck')
lathe(0,920,-285,[(47,0,patina),(47,7),(43,14,polished),(29,20),(27,35),
                  (21,47),(21,202),(29,208),(29,222,polished),(19,227)],copper,16)
# Bend the pipe around a 126 mm former, in the vertical plane.
def pipe():
    for i in range(19):
        a = pi*i/18
        coords = []
        for j in range(12):
            t = tau*j/12
            r = 126+18*sin(t)
            coords.append((18*cos(t),1216+r*sin(a),-159-r*cos(a)))
        yield coords,[polished if j in (2,9) else copper for j in range(12)]
loft(pipe(),True)
lathe(0,1140,-285,[(18,0),(18,76)],copper)
lathe(0,1140,-33,[(21,0,patina),(24,5,polished),(24,23),(18,30),(18,76)],copper)
lathe(0,1001,-285,[(13,-155),(13,155)],copper,12,'x')
for i in (-1,1):
    start('valve'+str(i))
    x = i*155
    lathe(x,920,-285,[(41,0,patina),(40,10),(29,15,polished),(17,30),
                      (17,66),(29,77),(22,96),(12,103),(11,137)],copper)
    for axis in ('x','z'):
        lathe(x,1050,-285,[(10,-60),(13,-54),(9,-46),(9,46),(13,54),(10,60)],
              polished,10,axis)
    lathe(x,1054,-285,[(22,-11),(23,7),(18,12),(15,12,green if i>0 else red)],brass,16)

for name,(points,faces,paint,smooth) in pieces.items():
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(x*.001,-z*.001,y*.001) for x,y,z in points],[],faces)
    assert not mesh.validate(),name
    for p,soft in zip(mesh.polygons,smooth):
        p.use_smooth = soft
    colors = mesh.color_attributes.new(name='paint',type='BYTE_COLOR',domain='POINT')
    for col,rgb in zip(colors.data,paint):
        col.color_srgb = (*[v/255 for v in bytes.fromhex(rgb)],1)
    obj = bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)

out.parent.mkdir(parents=True,exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',export_materials='NONE',
                          export_vertex_color='ACTIVE',export_active_vertex_color_when_no_material=True,
                          export_texcoords=False,export_animations=False)
