"""Export the postal launch with blender -b -t 2 -P tools/mail-boat.py."""
# After export, run npm run assets -- models to prepare the public GLB.
from math import sin, cos, pi
from pathlib import Path
import bpy
from mathutils import Vector

# +Y points to the bow, Z=0 is the waterline.
bpy.ops.wm.read_factory_settings(use_empty=True)
paints = {}
for name, rgb in dict(red='e02917', amber='ffb317', ivory='fff4d9', blue='102944',
                      glass='1d5070', steel='bbd1d7', teak='b66a3b', wood='81442b',
                      rubber='121e32', green='14c784').items():
    m = paints[name] = bpy.data.materials.new(name)
    m.use_nodes = True
    shader = m.node_tree.nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = tuple((v/255)**2.2 for v in bytes.fromhex(rgb))+(1,)
    shader.inputs['Roughness'].default_value = .16 if name in ('glass','steel') else .38
    shader.inputs['Metallic'].default_value = .58 if name == 'steel' else .03

def finish(name, bevel=0):
    o = bpy.context.object
    o.data.materials.append(paints[name])
    if bevel:
        mod = o.modifiers.new('Rounded edges','BEVEL')
        mod.width = bevel
        mod.segments = 3
        mod.harden_normals = True
    return o

def box(name, xyz, size, bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1,location=xyz)
    bpy.context.object.dimensions = size
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    return finish(name,bevel)

def tube(name, a, b, radius):
    a,b = Vector(a),Vector(b)
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=radius,depth=(b-a).length,location=(a+b)/2)
    o = finish(name)
    o.rotation_euler = (b-a).to_track_quat('Z','Y').to_euler()

def shell(name, rows, caps=False):
    mesh = bpy.data.meshes.new(name)
    n = len(rows[0])
    faces = []
    for j in range(len(rows)-1):
        for i in range(n):
            a,b = n*j+i, n*j+(i+1)%n
            faces.append((a,b,b+n,a+n))
    if caps:
        faces.extend([tuple(range(n))])
    mesh.from_pydata([v for row in rows for v in row],[],faces)
    mesh.materials.append(paints[name])
    bpy.context.collection.objects.link(bpy.data.objects.new(name,mesh))

# Rounded transom, flared stem and a rising sheer line.
half = [(.73,-2.26),(.89,-2.23),(1.02,-2.15),(1.11,-2),(1.16,-1.75),
        (1.19,-1.05),(1.19,.35),(1.13,.97),(.97,1.49),(.75,1.94),(.48,2.30),(.19,2.57),(.04,2.66)]
def rim(z,w):
    return [(x*side*w,y*(.72+.28*w),z+.25*(max(0,y)/2.66)**2) for side in (1,-1)
            for x,y in (half if side>0 else half[::-1])]

rows = [(-.49,.70),(.09,.94),(.16,.95),(.65,1),(.76,1.01),(.80,1.038),(.88,1.038),(.92,1),(.96,1)]
for (a,b),color in zip(zip(rows,rows[1:]),['blue','ivory','red','ivory','rubber','rubber','ivory','teak']):
    shell(color,[rim(*a),rim(*b)])
shell('ivory',[rim(.96,1),rim(.965,.91)])
shell('wood',[rim(.965,.91)],True)
for i in range(-6,7):
    box('teak',(i*.156,-1.11,.972),(.145,1.91-.23*(abs(i)/6)**8,.028))

# Wheelhouse, varnished door, gasketed panes, red rolled roof and skylight.
box('ivory',(0,.53,1.41),(1.83,1.78,.90),.13)
box('blue',(0,.53,2.13),(1.75,1.68,.77),.115)
box('glass',(0,.53,2.14),(1.77,1.70,.60),.10)
for side in (-1,1):
    for x in (.32,.80):
        box('ivory',(x*side,.53,2.12),(.09,1.78,.76),.032)
    box('ivory',(.885*side,.43,2.12),(.06,.085,.74),.012)
    box('teak',(.49*side,-.38,1.53),(.60,.065,.052),.01)
box('teak',(0,-.386,1.47),(.57,.085,.99),.03)
box('blue',(0,-.449,1.66),(.40,.06,.37),.045)
box('amber',(.215,-.478,1.35),(.088,.055,.05),.015)
box('ivory',(0,.53,2.49),(2,2.04,.14),.062)
box('red',(0,.53,2.59),(2.07,2.12,.18),.086)
box('ivory',(0,.89,2.69),(.92,.73,.089),.044)
box('glass',(0,.89,2.74),(.80,.63,.046),.02)
for side in (-1,1):
    box('blue',(.86*side,.31,2.70),(.21,.31,.09),.03)
    box('red' if side<0 else 'green',(.86*side,.31,2.78),(.15,.23,.11),.045)
tube('steel',(-.67,.92,2.7),(-.75,.92,3.46),.018)
tube('blue',(0,.02,2.62),(0,.02,3.65),.044)
tube('ivory',(0,.02,3.65),(0,.02,3.79),.056)
tube('amber',(0,.02,3.79),(0,.02,3.84),.06)
tube('steel',(-.41,.02,3.05),(.41,.02,3.05),.027)
for x in (-.32,.32):
    tube('blue',(x,.02,3.03),(x,.02,3.17),.077)
    tube('ivory',(x,-.062,3.13),(x,.02,3.13),.06)
# Curved Norwegian ensign.
for a,b in zip([0,6,7,9,10],[6,7,9,10,22]):
    for c,d in zip([0,6,7,9,10],[6,7,9,10,16]):
        tint = 'blue' if 7 in (a,c) else 'ivory' if a in (6,9) or c in (6,9) else 'red'
        def flag(i,j):
            return (.04+.031*i,.02+.08*sin(i*.33),3.65-.031*j-.004*i+.025*sin(i*.5))
        mesh = bpy.data.meshes.new('Bunting')
        mesh.from_pydata([flag(i,j) for i in range(a,b+1) for j in (c,d)],[],
                         [(i,i+2,i+3,i+1) for i in range(0,2*(b-a),2)])
        mesh.materials.append(paints[tint])
        bpy.context.collection.objects.link(bpy.data.objects.new('Ensign',mesh))
# Lifesaver with ivory bindings.
for i in range(40):
    def ring(t):
        return [((.269+.075*cos(u*pi/4))*cos(t),-.56+.075*sin(u*pi/4),
                 1.61+(.269+.075*cos(u*pi/4))*sin(t)) for u in range(8)]
    shell('ivory' if i%10 in (4,5,6) else 'red',[ring(i*pi/20),ring((i+1)*pi/20)])
for side in (-1,1):
    # Safety rails, tied fenders and mooring cleats.
    rail = [(side*x,y,1.32) for x,y in [(1.1,-.29),(1.1,-1.74),(1,-2),(.78,-2.13),(.51,-2.13)]]
    for i,(a,b) in enumerate(zip(rail,rail[1:])):
        tube('steel',a,b,.032)
        if i<2: tube('steel',a,(a[0],a[1],.94),.027)
    tube('steel',rail[-1],(side*.51,-2.13,.94),.027)
    for y in (-.62,-1.53):
        tube('ivory',(side*1.10,y,1.32),(side*1.25,y,.98),.024)
        box('rubber',(side*1.23,y,.71),(.225,.247,.65),.11)
        tube('steel',(side*1.23,y,.85),(side*1.23,y,.91),.118)
    tube('blue',(side*.85,-1.92,1),(side*.85,-1.92,1.10),.052)
    tube('blue',(side*.73,-1.92,1.10),(side*.97,-1.92,1.10),.043)
    # Strapped parcels with shipping labels.
    x,y,h = .421*side,-1.31,.49 if side==1 else .65
    box('amber' if side<0 else 'teak',(x,y,1+h/2),(.778,.81,h),.037)
    for size in [(.09,.825,h+.018),(.795,.09,h+.018)]:
        box('red' if side<0 else 'ivory',(x,y,1+h/2),size,.009)
    box('ivory',(x+.19,y-.19,1.016+h),(.237,.16,.014),.005)
    for dy in (.15,.2):
        box('blue',(x+.19,y-dy,1.025+h),(.16,.015,.009))
bpy.ops.object.text_add(location=(0,-2.254,.41),rotation=(pi/2,0,0))
o = finish('ivory')
o.data.body = 'POST'
o.data.size = .39
o.data.space_character = 1.12
o.data.align_x = 'CENTER'
o.data.align_y = 'CENTER'
o.data.extrude = .018
o.data.offset = .012
o.data.resolution_u = 4
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.convert(target='MESH')
bpy.ops.object.join()
out = Path(__file__).resolve().parents[1]/'public'/'fjellposten'/'mailboat.glb'
bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',export_yup=True,export_texcoords=False)
