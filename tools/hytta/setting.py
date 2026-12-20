"""Blender 5.3 · blender -b --factory-startup -t 2 -P tools/hytta/setting.py

A Christmas place setting in millimetres. Each utensil is a single rigid piece.
The front of the plate is local +Y. The tips point away from the seated guest.
"""
from math import cos, sin, tau
from pathlib import Path
from random import Random

import bpy

bpy.ops.wm.read_factory_settings(use_empty=True)


def circle(n):
    return [tau * i / n for i in range(n)]


def tint(rgb, k):
    return bytes(min(255, round(x * k)) for x in bytes.fromhex(rgb)).hex()


class Piece:
    def __init__(self, name, roughness, metal=0):
        self.name = name
        self.roughness = roughness
        self.metal = metal
        self.xyz, self.colors, self.faces, self.smooth = [], [], [], []

    def ring(self, points, color):
        start = len(self.xyz)
        for i, pt in enumerate(points):
            self.xyz.append(tuple(x * 0.001 for x in pt))
            self.colors.append(color(i) if callable(color) else color)
        return list(range(start, len(self.xyz)))

    def face(self, ids, smooth=False):
        self.faces.append(ids)
        self.smooth.append(smooth)

    def sweep(self, layers):
        previous = None
        for points, color in layers:
            ring = self.ring(points, color)
            if previous is None:
                self.face(ring[::-1])
            else:
                for i in range(len(ring)):
                    self.face([previous[i - 1], previous[i], ring[i], ring[i - 1]], True)
            previous = ring
        self.face(previous)

    def emit(self, material, budget):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.xyz, [], self.faces)
        paint = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="POINT")
        for v, c in zip(paint.data, self.colors):
            v.color_srgb = (*(x / 255 for x in bytes.fromhex(c)), 1)
        for poly, smooth in zip(mesh.polygons, self.smooth):
            poly.use_smooth = smooth
        mat = bpy.data.materials.new(material)
        inputs = mat.node_tree.nodes["Principled BSDF"].inputs
        inputs["Base Color"].default_value = (1, 1, 1, 1)
        inputs["Roughness"].default_value = self.roughness
        inputs["Metallic"].default_value = self.metal
        mat.use_backface_culling = True
        mesh.materials.append(mat)
        mesh.update()
        count = len(mesh.loop_triangles)
        print(self.name, count, "triangles")
        assert count <= budget and not mesh.validate()
        bpy.context.collection.objects.link(bpy.data.objects.new(self.name, mesh))


def cutlery(knife):
    # Elliptical cross sections along the curved backbone of the forging.
    # A narrow waist opens onto a flared shoulder and four separate tines.
    p = Piece("knife__steel" if knife else "fork__steel", 0.21, 0.81)
    light, steel, dark = "f9fafc", "cbd0d8", "7e8591"

    def sections(profile, sides=8):
        p.sweep(
            [
                ([(x + w * cos(a), y, z + h * sin(a)) for a in circle(sides)], c)
                for x, y, z, w, h, c in profile
            ]
        )

    if knife:
        sections(
            [
                (0, 109, 6, 4, 3, steel),
                (0, 107, 6, 8, 5.5, light),
                (0, 97, 6, 8.2, 6, steel),
                (0, 56, 5.4, 6, 5, steel),
                (0, 17, 4.8, 4, 4, dark),
                (0, 15, 4.8, 5, 4.4, light),
                (0, 12, 4.8, 4.8, 4.3, steel),
                (0, 11, 4.8, 3, 3, dark),
            ]
        )
        # Back of the blade, satin flat and the ground edge reflect separately.
        edge = [(-1, 0), (-0.84, -1), (0.61, -0.74), (1, -0.1), (1, 0.1), (0.61, 0.74), (-0.84, 1)]
        p.sweep(
            [
                (
                    [(x + w * u, y, z + h * v) for u, v in edge],
                    lambda i: [dark, steel, steel, light, light, steel, light][i],
                )
                for x, y, z, w, h in [
                    (0, 12, 4.8, 3.4, 2.5),
                    (0, 6, 4.3, 5, 1.8),
                    (3, 2, 4.1, 9.1, 1.6),
                    (2, -75, 2, 10.5, 1.3),
                    (1, -99, 1.5, 9.9, 1.35),
                    (-0.5, -106, 1.2, 7, 1.1),
                    (-1, -109, 1, 2, 1),
                ]
            ]
        )
    else:
        sections(
            [
                (0, 97.5, 3, 4, 1.5, steel),
                (0, 96, 3, 8, 2.3, light),
                (0, 89, 3, 9, 3, steel),
                (0, 63, 4.8, 6, 2.6, steel),
                (0, 2, 12, 3, 2, dark),
                (0, -22, 14, 4, 2, light),
                (0, -35, 11, 7, 1.6, steel),
                (0, -44, 7, 12.5, 1.4, light),
                (0, -52, 4, 13, 1.1, steel),
            ]
        )
        for i in (-1.5, -0.5, 0.5, 1.5):
            sections(
                [
                    (6.45 * i, -50, 4.8, 3.2, 1.05, steel),
                    (6.35 * i, -60, 2, 2.3, 1, light),
                    (6.25 * i, -73, 0.92, 1.85, 0.92, steel),
                    (6.05 * i, -97.5, 3.6, 0.65, 0.48, light),
                ],
                5,
            )
    p.emit("Bordkniv" if knife else "Gaffel", 310)


def napkin():
    # Three rolled-over hems. The dark gaps in the ends reveal the layers.
    p = Piece("napkin__linen", 0.91)
    cream = "ffe9bc"

    def fold(x, y, z):
        # A diagonal crease and a slight twist in the free ends. Keep the
        # bottom in contact and carry the embroidery with the top fold.
        v, f = y / 95, z / 35
        curl = 2.7 * v*v + .043 * x * v + 1.25 * sin(4*v + .025*x)
        return x + 1.9*sin(3*v), y + .055*x*f, z + f*curl

    for j, (cx, width, end, color) in enumerate(
        [
            (0, 49, 95, "94192b"),
            (-1, 47, 93, "bd2236"),
            (1, 45, 89, "d2293e"),
        ]
    ):
        profile = [
            (-1, 0),
            (-0.967, -4.5),
            (-0.8, -5.8),
            (0.85, -5.8),
            (0.97, -4.4),
            (1, 0),
            (0.95, 4.5),
            (0.75, 5.8),
            (-0.75, 5.8),
            (-0.95, 4.5),
        ]
        p.sweep(
            [
                (
                    [fold(cx + width * x, y, 5.8 + 11.5 * j + z) for x, z in profile],
                    lambda i, k=k: tint(color, k * (0.64 if i < 5 else 1.0)),
                )
                for y, k in [
                    (end, .76),
                    (end - 5, 1),
                    (32, 1.04),
                    (-24, .93),
                    (-end + 6, 1),
                    (-end, .71),
                ]
            ]
        )

    # Woven ivory hems and eight-point Selbu stars, raised just above the cloth.
    def stitch(coords):
        p.face(p.ring([fold(x, y, 35.7) for x, y in coords], cream))

    for y in (-78, -73, 72, 77):
        stitch([(-31, y), (33, y), (33, y + 1.8), (-31, y + 1.8)])
    for x in (-20, 1, 22):
        for a in circle(8):
            stitch(
                [
                    (x + u * cos(a) - v * sin(a), 57 + u * sin(a) + v * cos(a))
                    for u, v in ((1, 0), (5, -1.8), (10, 0), (5, 1.8))
                ]
            )
    p.emit("Julelin", 420)


def satsuma():
    p = Piece("satsuma__peel", 0.52)
    rng = Random(2412)
    # Flattened poles, an inset stalk and a slightly ribbed, mottled rind.
    p.sweep(
        [
            (
                [
                    (r * cos(a) * f, r * sin(a) * f, z + .45*sin(7*a) + .026*r*cos(3*a+.2))
                    for a in circle(16)
                    for f in [1 + .014*cos(9*a) + .029*sin(3*a + .05*z)]
                ],
                lambda i, c=c: tint(c, rng.uniform(0.92, 1.06)),
            )
            for z, r, c in [
                (1.8, 4, "be4905"),
                (0.72, 11, "dd5609"),
                (6, 23, "ea6111"),
                (17, 32, "fb7404"),
                (32, 35.5, "fa800c"),
                (44, 32, "ff8e14"),
                (56, 23, "ff9f15"),
                (60, 12, "ffab24"),
                (57, 4, "c65a09"),
            ]
        ]
    )
    p.sweep(
        [
            ([(cos(a) * r * gain, sin(a) * r * gain, z) for a in circle(7)
              for gain in [1 + (.43*cos(3*a) if z == 56 else 0)]], c)
            for z, r, c in [
                (56, 8, "53421c"),
                (59, 6, "65712a"),
                (60, 1.9, "525f22"),
                (65, 1.6, "98a253"),
            ]
        ]
    )
    # Two angled planes along the midrib of a fresh leaf.
    p.sweep(
        [
            ([(x, y - w, z - 1), (x, y, z - 1), (x, y + w, z - 1), (x, y, z + 1)], c)
            for x, y, z, w, c in [
                (0, 0, 62, 1, "577129"),
                (12, 4, 65, 6, "4a8120"),
                (21, 5, 67, 4.4, "38941b"),
                (31, 9, 68, 0.5, "74972d"),
            ]
        ]
    )
    p.emit("Klementin", 370)


cutlery(False)
cutlery(True)
napkin()
satsuma()
out = Path(__file__).resolve().parents[2] / "public" / "hytta" / "setting.glb"
bpy.ops.export_scene.gltf(
    filepath=str(out),
    export_format="GLB",
    export_yup=True,
    export_vertex_color="ACTIVE",
    export_animations=False,
)
