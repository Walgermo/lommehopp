"""Build the three smashable ceramics. From the repository root run
blender --background --factory-startup -t 2 --python tools/hytta/pottery.py
"""
from math import sin, cos, pi, tau, hypot
from pathlib import Path

import bpy
import bmesh
from mathutils import Matrix, Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
out = Path(__file__).resolve().parents[2] / "public/hytta/pottery.glb"
out.parent.mkdir(parents=True, exist_ok=True)

# Blender's vertex colour setter takes linear RGBA.
def pigment(rgb):
    return tuple(((int(rgb[i:i+2], 16) / 255 + .055) / 1.055)**2.4 for i in (0,2,4)) + (1,)

ivory, milk, deep, blue, corn, sky, ruby, red, gilt, sun, clay, shade, wood = range(13)
palette = [pigment(c) for c in (
    "fff7e4", "eff9ff", "102e72", "1551b2", "3987dc", "93dfff",
    "951f34", "d43836", "e29b32", "ffda70", "dfcdb7", "9fbed2", "873c20")]
paint = 16
glaze = bpy.data.materials.new("Glasur")
glaze.use_nodes = True
tree = glaze.node_tree
bsdf = tree.nodes.get("Principled BSDF")
bsdf.inputs["Roughness"].default_value = .23
color = tree.nodes.new("ShaderNodeVertexColor")
color.layer_name = "Col"
tree.links.new(color.outputs[0], bsdf.inputs["Base Color"])


def face(bm, verts, col, smooth=True):
    f = bm.faces.new(tuple(dict.fromkeys(verts)))
    f.material_index = col
    f.smooth = smooth
    return f


def lathe(profile, sides):
    """Walk up the outside and down the inside. Each colour runs to next ring."""
    bm = bmesh.new()
    rings = []
    for r,z,col in profile:
        if r == 0:
            ring = [bm.verts.new((0,0,z))] * sides
        else:
            ring = [bm.verts.new((r*cos(tau*i/sides), r*sin(tau*i/sides), z))
                    for i in range(sides)]
        if rings:
            prev = rings[-1]
            for i in range(sides):
                face(bm, (prev[i-1],prev[i],ring[i],ring[i-1]), profile[len(rings)-1][2])
        rings.append(ring)
    bm.normal_update()
    # Preserve unbroken shading right across shard boundaries.
    norm = bm.verts.layers.float_vector.new("original")
    for v in bm.verts:
        v[norm] = v.normal
    return bm


def split(mesh, origin, normal):
    halves = [mesh.copy(), mesh]
    for i,bm in enumerate(halves):
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:],
                               plane_co=origin, plane_no=normal, dist=1e-6,
                               clear_inner=bool(i), clear_outer=not i)
        # Brushwork is an open surface. Only cap the underlying ceramic.
        edges = [e for e in bm.edges if e.is_boundary and e.link_faces[0].material_index < paint]
        for f in bmesh.ops.holes_fill(bm, edges=edges)["faces"]:
            f.material_index = clay
            f.smooth = False
        bm.normal_update()
    return halves


def finish(name, mesh, transform):
    mesh.transform(transform)
    mesh.normal_update()
    data = bpy.data.meshes.new(name)
    mesh.to_mesh(data)
    mesh.free()
    colors = data.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    norm = data.attributes["original"].data
    rot = transform.to_quaternion()
    custom = []
    for f in data.polygons:
        c = palette[f.material_index % paint]
        for i in f.loop_indices:
            colors.data[i].color = c
            n = norm[data.loops[i].vertex_index].vector
            custom.append((rot @ n).normalized() if f.use_smooth else f.normal.copy())
        f.material_index = 0
    data.normals_split_custom_set(custom)
    data.attributes.remove(data.attributes["original"])
    data.materials.append(glaze)
    bpy.context.collection.objects.link(bpy.data.objects.new(name, data))


class Brush:
    """Raised enamel strokes laid out in a local two-dimensional chart."""
    def __init__(self, bm, surface):
        self.bm = bm
        self.surface = surface
        self.norm = bm.verts.layers.float_vector["original"]

    def vertex(self, x, y, layer):
        pos, normal = self.surface(x,y,layer)
        v = self.bm.verts.new(pos)
        v[self.norm] = normal
        return v

    def dot(self, x, y, r, col, layer=1, n=10):
        ring = [self.vertex(x+r*cos(i*tau/n), y+r*sin(i*tau/n), layer) for i in range(n)]
        center = self.vertex(x,y,layer)
        for i in range(n):
            face(self.bm, (center, ring[i-1],ring[i]), paint+col)

    def sweep(self, col, width, p, a, b, q, layer=1, n=10, tip=.035):
        # Taper each end of a cubic brush stroke. The gradual asymmetry gives
        # the petals their rounded heel and long pointed tip.
        for i in range(n+1):
            t = i/n
            u = 1-t
            x,y = [u**3*h+3*t*u*u*j+3*t*t*u*k+t**3*l for h,j,k,l in zip(p,a,b,q)]
            dx,dy = [u*u*(j-h)+2*t*u*(k-j)+t*t*(l-k) for h,j,k,l in zip(p,a,b,q)]
            w = width * (tip+(1-tip)*sin(pi*t)**.67*(1.35-.7*t)) / hypot(dx,dy)
            pair = (self.vertex(x+dy*w,y-dx*w,layer),self.vertex(x-dy*w,y+dx*w,layer))
            if i:
                face(self.bm, (prev[0],pair[0],pair[1],prev[1]), paint+col)
            prev = pair


def twist(surface, theta):
    return lambda x,y,h: surface(x*cos(theta)-y*sin(theta), y*cos(theta)+x*sin(theta), h)


def rosette(bm, surface, size, count, dark, light, center):
    for i in range(count):
        petal = Brush(bm,twist(surface,i*tau/count))
        r = size
        petal.sweep(dark,r*.23,(0,.13*r),(-.2*r,.56*r),(-.11*r,.8*r),(.11*r,r),2,8)
        petal.sweep(light,r*.09,(-.11*r,.35*r),(-.05*r,.6*r),(.06*r,.6*r),(.08*r,.9*r),3,6)
        petal.dot(.265*r,.73*r,.057*r,light,2,7)
    bud = Brush(bm,surface)
    bud.dot(0,0,r*.305,dark,4,14)
    bud.dot(0,0,r*.225,center,5,14)
    bud.dot(-.025*r,.025*r,r*.089,sun,6)


def plate_art(bm, full):
    def center(x,y,h):
        return (x,y,.084+.0019*h),(0,0,1)

    rosette(bm,center,.26,8,deep if full else ruby,corn if full else red,gilt)
    for i in range(6):
        sprig = Brush(bm,twist(center,i*tau/6))
        stroke = sprig.sweep
        stroke(deep,.021,(-.13,.221),(-.02,.39),(.19,.274),(.137,.448),1,13,.26)
        stroke(blue,.029,(.137,.448),(.106,.544),(-.077,.435),(.077,.397),1,10,.24)
        sprig.dot(.064,.401,.028,corn,2)
        stroke(blue,.05,(-.04,.303),(-.13,.35),(-.201,.375),(-.161,.516),1,10)
        stroke(corn,.015,(-.084,.326),(-.16,.388),(-.145,.429),(-.16,.482),2,6)
        stroke(blue,.032,(-.004,.316),(-.072,.44),(-.053,.496),(.02,.54),2,9)
        stroke(deep,.032,(.01,.327),(.105,.282),(.168,.289),(.205,.366),2,8)
        if full:
            sprig.dot(.065,.527,.018,gilt)
            sprig.dot(.122,.504,.012,blue)
            sprig.dot(-.219,.435,.022,deep)
            sprig.dot(-.176,.295,.018,corn)
            stroke(sky,.013,(.055,.302),(.11,.295),(.139,.292),(.18,.331),3,6)
    # The flared rim is a conical surface on this interval.
    def rim(x,y,h):
        r = hypot(x,y)
        return (x,y,.096+(r-.66)*.4+.003*h),(-.37*x/r,-.37*y/r,.928)
    count = 18 if full else 14
    for i in range(count):
        motif = Brush(bm,twist(rim,tau*i/count))
        motif.sweep(blue,.049,(0,.695),(-.038,.777),(-.005,.85),(.015,.897),1,8)
        motif.sweep(corn,.019,(-.012,.736),(-.017,.79),(-.002,.827),(.009,.868),2,6)
        motif.sweep(deep,.024,(-.013,.734),(-.077,.733),(-.123,.821),(-.112,.875),1,7)
        motif.sweep(deep,.024,(.008,.737),(.07,.73),(.118,.788),(.11,.872),1,7)
        motif.dot(.108,.718,.015,gilt if full else red,n=7)


platter = [
    (0,.028,ivory),(.39,.028,ivory),(.414,0,shade),(.47,0,ivory),(.488,.027,ivory),
    (.64,.043,milk),(.68,.054,milk),(.82,.11,blue),(.86,.126,milk),
    (.96,.164,deep),(.991,.178,blue),(1,.193,gilt),(.993,.211,gilt),(.973,.22,deep),
    (.95,.212,blue),(.93,.204,milk),(.914,.198,blue),(.898,.1912,milk),
    (.68,.104,blue),(.66,.096,milk),(.633,.09,gilt),(.617,.087,milk),
    (.599,.086,deep),(.578,.084,milk),(0,.084,milk)]


def display():
    bm = lathe(platter,64)
    plate_art(bm,True)
    # Break through the painted face, with a few smaller rim splinters.
    left, right = split(bm,(-.16,0,.08),(1,.31,.38))
    pieces = []
    for i,half in enumerate((left,right)):
        bottom, top = split(half,(0,.09-.24*i,.12),(.34-.6*i,1,.13))
        for j,part in enumerate((bottom,top)):
            x,y = 2*i-1,2*j-1
            tip, arc = split(part,(x*.48,y*.35,.14),(x,y*(.44 if i==j else 1),-.29))
            pieces += [tip,arc]
            if i==1 and j==0:
                pieces[-1:] = split(arc,(.67,-.58,.16),(.54,1,.27))
    angle = 1.33
    orient = Matrix.Translation((0,.049,.353)) @ Matrix.Rotation(angle,4,'X') @ Matrix.Scale(.365,4)
    for i, piece in enumerate(pieces):
        finish(f"rosemal__flak{i}",piece,orient)
    # Turned walnut easel. Two runners carry the weight behind the pegs.
    for i,x in enumerate((-.125,.125)):
        post = lathe([(0,0,wood),(.032,0,wood),(.034,.008,wood),(.025,.014,gilt),
                      (.024,.02,wood),(.016,.034,wood),(.013,.073,gilt),(.018,.08,wood),
                      (.018,.09,gilt),(.014,.099,gilt),(0,.104,gilt)],16)
        finish(f"rosemal__peg{i}",post,Matrix.Translation((x,-.122,0)))
        for name, start, end in [
            ("rail", (x,-.121,.02), (x,.134,.02)),
            ("brace", (x,.11,.022), (x,.036,.34)),
        ]:
            axis = Vector(end)-Vector(start)
            z = axis.length
            rod = lathe([(0,0,wood),(.015,0,gilt),(.02,.005,wood),(.02,.02,gilt),
                         (.018,.025,wood),(.015,z-.03,gilt),(.018,z-.023,wood),
                         (.017,z-.006,gilt),(.013,z,wood),(0,z,wood)],16)
            finish(f"rosemal__{name}{i}",rod,Matrix.Translation(start) @
                   axis.to_track_quat('Z','Y').to_matrix().to_4x4())


def stack():
    # A deeper foot ring seats each dish on the flat well below.
    dinner = [*platter[:2],(.414,-.058,shade),(.47,-.058,ivory),*platter[4:]]
    for i in range(6):
        bm = lathe(dinner,48 if i==5 else 32)
        if i==5:
            plate_art(bm,False)
        offset = (.004*sin(i*4),.003*sin(i),(.058+i*.142)*.211)
        orient = Matrix.Translation(offset) @ Matrix.Scale(.211,4)
        pieces = [bm]
        if i%2==1:
            a,b = split(bm,(.2,0,.13),(1,cos(i)*1.5,.42))
            pieces = [a,*split(b,(0,.14,.11),(-.32,1,-.24))]
        for j,piece in enumerate(pieces):
            finish(f"plates__fat{i}_{j}",piece,orient)


def vase():
    outer = [
        (0,.012,ivory),(.083,.012,shade),(.091,0,blue),(.12,0,deep),(.13,.01,blue),
        (.131,.026,gilt),(.12,.034,ivory),(.108,.043,blue),(.101,.062,deep),
        (.105,.081,gilt),(.119,.096,ivory),(.149,.129,blue),(.157,.139,ivory),
        (.168,.153,gilt),(.174,.162,ruby),(.181,.174,red),(.196,.206,red),
        (.209,.251,red),(.215,.301,red),(.213,.347,red),(.202,.39,red),
        (.182,.43,ruby),(.17,.444,gilt),(.159,.455,ivory),(.145,.468,blue),
        (.124,.482,ivory),(.105,.498,gilt),(.095,.51,deep),(.089,.526,blue),
        (.083,.553,blue),(.082,.567,gilt),(.084,.578,ivory),(.089,.595,blue),
        (.099,.606,deep),(.114,.615,gilt),(.117,.624,blue),(.116,.641,gilt),
        (.108,.65,ivory),(.098,.649,ivory),(.093,.639,shade),(.09,.625,shade),
        (.073,.605,shade),(.065,.571,shade),(.067,.531,shade),(.079,.495,shade)]
    inner = [(r-.022,z,shade) for r,z,_ in reversed(outer[10:26])]
    bm = lathe(outer+inner+[(.078,.081,shade),(0,.064,shade)],56)
    for i in range(4):
        def panel(x,y,h):
            a,z = (i-1)*pi/2+x/.205, y+.304
            for (r0,z0,_),(r1,z1,_) in zip(outer,outer[1:]):
                if z0<=z<=z1:
                    k = (r1-r0)/(z1-z0)
                    r = r0+(z-z0)*k+.00094*h
                    return (r*cos(a),r*sin(a),z),(cos(a),sin(a),-k)
            raise ValueError(z)
        rosette(bm,panel,.065,7,ivory,sun,deep)
        for side in (0,pi):
            vine = Brush(bm,twist(panel,side))
            vine.sweep(deep,.012,(-.105,-.035),(-.134,.102),(.027,.046),(.079,.085),1,24,.29)
            vine.sweep(deep,.011,(.079,.085),(.151,.135),(.175,-.002),(.095,.032),1,16,.31)
            vine.dot(.097,.032,.013,sun,2)
            vine.sweep(ivory,.015,(.067,.074),(.028,.103),(.008,.126),(-.047,.111),1)
            vine.sweep(sun,.012,(-.054,.057),(-.085,.09),(-.089,.117),(-.126,.112),1)
            vine.sweep(ivory,.013,(-.105,-.02),(-.144,.004),(-.157,.047),(-.132,.075),1)
            vine.sweep(sun,.012,(-.106,-.029),(-.078,-.032),(-.064,-.009),(-.07,.034),2)
            vine.dot(.043,.116,.007,ivory,n=7)
            vine.dot(-.038,.084,.006,sun,n=7)
            vine.dot(.142,-.019,.006,sun,n=7)

    pieces = []
    for i,bm in enumerate(split(bm,(0,0,.32),(1,.33,-.13))):
        for j,side in enumerate(split(bm,(.02,0,.27),(.36-.3*i,1,.08-.24*i))):
            bottom,top = split(side,(0,0,.28+.055*j),(.24-.6*i,.31,1))
            pieces += [bottom,top]
    for i,part in enumerate(pieces):
        finish(f"vase__porselen{i}",part,Matrix.Identity(4))


display()
stack()
vase()
bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_texcoords=False,
                          export_vertex_color="ACTIVE", export_yup=True)
