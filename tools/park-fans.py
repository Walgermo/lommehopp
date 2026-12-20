"""blender -b --factory-startup -P tools/park-fans.py [-- /tmp/stand.blend]

Build three figurines from the same unit bead as the articulated arms and
legs. Export local transforms and paint slots, so the whole stand can share
a draw. Blender Z is up. The figures face down the positive X axis.
"""
import json
from pathlib import Path
import sys
import bpy

bpy.ops.wm.read_factory_settings(use_empty=True)
paint = {}
for name, rgb in dict(coat=(.72,.04,.02), face=(.97,.53,.31), hat=(.05,.26,.55),
                      scarf=(1,.85,.52), navy=(.01,.03,.08), lens=(.31,.68,.94)).items():
    paint[name] = bpy.data.materials.new(name)
    paint[name].diffuse_color = (*rgb, 1)

def bead(color, x, y, z, w, h, d):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=5)
    obj = bpy.context.object
    obj.parent = figure
    obj.location = (x, -z, y)
    obj.scale = (w, d, h)
    obj.data.materials.append(paint[color])
    if group is not None:
        group.append(obj)

def export(obj):
    x, z, y = obj.location
    w, d, h = obj.scale
    return [obj.active_material.name, *[round(v, 4) for v in (x,y,-z,w,h,d)]]

models = []
for index, style in enumerate(('Puffer', 'Peaked cap', 'Ear flaps')):
    figure = bpy.data.objects.new(style, None)
    bpy.context.scene.collection.objects.link(figure)
    figure.location.y = 1.1 * (index - 1)
    group = None  # limbs for preview only
    for side in (-1, 1):
        bead('navy', 0,.36,.125*side,.14,.47,.132)
        bead('coat', .14,1.13,.30*side,.21,.15,.11)
        bead('navy', .31,1.03,.335*side,.124,.135,.112)
    body = group = []
    if index == 0:
        for y, width in ((.78,.34), (1,.36), (1.22,.33)):
            bead('coat', 0,y,0,width*.85,.24,width)
    elif index == 1:
        bead('coat', 0,.99,0,.235,.51,.292)
        bead('scarf', .231,1,0,.022,.284,.021)
    else:
        bead('coat', 0,1.08,0,.25,.415,.31)
        bead('coat', 0,.735,0,.298,.28,.378)
    bead('scarf', 0,1.39,0,.265,.111,.282)
    head = group = []
    bead('face', 0,1.57,0,.227,.248,.231)
    bead('navy', .173,1.59,0,.093,.082,.215)
    bead('lens', .258,1.62,.04,.015,.016,.067)
    if index == 0:
        bead('hat', 0,1.79,0,.251,.218,.256)
        bead('scarf', 0,1.69,0,.263,.065,.267)
        bead('hat', -.04,2.023,0,.098,.098,.098)
    elif index == 1:
        bead('hat', -.03,1.752,0,.241,.164,.266)
        bead('hat', .129,1.69,0,.277,.037,.257)
    else:
        bead('hat', -.026,1.776,0,.264,.174,.285)
        for side in (-1,1):
            bead('hat', -.042,1.61,.216*side,.16,.185,.083)
    models.append(dict(body=list(map(export, body)), head=list(map(export, head))))

target = Path(__file__).resolve().parents[1] / 'src/park/figurines.json'
target.write_text('[\n' + ',\n'.join(json.dumps(model) for model in models) + '\n]\n')
if '--' in sys.argv:
    bpy.ops.wm.save_as_mainfile(filepath=sys.argv[sys.argv.index('--')+1])
