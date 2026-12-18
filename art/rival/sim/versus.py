"""Before and after, side by side, from two films' frames: versus.py -- idle  (film_before_idle beside film_idle)"""
import bpy, os, sys
n = sys.argv[sys.argv.index('--') + 1]; W = os.environ['WORK']; S = 540; v = bpy.context.scene
A, B = f'{W}/film_before_{n}', f'{W}/film_{n}'; N = min(len([f for f in os.listdir(d) if f.startswith('0_')]) for d in (A, B))
v.render.resolution_x = S * 2; v.render.resolution_y = S; v.render.fps = 24; v.frame_start = 1; v.frame_end = N; v.view_settings.view_transform = 'Standard'
se = v.sequence_editor_create(); col = se.strips if hasattr(se, 'strips') else se.sequences
for j, d in enumerate((A, B)):
    s = col.new_image(f'v{j}', f'{d}/0_0000.jpg', j + 1, 1, fit_method='ORIGINAL')
    for i in range(1, N): s.elements.append(f'0_{i:04d}.jpg')
    s.transform.offset_x = (j - .5) * S; s.blend_type = 'ALPHA_OVER'
for j, t in enumerate(('BEFORE', 'AFTER')):
    a = dict(name=t, type='TEXT', channel=4 + j, frame_start=1)
    try: s = col.new_effect(**a, length=N)
    except TypeError: s = col.new_effect(**a, frame_end=N + 1)
    s.text = t; s.font_size = 26; s.location = (.25 + .5 * j, .94); s.use_shadow = True
    for k, val in (('anchor_x', 'CENTER'), ('alignment_x', 'CENTER')):
        try: setattr(s, k, val)
        except Exception: pass
im = v.render.image_settings
if hasattr(im, 'media_type'): im.media_type = 'VIDEO'
im.file_format = 'FFMPEG'; ff = v.render.ffmpeg; ff.format = 'MPEG4'; ff.codec = 'H264'; ff.constant_rate_factor = 'HIGH'
v.render.filepath = f'{W}/violet_versus_{n}.mp4'; v.render.use_sequencer = True; bpy.ops.render.render(animation=True); print('VERSUS', n, N)
