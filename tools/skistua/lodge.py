import bpy as b, math as m, random, os, sys
from mathutils import Vector
from math import radians as rad
p=b.context
b.ops.wm.read_factory_settings(use_empty=True)
s=p.scene
s.render.engine='CYCLES'
s.cycles.samples=6 if 'test' in sys.argv else 24
s.cycles.use_denoising=True;s.cycles.max_bounces=4;s.cycles.sample_clamp_indirect=4
s.render.resolution_x=2760;s.render.resolution_y=1227;s.render.resolution_percentage=50 if 'test' in sys.argv else 100
s.render.image_settings.file_format='PNG'
s.render.filepath=os.getcwd()+'/lodge.png'
s.view_settings.exposure=-.28;s.view_settings.view_transform='AgX'
s.view_settings.look='AgX - Medium High Contrast'
s.world=b.data.worlds.new('Vinterlys');s.world.use_nodes=True
s.world.node_tree.nodes.get('Background').inputs[0].default_value=(.27,.39,.61,1)
s.world.node_tree.nodes.get('Background').inputs[1].default_value=.25
random.seed(34)
rnd=random.uniform
def mat(name,col,rough=.42,metal=0,emit=0):
 a=b.data.materials.new(name);a.use_nodes=True
 sh=a.node_tree.nodes.get('Principled BSDF')
 sh.inputs['Base Color'].default_value=(*col,1);sh.inputs['Roughness'].default_value=rough;sh.inputs['Metallic'].default_value=metal
 if emit: sh.inputs['Emission Color'].default_value=(*col,1);sh.inputs['Emission Strength'].default_value=emit
 return a
def timber(name,scale,light):
 a=mat(name,(.2,.08,.01),.4)
 t=a.node_tree;n=t.nodes;link=t.links.new
 sh=n.get('Principled BSDF')
 coord=n.new('ShaderNodeTexCoord');mul=n.new('ShaderNodeVectorMath');mul.operation='MULTIPLY';mul.inputs[1].default_value=scale;link(coord.outputs['Object'],mul.inputs[0])
 noise=n.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=5;noise.inputs['Detail'].default_value=6;noise.inputs['Distortion'].default_value=.52;link(mul.outputs[0],noise.inputs[0])
 ramp=n.new('ShaderNodeValToRGB');link(noise.outputs['Fac'],ramp.inputs[0]);r=ramp.color_ramp
 r.elements[0].position=.28;r.elements[0].color=(.055*light,.012*light,.003*light,1)
 r.elements[1].position=.72;r.elements[1].color=(.54*light,.26*light,.09*light,1)
 for u,c in [(.43,(.19,.062,.017)),(.5,(.30,.112,.034)),(.54,(.235,.078,.022)),(.565,(.33,.132,.05))]:
  r.elements.new(u).color=(*[v*light for v in c],1)
 link(ramp.outputs[0],sh.inputs['Base Color']);bump=n.new('ShaderNodeBump');bump.inputs['Distance'].default_value=.0015;bump.inputs['Strength'].default_value=.36
 link(noise.outputs['Fac'],bump.inputs['Height']);link(bump.outputs[0],sh.inputs['Normal']);return a
def obj(o,name,a,bevel=0):
 o.name=name;o.data.materials.append(a)
 if bevel:
  mod=o.modifiers.new('Avrunding','BEVEL');mod.width=bevel;mod.segments=3;mod.harden_normals=True
 return o
def box(name,pos,d,a,bev=.001,rot=(0,0,0)):
 b.ops.mesh.primitive_cube_add(size=1,location=pos,rotation=rot);o=p.object;o.dimensions=d;b.ops.object.transform_apply(location=False,rotation=False,scale=True)
 return obj(o,name,a,bev)
def cyl(name,pos,r,h,a,bev=.001,rot=(0,0,0),top=None,n=80):
 b.ops.mesh.primitive_cone_add(vertices=n,radius1=r,radius2=r if top==None else top,depth=h,location=pos,rotation=rot)
 o=obj(p.object,name,a,bev)
 for po in o.data.polygons:po.use_smooth=abs(po.normal.z)<.99
 return o
def ring(name,pos,r,thick,a,rot=(0,0,0)):
 b.ops.mesh.primitive_torus_add(major_radius=r,minor_radius=thick,major_segments=96,minor_segments=10,location=pos,rotation=rot)
 return obj(p.object,name,a)
def bar(name,start,end,r,a):
 v=Vector(end)-Vector(start);return cyl(name,(Vector(start)+Vector(end))/2,r,v.length,a,.0008,v.to_track_quat('Z','Y').to_euler(),n=16)
def light(name,loc,power,color,size,target=None):
 l=b.data.lights.new(name,'AREA' if target else 'POINT');l.color=color;l.energy=power
 o=b.data.objects.new(name,l);s.collection.objects.link(o);o.location=loc
 if target:l.size=size;o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
 else:l.shadow_soft_size=size
def text(body,pos,size,a,rot=(rad(90),0,0)):
 b.ops.object.text_add(location=pos,rotation=rot);o=obj(p.object,'Merke',a);o.data.body=body;o.data.align_x='CENTER';o.data.align_y='CENTER';o.data.size=size;o.data.extrude=.0003
brass=mat('Børstet messing',(.71,.37,.092),.26,.86)
black=mat('Skiferblå lakk',(.012,.028,.048),.29,.38);dark=mat('Jern',(.013,.012,.011),.39,.6)
white=mat('Emalje',(.71,.68,.60),.2,.14);red=mat('Rød lakk',(.53,.025,.013),.26,.25);green=mat('Fjellgrønn',(.022,.07,.052),.34,.25)
felt=mat('Filt',(.018,.028,.04),.77)
warm=mat('Glød',(1,.41,.08),.28,0,15)
oak=timber('Eik',(1.65,41,32),1); log=timber('Tømmer',(1.5,8,32),.44);pine=timber('Furu',(25,25,1.5),.65)
for i in range(-5,6):box('Høvelbenk',(rnd(-.15,.15),.142*i,-.03),(3,.140,.06),oak,.0012)
for z,r,h,a in [(.005,.258,.01,dark),(.016,.266,.022,black),(.014,.2665,.002,brass),(.028,.263,.004,brass),(.031,.261,.0035,felt)]:cyl('Dreieskive',(0,0,z),r,h,a,.0008,n=180)
ring('Kant',(0,0,.0328),.248,.00065,brass)
for i in range(60):
 t=i*m.pi/30
 box('Gradering',(.253*m.sin(t),.253*m.cos(t),.03285),(.00085,.007 if i%5==0 else .003,.0002),brass,0,(0,0,-t))
for i in range(-6,11):
 box('Laft',(.96,1,i*.122),(1.6,.13,.121),log,.009)
 box('Laft',(-1.35,1,i*.122),(.95,.13,.121),log,.009)
 if i<0:box('Laft',(0,1,i*.122),(2,.13,.121),log,.009)
for x in (-.93,.17):box('Karm',(x,.944,.51),(.084,.22,1.35),pine,.0035)
for x in (-.59,-.204):box('Sprosse',(x,.962,.54),(.029,.09,1.17),pine,.002)
for z in (-.03,.42,.86):box('Ramme',(-.38,.974,z),(1.12,.092,.029),log,.002)
box('Vindusbrett',(-.38,.91,-.03),(1.22,.31,.067),oak,.0035)
# Snowy ridges outside the lodge
sky=mat('Blåtime',(.25,.53,.96),.8,0,1.5)
box('Himmel',(0,9,1),(16,.1,12),sky,0)
snow=mat('Snø',(.55,.73,.98),.85,0,.51);rock=mat('Berg',(.11,.18,.25),.85,0,.32)
for k in [0,1]:
 verts=[];faces=[];nx=340
 for j in range(24):
  for i in range(nx):
   x=(i/nx-.6)*10;f=x+.13*k
   z=.68-.31*k+.25*m.sin(f*3)+.095*m.cos(10*f)+.073*m.sin(21*f)+.025*m.cos(f*42)-j*.063+rnd(-.032,.032)
   verts.append((x,4.7-1.6*k-j*.063+rnd(-.04,.04),z))
   if j*i:
    a=j*nx+i;faces.extend([(a-1-nx,a-1,a),(a-1-nx,a,a-nx)])
 mesh=b.data.meshes.new('Alper');mesh.from_pydata(verts,[],faces)
 ob=b.data.objects.new('Alper',mesh);s.collection.objects.link(ob);mesh.materials.append(snow);mesh.materials.append(rock)
 for f in mesh.polygons:f.material_index=int(abs(f.normal.z)<.53)
spruce=mat('Gran',(.012,.036,.044),.91,0,.5)

# Layered snow-covered spruce fans inspired by GLSL Studies terrain 38.
seed=random.getstate()
for i in range(28):
 rnd(-2.05,.36);rnd(1.25,2.6);rnd(.014,.26)
resume=random.getstate()
random.seed(8)
verts=[];faces=[];indices=[]
def tri(a,b,c,mt):
 faces.append((a,b,c));indices.append(mt)
for i in range(42):
 x=rnd(-1.65,.4);y=rnd(1.48,3.5);z=rnd(.065,.47)
 for j in range(16):
  radius=(.028+j*.009)*rnd(.83,1.2)
  height=z-j*.038
  for k in range(9):
   a=(k+rnd(0,1))*2*m.pi/9
   u,v=m.cos(a),m.sin(a)
   r=radius*rnd(.6,1.16)
   for slab in [0,1]:
    start=len(verts)
    for step in range(6):
     f=step/5
     w=(.015+.18*r)*(.22+m.sin(f*2.99))*rnd(.75,1.28)
     d=r*f*(1. if slab==0 else .89)
     h=height-(.062+r*.24)*f+.022*f**4+.015*slab
     for side in [-1,0,1]:
      verts.append((x+u*d-v*side*w,y+v*d+u*side*w,h+(.016 if not side else 0)+rnd(-.008,.008)))
     n=len(verts)-3
     if step:
      for off in range(2):
       tri(n+off-3,n+off,n+1+off,slab);tri(n+off-3,n+1+off,n+off-2,slab)
mesh=b.data.meshes.new('Snødekte greiner');mesh.from_pydata(verts,[],faces)
ob=b.data.objects.new('Granskog',mesh);s.collection.objects.link(ob);mesh.materials.append(spruce);mesh.materials.append(snow)
mesh.polygons.foreach_set('material_index',indices)
random.setstate(resume)
# Wax, steel thermos and enamel coffee mug
x,y=-.426,.275
for z,r,h,a in [(.125,.049,.25,green),(.015,.05,.021,dark),(.243,.05,.027,brass),(.266,.043,.022,dark),(.30,.048,.058,black),(.277,.049,.005,brass)]:cyl('Termos',(x,y,z),r,h,a,.003)
x,y=-.312,.160
cyl('Turkopp',(x,y,.044),.047,.088,white,.004,top=.051);ring('Hank',(x-.055,y,.045),.028,.005,white,(rad(90),0,0));ring('Kant',(x,y,.088),.051,.003,black);cyl('Kaffe',(x,y,.0885),.048,.001,mat('Svart kaffe',(.018,.005,.002),.74),0)
for i in [-1,1]:bar('Fjellmerke',(x-.014*i,y-.049,.033),(x,y-.051,.051),.0022,red)
for i,a in enumerate([black,red,green]):
 x=.384-.078*(i==2);y=.067-.139*(i==2);z=.0215*(i==1)
 cyl('Skismøring',(x,y,z+.01),.041,.02,a,.0016);ring('Blikk',(x,y,z+.018),.041,.0012,brass)
 text(['KALD','GLID','VOKS'][i],(x,y,z+.0204),.015,white,(0,0,.2))
# Adjustable work lamp
x=.48;y=.34
cyl('Lampefot',(x,y,.015),.093,.03,green,.009)
for i in [-1,1]:bar('Arm',(x+i*.012,y,.02),(.60+i*.012,y,.30),.005,brass);bar('Arm',(.60+i*.012,y,.30),(.36+i*.012,y,.403),.006,brass)
for a,z in [(.48,.03),(.60,.30),(.36,.403)]:cyl('Hengsel',(a,y,z),.018,.047,dark,.002,(rad(90),0,0))
tilt=rad(24)
cyl('Lampeskjerm',(.34,y,.348),.104,.107,green,.003,(0,tilt,0),.041)
cyl('Lys',(.318,y,.298),.10,.006,warm,.001,(0,tilt,0));ring('Gullkant',(.318,y,.298),.104,.003,brass,(0,tilt,0))
light('Arbeidslys',(.297,.314,.255),6,(1,.49,.17),.069,(.13,-.07,0))
# Shelves and vintage skis
for z in [.09,.43]:
 box('Hylle',(.925,.78,z),(.94,.29,.036),oak,.005)
 for i in range(11):
  h=rnd(.085,.2);x=.52+i*.08
  cyl('Smøreboks',(x,.77,z+h/2+.018),.032,h,random.choice([green,red,black,white]),.003)
  cyl('Lokk',(x,.77,z+h+.02),.034,.012,brass,.001)
for i in range(2):
 x=.26+.086*i
 box('Treski',(x,.72,.28),(.078,.032,1.70),pine,.009,(0,rad(6),0))
 for z in [.1,.12,.55,.59,.62]:box('Dekor',(x+(z-.28)*.105,.702,z),(.076,.002,.016),red if z==.55 else white,0,(0,rad(6),0))
 box('Binding',(x,.69,.205),(.066,.06,.14),dark,.007,(0,rad(6),0))
for k in range(290):
 x=rnd(-.74,.74);y=rnd(-.43,.49);length=rnd(.005,.095)
 box('Bruksspor',(x,y,.00008),(length,rnd(.00013,.00053),.00011),random.choice([log,oak,log]),0,(0,0,rnd(-.36,.36)))
last=None
for i in range(36):
 x=-1.25+i*.079;z=.346+.069*m.cos(x*5.2+.65)
 pos=(x,.655,z)
 if last:bar('Ledning',last,pos,.002,dark)
 last=pos
 b.ops.mesh.primitive_uv_sphere_add(segments=12,ring_count=8,radius=.009,location=(x,.655,z-.014));obj(p.object,'Pære',warm)
 if i%3==0:light('Lysslynge',(x,.665,z-.044),.45,(1,.35,.07),.028)
light('Vindu',(-.51,.67,.53),24,(.53,.71,1),.77,(0,0,.1))
light('Taklys',(-.4,-.34,.93),11,(1,.69,.38),.55,(0,0,.07))
light('Glør',(.88,.37,.29),4,(1,.28,.045),.17)
light('Refleks',(.04,-.7,.33),1,(1,.75,.49),.62,(0,0,0))
b.ops.object.camera_add(location=(0,-1.48,.515))
cam=s.camera=p.object
target=Vector((0,0,.125));cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
cam.data.lens=34.7;cam.data.dof.use_dof=True;cam.data.dof.focus_distance=(target-cam.location).length;cam.data.dof.aperture_fstop=1.85
s.render.film_transparent=False

# Keep the studio camera registered for the live toy, button and workshop effects.
p.preferences.filepaths.save_version=0
s.render.filepath=os.getcwd()+'/warm.png'
b.ops.wm.save_as_mainfile(filepath=os.getcwd()+'/Skistua.blend',compress=True)
b.ops.render.render(write_still=True)
for l in b.data.lights:
 if l.name.startswith('Vindu'): l.energy*=1.9
 elif l.name.startswith('Taklys'): l.energy*=.6;l.color=(.64,.82,1)
 elif l.name.startswith('Lysslynge'): l.energy*=.4
 else: l.energy*=.06
warm.node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value=.6
s.view_settings.exposure=.04
s.render.filepath=os.getcwd()+'/cool.png'
b.ops.render.render(write_still=True)
