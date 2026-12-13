import { onProfile } from '../onboarding';
import { Players, ReplicatedStorage, RunService, UserInputService } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import {
  RARITY_NAMES, RARITY_ODDS, RARITY_RGB, SLOTS, SLOT_NAMES, defaultItem, item, itemsIn, resetTimes,
  type Item, type ProfileView, type Rarity, type Slot,
} from 'shared/cosmetics';
import { matchState, remote } from 'shared/net';
import { statsTab } from './stats';
import { storeTab } from './store';
import { play } from '../sound';
import { isAction, onAction } from '../binds';
import { cardFrame } from '../cosmetics/cards';
import { itemIcon } from '../cosmetics/icons';
import { Wear } from '../cosmetics/wear';
import { reveal } from './reveal';
import { HERO_BACKDROP } from './icons';
import { AnimalRig, Move } from 'shared/rig';
import { heroStage, pickerStatus } from '../pickerStage';
import { seasonRoad } from './season';
import { lobbyStatus } from './lobby';
import { C, body, button, corner, make, popIn, screen, sign, stroke, ticket, title, tween, MOTION, LAYER } from './style';

/**
 * The locker (plan 11.13 to 11.16): try on and equip cosmetics with a live preview of your
 * animal, rarity frames on every item, the feed sack unboxing reveal, the season track drawn
 * as a farm road, today's challenges, and the level-up, challenge and season pop-ups.
 */

const player = Players.LocalPlayer;
const rgbOf = (c: readonly [number, number, number]) => Color3.fromRGB(c[0], c[1], c[2]);
const rarityColor = (r: Rarity) => rgbOf(RARITY_RGB[r]);

export const lockerStatus = { open: false };

let view: ProfileView | undefined;
const listeners: (() => void)[] = [];

/** A rarity frame: a coloured edge, and a slow shine on the rare ones. */
function rarityFrame(f: GuiObject, r: Rarity): void {
  const s = stroke(f, rarityColor(r), r >= 2 ? 4 : 3);
  s.Name = 'Rarity';
  if (r >= 2) {
    const g = make('UIGradient', {
      Color: new ColorSequence([
        new ColorSequenceKeypoint(0, rarityColor(r)),
        new ColorSequenceKeypoint(0.5, new Color3(1, 1, 1)),
        new ColorSequenceKeypoint(1, rarityColor(r)),
      ]),
    }, s);
    const spin = RunService.RenderStepped.Connect((dt) => {
      if (!g.Parent) return spin.Disconnect();
      g.Rotation = (g.Rotation + dt * (r === 3 ? 120 : 60)) % 360;
    });
  }
}

/**
 * An item card in the house art style (UI overhaul): a bright backdrop in the item's rarity
 * colour with a soft glow behind the picture and a glossy sheen, the rarity on a small dark tag,
 * and the name on a dark band along the foot, like the weapon cards.
 */
function itemCard(parent: Instance, it: Item, w: number, h: number, owned: boolean, equipped: boolean): TextButton {
  const tone = rarityColor(it.rarity);
  const b = make('TextButton', { BackgroundColor3: new Color3(1, 1, 1), BorderSizePixel: 0, AutoButtonColor: false, Text: '', Size: UDim2.fromOffset(w, h), ClipsDescendants: true }, parent);
  corner(b, 12);
  make('UIGradient', { Color: new ColorSequence(tone.Lerp(new Color3(1, 1, 1), 0.55), tone.Lerp(new Color3(0, 0, 0), 0.15)), Rotation: 90 }, b);
  rarityFrame(b, it.rarity);
  const glow = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: 0.35, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 0, 20 + (w - 14) / 2), Size: UDim2.fromOffset(w - 10, w - 10) }, b);
  corner(glow, 999);
  make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.5, 0.15), new NumberSequenceKeypoint(1, 1)]) }, glow);
  const pic = make('Frame', { BackgroundTransparency: 1, BorderSizePixel: 0, Position: new UDim2(0.5, 0, 0, 20), AnchorPoint: new Vector2(0.5, 0), Size: UDim2.fromOffset(w - 14, w - 14), ZIndex: 2 }, b);
  itemIcon(pic, it, w - 14);
  for (const d of pic.GetDescendants()) if (d.IsA('ViewportFrame')) {
    d.Ambient = Color3.fromRGB(205, 195, 185);
    d.LightColor = Color3.fromRGB(255, 244, 225);
    d.ZIndex = 2;
  }
  // Glossy sheen over the top half.
  const sheen = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: 0.82, BorderSizePixel: 0, Size: new UDim2(1, 0, 0.45, 0), ZIndex: 3 }, b);
  corner(sheen, 12);
  make('UIGradient', { Rotation: 90, Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 0.2), new NumberSequenceKeypoint(1, 1)]) }, sheen);
  // The rarity on a small dark tag.
  const tag = make('Frame', { BackgroundColor3: Color3.fromRGB(36, 22, 14), BackgroundTransparency: 0.15, BorderSizePixel: 0, Position: UDim2.fromOffset(6, 5), Size: UDim2.fromOffset(0, 16), AutomaticSize: Enum.AutomaticSize.X, ZIndex: 4 }, b);
  corner(tag, 8);
  make('UIPadding', { PaddingLeft: new UDim(0, 6), PaddingRight: new UDim(0, 6) }, tag);
  body(tag, { Text: RARITY_NAMES[it.rarity].upper(), AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 16), TextScaled: false, TextSize: 11, TextColor3: tone.Lerp(new Color3(1, 1, 1), 0.35), ZIndex: 5 });
  // The name on a dark band along the foot.
  const band = make('Frame', { BackgroundColor3: Color3.fromRGB(36, 22, 14), BackgroundTransparency: 0.1, BorderSizePixel: 0, AnchorPoint: new Vector2(0, 1), Position: UDim2.fromScale(0, 1), Size: new UDim2(1, 0, 0, 28), ZIndex: 4 }, b);
  corner(band, 12);
  make('Frame', { BackgroundColor3: band.BackgroundColor3, BackgroundTransparency: band.BackgroundTransparency, BorderSizePixel: 0, Size: new UDim2(1, 0, 0, 12), ZIndex: 4 }, band);
  body(band, { Text: it.name, Size: new UDim2(1, -10, 1, -6), Position: UDim2.fromOffset(5, 3), TextColor3: C.light, ZIndex: 5 });
  if (!owned) {
    const lock = make('Frame', { BackgroundColor3: Color3.fromRGB(20, 12, 8), BackgroundTransparency: 0.45, Size: UDim2.fromScale(1, 1), ZIndex: 6 }, b);
    corner(lock, 12);
    title(lock, { Text: '🔒', Size: UDim2.fromOffset(30, 30), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.42), ZIndex: 7 });
  }
  if (equipped) {
    const tick = make('Frame', { BackgroundColor3: C.hay, Size: UDim2.fromOffset(24, 24), AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -5, 0, 5), ZIndex: 7 }, b);
    corner(tick, 12);
    stroke(tick, Color3.fromRGB(70, 34, 14), 2, 0);
    title(tick, { Text: '✓', Size: UDim2.fromScale(0.8, 0.8), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), TextColor3: Color3.fromRGB(70, 34, 14), TextStrokeTransparency: 1, ZIndex: 8 });
  }
  return b;
}

// ---------------------------------------------------------------- live preview

/**
 * Your animal on a little stand, wearing what you have on: the Locker's try-on when the hero
 * stage isn't up (mid-match). Bright like the portraits: its own warm backdrop with a glow,
 * lit from the front, posed at rest (breathing and looking about) rather than in the model's
 * T-pose, and turning gently.
 */
class Preview {
  readonly frame: Frame;
  private readonly vp: ViewportFrame;
  private readonly world: WorldModel;
  private readonly back: UIGradient;
  private wear?: Wear;
  private rig?: AnimalRig;
  private animal?: AnimalId;
  private spin = 0;

  constructor(parent: Instance, size: UDim2, pos: UDim2) {
    this.frame = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BorderSizePixel: 0, Size: size, Position: pos, ClipsDescendants: true }, parent);
    corner(this.frame, 12);
    stroke(this.frame, C.hay, 2, 0.35);
    this.back = make('UIGradient', { Rotation: 90 }, this.frame);
    const glow = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: 0.3, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.45), Size: UDim2.fromScale(1.1, 0.8) }, this.frame);
    corner(glow, 999);
    make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.5, 0.2), new NumberSequenceKeypoint(1, 1)]) }, glow);
    this.vp = make('ViewportFrame', {
      BackgroundTransparency: 1, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1),
      Ambient: Color3.fromRGB(200, 190, 180), LightColor: Color3.fromRGB(255, 244, 225), LightDirection: new Vector3(-0.3, -0.6, -1),
    }, this.frame);
    this.world = make('WorldModel', {}, this.vp);
    const cam = make('Camera', { FieldOfView: 26 }, this.vp);
    this.vp.CurrentCamera = cam;
  }

  step(dt: number): void {
    const a = player.GetAttribute('Animal');
    const animal = (typeIs(a, 'string') ? a : 'Chicken') as AnimalId;
    if (animal !== this.animal) this.build(animal);
    this.spin += dt * 0.5;
    const body = this.world.FindFirstChild('Body', true) as MeshPart | undefined;
    if (body) {
      this.rig?.step({ dt, velocity: Vector3.zero, move: Move.Walk, grounded: true, aimYaw: 0, aimPitch: 0, rootYaw: 0, dead: false });
      const pose = this.rig?.body ?? new CFrame();
      body.CFrame = new CFrame(0, body.Size.Y / 2, 0).mul(CFrame.Angles(0, math.pi + math.sin(this.spin) * 0.6, 0)).mul(pose);
      const cam = this.vp.CurrentCamera!;
      const h = body.Size.Y;
      // From the front (+Z), level with the chest.
      cam.CFrame = CFrame.lookAt(new Vector3(0, h * 0.6, h * 3.4), new Vector3(0, h * 0.52, 0));
    }
    this.wear?.step(dt);
  }

  private build(animal: AnimalId): void {
    this.animal = animal;
    this.wear?.destroy();
    this.wear = undefined;
    this.rig = undefined;
    this.world.ClearAllChildren();
    const [top, bottom] = HERO_BACKDROP[animal];
    this.back.Color = new ColorSequence(top, bottom);
    const src = ReplicatedStorage.FindFirstChild('AnimalBodies')?.FindFirstChild(animal);
    if (!src) return;
    const m = src.Clone() as Instance;
    const mesh = (m.IsA('MeshPart') ? m : m.FindFirstChildWhichIsA('MeshPart', true)) as MeshPart | undefined;
    if (!mesh) return;
    mesh.Anchored = true;
    mesh.Name = 'Body';
    const holder = make('Model', { Name: 'Animal' }, this.world);
    mesh.Parent = holder;
    if (m !== mesh) m.Destroy();
    // A round stand of straw under the feet.
    const stand = make('Part', { Anchored: true, Shape: Enum.PartType.Cylinder, Size: new Vector3(0.6, mesh.Size.X * 1.4, mesh.Size.X * 1.4), CFrame: new CFrame(0, -0.3, 0).mul(CFrame.Angles(0, 0, math.pi / 2)), Color: Color3.fromRGB(176, 128, 84), Material: Enum.Material.Wood }, this.world);
    stand.Name = 'Stand';
    this.rig = new AnimalRig(animal, mesh, new CFrame(), 0);
    this.wear = Wear.forPlayer(mesh, animal, player);
  }
}

// ---------------------------------------------------------------- unboxing

function unbox(canvas: Frame, id: string, hold = 0): void {
  const it = item(id);
  // Opened in the lobby: it steps aside when PLAY takes you into the match.
  const fromLobby = lobbyStatus.open;
  if (it) reveal(canvas, it, hold, fromLobby ? () => !lobbyStatus.open : undefined);
}

// ---------------------------------------------------------------- pop-ups

function popups(canvas: Frame): void {
  const stack = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(360, 400), AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -16, 0, 120) }, canvas);
  make('UIListLayout', { Padding: new UDim(0, 8), SortOrder: Enum.SortOrder.LayoutOrder, HorizontalAlignment: Enum.HorizontalAlignment.Right }, stack);
  let order = 0;
  const toast = (head: string, line: string, accent: Color3, it?: Item) => {
    const t = ticket(stack, { Size: UDim2.fromOffset(340, 64), LayoutOrder: order++ }, accent);
    const x = it ? 78 : 22;
    if (it) {
      const pic = make('Frame', { BackgroundColor3: Color3.fromRGB(84, 58, 38), Size: UDim2.fromOffset(48, 48), Position: UDim2.fromOffset(22, 8) }, t);
      corner(pic, 8);
      rarityFrame(pic, it.rarity);
      itemIcon(pic, it, 48);
    }
    title(t, { Text: head, TextXAlignment: Enum.TextXAlignment.Left, Size: new UDim2(1, -x - 10, 0, 26), Position: UDim2.fromOffset(x, 6), TextColor3: accent, TextStrokeTransparency: 1 });
    body(t, { Text: line, TextXAlignment: Enum.TextXAlignment.Left, Size: new UDim2(1, -x - 10, 0, 22), Position: UDim2.fromOffset(x, 34), TextColor3: C.cream });
    popIn(t);
    task.delay(4.5, () => {
      tween(t, MOTION.FADE, { BackgroundTransparency: 1 });
      for (const d of t.GetDescendants()) {
        if (d.IsA('TextLabel')) tween(d, MOTION.FADE, { TextTransparency: 1 });
        else if (d.IsA('Frame')) tween(d, MOTION.FADE, { BackgroundTransparency: 1 });
        else if (d.IsA('UIStroke')) tween(d, MOTION.FADE, { Transparency: 1 });
        else if (d.IsA('ImageLabel') || d.IsA('ViewportFrame')) tween(d, MOTION.FADE, { ImageTransparency: 1 });
      }
      task.delay(0.25, () => t.Destroy());
    });
  };

  // The big level-up sign in the middle of the screen, with what the new level unlocked
  // (launch phase 8, item 21). Mid-match it waits for the match to end, so it never covers play.
  const showLevel = (level: number, unlocked: string, sacks: number) => {
    const it = unlocked !== '' ? item(unlocked) : undefined;
    const tall = it !== undefined || sacks > 0;
    const s = sign(canvas, { Size: UDim2.fromOffset(380, tall ? 196 : 130), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.3), ZIndex: 30 }, 2);
    title(s, { Text: 'LEVEL UP!', TextColor3: C.hay, Size: new UDim2(1, -20, 0, 48), Position: UDim2.fromOffset(10, 12), ZIndex: 31 });
    title(s, { Text: `${level}`, Size: new UDim2(1, -20, 0, 54), Position: UDim2.fromOffset(10, 62), ZIndex: 31 });
    if (tall) {
      if (it) {
        const pic = make('Frame', { BackgroundColor3: Color3.fromRGB(236, 222, 196), Size: UDim2.fromOffset(52, 52), Position: UDim2.fromOffset(24, 126), ZIndex: 31 }, s);
        corner(pic, 8);
        rarityFrame(pic, it.rarity);
        itemIcon(pic, it, 52);
      }
      body(s, {
        Text: it ? `Unlocked: ${it.name}` : `Unlocked: ${sacks} feed sack${sacks === 1 ? '' : 's'}`,
        TextXAlignment: it ? Enum.TextXAlignment.Left : Enum.TextXAlignment.Center, Size: new UDim2(1, it ? -100 : -20, 0, 30),
        Position: UDim2.fromOffset(it ? 88 : 10, 138), ZIndex: 31,
      });
    }
    popIn(s);
    task.delay(tall ? 3.6 : 2.6, () => {
      tween(s, MOTION.FADE, { Position: UDim2.fromScale(0.5, 0.24) });
      task.delay(0.2, () => s.Destroy());
    });
  };
  const state = matchState();
  const waiting: [number, string, number][] = [];
  const inMatch = () => state.GetAttribute('phase') === 'live' && player.GetAttribute('InLobby') !== true;
  const levelUp = (level: number, unlocked: string, sacks: number) => {
    if (inMatch()) waiting.push([level, unlocked, sacks]);
    else showLevel(level, unlocked, sacks);
  };
  state.GetAttributeChangedSignal('phase').Connect(() => {
    if (inMatch()) return;
    // Only the highest level reached shows the big sign; every unlock is in the toasts.
    const last = waiting[waiting.size() - 1];
    waiting.clear();
    if (last) task.delay(1.5, () => showLevel(last[0], last[1], last[2]));
  });

  // The season's end (item 26): what this player earned in it.
  const seasonEnd = (level: number, tiers: number, earned: string[]) => {
    const s = sign(canvas, { Size: UDim2.fromOffset(560, 300), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.45), ZIndex: 30 }, 3);
    title(s, { Text: 'SEASON OVER!', TextColor3: C.hay, Size: new UDim2(1, -20, 0, 44), Position: UDim2.fromOffset(10, 14), ZIndex: 31 });
    body(s, { Text: `You reached level ${level} and tier ${tiers} of the season road.`, Size: new UDim2(1, -40, 0, 24), Position: UDim2.fromOffset(20, 64), ZIndex: 31 });
    const row = make('Frame', { BackgroundTransparency: 1, Size: new UDim2(1, -40, 0, 140), Position: UDim2.fromOffset(20, 100), ZIndex: 31 }, s);
    make('UIGridLayout', { CellSize: UDim2.fromOffset(52, 52), CellPadding: UDim2.fromOffset(8, 8) }, row);
    for (const id of earned) {
      const it = item(id);
      if (!it) continue;
      const pic = make('Frame', { BackgroundColor3: Color3.fromRGB(236, 222, 196), ZIndex: 31 }, row);
      corner(pic, 8);
      rarityFrame(pic, it.rarity);
      itemIcon(pic, it, 52);
    }
    body(s, { Text: `${earned.size()} rewards earned, all yours to keep.`, Size: new UDim2(1, -40, 0, 24), Position: UDim2.fromOffset(20, 252), ZIndex: 31 });
    const ok = button(s, { Text: 'NICE!', AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -16, 1, -14), Size: UDim2.fromOffset(110, 40), ZIndex: 32 }, C.reward);
    ok.Activated.Connect(() => s.Destroy());
    popIn(s);
  };

  remote('Reward').OnClientEvent.Connect((kind: unknown, a: unknown, b: unknown, c: unknown) => {
    if (kind === 'level' && typeIs(a, 'number')) levelUp(a, typeIs(b, 'string') ? b : '', typeIs(c, 'number') ? c : 0);
    else if (kind === 'seasonEnd' && typeIs(a, 'number') && typeIs(b, 'number') && typeIs(c, 'table')) seasonEnd(a, b, c as string[]);
    else if (kind === 'pack' && typeIs(a, 'string')) {
      const got = typeIs(b, 'table') ? (b as string[]) : [];
      toast('THANK YOU!', got.size() > 0 ? `${a}: ${got.size()} new item${got.size() === 1 ? '' : 's'} in your locker` : `${a}: you had everything already`, C.reward, got[0] !== undefined ? item(got[0]) : undefined);
    } else if (kind === 'group' && typeIs(a, 'string')) toast('GROUP MEMBER', `${item(a)?.name ?? 'A name card'} unlocked. Thanks for joining!`, C.hayDark, item(a));
    else if (kind === 'invite' && typeIs(a, 'number')) toast('FRIEND BROUGHT!', `A friend you invited played a match: +${a} feed sack${a === 1 ? '' : 's'}`, C.reward);
    else if (kind === 'challenge' && typeIs(a, 'string')) toast('CHALLENGE DONE', `${a}  +${b} XP`, C.reward);
    else if (kind === 'tier' && typeIs(a, 'number')) {
      const it = typeIs(b, 'string') && b !== '' ? item(b) : undefined;
      const sacks = typeIs(c, 'number') ? c : 0;
      toast(`SEASON ROAD ${a}`, it ? `${it.name} unlocked` : `${sacks} feed sack${sacks === 1 ? '' : 's'}`, C.hayDark, it);
    } else if (kind === 'round' && typeIs(a, 'table')) {
      let total = 0;
      const bits: string[] = [];
      for (const [name, n] of a as [string, number][]) {
        total += n;
        bits.push(`${name} ${n}`);
      }
      toast(`+${total} XP`, bits.join('  ·  '), C.barn);
    }
  });
}



// ---------------------------------------------------------------- challenges

/** "in 5h 12m" / "in 3 days" until an os.time. */
function timeTo(t: number): string {
  const s = math.max(0, t - os.time());
  if (s >= 86400 * 2) return `in ${math.floor(s / 86400)} days`;
  const h = math.floor(s / 3600);
  return h > 0 ? `in ${h}h ${math.floor((s % 3600) / 60)}m` : `in ${math.max(1, math.floor(s / 60))}m`;
}

/** The reset as this player's own clock shows it (launch phase 8, item 22). */
function localTime(t: number, withDay: boolean): string {
  const d = DateTime.fromUnixTimestamp(t);
  return withDay ? d.FormatLocalTime('dddd LT', 'en-us') : d.FormatLocalTime('LT', 'en-us');
}

function challengeList(parent: Frame, v: ProfileView): void {
  const resets = resetTimes(os.time());
  title(parent, { Text: "TODAY'S CHALLENGES", TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(600, 30), Position: UDim2.fromOffset(4, 0), TextColor3: C.hay });
  body(parent, {
    Text: `New ones at ${localTime(resets.daily, false)} your time (${timeTo(resets.daily)}). Each gives XP towards your level and the season road.`,
    TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(900, 20), Position: UDim2.fromOffset(4, 34), TextColor3: C.cream,
  });
  const row = (c: ProfileView['challenges'][number], y: number) => {
    const t = ticket(parent, { Size: new UDim2(1, -20, 0, 70), Position: UDim2.fromOffset(10, y) }, c.done ? C.reward : C.hay);
    title(t, { Text: c.text, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.light, TextStrokeTransparency: 1, Size: new UDim2(1, -200, 0, 28), Position: UDim2.fromOffset(28, 6) });
    const bar = make('Frame', { BackgroundColor3: Color3.fromRGB(16, 10, 6), BackgroundTransparency: 0.2, BorderSizePixel: 0, Size: new UDim2(1, -200, 0, 18), Position: UDim2.fromOffset(28, 42) }, t);
    corner(bar, 9);
    const fill = make('Frame', { BackgroundColor3: c.done ? C.reward : C.hay, BorderSizePixel: 0, Size: UDim2.fromScale(math.clamp(c.progress / math.max(c.goal, 1), 0, 1), 1) }, bar);
    corner(fill, 9);
    body(t, { Text: c.done ? 'Done!' : `${math.floor(c.progress)} / ${c.goal}`, Size: UDim2.fromOffset(120, 22), AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -20, 0, 40), TextColor3: C.cream });
    title(t, { Text: `+${c.xp} XP`, Size: UDim2.fromOffset(120, 28), AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -20, 0, 6), TextColor3: C.hay, TextStrokeTransparency: 1 });
  };
  v.challenges.forEach((c, i) => row(c, 64 + i * 78));
  // This week's (item 23): bigger goals for anyone who can't play every day.
  const wy = 64 + v.challenges.size() * 78 + 6;
  title(parent, { Text: "THIS WEEK'S CHALLENGES", TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(400, 28), Position: UDim2.fromOffset(4, wy), TextColor3: C.hay });
  body(parent, {
    Text: `New ones ${localTime(resets.weekly, true)} (${timeTo(resets.weekly)})`,
    TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(600, 20), Position: UDim2.fromOffset(410, wy + 6), TextColor3: C.cream,
  });
  (v.weekly ?? []).forEach((c, i) => row(c, wy + 36 + i * 78));
}

// ---------------------------------------------------------------- the locker

type Tab = 'LOCKER' | 'SEASON' | 'CHALLENGES' | 'STATS' | 'STORE';

export function startLocker(): void {
  const canvas = screen('Locker', LAYER.locker);
  // Pop-ups and the unboxing draw on their own layer, above every menu and the news board (UI audit C58).
  const rewards = screen('Rewards', LAYER.rewards);
  popups(rewards);

  const open = button(canvas, { Text: 'LOCKER', Size: UDim2.fromOffset(100, 40), Position: UDim2.fromOffset(56, 10), TextColor3: C.light }, C.wood);
  // Your level, on the button's corner and clear of its lettering (UI audit C14); the button's
  // padding shifts children in, hence the offsets.
  const lvlBadge = make('Frame', { BackgroundColor3: C.hay, Size: UDim2.fromOffset(28, 28), AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(1, 16, 0, -8), ZIndex: 3 }, open);
  corner(lvlBadge, 14);
  stroke(lvlBadge, C.dark, 2, 0.2);
  const lvlText = title(lvlBadge, { Text: '1', Size: UDim2.fromScale(0.8, 0.8), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: 4 });

  const panel = sign(canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(1120, 640), Visible: false }, 7);
  const close = button(panel, { Text: 'X', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -12, 0, 12), Size: UDim2.fromOffset(36, 36) }, C.cream);

  // Header: tabs, level and XP, feed sacks.
  let tab: Tab = 'LOCKER';
  const tabs = new Map<Tab, TextButton>();
  (['LOCKER', 'SEASON', 'CHALLENGES', 'STATS', 'STORE'] as Tab[]).forEach((t, i) => {
    // Five tabs to the left of the level: widths to fit each word.
    const xs = [20, 110, 200, 314, 394];
    const ws = [84, 84, 108, 74, 74];
    const b = button(panel, { Text: t, Position: UDim2.fromOffset(xs[i], 14), Size: UDim2.fromOffset(ws[i], 40), TextSize: 15 }, C.cream);
    b.Activated.Connect(() => {
      tab = t;
      build();
    });
    tabs.set(t, b);
  });
  const lvl = title(panel, { Text: 'LEVEL 1', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(130, 26), Position: UDim2.fromOffset(520, 12), TextColor3: C.hay });
  const xpBar = make('Frame', { BackgroundColor3: C.woodDark, BorderSizePixel: 0, Size: UDim2.fromOffset(220, 14), Position: UDim2.fromOffset(520, 42) }, panel);
  corner(xpBar, 7);
  const xpFill = make('Frame', { BackgroundColor3: C.hay, BorderSizePixel: 0, Size: UDim2.fromScale(0, 1) }, xpBar);
  corner(xpFill, 7);
  const xpText = body(panel, { Text: '', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(100, 16), Position: UDim2.fromOffset(650, 18), TextColor3: C.cream });
  const sacks = title(panel, { Text: '🌾 × 0', Size: UDim2.fromOffset(110, 30), Position: UDim2.fromOffset(770, 16), TextColor3: C.light });
  const openSack = button(panel, { Text: 'OPEN SACK', Size: UDim2.fromOffset(150, 40), Position: UDim2.fromOffset(888, 12) }, C.reward);
  openSack.Activated.Connect(() => {
    if (view && view.profile.sacks > 0) remote('OpenSack').FireServer();
  });

  // Feed sack odds, always on show (item 173): sacks are only earned, never sold, but the odds
  // are still printed.
  body(panel, {
    Text: `Sack odds: ${RARITY_NAMES.map((n, i) => `${n} ${RARITY_ODDS[i]}%`).join(' · ')}`,
    Size: UDim2.fromOffset(300, 14), Position: UDim2.fromOffset(738, 54), TextSize: 12, TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Right,
  });
  const content = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(20, 72), Size: new UDim2(1, -40, 1, -92) }, panel);

  // Locker tab parts that live between rebuilds.
  let slot: Slot = 'hat';
  let preview: Preview | undefined;

  // The try-on window (see build): the sign's own boards hide (its rim and nails stay), and boards are laid
  // round the window instead, so the stage shows through it.
  const stage = heroStage();
  let stageFraming: typeof stage.framing | undefined;
  const boards: Frame[] = [];
  const signParts = panel.GetChildren().filter((c) => c.Name === 'Seam' || c.IsA('UIGradient'));
  const stageMode = (on: boolean) => {
    if (!on && stageFraming !== undefined) {
      if (stage.framing === 'window') stage.framing = stageFraming;
      stage.window = undefined;
      stageFraming = undefined;
    } else if (on && stageFraming === undefined) stageFraming = stage.framing === 'window' ? 'lobby' : stage.framing;
    panel.BackgroundTransparency = on ? 1 : 0;
    for (const c of signParts) {
      if (c.IsA('GuiObject')) c.Visible = !on;
      else if (c.IsA('UIGradient')) c.Enabled = !on;
    }
    if (on && boards.size() === 0) {
      // Header across the top, the slots and items to the right, and a sill under the window.
      const header = sign(panel, { Name: 'Board', Size: new UDim2(1, 0, 0, 72), ZIndex: 0 }, 1);
      const right = sign(panel, { Name: 'Board', Position: UDim2.fromOffset(328, 64), Size: new UDim2(1, -328, 1, -64), ZIndex: 0 }, 3);
      const sill = sign(panel, { Name: 'Board', Position: UDim2.fromOffset(0, 498), Size: UDim2.fromOffset(340, 142), ZIndex: 0 }, 1);
      const left = sign(panel, { Name: 'Board', Position: UDim2.fromOffset(0, 64), Size: UDim2.fromOffset(20, 440), ZIndex: 0 }, 1);
      for (const b of [header, right, sill, left]) {
        for (const d of b.GetDescendants()) if (d.IsA('UIStroke')) d.Enabled = false;
        for (const d of b.GetChildren()) if (d.Name === 'Nail') d.Destroy();
        boards.push(b);
      }
    }
    for (const b of boards) b.Visible = on;
  };

  const header = () => {
    if (!view) return;
    lvl.Text = `LEVEL ${view.level}`;
    lvlText.Text = `${view.level}`;
    xpFill.Size = UDim2.fromScale(math.clamp(view.into / math.max(view.need, 1), 0, 1), 1);
    xpText.Text = `${view.into} / ${view.need} XP`;
    sacks.Text = `🌾 × ${view.profile.sacks}`;
    openSack.AutoButtonColor = view.profile.sacks > 0;
    openSack.BackgroundColor3 = view.profile.sacks > 0 ? C.reward : C.secondary;
    for (const [t, b] of tabs) b.BackgroundColor3 = t === tab ? C.hay : C.cream;
  };

  const build = () => {
    header();
    content.ClearAllChildren();
    preview = undefined;
    stageMode(false);
    if (!view) {
      body(content, { Text: 'Loading your locker…', Size: UDim2.fromOffset(400, 30), TextColor3: C.cream });
      return;
    }
    if (tab === 'SEASON') return seasonRoad(content, view);
    if (tab === 'CHALLENGES') return challengeList(content, view);
    if (tab === 'STATS') return statsTab(content, view);
    if (tab === 'STORE') return storeTab(content, view);

    // Try-on on the left. In the lobby the hero stage is already up behind the menus, so the
    // panel opens a window onto it and your animal stands there at full game quality, wearing
    // what you pick; mid-match it's a small live preview instead.
    if (stage && pickerStatus.open) {
      stageMode(true);
      const win = make('Frame', { Name: 'Window', BackgroundTransparency: 1, Size: UDim2.fromOffset(300, 420) }, content);
      corner(win, 12);
      stroke(win, C.hay, 2, 0.35);
      stage.window = win;
      stage.framing = 'window';
    } else preview = new Preview(content, UDim2.fromOffset(300, 420), UDim2.fromOffset(0, 0));
    const card = cardFrame(content, view.profile.equipped.card ?? defaultItem('card'), { Size: UDim2.fromOffset(300, 70), Position: UDim2.fromOffset(0, 432) });
    corner(card, 10);
    stroke(card, C.cream, 3);
    title(card, { Text: player.DisplayName, TextXAlignment: Enum.TextXAlignment.Left, Size: new UDim2(1, -70, 0, 34), Position: UDim2.fromOffset(12, 6), ZIndex: 5 });
    title(card, { Text: `LEVEL ${view.level}`, TextXAlignment: Enum.TextXAlignment.Left, Size: new UDim2(1, -70, 0, 20), Position: UDim2.fromOffset(12, 42), TextColor3: C.hay, ZIndex: 5 });

    // Slots down the middle.
    SLOTS.forEach((s, i) => {
      const b = button(content, { Text: SLOT_NAMES[s].upper(), Size: UDim2.fromOffset(160, 36), Position: UDim2.fromOffset(316, i * 42) }, s === slot ? C.hay : C.cream);
      b.Activated.Connect(() => {
        slot = s;
        build();
      });
    });

    // The items in this slot.
    const grid = make('ScrollingFrame', {
      BackgroundColor3: C.woodDark, BackgroundTransparency: 0.4, BorderSizePixel: 0, Position: UDim2.fromOffset(492, 0), Size: new UDim2(1, -492, 1, 0),
      CanvasSize: UDim2.fromOffset(0, 0), AutomaticCanvasSize: Enum.AutomaticSize.Y, ScrollBarThickness: 8, ScrollBarImageColor3: C.cream,
    }, content);
    corner(grid, 10);
    make('UIPadding', { PaddingTop: new UDim(0, 12), PaddingLeft: new UDim(0, 12), PaddingRight: new UDim(0, 12), PaddingBottom: new UDim(0, 12) }, grid);
    make('UIGridLayout', { CellSize: UDim2.fromOffset(110, 148), CellPadding: UDim2.fromOffset(12, 12), SortOrder: Enum.SortOrder.LayoutOrder }, grid);
    const on = view.profile.equipped[slot] ?? defaultItem(slot);
    const owned = new Set(view.profile.owned);
    itemsIn(slot).forEach((it, i) => {
      const c = itemCard(grid, it, 110, 148, owned.has(it.id), it.id === on);
      c.LayoutOrder = (owned.has(it.id) ? 0 : 100) + it.rarity * 20 + i;
      c.Activated.Connect(() => {
        if (!owned.has(it.id)) return;
        remote('Equip').FireServer(it.slot, it.id);
        play('equip');
        if (it.slot === 'emote') remote('Emote').FireServer(it.id);
      });
    });
  };

  const toggle = () => {
    lockerStatus.open = !lockerStatus.open;
    panel.Visible = lockerStatus.open;
    if (lockerStatus.open) {
      build();
      popIn(panel);
    } else stageMode(false);
  };
  open.Activated.Connect(toggle);
  close.Activated.Connect(toggle);
  UserInputService.InputBegan.Connect((input, processed) => {
    // Escape or B closes it even when Roblox has also seen the key (launch phase 4, item 155).
    if (lockerStatus.open && (input.KeyCode === Enum.KeyCode.Escape || input.KeyCode === Enum.KeyCode.ButtonB)) return toggle();
    if (processed) return;
    if (isAction(input, 'locker')) toggle();
  });

  // In Studio, DevLocker ("TAB" or "LOCKER:slot") opens the locker and DevUnbox plays a reveal,
  // to look at them from a script.
  if (RunService.IsStudio())
    player.AttributeChanged.Connect((name) => {
      const v = player.GetAttribute(name);
      if (name === 'DevUnbox' && typeIs(v, 'string')) unbox(rewards, v.split(':')[0], v.find('slow')[0] !== undefined ? 8 : 0);
      if (name !== 'DevLocker') return;
      if (!typeIs(v, 'string')) {
        if (lockerStatus.open) toggle();
        return;
      }
      const [t, s] = v.split(':') as [string, string | undefined];
      tab = t as Tab;
      if (s !== undefined) slot = s as Slot;
      if (!lockerStatus.open) toggle();
      else build();
    });

  remote('Profile').OnClientEvent.Connect((v: unknown) => {
    view = v as ProfileView;
    onProfile(view);
    header();
    if (lockerStatus.open) build();
    listeners.forEach((f) => f());
  });
  remote('Unboxed').OnClientEvent.Connect((id: unknown) => {
    if (typeIs(id, 'string')) unbox(rewards, id);
  });

  // The emote key plays what you have in the emote slot.
  onAction('emote', () => {
    const v = player.GetAttribute('Cos_emote');
    remote('Emote').FireServer(typeIs(v, 'string') ? v : defaultItem('emote'));
  });

  RunService.RenderStepped.Connect((dt) => preview?.step(dt));
}
