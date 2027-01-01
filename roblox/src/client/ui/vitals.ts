import { flashScale } from '../fxbudget';
import type { AnimalId } from 'shared/animals';
import { healOf } from 'shared/kits';
import { WEAPONS, isWeaponId, type WeaponId } from 'shared/weapons';
import { Players, Workspace } from '@rbxts/services';
import { JET_COOL_SHARE } from 'shared/movement';
import { SHIELD_ATTR } from 'shared/match';
import { COMBAT_AT, RECOVER_DELAY } from 'shared/recovery';
import { moveStatus } from '../controller';
import { onFootNow } from '../foot';
import { modeId } from '../modes/kit';
import { play } from '../sound';
import { weaponStatus } from '../weapons';
import type { HudContext } from './context';
import { glyphIcon, weaponCard } from './icons';
import { heroPortrait, type Portrait } from './portrait';
import { KEEPSAKE_GOLD, dressCard } from './arms';
import { KEEPSAKE_ATTR, keepsakesOn } from 'shared/arsenal';
import { healthBand, stepChunk } from 'shared/hud';
import { C, DISPLAY, TYPE, corner, healthColor, make, popIn, stroke, title, isPhone } from './style';
import { drawIcon } from './draw';
import { keyCap } from './kit';
import { inputKind, keyLabel } from '../binds';
import { abilityState } from '../abilities';

/**
 * Bottom of the HUD (plan 9.04–9.06):
 * - Health: your hero's live face in a dark socket, ringed by health segments, green to red; it
 *   flinches and flashes red when hit, and the rim throbs red when low.
 * - Jetpack: a fuel bar that drains back into the jetpack icon at its left.
 * - Ammo: the weapon on a wide card in its own colour with its name on a band, the shots left big
 *   beside it and drawn as pips shaped like what it fires (eggs, kernels, peas…); big magazines
 *   show pips by tenths. The card kicks when you fire and fills a gold bar while reloading.
 * - Speed: a ring gauge right of the health number that fades in only when sliding or jetting fast.
 */

const ARC_SEGMENTS = 30;
const SPEED_SEGMENTS = 18;
/** The socket round your hero's face, the face itself, and the speed gauge, in pixels. */
const SOCKET = 128;
const FACE = 88;
const GAUGE = 84;
/** The weapon card. */
const CARD_W = 210;
const CARD_H = 88;
/** The ability's socket, and the pieces of its ring. */
const AB = 64;
const AB_SEGMENTS = 22;

/** What each weapon's pips look like: colour and shape. */
type PipShape = 'egg' | 'round' | 'kernel' | 'long' | 'drop' | 'bale';
const PIPS: Record<WeaponId, [Color3, PipShape]> = {
  EggLauncher: [C.cream, 'egg'],
  CornPopper: [Color3.fromRGB(255, 220, 90), 'kernel'],
  Thresher: [Color3.fromRGB(240, 200, 80), 'kernel'],
  PeaRailgun: [Color3.fromRGB(130, 210, 90), 'round'],
  TurnipSeeker: [Color3.fromRGB(200, 120, 200), 'egg'],
  PumpkinLobber: [Color3.fromRGB(245, 140, 40), 'round'],
  BigThump: [Color3.fromRGB(255, 230, 190), 'egg'],
  ChiliSizzler: [Color3.fromRGB(230, 60, 40), 'long'],
  SunflowerPip: [Color3.fromRGB(70, 60, 50), 'drop'],
  BeeZapper: [Color3.fromRGB(255, 210, 40), 'long'],
  PatchCan: [Color3.fromRGB(100, 180, 240), 'drop'],
  Haybaler: [Color3.fromRGB(226, 186, 92), 'bale'],
  StarCrossbow: [Color3.fromRGB(255, 226, 120), 'round'],
  DawnFlare: [Color3.fromRGB(255, 210, 150), 'round'],
};

function pip(parent: Instance, shape: PipShape, color: Color3, order: number): Frame {
  const size = shape === 'kernel' ? new Vector2(10, 12) : shape === 'long' ? new Vector2(7, 18) : shape === 'bale' ? new Vector2(16, 12) : shape === 'round' ? new Vector2(13, 13) : shape === 'drop' ? new Vector2(10, 14) : new Vector2(12, 16);
  const f = make('Frame', { Size: UDim2.fromOffset(size.X, size.Y), BackgroundColor3: color, BorderSizePixel: 0, LayoutOrder: order }, parent);
  corner(f, shape === 'bale' || shape === 'kernel' ? 3 : 99);
  stroke(f, C.dark, 1.5, 0.2);
  return f;
}


const JET_COLORS = new ColorSequence(Color3.fromRGB(255, 140, 40), Color3.fromRGB(255, 220, 110));
const HOT_COLORS = new ColorSequence(Color3.fromRGB(200, 40, 30), Color3.fromRGB(255, 90, 60));

/** Seconds a quiet part of the HUD waits before stepping back, and how faint it then is. */
const REST_AFTER = 4;
const REST = 0.6;
function rest(now: number, usedAt: number, dt: number): number {
  return os.clock() - usedAt < REST_AFTER ? math.max(0, now - dt * 8) : math.min(REST, now + dt * 1.5);
}

/** What someone you're watching carries (client/killcam.ts, AAA audit 8.12). */
export interface WatchedArms {
  slots: WeaponId[];
  ammo: Map<WeaponId, number>;
  reloading?: WeaponId;
  reloadAt: number;
}

export class Vitals {
  private readonly segs: Frame[] = [];
  private readonly badge: Frame;
  private badgeAnimal?: AnimalId;
  private readonly hpText: TextLabel;
  private readonly jetFill: Frame;
  private readonly jetIcon: Frame;
  private readonly rollIcon: Frame;
  private wasFoot = false;
  private readonly jetGlow: UIGradient;
  /** Overheated: a red bar, a mark at the half where it unlocks, and a word on the bar. */
  private readonly jetMark: Frame;
  private readonly jetHot: TextLabel;
  private wasHot = false;
  private wasHealing = false;
  private fuelSpent = false;
  private readonly shieldMark: TextLabel;
  private wasLow = false;
  private readonly healMark: Frame;
  private readonly hpScale: UIScale;
  private nextBeat = 0;
  private shownHp = 1;
  /** The health just lost, still showing pale until it drains (AAA audit 4.1). */
  private chunk = 1;
  private hitAt = 0;
  /** How far the corner groups have slid off, 0 to 1 (4.14). */
  private away = 0;
  /** The jet bar and the carried weapons step back when nothing is happening to them (4.15). */
  private readonly jetGroup: CanvasGroup;
  private jetAt = 0;
  private slotAt = 0;
  private readonly root: Frame;

  // Ammo.
  private readonly ammoRoot: Frame;
  private weaponBadge?: Frame;
  private badgeWeapon?: string;
  private arms?: WatchedArms;
  private watching = false;
  private readonly weaponName: TextLabel;
  private readonly pipRow: Frame;
  private readonly count: TextLabel;
  private readonly countOf: TextLabel;
  private readonly cardHolder: Frame;
  private readonly cardEdge: UIStroke;
  private readonly cardScale: UIScale;
  private readonly fireFlash: Frame;
  private readonly slotRow: CanvasGroup;
  private pipsFor?: string;
  private pips: Frame[] = [];
  private readonly reloadBar: Frame;
  private readonly hint: Frame;
  private lastAmmo = -1;

  // The hero's ability, beside the ammo (AAA audit 5.7).
  private readonly abSocket: Frame;
  private readonly abSegs: Frame[] = [];
  private readonly abScale: UIScale;
  private readonly abRim: UIStroke;
  private readonly abWait: TextLabel;
  private readonly abKey: Frame;
  private abIcon?: Frame;
  private abFor?: string;
  private abReady = true;
  private abFlash = 0;

  // Speed gauge.
  private readonly speedo: CanvasGroup;
  private readonly speedSegs: Frame[] = [];
  private speedShow = 0;

  // The face in its socket.
  private readonly socket: Frame;
  private readonly socketRim: UIStroke;
  private readonly hurtFlash: Frame;
  private face?: Portrait;
  private lastHp = 1;

  private canvasRef?: Frame;

  /**
   * Phones and tablets: the weapon and ammo panel sits just above the touch buttons rather than
   * under them (launch phase 3), wherever the player has moved the jet button.
   */
  private clearTouch(): void {
    const canvas = this.canvasRef;
    const touch = canvas?.FindFirstAncestorWhichIsA('PlayerGui')?.FindFirstChild('TouchControls') as ScreenGui | undefined;
    const jet = touch?.FindFirstChild('jet', true) as GuiObject | undefined;
    const fit = canvas?.FindFirstChild('Fit') as UIScale | undefined;
    if (!canvas || !jet || !fit) return;
    const bottom = canvas.AbsolutePosition.Y + canvas.AbsoluteSize.Y;
    const lift = math.max(14, (bottom - jet.AbsolutePosition.Y) / math.max(0.1, fit.Scale) + 8);
    this.ammoRoot.Position = new UDim2(1, -18, 1, -lift + this.away * 180);
  }

  constructor(canvas: Frame) {
    this.canvasRef = (canvas.FindFirstAncestor('Canvas') as Frame | undefined) ?? canvas;
    // Health and jet, bottom left (icon overhaul, phase 2): your hero's live face in a dark
    // socket, the health ring all round it, the number and the jet fuel beside it, and the speed
    // gauge further right, so nothing ever covers the face.
    this.root = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 18, 1, -14), Size: UDim2.fromOffset(370, 140) }, canvas);
    const centre = new Vector2(SOCKET / 2, 140 - SOCKET / 2);
    this.socket = make('Frame', { Size: UDim2.fromOffset(SOCKET, SOCKET), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromOffset(centre.X, centre.Y), BackgroundColor3: C.dark, BorderSizePixel: 0 }, this.root);
    corner(this.socket, SOCKET);
    this.socketRim = stroke(this.socket, C.cream, 3, 0.1);
    make('UIGradient', { Color: new ColorSequence(Color3.fromRGB(70, 52, 38), C.dark), Rotation: 90 }, this.socket);
    this.badge = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Size: UDim2.fromOffset(FACE, FACE), Position: UDim2.fromScale(0.5, 0.5), ZIndex: 2 }, this.socket);
    // A red flash over the face when hit.
    this.hurtFlash = make('Frame', { BackgroundColor3: C.bad, BackgroundTransparency: 1, Size: UDim2.fromOffset(FACE, FACE), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), BorderSizePixel: 0, ZIndex: 6 }, this.socket);
    corner(this.hurtFlash, FACE);
    // The health ring: segments all the way round, filling clockwise from the top.
    const r = (FACE + SOCKET) / 4 + 1;
    for (let i = 0; i < ARC_SEGMENTS; i++) {
      const a = math.rad(90 - (360 * (i + 0.5)) / ARC_SEGMENTS);
      const at = new Vector2(SOCKET / 2, SOCKET / 2).add(new Vector2(math.cos(a), -math.sin(a)).mul(r));
      const seg = make('Frame', {
        AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromOffset(at.X, at.Y), Size: UDim2.fromOffset(9, 11),
        Rotation: 90 - math.deg(a), BackgroundColor3: C.good, BorderSizePixel: 0, ZIndex: 8,
      }, this.socket);
      corner(seg, 3);
      this.segs.push(seg);
    }
    // The number on its own: the ring and face already say it's health (UI audit D12).
    const x = SOCKET + 10;
    this.hpText = title(this.root, { Position: UDim2.fromOffset(x, 34), Size: UDim2.fromOffset(104, 52), TextXAlignment: Enum.TextXAlignment.Left });
    this.hpScale = make('UIScale', {}, this.hpText);
    // Healing: a green pill over the number, plain to see (UI audit D14).
    this.healMark = make('Frame', { BackgroundColor3: C.good, BorderSizePixel: 0, Position: UDim2.fromOffset(x, 8), Size: UDim2.fromOffset(0, 24), AutomaticSize: Enum.AutomaticSize.X, Visible: false }, this.root);
    corner(this.healMark, 12);
    stroke(this.healMark, C.dark, 1.5, 0.3);
    make('UIPadding', { PaddingLeft: new UDim(0, 26), PaddingRight: new UDim(0, 10) }, this.healMark);
    const plus = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(-20, 4), Size: UDim2.fromOffset(16, 16) }, this.healMark);
    make('Frame', { BackgroundColor3: C.light, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(16, 5) }, plus);
    make('Frame', { BackgroundColor3: C.light, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(5, 16) }, plus);
    title(this.healMark, { Name: 'Words', Text: 'HEALING', AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 24), TextScaled: false, TextSize: TYPE.small, TextColor3: C.light, TextStrokeTransparency: 1 });

    // Spawn shield (UX audit M4): how long it lasts, and that firing ends it, where healing shows.
    this.shieldMark = title(this.root, {
      Position: UDim2.fromOffset(x, 8), Size: UDim2.fromOffset(0, 24), AutomaticSize: Enum.AutomaticSize.X, BackgroundColor3: C.hay, BackgroundTransparency: 0,
      TextScaled: false, TextSize: TYPE.small, TextColor3: C.dark, TextStrokeTransparency: 1, Visible: false,
    });
    corner(this.shieldMark, 12);
    stroke(this.shieldMark, C.dark, 1.5, 0.3);
    make('UIPadding', { PaddingLeft: new UDim(0, 10), PaddingRight: new UDim(0, 10) }, this.shieldMark);

    // Jet fuel: the jetpack on the left, a glossy capsule that drains back into it.
    this.jetGroup = make('CanvasGroup', { BackgroundTransparency: 1, Position: UDim2.fromOffset(x - 8, 88), Size: UDim2.fromOffset(220, 42) }, this.root);
    this.jetIcon = glyphIcon('jetpack', 34, this.jetGroup, C.dark);
    this.jetIcon.Position = UDim2.fromOffset(4, 4);
    this.rollIcon = drawIcon(this.jetGroup, 'slide', 28, C.light);
    this.rollIcon.AnchorPoint = Vector2.zero;
    this.rollIcon.Position = UDim2.fromOffset(2, 7);
    this.rollIcon.Visible = false;
    const back = make('Frame', { Position: UDim2.fromOffset(34, 12), Size: UDim2.fromOffset(176, 18), BackgroundColor3: C.dark, BackgroundTransparency: 0.15, BorderSizePixel: 0 }, this.jetGroup);
    corner(back, 9);
    stroke(back, C.cream, 2, 0.2);
    this.jetFill = make('Frame', { Size: UDim2.fromScale(1, 1), BackgroundColor3: C.warn, BorderSizePixel: 0 }, back);
    corner(this.jetFill, 9);
    this.jetGlow = make('UIGradient', { Color: JET_COLORS }, this.jetFill);
    const gloss = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: 0.65, Size: new UDim2(1, -8, 0.35, 0), Position: UDim2.fromOffset(4, 2), BorderSizePixel: 0, ZIndex: 2 }, this.jetFill);
    corner(gloss, 4);
    this.jetMark = make('Frame', { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(JET_COOL_SHARE, 0.5), Size: new UDim2(0, 3, 1, 6), BackgroundColor3: C.cream, BorderSizePixel: 0, Visible: false, ZIndex: 3 }, back);
    // Overheated: a red tag over the bar, big enough to see mid-flight (UI audit D11).
    this.jetHot = title(this.root, {
      Text: 'OVERHEATED', AnchorPoint: new Vector2(0.5, 1), Position: UDim2.fromOffset(x + 26 + 88, 96), Size: UDim2.fromOffset(150, 26),
      BackgroundColor3: C.bad, BackgroundTransparency: 0, TextColor3: C.light, Visible: false, ZIndex: 4,
    });
    corner(this.jetHot, 8);
    stroke(this.jetHot, C.dark, 2, 0.2);

    // Weapon and ammo, bottom right (icon overhaul, phase 3): the weapon on a wide card in its own
    // colour with its name on a dark band, the shots left big to its left with pips above, a bar
    // along the card that fills while reloading, and the carried weapons in a row underneath.
    this.ammoRoot = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -18, 1, -14), Size: UDim2.fromOffset(400, 132) }, canvas);
    this.cardHolder = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, 0, 0, 0), Size: UDim2.fromOffset(CARD_W, CARD_H) }, this.ammoRoot);
    this.cardScale = make('UIScale', {}, this.cardHolder);
    const frame = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: 6 }, this.cardHolder);
    corner(frame, 14);
    this.cardEdge = stroke(frame, C.cream, 3, 0.05);
    const band = make('Frame', { BackgroundColor3: C.dark, BackgroundTransparency: 0.25, AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 0, 1, 0), Size: new UDim2(1, 0, 0, isPhone() ? 29 : 24), BorderSizePixel: 0, ZIndex: 4 }, this.cardHolder);
    corner(band, 14);
    // Square off the band's top corners so it reads as a strip across the card's foot.
    make('Frame', { BackgroundColor3: C.dark, BackgroundTransparency: 0.25, Size: new UDim2(1, 0, 0, 12), BorderSizePixel: 0, ZIndex: 4 }, band);
    this.weaponName = title(band, { Position: UDim2.fromOffset(10, 2), Size: new UDim2(1, -20, 1, -4), TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 5 });
    this.reloadBar = make('Frame', { AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 0, 1, 0), Size: new UDim2(0, 0, 0, 5), BackgroundColor3: C.hay, BorderSizePixel: 0, Visible: false, ZIndex: 6 }, band);
    corner(this.reloadBar, 3);
    this.fireFlash = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), BorderSizePixel: 0, ZIndex: 5 }, this.cardHolder);
    corner(this.fireFlash, 14);
    // Shots left: the count big, the magazine small after it, the pips above.
    const left = -CARD_W - 12;
    this.pipRow = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, left, 0, 8), Size: UDim2.fromOffset(200, 20) }, this.ammoRoot);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Right, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 3), SortOrder: Enum.SortOrder.LayoutOrder }, this.pipRow);
    this.count = title(this.ammoRoot, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, left - 44, 0, 30), Size: UDim2.fromOffset(110, 56), TextXAlignment: Enum.TextXAlignment.Right });
    this.countOf = title(this.ammoRoot, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, left, 0, 50), Size: UDim2.fromOffset(42, 30), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.muted });
    // Low on shots: a key cap and the word, readable at a glance (UI audit D17).
    this.hint = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, left, 0, 90), Size: UDim2.fromOffset(170, 30), Visible: false }, this.ammoRoot);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Right, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 6), SortOrder: Enum.SortOrder.LayoutOrder }, this.hint);
    keyCap(this.hint, { LayoutOrder: 1, Name: 'Key' }, keyLabel('reload'));
    title(this.hint, { Name: 'Say', Text: 'RELOAD', LayoutOrder: 2, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 24), TextScaled: false, TextSize: TYPE.body, TextColor3: C.warn });
    this.slotRow = make('CanvasGroup', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, 4, 1, 4), Size: UDim2.fromOffset(CARD_W + 8, 42) }, this.ammoRoot);
    make('UIPadding', { PaddingRight: new UDim(0, 4) }, this.slotRow);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Right, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 6) }, this.slotRow);

    // The ability: its picture in a dark socket, ringed by the time left until it's back, with its key beside it. Above the
    // count, clear of the tip card in the middle.
    this.abSocket = make('Frame', { Name: 'Ability', AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, left - 16, 0, 2), Size: UDim2.fromOffset(AB, AB), BackgroundColor3: C.dark, BackgroundTransparency: 0.1, BorderSizePixel: 0 }, this.ammoRoot);
    corner(this.abSocket, AB);
    this.abRim = stroke(this.abSocket, C.cream, 2, 0.2);
    this.abScale = make('UIScale', {}, this.abSocket);
    for (let i = 0; i < AB_SEGMENTS; i++) {
      const a = math.rad(90 - (360 * (i + 0.5)) / AB_SEGMENTS);
      const seg = make('Frame', {
        AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromOffset(AB / 2 + math.cos(a) * (AB / 2 - 5), AB / 2 - math.sin(a) * (AB / 2 - 5)), Size: UDim2.fromOffset(6, 7),
        Rotation: 90 - math.deg(a), BackgroundColor3: C.hay, BorderSizePixel: 0, ZIndex: 3,
      }, this.abSocket);
      corner(seg, 2);
      this.abSegs.push(seg);
    }
    this.abWait = title(this.abSocket, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(40, 30), ZIndex: 6, Visible: false });
    this.abKey = keyCap(this.ammoRoot, { Name: 'AbilityKey', AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, left - 24 - AB, 0, 2 - AB / 2) }, keyLabel('ability'));

    // Speed gauge, right of the health number: it fades and slides in when you go fast. A ring of
    // segments fills from sky blue through hay to red, the number big in the middle.
    this.speedo = make('CanvasGroup', { BackgroundTransparency: 1, Position: UDim2.fromOffset(SOCKET + 118, 0), Size: UDim2.fromOffset(GAUGE, GAUGE), GroupTransparency: 1, Visible: false }, this.root);
    const dial = make('Frame', { BackgroundColor3: C.dark, BackgroundTransparency: 0.12, Size: UDim2.fromScale(1, 1), BorderSizePixel: 0 }, this.speedo);
    corner(dial, GAUGE);
    stroke(dial, C.cream, 2, 0.25);
    const gr = GAUGE / 2 - 9;
    for (let i = 0; i < SPEED_SEGMENTS; i++) {
      const a = math.rad(225 - (270 * (i + 0.5)) / SPEED_SEGMENTS);
      const at = new Vector2(GAUGE / 2, GAUGE / 2).add(new Vector2(math.cos(a), -math.sin(a)).mul(gr));
      const seg = make('Frame', {
        AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromOffset(at.X, at.Y), Size: UDim2.fromOffset(7, 9),
        Rotation: 90 - math.deg(a), BackgroundColor3: C.sky, BorderSizePixel: 0,
      }, this.speedo);
      corner(seg, 2);
      this.speedSegs.push(seg);
    }
    // No number (most players can't read "44"): the ring fills, with a speed mark in the middle (UI audit D18).
    drawIcon(this.speedo, 'slide', 34, C.light);
  }

  /**
   * Shown only for a live animal of your own: not while the farm loads (it read "Label" and a
   * red 100, playtest #13 and #14) and not while knocked out, where it sat under the spectate
   * bar's buttons (#113).
   */
  show(on: boolean): void {
    this.root.Visible = on;
    this.ammoRoot.Visible = on;
  }

  /** Slide the corners off the foot of the screen (1) or back (0). */
  slide(away: number): void {
    this.away = away;
    this.root.Position = new UDim2(0, 18, 1, -14 + away * 180);
    this.ammoRoot.Position = new UDim2(1, -18, 1, -14 + away * 180);
  }

  /** `arms` when it's someone else being watched: their health, weapon and ammo, and nothing that is only yours. */
  step(ctx: HudContext, arms?: WatchedArms, watching = false): void {
    this.arms = arms;
    this.watching = watching;
    this.clearTouch();
    // The face follows the animal you are.
    if (ctx.animal !== this.badgeAnimal) {
      this.badgeAnimal = ctx.animal;
      this.badge.ClearAllChildren();
      this.face = heroPortrait(ctx.animal, FACE, this.badge, undefined, true);
      popIn(this.face.frame);
    }
    const hp = ctx.hum ? math.clamp(ctx.hum.Health / math.max(1, ctx.hum.MaxHealth), 0, 1) : 0;
    // Hit: the face flinches and flashes red; a big hit rocks it harder.
    if (hp < this.lastHp - 0.005 && hp > 0) {
      this.face?.hit(this.lastHp - hp > 0.15);
      this.hurtFlash.BackgroundTransparency = flashScale() < 1 ? 0.75 : 0.45;
      this.hitAt = os.clock();
      // A big hit makes the number jump (AAA audit 4.1).
      if (this.lastHp - hp > 0.15) this.hpScale.Scale = 1.3;
    }
    this.lastHp = hp;
    this.hurtFlash.BackgroundTransparency = math.min(1, this.hurtFlash.BackgroundTransparency + ctx.dt * 2.5);
    // Lost health goes at once, leaving a pale chunk that drains after a moment; healing fills smoothly.
    this.shownHp = hp < this.shownHp ? hp : this.shownHp + (hp - this.shownHp) * math.min(1, ctx.dt * 10);
    this.chunk = stepChunk(this.chunk, this.shownHp, os.clock() - this.hitAt, ctx.dt);
    const pale = this.chunk * ARC_SEGMENTS;
    const lit = this.shownHp * ARC_SEGMENTS;
    const low = healthBand(hp) === 2;
    const beat = low ? (math.sin(os.clock() * 8) + 1) / 2 : 0;
    const color = healthColor(hp);
    this.segs.forEach((s, i) => {
      const on = math.clamp(lit - i, 0, 1);
      // Empty segments sink into the socket, so a third of a ring reads as a third (playtest #136).
      s.BackgroundColor3 = on > 0 ? color.Lerp(C.light, beat * 0.3) : Color3.fromRGB(40, 30, 24);
      s.BackgroundTransparency = on > 0 ? 1 - (0.35 + on * 0.65) : 0.6;
      const lost = math.clamp(pale - i, 0, 1);
      if (on < 1 && lost > on) {
        s.BackgroundColor3 = C.light;
        s.BackgroundTransparency = 1 - lost * 0.9;
      }
    });
    // Low health: the rim glows red with the heartbeat.
    this.socketRim.Color = low ? C.cream.Lerp(color, 0.5 + beat * 0.5) : C.cream;
    this.socketRim.Thickness = low ? 3 + beat * 2 : 3;
    this.hpText.Text = `${math.ceil(hp * (ctx.hum?.MaxHealth ?? 100))}`;
    // Recovering out of combat: a green "+" beside the number that pulses gently.
    const at = Players.LocalPlayer.GetAttribute(COMBAT_AT);
    const idle = typeIs(at, 'number') ? Workspace.GetServerTimeNow() - at : math.huge;
    const healing = !this.watching && hp > 0 && hp < 1 && idle >= RECOVER_DELAY;
    // Hurt and out of the fight: a count to when healing starts, so you know when it's safe (UX audit M11).
    const soon = !this.watching && hp > 0 && hp < 1 && idle >= 1.5 && idle < RECOVER_DELAY;
    const shield = ctx.character?.GetAttribute(SHIELD_ATTR);
    const shieldLeft = typeIs(shield, 'number') ? shield - Workspace.GetServerTimeNow() : 0;
    this.shieldMark.Visible = shieldLeft > 0 && hp > 0;
    if (this.shieldMark.Visible) this.shieldMark.Text = `SHIELD ${string.format('%.1f', shieldLeft)}s${modeId() === 'zombie_survival' ? '' : '  ·  FIRING ENDS IT'}`;
    this.healMark.Visible = (healing || soon) && !this.shieldMark.Visible;
    (this.healMark.FindFirstChild('Words') as TextLabel).Text = healing ? 'HEALING' : `HEALING IN ${math.ceil(RECOVER_DELAY - idle)}`;
    this.healMark.BackgroundColor3 = healing ? C.good : C.good.Lerp(C.dark, 0.45);
    if (healing && !this.wasHealing && ctx.alive) play('healStart');
    this.wasHealing = healing;
    if (healing) this.healMark.BackgroundTransparency = ((math.sin(os.clock() * 5) + 1) / 2) * 0.3;
    else this.healMark.BackgroundTransparency = 0.1;
    this.hpText.TextColor3 = low ? color.Lerp(C.light, beat * 0.4) : C.light;
    // Low health says so in more than colour (UI audit D13): the number thumps. The heart you hear is screenfx.ts's.
    const alive = ctx.alive && hp > 0 && !this.watching;
    if (low && alive && os.clock() >= this.nextBeat) {
      this.nextBeat = os.clock() + (hp <= 0.15 ? 0.6 : 0.9);
      this.hpScale.Scale = 1.18;
    }
    this.hpScale.Scale += (1 - this.hpScale.Scale) * math.min(1, ctx.dt * 8);

    // On foot in the city the bar is the wait for the next roll.
    const foot = onFootNow();
    const fuel = foot ? moveStatus.rollReady : math.clamp(moveStatus.energy / math.max(1, moveStatus.maxEnergy), 0, 1);
    this.jetFill.Size = UDim2.fromScale(fuel, 1);
    this.jetFill.BackgroundTransparency = moveStatus.thrusting ? 0 : 0.1;
    const hot = moveStatus.overheated && !foot;
    if (foot !== this.wasFoot) {
      this.wasFoot = foot;
      this.jetIcon.Visible = !foot;
      this.rollIcon.Visible = foot;
    }
    if (hot !== this.wasHot) {
      this.jetGlow.Color = hot ? HOT_COLORS : JET_COLORS;
      this.jetMark.Visible = hot;
      this.jetHot.Visible = hot;
      if (hot) {
        popIn(this.jetHot);
        play('jetHot');
      } else play('jetReady'); // working again (AAA audit 3.8)
      this.wasHot = hot;
    }
    // A soft click as the tank fills right up, if a good part of it had gone (AAA audit 3.8).
    if (fuel < 0.85) this.fuelSpent = true;
    else if (this.fuelSpent && fuel >= 0.999) {
      this.fuelSpent = false;
      if (ctx.alive) play('jetFull');
    }
    if (hot) this.jetFill.BackgroundTransparency = 0.15 + ((math.sin(os.clock() * 9) + 1) / 2) * 0.35;
    // Running low (UX audit M2): below a quarter while flying the bar flashes red (the beeps are
    // in music.ts), before it overheats rather than after.
    const lowFuel = !foot && !hot && fuel < 0.25 && (moveStatus.thrusting || ctx.hum?.FloorMaterial === Enum.Material.Air);
    if (lowFuel) {
      this.jetFill.BackgroundTransparency = ((math.sin(os.clock() * 14) + 1) / 2) * 0.6;
      this.jetGlow.Color = HOT_COLORS;
    } else if (this.wasLow && !hot) this.jetGlow.Color = JET_COLORS;
    this.wasLow = lowFuel;
    // Full and idle for a few seconds: the bar steps back until it's used again (AAA audit 4.15).
    if (fuel < 0.999 || moveStatus.thrusting || hot) this.jetAt = os.clock();
    this.jetGroup.GroupTransparency = this.watching ? 1 : rest(this.jetGroup.GroupTransparency, this.jetAt, ctx.dt);

    this.stepAmmo(ctx);
    this.stepAbility(ctx);
    this.stepSpeed(ctx);
  }

  private stepAmmo(ctx: HudContext): void {
    const theirs = this.watching ? this.arms : undefined;
    const held = this.watching ? ctx.character?.GetAttribute('Weapon') : weaponStatus.current;
    const id: WeaponId = isWeaponId(held) ? held : weaponStatus.current;
    const w = WEAPONS[id];
    const slots = theirs?.slots ?? (this.watching ? [w.id] : weaponStatus.slots);
    const key0 = `${w.id}:${slots.join(',')}`;
    if (key0 !== this.badgeWeapon) {
      this.badgeWeapon = key0;
      this.slotAt = os.clock();
      this.weaponBadge?.Destroy();
      this.weaponBadge = weaponCard(w.id, CARD_W, CARD_H, this.cardHolder);
      dressCard(this.weaponBadge, w.id);
      // The gold trim goes on the card's own frame, which would hide one underneath.
      this.cardEdge.Color = keepsakesOn(Players.LocalPlayer.GetAttribute(KEEPSAKE_ATTR), w.id) >= 2 ? KEEPSAKE_GOLD : C.cream;
      popIn(this.cardHolder);
      // The carried weapons as little weapon cards (UI audit D16): the one in hand bigger with a
      // gold edge, the other dimmed, so you can see what 2 or Q switches to.
      this.slotRow.GetChildren().forEach((c) => c.IsA('Frame') && c.Destroy());
      slots.forEach((id, i) => {
        const on = id === w.id;
        const s = weaponCard(id, on ? 60 : 52, on ? 34 : 30, this.slotRow, false, false);
        s.LayoutOrder = i;
        if (on) stroke(s, C.hay, 2);
        else {
          const dim = make('Frame', { Name: 'Dim', BackgroundColor3: C.dark, BackgroundTransparency: 0.45, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), ZIndex: 9 }, s);
          corner(dim, 14);
        }
      });
    }
    this.weaponName.Text = w.displayName.upper();
    const left = (this.watching ? theirs?.ammo.get(w.id) : weaponStatus.ammo.get(w.id)) ?? (this.watching ? w.magazine : 0);
    const reloading = this.watching ? theirs?.reloading === w.id : weaponStatus.reloading.get(w.id) === true;
    // Reloading: a gold bar fills along the foot of the card.
    const reloadFrom = (theirs ? theirs.reloadAt : weaponStatus.reloadAt.get(w.id)) ?? 0;
    this.slotAt = math.max(this.slotAt, weaponStatus.swapAt);
    this.slotRow.GroupTransparency = rest(this.slotRow.GroupTransparency, this.slotAt, ctx.dt);
    this.reloadBar.Visible = reloading;
    if (reloading) this.reloadBar.Size = new UDim2(math.clamp((os.clock() - reloadFrom) / math.max(0.1, w.reloadSeconds), 0, 1), 0, 0, 5);
    // Pips for small magazines, where you can count them; just the number for big ones (UI audit D15).
    // A healer with a single-shot crossbow counts her flares here instead: how many are ready, and how far along the next is.
    const healId = healOf(slots);
    const pipDef = healId !== undefined ? WEAPONS[healId] : w;
    const big = pipDef.magazine > 8;
    const key = `${pipDef.id}`;
    if (this.pipsFor !== key) {
      this.pipsFor = key;
      this.pipRow.GetChildren().forEach((c) => c.IsA('Frame') && c.Destroy());
      this.pips = [];
      const [color, shape] = PIPS[pipDef.id];
      const n = big ? 0 : pipDef.magazine;
      for (let i = 0; i < n; i++) this.pips.push(pip(this.pipRow, shape, color, n - i));
    }
    const shown = healId === undefined ? left : ((this.watching ? theirs?.ammo.get(healId) : weaponStatus.ammo.get(healId)) ?? 0);
    this.pips.forEach((p, i) => {
      const on = math.clamp(shown - i, 0, 1);
      // A heal still filling is plainly not ready yet: dim until it is whole.
      p.BackgroundTransparency = healId !== undefined && on < 1 ? 0.85 - on * 0.45 : on > 0 ? 1 - on : 0.85;
      (p.FindFirstChildOfClass('UIStroke') as UIStroke).Transparency = on > 0 ? 0.2 : 0.7;
    });
    // A shot: the card kicks and flashes, the spent pip pops.
    if (math.floor(left) < math.floor(this.lastAmmo) && this.lastAmmo >= 0) {
      this.cardScale.Scale = 1.06;
      this.fireFlash.BackgroundTransparency = 1 - 0.4 * flashScale();
      if (healId === undefined && this.pips[left] && !big) popIn(this.pips[math.min(left, this.pips.size() - 1)]);
    }
    this.cardScale.Scale += (1 - this.cardScale.Scale) * math.min(1, ctx.dt * 14);
    this.fireFlash.BackgroundTransparency = math.min(1, this.fireFlash.BackgroundTransparency + ctx.dt * 4);
    this.lastAmmo = left;
    this.count.Text = reloading ? '' : `${math.floor(left)}`;
    this.countOf.Text = reloading ? '' : `/${w.magazine}`;
    if (reloading) this.weaponName.Text = 'RELOADING…';
    this.count.Font = DISPLAY;
    // A one-shot gun (the railgun) is always on its last shot: no low-ammo nag for it.
    const lowAmmo = !reloading && left <= (w.magazine === 1 ? 0 : math.max(1, math.floor(w.magazine / 4)));
    const beat = lowAmmo ? (math.sin(os.clock() * (left === 0 ? 10 : 6)) + 1) / 2 : 0;
    this.count.TextColor3 = lowAmmo ? (left === 0 ? C.bad : C.warn).Lerp(C.light, beat * 0.35) : C.light;
    // A crossbow loads itself after every bolt: nothing to say.
    this.hint.Visible = lowAmmo && ctx.alive && !this.watching && healId === undefined;
    if (this.hint.Visible) {
      // The key can change (rebinding, or picking up a controller).
      const k = this.hint.FindFirstChild('Key')?.FindFirstChildWhichIsA('TextLabel');
      if (k) k.Text = keyLabel('reload');
      const say = this.hint.FindFirstChild('Say');
      if (say && say.IsA('TextLabel')) say.Text = 'RELOAD';
    }
  }

  private stepAbility(ctx: HudContext): void {
    // On a phone the button under the thumb says all this itself (touch.ts).
    const touch = inputKind() === 'touch';
    const off = touch || this.watching;
    this.abSocket.Visible = !off;
    this.abKey.Visible = !off;
    if (off) return;
    const ab = abilityState();
    const ready = ab.share >= 1;
    if (ab.def.id !== this.abFor) {
      this.abFor = ab.def.id;
      this.abIcon?.Destroy();
      this.abIcon = drawIcon(this.abSocket, ab.def.id, 34, C.light, C.dark);
      this.abReady = ready;
    }
    if (ready !== this.abReady) {
      this.abReady = ready;
      if (ready && ctx.alive) {
        this.abFlash = 1;
        this.abScale.Scale = 1.25;
        play('abilityReady');
      }
    }
    this.abFlash = math.max(0, this.abFlash - ctx.dt * 1.6);
    this.abScale.Scale += (1 - this.abScale.Scale) * math.min(1, ctx.dt * 9);
    // While it's going the ring runs down in gold; then it fills again as it comes back.
    const lit = (ab.active ? ab.going : ab.share) * AB_SEGMENTS;
    this.abSegs.forEach((s, i) => {
      const on = math.clamp(lit - i, 0, 1);
      s.BackgroundColor3 = ab.active || ready ? C.hay : C.cream;
      s.BackgroundTransparency = on > 0 ? 1 - (0.3 + on * 0.7) : 0.85;
    });
    this.abRim.Color = C.cream.Lerp(C.hay, math.max(this.abFlash, ab.active ? 1 : 0));
    this.abRim.Thickness = 2 + this.abFlash * 3;
    this.abWait.Visible = !ready && !ab.active;
    if (this.abWait.Visible) this.abWait.Text = `${math.ceil(ab.left)}`;
    if (this.abIcon) this.abIcon.Visible = ready || ab.active;
    const k = this.abKey.FindFirstChildWhichIsA('TextLabel');
    const label = keyLabel('ability');
    if (k && k.Text !== label) k.Text = label;
  }

  private stepSpeed(ctx: HudContext): void {
    const fast = ctx.alive && !this.watching && moveStatus.free && moveStatus.speed > 30;
    this.speedShow = math.clamp(this.speedShow + (fast ? ctx.dt * 4 : -ctx.dt * 2), 0, 1);
    this.speedo.Visible = this.speedShow > 0.01;
    this.speedo.GroupTransparency = 1 - this.speedShow;
    this.speedo.Position = UDim2.fromOffset(SOCKET + 118 - (1 - this.speedShow) * 24, 0);
    const k = math.clamp(moveStatus.speed / 160, 0, 1);
    const lit = k * SPEED_SEGMENTS;
    this.speedSegs.forEach((s, i) => {
      const on = math.clamp(lit - i, 0, 1);
      const t = i / (SPEED_SEGMENTS - 1);
      s.BackgroundColor3 = t < 0.5 ? C.sky.Lerp(C.hay, t * 2) : C.hay.Lerp(C.bad, (t - 0.5) * 2);
      s.BackgroundTransparency = on > 0 ? 1 - (0.3 + on * 0.7) : 0.82;
    });
  }

}
