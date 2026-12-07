# Art Direction (preliminary)

Status: preliminary, Sprint 1. The art director locks the full style guide in Sprint 5 (Gate 3).

## Target look

**Cartoonish, smooth, vivid and highly detailed**: the polish of a top-tier modern stylized shooter,
with art that is entirely our own. Chunky, appealing shapes; saturated but controlled colour; soft,
clean lighting; crisp silhouettes; lots of small, readable detail (panel lines, decals, trims) that
never adds noise at speed.

## Principles

1. **Shape first.** Big, simple primary shapes with rounded bevels; detail is layered on top.
   Characters have exaggerated proportions (big hands, boots and packs) so they read at distance.
2. **Smooth, not flat.** Physically based shading with soft gradients, a gentle rim light and
   stylized ambient occlusion. Avoid hard cel bands except in effects.
3. **Colour discipline.** Environments use a warm-neutral base with pastel-saturated accents (lavender,
   mint, peach, sky blue). **Team orange and team cyan are reserved** for players, team structures and
   team effects. Hazards use a third reserved colour (hot magenta).
4. **Readable at 250 km/h.** Silhouettes, team colour and effect shapes must read at speed and at 500 m.
   Background detail falls off with distance; foreground detail stays crisp.
5. **Joyful effects.** Jets, ski trails and explosions are bouncy, toy-like and bright: soft shapes,
   sparkles and stylized smoke instead of realistic fire.

## Technical approach (browser)

| Need | Approach |
| --- | --- |
| Smooth stylized surfaces | PBR (MeshStandard/Physical) with hand-tuned roughness, gradient-mapped albedo, rim light |
| Painterly sky and clouds | Procedural gradient dome with thresholded noise clouds (in place from Sprint 1) |
| Terrain | Splat-mapped stylized materials (grass, rock, sand, snow) by slope/height, triplanar on cliffs |
| Foliage | Instanced, wind-animated, low-poly with soft gradient shading |
| Outlines | Optional screen-space outline pass on characters and team structures for readability |
| Post | Tone mapping (ACES), bloom on emissives, colour grading LUT, soft vignette |
| Assets | glTF/GLB with KTX2 textures, Draco/meshopt compression, LODs; stored in Git LFS |

## Grey-box conventions (Sprints 1 to 4)

- Terrain: neutral lavender-to-warm grey by height with a 10 m / 100 m grid for reading speed and scale.
- Slope bands (debug flag `debug.Terrain.SlopeBands`, F1): green < 15°, yellow < 30°, orange < 45°,
  red ≥ 45°.
- Structures: light grey blocks with a team-coloured trim band.
- Players: coloured capsules with name plates until Sprint 5 characters arrive.
