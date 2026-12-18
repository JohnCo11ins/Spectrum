# Violet: reference spec

Source: John's two concept sheets (`ref/sheet_main.png`, `ref/sheet_alt.png`). Crops in `ref/`.
Outfit and colours follow `sheet_main` (the purple outfit). `sheet_alt` is the darker variant, a possible later skin.

## Look
- Hair: vivid purple (#7B2FBE to #A45CE0), high ponytail tied with a dark band, loose wavy strands framing the face, long side bangs.
- Face: violet eyes, thick dark lashes, defined brows, freckles across nose and cheeks, beauty mark under the left eye (alt sheet), warm blush, glossy pink lips.
- Top: sleeveless purple cropped vest with a pointed hem, dark seams, white crown logo on the chest, purple cowl scarf.
- Harness: dark leather straps over the shoulders, crossing in an X on the back with a square metal plate.
- Arms: dark armbands with purple trim above the elbow, fingerless dark gloves with wrist cuffs.
- Belt: dark belt with a big brushed-steel buckle, extra side buckles.
- Trousers: purple cargo trousers, lighter purple panel on the left thigh, back pockets.
- Thigh rig: pouch holster on the right thigh with two straps and steel buckles.
- Knee pads: brushed-steel plates on dark straps, both knees.
- Boots: chunky dark combat boots, purple laces, steel toe and top plates, thick lug soles.
- Palette (sheet): deep plum, purple, lavender, charcoal, brushed steel, peach skin, blush pink, glossy purple.

## Poses (from the sheet)
1. **Hero stand (front view):** weight on the right leg, left hand on the hip with the elbow out, right arm relaxed at the side with the hand slightly open, chin up, head tilted a little toward her raised shoulder. Used for the hero picker, lobby and victory screen.
2. **Relaxed stand (back view):** feet shoulder-width, both arms loose at the sides. Used as the base idle in matches.
Match movement (run, jetpack, slide, aim) uses the game's shared procedural rig (`shared/rig.ts`).

## Expressions (painted face textures, swapped by the game)
| Sheet | Expression | When it shows |
|---|---|---|
| top left | soft closed-lip smile, eyes at the viewer | default |
| top right | big open laugh, eyes squeezed shut, head tipped back | knockouts she scores, victory |
| bottom left | surprised, eyes wide, mouth a small "o", brows up | taking a hit |
| bottom right | confident smirk, one brow lowered, eyes narrowed | aiming and firing |

## Pipeline
1. Meshy Image to 3D from `ref/front.png` (plus `ref/back.png` if multi-image), A-pose on, PBR textures.
2. Meshy auto-rig (humanoid): same skeleton as the animals (Hips, Spine02, Spine01, Spine, neck, Head, arms, legs).
3. Blender: clean-up, add a jetpack in her palette bound to Spine, rigid weights on buckles, knee pads and boot plates (rigid.py + patch.py), face area for the expression textures.
4. convert.mjs, Studio Import 3D, MESH_IDS, Animals.rbxm.
5. Game: new hero `Violet` in shared/animals.ts and every per-hero table, hitbox, poses, expression swaps.
