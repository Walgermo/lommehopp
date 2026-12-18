"""Blender source for the picnic family's winter clothing, in local race units.

build() links twelve independent vertex-painted mesh objects. Work in the
game's Y-up coordinates until the final mesh is assembled. The upper and
lower sleeves start at the shoulder and elbow respectively.
"""
from math import cos, sin, pi, exp, copysign
import bpy
from mathutils import Vector


def vec(x, y, z):
    return Vector((x, y, z))


def tint(rgb, factor):
    return tuple(min(1., max(0., ((rgb >> shift) & 255) * factor / 255))
                 for shift in (16, 8, 0)) + (1.,)


class Garment:
    def __init__(self):
        self.points = []
        self.colors = []
        self.faces = []
        self.flat = set()

    def finish(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([(p.x, -p.z, p.y) for p in self.points], [], self.faces)
        mesh.update()
        for f in mesh.polygons:
            f.use_smooth = f.index not in self.flat
        attr = mesh.color_attributes.new(name='Color', type='BYTE_COLOR', domain='POINT')
        for a, color in zip(attr.data, self.colors):
            a.color_srgb = color
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        return obj

    def loft(self, rows, sides, sample, cap=True, smooth=True):
        start, first = len(self.points), len(self.faces)
        for row in range(rows):
            for j in range(sides):
                p, rgb, light = sample(row, 2 * pi * j / sides)
                self.points.append(p)
                self.colors.append(tint(rgb, light))
                if row:
                    a = start + (row - 1) * sides
                    b = a + (j + 1) % sides
                    self.faces.append((a+j, b, b+sides, a+j+sides))
        if cap:
            self.flat.update((len(self.faces), len(self.faces)+1))
            self.faces.append(tuple(reversed(range(start, start+sides))))
            end = start + (rows - 1) * sides
            self.faces.append(tuple(range(end, end+sides)))
        if not smooth:
            self.flat.update(range(first, len(self.faces)))

    def cord(self, path, radius, rgb, sides=5, width=1.):
        # Transport the profile along the stitch, keeping the tape from twisting.
        frames = []
        ref = vec(0, 0, 1)
        for j, p in enumerate(path):
            d = (path[min(j+1, len(path)-1)] - path[max(0, j-1)]).normalized()
            axis = d.cross(ref)
            if axis.length < .001:
                axis = d.orthogonal()
            axis.normalize()
            ref = axis.cross(d).normalized()
            frames.append((axis * radius * width, ref * radius))

        def point(j, a):
            u, v = frames[j]
            return path[j] + u*sin(a) + v*cos(a), rgb, .86 + .14*cos(a)
        self.loft(len(path), sides, point)

    def block(self, center, size, rgb, turn=0.):
        x, y, z = size
        def point(j, a):
            u = copysign(x/2, sin(a+pi/4))
            w = copysign(z/2, cos(a+pi/4))
            return center + vec(u*cos(turn)+w*sin(turn), (j-.5)*y, w*cos(turn)-u*sin(turn)), rgb, .82+.18*j
        self.loft(2, 4, point, smooth=False)


METAL = 0xc6ccd0
RUBBER = 0x23232b
DARK = 0x17212b


def jacket(name, coat, trim, skin):
    m = Garment()
    kid = name == 'Kid'
    neck = 2.33 if kid else .8
    hip = 2.44 if kid else 1.28
    base = hip - .76
    phase = {'Dad': .21, 'Mum': 1.7, 'Kid': .91}[name]

    # The baffles sag in the lap and climb around the shoulders. Short,
    # diagonal compression creases gather at the sides of the waist.
    rows = [(hip-1.21, 1.57, 1.05, .58), (base-.14, 2.19, 1.5, .71)]
    for k in range(6):
        for u, loft, ao in [(0, -.07, .69), (.13,.045,.94), (.4,.099,1.02),
                            (.71,.09,1.), (.9,.024,.93)]:
            t = (k + u)/6
            h = base + t * (7.41-base)
            waist = exp(-19 * (t-.37)**2)
            w = 2.29 - (.36 if name == 'Mum' else .2)*waist + .06*t
            rows.append((h, w+loft, 1.71+loft-.14*waist, ao))
    rows.extend([(7.42,2.33,1.62,.85), (7.62,2.26,1.6,1),
                 (7.84,1.97,1.49,.9), (8.09,1.49,1.35,.72), (8.18,.85,.95,.6)])

    def sample(i, a):
        h, w, depth, ao = rows[i]
        t = max(0., min(1., (h-base)/(7.42-base)))
        x, z = sin(a), cos(a)
        forward = (.42 if not kid else 1.64)*t**1.27
        ripple = .025*sin(7*a + 3*t) + .017*cos(13*a - 8*t + phase)
        wrinkle = sin(4.75*h + 6*a + phase) * exp(-1.8*(h-3.35)**2) * x*x
        rise = .14*sin(2*a+phase+t*2.7) + .11*x*sin(4*a+3*t) - .15*z*z*(1-t)
        squash = 1 + ripple + .062*wrinkle
        lip = .074 * exp(-110*x*x) if z > 0 else 0
        p = vec(x*w*squash, h+rise, forward+z*depth*squash-lip)
        shadow = .99 - .26*abs(x)**4 - .16*exp(-.45*(h-1.9)**2)
        return p, coat, ao * (shadow + .07*wrinkle + ripple)
    m.loft(len(rows), 30, sample)
    centers = [sample(i, 0)[0] for i in range(1, len(rows)-1)]
    m.cord([p+vec(0,0,.051) for p in centers], .058, trim, 8, 2.24)
    m.cord([p+vec(0,0,.108) for p in centers], .024, DARK, 5, 1.27)
    pull = centers[-4]+vec(0,-.08,.155)
    m.block(pull, (.17,.22,.09), METAL)
    m.cord([pull, pull+vec(.061,-.21,.097), pull+vec(.08,-.54,.122)], .046, 0xf9ae2e, 6, 1.48)

    # Slanted zipped hand warmers, top stops and a contrasting chest welt.
    for sign in (-1,1):
        opening = [sample(i, sign*(1.03-.044*(i-9)))[0]+vec(sign*.037,0,.049)
                   for i in range(9,19)]
        m.cord(opening, .061, trim, 6, 1.8)
        m.cord([p+vec(sign*.032,0,.042) for p in opening], .023, DARK)
        m.block(opening[-1], (.105,.22,.15), METAL)
    chest = [sample(i,.53)[0]+vec(.033,0,.063) for i in range(21,29)]
    m.cord(chest, .047, trim, 6, 1.8)
    m.block(chest[-1], (.12,.19,.11), METAL)
    badge = sample(27,-.49)[0] + vec(-.02,0,.071)
    m.block(badge, (.59,.31,.105), trim,-.42)
    m.cord([badge+vec(-.19,-.071,.025), badge+vec(-.062,.07,.064),
            badge+vec(.049,-.022,.117), badge+vec(.127,.051,.141)], .026, 0xf7ecd6)

    # Collapsed hood behind the neck and fleece facing around the chin.
    def hood(j,a):
        height, rx, rz, ao = [(6.25,.66,.37,.55),(6.61,1.28,.69,.84),
                              (7.23,1.87,1.04,1.),(7.56,1.93,1.14,.89),
                              (7.97,1.82,1.11,1.),(8.34,1.73,.98,.94),
                              (8.36,1.48,.85,.73),(7.78,1.09,.61,.37)][j]
        return vec(rx*sin(a), height+.12*sin(3*a)-.21*cos(a),
                   neck-1.63+rz*cos(a)), coat if j < 6 else trim, ao
    m.loft(8,20,hood)
    def collar(j,a):
        h,r,f = [(7.58,1.31,.66),(7.91,1.49,.83),(8.05,1.42,.68),
                 (8.28,1.41,1.),(8.53,1.29,.94),(8.59,1.11,.86),(8.39,.64,.46)][j]
        return vec(r*sin(a),h+.046*sin(a*6+j)-.24*cos(a),neck+r*cos(a)), trim, f
    m.loft(7,20,collar)
    m.loft(3,16,lambda j,a: (vec(.645*sin(a),8.13+j*.46,neck+.657*cos(a)),skin,[.46,.79,.59][j]))
    return m.finish(name+'Torso')


def sleeve(name, upper, coat, trim):
    m = Garment()
    length = 3.48 if upper else 3.35
    start, end = (1.,.83) if upper else (.864,.639)
    rows = [(-.68,.36,.78),(-.49,.76,.92),(-.21,.95,1)] if upper else [(-.45,.44,.66),(-.27,.86,.85)]
    for k in range(4):
        for u, loft, ao in [(0,-.03,.76),(.14,.036,.94),(.57,.084,1.04),(.86,.043,.97)]:
            t = (k+u)/4
            rows.append((t*(length if upper else length-.35), start+(end-start)*t+loft,ao))
    rows.extend([(length,.83,.79),(length+.31,.68,.87),(length+.47,.39,.74)] if upper else
                [(length-.32,.653,.72),(length-.27,.621,.94),(length-.065,.618,.95),
                 (length,.58,.73),(length+.15,.56,.62)])
    def sample(i,a):
        h,r,ao = rows[i]
        stress = exp(-1.6*(h-(length if upper else 0))**2)
        wrinkle = sin(4*a+6*h)*stress
        r *= 1 + .034*sin(7*a+1.4*h)+.036*wrinkle+.023*cos(3*a-2*h)
        is_cuff = not upper and h >= length-.27
        y = h + (.019 if is_cuff else .061)*sin(2*a+h) + .087*wrinkle
        return vec(r*sin(a),y,r*cos(a)), trim if is_cuff else coat, ao*(.96+.095*wrinkle)
    m.loft(len(rows),16,sample)
    seam = [sample(i,pi/2)[0]+vec(.015,0,0) for i in range(2,len(rows)-2)]
    m.cord(seam,.023,coat,4)
    if not upper:
        m.block(vec(0,length-.16,.602),(.39,.21,.08),DARK)
        m.block(vec(.067,length-.16,.647),(.12,.121,.032),METAL)
    return m.finish(name+('Upper' if upper else 'Lower'))


def boot(m, ankle, tilt, yaw, leather):
    first = len(m.points)
    # Shaped toe box, welt and gusseted leather upper. The heel stays close
    # to the ankle while the vamp comes forward over the ball of the foot.
    rows = [(-.854,.71,2.21,-.86,RUBBER,.74),(-.79,.798,2.32,-.91,RUBBER,.94),
            (-.591,.822,2.33,-.91,RUBBER,.92),(-.546,.824,2.32,-.91,0x816552,.98),
            (-.483,.812,2.31,-.9,0x816552,.8),(-.461,.795,2.31,-.89,RUBBER,.78),
            (-.24,.777,2.31,-.87,RUBBER,.96),(.01,.768,2.23,-.85,leather,1.),
            (.169,.732,2.02,-.85,leather,.93),(.241,.703,1.69,-.85,leather,.86),
            (.38,.69,1.33,-.841,leather,1.),(.67,.7,.98,-.83,leather,.96),
            (1.04,.751,.829,-.84,leather,1.),(1.19,.803,.857,-.88,DARK,.66),
            (1.44,.842,.9,-.89,DARK,.93),(1.54,.731,.769,-.796,DARK,.73)]
    def sample(i,a):
        y,w,front,back,c,f = rows[i]
        z = (front+back)/2 + .5*(front-back)*copysign(abs(cos(a))**.82,cos(a))
        u = copysign(abs(sin(a))**.81,sin(a))
        x = u*w*(1+.05*sin(z*2.1-.58))
        if i in (7,8) and z>1.81:
            c = RUBBER
        return vec(x,y+.097*max(0,z-1.46),z), c, f*(.93+.08*abs(u))
    m.loft(len(rows),16,sample)
    for j in range(7):
        z = -.641 + j*.438
        for sign in (-1,1):
            m.block(vec(sign*.31,-.887,z),(.61,.167,.199),DARK,sign*.283)
    for sign in (-1,1):
        m.cord([sample(i,sign*1.56)[0]+vec(sign*.017,0,0) for i in range(6,14)],.028,0x9c7552)
    # Brass hooks, single continuous crossing on each side of the tongue.
    prev = None
    for y,z in [(.315,1.521),(.452,1.273),(.641,1.063),(.891,.929),(1.094,.85)]:
        hooks = [vec(d*.429,y,z-.14) for d in (-1,1)]
        for p in hooks:
            m.block(p,(.145,.119,.145),0xb88d57)
        if prev:
            for i in range(2):
                p,q = prev[1-i], hooks[i]
                m.cord([p,(p+q)*.5+vec(0,.034,.229+i*.058),q],.043,0xe3ae69,5)
        prev = hooks
    for j in range(first,len(m.points)):
        x,y,z = m.points[j]
        y,z = y*cos(tilt)-z*sin(tilt), z*cos(tilt)+y*sin(tilt)
        p = ankle + vec(x*cos(yaw)+z*sin(yaw),y,z*cos(yaw)-x*sin(yaw))
        p.y = max(.008,p.y)
        m.points[j] = p


def trouser(m, a, b, thigh, color):
    d = b-a
    axis = d.normalized()
    across = vec(1,0,0).cross(axis).normalized()
    out = axis.cross(across)
    start,end = (1.27,1.024) if thigh else (1.021,.805)
    rows = [(-.75,.58,.62),(-.46,.91,.8)]
    for k in range(5):
        for u, r, f in [(0,-.045,.81),(.29,.038,.98),(.76,.063,1.)]:
            t = (k+u)/5
            rows.append((t*d.length,start+(end-start)*t+r,f))
    rows.extend([(d.length,end,.92),(d.length+.37,end*.82,.89),(d.length+.60,end*.55,.81)])
    def sample(j, angle):
        h,r,ao = rows[j]
        u,w = sin(angle),cos(angle)
        crease = sin(4*angle-h*3.41)*.047+cos(7*angle+h*2.47)*.041
        t = h/d.length
        p = a + axis*(h+.088*sin(angle*3-h)) + (across*w+out*u)*r*(1+crease)
        p.y = max(.034,p.y)
        under = .69+.31*min(1,p.y/1.21)
        cover = .98-.24*max(0,1-t*1.52) if thigh else .97
        reinforced = t>.83 if thigh else t<.19 or t>.82
        return p, DARK if reinforced else color, (ao+crease)*under*cover
    m.loft(len(rows),14,sample)
    angle = pi/2 if a.x>0 else -pi/2
    m.cord([sample(j,angle)[0] for j in range(2,len(rows)-2)],.03,DARK,4)


def legs(name):
    m = Garment()
    kid, dad = name=='Kid', name=='Dad'
    hip = 2.44 if kid else 1.28
    pants = 0x303946 if dad else 0x19374f
    for d in (-1,1):
        if kid:
            knee = vec(d*1.45,1.02,3.48)
            ankle = vec(d*1.43,2.29,-1.39)
            tilt = 1.68
        elif dad or d<0:
            knee = vec(d*2.04,3.92 if dad and d<0 else 4.39,3.71)
            ankle = vec(d*1.56,1.22,6.01 if dad and d<0 else 5.44)
            tilt = -.47
        else:
            knee = vec(d*1.47,3.22,4.46)
            ankle = vec(d*1.11,1.26,5.64)
            tilt = -.63
        trouser(m,vec(d*1.06,hip,-.18),knee,True,pants)
        trouser(m,knee,ankle,False,pants)
        boot(m,ankle,tilt,d*(.11 if kid else .23),0x895336 if dad else 0x765043)
    return m.finish(name+'Legs')


def build():
    objects = []
    for name, coat, trim, skin in [('Dad',0x137584,0x162e43,0xe79c74),
                                   ('Mum',0xc22d39,0x672739,0xf5b088),
                                   ('Kid',0xffae25,0x132c46,0xffbf91)]:
        objects.extend([jacket(name,coat,trim,skin), legs(name),
                        sleeve(name,True,coat,trim), sleeve(name,False,coat,trim)])
    return objects
