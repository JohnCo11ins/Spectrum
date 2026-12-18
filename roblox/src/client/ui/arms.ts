import { Players } from '@rbxts/services';
import { KEEPSAKE_ATTR, RANGE_FIT, WEAPON_JOB, ZONE_NAMES, cleanPairs, keepsakesOn, readPair, type Keepsake, type SavedPair, type WeaponPair } from 'shared/arsenal';
import type { AnimalId } from 'shared/animals';
import { DEFAULT_LOADOUT, isWeaponId, type WeaponId } from 'shared/weapons';
import { latestProfile } from '../onboarding';
import { drawIcon } from './draw';
import { weaponCard } from './icons';
import { C, TYPE, body, corner, make, stroke } from './style';

/**
 * Pieces about weapons shared by hero select, the respawn card and the ammo corner (AAA audit phase
 * 6): the job picture, the range strip, a pair as two small cards, and the trim and badge a weapon
 * has earned.
 */
const player = Players.LocalPlayer;
export const KEEPSAKE_WORD: Record<Keepsake, string> = { charm: 'Golden egg', trim: 'Gold trim', badge: 'Gold star' };
export const KEEPSAKE_GOLD = Color3.fromRGB(255, 208, 70);

/** What a weapon is for, as a small round badge. */
export function weaponJobBadge(id: WeaponId, size: number, parent: Instance): Frame {
  const f = make('Frame', { Name: 'WeaponJob', BackgroundColor3: C.dark, BackgroundTransparency: 0.1, BorderSizePixel: 0, Size: UDim2.fromOffset(size, size) }, parent);
  corner(f, size);
  if (parent.IsA('GuiObject')) f.ZIndex = parent.ZIndex + 8;
  drawIcon(f, WEAPON_JOB[id], math.floor(size * 0.66), C.hay, C.dark);
  return f;
}

/** Close, middle and far side by side, each filled the better the weapon does there. */
export class RangeStrip {
  readonly frame: Frame;
  private readonly cells: { fill: Frame; word: TextLabel }[] = [];
  constructor(parent: Instance, w: number) {
    this.frame = make('Frame', { Name: 'Range', BackgroundTransparency: 1, Size: UDim2.fromOffset(w, 30) }, parent);
    const cw = (w - 8) / 3;
    ZONE_NAMES.forEach((name, i) => {
      const track = make('Frame', { BackgroundColor3: C.dark, BackgroundTransparency: 0.2, BorderSizePixel: 0, Position: UDim2.fromOffset(i * (cw + 4), 0), Size: UDim2.fromOffset(cw, 12) }, this.frame);
      corner(track, 4);
      const fill = make('Frame', { BackgroundColor3: C.good, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), ZIndex: track.ZIndex + 1 }, track);
      corner(fill, 4);
      const word = body(this.frame, { Text: name, Position: UDim2.fromOffset(i * (cw + 4), 14), Size: UDim2.fromOffset(cw, 16), TextScaled: false, TextSize: TYPE.min + 1 });
      this.cells.push({ fill, word });
    });
  }
  show(id: WeaponId): void {
    this.cells.forEach((c, i) => {
      const fit = RANGE_FIT[id][i];
      // Best in full green, fair in gold, poor left dark: told apart by how much is filled too.
      c.fill.Size = UDim2.fromScale(fit, 1);
      c.fill.BackgroundColor3 = fit >= 0.85 ? C.good : C.warn;
      c.fill.Visible = fit > 0.05;
      c.word.TextColor3 = fit >= 0.85 ? C.light : C.muted;
    });
  }
}

/** Two small weapon cards side by side. */
export function pairCards(parent: Instance, pair: WeaponPair, w: number, h: number): Frame {
  const f = make('Frame', { Name: 'Pair', BackgroundTransparency: 1, Size: UDim2.fromOffset(w * 2 + 4, h) }, parent);
  pair.forEach((id, i) => {
    const c = weaponCard(id, w, h, f, false, false);
    c.Position = UDim2.fromOffset(i * (w + 4), 0);
  });
  return f;
}

/** The hero's saved pairs, an empty spot undefined. */
export function savedPairs(hero: AnimalId): (SavedPair | undefined)[] {
  const out = new Array<SavedPair | undefined>();
  cleanPairs(latestProfile.view?.profile.pairs?.[hero]).forEach((raw, i) => (out[i] = readPair(raw)));
  return out;
}

/** The two weapons chosen for the next life. */
export function chosenPair(): [WeaponId, WeaponId] {
  const raw = player.GetAttribute('Loadout');
  const [a, b] = typeIs(raw, 'string') ? (raw.split(',') as [string?, string?]) : [undefined, undefined];
  return isWeaponId(a) && isWeaponId(b) && a !== b ? [a, b] : [DEFAULT_LOADOUT[0], DEFAULT_LOADOUT[1]];
}

/** A weapon card's gold trim and star, once its owner has earned them (6.15). */
export function dressCard(card: GuiObject, id: WeaponId, owner: Player = player): void {
  const n = keepsakesOn(owner.GetAttribute(KEEPSAKE_ATTR), id);
  if (n >= 2) {
    const s = stroke(card, KEEPSAKE_GOLD, 2);
    s.Name = 'Trim';
  }
  if (n >= 3) {
    const star = make('Frame', { Name: 'Badge', BackgroundColor3: C.dark, BorderSizePixel: 0, AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -3, 0, 3), Size: UDim2.fromOffset(20, 20), ZIndex: card.ZIndex + 9 }, card);
    corner(star, 10);
    drawIcon(star, 'star', 17, KEEPSAKE_GOLD, C.dark);
  }
}
