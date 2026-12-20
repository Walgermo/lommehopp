"""Build the New Year fireworks crate that stands by the Hytta hearth.
blender --background --factory-startup -t 2 --python tools/hytta/fireworks.py

A slatted pine crate holds a 5 x 4 cake of cardboard tubes. Each tube has a
printed wrap, a dark card plug and a green visco fuse. Contact shadows are
baked into the vertex colours, like the other Hytta kits. The paper label is
drawn at runtime so it follows the game's language.
"""
from math import cos, pi, sin, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
target = Path(__file__).resolve().parents[2] / 'public' / 'hytta' / 'fyrverkeri.glb'
rng = Random(1231)
X, Y, Z = (Vector(v) for v in ((1, 0, 0), (0, 1, 0), (0, 0, 1)))
# Width along X, depth along Y, height along Z. layout.js: 0.58 x 0.44 x 0.42 m.
W, D, H = 0.58, 0.44, 0.27
materials = {}
vertices, colors, faces, smoothing = [], [], [], []


def shade(col, k):
    rgb = bytes.fromhex(col)
    return ''.join(f'{max(0, min(255, round(c * k))):02x}' for c in rgb)


def vertex(pos, col):
    vertices.append(tuple(pos))
    rgb = bytes.fromhex(col)
    # Ambient occlusion: the floor of the crate and the lower tubes sit in
    # the shadow of the slats and the neighbouring tubes.
    p = Vector(pos)
    inside = abs(p.x) < W / 2 - 0.02 and abs(p.y) < D / 2 - 0.02
    occlusion = 1 - (0.55 * max(0, 1 - p.z / 0.3) if inside else 0.22 * max(0, 1 - p.z / 0.05))
    colors.append(tuple(c / 255 * occlusion for c in rgb))
    return len(vertices) - 1


def face(indices, smooth=False):
    faces.append(tuple(indices))
    smoothing.append(smooth)


def bridge(a, b, smooth=True):
    for i in range(len(a)):
        face((a[i - 1], a[i], b[i], b[i - 1]), smooth)


def part(name, finish='wood'):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    attr = mesh.color_attributes.new(name='Color', type='BYTE_COLOR', domain='POINT')
    for c, rgb in zip(attr.data, colors):
        c.color_srgb = (*rgb, 1)
    for poly, smooth in zip(mesh.polygons, smoothing):
        poly.use_smooth = smooth
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if finish not in materials:
        mat = bpy.data.materials.new('fyrverkeri_' + finish)
        if bpy.app.version < (5, 0, 0):
            mat.use_nodes = True
        graph = mat.node_tree
        shader = graph.nodes.get('Principled BSDF')
        color = graph.nodes.new('ShaderNodeVertexColor')
        color.layer_name = 'Color'
        graph.links.new(color.outputs['Color'], shader.inputs['Base Color'])
        shader.inputs['Roughness'].default_value = {'wood': 0.8, 'card': 0.62, 'fuse': 0.5}[finish]
        materials[finish] = mat
    mesh.materials.append(materials[finish])
    vertices.clear()
    colors.clear()
    faces.clear()
    smoothing.clear()


def board(center, size, col, edge=0.004):
    """A box with chamfered edges, so the slats catch a highlight."""
    x, y, z = (s / 2 for s in size)
    c = Vector(center)
    b = min(edge, x * 0.4, y * 0.4, z * 0.4)

    def outline(inset):
        X0, Y0 = x - inset, y - inset
        return [(X0, -Y0 + b), (X0, Y0 - b), (X0 - b, Y0), (-X0 + b, Y0),
                (-X0, Y0 - b), (-X0, -Y0 + b), (-X0 + b, -Y0), (X0 - b, -Y0)]

    rings = [[vertex(c + Vector((px, py, h)), col) for px, py in outline(inset)]
             for h, inset in ((-z, b), (-z + b, 0), (z - b, 0), (z, b))]
    face(list(reversed(rings[0])))
    for lo, hi in zip(rings, rings[1:]):
        bridge(lo, hi, False)
    face(rings[-1])


def slat(center, size, col):
    """A board with a little hand-sawn variation in tone."""
    board(center, size, shade(col, 0.9 + 0.16 * rng.random()))


def nail(center, normal):
    n = Vector(normal)
    u = n.orthogonal().normalized()
    v = n.cross(u)
    head = [vertex(Vector(center) + 0.0015 * n + 0.0042 * (cos(t) * u + sin(t) * v), '3a3633') for t in
            (i * tau / 6 for i in range(6))]
    tip = vertex(Vector(center) + 0.0032 * n, '5c5652')
    for i in range(6):
        face((head[i - 1], head[i], tip), True)


def tube(x, y, height, wrap, band):
    """Open cardboard tube with a printed band, a recessed plug and a rim."""
    n = 14
    r = 0.041
    dirs = [Vector((cos(i * tau / n), sin(i * tau / n), 0)) for i in range(n)]
    base = Vector((x, y, 0.012))
    rows = [
        (0, r, shade(wrap, 0.8)),
        (height * 0.35, r, wrap),
        (height * 0.36, r * 1.003, band),
        (height * 0.55, r * 1.003, band),
        (height * 0.56, r, wrap),
        (height - 0.004, r, shade(wrap, 1.05)),
        (height, r * 0.97, 'd8cdb6'),
    ]
    prev = None
    for h, radius, col in rows:
        ring = [vertex(base + h * Z + radius * d, col) for d in dirs]
        if prev is not None:
            bridge(prev, ring)
        prev = ring
    # Inner wall down to the clay plug.
    inner = [vertex(base + (height - 0.003) * Z + r * 0.86 * d, '9b8a6c') for d in dirs]
    bridge(prev, inner)
    plug = [vertex(base + (height - 0.03) * Z + r * 0.86 * d, '2a221b') for d in dirs]
    bridge(inner, plug)
    face(plug)


def fuse(x, y, height, lean):
    path = []
    for i in range(6):
        t = i / 5
        path.append(Vector((x + 0.012 + lean * 0.05 * t, y + 0.01 * sin(3 * t), 0.012 + height - 0.02 + 0.07 * t - 0.03 * t * t)))
    n = 5
    prev = None
    for i, pt in enumerate(path):
        a = path[max(0, i - 1)]
        b = path[min(len(path) - 1, i + 1)]
        t = (b - a).normalized()
        u = t.orthogonal().normalized()
        v = t.cross(u)
        ring = [vertex(pt + 0.0028 * (cos(tau * j / n) * u + sin(tau * j / n) * v), '2f7a2a' if i < 5 else 'c9c3a4') for j in range(n)]
        if prev is not None:
            bridge(prev, ring)
        else:
            face(list(reversed(ring)))
        prev = ring
    face(prev)


pine, end_grain, post = 'c99a62', 'a97a48', '8f6438'
# Three slats on each side, with a finger gap between them.
for side in (-1, 1):
    for z in (0.046, 0.136, 0.226):
        slat((0, side * (D / 2 - 0.011), z), (W, 0.022, 0.078), pine)
        slat((side * (W / 2 - 0.011), 0, z), (0.022, D - 0.044, 0.078), end_grain)
        for end in (-1, 1):
            nail((end * (W / 2 - 0.03), side * D / 2, z), (0, side, 0))
            nail((side * W / 2, end * (D / 2 - 0.035), z), (side, 0, 0))
    for end in (-1, 1):
        board((side * (W / 2 - 0.016), end * (D / 2 - 0.016), H / 2), (0.032, 0.032, H), post)
board((0, 0, 0.006), (W - 0.004, D - 0.004, 0.012), shade(pine, 0.7))
part('crate', 'wood')

# Rope handles through the short ends.
for side in (-1, 1):
    path = [Vector((side * (W / 2 + 0.004), y, 0.2 - 0.025 * cos(pi * (y + 0.07) / 0.14))) for y in
            (-0.07, -0.05, -0.02, 0.02, 0.05, 0.07)]
    for i in range(len(path)):
        path[i].x += side * 0.018 * sin(pi * i / (len(path) - 1))
    n = 6
    prev = None
    for i, pt in enumerate(path):
        a = path[max(0, i - 1)]
        b = path[min(len(path) - 1, i + 1)]
        t = (b - a).normalized()
        u = t.orthogonal().normalized()
        v = t.cross(u)
        ring = [vertex(pt + 0.0055 * (cos(tau * j / n) * u + sin(tau * j / n) * v), 'b89b6a') for j in range(n)]
        if prev is not None:
            bridge(prev, ring)
        else:
            face(list(reversed(ring)))
        prev = ring
    face(prev)
part('rope', 'fuse')

wraps = [('a51d18', 'f2c230'), ('17306e', 'e9e4d4'), ('c79a1d', 'b0231c'), ('1d5a2a', 'f0d64a'), ('5e1f63', 'f2a63a')]
for i in range(5):
    for j in range(4):
        x = (i - 2) * 0.1
        y = (j - 1.5) * 0.095
        height = 0.33 + 0.07 * rng.random()
        wrap, band = wraps[(i + 2 * j) % len(wraps)]
        tube(x, y, height, wrap, band)
part('tubes', 'card')
for i in range(5):
    for j in range(4):
        if (i + j) % 2 == 0:
            fuse((i - 2) * 0.1, (j - 1.5) * 0.095, 0.36, rng.uniform(-1, 1))
part('fuses', 'fuse')

target.parent.mkdir(parents=True, exist_ok=True)
meshes = [o.data for o in bpy.context.scene.objects]
coords = [v.co for m in meshes for v in m.vertices]
print('fyrverkeri', sum(len(m.polygons) for m in meshes),
      [(round(min(v[k] for v in coords), 3), round(max(v[k] for v in coords), 3)) for k in range(3)])
bpy.ops.export_scene.gltf(
    filepath=str(target),
    export_format='GLB',
    export_vertex_color='ACTIVE',
    export_animations=False,
    export_yup=True,
    export_cameras=False,
)
