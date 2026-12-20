"""Lommehopp gondola. Blender Z up, GLTF Y up. Run blender -b -P gondola.py."""
import bpy, math
from math import pi, cos, sin
from mathutils import Vector, Matrix
from pathlib import Path

root = Path(__file__).resolve().parent.parent / 'model'
asset = root.parent / 'public' / 'gondol.glb'
bpy.ops.wm.read_factory_settings(use_empty=True)

# One opaque draw call. Vertex colour ramps mimic baked ambient occlusion in the cabin,
# dark margins by the gaskets and the reflection of snow below the horizon in the glass.
red='ee341f'
redHi='ff4932'
redMid='ca2215'
redDark='8c130c'
blue='122544'
ink='0e1825'
black='222836'
metal='8a99af'
alloy='bdcbd0'
white='fff8e6'
gold='ff982a'
parts=[]
def color(c):
    return tuple((int(c[i:i+2],16)/255) for i in (0,2,4))+(1,)
def build(name,verts,faces,cols,smooth=True):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    mesh.update()
    ob = bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(ob)
    for f in mesh.polygons: f.use_smooth = smooth
    attr=mesh.color_attributes.new(name='Color',type='BYTE_COLOR',domain='POINT')
    for i,v in enumerate(attr.data): v.color_srgb = color(cols[i] if isinstance(cols,list) else cols)
    # Keep windows and their pale enamel streaks together when joining the
    # opaque body. All untagged pieces get zero from the Blender join.
    if name in ('Polar glass', 'Glint'):
        mask=mesh.attributes.new(name='_glass',type='FLOAT',domain='POINT')
        for v in mask.data: v.value=1
    parts.append(ob)
    return ob

def connect(n,layers):
    return [(a,a+1 if j<n-1 else a+1-n,a+1+n if j<n-1 else a+1,a+n)
            for i in range(layers-1) for j in range(n) for a in [i*n+j]]
def ring(z,shrink):
    r=.35+shrink
    return [(sx*.69+r*cos(phi),sy*1.09+r*sin(phi),z)
            for k,(sx,sy) in enumerate([(1,1),(-1,1),(-1,-1),(1,-1)]) for j in range(5)
            for phi in [(k+j/4)*pi/2]]
def skin(name,sections,top=False):
    verts,cols=[],[]
    for z,p,c in sections:
        rim=ring(z,p)
        verts.extend(rim)
        cols.extend([c]*len(rim))
    n=len(rim)
    faces=connect(n,len(sections))
    if top:faces.append(tuple(range(len(verts)-n,len(verts))))
    return build(name,verts,faces,cols)

def box(name,pos,dims,c,b=.01,rot=0):
    x,y,z=[i*.5 for i in dims]
    v=[Vector((i*x,j*y,k*z)) for k in (-1,1) for i,j in [(1,1),(-1,1),(-1,-1),(1,-1)]]
    if isinstance(rot,float) or isinstance(rot,int):rot=Matrix.Rotation(rot,3,'Z')
    v=[rot@a+Vector(pos) for a in v]
    ob=build(name,v,connect(4,2)+[(3,2,1,0),(4,5,6,7)],c,False)
    if b>=.009:
        mod=ob.modifiers.new('Cast edge','BEVEL');mod.width=b;mod.segments=1
        for face in ob.data.polygons:face.use_smooth=True
    return ob
def bar(name,a,b,w,d,c,e=.01):
    start=Vector(a)
    end=Vector(b)
    axis=end-start
    box(name,(start+end)*.5,(w,d,axis.length),c,e,axis.to_track_quat('Z','Y').to_matrix())
def wheel(name,pos,n,profile):
    v=[];colors=[]
    for y,r,c in profile:
        for j in range(n):
            # positive y axis
            v.append(Vector(pos)+Vector((cos(2*pi*j/n)*r,y,-sin(2*pi*j/n)*r)))
            colors.append(c)
    f=connect(n,len(profile))+[tuple(reversed(range(n))),tuple(range(len(v)-n,len(v)))]
    return build(name,v,f,colors)

# Satin undertray with a continuous bottom opening. Interior recedes into darkness.
skin('Interior',[(1.75,-.17,'02050a'),(.52,-.17,'040812'),(.12,-.17,'172335'),(.04,-.167,'23344b'),(.008,-.145,'364353'),(0,-.122,'3a4355'),(0,-.08,black),(.014,-.052,ink),(.036,-.036,black),(.087,-.036,black),(.096,-.055,ink)])
# Underside can be seen as the gondola leaves the start.
build('Cabin ceiling',ring(1.737,-.159),[tuple(reversed(range(len(ring(0,0)))))],'070d19',False)
for side in [-1,1]:
    box('Roof seam',(side*.545,0,1.704),(.065,2.51,.06),'182535',0)
    box('Reflector',(side*.545,0,1.662),(.051,.711,.025),'956644',0)
skin('Belly',[(.093,-.085,redDark),(.096,-.042,redMid),(.124,-.022,redMid),(.155,-.014,red),(.472,-.014,red),(.524,-.014,redMid),(.549,-.012,redDark)])
skin('Stripe',[(.216,-.013,white),(.252,-.013,white),(.253,-.013,blue),(.342,-.013,blue),(.343,-.013,white),(.379,-.013,white)])
skin('Waist rail',[(.519,-.032,ink),(.53,-.008,ink),(.548,.001,black),(.564,.001,'475160'),(.57,.001,metal),(.588,.001,alloy),(.6,-.006,metal),(.607,-.044,ink),(.63,-.064,ink)])
skin('Polar glass',[(.57,-.049,ink),(.628,-.045,'102138'),(.75,-.038,'2c4d66'),(.94,-.033,'355776'),(1,-.033,'284668'),(1.06,-.033,'132a46'),(1.35,-.042,'1d344e'),(1.565,-.051,'365673'),(1.64,-.058,'18283e')])
skin('Glass gasket',[(1.54,-.076,black),(1.559,-.039,black),(1.599,-.022,ink),(1.648,-.029,black)])
skin('Roof',[(1.582,-.058,redDark),(1.604,-.008,redMid),(1.65,.007,red),(1.732,.007,red),(1.774,-.008,redHi),(1.832,-.078,red),(1.868,-.173,redHi),(1.883,-.285,red)],True)
skin('Rain rail',[(1.697,.009,redDark),(1.701,.01,white),(1.742,.01,white),(1.746,.009,redHi)])

# Structural uprights and snow-bright window streaks.
for i in range(4):
    rot=Matrix.Rotation(i*pi/2,3,'Z')
    half=1.44 if i%2==0 else 1.04
    edge=1.09 if i%2 else .69
    def point(x,z,offset=0):return rot@Vector((x,-half-offset,z))
    def panel(label,x,z,w,h,color,off=0,d=.04,bev=.006):box(label,point(x,z,off),(w,d,h),color,bev,rot)
    for sign in (-1,1):
        x=sign*edge
        panel('Window gasket',x,1.09,.153,1.02,ink,-.032,.073,.012)
        panel('Pillar',x,1.09,.108,1.044,red,-.005,.047,.01)
        panel('Cap',x,1.53,.116,.069,redMid,-.003,.056)
        panel('Latch',x,.646,.12,.099,redMid,-.003,.054)
        panel('Step grip',x,.16,.16,.041,ink)
    # A white Lommehopp emblem straddles the waist stripe on each face.
    def plaque(label,r,col,off):
        n=24
        build(label,[point(r*cos(2*pi*j/n),.3+r*sin(2*pi*j/n),off) for j in range(n)],[tuple(range(n))],col,False)
    plaque('Roundel',.212,redDark,-.010)
    plaque('Inset',.197,white,-.008)
    plaque('Roundel navy',.177,blue,-.005)
    def decal(label,points,col,off=-.001):
        verts=[point(x,z,off) for x,z in points]
        area=sum(a[0]*b[1]-a[1]*b[0] for a,b in zip(points,points[1:]+points[:1]))
        build(label,verts,[tuple(range(len(points))) if area>0 else tuple(reversed(range(len(points))))],col,False)
    # Hand reduced from public/peak.svg for legibility on a small moving prop.
    def logo(points,col,off=-.001):decal('Lommehopp',[(.00363*(x-43),.3+.00363*(27-y)) for x,y in points],col,off)
    logo([(51,9),(54,4),(58,3),(59,0),(62,1),(62,4),(65,7),(66,10),(70,12),(64,12),(64,16),(61,19),(55,17),(34,41),(40,44),(24,47),(25,41),(43,19),(28,29),(24,27),(27,24),(44,11),(50,11)],white)
    logo([(50,11),(44,8),(34,10),(27,7),(30,11),(25,13),(36,14),(50,11.5),(54,18),(58,16),(52,8)],redHi,.001)
    logo([(0,47),(69,44),(76,41),(81,35),(80,42),(76,47),(69,50),(0,52)],redHi,.001)
    for left,w in [(-edge+.11,.19),(-edge+.341,.054)]:
        decal('Glint',[(left,1.069),(left+w,1.069),(left+w+.221,1.546),(left+.221,1.546)],'33516b',-.031)
    if i%2:
        for x in [-.365,.365]:
            panel('Door gutter',x,1.09,.076,1.036,ink,-.033,.068,.009)
            panel('Door post',x,1.09,.041,1.019,alloy,.001,.023,.005)
            panel('Lower door gutter',x,.322,.013,.383,redDark,-.01,.014,.001)
        panel('Handle',.224,.451,.144,.039,black,.006,.034,.007)
    else:
        for x in [-.54,.54]:
            panel('Marker bezel',x,.45,.147,.078,redDark,-.004,.052)
            panel('Marker',x,.453,.119,.048,gold,.026,.016,.004)

# Hanger base, climbing fork and sheave assembly over the x-axis cable.
for y in (-.49,.49):
    box('Base gasket',(0,y,1.884),(1.13,.19,.065),black,.02)
    box('Saddle',(0,y,1.916),(1.052,.155,.062),metal,.02)
    for x in [-.412,.412]:
        bar('Fork',(x,y,1.935),(x*.32,0,2.221),.066,.077,black,.009)
box('Turntable',(0,0,2.24),(.53,.23,.119),metal,.023)
box('Grip',(0,0,2.297),(.313,.173,.127),ink,.02)
for y in (-.136,.136):
    box('Hanger',(0,y,2.605),(.16,.066,.7),metal,.014)
    box('Housing',(0,y,2.928),(1.07,.065,.125),black,.025)
    for z in [2.259,2.935]:
        box('Joint',(0,y,z),(.23,.117,.172),alloy,.025)
for x in (-.387,.387):
    wheel('Cable wheel',(x,0,3.006),16,[(-.108,.121,black),(-.09,.141,black),(-.043,.141,black),(-.03,.093,ink),(.03,.093,ink),(.043,.141,black),(.09,.141,black),(.108,.121,black)])
    wheel('Wheel axle',(x,0,3.006),12,[(-.187,.055,alloy),(-.165,.066,metal),(.165,.066,metal),(.187,.055,alloy)])
for x in [-.6,.6]:
    box('Roof grip',(x,0,1.88),(.095,.948,.038),redMid,.012)
    for k in range(5):
        box('Air vent',(x,.15*k-.3,1.904),(.079,.06,.019),black,0)

# Preserve editable parts in the source, join on export.
mat=bpy.data.materials.new('Gondollakk')
mat.use_nodes=True
bsdf=mat.node_tree.nodes.get('Principled BSDF')
bsdf.inputs['Roughness'].default_value=.34
bsdf.inputs['Metallic'].default_value=.07
colors=mat.node_tree.nodes.new('ShaderNodeVertexColor')
colors.layer_name='Color'
mat.node_tree.links.new(colors.outputs[0],bsdf.inputs[0])
bpy.context.preferences.filepaths.save_version=0
for ob in parts:ob.data.materials.append(mat)
bpy.ops.wm.save_as_mainfile(filepath=str(root/'Gondol.blend'))
for ob in parts:
    bpy.context.view_layer.objects.active=ob
    ob.select_set(True)
    for mod in list(ob.modifiers):bpy.ops.object.modifier_apply(modifier=mod.name)
bpy.context.view_layer.objects.active=parts[0]
bpy.ops.object.join()
bpy.context.object.name='Gondol'
bpy.ops.export_scene.gltf(filepath=str(asset),export_format='GLB',export_yup=True,export_texcoords=False,export_attributes=True,export_vertex_color='MATERIAL',export_materials='EXPORT',export_cameras=False,export_lights=False,export_animations=False)
