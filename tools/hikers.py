"""Blender 5.3: HIKERS=/path/to/human_base_meshes_bundle.blend blender -b -P tools/hikers.py
CC0 source bundle v1.4.1 from Blender Studio (see THIRD_PARTY.md). Only two
mesh datablocks are read. The exported game kit contains no animation drivers.
"""
import os, sys
from pathlib import Path
from math import cos, sin, pi, exp, copysign
from random import Random
import bpy
root = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(root/'tools'))
from hiking_gear import Garment, tint, vec, build
bpy.ops.wm.read_factory_settings(use_empty=True)
rng = Random(21)
with bpy.data.libraries.load(os.environ["HIKERS"]) as (_, dst):
    dst.objects = ['GEO-body_male_realistic','GEO-body_female_realistic']
adult, woman = [o.data for o in dst.objects]

def fade(x):
    t = min(1., max(0., x))
    return t*t*(3-2*t)

def face(m, name):
    dad = name=='Dad'
    kid = name=='Kid'
    mesh = adult if dad else woman
    top = max(v.co.z for v in mesh.vertices)
    index = {}
    jaw = []
    for v in mesh.vertices:
        # Trim at gaiter and hat. Use a neck-local pivot at the atlas.
        a,b,z = v.co
        d = top-z
        if d > .246 or d < .036: continue
        h = 2.98 - d * (12.55 if dad else 13.25)
        x = a*(12.4 if dad else 12.1)
        f = (-b-.056)*12
        if kid:
            x *= 1+.125*exp(-((h-.97)/.43)**2)
            h = .73+(h-.73)*(.9 if h<1.45 else 1.0)
            f -= .14*fade((f-1.11)/.22)
        # Relaxed cheeks, soft smile. Colour the lips, beard shadow and cold flush.
        u = abs(x)
        h += (.021 if dad else .062)*exp(-((u-.33)**2+(h-.72)**2)/.044)*fade((f-.86)*4)
        lip = exp(-((h-.739+.035*kid)/.104)**2 - (u/.307)**4)*fade((f-.92)*6)
        cheek = exp(-((u-.52)/.36)**2 - ((h-1.03)/.26)**2)
        nose = exp(-(x/.21)**2-((h-1.19)/.22)**2)
        flush = (cheek+.55*nose)*fade((f-.46)*3)
        shade = (.975+.10*v.normal.z-.14*fade((h-1.03)*3)-.32*fade((.45-h)*3))
        stubble = fade((.49+.89*u-h)*16)*fade((f+.54)*1.9) if dad else 0
        if dad and f>1.03 and .79 < h < .95-.12*u:
            stubble = max(stubble,.85*fade((.35-u)*12))
        shade *= 1-stubble*rng.uniform(.42,.76)
        color = (1-.22*lip, .71-.14*flush-.36*lip, .56-.07*flush-.23*lip)
        index[v.index]=len(m.points)
        m.points.append(vec(x,h,f))
        m.colors.append(tuple(min(1,max(0,c*shade)) for c in color)+(1,))
        jaw.append(fade((.78-h)*16)*fade((f-.17)*1.7))
    for p in mesh.polygons:
        if all(v in index for v in p.vertices):
            m.faces.append(tuple(index[i] for i in p.vertices))
    return jaw

def head(name, cap, hair):
    m=Garment()
    jaw=face(m,name)
    kid=name=='Kid'
    # Knit brim, relaxed crown and double seam.
    profile=[(1.81,1.02,1.25),(1.84,1.12,1.33),(1.93,1.12,1.33),
             (2.19,1.13,1.34),(2.32,1.11,1.32),(2.34,1.07,1.28),
             (2.44,1.10,1.3),(2.75,1.06,1.24),(2.95,.99,1.18),
             (3.22,.8,1.02),(3.32,.54,.72),(3.36,.19,.38),(3.34,.04,.08)]
    def knit(i,t):
        h,w,r=profile[i]
        slouch=fade((h-2.34)*.96)
        rib=cos(48*t) if i<6 else sin(12*t+2*h)*.6+.42*cos(9*t-4*h)
        p=vec((w+.016*rib)*sin(t)+slouch*.23,h+.13*cos(t)-.11*slouch*cos(t*3),
              (r+.016*rib)*cos(t)-.06-.32*slouch)
        return p,cap,(.68 if i in [0,5] else .94)+.08*rib
    m.loft(len(profile),96,knit)
    m.block(vec(-.45,2.16,1.195),(.33,.3,.08),0x462c23,-.43)
    for k in range(3):
        m.block(vec(-.48+.046*k,2.16,1.23+.021*k),(.027,.05+.026*k,.025),0xffdea5,-.43)

    # Wispy locks taper around the collar, behind the glasses.
    if name=='Mum':
        for side in [-1,1]:
            for j in range(38):
                t=.92+j*.051
                length=rng.uniform(2.44,3.99)
                tone=rng.choice([hair,0x935025,0xb8793f,0xf2bf74,0x764125])
                def lock(i,a):
                    f=i/9
                    h=2.08-length*f
                    r=(.076 if j%4 else .042)*(1-.93*f**4)
                    x=(1.007+.09*f)*sin(t)+.065*sin(8*f+t*4)+.05*cos(j*.8)+.21*f**2
                    z=1.16*cos(t)+.11*sin(t*3+9*f)+.44*f*f
                    return vec(side*x+r*sin(a),h,z+r*cos(a)),tone,.92+.13*sin(a)
                m.loft(10,5,lambda i,a:lock(9-i,a))
    # Curved wrap-around glasses. Gradient is in the lens, not a flat white stripe.
    rim=0x9d2123 if kid else 0x191b22
    for sign in [-1,1]:
        def lens(i,t):
            size=[.9,1,1,.91,.89,.69,.49,.16][i]
            u=copysign(abs(cos(t))**.74,cos(t))
            v=copysign(abs(sin(t))**.78,sin(t))
            x=.488*sign+.421*u*size
            y=1.514+.281*v*size+.025*sign*u
            z=1.322-.536*x*x+[0,.035,.12,.132,.142,.152,.167,.174][i]-.042*v*v
            shade=[0x091429,0x375371,0xacc7dd,0x48678c][i-4] if i>3 else rim
            if i>3:
                shade=0x5385a9 if v>.5 else (0x284879 if v>.08 else 0x111f2c)
            return vec(x,y,z),shade,.91+.09*v
        m.loft(8,28,lens)
        m.cord([vec(sign*x,h,z) for x,h,z in [(.93,1.59,.917),(1,1.605,.65),(1.04,1.61,.1),(.96,1.49,-.34)]],.067,rim)
        m.block(vec(sign*.967,1.655,.875),(.085,.059,.14),0xd8d8c4)
    m.cord([vec(-.17,1.58,1.383),vec(0,1.613,1.429),vec(.17,1.58,1.383)],.056,rim)
    ob=m.finish(name+'Head')
    # Jaw motion is driven by the same cue as the chocolate in the game.
    ob.shape_key_add(name='Basis')
    key=ob.shape_key_add(name='Bite')
    for i,w in enumerate(jaw):
        key.data[i].co.z-=w*.164
        key.data[i].co.y+=w*.054
    return ob

models=build()
for params in [('Dad',0xbf392a,0x613721),('Mum',0xfceed3,0xc69761),('Kid',0x125081,0x793615)]:
    models.append(head(*params))
for ob in models:
    assert not ob.data.validate(),ob.name
    print(ob.name,len(ob.data.vertices))
out=root/'model'
out.mkdir(exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(root/'public/hikers.glb'),export_format='GLB',
    export_vertex_color='ACTIVE',export_materials='NONE',export_texcoords=False,
    export_morph=True,export_morph_normal=False,export_animations=False)
# Arrange a human-scale fitting pose for inspection in Blender.
for ob in models:
    kid=ob.name.startswith('Kid')
    ob.location.x={'Dad':0,'Mum':10,'Kid':-10}[ob.name[:3]]
    if ob.name.endswith('Head'): ob.location+=vec(0,-2.33 if kid else -.8,8.35)
    if kid and ob.name.endswith('Head'): ob.scale*=1.28
    for suffix,z in [('Upper',7.25),('Lower',3.77)]:
        if ob.name.endswith(suffix):
            ob.location+=vec(-2.49,-1.64 if kid else -.42,z)
            ob.rotation_euler.x=pi
            copy=ob.copy()
            bpy.context.scene.collection.objects.link(copy)
            copy.location.x+=4.98
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(out/'Rasteplassen.blend'))
