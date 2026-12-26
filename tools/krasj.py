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

# Rolled by hand: round in outline, with shallow dents and pressed-on clumps.
def snowball(p,size,c,seed,dents=1):
    n,rings=32,15
    vs=[]
    for i in range(rings):
        a=pi*((i+.5)/rings-.5)
        for j in range(n):
            t=2*pi*j/n
            x,y,z=cos(a)*cos(t),cos(a)*sin(t),sin(a)
            swell=sin(3.1*x+seed)*cos(2.7*z-1.9*y+seed)
            clump=sin(7.3*x+4.1*z+seed)*sin(6.7*y-3.9*x)*cos(5.9*z+seed)
            k=1+dents*(.018*swell+.022*clump)-.02*dents
            vs.append(Vector(p)+Vector((x*size[0]*k,y*size[1]*k,z*size[2]*k)))
    mesh(vs,solid(n,rings),c,True)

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
snowball((0,0,.524),(.63,.622,.582),snow,3)
snowball((0,0,1.222),(.48,.463,.441),snow,8)
for i in range(3):
    ball((0,-.445+.032*abs(i-1),1.066+i*.175),.052,navy,7)
for side in (-1,1):
    bar((side*.37,0,1.23),(side*.958,0,1.62),.063,.062,dark)
    bar((side*.78,0,1.51),(side*.827,0,1.735),.041,.042,dark)
part='snowman_head'
snowball((0,0,1.835),(.422,.42,.43),snow,5,.35)
# Folded scarf with a contrasting selvedge and loose tassels.
lathe((0,0,1.551),[(-.084,.393,berry),(-.061,.416,red),(-.034,.421,red),
    (-.031,.422,cream),(-.009,.422,cream),(-.006,.421,red),(.064,.415,red),(.083,.39,berry)],16)
box((-.25,-.441,1.34),(.146,.061,.53),red,.019,rot('Y',.19))
for h in (-.196,-.143):
    box((-.25+sin(.19)*h,-.474,1.34+cos(.19)*h),(.148,.01,.026),cream,0,rot('Y',.19))
for i in range(-2,3):
    box((-.307+.029*i,-.447,1.049),(.019,.032,.088-.012*abs(i)),cream if i%2 else berry,0,rot('Y',.19+i*.09))
for a in (-1,1):
    ball((.15*a,-.389,1.94),.05,ink,8)
    ball((.234*a,-.357,1.816),(.061,.03,.04),'ff9682',8)
for i in range(-2,3):
    ball((.073*i,-.392,1.713+.014*i*i),.025,navy,6)
lathe((0,-.391,1.825),[(0,.091,'e85c0c'),(.352,.009,amber)],9,front)
part='snowman_hat'
lathe((0,0,2.145),[(0,.457,ink),(.067,.46,navy),(.068,.338,navy),(.11,.336,red),(.2,.326,red),(.205,.327,navy),(.45,.285,navy),(.475,.265,blue)],14)
ball((.214,-.255,2.295),.071,gold,7)
# Snow caught on the upper brim and the crown.
lathe((0,0,2.61),[(0,.27,frost),(.028,.261,snow),(.044,.207,snow)],14)
for a in (-1,1):
    ball((a*.345,-.155,2.214),(.085,.092,.047),snow,7)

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
# Raised casting ribs, rolled lip and a band of enamel lozenges.
bronze,shine='97461d','ffe999'
lathe((0,0,0),[(.813,1.116,dark),(.827,1.157,bronze),(.858,1.191,shine),
    (.901,1.191,gold),(.93,1.157,brass),(.974,1.1,bronze),(1.05,.978,amber),
    (1.18,.896,shine),(1.23,.865,gold),(1.344,.814,brass),(1.505,.713,amber),
    (1.715,.692,gold),(2.161,.661,shine),(2.396,.642,brass),(2.65,.58,gold),
    (2.915,.34,gold),(2.99,.137,brass)],32)
for h,radius in [(1.211,.918),(2.514,.642)]:
    lathe((0,0,h),[(-.097,radius-.008,bronze),(-.081,radius+.015,shine),
        (-.057,radius,brass),(-.049,radius,ink),(.049,radius,navy),
        (.055,radius,gold),(.072,radius+.015,shine),(.086,radius-.009,brass)],32)
    for i in range(24):
        a=2*pi*i/24
        # Four points projected onto the enamel, no extra material or draw.
        mesh([((radius+.004)*sin(a+u),-(radius+.004)*cos(a+u),h+v)
              for u,v in [(0,-.046),(.076,0),(0,.046),(-.076,0)]],[(0,1,2,3)],cream)
# Pinstriped snowflake badge on the face of the casting.
disc((0,-.698,1.898),.354,.072,bronze,24,front)
disc((0,-.742,1.898),.328,.028,shine,24,front)
disc((0,-.759,1.898),.291,.021,navy,24,front)
for i in range(3):
    box((0,-.778,1.898),(.034,.023,.497),cream,0,rot('Y',pi*i/3))
for i in range(6):
    a=pi*i/3
    for side in (-1,1):
        box((.16*sin(a)+side*.032*cos(a),-.777,1.898+.16*cos(a)-side*.032*sin(a)),
            (.024,.022,.119),cream,0,rot('Y',a+side*.81))
disc((0,-.79,1.898),.063,.018,gold,6,front)
part='bell_hammer'
disc((0,0,.76),.139,.68,brass)
ball((0,0,.529),.267,navy,12)
part='bell_plaque'
# A loose rosette on the front of the crossbeam flies off as the bell rings.
box((0,-.153,3.424),(1.28,.074,.219),brass,.026)
disc((0,-.195,3.424),.312,.088,gold,12,front)
disc((0,-.244,3.424),.263,.035,navy,12,front)
for i in range(4):
    box((0,-.269,3.424),(.043,.019,.454 if i%2==0 else .34),cream,0,rot('Y',pi*i/4))
for side in (-1,1):
    disc((side*.528,-.194,3.424),.052,.035,gold,6,front)

# Sawmill stock. Each marked trunk rolls about its own long axis (+X).
# Wrap the bark and the end grain in the same mesh to keep cut ends in flight.
axle = rot('Y',pi/2)
for i,(piece,y,z,span) in enumerate([('front',-.359,.361,1.85),
                                    ('back',.359,.361,1.74),('top',0,.989,1.78)]):
    part='log_'+piece
    vs,cs=[],[]
    for x in (-span,span):
        for j in range(12):
            a=(j+.18*i)*pi/6
            vs.append((x,y+.352*cos(a),z+.352*sin(a)))
            cs.append([oak,'8b4721',dark,'b06635','8b4721','c58049'][j%6])
    mesh(vs,solid(12,2),cs)
    for side in (-1,1):
        # One stepped end cap rather than a stack of hidden cylinder faces.
        lathe((side*span,y,z),[(0,.309,pine),(.006,.245,pine),(.009,.207,oak),
                               (.012,.17,'ffcf84'),(.024,.075,oak)],10,rot('Y',side*pi/2))
        disc((side*1.17,y,z),.36,.128,red if i<2 else gold,12,axle)
    if i==2:
        # Powder settles on the highest trunk, away from the two paint bands.
        lathe((0,y,z+.292),[(-1.06,.028,frost),(-.89,.198,snow),(.66,.204,snow),
                             (1.02,.032,frost)],8,axle,(.48,1,1))

# Insulated dock box, corner guards, hand grips and a white fish stencil.
part='fish_box'
box((0,0,.435),(1.91,1.46,.82),blue,.046)
for z,c in [(.101,navy),(.725,navy),(.85,cyan)]:
    box((0,0,z),(1.98,1.53,.088),c)
for side in (-1,1):
    for x in (-.865,.865):
        box((x,.749*side,.432),(.112,.075,.842),gold)
    box((side*.954,0,.658),(.071,.45,.119),ink)
    # Screen-printed cod with a forked tail and a dark pupil.
    mark=[(-.448,0),(-.228,-.159),(.035,-.148),(.22,-.028),(.425,-.158),
          (.377,0),(.425,.158),(.22,.028),(.035,.148),(-.228,.159)]
    face=tuple(range(len(mark)))
    mesh([(x,.74*side,.423+z) for x,z in mark],[face if side<0 else face[::-1]],snow)
    disc((-.258,.745*side,.45),.036,.014,navy,8,front)
box((0,0,.881),(1.86,1.415,.092),frost,.022)

# Arctic char. A section loft shades from teal backs to ice-white bellies.
# Face the forked tails uphill so they stay legible above the ice.
def char(y,heading):
    def place(x,w,z):
        return Vector((0,y,1.087)) + heading @ Vector((x,w,z))
    pts,tints=[],[]
    for x,h in [(-.89,.048),(-.595,.161),(-.184,.196),(.172,.151),(.575,.052)]:
        for j,c in enumerate([steel,blue,navy,blue,steel,frost,snow,frost]):
            a=j*pi/4
            pts.append(place(x,h*cos(a),h*sin(a)))
            tints.append(c)
    mesh(pts,solid(8,5),tints,True)
    for s in (-1,1):
        eye=place(-.64,.14*s,.034)
        disc(eye,.055,.035,cream,8,heading @ front)
        disc(eye+heading @ Vector((0,.021*s,0)),.032,.035,ink,8,heading @ front)
        bar(place(.541,0,0),place(.899,0,s*.16),.136,.087,'ff6438')
        bar(place(-.42,s*.106,0),place(-.196,s*.165,-.092),.093,.044,amber)
    bar(place(-.151,0,.151),place(.104,0,.265),.107,.055,'ff6438')

for i,(y,a) in enumerate([(-.434,-.053),(0,pi+.044),(.43,-.078)]):
    part='fish_catch'+str(i)
    char(y,rot('Z',a))

# Grand luggage trolley. Looped brass rails, inset carpet and four casters.
part='cart_frame'
for s in (-1,1):
    for y in (-.48,.48):
        wheel=(s*.65,y,.144)
        disc(wheel,.144,.099,ink,10,axle)
        disc(wheel,.079,.113,steel,8,axle)
    x=.751*s
    for y in (-.465,.465):
        bar((x,y,.32),(x,0,1.34),.072,.072,brass)
    rail=[(x,0,.32),(x,0,1.631),(.703*s,0,1.826),(.563*s,0,1.971),
          (.34*s,0,2.043),(0,0,2.043)]
    for a,b in zip(rail,rail[1:]):
        bar(a,b,.084,.084,gold)
    disc((x,0,.541),.075,.21,brass)
box((0,0,.326),(1.7,1.45,.159),brass,.046)
box((0,0,.403),(1.603,1.362,.061),berry,.02)
ball((0,0,2.138),.107,gold,8)

for i,(z,w,d,h,c,a) in enumerate([(.43,1.287,1.14,.349,red,0),
                                    (.78,1.081,1.062,.381,fir,-.088),
                                    (1.16,.859,.752,.33,amber,.146)]):
    part='cart_case'+str(i)
    r=rot('Z',a)
    def patch(x,y,u,size,tint,bevel=0):
        box(Vector((0,0,z))+r @ Vector((x,y,u)),size,tint,bevel,r)
    patch(0,0,h/2,(w,d,h),c,.063)
    for s in (-1,1):
        patch(s*w*.324,0,h/2,(.083,d+.012,h+.012),cream)
        patch(s*.102,-d*.5-.039,h/2,(.043,.095,.065),brass)
    patch(0,-d*.5-.084,h/2,(.241,.044,.051),dark)

# Knock-out support shared by the café awning and sawmill release.
# The cream chevrons point at the joint between socket and timber.
part='support_foot'
box((0,0,.34),(.68,.68,.68),navy,.062)
box((0,0,.592),(.7,.7,.095),gold,.018)
for x in (-.195,.195):
    disc((x,-.34,.294),.062,.03,steel,6,front)
part='support_beam'
box((0,0,2.156),(.414,.403,2.96),red,.021)
box((0,0,3.623),(.647,.632,.254),dark,.022)
for z in (1.86,2.245,2.63):
    for s in (-1,1):
        bar((0,-.213,z),(.197*s,-.213,z+.137),.081,.034,cream)
for z in (.746,3.395):
    box((0,0,z),(.471,.47,.139),brass)
    disc((0,-.232,z),.044,.024,ink,6,front)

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
