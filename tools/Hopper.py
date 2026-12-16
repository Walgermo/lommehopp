# Run from project root with node tools/sculpt.mjs
import bpy,sys,math,os
from mathutils import Vector,Matrix
from pathlib import Path
style=sys.argv[-2]
name={'modern':'Hopper','alpine':'Alpine','vintage':'Vintage','classic':'Classic','retro':'Retro'}[style]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=sys.argv[-1])

# In Blender Z is up, Y points towards ski tip. Build hardware, piping,
# ventilation slits and raised appliqué in the local frame of each casting.
def xyz(p):
    return Vector((p[0], -p[2], p[1]))

def use(obj, group, label, mat):
    obj.name=group+'_'+label
    obj.data.materials.append(bpy.data.materials[mat])
    for face in obj.data.polygons:
        face.use_smooth=True

def pad(group,label,mat,p,r,tilt=0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16 if style=='modern' else 12,ring_count=10 if style=='modern' else 8,location=xyz(p))
    o=bpy.context.object
    o.scale=(r[0],r[2],r[1])
    o.rotation_euler.x=tilt
    use(o,group,label,mat)

def seam(group,label,mat,points,r):
    curve=bpy.data.curves.new(label,'CURVE')
    curve.dimensions='3D'
    curve.bevel_depth=r
    curve.bevel_resolution=2
    curve.use_fill_caps=True
    line=curve.splines.new('POLY')
    line.points.add(len(points)-1)
    for p,co in zip(line.points,points):
        p.co=(*xyz(co),1)
    o=bpy.data.objects.new(label,curve)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active=o
    o.select_set(True)
    bpy.ops.object.convert(target='MESH')
    use(bpy.context.object,group,label,mat)
    bpy.ops.object.select_all(action='DESELECT')

if style=='modern':
    for sign, side in [(-1,'L'),(1,'R')]:
        # Formed helmet vents and a composite ear cup with concentric fastener.
        for i in range(3):
            x=(.066+i*.024)*sign
            y=.164-(abs(x)-.065)*.52
            pad('head','Vent','Navy',(x,y,-.012),(.007,.004,.032))
        for i in range(3):
            pad('head','Air channel','Navy',(.106*sign,.049+i*.018,.132-i*.006),(.016,.005,.016),-.31)
        for x,y,z,r in [(.16,-.064,-.024,.049),(.181,-.064,-.024,.024),(.188,-.064,-.024,.011)]:
            pad('head','Earpiece',['Navy','Steel','Navy'][[.16,.181,.188].index(x)],(x*sign,y,z),(.014,r,r))
        # Tonal panel piping with a narrow white seam along the outside calf.
        for part,path in [('shin',[(.152,.046,0),(.155,.133,-.001),(.162,.208,-.005),(.159,.275,-.02),(.159,.34,-.032)]),
                          ('thigh',[(.159,.365,-.035),(.162,.415,-.033),(.173,.525,-.008),(.173,.627,.007),(.165,.692,.011)])]:
            seam(part+side,'Racing stripe','Navy',[(x*sign,y,z) for x,y,z in path],.009)
            seam(part+side,'Piping','Ivory',[(x*sign,y,z+.013) for x,y,z in path],.004)
        # Glove fingers, palm and contrasting stitched cuff.
        for j in range(4):
            pad('forearm'+side,'Finger','Navy',(.199*sign,.588,.027+j*.025),(.022,.040+j*.003,.015),.14)
        pad('forearm'+side,'Thumb','Navy',(.172*sign,.614,.009),(.023,.042,.021),-.38)
        seam('forearm'+side,'Welt','Ivory',[(.221*sign,.659,.033),(.225*sign,.654,.056),(.22*sign,.656,.089)],.003)
        # Buckles, fasteners and anti-slip strips.
        for y,z in [(.084,-.18),(.122,-.12),(.162,-.047)]:
            pad('boot'+side,'Rail','Navy',(.086*sign,y,z),(.080,.013,.019),-.28)
            pad('boot'+side,'Latch','Steel',(.154*sign,y,z),(.015,.014,.025),-.28)
        pad('boot'+side,'Heel patch','Ivory',(.086*sign,.098,.098),(.033,.009,.008))
        for z in [.158,-.282]:
            pad('ski','Screw','Steel',(.105*sign,.03,z),(.018,.007,.018))
            pad('ski','Socket','Navy',(.105*sign,.037,z),(.006,.002,.006))
        seam('torso','Shoulder seam','Rubber',[(.116*sign,1.252,.065),(.142*sign,1.228,.09),(.165*sign,1.2,.093),(.19*sign,1.156,.068)],.004)
    # Front zipper with working metal pull
    seam('torso','Zipper','Navy',[(0,.782,-.107),(0,.85,-.105),(0,.94,-.118),(0,1.04,-.133),(0,1.13,-.143),(0,1.19,-.138),(0,1.225,-.127),(0,1.263,-.108)],.006)
    pad('torso','Pull','Steel',(0,1.19,-.145),(.011,.025,.007))


if style in ['vintage','alpine']:
    def enamel(name,tint):
        mat=bpy.data.materials.new(name)
        mat.use_nodes=True
        p=next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
        p.inputs['Base Color'].default_value=(*tint,1)
        p.inputs['Roughness'].default_value=.395
    enamel('Laces',(1,.62,.003))
    enamel('Sole',(.68,.006,.007))
    enamel('Smile',(.31,.043,.021))
    enamel('Alabaster',(.9,.922,.976))
    for o in list(bpy.data.objects):
        if o.name.startswith('boot'):
            o.location.z+=.009
            if style=='vintage':
                o.scale.y=1.2
                if o.active_material.name!='Tread':o.active_material=bpy.data.materials['Obsidian']
            else:
                o.scale.z=1.19
                if o.active_material.name!='Tread':o.active_material=bpy.data.materials['Alabaster']
        if o.name.startswith('ski_Steel') and len(o.data.vertices)>60 and len(o.data.vertices)<100:
            o.location.z+=.009
            if style=='vintage':o.scale.y=1.2
        if o.name.startswith(('arm','forearm')):
            if o.active_material.name=='Ivory' or (o.name.startswith('arm') and o.active_material.name=='Navy'):
                bpy.data.objects.remove(o,do_unlink=True)
    pad('head','Bridge','Obsidian',(0,-.032,-.22),(.035,.012,.01))
    pad('head','Nose','Porcelain',(0,-.091,-.213),(.025,.034,.034),-.28)
    seam('head','Mouth','Smile',[(-.035,-.133,-.202),(0,-.14,-.206),(.035,-.133,-.202)],.004)
    for sign,side in [(-1,'L'),(1,'R')]:
        x=.086*sign
        pad('head','Goggle strap','Obsidian',(.174*sign,-.035,-.063),(.011,.018,.085))
        pad('head','Ear cover','Earband' if style=='vintage' else 'Obsidian',(.149*sign,-.078,.009),(.024,.052,.052))
        for j in range(4):
            pad('forearm'+side,'Finger','Navy',(.199*sign,.588,.027+j*.025),(.022,.040+j*.003,.015),.14)
        pad('forearm'+side,'Thumb','Navy',(.172*sign,.614,.009),(.023,.042,.021),-.38)
        if style=='vintage':
            pad('boot'+side,'Red outsole','Sole',(x,.048,-.077),(.088,.016,.211))
            for j in range(3):
                a=-.214+j*.035
                y=.139+j*.012
                for direction in [-1,1]:
                    seam('boot'+side,'Lace','Laces',[(x+direction*.044,y-.012,a),(x,y+.009,a+.017),(x-direction*.044,y-.003,a+.035)],.0075)
            for j in range(3):
                pad('boot'+side,'Rib','Obsidian',(x,.15+j*.023,.077),(.06,.011,.028))
        else:
            pad('boot'+side,'Cuff','Alabaster',(x,.233,-.033),(.083,.073,.091),-.40)
            for y,z in [(.136,-.17),(.202,-.132),(.263,-.106)]:
                pad('boot'+side,'Buckle','Obsidian',(x,y,z),(.080,.009,.02),-.3)
                pad('boot'+side,'Latch','Steel',(.151*sign,y,z+.024),(.015,.014,.023),-.28)
            stripes={'shin':[(.152,.046,0),(.155,.133,-.001),(.162,.208,-.005),(.159,.275,-.02),(.159,.36,-.032)],
                     'thigh':[(.159,.36,-.035),(.162,.415,-.033),(.173,.525,-.008),(.173,.627,.007),(.165,.692,.011)],
                     'arm':[(.268,.902,.03),(.282,1.044,.015),(.278,1.147,.002),(.256,1.19,-.004),(.22,1.214,-.002)],
                     'forearm':[(.228,.678,.058),(.246,.756,.047),(.264,.859,.035),(.268,.905,.031)]}
            for part,path in stripes.items():
                seam(part+side,'Knitted stripe','Alabaster',[(x*sign,y,z) for x,y,z in path],.013)
            seam('torso','Yoke','Alabaster',[(0,1.197,.13),(.101*sign,1.20,.116),(.156*sign,1.205,.087),(.198*sign,1.208,.046),(.214*sign,1.208,.008)],.014)

if style=='classic':
    # Hand-painted ski cap, old woolen suit and plain cotton race number.
    for o in list(bpy.data.objects):
        if o.name.startswith('boot'):
            o.location.z+=.009
            if o.active_material.name!='Tread':o.active_material=bpy.data.materials['Obsidian']
        elif o.name.startswith(('arm','forearm')) and o.active_material.name!='Rubber':
            if len(o.data.vertices)>65:
                o.active_material=bpy.data.materials['Rubber']
            else:
                bpy.data.objects.remove(o,do_unlink=True)
                continue
        if o.name.startswith(('arm','forearm','thigh','shin','torso')):
            sign=(-1 if 'L_' in o.name else 1)
            center=0 if o.name.startswith('torso') else (.205 if o.name.startswith(('arm','forearm')) else .085)*sign
            for v in o.data.vertices:
                v.co.x=center+(v.co.x-center)*.79
                v.co.y*=.85
    pad('head','Nose','Porcelain',(0,-.06,-.208),(.021,.042,.037),-.28)
    pad('head','Mouth','Obsidian',(0,-.128,-.205),(.018,.013,.006),-.28)
    pad('head','Bobble','Rubber',(0,.188,.035),(.046,.044,.043))
    pad('head','Wool','Rubber',(0,.048,.021),(.16,.131,.178),-.16)
    pad('head','Ribbed cap','Rubber',(0,.007,.021),(.17,.035,.193),-.23)
    pad('head','Brim','Rubber',(0,.051,-.136),(.133,.015,.108),-.075)
    for sign in [-1,1]:
        pad('head','Eye','Obsidian',(.052*sign,-.021,-.188),(.014,.018,.011))
        pad('head','Lobe','Porcelain',(.132*sign,-.067,-.008),(.021,.04,.029))
        pad('head','Sideburn','Boot',(.122*sign,-.022,.007),(.022,.049,.065))
        seam('torso','Shoulder strap','Ivory',[(.099*sign,1.1,-.097),(.104*sign,1.19,-.101),(.101*sign,1.23,-.078),(.10*sign,1.256,-.035),(.099*sign,1.266,0),(.097*sign,1.247,.051),(.097*sign,1.199,.091),(.099*sign,1.086,.089)],.012)
    # Tailored front and back bib panels wrapped across the chest.
    for sign in [-1,1]:
        verts=[]
        faces=[]
        for i,(h,w,d,z) in enumerate([(.912,.166,.116,.003),(.94,.166,.118,0),(1.04,.185,.128,-.005),(1.118,.207,.136,-.006)]):
            for j in range(17):
                x=(j-8)*.014
                verts.append(xyz((x,h,z*.85+sign*(d*.85*max(0,1-abs(x/(w*.79))**2.35)**.425+.003))))
                k=len(verts)-1
                if i*j:faces.append([k-18,k-17,k,k-1][::sign])
        mesh=bpy.data.meshes.new('Cotton')
        mesh.from_pydata(verts,[],faces)
        panel=bpy.data.objects.new('Bib',mesh)
        bpy.context.collection.objects.link(panel)
        use(panel,'torso','Bib','Ivory')
    for i in range(2):
        seam('torso','Belt','Ivory',[(.134*math.sin(t),.803+i*.015,.007+.101*math.cos(t)) for t in [2*math.pi*j/40 for j in range(41)]],.012)

if style=='retro':
    pad('head','Peak','Rubber',(0,-.004,-.126),(.138,.027,.101),.10)
    pad('head','Nose','Rubber',(0,-.069,-.167),(.033,.048,.042),-.28)
    pad('head','Chin','Rubber',(0,-.119,-.141),(.068,.041,.038))
    for sign in [-1,1]:
        pad('head','Cap','Rubber',(.126*sign,-.044,.006),(.024,.073,.059))
    for o in list(bpy.data.objects):
        if o.name.startswith('boot'):o.scale.y=1.06
# Organize by joint. Keep each material batch editable in the master.
groups={}
for o in list(bpy.data.objects):
    prefix=o.name.split('_')[0]
    groups.setdefault(prefix,{}).setdefault(o.active_material.name,[]).append(o)
for part,batches in groups.items():
    pivot=bpy.data.objects.new(part,None)
    pivot.empty_display_size=.035
    bpy.context.collection.objects.link(pivot)
    for mat,objects in batches.items():
        bpy.ops.object.select_all(action='DESELECT')
        for o in objects:o.select_set(True)
        o=objects[0]
        bpy.context.view_layer.objects.active=o
        if len(objects)>1:bpy.ops.object.join()
        bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
        # Joining procedural trim into imported geometry initializes the
        # added vertex colors as black. Leave those vertices untinted.
        for attr in o.data.color_attributes:
            for vertex in attr.data:
                if vertex.color[0]==0:vertex.color=(1,1,1,1)
        o.name=part+'_'+mat
        o.parent=pivot
    if part=='head':
        pivot.location=xyz((0,.162,0))+Matrix.Rotation(-.598,3,'X') @ xyz((0,1.433,-.059))
        pivot.rotation_euler.x=-.148
    elif part!='ski' and not part.startswith('boot'):
        pivot.location=xyz((0,.162,0))
        pivot.rotation_euler.x=-.598

# The alpine skier is posed with the same joint lengths as the jumper.
# Each rigid part attaches by a pair of coincident joint anchors.
if style=='alpine':
    def place(part,angle,anchor,target,twist=0):
        o=bpy.data.objects[part]
        rot=Matrix.Rotation(angle,3,'X') @ Matrix.Rotation(twist,3,'Y')
        o.rotation_euler=rot.to_euler()
        o.location=target-rot @ xyz(anchor)
        return lambda p:o.location+rot @ xyz(p)
    for sign,side in [(-1,'L'),(1,'R')]:
        lower=place('shin'+side,-.57,(0,0,0),xyz((0,.162,0)))
        knee=(.085*sign,.362,-.035)
        upper=place('thigh'+side,1.15,knee,lower(knee))
        pelvis=(.082*sign,.693,.011)
        trunk=place('torso',-1.275,pelvis,upper(pelvis))
        shoulder=(.206*sign,1.146,.002)
        arm=place('arm'+side,-.06,shoulder,trunk(shoulder))
        elbow=(.211*sign,.904,.031)
        place('forearm'+side,1.85,elbow,arm(elbow),.36*sign)
        place('head',-.22,(0,0,0),trunk((0,1.445,.027)))

if style=='retro':
    bpy.data.objects['head'].rotation_euler.x=-.358
if style=='classic':
    for part in groups:
        if part=='head':
            bpy.data.objects[part].location=xyz((0,.162,0))+Matrix.Rotation(-.355,3,'X') @ xyz((0,1.433,-.059))
            bpy.data.objects[part].rotation_euler.x=-.11
        elif part!='ski' and not part.startswith('boot'):
            bpy.data.objects[part].rotation_euler.x=-.355
for mat,coat,rough in [('Rubber',.32,.27),('Lacquer',.45,.19),('Aurora',.68,.11),('Boot',.12,.34)]:
    if mat not in bpy.data.materials: continue
    node=next(n for n in bpy.data.materials[mat].node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    node.inputs['Coat Weight'].default_value=coat
    node.inputs['Coat Roughness'].default_value=rough
bpy.ops.object.select_all(action='DESELECT')
bpy.ops.file.pack_all()
bpy.context.preferences.filepaths.save_version=0
bpy.ops.export_scene.gltf(filepath=str(Path('public/'+name.lower()+'.glb').resolve()),export_format='GLB',export_apply=True)
# The exported GLB only contains game geometry. The native file retains
# studio lights, an inspection camera and procedural microstructure.
scene=bpy.context.scene
# Keep rig coordinates in the solver frame, display measurements at toy scale.
scene.unit_settings.system='METRIC';scene.unit_settings.scale_length=.08;scene.unit_settings.length_unit='CENTIMETERS'
scene.world=bpy.data.worlds.new('Alpine daylight')
scene.world.use_nodes=True
bg=scene.world.node_tree.nodes.get('Background')
bg.inputs['Color'].default_value=(.63,.78,1,1)
bg.inputs['Strength'].default_value=.62
look=xyz((0,.42 if style=='alpine' else .71,-.25))
bpy.ops.object.camera_add(location=xyz((3.2,1.89,4.12)))
camera=bpy.context.object
camera.name='Hopper · 3/4'
camera.rotation_euler=(look-camera.location).to_track_quat('-Z','Y').to_euler()
camera.data.lens=59
scene.camera=camera
for label,pos,power,diameter,color in [
    ('Key',(-2.4,3.8,1.3),220,2.3,(1,.84,.71)),
    ('Ice',(3,1.3,2.7),135,2.1,(.69,.81,1)),
    ('Rim',(1.4,2.8,-2.9),290,1.8,(.81,.89,1))]:
    bpy.ops.object.light_add(type='AREA',location=xyz(pos))
    lamp=bpy.context.object
    lamp.name=label
    lamp.data.energy=power
    lamp.data.shape='DISK'
    lamp.data.size=diameter
    lamp.data.color=color
    lamp.rotation_euler=(look-lamp.location).to_track_quat('-Z','Y').to_euler()
for mat,frequency,strength in [('Rubber',320,.2),('Boot',184,.32),('Steel',492,.12)]:
    if mat not in bpy.data.materials: continue
    tree=bpy.data.materials[mat].node_tree
    bsdf=next(n for n in tree.nodes if n.type=='BSDF_PRINCIPLED')
    noise=tree.nodes.new('ShaderNodeTexNoise')
    noise.location=(-750,-430)
    noise.inputs['Scale'].default_value=frequency
    noise.inputs['Detail'].default_value=2
    bump=tree.nodes.new('ShaderNodeBump')
    bump.location=(-445,-430)
    bump.inputs['Distance'].default_value=.00014
    bump.inputs['Strength'].default_value=strength
    tree.links.new(noise.outputs['Fac'],bump.inputs['Height'])
    tree.links.new(bump.outputs['Normal'],bsdf.inputs['Normal'])
scene.render.resolution_x=1600
scene.render.resolution_y=1200
scene.render.engine='CYCLES'
scene.cycles.samples=40
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            v=area.spaces.active
            v.overlay.show_overlays=False
            v.region_3d.view_location=look
            v.region_3d.view_rotation=camera.rotation_euler.to_quaternion()
            v.region_3d.view_distance=3.25
            v.shading.type='MATERIAL'
bpy.ops.object.select_all(action='DESELECT')
bpy.ops.wm.save_as_mainfile(filepath=str(Path('model/'+name+'.blend').resolve()))
