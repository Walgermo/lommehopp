"""Lodge furniture for Hytta. blender -b --factory-startup -t 2 -P tools/hytta/lounge.py"""
from math import cos, sin, exp, pi, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Euler, Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
random = Random(1886)
signs = (-1, 1)


def dye(hex_code):
    return tuple(((v / 255 + .055) / 1.055) ** 2.4 for v in bytes.fromhex(hex_code))


def shade(c, k):
    return tuple(min(1, v * k) for v in c)


def blend(a, b):
    return tuple((x + y) / 2 for x, y in zip(a, b))


wool, welt, shadow, thread = map(dye, ("778579", "b6b79f", "48594d", "e8deca"))
umber, oak, heart, split = map(dye, ("543427", "865938", "65412a", "35221b"))
steel, stud, brass = map(dye, ("3f3833", "c2ad92", "ad7c44"))
madder, wine, spruce, ink = map(dye, ("94332d", "60212D", "325450", "273034"))

material = bpy.data.materials.new("Lodge")
material.use_nodes = True
node = material.node_tree.nodes.get("Principled BSDF")
node.inputs["Roughness"].default_value = .84
attr = material.node_tree.nodes.new("ShaderNodeVertexColor")
attr.layer_name = "Pigment"
material.node_tree.links.new(attr.outputs[0], node.inputs["Base Color"])


class Part:
    """One fragment. Coordinates in game axes, with optional local pivot and rotation."""
    def __init__(self, name, center=(0, 0, 0), angles=(0, 0, 0)):
        self.name = name
        self.center, self.rotation = Vector(center), Euler(angles).to_matrix()
        self.points, self.indices, self.faces, self.smooth, self.colors = [], {}, [], [], []

    def index(self, point):
        key = tuple(point)
        if key not in self.indices:
            x, y, z = self.center + self.rotation @ Vector(point)
            self.indices[key] = len(self.points)
            self.points.append((x, -z, y))
        return self.indices[key]

    def face(self, color, *points, smooth=True):
        self.faces.append([self.index(point) for point in points])
        self.smooth.append(smooth)
        self.colors.extend([color] * len(points) if isinstance(color, tuple) else color)

    def bridge(self, low, high, color, smooth=True):
        for i in range(len(low)):
            c = color if isinstance(color, tuple) else [color[0][i-1], color[0][i], color[1][i], color[1][i-1]]
            self.face(c, low[i-1], low[i], high[i], high[i-1], smooth=smooth)

    def cap(self, rings, colors, smooth=False):
        self.face(colors[0], *rings[0][::-1], smooth=smooth)
        for a, b, c in zip(rings, rings[1:], colors):
            self.bridge(a, b, c, smooth)
        self.face(colors[-1], *rings[-1], smooth=smooth)

    def timber(self, center, dims, color, bevel=.007, taper=1):
        x, y, z = center
        w, h, d = (k / 2 for k in dims)
        b = min(bevel, h*.45, w*.45, d*.45)
        rings = []
        for dy, shave, scale in ((-h,b,taper), (-h+b,0,taper), (h-b,0,1), (h,b,1)):
            u, v, k = w*scale-shave, d*scale-shave, b-shave*.48
            rings.append([(x+i, y+dy, z+j) for i, j in (
                (-u,-v+k), (-u,v-k), (-u+k,v), (u-k,v), (u,v-k), (u,-v+k), (u-k,-v), (-u+k,-v))])
        self.cap(rings, (shade(color,.6), shade(color,.91), shade(color,1.12)))

    def button(self, point, normal, radius=.009, color=stud, sides=7):
        n = Vector(normal)
        u = n.orthogonal().normalized()
        v = n.cross(u)
        rings = [[Vector(point) + radius*(n*h + r*(u*cos(i*tau/sides) + v*sin(i*tau/sides)))
                  for i in range(sides)] for h, r in ((-.26,1),(.33,.76))]
        self.bridge(*rings, shade(color,.6))
        for i in range(sides):
            self.face(color, rings[1][i-1], rings[1][i], Vector(point) + radius*.59*n)

    def finish(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.points, [], self.faces)
        pigment = mesh.color_attributes.new(name="Pigment", type="BYTE_COLOR", domain="CORNER")
        assert len(pigment.data) == len(self.colors)
        for entry, color in zip(pigment.data, self.colors):
            entry.color = (*color, 1)
        for poly, smooth in zip(mesh.polygons, self.smooth):
            poly.use_smooth = smooth
        mesh.materials.append(material)
        mesh.update()
        assert not mesh.validate(verbose=True), self.name
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)


def perimeter(w, h, r, nx, ny):
    """Rounded corners with extra samples over the long edges for rumpled seams."""
    for a in (1,-1):
        for i in range(nx+1):
            yield a*(w-r)*(2*i/nx-1), -a*h
        yield a*(w-r*.293), -a*(h-r*.293)
        for i in range(ny+1):
            yield a*w, a*(h-r)*(2*i/ny-1)
        yield a*(w-r*.293), a*(h-r*.293)


def cushion(part, dims, cloth=wool, soft=1, steps=(11, 5), radius=.06):
    """Closed padded volume. Fold the ticking over a narrow cord at the seam."""
    w, h, depth = (k/2 for k in dims)
    r = min(radius, w*.66, h*.66)
    b = min(depth*.32, r*.65,w*.135,h*.135)
    rim = min(depth,.15)
    phase = random.uniform(0, tau)
    profile = [
        (-.98, b*1.7,.66),(-.87,b*.65,.67),(-.61,b*.15,.72),(0,0,.86),
        (.52,b*.08,.91),(.65,b*.19,.72),(.70,b*.10,1.28),(.75,b*.17,1.19),
        (.78,b*.45,.65),(.85,b*.68,1),(.92,b*1.4,1.03),(.98,b*2.1,1.02),
    ]
    if soft:
        profile.extend([(1,b*2.65,1),(1.04,b*3.48,1.02)])
    # Keep the seam close to the front on long, deep pieces such as the arms.
    for j, (z, inset, light) in enumerate(profile):
        surface = z*rim + (depth-rim)*(1 if z>0 else -1 if z<0 else 0)
        ring, tint = [], []
        for i, (x, y) in enumerate(perimeter(w-inset,h-inset,max(.005,r-inset*.37),*steps)):
            u, v = x/w, y/h
            fold = sin(31*x + y*7 + phase)*cos(y*54 + x*17 + phase)
            tuck = (.39 + .61*sin(i*2.1 + phase)) * exp(-((z-.83)/.20)**2)
            wave = soft*(.005*fold - .009*tuck)
            sag = soft*(.008*sin(u*5+phase) + .005*cos(v*6 + phase))
            ring.append((x+u*wave, y+v*wave+sag, surface+wave+sag*.4))
            tint.append(shade(cloth, light * (1 + wave*11 + .035*fold)))
        if j:
            part.bridge(previous, ring, [prev_colors, tint])
        else:
            part.face(shade(cloth,.64), *ring[::-1])
        previous, prev_colors = ring, tint
    middle = (0, 0, depth*(1+soft*.066))
    for i in range(len(ring)):
        part.face([tint[i-1],tint[i],cloth],ring[i-1],ring[i],middle)
    part.finish()


def pillow(name, center, angles, w, h, palette, phase):
    """Warp and weft follow the same stuffed, tucked cloth on both faces."""
    p = Part("sofa__"+name, center, angles)
    n = len(palette)
    def point(i, j, side):
        u, v = 2*i/n-1, 2*j/n-1
        edge = max(abs(u), abs(v))
        fill = ((1-u*u)*(1-v*v))**.47
        ridge = (.008*sin(v*15 + u*6) + .006*cos(23*u-v*5 + phase))*edge**3
        pinch = .026 * exp(-((u-.18)/.19)**2)*max(v,0)**4
        x = u*(w/2 + v*v*.022) + ridge*.53
        y = v*(h/2 + u*u*.021) + ridge*.63 - pinch
        return x, y, side*(.009 + fill*(.115 + .008*cos(v*3)) + ridge*.5) - pinch*.51
    for s in signs:
        for j in range(n):
            for i in range(n):
                tint = blend(palette[i], palette[j])
                tint = shade(tint, (.76+.3*j/n) * random.uniform(.94,1.04))
                pts = [point(a,b,s) for a,b in ((i,j),(i+1,j),(i+1,j+1),(i,j+1))]
                p.face(tint,*pts[::s])
    path = [(i,0) for i in range(n)] + [(n,i) for i in range(n)] + \
           [(n-i,n) for i in range(n)] + [(0,n-i) for i in range(n)]
    rings = [[point(i,j,s) for i,j in path] for s in signs]
    seam = [(x*1.018, y*1.018, (z+far[2])/2) for (x,y,z), far in zip(rings[0],rings[1])]
    p.bridge(rings[0],seam,shadow)
    p.bridge(seam,rings[1],welt)
    p.finish()


def throw():
    """A folded throw running continuously over the back, seat and down the front."""
    p = Part("sofa__throw")
    # z, y, dye for strip to next row
    lines = [
        (-.54,.51,wine),(-.55,.66,madder),(-.55,.83,madder),(-.53,.872,thread),(-.51,.898,madder),
        (-.46,.918,madder),(-.41,.979,madder),(-.36,1.004,wine),(-.29,1.014,madder),
        (-.21,1.008,madder),(-.16,.985,madder),(-.116,.932,madder),(-.094,.84,madder),
        (-.076,.718,madder),(-.054,.589,madder),(-.036,.53,wine),(.008,.497,madder),
        (.12,.485,madder),(.24,.489,madder),(.34,.492,madder),(.449,.482,madder),
        (.505,.46,madder),(.536,.412,madder),(.544,.36,thread),(.545,.348,wine),
        (.546,.328,madder),(.548,.313,thread),(.55,.274,wine),(.549,.259,thread),
        (.548,.246,madder),(.55,.188,wine),(.549,.174,madder)]
    n = 26
    rows = []
    for j,(z,y,color) in enumerate(lines):
        before, after = lines[max(0,j-1)], lines[min(len(lines)-1,j+1)]
        normal = Vector((0, after[0]-before[0], before[1]-after[1])).normalized()
        row = []
        t = j/len(lines)
        for i in range(n+1):
            u = i/n
            wave = .021*sin(21*u + t*4) + .013*cos(u*46 - t*5) + .006*sin(u*29+t*19)
            x = -.99 + u*.64 + t*.14 + .044*cos(t*9+u)
            drop = .09*(u-.43)*max(0,(t-.67)*3) + .02*sin(u*7+t*5)*(1-normal.y)
            offset = .027 + wave + (.017*normal.z if 10 <= j <= 15 else 0)
            if 6 <= j <= 10:
                offset += .017
            point = Vector((x, y+drop, z)) + normal*offset
            # Hang snugly at both outer edges of the sofa.
            if j < 4:
                point.z = -.543 - wave*.64 + .015*(j/3)**3
            if j >= 22:
                point.z = .542 + wave*.64
            row.append(point)
        underside = [v-normal*.003 for v in row]
        if j:
            for i in range(n):
                tint = lines[j-1][2]
                pts = (prev[i],row[i],row[i+1],prev[i+1])
                p.face(tint,*pts)
                # GlTF back-face culling also applies to thrown pieces.
                p.face(shade(tint,.81),prev_under[i+1],underside[i+1],underside[i],prev_under[i])
        prev_under = underside
        prev = row
        rows.append(row)
    for row in (rows[0],rows[-1]):
        for i in range(n*2):
            a = row[i//2].lerp(row[i//2+1],(i%2+.5)/2)
            b = a + Vector((random.uniform(-.014,.014),random.uniform(-.108,-.067),.011))
            tint = thread if i % 4 else wine
            hairs = [[c+Vector((r*cos(j*tau/3),0,r*sin(j*tau/3))) for j in range(3)]
                     for c,r in ((a,.007),(b,.003))]
            p.bridge(*hairs,tint)
    p.finish()


def base(kind, w, d, h, cloth):
    p = Part(kind+("__rail" if kind=="sofa" else "__frame"), (0,.09+h/2,0), (-pi/2,0,0))
    for i in signs:
        for j in signs:
            x,z = i*(w/2-.087),j*(d/2-.087)
            foot = Part(kind+f"__foot{i}_{j}")
            foot.timber((x,.052,z),(.094,.104,.094),umber,.006,.72)
            foot.timber((x,.021,z),(.077,.014,.077),brass,.002)
            foot.finish()
    if kind == "sofa":
        for i in range(-39,40):
            p.button((.034*i,-d/2+.0015,-.032),(0,-1,0),.009,stud,5)
    cushion(p,(w,d,h),cloth,.1,(9,4),.037)


def sofa():
    base("sofa",2.82,1,.185,shadow)
    cushion(Part("sofa__back",(0,.572,-.431),(0,pi,0)),(2.81,.64,.15),wool,.12,(12,4),.053)
    for s in signs:
        arm = Part(f"sofa__arm{s}",(1.304*s,.534,.059))
        for k in signs:
            for i in range(14):
                arm.button((k*.068,-.219+i*.034,.455),(0,0,1),.009,stud,6)
        for i in range(-1,2):
            arm.button((.034*i,.223,.455),(0,0,1),.009,stud,6)
        cushion(arm,(.233,.539,.90),wool,.09,(3,5),.055)
        cushion(Part(f"sofa__seat{s}",(.599*s,.363,.093),(-pi/2,0,0)),
                (1.216,.834,.192),wool,.74,(10,7),.061)
        cushion(Part(f"sofa__cushion{s}",(.6*s,.707,-.24),(-.176,.013*s,.018*s)),
                (1.222,.579,.287),wool,1.18,(11,5),.081)
    pillow("check",(.887,.688,.039),(-.33,-.55,-.19),.482,.483,
           [ink,spruce,spruce,thread,spruce,ink,ink,brass,ink,spruce]*2, .8)
    pillow("plaid",(.584,.592,.229),(-.57,-.21,.135),.49,.31,
           [wine,madder,thread,madder,madder,ink,wine,brass,wine,ink]*2, 2)
    throw()


def ottoman():
    base("ottoman",.903,.705,.18,heart)
    p = Part("ottoman__seat",(0,.36,0),(-pi/2,0,0))
    # Tufted pad with diagonal pleats radiating from six covered buttons.
    n, m = 42, 32
    buttons = [(x*.258, y*.146) for x in (-1,0,1) for y in signs]
    oatmeal = dye("b6a38d")
    top = []
    for j in range(m+1):
        row, tint = [], []
        for i in range(n+1):
            u,v = 2*i/n-1, 2*j/m-1
            x,y = .431*u*(1-.04*v**10), .33*v*(1-.05*u**10)
            dx,dy = min(abs(x-a) for a,_ in buttons), abs(abs(y)-.146)
            pit = exp(-(dx*dx+dy*dy)*260)
            fold = exp(-((dx-dy*.91)/.012)**2)
            z = .105-.046*pit-.011*fold-.022*(u**10+v**10)
            row.append((x,y,z))
            tint.append(shade(oatmeal, 1-.43*pit-.13*fold))
        if j:
            for i in range(n):
                p.face([old[i],old[i+1],tint[i+1],tint[i]],prev[i],prev[i+1],row[i+1],row[i])
        old,prev = tint,row
        top.append(row)
    for x,y in buttons:
        p.button((x,y,.056),(0,0,1),.016,heart,12)
    for j,(z,cut,light) in enumerate(((-.096,.029,.49),(-.085,.008,.56),(-.061,0,.69),
                                       (.007,0,.9),(.036,.006,.68),(.041,.003,1.24),
                                       (.047,.004,1.17),(.052,.009,.85),(.067,.018,.97),
                                       (.071,.041,1),(.07,.065,.88))):
        ring = [(x,y,z) for x,y in perimeter(.46-cut,.36-cut,.068-cut*.65,12,10)]
        if j:
            p.bridge(last,ring,shade(oatmeal,light))
        else:
            p.face(umber,*ring[::-1])
        last = ring
    # Stitch the panel to the piping without spanning the button depressions.
    edge = top[0][:-1] + [row[-1] for row in top[:-1]] + top[-1][:0:-1] + [row[0] for row in top[:0:-1]]
    def nearest(vertex):
        return min(range(len(ring)),key=lambda i: (vertex[0]-ring[i][0])**2 + (vertex[1]-ring[i][1])**2)

    for j in range(len(edge)):
        a,b = nearest(edge[j-1]), nearest(edge[j])
        lower = [ring[(a+k)%len(ring)] for k in range((b-a)%len(ring)+1)]
        p.face(oatmeal,*lower,edge[j],edge[j-1])
    p.finish()


def board(i):
    p = Part(f"coffeetable__plank{i}",(0,0,(i-1.5)*.205))
    color = shade(oak,(.63,.87,.71,.82)[i])
    p.timber((0,.396,0),(1.5,.086,.202),color,.008)
    # Long irregular rings bow around an eccentric burl in each slab.
    knot = random.uniform(-.42,.42)
    for j in range(28):
        z = (j-13.5)*.0063 + random.uniform(-.0015,.0015)
        start = random.uniform(-.74,.49)
        end = min(.736,start+random.uniform(.23,1.24))
        tint = shade(color,random.choice((.46,.64,.74,1.24,1.43)))
        for k in range(15):
            t = k/14
            x = start + t*(end-start)
            wave = .0018*sin(15*x+i) + .002*sin(4*x+j*.21)
            arc = .03*exp(-((x-knot)/.135)**2)*exp(-abs(z)*23)
            axis = z + wave + (arc if z > 0 else -arc)
            w = (.0026+.0016*sin(19*x+j))*(.12+sin(pi*t))
            pair = ((x,.43925,axis-w),(x,.43925,axis+w))
            if k:
                p.face(tint,prev[0],prev[1],pair[1],pair[0])
            prev = pair
    for level,(a,b,c) in enumerate(((.065,.021,heart),(.054,.016,color),(.041,.013,umber),
                                    (.026,.009,heart),(.018,.006,split))):
        p.face(c,*[(knot+a*cos(j*tau/16)+level*.002,.4395+level*.0001,
                    b*sin(-j*tau/16)+.003*cos(j*tau/8)) for j in range(16)])
    for s in signs:
        p.button((s*.624,.439,0),(0,1,0),.009,steel,9)
        for _ in range(4):
            start = random.uniform(-.085,.085)
            p.face(split,*[(s*.739,.4395,start),(s*.51,.4395,start+.006),(s*.74,.4395,start+.004)][::s],smooth=False)
    p.finish()


def coffee_table():
    for i in range(4):
        board(i)
    # Blackened steel trestles with an inset oak stretcher and bolted ends.
    rail = Part("coffeetable__rail")
    rail.timber((0,.116,0),(1.32,.092,.106),heart)
    rail.finish()
    for s in signs:
        x = .624*s
        p = Part(f"coffeetable__rod{s}")
        for side in signs:
            z = side*.322
            p.timber((x,.178,z),(.067,.298,.052),steel,.004)
            p.timber((x,.293,z+side*.026),(.043,.076,.006),umber,.002)
            for y in (.273,.311):
                p.button((x,y,z+side*.03),(0,0,side),.009,brass,9)
        p.timber((x,.337,0),(.088,.034,.717),steel,.004)
        p.timber((x,.019,0),(.074,.038,.698),steel,.004)
        p.timber((x,.119,0),(.078,.058,.61),steel,.004)
        p.timber((x+s*.039,.119,0),(.008,.09,.086),steel,.003)
        p.button((x+s*.044,.119,0),(s,0,0),.015,brass,8)
        p.finish()


def television():
    # Oiled walnut cabinet, inset sliding doors and blackened steel feet.
    walnut = dye("76412d")
    black, grey = dye("161717"), dye("404449")
    for s in signs:
        shelf = Part(f"television__shelf{s}")
        shelf.timber((0,.385+s*.223,0), (2.96,.048,.66), walnut, .012)
        shelf.finish()
        door = Part(f"television__door{s}")
        door.timber((s*1.45,.385,0),(.048,.404,.633), walnut)
        door.timber((s*.965,.385,.286),(.924,.395,.035), umber)
        door.timber((s*.478,.385,0),(.032,.40,.61), oak)
        for i in range(22):
            door.timber((s*(.531+i*.0415),.385,.31),(.032,.39,.032), shade(oak,.85+.15*cos(i*8)),.005)
        door.timber((s*.555,.385,.327),(.022,.142,.006), brass)
        for z in [-.25,.25]:
            door.timber((s*1.29,.07,z),(.062,.14,.067),steel,.007,.6)
        door.finish()
        stand = Part(f"television__stand{s}")
        stand.timber((s*.985,.676,0),(.048,.1,.065),black)
        stand.timber((s*.985,.646,0),(.077,.025,.43),grey)
        stand.finish()
    stereo = Part("television__receiver")
    stereo.timber((0,.24,.06),(.85,.1,.449),black)
    stereo.timber((0,.319,.016),(.916,.026,.557),walnut)
    stereo.timber((0,.39,.02),(.714,.106,.465),steel)
    for x in (-.31,.31):
        stereo.button((x,.394,.259),(0,0,1),.031,stud,14)
    for i in range(20):
        stereo.timber(((i-9.5)*.023,.394,.255),(.014,.006+.029*cos(i*7)**2,.006),brass,.001)
    stereo.finish()
    screen = Part("television__panel")
    screen.timber((0,1.5,0),(2.76,1.56,.078),black,.016)
    screen.timber((0,1.5,-.053),(2.59,1.4,.043),grey,.015)
    screen.timber((0,.735,.04),(2.728,.014,.008),grey,.002)
    screen.button((1.324,.736,.046),(0,0,1),.005,madder)
    screen.finish()


def standing_lamp():
    def surface(p, rows, segments, pleat=0):
        last = None
        for y, r, color in rows:
            ring = []
            for i in range(segments):
                a = tau*i/segments
                radius = r-(i%2)*pleat
                ring.append((radius*cos(a), y, -radius*sin(a)))
            if last:
                p.bridge(last, ring, color, not pleat)
            last = ring
        p.finish()
    surface(Part("floorlamp__base"), [(0,.205,steel),(.018,.23,steel),
             (.042,.224,brass),(.052,.197,steel),(.064,.057,steel),(.085,.036,brass)],24)
    surface(Part("floorlamp__pole"), [(.074,.032,brass),(.12,.032,brass),(.15,.016,steel),
             (1.58,.016,steel),(1.62,.037,brass),(1.74,.04,brass)],12)
    surface(Part("floorlamp__glow"), [(1.61,.317,oak),(1.624,.325,brass),
             (1.65,.322,dye("d78e51")),(1.88,.252,dye("ffd89e")),(2.099,.197,dye("eba65f")),
             (2.115,.194,brass),(2.13,.191,oak)],72,.016)
    surface(Part("floorlamp__bulb"), [(1.692,.001,thread),(1.713,.09,thread),
             (1.794,.12,thread),(1.86,.072,thread),(1.89,.005,thread)],12)


television()
standing_lamp()
sofa()
ottoman()
coffee_table()
for kind in ("sofa","ottoman","coffeetable"):
    parts = [o.data for o in bpy.context.scene.objects if o.name.startswith(kind+"__")]
    print(kind,len(parts),"parts",sum(len(m.loop_triangles) for m in parts),"triangles")
path = Path(__file__).resolve().parents[2] / "public" / "hytta" / "lounge.glb"
bpy.ops.export_scene.gltf(filepath=str(path),export_format="GLB",export_vertex_color="ACTIVE",export_texcoords=False)
