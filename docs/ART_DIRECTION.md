# Art Direction

Status: **locked at Sprint 5** (vertical slice, Gate 3). The palette below is the one the asset
validator enforces. Changing it takes its own PR, with gallery and Frostline screenshots.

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
| Assets | Code recipes from primitives and swatches, merged per material (ART_PIPELINE.md). Imported glTF/KTX2 goes through the same validator when it arrives |

## Locked palette (`packages/client/src/assets/swatches.ts`)

Every asset material is one of these swatches; the validator rejects any other colour.

| Group | Swatches |
| --- | --- |
| Snow and ice | snow `#f4f6ff`, snow shade `#c9d2f2`, ice `#a8e6f0` (faceted) |
| Rock | rock `#8a86a8` (lavender grey), dark rock `#5d5a7d`, warm rock `#b49a8f`, all faceted |
| Foliage and wood | pine `#3fa386` (mint teal), dark pine `#2a7366`, bark `#7a5a52` |
| Accents | crystal `#c7a6ff`, peach `#ffc3a0`, mint `#9ff0cf`, sky `#9fd4ff` |
| Structures | panel `#eceaf4`, panel shade `#c7c5d9`, trim `#2e3354`, metal `#9aa0bf`, lamp glow `#fff4d6` |
| Characters | suit `#f2eef8`, suit dark `#363b5e`, visor `#bff6ff` |
| **Reserved: teams** | Sunflare `#ff8a1f`, Tidewave `#19c8ff`, as team paint and team glow. Only on team assets: players, team structures, team effects |
| **Reserved: hazard** | magenta `#ff2bd6`, only on hazards |

Scene colours:

- **Sky:** top `#2f7fff`, horizon `#bfe9ff`, ground `#ecdcd2`.
- **Light:** sunlight `#ffd7a8`, sky fill `#8fc4ff`, fog `#c6e6ff`.

These live in `render/palette.ts`, and environment art never uses the team colours.

## Frostline (the vertical-slice map)

- **Snow:** a bright snowfield with wind ripples and glints. Shaded snow goes blue, not grey.
- **Rock and ice:** rock is banded lavender and warm on steep slopes; ice basins sit in the
  hollows.
- **Mountain ring:** rounded at the corners, so the horizon never shows a seam. Haze is light
  enough that the far walls still read as mountains.
- **Bases:** clean painted panels, dark trims, team-painted roofs, corner posts and every other wall
  panel. Plazas carry a team border, so a base reads as orange or cyan from 1 km.
- **Neutral blocks:** they become rock formations. The Spire is a lavender crystal tower, the
  map's landmark from everywhere.
- **Scatter:** forests, boulders, ice and lamps; decorative only, and kept off the routes.

## Map themes (Sprint 9, `packages/client/src/render/themes.ts`)

Each map names a theme. A theme changes only the **scene light** (sky, sun, fill light, fog) and
**which locked swatches** paint the terrain roles (ground, shade, basins, rock bands), and it
weights the scatter. Terrain, props and bases stay on the locked palette, and team colours never
appear in a theme. Frost is the default and reproduces Frostline exactly.

| Theme | Maps | Light | Terrain roles | Scatter |
|---|---|---|---|---|
| frost | Frostline | late afternoon: peach sun, blue fill | snow / snowShade / ice basins / lavender rock | forests, ice shards, drifts |
| ember | Emberfall, Kiln | high hot sun, peach haze | peach ground, rockWarm shade, sky-blue pools, bark-dark bands | sparse trees, no ice or snow |
| grove | Verdance, Glade | bright noon, blue fill | mint ground, pine shade, sky-blue tarns | dense forest (2.2×) |
| dusk | Duskreach | low orange sun, violet fill, pink horizon | snowShade lavender ground, crystal basins, trim-dark bands | crystal outcrops, some drifts |

- The crystal outcrop (`prop_crystal_shards_0/1`) is the only new prop: crystal and sky swatches on
  a dark rock base, the dusk sibling of the ice cluster.
- Base lamps line the approach toward the map centre, whatever direction the bases face.
- **Palette extension is a separate decision.** Sand and grass swatches would make Emberfall and
  Verdance read more naturally, but changing the locked palette takes its own PR with gallery and
  Frostline screenshots, so Sprint 9 builds every theme from existing swatches.

## Grey-box conventions (Sprints 1 to 4, historical)

- Terrain: neutral lavender-to-warm grey by height with a 10 m / 100 m grid for reading speed and scale.
- Slope bands (debug flag `debug.Terrain.SlopeBands`, F1): green < 15°, yellow < 30°, orange < 45°,
  red ≥ 45°.
- Structures: light grey blocks with a team-coloured trim band.
- Players: coloured capsules with name plates until Sprint 5 characters arrive.
