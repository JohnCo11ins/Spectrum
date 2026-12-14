"""
Repaint the heroes' and weapons' colour maps for Roblox (audit of December 2026).

The Meshy textures are flat-lit: no contact shadow where parts meet, no light catching the edges,
and the weapons only come at 512 px though first person draws them large. This bakes, from each
model's own geometry on its own UVs:
  - ambient occlusion (soft shadow in creases, under the basket, between fingers of the feathers)
  - curvature (convex edges a touch lighter, concave seams a touch darker: the "hand painted" read)
and lays them over the original colours at Roblox's 1024 px limit, with the UV seams padded so
mip maps don't bleed the background in.

Weapons also get a paint mask in alpha for SurfaceAppearance.AlphaMode TintMask: the painted
shell (each weapon's main colour) is turned to a neutral, shaded light grey and marked to take
the tint, and everything else (wood, brass, eggs, rubber) keeps its colour and is left out. The
game then tints the shell with the weapon's own paint (WEAPON_PAINT in shared/weapons.ts) or the
owner's skin, so a skin recolours the body instead of dyeing the whole weapon.

Heroes keep the team tint mask they already have in alpha (art/roblox/fixed/team_*.glb).

Usage (writes art/roblox/tex/<name>_color.png and prints each weapon's paint colour):
  blender -b --python art/roblox/retexture.py
  blender -b --python art/roblox/retexture.py -- Ringer chicken    (just these)
"""
import os, sys, colorsys, json
import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ART = os.path.dirname(HERE)
OUT = os.path.join(HERE, 'tex')
SIZE = 1024

WEAPONS = {
    'BigThump': 'weapon_big_thump', 'Bouncer': 'weapon_bouncer', 'Buzzline': 'weapon_buzzline',
    'Grinder': 'weapon_grinder', 'Longshot': 'weapon_longshot', 'PatchBeam': 'weapon_patch_beam',
    'Pip': 'weapon_pip', 'Ringer': 'weapon_ringer', 'Seeker': 'weapon_seeker',
    'Sizzler': 'weapon_sizzler', 'Zapper': 'weapon_zapper',
}
HEROES = {'chicken': 'team_chicken', 'pig': 'team_pig', 'cow': 'team_cow'}

# Weapons whose "paint" isn't the most common bright colour: the paint's hue in degrees, how
# wide a band of hue (either side), the least saturation and brightness that count (None for no
# tint mask at all).
PAINT_HUE = {
    # The carved wood body, not the yellow petals.
    'Pip': (25, 12, 0.3),
    # The bee's yellow stripes (the black stays black).
    'Zapper': (38, 14, 0.5, 0.5),
    # Red body, not the yellow cobs.
    'Buzzline': (2, 16, 0.4),
    # The pale mint can, not its copper fittings.
    'PatchBeam': (160, 30, 0.12),
    # Bright pumpkin, not the darker wooden stock of the same hue.
    'Bouncer': (28, 14, 0.55, 0.72),
    # The salmon stock and body, not the brass scope.
    'Longshot': (10, 10, 0.35, 0.6),
    # The orange tube and grips, not the brass bands.
    'Seeker': (27, 9, 0.5),
    # The red pepper, not the orange wooden grip.
    'Sizzler': (2, 12, 0.5),
}


def load_model(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    # The hero files carry a small helper sphere: merged in, it shadowed the whole body.
    for o in [m for m in meshes if len(m.data.vertices) < 100]:
        meshes.remove(o)
        bpy.data.objects.remove(o)
    for o in bpy.data.objects:
        o.select_set(o in meshes)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    # The heroes' alpha is the team tint mask, not transparency: left connected, Cycles bakes
    # the "see-through" body as black.
    for slot in ob.material_slots:
        for n in slot.material.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED':
                for l in list(n.inputs['Alpha'].links):
                    slot.material.node_tree.links.remove(l)
                n.inputs['Alpha'].default_value = 1
    # Bake in the bind pose: an armature would bake whatever pose it was left in.
    for m in list(ob.modifiers):
        ob.modifiers.remove(m)
    return ob


def base_image(ob):
    """The colour map (RGBA floats, top row first as Blender stores it: bottom row first)."""
    for slot in ob.material_slots:
        for n in slot.material.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED':
                link = n.inputs['Base Color'].links
                if link and link[0].from_node.type == 'TEX_IMAGE':
                    img = link[0].from_node.image
                    return img
    raise RuntimeError('no base colour')


def to_array(img, size):
    im = img.copy()
    if tuple(im.size) != (size, size):
        im.scale(size, size)
    a = np.array(im.pixels[:], dtype=np.float32).reshape(size, size, 4)
    bpy.data.images.remove(im)
    return a


def bake(ob, kind):
    """Bake ambient occlusion ('AO') or curvature ('CURV', from Cycles' pointiness) to an array."""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 48 if kind == 'AO' else 4
    img = bpy.data.images.new(f'bake_{kind}', SIZE, SIZE, float_buffer=True)
    img.colorspace_settings.name = 'Non-Color'
    added = []
    for slot in ob.material_slots:
        nt = slot.material.node_tree
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = img
        nt.nodes.active = t
        added.append((nt, t))
        if kind == 'CURV':
            out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
            geo = nt.nodes.new('ShaderNodeNewGeometry')
            em = nt.nodes.new('ShaderNodeEmission')
            nt.links.new(geo.outputs['Pointiness'], em.inputs['Color'])
            slot.material['_old'] = out.inputs['Surface'].links[0].from_socket.node.name if out.inputs['Surface'].links else ''
            nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
            added += [(nt, geo), (nt, em)]
    bk = sc.render.bake
    bk.margin = 12
    bk.margin_type = 'EXTEND'
    if kind == 'AO':
        sc.world = sc.world or bpy.data.worlds.new('w')
        # Only nearby geometry counts (creases, contact under straps and the basket), at a scale
        # set by the model's size: a fixed distance darkened the heroes all over.
        sc.world.light_settings.distance = 0.05 * max(ob.dimensions)
        bpy.ops.object.bake(type='AO')
    else:
        bpy.ops.object.bake(type='EMIT')
    a = np.array(img.pixels[:], dtype=np.float32).reshape(SIZE, SIZE, 4)[:, :, 0].copy()
    if kind == 'AO':
        # Open surfaces stay at full brightness: scale so the brightest few percent are 1.
        top = np.percentile(a[a > 0.01], 90) if (a > 0.01).any() else 1
        a = np.clip(a / max(top, 1e-3), 0, 1)
    for nt, n in added:
        nt.nodes.remove(n)
    bpy.data.images.remove(img)
    return a


def blur(a, r):
    """Cheap box blur (separable, r pixels), wrapping at the edges."""
    out = a.copy()
    for axis in (0, 1):
        acc = np.zeros_like(out)
        for d in range(-r, r + 1):
            acc += np.roll(out, d, axis=axis)
        out = acc / (2 * r + 1)
    return out


def sharpen(rgb, amount=0.45, r=1):
    return np.clip(rgb + (rgb - blur(rgb, r)) * amount, 0, 1)


def coverage(ob):
    """Which texels the UVs use (1) and which are background (0), from a flat-white bake."""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 1
    img = bpy.data.images.new('cov', SIZE, SIZE, float_buffer=True)
    img.pixels[:] = np.zeros(SIZE * SIZE * 4, dtype=np.float32)
    added = []
    for slot in ob.material_slots:
        nt = slot.material.node_tree
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = img; nt.nodes.active = t
        out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
        em = nt.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = (1, 1, 1, 1)
        nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
        added += [(nt, t), (nt, em)]
    sc.render.bake.margin = 0
    bpy.ops.object.bake(type='EMIT')
    a = np.array(img.pixels[:], dtype=np.float32).reshape(SIZE, SIZE, 4)[:, :, 0] > 0.5
    for nt, n in added:
        nt.nodes.remove(n)
    bpy.data.images.remove(img)
    return a


def lighting(ob, ao_strength, edge_strength):
    ao = bake(ob, 'AO')
    curv = bake(ob, 'CURV')
    # Centre the curvature on the model's own typical surface (dense meshes don't sit at 0.5),
    # then blur off the triangle noise.
    used = ao > 0.001
    mid = float(np.median(curv[used])) if used.any() else 0.5
    c = blur(np.clip((curv - mid) * 6, -1, 1), 2)
    shade = (1 - ao_strength + ao_strength * ao) * (1 + edge_strength * c)
    # Keep the overall brightness: the shading only moves light around (creases darker, edges
    # lighter), it shouldn't dim the whole model.
    if used.any():
        shade = shade / float(np.median(shade[used]))
    print('LIGHT median curv %.3f, ao %.3f' % (mid, float(np.median(ao[used])) if used.any() else -1))
    return shade, ao


def dominant_hue(rgb, used):
    hsv = np.stack(np.vectorize(colorsys.rgb_to_hsv)(rgb[..., 0], rgb[..., 1], rgb[..., 2]), -1)
    sat = (hsv[..., 1] > 0.35) & (hsv[..., 2] > 0.25) & used
    hist, edges = np.histogram(hsv[..., 0][sat] * 360, bins=36, range=(0, 360))
    return float(edges[np.argmax(hist)] + 5), hsv


def weapon(name):
    ob = load_model(os.path.join(ART, 'import', WEAPONS[name] + '.glb'))
    src = to_array(base_image(ob), SIZE)
    rgb = sharpen(src[..., :3])
    used = coverage(ob)
    shade, _ = lighting(ob, 0.55, 0.28)
    lit = np.clip(rgb * shade[..., None], 0, 1)
    alpha = np.zeros((SIZE, SIZE), dtype=np.float32)
    paint = None
    pick = PAINT_HUE.get(name, 'auto')
    if pick is not None:
        hue, hsv = dominant_hue(rgb, used)
        band, least, bright = 22, 0.3, 0.2
        if pick != 'auto':
            hue, band, least = pick[:3]
            bright = pick[3] if len(pick) > 3 else bright
        dh = np.abs(((hsv[..., 0] * 360 - hue) + 180) % 360 - 180)
        mask = (dh < band) & (hsv[..., 1] > least) & (hsv[..., 2] > bright)
        # Feather the mask by a couple of texels so the tint has no hard stair-step edge.
        alpha = np.clip(blur(mask.astype(np.float32), 1) * 1.4 - 0.2, 0, 1)
        # The paint's own colour: what the tint puts back for the plain look.
        sel = mask & used
        paint = np.median(rgb[sel], axis=0) if sel.any() else None
        if paint is not None:
            # Under the mask, keep the shading and detail but drop the hue: brightness relative to
            # the paint, so tinting with the paint colour gives the original back.
            lum = lit @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
            plum = float(paint @ np.array([0.299, 0.587, 0.114]))
            grey = np.clip(lum / max(plum, 1e-3) * 0.82, 0, 1)
            grey3 = np.repeat(grey[..., None], 3, -1)
            lit = lit * (1 - alpha[..., None]) + grey3 * alpha[..., None]
            # 0.82 above leaves head room for highlights: the tint is the paint over 0.82.
            paint = np.clip(paint / 0.82, 0, 1)
    out = np.dstack([lit, alpha])
    write(f'{name}_color', out)
    return [int(round(x * 255)) for x in paint] if paint is not None else None


def hero(name):
    ob = load_model(os.path.join(HERE, 'fixed', HEROES[name] + '.glb'))
    src = to_array(base_image(ob), SIZE)
    rgb = sharpen(src[..., :3], 0.3)
    shade, _ = lighting(ob, 0.45, 0.18)
    lit = np.clip(rgb * shade[..., None], 0, 1)
    write(f'{name}_color', np.dstack([lit, src[..., 3]]))


def write(name, a):
    os.makedirs(OUT, exist_ok=True)
    img = bpy.data.images.new(name, SIZE, SIZE, alpha=True)
    img.pixels[:] = a.astype(np.float32).ravel()
    img.filepath_raw = os.path.join(OUT, name + '.png')
    img.file_format = 'PNG'
    img.save()
    print('wrote', img.filepath_raw)


if __name__ == '__main__':
    pick = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else list(WEAPONS) + list(HEROES)
    paints = {}
    for n in pick:
        if n in WEAPONS:
            paints[n] = weapon(n)
        elif n in HEROES:
            hero(n)
    print('PAINT', json.dumps(paints))
