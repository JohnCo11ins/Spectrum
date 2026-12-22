import { DOOR_SIZE } from 'shared/abilities';
import { STREAK, TEX, billow, fade, flatRing, grow, kit, kp, Pool } from './weaponfx';

/**
 * What the heroes' abilities are made of on screen (AAA audit phase 5): the bursts, and the planks
 * of Big Moo's door. Played in a match by client/abilities.ts and on the hero stage by pickerStage.ts.
 */
const PURPLE = Color3.fromRGB(150, 84, 214);
const LILAC = Color3.fromRGB(206, 160, 250);
const PLUM = Color3.fromRGB(70, 40, 110);
export const MUD_BROWN = Color3.fromRGB(112, 76, 48);
const BARN = Color3.fromRGB(150, 48, 38);
const WHITE = Color3.fromRGB(244, 234, 214);

/** A rolling purple cloud, thick enough to step out of: a pop of light, two layers turning opposite ways, curls and motes. */
export const smokePool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.core, color: new ColorSequence(LILAC, PURPLE), size: grow(4, 11), transparency: fade(0.15, 1), lifetime: [0.2, 0.26], light: 0.7, zoff: 1 }, 2],
      [flatRing(LILAC, 18, 0.45), 1],
      [{ ...billow(LILAC, PURPLE, 8.5, [20, 60], [1.1, 1.7], 0.1), transparency: new NumberSequence([kp(0, 0.05), kp(0.55, 0.25), kp(1, 1)]), speed: [4, 11] }, 16],
      [{ ...billow(PURPLE, PLUM, 10, [-60, -20], [1.3, 2]), transparency: new NumberSequence([kp(0, 0.1), kp(0.55, 0.35), kp(1, 1)]), speed: [2, 8] }, 14],
      // Curls that climb out of the top.
      [{ texture: TEX.smoke, color: new ColorSequence(LILAC, PURPLE), size: grow(1, 3.4), transparency: fade(0.2, 1), lifetime: [0.9, 1.5], speed: [8, 15], spread: 28, drag: 2.5, spin: [-90, 90] }, 8],
      [{ texture: TEX.glint, color: LILAC, size: grow(0.7, 0), lifetime: [0.7, 1.3], speed: [6, 16], spread: 80, drag: 2, light: 0.8 }, 14],
    ]),
  5,
);
/** Coming back: a smaller puff of the same. */
export const returnPool = new Pool(
  (at) =>
    kit(at, [
      [{ ...billow(LILAC, PURPLE, 4.5, [-50, 50], [0.5, 0.8], 0.15), speed: [5, 12] }, 9],
      [{ texture: TEX.glint, color: LILAC, size: grow(0.6, 0), lifetime: [0.4, 0.8], speed: [8, 18], spread: 80, drag: 3, light: 0.8 }, 10],
    ]),
  5,
);
export const featherPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.feather, color: Color3.fromRGB(255, 250, 238), size: new NumberSequence([new NumberSequenceKeypoint(0, 0.9, 0.3), new NumberSequenceKeypoint(1, 0.7, 0.2)]),
        transparency: new NumberSequence([kp(0, 0), kp(0.7, 0.1), kp(1, 1)]), lifetime: [0.8, 1.5], speed: [8, 22], spread: 45, drag: 4, accel: new Vector3(0, -7, 0), spin: [-200, 200] }, 14],
      [{ texture: TEX.streak, color: WHITE, size: grow(1.4, 0.4), transparency: fade(0.35, 1), lifetime: [0.16, 0.26], speed: [40, 70], spread: 14, orient: STREAK, squash: 0.8 }, 10],
      [{ texture: TEX.dust, color: Color3.fromRGB(238, 226, 200), size: grow(1.5, 4), transparency: fade(0.45, 1), lifetime: [0.35, 0.6], speed: [5, 12], spread: 70, drag: 4 }, 6],
    ]),
  5,
);
export const mudPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.smoke, color: MUD_BROWN, size: new NumberSequence([new NumberSequenceKeypoint(0, 0.9, 0.4), new NumberSequenceKeypoint(1, 0.5, 0.2)]), transparency: fade(0, 0.3),
        lifetime: [0.4, 0.8], speed: [12, 26], spread: 55, accel: new Vector3(0, -70, 0), orient: STREAK, squash: 0.5 }, 12],
      [{ texture: TEX.drop, color: MUD_BROWN, size: 0.6, transparency: fade(0, 0.4), lifetime: [0.4, 0.7], speed: [16, 30], spread: 60, accel: new Vector3(0, -80, 0) }, 10],
    ]),
  10,
);
export const sparkPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 240, 200), Color3.fromRGB(255, 130, 60)), size: grow(0.8, 3), transparency: fade(0.1, 1), lifetime: [0.14, 0.18], light: 0.8, zoff: 1 }, 1],
      [{ texture: TEX.streak, color: new ColorSequence(Color3.fromRGB(255, 225, 150), Color3.fromRGB(255, 110, 40)), size: grow(0.5, 0.1), lifetime: [0.2, 0.4], speed: [12, 26], spread: 180, drag: 3, orient: STREAK, squash: 0.8, light: 0.8 }, 12],
    ]),
  5,
);
/** Sanctuary opening: gold thrown up out of the ground in a ring. */
export const dawnPool = new Pool(
  (at) =>
    kit(at, [
      [flatRing(Color3.fromRGB(255, 226, 150), 28, 0.5), 1],
      [{ texture: TEX.glint, color: Color3.fromRGB(255, 236, 170), size: grow(0.9, 0), transparency: fade(0, 1), lifetime: [0.7, 1.3], speed: [10, 24], spread: 60, drag: 2, light: 1 }, 22],
      [{ ...billow(Color3.fromRGB(255, 246, 215), Color3.fromRGB(255, 214, 130), 6, [-30, 30], [0.5, 0.9], 0.5), speed: [6, 14] }, 6],
    ]),
  4,
);
export const splinterPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.chip, color: BARN, size: new NumberSequence([new NumberSequenceKeypoint(0, 1.3, 0.6), new NumberSequenceKeypoint(1, 0.8, 0.3)]), transparency: fade(0, 0.4),
        lifetime: [0.7, 1.2], speed: [14, 34], spread: 80, accel: new Vector3(0, -60, 0), spin: [-400, 400] }, 22],
      [{ texture: TEX.chip, color: WHITE, size: new NumberSequence([new NumberSequenceKeypoint(0, 0.9, 0.4), new NumberSequenceKeypoint(1, 0.5, 0.2)]), transparency: fade(0, 0.4),
        lifetime: [0.7, 1.2], speed: [14, 34], spread: 80, accel: new Vector3(0, -60, 0), spin: [-400, 400] }, 10],
      [billow(Color3.fromRGB(226, 206, 170), Color3.fromRGB(170, 150, 125), 7, [-40, 40], [0.6, 1]), 6],
    ]),
  4,
);

export interface DoorPiece {
  part: Part;
  off: CFrame;
  clear: number;
}

/** The door's planks: solid to the other side, glassy to its own, and only a frame for whoever is holding it. */
export function doorPieces(side: 'foe' | 'own' | 'mate'): [Model, DoorPiece[]] {
  const [w, h, t] = DOOR_SIZE;
  const foe = side === 'foe';
  const own = side === 'own';
  const model = new Instance('Model');
  model.Name = 'BarnDoorLook';
  const pieces: DoorPiece[] = [];
  const add = (size: Vector3, off: CFrame, color: Color3, clear: number) => {
    const p = new Instance('Part');
    p.Anchored = true;
    p.CanCollide = false;
    p.CanQuery = false;
    p.CanTouch = false;
    p.CastShadow = foe;
    p.Material = Enum.Material.WoodPlanks;
    p.Color = color;
    p.Size = size;
    p.Transparency = clear;
    p.TopSurface = Enum.SurfaceType.Smooth;
    p.BottomSurface = Enum.SurfaceType.Smooth;
    p.Parent = model;
    pieces.push({ part: p, off, clear });
  };
  const board = foe ? 0.05 : own ? 0.86 : 0.6;
  const trim = foe ? 0 : own ? 0.5 : 0.35;
  for (let i = 0; i < 6; i++) add(new Vector3(w / 6 - 0.06, h - 0.3, t * 0.6), new CFrame((i - 2.5) * (w / 6), 0, 0), BARN.Lerp(new Color3(0, 0, 0), i % 2 === 0 ? 0 : 0.1), board);
  for (const s of [-1, 1]) {
    add(new Vector3(w, 0.6, t), new CFrame(0, s * (h / 2 - 0.3), 0), WHITE, trim);
    add(new Vector3(0.6, h - 1.2, t), new CFrame(s * (w / 2 - 0.3), 0, 0), WHITE, trim);
    // The cross: left off your own view, where it would sit over the crosshair.
    if (!own) add(new Vector3(0.5, math.sqrt((w - 1.2) ** 2 + (h - 1.2) ** 2), t * 0.9), CFrame.Angles(0, 0, s * math.atan2(w - 1.2, h - 1.2)), WHITE, trim);
  }
  return [model, pieces];
}
