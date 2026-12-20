"""Blender 5: blender -b --factory-startup -t 2 -P tools/hytta/music.py

Carved Hardanger fiddle, red piano accordion and walnut valve radio for Hytta.
Dimensions in millimetres in game coordinates. Each named part is one fragment.
"""
from math import cos, sin, pi, tau
from pathlib import Path

import bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
out = Path(__file__).resolve().parents[2] / "public/hytta/music.glb"
out.parent.mkdir(parents=True, exist_ok=True)
paint = bpy.data.materials.new("Lacquer")
bsdf = paint.node_tree.nodes.get("Principled BSDF")
bsdf.inputs["Roughness"].default_value = 0.37
ink = paint.node_tree.nodes.new("ShaderNodeVertexColor")
ink.layer_name = "Colour"
paint.node_tree.links.new(ink.outputs["Color"], bsdf.inputs["Base Color"])

BLACK, EBONY, WINE, RED = "160f19", "30212a", "6f1629", "c52536"
COPPER, BRASS, LIGHT, BONE = "a8612f", "efae4b", "ffdc83", "fff1cf"
MINT, JADE, BLUE, SILVER = "9ee1d5", "248984", "163643", "d4e0e5"
WOOD, HONEY, MAPLE, BARK = "843720", "de7026", "ffa743", "481e1c"
parts = {}


def part(name):
    global verts, faces, colors
    verts, faces, colors = parts[name] = ([], [], [])


def loop(points):
    start = len(verts)
    verts.extend(points)
    return list(range(start, len(verts)))


def face(indices, color):
    faces.append(indices)
    colors.append(color)


def bridge(a, b, color, closed=True):
    for i in range(0 if closed else 1, len(a)):
        face((a[i - 1], a[i], b[i], b[i - 1]), color)


def shell(rows, color, sides=None):
    """Extrude successive counterclockwise loops, from back to front."""
    prev = loop(rows[0])
    face(prev[::-1], color)
    for j, row in enumerate(rows[1:]):
        nxt = loop(row)
        bridge(prev, nxt, sides[j] if sides else color)
        prev = nxt
    face(prev, color)


def rounded(w, h, r, n):
    if not r:
        return [(i * w / 2, j * h / 2) for i, j in ((1, 1), (-1, 1), (-1, -1), (1, -1))]
    points = []
    for k, (i, j) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for step in range(n + 1):
            a = (k + step / n) * pi / 2
            points.append((i * (w / 2 - r) + r * cos(a), j * (h / 2 - r) + r * sin(a)))
    return points


def box(x, y, z, w, h, d, color, r=0, bevel=0, n=3):
    path = [(-d / 2, 0), (d / 2, 0)]
    if bevel:
        path = [(-d / 2, bevel), (bevel - d / 2, 0), (d / 2 - bevel, 0), (d / 2, bevel)]
    shell(
        [
            [(x + u, y + v, z + dz) for u, v in rounded(w - 2 * b, h - 2 * b, max(0.1, r - b) if r else 0, n)]
            for dz, b in path
        ],
        color,
    )


def extrude(points, z, d, color):
    shell([[(x, y, k) for x, y in points] for k in (z - d / 2, z + d / 2)], color)


def disc(x, y, z, radius, d, color, n=16, ratio=1):
    shell(
        [
            [(x + radius * cos(tau * i / n), y + radius * ratio * sin(tau * i / n), k) for i in range(n)]
            for k in (z - d / 2, z + d / 2)
        ],
        color,
    )


def rod(a, b, r, color, n=8, end=None):
    a, b = Vector(a), Vector(b)
    axis = (b - a).normalized()
    u = axis.orthogonal().normalized()
    v = axis.cross(u)
    shell(
        [
            [p + size * (u * cos(tau * i / n) + v * sin(tau * i / n)) for i in range(n)]
            for p, size in ((a, r), (b, end if end else r))
        ],
        color,
    )


def stroke(points, z, width, color):
    a, b = [], []
    for i, p in enumerate(points):
        dx, dy = Vector(points[min(i + 1, len(points) - 1)]) - Vector(points[max(i - 1, 0)])
        u, v = Vector((-dy, dx)).normalized() * width / 2
        a.append((p[0] + u, p[1] + v, z))
        b.append((p[0] - u, p[1] - v, z))
    bridge(loop(b), loop(a), color, False)


def diamond(x, y, z, w, h, color):
    face(loop([(x + w / 2, y, z), (x, y + h / 2, z), (x - w / 2, y, z), (x, y - h / 2, z)]), color)


def flower(x, y, z, size, dark, pale, petals=8):
    for i in range(petals):
        a = tau * i / petals
        for scale, col in ((1, dark), (0.71, pale)):
            face(
                loop(
                    [
                        (
                            x + size * (u * cos(a) - v * sin(a)) * scale,
                            y + size * (v * cos(a) + u * sin(a)) * scale,
                            z + (1 - scale) * 1.6,
                        )
                        for u, v in ((0.12, 0), (0.53, -0.18), (1, 0), (0.53, 0.18))
                    ]
                ),
                col,
            )
    disc(x, y, z + 0.7, size * 0.16, 1, BRASS, 8)


def accordion():
    # Folded cloth with protective binding and gilt corners on every pleat.
    for k in range(3):
        part("accordion__folds" + str(k))
        for i in range(5 * k, 5 * k + 5):
            rows = []
            for dx, rise in ((0, 0), (10, 27), (14, 27), (24, 0)):
                rows.append(
                    [
                        (-147 + 24 * i + dx, 245 + y, -9 + z)
                        for y, z in rounded(390 + 2 * rise, 202 + 2 * rise, 14 + rise * 0.27, 3)
                    ]
                )
            shell(rows, WINE, ["8e2030", EBONY, "4d1929"])
            for sign in (-1, 1):
                for j in (-1, 1):
                    y = 245 + sign * 197
                    box(-135 + 24 * i, y, -9 + j * 126, 7, 18, 7, BRASS)
                box(-135 + 24 * i, 245 + sign * 221, -9, 7, 4, 195, COPPER)
            length = abs(7 - i)
            box(-135 + 24 * i, 245, 119, 4, 142 - 18 * length, 2, BRASS)
            for sign in (-1, 1):
                box(-135 + 24 * i, 245 + sign * (103 - 9 * length), 119, 4, 8, 2, BONE)

    for side, x, w in (("treble", -276, 258), ("bass", 309, 192)):
        part("accordion__" + side)
        box(x, 245, -10, w, 490, 307, RED, 30, 13, 5)
        for sign in (-1, 1):
            edge = x + sign * (w / 2 - 21)
            box(edge, 245, -10, 11, 489, 309, WINE, 4, 2)
            box(edge, 245, -10, 5, 490, 312, BRASS, 2, 1)
        for y in (21, 469):
            box(x, y, 143, w - 68, 5, 5, BRASS)
            diamond(x, y, 146, 34, 14, LIGHT)
        if side == "treble":
            box(-214, 245, 144, 70, 399, 8, BRASS, 25, 2)
            box(-214, 245, 148, 62, 390, 7, BLACK, 23, 2)
            for y in range(78, 423, 10):
                box(-214, y, 152, 56, 3, 3, COPPER)
            for y in (109, 177, 245, 313, 381):
                disc(-214, y, 153, 27, 3, WINE)
                flower(-214, y, 155, 25, BRASS, BONE)
        else:
            box(309, 245, 144, 121, 399, 9, BRASS, 23, 2)
            box(309, 245, 148, 112, 389, 7, WINE, 20, 2)
            for col in range(4):
                for i in range(12):
                    x, y = 270 + 26 * col, 78 + 29 * i + col * 5
                    disc(x, y, 152, 11, 4, BLACK, 10)
                    disc(x, y, 159, 8, 12, BONE if (col, i) != (1, 6) else LIGHT, 10)

    for k in range(2):
        part("accordion__keys" + str(k))
        box(-319, 137 + 216 * k, 145, 124, 216, 11, BLACK, 4)
        for i in range(k * 9, k * 9 + 9):
            y = 41 + 24 * i
            box(-318, y, 154, 111, 22, 13, BONE, 3, 2, 1)
            if i % 7 in (0, 1, 3, 4, 5) and i < 17:
                box(-343, y + 12, 162, 68, 12, 9, EBONY, 3, 2, 1)


def radio():
    part("radio__walnut")
    box(0, 197, -12, 630, 354, 281, WOOD, 49, 11, 7)
    box(0, 197, -142, 593, 319, 17, BARK, 38, 4)
    for x in range(-200, 201, 20):
        box(x, 218, -151, 9, 122, 3, BLACK, 4)
    for x in (-247, 247):
        for z in (-100, 85):
            box(x, 14, z, 69, 28, 58, EBONY, 10, 4)
    for z in (-117, 98):
        box(0, 197, z, 631, 355, 8, BARK, 49, 0, 7)
        box(0, 197, z + 2, 632, 356, 3, BRASS, 49, 0, 7)
    for x in (-122, 122):
        box(x, 380, -24, 40, 16, 48, BRASS, 5, 3)
        box(x, 389, -24, 25, 20, 36, BARK, 5, 3)
    box(0, 389, -24, 249, 22, 35, BARK, 9, 4)
    box(0, 398, -24, 201, 3, 22, COPPER)
    part("radio__surround")
    box(0, 197, 125, 605, 329, 19, BRASS, 42, 5, 6)
    box(0, 197, 133, 593, 317, 12, BARK, 37, 4, 6)
    box(0, 197, 137, 566, 291, 10, "e2af6d", 27, 4, 6)
    box(0, 118, 142, 550, 119, 8, "60312a", 20, 3)
    part("radio__speaker")
    box(0, 259, 142, 550, 153, 6, "643b2b", 20, 2)
    for i in range(80):
        box(-260 + 6.55 * i, 259, 145.4, 2, 134, 1, "b58154" if i % 2 else "996545")
    for y in range(197, 327, 19):
        box(0, y, 146, 520, 1.7, 1, "d79e65")
    for x in (-176, 176):
        for y in range(207, 325, 26):
            box(x, y, 149, 177, 9, 9, BARK, 4, 2, 2)
            box(x, y + 2, 154, 170, 3, 2, BRASS)
    for x in (-259, 259):
        for y in (195, 323):
            disc(x, y, 147, 4, 4, LIGHT, 8)

    part("radio__dial")
    for z, size, c in (
        (148, 89, BARK),
        (151, 84, BRASS),
        (154, 77, BLACK),
        (156, 72, BLUE),
        (158, 52, JADE),
        (160, 49, BLUE),
    ):
        disc(0, 253, z, size, 4, c, 48)
    for i in range(-16, 17):
        t = i * pi / 20
        start = 54 if i % 4 == 0 else 61
        stroke(
            [(sin(t) * r, 253 + cos(t) * r) for r in (start, 69)],
            161,
            3 if i % 4 == 0 else 1.6,
            LIGHT if i % 4 == 0 else BONE,
        )
    stroke([(-8, 239), (34, 306)], 163, 4, "ff543b")
    disc(0, 253, 164, 10, 4, BRASS)
    diamond(0, 224, 164, 27, 12, MINT)
    for s in (-1, 1):
        diamond(s * 26, 224, 164, 10, 5, MINT)

    part("radio__switches")
    box(0, 119, 147, 301, 73, 4, BLACK, 9)
    box(0, 140, 149, 291, 24, 3, JADE, 4)
    for i in range(-20, 21):
        box(7 * i, 140, 151, 2, 16 if i % 5 == 0 else 8, 2, LIGHT)
    box(-87, 140, 153, 4, 22, 2, RED)
    for i in range(-4, 5):
        box(31 * i, 102, 154, 28, 31, 19 if i != 1 else 12, BONE if i != -4 else RED, 4, 3, 2)
    for x in (-208, 208):
        for z, size, c in (
            (148, 46, BLACK),
            (151, 42, BRASS),
            (157, 36, EBONY),
            (162, 31, COPPER),
            (165, 25, BONE),
        ):
            disc(x, 117, z, size, 7, c, 28)
        stroke([(x, 128), (x + 9, 139)], 169, 4, BARK)


def fiddle():
    # Trace one half from the end button up, including the two sharp corners.
    edge = [
        (0, 4),
        (25, 5),
        (55, 10),
        (80, 20),
        (101, 35),
        (116, 54),
        (122, 73),
        (122, 95),
        (118, 112),
        (108, 128),
        (96, 141),
        (92, 151),
        (101, 161),
        (84, 159),
        (72, 164),
        (63, 176),
        (59, 188),
        (58, 202),
        (60, 214),
        (65, 225),
        (75, 231),
        (90, 230),
        (82, 240),
        (85, 251),
        (96, 268),
        (102, 286),
        (103, 304),
        (99, 321),
        (90, 338),
        (73, 354),
        (52, 365),
        (32, 371),
        (0, 375),
    ]
    outline = edge + [(-x, y) for x, y in reversed(edge[1:-1])]

    def plate(profile, tint, sides):
        shell([[(s * x, 188 + s * (y - 188), z) for x, y in outline] for z, s in profile], tint, sides)

    part("fiddle__ribs")
    plate(
        [(-49, 0.97), (-46, 1), (-40, 1), (-38, 0.952), (16, 0.952), (17, 0.98)],
        WOOD,
        [HONEY, BARK, BRASS, WOOD, BARK],
    )
    part("fiddle__belly")
    plate(
        [(15, 0.97), (17, 1), (22, 1), (24, 0.977), (26, 0.952), (27, 0.936), (29, 0.9)],
        "ec8e39",
        [BARK, HONEY, MAPLE, BARK, LIGHT, WOOD],
    )
    for sign in (-1, 1):
        for y in (82, 302):
            x = sign * (68 if y == 82 else 54)
            flower(x, y, 30, 30 if y == 82 else 24, BARK, LIGHT)
            for direction in (-1, 1):
                path = [
                    (x + sign * u, y + direction * v)
                    for u, v in (
                        (15, 17),
                        (22, 24),
                        (21, 31),
                        (14, 36),
                        (-6, 39),
                        (-19, 44),
                        (-23, 52),
                        (-20, 58),
                        (-14, 59),
                        (-10, 55),
                        (-13, 51),
                    )
                ]
                stroke(path, 30, 2.6, BARK)
                for j in range(3):
                    u = x + sign * (5 - j * 10)
                    v = y + direction * (47 + j * 3)
                    diamond(u, v, 30, 6, 11, WOOD)
        # Stylised sound holes, with a narrow waist and nicks.
        path = [
            (56, 135),
            (62, 133),
            (67, 136),
            (68, 141),
            (65, 146),
            (49, 152),
            (43, 159),
            (39, 176),
            (37, 197),
            (34, 209),
            (29, 216),
            (22, 218),
            (19, 214),
        ]
        stroke([(sign * x, y) for x, y in path], 30, 5, BLACK)
        diamond(sign * 40, 179, 30, 18, 6, BLACK)
        disc(sign * 56, 138, 30, 6.8, 2, BLACK)
        disc(sign * 23, 212, 30, 5.3, 2, BLACK)
    disc(-44, 39, 40, 47, 16, EBONY, 24, 0.53)
    disc(-44, 39, 49, 42, 4, BLACK, 24, 0.48)
    box(0, 9, 3, 24, 12, 20, EBONY, 5, 3)

    part("fiddle__cradle")
    # Two felt-lined arms carry the lower bouts, leaving the tailpiece exposed.
    for s in (-1, 1):
        box(78 * s, 7, -7, 38, 14, 120, BARK, 5, 3)
        box(78 * s, 14, -7, 26, 7, 102, WINE, 3, 2)
        box(78 * s, 24, 41, 21, 32, 17, BARK, 7, 3)
        disc(78 * s, 29, 50, 5, 3, BRASS, 10)
        rod((78 * s, 9, -56), (0, 285, -56), 9, WOOD)
    rod((-76, 9, -53), (76, 9, -53), 7, BARK)
    box(0, 290, -56, 46, 21, 25, WINE, 8, 4)

    part("fiddle__neck")
    extrude([(-22, 340), (22, 340), (14, 505), (-14, 505)], 15, 43, HONEY)
    extrude([(-28, 234), (28, 234), (15, 508), (-15, 508)], 44, 21, EBONY)
    for s in (-1, 1):
        stroke([(s * 24, 237), (s * 12, 506)], 55, 2.6, BONE)
    for j in range(8):
        y = 250 + j * 33
        diamond(0, y, 55, 32 - j * 2, 29, BONE)
        diamond(0, y, 55.6, 22 - j * 1.5, 21, BLACK)
        diamond(0, y, 56.1, 10 - j * 0.7, 11, MINT)
    box(0, 502, 55, 34, 7, 12, BONE, 2)

    part("fiddle__pegbox")
    extrude([(-16, 492), (16, 492), (23, 623), (-23, 623)], 10, 48, WOOD)
    extrude([(-10, 512), (10, 512), (15, 611), (-15, 611)], 34, 3, BLACK)
    for i in range(8):
        sign = 1 if i % 2 else -1
        y = 514 + i * 13
        rod((-sign * 19, y, 35), (sign * 37, y, 35), 4.5, EBONY)
        rod((sign * 25, y, 35), (sign * 30, y, 35), 7, BRASS)
        disc(sign * 42, y, 35, 10, 13, EBONY, 10, 1.12)
        disc(sign * 42, y, 42, 4, 2, BONE, 8)
    # Crowned carved lion with rounded muzzle and scalloped mane.
    disc(0, 638, 11, 34, 56, BARK, 20, 1.06)
    for sign in (-1, 1):
        disc(sign * 27, 654, 26, 10, 22, HONEY)
        for j in range(3):
            disc(sign * (28 - j * 5), 638 - j * 13, 35, 9, 17, WOOD, 10, 1.3)
    disc(0, 641, 39, 25, 16, HONEY, 20, 1.1)
    for sign in (-1, 1):
        disc(sign * 11, 645, 48, 6, 4, EBONY, 10)
        disc(sign * 10, 647, 51, 2, 2, BONE, 6)
        disc(sign * 7, 631, 49, 10, 9, MAPLE)
    disc(0, 635, 55, 6, 6, BARK, 10, 0.7)
    extrude([(-20, 658), (20, 658), (24, 679), (10, 670), (0, 680), (-10, 670), (-24, 679)], 33, 36, BRASS)
    diamond(0, 666, 52, 10, 12, RED)

    part("fiddle__bridge")
    for sign in (-1, 1):
        box(17 * sign, 179, 36, 11, 9, 17, MAPLE)
        rod((17 * sign, 179, 38), (10 * sign, 179, 62), 5, LIGHT)
    box(0, 179, 63, 51, 7, 14, LIGHT, 3)
    extrude([(-11, 11), (11, 11), (12, 71), (24, 116), (-24, 116), (-12, 71)], 47, 17, EBONY)
    flower(0, 93, 56, 15, BONE, MINT)
    diamond(0, 52, 56, 13, 39, BONE)
    diamond(0, 52, 57, 7, 21, BLACK)
    for i in range(4):
        pos = i - 1.5
        disc(10 * pos, 110, 56, 3, 5, BRASS, 8)
        rod((10 * pos, 110, 57), (12 * pos, 179, 71), 1.15, SILVER, 5)
        rod((12 * pos, 179, 71), (6 * pos, 504, 62), 1.15, SILVER, 5)
        rod((6 * pos, 504, 62), (7 * pos, 514 + 13 * i, 39), 1, SILVER, 5)
        rod((7 * pos, 111, 54), (7 * pos, 235, 34), 0.7, BRASS, 4)
        rod((5 * pos, 504, 58), (7 * pos, 566 + 13 * i, 39), 0.8, BRASS, 4)


def export():
    for kind in ("accordion", "fiddle", "radio"):
        chunks = {k: data for k, data in parts.items() if k.startswith(kind + "__")}
        all_points = [p for points, _, _ in chunks.values() for p in points]
        lo, hi = (Vector(map(f, zip(*all_points))) for f in (min, max))
        center = (lo + hi) / 2
        center.y = lo.y
        count = 0
        for name, (points, indices, tints) in chunks.items():
            mesh = bpy.data.meshes.new(name)
            mesh.from_pydata(
                [
                    ((x - center.x) * 0.001, (center.z - z) * 0.001, (y - center.y) * 0.001)
                    for x, y, z in points
                ],
                [],
                indices,
            )
            assert not mesh.validate(), name
            for p in mesh.polygons:
                p.use_smooth = True
            mesh.set_sharp_from_angle(angle=0.66)
            mesh.materials.append(paint)
            attr = mesh.color_attributes.new(name="Colour", type="BYTE_COLOR", domain="CORNER")
            for poly, hexcolor in zip(mesh.polygons, tints):
                rgba = [v / 255 for v in bytes.fromhex(hexcolor)] + [1]
                for i in poly.loop_indices:
                    attr.data[i].color_srgb = rgba
                count += len(poly.vertices) - 2
            bpy.context.scene.collection.objects.link(bpy.data.objects.new(name, mesh))
        print(kind, hi - lo, count, "triangles in", len(chunks), "chunks")
        assert count < 20000
    bpy.ops.export_scene.gltf(
        filepath=str(out),
        export_format="GLB",
        export_yup=True,
        export_texcoords=False,
        export_animations=False,
        export_vertex_color="ACTIVE",
    )
    print(out, out.stat().st_size, "bytes")
    assert out.stat().st_size < 1_800_000


accordion()
radio()
fiddle()
export()
