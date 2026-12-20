"""blender -b --factory-startup -t 3 -P tools/hytta/julestue.py

Metal Max's breakable Christmas market pieces. Millimetres, Z up.
Each name after __ is a distinct pivot in the Hytta fracture palette.
"""
from math import sin, cos, tau, pi, atan2
from pathlib import Path
from random import Random
from mathutils import Vector
import bpy
import bmesh

bpy.ops.wm.read_factory_settings(use_empty=True)
rng = Random(1324)
milk, white, gold, red, wine = 'f9e9c7', 'fffafa', 'edb449', 'd4122f', '8e1521'
blue, midnight, pine, oak = '165599', '092f61', '0a6241', 'c18343'
ginger, crust, almond = 'bf6025', '864520', 'df994c'
xyz, paint, faces = [], [], []
materials = {}
flat = set()


def emit(name, finish='baked', smooth=True):
    # Retain hard slab faces beside rounded relief in one detachable object.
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
        f.use_smooth = smooth and f.index not in flat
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
    flat.clear()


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
    flat.update(range(len(faces), len(faces)+6))
    layers = []
    for k in [-1, 1]:
        layers.append(ring([(x+i*w/2, y+(j*d*cos(pitch)-k*h*sin(pitch))/2,
                             z+(j*d*sin(pitch)+k*h*cos(pitch))/2)
                            for i, j in [(-1,-1),(1,-1),(1,1),(-1,1)]], color))
    link(*layers)
    faces.extend((layers[0][::-1], layers[1]))


def loop(radius, z, thickness, color, n=64, tube=8):
    rings = []
    for i in range(n):
        a = tau*i/n
        d = 1 + rng.uniform(-.048,.048)
        coords = []
        for j in range(tube):
            b = tau*j/tube
            r = radius + thickness*d*cos(b)
            coords.append((r*cos(a),r*sin(a),z + thickness*d*sin(b)))
        rings.append(ring(coords, color))
    for i in range(n):
        link(rings[i-1], rings[i])


def sweep(path, radius, color=white, axis=(0,0,1), sides=6, closed=False):
    # Circular cross-sections follow the centreline. The guide axis is
    # normal to the principal plane of the stroke.
    points = [Vector(p) for p in path]
    rows = []
    for i, p in enumerate(points):
        prev = points[i-1] if i or closed else p
        nxt = points[(i+1) % len(path)] if i+1 < len(path) or closed else p
        tangent = (nxt-prev).normalized()
        u = Vector(axis).cross(tangent).normalized()
        v = tangent.cross(u)
        r = radius(i) if callable(radius) else radius
        tint = color(i) if callable(color) else color
        rows.append(ring([p+r*(u*cos(a)+v*sin(a)) for j in range(sides)
                          for a in [tau*j/sides]], tint))
    for a, b in zip(rows, rows[1:]):
        link(a, b)
    if closed:
        link(rows[-1], rows[0])
    else:
        faces.extend((rows[0][::-1], rows[-1]))


def flag(x, z, k):
    # Sew the hoist and cross into the same wavy sheet. Both faces are
    # wound independently so backface culling also works from the kitchen.
    lathe([(1.4,z-40,'af7847'),(1.4,z+17*k,milk)],x,0,10)
    def point(u,v):
        return x+k*u, k*u*.1*sin(u*.35+v*.043), z+k*(v-u*.04)
    us, vs = (0,3,6,7,9,10,13,16,19,22), (0,6,7,9,10,16)
    for a,b in zip(us,us[1:]):
        for c,d in zip(vs,vs[1:]):
            shade = midnight if a == 7 or c == 7 else white if a in [6,9] or c in [6,9] else red
            corners = [point(a,c),point(b,c),point(b,d),point(a,d)]
            faces.append(ring(corners,shade))
            faces.append(ring(corners[::-1],shade))


# Kransekake. The warm upper crust meets darker toasted contact patches
# where the rings rest on each other. Pipe a separate zigzag around the
# exposed outer shoulder of each ring so it reads from the low ski camera.
lathe([(112,0,midnight),(115,2,blue),(121,4,milk),(148,9,white),(154,16,gold),
       (154,18,gold),(152,20,white),(148,20,milk),(146,19,blue),(145,18,blue),
       (142,17,white),(129,14,milk),(114,13,'bda28c')],n=56)
emit('kransekake__plate','glaze')
for i in range(12):
    r, z = 117-7*i, 25+20*i
    def dough(a, b, jitter):
        # A gently flattened base, tiny buckles in the hand-rolled dough.
        bulge = .55*sin(9*a+2*i)+.32*sin(a*15)+jitter
        radial = r + (11.25+bulge)*cos(b)+.82*sin(a*3+i)
        height = z + max(-10,(10.9+bulge)*sin(b))+.52*cos(5*a+i)
        return radial*cos(a), radial*sin(a), height

    browns = ['c87b35','d5944a','e1a258','c47332','965127','803b1e',
              '91491f','874320','74311a','8e4522','b96727','cd813d']
    rows = []
    steps = 88-3*i
    for j in range(steps):
        a = tau*j/steps
        def crust_tint(k):
            # Occasional darker blisters and pale almond flakes.
            if k in [0,1,2,10,11] and rng.random()<.12:
                return rng.choice(['a85d2c','e7b875','945129'])
            return browns[k]
        rows.append(ring([dough(a,tau*k/12,rng.uniform(-.66,.66)) for k in range(12)],crust_tint))
    for j in range(steps):
        link(rows[j-1],rows[j])
    knots = 24-i
    icing = []
    for j in range(knots*7):
        a = tau*j/(knots*7)
        b = .51+.91*sin(knots*a+i*2+.24*sin(3*a))+.06*cos(5*a)
        icing.append(dough(a,b,.25))
    sweep(icing, lambda j: 2.16+.28*cos(.54*j)+rng.uniform(-.18,.18), 'fff6df', closed=True)
    emit('kransekake__ring%02d'%i)
flag(-36,278,3.1)
emit('kransekake__flagg','brass',False)


def biscuit(x,y,z,w,d,h,pitch=0):
    # Bevel the rolled gingerbread edges and darken the toasted rim.
    rows=[]
    for layer,inset,tint in [(-1,4,crust),(-.85,1.1,'a44f26'),(-.5,0,ginger),
                             (.45,0,'a95524'),(.86,1,'9a4019'),(1,4,'c77030'),(1,8,ginger)]:
        a,b,c = w/2-inset,d/2-inset,h*layer/2
        rim=[(-a+3,-b),(a-3,-b),(a,-b+3),(a,b-3),(a-3,b),(-a+3,b),(-a,b-3),(-a,-b+3)]
        rows.append(ring([(x+u,y+v*cos(pitch)-c*sin(pitch),z+v*sin(pitch)+c*cos(pitch))
                          for u,v in rim], tint))
    for a,b in zip(rows,rows[1:]):
        link(a,b)
    faces.extend((rows[0][::-1],rows[-1]))


# Pepperkakehus. The ridge, two slopes, gables and sides can come apart.
for sign in [-1,1]:
    y = 81*sign
    biscuit(0,y,54,188,108,9,pi/2)
    def pipe(points,width=2.8):
        sweep([(u,sign*89,h) for u,h in points],width,'fff2db',(0,1,0))
    for side in [-1,1]:
        x=side*56
        board(x,y+sign*5,60,38,3,39,'56250f')
        for u in [-1,1]:
            for v in [-1,1]:
                board(x+u*8,y+sign*7,60+v*8,13,2,13,'ffbb46' if v>0 else 'e8851c')
        pipe([(x-18,40),(x-18,77),(x-15,80),(x+15,80),(x+18,77),(x+18,40)])
        pipe([(x-21,41),(x,40),(x+21,41)],3.6)
        pipe([(x-17,60),(x+17,60)],1.55)
        pipe([(x,41),(x,80)],1.55)
        pipe([(side*91,h) for h in (3,32,78,108)],5.2)
    board(0,y+sign*5,31,34,4,62,'763312')
    pipe([(-17,1),(-17,57),(-14,61),(0,63),(14,61),(17,57),(17,1)],3.2)
    for u in [-10,-5,0,5,10]:
        board(u,y+sign*7,29,1,1,56,crust)
    bead(10,sign*91,27,3,3,3,gold,8)
    pipe([(-.1,32),(-9,42),(-7,47),(-3,48),(0,45),(3,48),(7,47),(9,42),(0,32)],1.8)
    pipe([(13*j-91,103+1.4*sin(j)) for j in range(15)],5)
    emit('pepperkakehus__wall'+str(sign))
    x = sign*90
    board(x,0,54,9,155,108,crust)
    # Warm, translucent sugar panes behind the piped rosette windows.
    for h,r in [(49,31),(125,14)]:
        bead(sign*94,0,h,1.5,r,r,'e9872a',16)
    for side in [-1,1]:
        sweep([(sign*96,side*(76-k),111+k*.8) for k in (0,21,42,63,76)],
              3.5,milk,(1,0,0))
        for j in range(3):
            bead(sign*96,side*56,24+j*24,4,6,6,(red,milk,pine)[j],8)
    sweep([(sign*95,12*j-72,103+2*cos(j*pi/3)) for j in range(13)],
          3.2,milk,(1,0,0))
    a = ring([(x-4,-83,106),(x-4,83,106),(x-4,0,177)],ginger)
    b = ring([(x+4,-83,106),(x+4,83,106),(x+4,0,177)],ginger)
    flat.update(range(len(faces),len(faces)+5))
    link(a,b)
    faces.extend((a[::-1],b))
    for row in (49,125):
        radius=32 if row==49 else 15
        sweep([(sign*95,radius*cos(tau*j/24),row+radius*sin(tau*j/24)) for j in range(24)],
               3.7,milk,(1,0,0),closed=True)
        for j in range(4):
            a=j*pi/4
            sweep([(sign*95,u*cos(a),row+u*sin(a)) for u in (-radius,radius)],2,white,(1,0,0))
    emit('pepperkakehus__gable'+str(sign))
    pitch=atan2(79,100)
    biscuit(0,sign*50,139,222,138,13,-sign*pitch)
    # Scale-like scallops and folded white icing over each eave.
    def roof(u,v,lift=0):
        return u,sign*v,187-v*.79+lift
    for row in range(4):
        v=12+row*22
        for j in range(8):
            x=j*26-91
            bead(*roof(x+rng.uniform(-1,1),v+rng.uniform(-1,1),1),6,5,5,
                 (red,'d99420',pine,'f7d9ba','803542')[((j+row)*3)%5],8)
        sweep([roof(3.25*j-104,v+4+8*abs(sin(j*pi/8))) for j in range(65)],
              lambda j:2.1+.26*cos(.52*j),'fff0d8',(0,sign,1))
    for side in [-1,1]:
        sweep([roof(107*side,v,rng.uniform(-1,1)) for v in range(0,104,5)],4,milk)
    sweep([roof(j,100,rng.uniform(-1,1)) for j in range(-105,106,5)],lambda j:6+.85*sin(j),white)
    for j in range(17):
        x=13*j-104
        sweep([(x,sign*102,109),(x+.4,sign*104,104),(x,sign*104,rng.uniform(90,99))],
              lambda k:(4,5.5,1.6)[k],'fff4e7',(0,1,0))
    if sign==1:
        board(61,55,154,28,26,53,crust)
        board(61,55,180,33,30,7,ginger)
        for side in [-1,1]:
            sweep([(61+side*15,40,183),(61+side*15,54,184),(61+side*15,70,183)],3.6,milk)
            sweep([(47,55+side*15,183),(76,55+side*15,183)],3.8,milk)
    emit('pepperkakehus__roof'+str(sign))
sweep([(x,0,181+rng.uniform(-1,1)) for x in range(-108,109,4)],lambda j:8+.55*sin(2*j),white,sides=10)
emit('pepperkakehus__snow')


# Deep red julebrus. Keep label ornaments on the wrap so they tear off
# together. Use shallow flutes on the shoulder to break up the reflection.
ruby='730c18'
lathe([(24,0,'370d14'),(29,2,ruby),(31,5,'9d0720'),(31,8,'53101a'),(30,10,wine),
       (30,14,'ad0b24'),(31,21,wine),(31,64,'9e021f'),(30.8,73,ruby),(31,75,'390616')])
emit('julebrus__base','ruby')
lathe([(31,74,ruby),(31.3,76,gold),(31.5,78,milk),(31.5,81,milk),(31.5,82,red),
       (31.7,84,red),(31.7,85,gold),(31.7,86,wine),(31.7,120,wine),(31.7,121,gold),
       (31.7,122,red),(31.5,124,red),(31.5,125,milk),(31.5,127,milk),(31,128,ruby)])
for i in range(4):
    # Eight-point woven selburose. Wrap each diamond around the cylinder.
    def wrap(x,z,r):
        a=i*pi/2+x/31.7
        return r*cos(a),r*sin(a),103+z
    for j in range(8):
        a=j*pi/4
        ends=[(3,0),(7,-2.6),(14,0),(7,2.6)]
        edges=ring([wrap(x*cos(a)-y*sin(a),x*sin(a)+y*cos(a),32.1)
                    for x,y in ends],milk if j%2 else white)
        top=ring([wrap(7*cos(a),7*sin(a),32.6)],'ffdf8d')[0]
        for k in range(4):
            faces.append((edges[k-1],edges[k],top))
    for side in [-1,1]:
        sweep([wrap(side*19,z,31.9) for z in (-13,13)],.8,gold,(1,0,0),sides=4)
emit('julebrus__label','ruby')
lathe([(31,128,'390516'),(30,139,ruby),(26,148,'a60421'),(16,158,ruby),(13,164,'750b17'),
       (12,168,'540617'),(11,184,'560b14'),(11,185,'8d4931'),(11,188,'531c18'),
       (11,196,'471914'),(14,198,'6d2015'),(14,200,wine),(12,201,'430718'),(14,204,ruby)])
for i in range(18):
    a=tau*i/18
    sweep([(r*cos(a),r*sin(a),z) for r,z in [(30.5,130),(29.8,139),(25.9,148),(15.4,158)]],
          lambda j:(.3, .76, .74, .2)[j],ruby,(sin(a),-cos(a),0),sides=5)
emit('julebrus__neck','ruby')
rows=[]
for r,z,tint in [(15,202,'b4771e'),(15,203,gold),(14.8,207,'d69a28'),(14.7,210,'ffdc84'),
                 (13,211,gold),(12,211,red)]:
    rows.append(ring([(d*cos(a),d*sin(a),z) for j in range(84) for a in [tau*j/84]
                      for d in [r + (.96*cos(21*a) if z<207 else 0)]],tint))
for a,b in zip(rows,rows[1:]):
    link(a,b)
faces.extend((rows[0][::-1],rows[-1]))
emit('julebrus__cap','brass')


# Blue-and-white porcelain with a recessed well, gold rim and coffee meniscus.
lathe([(42,0,midnight),(45,.9,blue),(45,2,milk),(56,4,milk),(69,10,blue),
       (72,12,blue),(71.5,14,gold),(70,14,gold),(69.5,13.7,midnight),
       (61,10,blue),(60,9,milk),(58,8.5,milk),(57,8,blue),(56,7.5,blue),
       (54,7,white),(35,5,milk),(29,4,'a28e75')],n=44)
emit('kaffe__saucer','glaze')
lathe([(24,4,midnight),(26,6,blue),(26,9,blue),(27,10,white),(32,16,milk),
       (36,23,white),(39,33,milk),(41,46,white),(41.4,48,blue),(41.5,50,blue),
       (41.65,51,milk),(41.7,53,milk),(42,54,midnight),(42.5,69,blue),
       (43,74,midnight),(43,76,blue),(43,78,gold),(42,79,'ffeb9e'),
       (40,78,gold),(40,76,milk),(39,70,white),(35,34,milk),(24,15,white)],n=40)
for i in range(15):
    a=tau*i/15
    center=42.6 if i%3 else 42.8
    sweep([(center*cos(t),center*sin(t),64+6*sin(b)) for j in range(8)
           for b in [tau*j/8] for t in [a+.145*cos(b)]],1.05,milk,(cos(a),sin(a),0),sides=4,closed=True)
emit('kaffe__cup','glaze')
lathe([(39,68,'291616'),(39.5,70,'4b1a0e'),(38,71,'c87933'),(35,70,'643115'),
       (32,70,'351611'),(31,70,'22100e')])
emit('kaffe__saft')
sweep([(37+24*cos(a)+4*sin(a),0,45+20*sin(a)) for j in range(22)
       for a in [(j/21-.5)*pi]],lambda j:4.5+.78*cos(j*.32),milk,(0,1,0),sides=10)
emit('kaffe__handle','glaze')


# A hand-carved fjøsnisse. Two sewn boots, a cuffed felt coat, a beard
# that tapers into twisted locks and a cap falling over one ear.
for side in (-1,1):
    lathe([(17,0,'150f0c'),(20,2,'432218'),(20,5,'180f0c'),
           (20,6,'5c2b1d'),(19,12,'44221a'),(15,18,'311810'),
           (13,27,'492419')],side*20,-10,n=16)
    # Lengthen the toe but leave the collar round.
    for i,(x,y,z) in enumerate(xyz):
        xyz[i]=x,y+min(0,y+.005)*.52*max(0,1-(z/.024)**3),z
    emit('nisse__boot'+str(side),'glaze')
lathe([(32,18,'33141c'),(39,23,wine),(42,30,red),(41,35,wine),(41,36,milk),
       (41,41,white),(41,43,wine),(43,55,'af0818'),(43,58,milk),(42,62,wine),
       (40,78,'921624'),(31,109,'640e15'),(31,124,'361410')],n=24)
for side in (-1,1):
    sweep([(side*x,y,h) for x,y,h in [(21,-9,104),(33,-10,99),(39,-17,86),
                                          (40,-24,74),(38,-28,71),(37,-32,68)]],
           lambda i:(10,13,12,11,12,10)[i],lambda i:(wine,red,wine,red,milk,milk)[i],
           axis=(0,1,0),sides=10)
    bead(side*33,-35,63,11,10,12,'54342b',10)
    bead(side*26,-39,68,5,6,7,'764432',8)
emit('nisse__body','wool')
for i in range(-5,6):
    # Alternate ivory and ash grey, darken the root under the brim.
    tip=39+abs(i)*7+rng.uniform(-5,4)
    path=[]
    for j in range(10):
        u=j/9
        path.append((i*(6-4.5*u*u)+2*sin(6*u+i),-35+abs(i)*1.6-14*sin(2.4*u),126+(tip-126)*u))
    sweep(path,lambda j:10.4-.122*j*j,lambda j:'ad9583' if not j else
          ('faf2db','e6d6bc','e8e4d9')[i%3],(1,0,0),sides=8)
for side in (-1,1):
    sweep([(side*x,y,h) for x,y,h in [(0,-51,105),(10,-50,100),(20,-45,98),
                                        (26,-43,98),(31,-41,102)]],
          lambda i:(6,7,6,3,.2)[i],milk,(0,0,1),sides=8)
bead(0,-50,112,14,13,12,'df9063',16)
emit('nisse__beard')
lathe([(41,116,wine),(48,118,red),(49,126,'b6081a'),(48,132,'e21e2a'),(45,134,wine)],n=36)
sweep([(0,0,129),(0,0,142),(3,1,153),(8,2,167),(11,4,192),(5,4,209),(-8,2,219),
       (-26,0,216),(-41,-5,203),(-43,-6,194)],
      lambda j:(45,43,37,33,27,23,17,13,7,3)[j],
      lambda j:(wine,red,'9f021e',red,'bb041a','de1722','b6011f',red,'bd081e',wine)[j],
      (0,1,0),sides=24)
bead(-43,-6,192,10,11,12,milk,12)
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

# Serinakake pressed flat with a fork. Both halves share a straight break
# through the centre. Almond shards and coarse sugar sit above each ridge.
for side in (-1,1):
    rows=[]
    for r,h,tint in [(18,0,'9c4e1f'),(21,1,'ba612c'),(22,4,'d98d41'),(21.3,8,'e39643'),
                     (19,10,'efb859'),(15,11,almond),(10,11.6,'ffd38a'),(5,12,'f6bc66'),(1,12,almond)]:
        points=[]
        for j in range(21):
            a=pi*(j/20-.5)
            radius=r*(1+.025*cos(7*a)+.016*sin(11*a))
            x=side*radius*cos(a)
            y=radius*sin(a)
            press=max(0,cos(x*1.3))**3 * 1.8 if h>9 else 0
            points.append((x,y,h-press+(rng.uniform(-.33,.33) if h else 0)))
        rows.append(ring(points,lambda j:rng.choice([tint,tint,tint,'e79f53'])))
    for a,b in zip(rows,rows[1:]):
        link(a,b)
    faces.extend((rows[0][::-1],rows[-1]))
    for j in range(9):
        x=side*rng.uniform(3,14)
        y=rng.uniform(-10,10)
        a=rng.uniform(0,pi)
        length=rng.uniform(1.1,3.5)
        sweep([(x+cos(a)*k,y+sin(a)*k,11.4+.17*k) for k in (-length,0,length)],
              lambda k:(.7,1.75,.82)[k],rng.choice([milk,'ffe9b5','c28147']),sides=5)
    emit('serinakake__half'+str(side))


out = Path(__file__).resolve().parents[2]/'public'/'hytta'/'julestue.glb'
bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB',export_yup=True,
                          export_vertex_color='ACTIVE',export_animations=False)
