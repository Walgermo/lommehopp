"""Run from project root: blender --background --factory-startup -t 2 -P tools/hytta/winter.py"""
from math import cos, sin, pi, tau, sqrt
from pathlib import Path
import bpy
from mathutils import Vector as V, Matrix

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
surface = bpy.data.materials.new("Vinter")
shader = surface.node_tree.nodes.get("Principled BSDF") if surface.node_tree else None
if shader:
    shader.inputs["Base Color"].default_value = (1, 1, 1, 1)
    shader.inputs["Roughness"].default_value = .52

birch, amber, maple, oak, bark = "ffcf78", "e89437", "c26526", "80371c", "492029"
gold, brass, cream, iron, black = "ffcc52", "c67421", "fff5ca", "7391a1", "182031"
red, ruby, wine, teal, blue = "f1372b", "c41828", "78172a", "0f776d", "143c57"
white = "fbfeff"


def unit(i, n):
    return tau * i / n


def circle(n):
    return [(cos(unit(i, n)), sin(unit(i, n))) for i in range(n)]


def chamfer(w, h, b):
    x, y = w/2, h/2
    return [(-x+b, -y), (x-b, -y), (x, -y+b), (x, y-b),
            (x-b, y), (-x+b, y), (-x, y-b), (-x, -y+b)]


class Part:
    """One breakable piece. Ring sections are counterclockwise along the sweep."""
    def __init__(self, name, offset=(0, 0, 0), tilt=0):
        self.name = name
        self.vertices, self.faces, self.paint = [], [], []
        self.transform = Matrix.Translation(offset) @ Matrix.Rotation(tilt, 4, 'Y')

    def point(self, p):
        self.vertices.append(self.transform @ V(p))
        return len(self.vertices) - 1

    def face(self, indices, color, smooth=False):
        self.faces.append(indices)
        self.paint.append((bytes.fromhex(color), smooth))

    def emit(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.vertices, [], self.faces)
        colors = mesh.color_attributes.new(name="Wool", type='BYTE_COLOR', domain='CORNER')
        for poly, (rgb, smooth) in zip(mesh.polygons, self.paint):
            poly.use_smooth = smooth
            tint = tuple(c/255 for c in rgb) + (1,)
            for loop in poly.loop_indices:
                colors.data[loop].color_srgb = tint
        mesh.materials.append(surface)
        obj = bpy.data.objects.new(self.name, mesh)
        scene.collection.objects.link(obj)

    def loft(self, sections, color, smooth=True, caps=True):
        rings = [[self.point(p) for p in row] for row in sections]
        n = len(rings[0])
        paint = color if callable(color) else lambda i, j: color
        if caps:
            self.face(rings[0][::-1], paint(0, 0))
            self.face(rings[-1], paint(len(rings)-2, 0))
        for i, (a, b) in enumerate(zip(rings, rings[1:])):
            for j in range(n):
                k = (j + 1) % n
                self.face((a[j], a[k], b[k], b[j]), paint(i, j), smooth)

    def lathe(self, pos, profile, color, n=16, **kwargs):
        x, y, z = pos
        self.loft([[(x+r*u, y+r*v, z+h) for u, v in circle(n)]
                   for h, r in profile], color, **kwargs)

    def ball(self, pos, radii, color, n=12, rows=8, ripple=0):
        x, y, z = pos
        a, b, c = radii
        sections = []
        for i in range(rows):
            h = (i+.5)/rows*pi - pi/2
            section = []
            for j, (u, v) in enumerate(circle(n)):
                r = cos(h) * (1+ripple*(sin(6*h+unit(j*4,n))+sin(8*h-unit(j*3,n))))
                section.append((x+a*r*u, y+b*r*v, z+c*sin(h)))
            sections.append(section)
        self.loft(sections, color)

    def sweep(self, path, shape, color, across=(0, 1, 0), **kwargs):
        sections = []
        path = list(map(V, path))
        for i, p in enumerate(path):
            tangent = (path[min(i+1,len(path)-1)] - path[max(i-1,0)]).normalized()
            up = tangent.cross(V(across)).normalized()
            right = up.cross(tangent)
            sections.append([p+u*right+v*up for u,v in shape])
        self.loft(sections, color, **kwargs)

    def cord(self, path, radius, color, across=(0, 1, 0), n=8):
        self.sweep(path, [(u*radius,v*radius) for u,v in circle(n)], color, across)

    def bar(self, start, end, w, h, bevel, color, across=(0, 1, 0)):
        self.sweep([start, end], chamfer(w,h,bevel), color, across, smooth=False)


def skis():
    # Steam-bent hickory pair. The running surface, veneer and paint share a profile.
    for side, tag in [(-1, 'left'), (1, 'right')]:
        offset = (-.29*side, -.028*side, .018)
        tilt = side*.342
        ski = Part('skis__' + tag, offset, tilt)
        stations = [
            (0, .058, 0), (.012, .069, 0), (.06, .070, 0), (.07,.070,0),
            (.106,.070,0), (.116,.070,0), (.136,.070,0), (.46,.062,0),
            (.65,.060,0), (1.14,.063,0), (1.41,.067,0), (1.49,.069,0),
            (1.51,.070,0), (1.54,.070,0), (1.56,.071,0), (1.8,.076,0),
            (1.82,.076,0), (1.85,.077,0), (1.87,.077,0), (1.94,.077,.004),
            (2,.076,.014), (2.07,.071,.040), (2.13,.063,.080),
            (2.18,.046,.132), (2.21,.027,.178), (2.218,.007,.192)]
        sections = []
        for z,w,bend in stations:
            sections.append([(x*w, y-.72*bend, z) for x, y in [
                (-.91,-.02), (-.82,-.02), (-.68,-.02), (-.60,-.02), (.60,-.02),
                (.68,-.02), (.82,-.02), (.91,-.02), (1,-.014), (1,.006),
                (1,.016), (.92,.021), (-.92,.021), (-1,.016), (-1,.006), (-1,-.014)]])
        def veneer(i,j):
            if j >= 7:
                return [amber, maple, birch, oak, bark, oak, birch, maple, amber][j-7]
            if i in (2,4,11,13,15,17):
                return cream
            if i in (3,12,16) or i>=18 or i<2:
                return red if j not in (1,5) else wine
            return [birch,oak,cream,teal if i==14 else amber,cream,oak,birch][j]
        ski.loft(sections, veneer, smooth=False)
        # Compass rose with nested lozenge inlays.
        for z, size, tint in [(1.68,.052,gold),(.315,.047,teal), (1.402,.032,ruby)]:
            for k in range(8):
                t = unit(k,8)
                dx, dz = sin(t)*size, cos(t)*size*1.65
                points = [(0,z), (.5*dx+.22*dz/1.65,z+.5*dz-.22*dx*1.65),
                          (dx,z+dz), (.5*dx-.22*dz/1.65,z+.5*dz+.22*dx*1.65)]
                ski.face([ski.point((x,-.0215,h)) for x,h in points], tint if k%2==0 else cream)
        ski.emit()

        boot = Part('skis__binding_' + tag, offset, tilt)
        boot.transform @= Matrix.Translation((0,0,.193))
        boot.bar((0,-.027,.865), (0,-.027,1.104), .13,.03,.007, bark,(1,0,0))
        boot.bar((0,-.046,.91), (0,-.046,1.064), .124,.02,.006, brass,(1,0,0))
        for z in (.787, 1.116):
            boot.bar((0,-.033,z-.026),(0,-.033,z+.026),.10,.029,.005,black,(1,0,0))
            for x in (-.031,.031):
                boot.ball((x,-.048,z),(.009,.004,.009), gold, 8,4)
        for z, tint in [(.965,oak),(1.027,bark)]:
            arch = [(.071*cos(t),-.04-.096*sin(t),z) for t in [i*pi/12 for i in range(13)]]
            boot.sweep(arch,chamfer(.052,.014,.003),tint,(0,0,1))
            for dz in (-.022,.022):
                boot.cord([(x,y,h+dz) for x,y,h in arch],.003,birch,(0,0,1),6)
        for x in (-.066,.066):
            boot.ball((x,-.065,1),(.011,.023,.023),gold)
        boot.bar((0,-.143,.975),(0,-.143,1.014),.048,.014,.004,gold,(1,0,0))
        boot.emit()

        pole = Part('skis__pole_'+tag, (-side*.424,.075,.001), side*.188)
        pole.lathe((0,0,0), [(0,.005),(.073,.014),(.08,.016),(1.47,.02),(1.49,.026),
                              (1.52,.026),(1.63,.024),(1.67,.031),(1.68,.024)],
                   lambda i,j: [iron,bark,birch,brass,oak,bark,oak,gold][i],12)
        for i in range(5):
            pole.lathe((0,0,1.52+i*.025),[(0,.026),(.006,.027),(.012,.025)],maple,10)
        pole.cord([(side*x,0,h) for x,h in [(0,1.65),(.071,1.672),(.103,1.64),
                  (.107,1.59),(.069,1.494),(.041,1.49),(0,1.585)]],.011,oak)
        pole.cord([(.093*cos(unit(i,22)),.093*sin(unit(i,22)),.144)
                   for i in range(23)],.009,maple,(0,0,1))
        for u,v in circle(8):
            pole.cord([(0,0,.135),(.093*u,.093*v,.144)],.006,bark,(0,0,1),6)
        pole.emit()


def sled():
    # Curled runners are bent as continuous pieces around a tapering scroll.
    for side, tag in [(-1,'near'), (1,'far')]:
        rail = Part('sled__runner_'+tag)
        y = .206*side
        path = [(-.69,y,.077),(-.57,y,.052),(-.46,y,.048),(.178,y,.048)]
        for i in range(31):
            t = i*pi/20
            r = .275-.161*(i/30)**3
            path.append((.377+r*sin(t),y,.323-r*cos(t)))
        rail.sweep(path, chamfer(.058,.081,.009),
                   lambda i,j: [ruby,red,red,red,ruby,wine,wine,wine][j])
        for s in (-1,1):
            rail.cord([(x,yp+s*.029,h) for x,yp,h in path],.005,gold,n=6)
        sole = [(-.688,y,.032),(-.571,y,.009),(-.46,y,.006),(.178,y,.006)]
        for i in range(13):
            t = i*pi/20
            r = .318-.161*(i/30)**3
            sole.append((.377+r*sin(t),y,.323-r*cos(t)))
        rail.sweep(sole,chamfer(.063,.013,.003),iron)
        x, _, z = path[-1]
        rail.ball((x,y,z),(.05,.038,.05),ruby)
        rail.ball((x,y+side*.036,z),(.030,.011,.030),gold)
        rail.emit()

        brace = Part('sled__frame_'+tag)
        for x, skew in [(-.42,-.084),(.195,.084)]:
            brace.bar((x+skew,y,.063),(x,y,.338),.064,.083,.009,red)
            brace.bar((x+skew*.36,y,.239),(x,y,.342),.071,.099,.007,wine)
            for z, shift in [(.062,skew),(.301,-.023)]:
                brace.ball((x+shift,y+side*.033,z),(.018,.012,.018),gold)
        for x, step in [(-.423,.163),(.195,-.163)]:
            brace.sweep([(x+step*t,y,.297-.228*t*t) for t in [i/12 for i in range(13)]],
                        chamfer(.029,.03,.006),brass)
        brace.bar((-.603,y,.321),(.399,y,.321),.065,.071,.008,ruby)
        for x in [-.571,-.236,-.097,.04,.358]:
            brace.ball((x,y+side*.032,.321),(.012,.008,.012),gold,8,4)
        brace.emit()

    cross = Part('sled__rails')
    for x,z in [(-.42,.314),(.195,.314),(.261,.323)]:
        if x==.261:
            cross.cord([(x,-.217,z),(x,.217,z)],.025,amber,(1,0,0),12)
        else:
            cross.bar((x,-.211,z),(x,.211,z),.071,.07,.009,oak,(1,0,0))
    cross.emit()

    for i in range(-2,3):
        seat = Part('sled__slat_'+str(i+2))
        y = .106*i
        sections = []
        for x, w in [(-.616,.065),(-.610,.085),(-.599,.097),(-.55,.097),
                     (-.534,.097),(-.509,.097),(-.495,.097),(.267,.097),
                     (.281,.097),(.306,.097),(.32,.097),(.383,.097),(.399,.091),(.409,.064)]:
            sections.append([(x,y+u,.383+v) for u,v in chamfer(w,.054,.008)])
        tint = [red,amber,birch][abs(i)]
        seat.loft(sections, lambda k,j: (cream if k in [3,5,7,9] else teal if k in [4,8]
                  else tint if j in [3,4,5] else ruby if not i else maple), smooth=False)
        for x in (-.42,.195):
            seat.ball((x,y,.411),(.015,.015,.006),brass,10,5)
        for sign in [-1,1]:
            seat.bar((-.385,y+sign*.036,.41),(.161,y+sign*.036,.41),.004,.003,.001,
                     cream if i==0 else maple)
        seat.emit()

    pull = Part('sled__rope')
    for s in [-1,1]:
        pull.cord([(.354,s*.205,.566),(.457,s*.164,.574),(.561,s*.12,.566),
                   (.636,s*.085,.525),(.673,s*.069,.5)],.015,birch,(0,0,1))
        pull.ball((.363,s*.206,.575),(.031,.035,.031),amber)
    pull.cord([(.673,-.091,.5),(.673,.091,.5)],.024,bark,(1,0,0),12)
    for y in [-.08,.08]:
        pull.cord([(.673,y-.01,.5),(.673,y+.01,.5)],.026,gold,(1,0,0),12)
    pull.emit()


def snowman():
    # Snowballs are softly lobed and shaded at the joins. The lowest one has a flat foot.
    for tag,z,r,n,rows in [('base',.41,.54,32,18), ('chest',.985,.417,28,16),
                           ('head',1.516,.344,28,16)]:
        body = Part('snowman__'+tag)
        shade = ['a8cfe2','bcdcec','cee8f4','deeff9','ecf8ff',white]
        body.ball((0,0,z),(r,r,r*.949),
                  lambda i,j: shade[min(5,i,rows-i if tag!='head' else 5)],n,rows,.013)
        if tag=='base':
            for v in body.vertices:
                v.z = max(0,v.z)
        if tag!='head':
            for dz in ([.068,.263] if tag=='base' else [.016,.192]):
                d = sqrt(r*r-(dz/.949)**2)
                body.ball((0,-d,z+dz),(.051,.035,.05),black,10,6)
                body.ball((-.012,-d-.032,z+dz+.012),(.011,.006,.01),iron,6,4)
        else:
            for s in (-1,1):
                body.ball((s*.119,-.314,1.555+s*.012),(.043,.032,.054),black)
                body.ball((s*.119-.009,-.344,1.573+s*.012),(.013,.007,.014),white,8,5)
                body.ball((s*.203,-.265,1.479),(.046,.031,.026),'ff9183')
            for i in range(-3,4):
                x,dz = i*.047, -.126+i*i*.005
                d = sqrt(r*r-x*x-(dz/.949)**2)
                body.ball((x,-d-.004,z+dz),(.018,.014,.019),black,9,5)
        body.emit()

    carrot = Part('snowman__carrot')
    rings = []
    for d, r in [(.281,.055),(.344,.067),(.39,.052),(.4,.056),(.46,.036),
                 (.47,.037),(.529,.016),(.546,.005)]:
        rings.append([((d-.314)*.47+u*r,-d,1.49+(d-.314)*.12+v*r) for u,v in circle(12)])
    carrot.loft(rings,lambda i,j: ['c55215','ff791c','dc4818','ff8122','eb5c0c',
                                   'ff9222','ffad34'][i])
    carrot.emit()

    # Knitted cuff and a repeating eight-petal rose around the hat.
    hat = Part('snowman__hat', (0,0,1.697), -.14)
    hat.lathe((0,0,0), [(-.067,.295),(-.05,.354),(-.027,.364),(-.006,.365),
                        (.003,.365),(.099,.364),(.11,.364),(.13,.357),(.14,.338),
                        (.146,.324),(.16,.321),(.183,.309),(.199,.298),(.208,.288),
                        (.244,.242),(.27,.186),(.297,.109),(.302,.031)],
              lambda i,j: [wine,ruby,red,cream,blue,cream,red,ruby,wine,
                           red,red,cream,teal,red,ruby,ruby,wine][i],40)
    for i in range(12):
        t = unit(i,12)
        def stitch(a, h):
            return (.369*sin(t+a/.369),-.369*cos(t+a/.369),h+.052)
        for k in range(8):
            dx,dz = circle(8)[k]
            x,z = dx*.044,dz*.044
            hat.face([hat.point(stitch(a,h)) for a,h in [
                (0,0),(.57*x+.212*z,.57*z-.212*x),(x,z),(.57*x-.212*z,.57*z+.212*x)]],cream)
        hat.face([hat.point(stitch(a,h)) for a,h in [
            (.076,0),(.092,-.022),(.108,0),(.092,.022)]],red)
    hat.ball((-.03,0,.332),(.112,.11,.115),white,20,11,.066)
    for i in range(10):
        x,y = circle(10)[i]
        hat.ball((-.03+.087*x,.087*y,.324+.022*cos(i*4)),(.044,.043,.051),white,8,5)
    hat.emit()

    scarf = Part('snowman__scarf',(0,0,1.296),.055)
    scarf.lathe((0,0,0), [(-.09,.28),(-.075,.333),(-.058,.343),(-.044,.344),
                          (-.03,.342),(.036,.341),(.05,.339),(.066,.334),(.08,.305),(.082,.27)],
                lambda i,j: [wine,ruby,red,cream,ruby,cream,red,ruby,wine][i],36)
    # In a long loose knot, with woven stripes and gold fringes at the free end.
    scarf.ball((-.211,-.246,-.007),(.107,.094,.112),red)
    sections = []
    for x,y,z in [(-.201,-.268,-.012),(-.199,-.345,-.131),(-.192,-.405,-.258),
                  (-.225,-.415,-.332),(-.265,-.416,-.387),(-.278,-.415,-.406),
                  (-.302,-.413,-.45),(-.31,-.412,-.466),(-.324,-.413,-.495)]:
        sections.append([(x-u,y+v,z+.32*u) for u,v in chamfer(.146,.047,.011)])
    scarf.loft(sections,lambda i,j: [wine,red,ruby,ruby,cream,blue,cream,ruby][i])
    for i in range(-3,4):
        scarf.cord([(-.324+i*.019,-.412,-.49-i*.006),
                    (-.351+i*.021,-.412,-.551-i*.006+.008*(i%2))],.009,gold)
    scarf.emit()

    for s, tag in [(-1,'left'),(1,'right')]:
        twig = Part('snowman__arm_'+tag)
        h = 1.178+s*.126
        twig.cord([(.304*s,0,1.01),(.492*s,.031,1.107),(.572*s,.028,1.095),(.786*s,0,h)],.036,oak)
        twig.cord([(.493*s,.031,1.102),(.536*s,.026,1.209),(.56*s,.052,1.245)],.018,maple)
        twig.ball((.553*s,.034,1.096),(.048,.044,.045),bark,10,6)
        twig.emit()
        glove = Part('snowman__mitten_'+tag, (.756*s,0,h),s*(1.04 if s==1 else 1.75))
        glove.ball((0,0,.097),(.116,.088,.15),ruby,16,10)
        glove.ball((-.096*s,-.022,.066),(.054,.057,.084),red)
        glove.lathe((0,0,0),[(-.084,.071),(-.075,.098),(-.06,.101),(-.045,.102),
                             (-.033,.104),(-.02,.105),(.001,.106),(.012,.101),(.016,.084)],
                    lambda i,j: [blue,teal,cream,red,cream,teal,blue,blue][i])
        glove.emit()


skis()
sled()
snowman()
for kind in ['skis','sled','snowman']:
    parts = [obj for obj in scene.objects if obj.name.startswith(kind+'__')]
    xyz = [v.co for obj in parts for v in obj.data.vertices]
    base = V([min(v[i] for v in xyz) for i in range(3)])
    size = V([max(v[i] for v in xyz) for i in range(3)]) - base
    center = base + V((size.x/2,size.y/2,0))
    for obj in parts:
        obj.data.transform(Matrix.Translation(-center))
    count = sum(len(obj.data.loop_triangles) for obj in parts)
    print(kind, size, len(parts), 'parts', count, 'triangles')

output = Path(__file__).resolve().parents[2] / 'public/hytta/winter.glb'
bpy.ops.export_scene.gltf(filepath=str(output), export_format='GLB', export_texcoords=False,
                          export_vertex_color='ACTIVE', export_animations=False)
