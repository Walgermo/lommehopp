"""Build the Fjellposten delta wing. Run blender -b -t 2 -P tools/mail-glider.py."""
# After export, run npm run assets -- models to prepare the public GLB.
from pathlib import Path
from math import pi, sin, cos
from collections import defaultdict
import bpy
from mathutils import Vector

# Work in flight space (Y up, -Z forward). The exporter converts Z-up to Y-up.
bpy.ops.wm.read_factory_settings(use_empty=True)
parts = defaultdict(lambda: ([], []))
def panel(material, points):
    verts, faces = parts[material]
    faces.append(list(range(len(verts), len(verts) + len(points))))
    verts.extend((a, -c, b) for a,b,c in points)

def spar(material, a, b, radius, sides=8):
    axis = (Vector(b)-Vector(a)).normalized()
    u = axis.orthogonal().normalized()*radius
    v = axis.cross(u)
    def point(p, i):
        a = i*2*pi/sides
        return Vector(p)+cos(a)*u+sin(a)*v
    for i in range(sides):
        panel(material, [point(a,i),point(a,i+1),point(b,i+1),point(b,i)])

# Each curved cloth panel spans one batten bay. Red and gold postal livery,
# indigo reinforced tips, piping, and a narrow reflective trailing strip.
for side in (-1,1):
    def sail(u,t):
        front = -2.05 + 2.42*u
        rear = 1.04 + .16*sin(pi*u) - .15*u
        camber = .10*sin(pi*t) + .023*sin(pi*t)*sin(8*pi*u)**2
        return (side*3.19*u, .28*u - .16*u*u + camber + .09*(1-t), front+(rear-front)*t)
    rows = [0,.05,.18,.32,.48,.65,.8,.905,.948,.972,1]
    for i in range(32):
        u0,u1 = i/32,(i+1)/32
        for j,(t0,t1) in enumerate(zip(rows,rows[1:])):
            shade = 'Vermilion'
            if i<2 or i>=30: shade='Midnight'
            elif 19<=i<27: shade='Gold'
            elif i in (18,27): shade='Ivory'
            if j==0: shade='Vermilion'
            if j==8: shade='Ivory'
            if j==9: shade='Midnight'
            face=[sail(u0,t0),sail(u0,t1),sail(u1,t1),sail(u1,t0)]
            panel(shade,face if side==1 else face[::-1])
        spar('Midnight',sail(u0,0),sail(u1,0),.043)
        spar('Midnight',sail(u0,1),sail(u1,1),.016)
    for i in range(1,9):
        for a,b in zip(rows,rows[1:]):
            spar('Binding',sail(i/8,a),sail(i/8,b),.009,5)
    # Sewn wing insignia. Airmail envelope on the upper surface.
    def patch(u,v,h):
        x,y,z=sail(.23+.25*u,.53+.29*v)
        return x,y+h,z
    panel('Ivory',[patch(*p,.032) for p in [(0,0),(0,1),(1,1),(1,0)]])
    for u in (0,1):
        spar('Vermilion',patch(u,0,.049),patch(.5,.61,.049),.025)
    # Aluminium control frame, carbon flying wires, fairings and foot bar.
    foot=(side*.76,-1.45,.13)
    spar('Alloy',(0,-.06,-.08),foot,.034)
    spar('Midnight',foot,(0,-1.45,.13),.045)
    spar('Cable',foot,sail(.8,0),.011)
    spar('Cable',foot,(0,.04,-2),.009)
    spar('Cable',foot,(0,0,1.09),.009)
    spar('Gold',(side*.51,-1.45,.13),foot,.055)
    spar('Alloy',(0,-.04,.09),sail(.82,0),.029)
spar('Midnight',(0,0,-2.03),(0,0,1.27),.046)
spar('Binding',(0,0,.10),(0,-.78,.15),.055)
for name,color in [('Vermilion','e93a20'),('Midnight','102842'),('Gold','ffaf17'),
                   ('Ivory','fff3ca'),('Binding','8c301f'),('Alloy','bacace'),('Cable','263747')]:
    verts,faces = parts[name]
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    mesh.update()
    obj=bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    mat=bpy.data.materials.new(name)
    mat.diffuse_color=tuple((v/255)**2.2 for v in bytes.fromhex(color))+(1,)
    mat.roughness=.42
    mat.metallic=.58 if name=='Alloy' else .04
    mat.use_nodes=True
    surface=mat.node_tree.nodes.get("Principled BSDF")
    surface.inputs['Base Color'].default_value=mat.diffuse_color
    surface.inputs['Roughness'].default_value=mat.roughness
    surface.inputs['Metallic'].default_value=mat.metallic
    mat.use_backface_culling=False
    mesh.materials.append(mat)
    obj.select_set(True)
bpy.context.view_layer.objects.active=obj
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=.00001)
bpy.ops.object.mode_set(mode='OBJECT')
out=Path(__file__).resolve().parents[1]/'public'/'fjellposten'/'glider.glb'
bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB', export_yup=True)
