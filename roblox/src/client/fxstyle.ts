/**
 * Cluckstorm effects style guide (plan 4.01). Every effect should read as part of one farm:
 *
 * - Chunky and soft, not realistic: big round puffs, few particles, bold shapes. A good effect
 *   reads at a glance from across the map, then gets out of the way.
 * - Warm farm colours first (yolk, butter, straw, husk, cream). Team colours only where the
 *   effect belongs to a team (trails, captures, the hill). Purple only for the twister.
 * - Glow (LightEmission 1) is for energy: muzzle flashes, sparks, captures, stars. Dust, dirt,
 *   straw and smoke never glow.
 * - Short lives: impacts under 0.6 s, puffs under 1.5 s, ambient drift 2 to 4 s.
 * - Scale every count and rate by fxScale() (fxbudget.ts) so phones stay smooth; optional
 *   extras switch off below 0.5.
 * - Textures are Roblox's built-in rbxasset:// particles (see TEX in weaponfx.ts) until the
 *   custom flipbooks are uploaded (4.02).
 */
export const FX = {
  yolk: Color3.fromRGB(255, 186, 28),
  butter: Color3.fromRGB(255, 214, 90),
  gold: Color3.fromRGB(255, 205, 50),
  cream: Color3.fromRGB(255, 249, 232),
  straw: Color3.fromRGB(236, 205, 120),
  husk: Color3.fromRGB(214, 150, 52),
  leaf: Color3.fromRGB(120, 160, 70),
  dust: Color3.fromRGB(190, 170, 140),
  twister: Color3.fromRGB(170, 140, 255),
  rain: Color3.fromRGB(200, 215, 235),
  firefly: Color3.fromRGB(220, 255, 120),
};
