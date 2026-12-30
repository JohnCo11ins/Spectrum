"""Flint's coat, step 1: which part of him every texel belongs to (coat, trousers, hands, head, pack), from the bones that move it.
  blender -b art/rival/work/flint_built.blend --python art/rival/coatprep.py -- <maps>"""
import bpy, sys, numpy as np
D = sys.argv[-1]; S = 1024; o = max((q for q in bpy.data.objects if q.type == 'MESH'), key=lambda q: len(q.data.polygons)); me = o.data; nm = {g.index: g.name for g in o.vertex_groups}
def part(n): return 0 if 'Leg' in n or 'Foot' in n or 'Toe' in n else 2 if 'Hand' in n or n in ('Head', 'head_end', 'headfront') else 1
at = me.color_attributes.new('part', 'FLOAT_COLOR', 'POINT')
for v in me.vertices:
    c = [0, 0, 0, 1]
    for g in v.groups: c[part(nm[g.group])] += g.weight
    at.data[v.index].color = c
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 1; sc.render.bake.margin = 0
m = bpy.data.materials.new('p'); m.use_nodes = True; t = m.node_tree; a = t.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'part'; e = t.nodes.new('ShaderNodeEmission'); t.links.new(a.outputs[0], e.inputs[0]); t.links.new(e.outputs[0], next(n for n in t.nodes if n.type == 'OUTPUT_MATERIAL').inputs[0])
im = bpy.data.images.new('p', S, S, float_buffer=True, alpha=True); im.colorspace_settings.name = 'Non-Color'; x = t.nodes.new('ShaderNodeTexImage'); x.image = im; t.nodes.active = x; me.materials.clear(); me.materials.append(m)
for q in bpy.data.objects: q.select_set(False)
o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.bake(type='EMIT'); a = np.empty(S * S * 4, np.float32); im.pixels.foreach_get(a); np.save(D + '/part.npy', a.reshape(S, S, 4)); print('PARTS')
