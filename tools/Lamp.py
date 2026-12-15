"""Blender 5. Physical sizes in metres. The lens looks along +Y (-Z in glTF)."""
import bpy,math,os
from mathutils import Vector
from math import sin,cos,pi
bpy.ops.wm.read_factory_settings(use_empty=True)
S=.08
def mat(name,col,metal=0,rough=.4,glow=0):
 m=bpy.data.materials.new(name);m.use_nodes=True
 p=m.node_tree.nodes.get('Principled BSDF')
 p.inputs['Base Color'].default_value=(*col,1)
 p.inputs['Metallic'].default_value=metal;p.inputs['Roughness'].default_value=rough
 if glow:
  p.inputs['Emission Color'].default_value=(*col,1)
  p.inputs['Emission Strength'].default_value=glow
 return m
rub=mat('EPDM',(.012,.017,.024),0,.66)
case=mat('Anodised alloy',(.073,.093,.125),.84,.25)
rim=mat('Reflector',(.61,.68,.73),.94,.17)
web=mat('Elastic',(.015,.022,.046),0,.78)
edge=mat('Reflective stitch',(.44,.53,.62),.38,.32)
amber=mat('Ochre',(.91,.216,.008),.27,.32)
diode=mat('LED',(1,.91,.72),0,.12,6)
tail=mat('Tail light',(1,.042,.008),.2,.14,2.3)
def finish(m,n,bev=0):
 o=bpy.context.object;o.name=n;o.data.materials.append(m)
 bpy.ops.object.transform_apply(location=False,rotation=True,scale=True)
 if bev:
  mod=o.modifiers.new('Moulded edge','BEVEL');mod.width=bev;mod.segments=3
  mod=o.modifiers.new('Face normals','WEIGHTED_NORMAL')
 return o
def box(n,m,xyz,sz,b=.003):
 bpy.ops.mesh.primitive_cube_add(size=1,location=xyz)
 bpy.context.object.dimensions=sz;return finish(m,n,b)
def ring(n,m,z,w,h,r=.184):
 pts=[];faces=[]
 for i in range(64):
  a=i*2*pi/64
  for off,y in [(0,-1),(1,-1),(1,1),(0,1)]:
   pts.append(((r+off*w)*cos(a),(.197+(r-.171)+off*w)*sin(a),z+y*h*.5))
  for j in range(4):faces.append([4*i+j,4*((i+1)%64)+j,4*((i+1)%64)+(j+1)%4,4*i+(j+1)%4])
 mesh=bpy.data.meshes.new(n);mesh.from_pydata(pts,[],faces);mesh.materials.append(m)
 o=bpy.data.objects.new(n,mesh);bpy.context.collection.objects.link(o)
def tube(n,m,pos,r,d,axis=0):
 bpy.ops.mesh.primitive_cylinder_add(vertices=32,radius=r,depth=d,location=pos,rotation=(pi/2 if axis==0 else 0,pi/2 if axis==1 else 0,0))
 return finish(m,n,.0013)
def bevel(n,m,r,y,t):
 bpy.ops.mesh.primitive_torus_add(major_radius=r,minor_radius=t,major_segments=40,minor_segments=8,location=(0,y,.071),rotation=(pi/2,0,0))
 return finish(m,n)
ring('Woven band',web,.061,.009,.059,.171)
for z in [.039,.083]:ring('Piping',edge,z,.003,.004,.180)
ring('Centre stripe',amber,.059,.003,.008,.180)
box('Forehead pad',rub,(0,.191,.069),(.174,.044,.105),.014)
box('Lamp body',case,(0,.221,.071),(.153,.066,.105),.019)
box('Power',amber,(0,.22,.129),(.057,.033,.014))
for s in [-1,1]:
 tube('Pivot',rub,(.081*s,.214,.071),.031,.02,1)
 tube('Pivot bolt',rim,(.092*s,.214,.071),.016,.005,1)
 for k in range(4):box('Heat sink',case,(.062*s,.244,.042+.019*k),(.028,.034,.009),.002)
tube('Barrel',case,(0,.258,.071),.054,.05)
bevel('Seal',amber,.053,.267,.004)
bevel('Thread',rub,.049,.283,.006)
tube('Polished cup',rim,(0,.283,.071),.045,.008)
bevel('Fresnel',edge,.035,.287,.003)
tube('LED',diode,(0,.289,.071),.030,.005)
bpy.ops.mesh.primitive_uv_sphere_add(segments=28,ring_count=12,radius=1,location=(0,.291,.071))
bpy.context.object.scale=(.042,.009,.042)
glass=mat('Lens',(.85,.93,1),.16,.08)
glass.node_tree.nodes.get('Principled BSDF').inputs['Alpha'].default_value=.24
glass.surface_render_method='DITHERED'
finish(glass,'Convex window')
for j in range(14):
 a=2*pi*j/14
 box('Knurl',case,(.053*cos(a),.275,.071+.053*sin(a)),(.006,.012,.006),.001)
box('Battery',rub,(0,-.205,.066),(.129,.047,.083),.013)
box('Reflector bezel',case,(0,-.229,.066),(.106,.012,.057),.005)
box('Rear marker',tail,(0,-.236,.07),(.08,.005,.016),.002)
for i in range(3):box('Charge LED',amber,(-.013+i*.013,-.237,.05),(.007,.004,.004),.001)
# Consolidate opaque pieces by finish for the runtime, preserve each editable part in the master.
for o in list(bpy.context.scene.objects):
 o.location*=S;o.scale*=S
scene=bpy.context.scene
scene.unit_settings.system='METRIC';scene.unit_settings.length_unit='MILLIMETERS'
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('model/Hodelykt.blend'))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.convert(target='MESH')
bpy.ops.object.join()
bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
bpy.context.object.name='Hodelykt'
bpy.ops.export_scene.gltf(filepath=os.path.abspath('public/lykt.glb'),export_format='GLB',export_yup=True)
# Macro view for the model sheet.
target=Vector((0,0,.0048))
for pos,power,size in [((.042,.035,.066),.15,.035),((-.045,.025,.014),.065,.036),((0,-.049,.043),.2,.04)]:
 bpy.ops.object.light_add(type='AREA',location=pos)
 o=bpy.context.object;o.data.energy=power;o.data.size=size
 o.rotation_euler=(target-o.location).to_track_quat('-Z','Y').to_euler()
bpy.ops.object.camera_add(location=(.051,.081,.042))
camera=bpy.context.object;camera.data.clip_start=.001;camera.data.lens=81
camera.rotation_euler=(target-camera.location).to_track_quat('-Z','Y').to_euler();scene.camera=camera
scene.world=bpy.data.worlds.new('Studio');scene.world.use_nodes=True;scene.world.node_tree.nodes.get('Background').inputs[0].default_value=(.04,.085,.17,1)
scene.render.engine='CYCLES';scene.cycles.samples=12;scene.render.resolution_x=1220;scene.render.resolution_y=840
scene.render.filepath=os.path.abspath('../Hodelykt.png')
bpy.ops.render.render(write_still=True)
