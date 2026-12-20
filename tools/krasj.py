"""Krasj miniature breakaways. Run blender -b -P tools/krasj.py.

Each named object is one intact flying fragment. Work in Blender Z-up with
the uphill face at -Y. The viewer scales the complete kit to its colliders.
"""
from math import cos, pi, sin
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
root = Path(__file__).resolve().parents[1]
paint = bpy.data.materials.new('Lakk')
paint.use_nodes = True
colors = paint.node_tree.nodes.new('ShaderNodeVertexColor')
colors.layer_name = 'Color'
paint.node_tree.links.new(colors.outputs[0], paint.node_tree.nodes.get('Principled BSDF').inputs[0])

ink, navy, blue, cyan = '142031', '193663', '2673ad', '36cfed'
fir, red, berry, amber = '00685b', 'f7392b', 'a71632', 'ff9423'
gold, cream, frost, snow = 'ffcc42', 'ffefd0', 'b2d4ee', 'f9fcff'
oak, dark, pine, brass, steel = 'ae5725', '6c3324', 'e7a95e', 'cb7b24', '91abc6'
I = Matrix.Identity(3)
parts = {}

def rot(axis, angle):
    return Matrix.Rotation(angle, 3, axis)

def mesh(points, polys, tint, smooth=False):
    vs, fs, cs, ss = parts.setdefault(part, ([], [], [], []))
    base = len(vs)
    vs.extend(points)
    cs.extend([tint] * len(points) if isinstance(tint, str) else tint)
    fs.extend(tuple(base + i for i in face) for face in polys)
    ss.extend([smooth] * len(polys))

def strips(n, k):
    return [(i*n+j, i*n+(j+1)%n, (i+1)*n+(j+1)%n, (i+1)*n+j)
            for i in range(k-1) for j in range(n)]

def solid(n, k):
    return strips(n, k) + [tuple(reversed(range(n))), tuple(range((k-1)*n, k*n))]

def box(p, size, c, bevel=0, r=I):
    x,y,z = (v*.5 for v in size)
    b = min(bevel, x*.74, y*.74, z*.74)
    points = []
    levels = [(-z,0),(z,0)] if not b else [(-z,b*.82),(-z+b,0),(z-b,0),(z,b*.82)]
    for h,d in levels:
        for sx,sy in [(1,1),(-1,1),(-1,-1),(1,-1)]:
            cut = [(d,d)] if not b else ([(d,b),(b,d)] if sx==sy else [(b,d),(d,b)])
            for u,v in cut:
                points.append(Vector(p) + r @ Vector((sx*(x-u),sy*(y-v),h)))
    mesh(points, solid(8 if b else 4,len(levels)),c)

def bar(a,b,w,d,c,bevel=0):
    a,b=Vector(a),Vector(b)
    box((a+b)*.5,(w,d,(b-a).length),c,bevel,(b-a).to_track_quat('Z','Y').to_matrix())

def lathe(p,profile,n=12,r=I,scale=(1,1,1)):
    vs,cs=[],[]
    for z,radius,c in profile:
        for j in range(n):
            t = 2*pi*j/n
            vs.append(Vector(p)+r @ Vector((radius*cos(t)*scale[0],radius*sin(t)*scale[1],z*scale[2])))
            cs.append(c)
    mesh(vs,solid(n,len(profile)),cs,True)

def ball(p,size,c,n=10):
    if isinstance(size,(int,float)):
        size=(size,)*3
    lathe(p,[(sin(a*pi/6),cos(a*pi/6),c) for a in (-2.9,-2,-1,0,1,2,2.9)],n,scale=size)

def disc(p,radius,d,c,n=10,r=I):
    lathe(p,[(-d*.5,radius,c),(d*.5,radius,c)],n,r)

front=rot('X',pi/2)
# Three spruce planks, brass nails, crossed braces and stamped route diamond.
def crate(x,y,z,q,c):
    def plank(a,b,h,w,d,t,col,angle=0):
        box((x+q*a,y+q*b,z+q*h),(w*q,d*q,t*q),col,0,rot('Y',angle))
    plank(0,0,.5,.94,.91,.96,dark)
    for i in range(4):
        plank(0,0,.164+i*.222,.98,.95,.211,[oak,pine,oak,pine][i])
    for sign in (-1,1):
        plank(sign*.431,0,.5,.14,1,.98,pine)
        plank(0,sign*.49,.51,1.14,.054,.105,c,sign*.77)
        for h in (.104,.896):
            plank(0,sign*.487,h,.75,.046,.116,pine)
            if sign<0:
                for a in (-.428,.428):
                    disc((x+q*a,y-q*.504,z+q*h),.025*q,.016*q,ink,6,front)
        plank(sign*.22,0,.985,.094,1,.025,c)
    plank(0,-.527,.52,.27,.028,.27,c,.785)
    plank(0,-.545,.52,.166,.018,.166,cream,.785)

part='crate_case'
crate(0,0,0,1,red)
part='crate_lid'
box((0,0,1.02),(.99,.99,.05),pine,.012)
for a in (-.22,.22):
    box((a,0,1.066),(.095,1,.055),red)
for i,(x,y,z,tint) in enumerate([(-.5,0,0,red),(.5,0,.025,fir),(-.42,0,1.05,blue),(.58,0,1.075,red),(.135,0,2.105,gold)]):
    part='tower_'+str(i)
    crate(x,y,z,1,tint)

# Central warm oak beer keg with dark hoop shadows and enamel cap.
part='barrel_cask'
lathe((0,0,0),[(0,.42,dark),(.06,.46,oak),(.6,.51,pine),(1.16,.46,oak),(1.22,.42,dark)],14)
for z,radius in [(.14,.476),(.6,.515),(1.09,.475)]:
    lathe((0,0,z),[(-.055,radius-.012,ink),(-.046,radius,navy),(.04,radius,steel),(.055,radius-.012,navy)],14)
for a in range(0,14,2):
    t=a*pi/7
    disc((.517*cos(t),.517*sin(t),.6),.025,.018,cream,6,rot('Z',t) @ rot('Y',pi/2))
part='barrel_cap'
disc((0,0,1.224),.435,.045,pine,14)
disc((.2,0,1.26),.08,.043,dark)

# Two hot chocolates on painted plates, red gingham runner and trestles.
part='table_frame'
for sign in (-1,1):
    for side in (-1,1):
        box((sign*.7,side*.32,.404),(.115,.12,.808),dark,.013)
        box((sign*.7,side*.32,.11),(.12,.125,.11),brass)
    box((sign*.7,0,.24),(.08,.66,.084),oak)
box((0,0,.24),(1.45,.091,.091),oak)
part='table_top'
box((0,0,.825),(1.9,1,.13),oak,.03)
box((0,0,.89),(1.87,.974,.035),pine)
box((0,0,.909),(.53,1.01,.018),red)
for y in (-.506,.506):
    box((0,y,.746),(.53,.02,.345),red)
    box((0,y*1.024,.635),(.53,.01,.044),cream)
    box((0,y*1.024,.81),(.119,.01,.119),cream,0,rot('Y',.785))
for i,x in enumerate((-.55,.55)):
    part='table_cup'+str(i)
    lathe((x,0,.912),[(0,.185,navy),(.044,.28,cream),(.053,.274,blue),(.028,.2,cream)],14)
    lathe((x,0,.957),[(0,.096,berry),(.166,.128,red),(.185,.13,cream),(.185,.11,cream),(.166,.106,dark)],12)
    for a in (-1,1):
        box((x+.153,0,1.048+a*.047),(.115,.028,.026),cream)
    box((x+.201,0,1.048),(.025,.028,.109),cream)
    ball((x,0,1.128),(.076,.076,.048),cream,8)

part='chair_base'
for x in (-.28,.28):
    for y in (-.25,.25):
        box((x,y,.245),(.083,.083,.51),oak,.012)
    box((x,0,.214),(.062,.516,.062),pine)
box((0,0,.508),(.73,.665,.11),dark,.02)
box((0,0,.584),(.713,.659,.1),red,.031)
part='chair_back'
for x in (-.28,.28):
    bar((x,.25,.56),(x,.349,1.18),.081,.092,oak)
for k in range(2):
    box((0,.282+.024*k,.91+.19*k),(.718,.075,.163),pine,.014,rot('X',-.16))
box((0,.258,1.09),(.086,.024,.086),red,0,rot('Y',.785))

# Marzipan layers with strawberries and whipped cream.
part='cake_base'
disc((0,0,.055),.49,.11,red,16)
lathe((0,0,0),[(.11,.418,oak),(.24,.418,pine),(.245,.43,cream),(.32,.43,red),(.33,.426,cream),(.48,.426,cream)],16)
part='cake_top'
lathe((0,0,0),[(.48,.44,berry),(.515,.446,red),(.54,.427,red)],16)
for k in range(8):
    phi=k*pi/4
    ball((.331*cos(phi),.331*sin(phi),.565),(.09,.09,.079),cream,6)
ball((0,0,.605),(.167,.167,.097),cream)
ball((0,0,.705),(.081,.081,.103),red)
bar((0,0,.76),(.081,0,.86),.036,.036,fir)

# Scarf, brim, carrot and coal buttons read in flight, even on compact screens.
part='snowman_body'
ball((0,0,.524),(.63,.622,.582),snow,14)
ball((0,0,1.222),(.48,.463,.441),frost,14)
for i in range(3):
    ball((0,-.445+.032*abs(i-1),1.066+i*.175),.052,navy,7)
for side in (-1,1):
    bar((side*.37,0,1.23),(side*.958,0,1.62),.063,.062,dark)
    bar((side*.78,0,1.51),(side*.827,0,1.735),.041,.042,dark)
part='snowman_head'
ball((0,0,1.835),(.422,.42,.43),snow,14)
disc((0,0,1.551),.402,.154,red,14)
box((-.25,-.441,1.34),(.146,.061,.53),red,.019,rot('Y',.19))
for a in (-1,1):
    ball((.15*a,-.389,1.94),.05,ink,8)
    ball((.234*a,-.357,1.816),(.061,.03,.04),'ff9682',8)
for i in range(-2,3):
    ball((.073*i,-.392,1.713+.014*i*i),.025,navy,6)
lathe((0,-.391,1.825),[(0,.091,'e85c0c'),(.352,.009,amber)],9,front)
part='snowman_hat'
lathe((0,0,2.145),[(0,.457,ink),(.067,.46,navy),(.068,.338,navy),(.11,.336,red),(.2,.326,red),(.205,.327,navy),(.45,.285,navy),(.475,.265,blue)],14)
ball((.214,-.255,2.295),.071,gold,7)

# Painted slalom skis with bevelled shovels.
part='rack_frame'
for a in (-1,1):
    box((a*.875,0,.805),(.118,.19,1.609),dark,.018)
    box((a*.875,0,.076),(.175,.875,.149),oak,.026)
for z in (.18,1.36):
    box((0,0,z),(1.92,.134,.176),pine,.018)
for i,c in enumerate((red,blue,gold)):
    part='rack_pair'+str(i)
    for a in (-1,1):
        x=(i-1)*.55+a*.119
        box((x,-.151,1.015),(.206,.071,2.029),c,.017)
        bar((x,-.151,2.018),(x,-.29,2.27),.192,.075,c,.016)
        box((x,-.19,1.67),(.061,.009,.66),cream)
        box((x,-.19,.32),(.146,.009,.11),cream)
        for z in (.854,1.18):
            box((x,-.216,z),(.172,.075,.162),ink,.016)

# Birch toboggan with bent red runners.
part='sled_runners'
for a in (-1,1):
    box((a*.42,0,.065),(.091,1.89,.123),red,.015)
    last=(a*.42,-.92,.064)
    for j in range(1,6):
        t=1.8*j/5
        point=(a*.42,-.92-.263*sin(t),.326-.263*cos(t))
        bar(last,point,.09,.108,red)
        last=point
    for y in (-.565,.626):
        box((a*.42,y,.256),(.115,.133,.341),oak)
part='sled_planks'
for x in range(-2,3):
    box((x*.17,.082,.47),(.143,1.615,.103),pine if x%2 else oak,.014)
for y in (-.565,.626):
    box((0,y,.397),(.936,.127,.088),dark)
bar((-.42,-1.161,.388),(.42,-1.161,.388),.09,.11,red)

# Avalanche marker. White impact star on an enamel sign.
part='sign_post'
box((0,0,.755),(.119,.12,1.51),oak,.02)
box((0,0,.116),(.327,.313,.228),navy,.032)
part='sign_plate'
for y,w,c in [(-.089,1,navy),(-.141,.908,cream),(-.196,.81,red)]:
    box((0,y,1.45),(w,.057,w),c,.026,rot('Y',pi/4))
for i in range(4):
    box((0,-.235,1.45),(.101,.017,.743 if i%2 else .607),cream,0,rot('Y',i*pi/4))

# Trophy bell with a separate clapper and crossed red timbers.
part='bell_frame'
for side in (-1,1):
    box((side*1.42,0,1.79),(.216,.269,3.58),red,.044)
    box((side*1.42,0,.2),(.321,1.9,.375),navy,.046)
    bar((side*1.41,0,2.406),(side*.533,0,3.415),.145,.189,navy)
box((0,0,3.49),(3.36,.29,.26),red,.043)
box((0,0,3.654),(3.385,.295,.111),snow,.033)
part='bell_crown'
disc((0,0,3.228),.202,.46,brass)
lathe((0,0,0),[(.813,1.116,dark),(.771,1.166,brass),(.849,1.191,gold),(.933,1.155,amber),
    (1.05,.978,brass),(1.505,.713,gold),(2.396,.642,amber),(2.65,.58,gold),(2.915,.34,gold),(2.99,.137,brass)],20)
for h,radius in [(1.211,.918),(2.514,.642)]:
    disc((0,0,h),radius,.068,cream,20)
for i in range(4):
    box((0,-.742,1.804),(.102,.058,.609 if i%2 else .79),cream,0,rot('Y',pi*i/4))
part='bell_hammer'
disc((0,0,.76),.139,.68,brass)
ball((0,0,.529),.267,navy,12)

# Storefronts. Pale smoked glass with painted highlights and a crash stripe.
for sign in (-1,1):
    part='glass_' + ('left' if sign<0 else 'right')
    box((sign*1.568,0,2),(.108,.128,4),navy,.01)
    for z in (.114,3.92):
        box((sign*.785,0,z),(1.57,.132,.149),navy)
    box((sign*.785,0,1.25),(1.57,.137,.092),red)
    for i in range(4):
        box((sign*.385*(i+.5),-.071,1.25),(.173,.01,.092),cream)
# A separate thin draw for transparent glass, broken by the particle system.
part='glass_pane'
mesh([(-1.54,0,.17),(1.54,0,.17),(1.54,0,3.88),(-1.54,0,3.88)],[(0,1,2,3)],'72c2ed')
for dx in (-.31,.31):
    bar((-.94+dx,-.012,2.18),(-.206+dx,-.012,3.59),.093,.011,snow)

for name,(vs,fs,cs,ss) in parts.items():
    data=bpy.data.meshes.new(name)
    data.from_pydata(vs,[],fs)
    data.update()
    for face, smooth in zip(data.polygons,ss):
        face.use_smooth=smooth
    attr=data.color_attributes.new(name='Color',type='BYTE_COLOR',domain='POINT')
    for v,c in zip(attr.data,cs):
        v.color_srgb=tuple(int(c[i:i+2],16)/255 for i in (0,2,4))+(1,)
    obj=bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(paint)

bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'model'/'Krasj.blend'))
bpy.ops.export_scene.gltf(filepath=str(root/'public'/'krasj.glb'), export_format='GLB', export_yup=True,
    export_texcoords=False,export_vertex_color='MATERIAL', export_materials='EXPORT', export_animations=False)
