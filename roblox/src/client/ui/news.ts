import { abilityState } from '../abilities';
import { moveStatus } from '../controller';
import { LOSING_STREAK, LOSING_TIPS, losingTip, type Fall, type LosingTip } from 'shared/losing';
import { flashScale } from '../fxbudget';
import { Players, UserInputService, Workspace } from '@rbxts/services';
import { ANIMAL_IDS, ANIMALS, type AnimalId } from 'shared/animals';
import { remote } from 'shared/net';
import { DEFAULT_LOADOUT, isWeaponId, WEAPONS, type WeaponId } from 'shared/weapons';
import { tipsFor } from 'first/tips';
import { play } from '../sound';
import type { HudContext } from './context';
import { BY_JOB, PAIR_NAMES, READY_NAMES, READY_PAIRS, SAVED_PAIRS, SHORT_NAME, chaseBeep, keepsakesOn, KEEPSAKE_ATTR, type SavedPair, type WeaponPair } from 'shared/arsenal';
import { KEEPSAKE_GOLD, chosenPair, dressCard, pairCards, savedPairs } from './arms';
import { heroPortrait } from './portrait';
import { latestProfile } from '../onboarding';
import { chasingUs, weaponStatus } from '../weapons';
import { animalIcon, glyphIcon, setSurround, weaponCard, weaponSilhouette } from './icons';
import { C, MOTION, body, button, hurtColor, corner, guiOf, isPhone, make, plate, popIn, sideColor, slideIn, stroke, matchColor, mySide, title, tween } from './style';
import { fighterById, playerById } from 'shared/roster';
import { inputKind, usingPad, keyLabel } from '../binds';
import type { BindAction } from 'shared/settings';
import { sideWords } from 'shared/sides';
import { playerSettings } from '../settings';
import { DAMAGE_INK, SILVER } from '../damagelook';
import { lineupStatus } from './lineup';
import { distanceText, hitHeight, streakName } from 'shared/hud';
import { drawIcon } from './draw';

/** The middle of a house plate's warm dark glass, behind the faces in the feed. */
const PILL = C.pill;

/**
 * Round news on the HUD (plan 9.08, 9.11–9.13):
 * - Kill feed: tickets down the right with each animal's icon, the weapon's icon between them,
 *   and a gold ticket when the knockout is yours (or you were the one knocked out).
 * - Damage direction: red wedges round the crosshair pointing to whoever hit you.
 * - Banners: announcer tickets for the first knockout, knockout streaks, the egg taken, the
 *   haystack moving and the final circle.
 * - Respawn screen: a countdown, why you fell (or a tip), a quick animal swap by click (not 1, 2
 *   and 3, which switch weapons the moment you're back: UX audit K6), where to come back, and a
 *   quick weapon swap (K20).
 */
const player = Players.LocalPlayer;

/**
 * The respawn tips: the shared list plus a few for this moment, with the player's own keys put
 * in (UX audit K8).
 */
function respawnTip(): string {
  const extra = [
    'Low on fuel? Land for a moment and the jetpack refills.',
    'Mud is slick when sliding but slow on foot.',
    'Teammates with a Patch Can can water you back to health.',
    'Fences and haybales break: cover is never safe for long.',
  ];
  const kind = inputKind();
  if (kind === 'keys') extra.push(`Swap weapons with ${keyLabel('slot1')} and ${keyLabel('slot2')}, or ${keyLabel('cycle')} for the last one.`);
  else if (kind === 'pad') extra.push(`Swap weapons with ${keyLabel('cycle')}.`);
  if (kind !== 'touch') extra.push(`Right up close, ${keyLabel('melee')} bonks for 30 damage.`);
  else extra.push('Right up close, tap BONK for 30 damage.');
  const all = [...tipsFor(kind, (a) => keyLabel(a as BindAction)), ...extra];
  return all[math.random(0, all.size() - 1)];
}

function animalOfId(userId: number): AnimalId {
  const p = playerById(userId);
  const a = p?.GetAttribute('Animal');
  return a === 'Pig' || a === 'Cow' || a === 'Violet' || a === 'Flint' ? a : 'Chicken';
}

/** A name for the feed, cut short with "…" so a long one can't push the line off the screen (UI audit D25). */
function nameOf(userId: number, max = 14): string {
  const n = playerById(userId)?.DisplayName ?? 'Someone';
  const [count] = utf8.len(n);
  if (!typeIs(count, 'number') || count <= max) return n;
  const cut = utf8.offset(n, max);
  return cut !== undefined ? `${n.sub(1, cut - 1)}…` : n;
}

/** A name on the dark feed: friend or foe colour, lightened to read, or gold for you, cream for the rest. */
function nameColor(userId: number): Color3 {
  const t = playerById(userId)?.GetAttribute('Team');
  const mine = player.GetAttribute('Team');
  if (userId === player.UserId) return C.hay;
  // Friend or foe, as on the name tags (playtest #186); lightened well past it, so blue reads
  // on the dark pills (UI audit D21).
  if (typeIs(t, 'number') && t >= 0) return sideColor(t === mine).Lerp(C.light, 0.5);
  return userId === player.UserId ? C.hay : C.light;
}

/** A damage mark round the crosshair: one for each attacker, pointing at where they last hit you from. */
interface Wedge {
  attacker: number;
  f: Frame;
  bar: Frame;
  from: Vector3;
  life: number;
  damage: number;
  /** Which arrow is drawn, when the hit came from well above or below. */
  height?: 'up' | 'down';
  arrow?: Frame;
}

/** The respawn card's width. */
const RESPAWN_W = 440;

export class News {
  private readonly feed: Frame;
  private order = 0;
  private readonly bannerHolder: Frame;
  private queue: [string, Color3, 'egg' | 'haystack' | 'twister' | 'crown' | 'crackedEgg'][] = [];
  private bannerBusy = false;
  private readonly wedges: Wedge[] = [];
  private readonly centre: Frame;
  /** A homing shot chasing you (launch phase 4, item 80): who fired it and until when to warn. */
  private lock?: { shooter: number; until: number; holder: Frame; label: TextLabel; beepAt: number; seenAt: number };

  // Respawn.
  private readonly respawn: Frame;
  private readonly respawnCount: TextLabel;
  private readonly respawnFill: Frame;
  private respawnFrom = 0;
  private readonly respawnTip: TextLabel;
  /** How to reach the menus with a mouse while waiting (the pointer is locked to aiming). */
  private readonly respawnKeys: TextLabel;
  private readonly loadoutButton: TextButton;
  /** The respawn screen is up (the mouse pointer is let out for its buttons; see hud.ts). */
  waiting = false;
  /** Opens the hero and loadout picker (set by hud.ts). */
  onLoadout = () => {};
  private readonly swaps = new Map<AnimalId, Frame>();
  /** Which animal you'll come back as, in words (UX audit K7). */
  private readonly backAs: TextLabel;
  /** Come back near your team or away from the fight (K9). */
  private readonly spawnButton: TextButton;
  /** The two weapons, each a button that says which one the grid changes (K20, AAA audit 6.8). */
  private readonly weaponSlots: { button: TextButton; icon?: Frame; name: TextLabel; shown?: WeaponId }[] = [];
  private readonly weaponCells = new Map<WeaponId, TextButton>();
  private readonly pairRow: Frame;
  /** Which hero, and which save of the profile, the row of pairs shows. */
  private pairsFor = '';
  /** The slot the next pick goes into. */
  private editing = 0;
  private loadout: [WeaponId, WeaponId] = [DEFAULT_LOADOUT[0], DEFAULT_LOADOUT[1]];
  private loadoutSendAt = 0;
  private wasDead = false;
  /** What knocked you out last, for the respawn card (UX audit K5). */
  private lastFall?: string;
  /** Knockouts taken since we last gave one, and the tips given this match (AAA audit 12.17). */
  private losses = 0;
  private gave = -1;
  private readonly given = new Set<LosingTip>();
  /** How we were doing a moment before, while still up. */
  private last = { still: false, reloading: false, overheated: false, power: false };
  /** Your knockouts in a row, to mark the streak ending (K17). */
  private myStreak = 0;

  constructor(canvas: Frame) {
    this.feed = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -14, 0, 14), Size: UDim2.fromOffset(330, 260) }, canvas);
    make('UIListLayout', { HorizontalAlignment: Enum.HorizontalAlignment.Right, Padding: new UDim(0, 4), SortOrder: Enum.SortOrder.LayoutOrder }, this.feed);

    this.bannerHolder = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 134), Size: UDim2.fromOffset(520, 70) }, canvas);
    // A banner already up when the team intro starts hides until the intro has gone.
    lineupStatus.onShow = () => {
      this.bannerHolder.Visible = false;
      task.delay(math.max(0, lineupStatus.until - os.clock()), () => (this.bannerHolder.Visible = true));
    };
    // Round the crosshair, which sits at the middle of the whole view (see feedback.ts).
    const whole = make('ScreenGui', { Name: 'CluckstormHurt', ResetOnSpawn: false, IgnoreGuiInset: true, ScreenInsets: Enum.ScreenInsets.None, DisplayOrder: 1 }, guiOf(canvas).Parent);
    this.centre = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(1, 1) }, whole);

    // A dark plate at the left, out of the way of the kill cam in the middle and its name band at
    // the foot (UI audit D38, D39).
    this.respawn = plate(canvas, { AnchorPoint: new Vector2(0, 0.5), Position: new UDim2(0, 20, 0.5, -50), Size: UDim2.fromOffset(RESPAWN_W, 462), Visible: false }, C.hay);
    const inner = RESPAWN_W - 32;
    title(this.respawn, { Position: UDim2.fromOffset(16, 10), Size: UDim2.fromOffset(200, 30), Text: 'BACK IN', TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
    this.respawnCount = title(this.respawn, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -16, 0, 4), Size: UDim2.fromOffset(120, 42), Text: '3', TextXAlignment: Enum.TextXAlignment.Right });
    // Time left as a bar that empties, readable at a glance (UI audit D43).
    const track = make('Frame', { BackgroundColor3: C.dark, BackgroundTransparency: 0.2, BorderSizePixel: 0, Position: UDim2.fromOffset(16, 48), Size: UDim2.fromOffset(inner, 8) }, this.respawn);
    corner(track, 4);
    this.respawnFill = make('Frame', { BackgroundColor3: C.hay, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1) }, track);
    corner(this.respawnFill, 4);
    this.respawnTip = body(this.respawn, { Position: UDim2.fromOffset(16, 60), Size: UDim2.fromOffset(inner, 36), TextColor3: C.cream, TextScaled: false, TextSize: 15, TextWrapped: true });
    // The same living portraits as hero select (AAA audit 6.9).
    ANIMAL_IDS.forEach((id, i) => {
      const slot = make('TextButton', { BackgroundTransparency: 1, Text: '', AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, (i - (ANIMAL_IDS.size() - 1) / 2) * 68, 0, 100), Size: UDim2.fromOffset(52, 52) }, this.respawn);
      const face = heroPortrait(id, 48, slot, C.dark, true);
      face.frame.Position = UDim2.fromOffset(2, 2);
      setSurround(face.frame, PILL);
      slot.Activated.Connect(() => {
        face.pick(true);
        this.choose(id);
      });
      this.swaps.set(id, face.frame);
    });
    this.backAs = title(this.respawn, { Position: UDim2.fromOffset(0, 156), Size: new UDim2(1, 0, 0, 18), TextScaled: false, TextSize: 15, TextColor3: C.hay, Text: '' });
    // Your two weapons: press one to say which the grid below changes (6.8).
    for (let i = 0; i < 2; i++) {
      const slot = make('TextButton', { BackgroundColor3: C.pill, AutoButtonColor: false, Text: '', Position: UDim2.fromOffset(16 + i * (inner / 2 + 2), 180), Size: UDim2.fromOffset(inner / 2 - 2, 48) }, this.respawn);
      corner(slot, 10);
      make('UIStroke', { Name: 'Edge', Thickness: 2, Color: C.cream, Transparency: 0.75, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, slot);
      const name = title(slot, { Position: UDim2.fromOffset(86, 0), Size: new UDim2(1, -92, 1, 0), TextScaled: false, TextSize: 17, TextXAlignment: Enum.TextXAlignment.Left });
      slot.Activated.Connect(() => {
        this.editing = i;
        this.showWeapons();
      });
      this.weaponSlots.push({ button: slot, name });
    }
    // Whole pairs first, the quickest choice: your own, or ready-made ones until you've saved some.
    this.pairRow = make('Frame', { Name: 'Pairs', BackgroundTransparency: 1, Position: UDim2.fromOffset(16, 236), Size: UDim2.fromOffset(inner, 54) }, this.respawn);
    // Every weapon in a small grid, sorted by job as in hero select.
    BY_JOB.forEach((id, i) => {
      const w = (inner - 25) / 6;
      const cell = make('TextButton', { Name: id, BackgroundColor3: C.pill, AutoButtonColor: false, Text: '', Position: UDim2.fromOffset(16 + (i % 6) * (w + 5), 298 + math.floor(i / 6) * 51), Size: UDim2.fromOffset(w, 46) }, this.respawn);
      corner(cell, 14);
      make('UIStroke', { Name: 'Edge', Thickness: 2, Color: C.dark, Transparency: 0.5, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, cell);
      weaponCard(id, w, 46, cell, false);
      const word = title(cell, { Text: SHORT_NAME[id], AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -1), Size: new UDim2(1, -4, 0, 14), TextScaled: false, TextSize: 12, TextStrokeTransparency: 1, ZIndex: 9 });
      make('UIStroke', { Thickness: 1.5, Color: C.dark, ApplyStrokeMode: Enum.ApplyStrokeMode.Contextual }, word);
      cell.Activated.Connect(() => this.pickWeapon(id));
      this.weaponCells.set(id, cell);
    });
    // The full hero select; the new weapons (and any new animal) are yours from the next spawn.
    this.loadoutButton = button(this.respawn, { Text: 'HERO SELECT', Position: UDim2.fromOffset(16, 404), Size: UDim2.fromOffset(inner / 2 - 4, 34), TextSize: 14 }, C.hay);
    new Instance('UITextSizeConstraint', this.loadoutButton).MaxTextSize = 15;
    this.loadoutButton.Activated.Connect(() => this.onLoadout());
    this.spawnButton = button(this.respawn, { Text: '', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -16, 0, 404), Size: UDim2.fromOffset(inner / 2 - 4, 34), TextSize: 14 }, C.secondary);
    new Instance('UITextSizeConstraint', this.spawnButton).MaxTextSize = 15;
    this.spawnButton.Activated.Connect(() => {
      const pick = player.GetAttribute('SpawnPick') === 'team' ? 'safe' : 'team';
      remote('SpawnPick').FireServer(pick);
      this.spawnButton.Text = pick === 'team' ? 'BACK: NEAR MY TEAM' : 'BACK: AWAY FROM FIGHTS';
    });
    this.respawnKeys = body(this.respawn, { Position: UDim2.fromOffset(16, 441), Size: UDim2.fromOffset(inner, 16), TextScaled: false, TextSize: 13, TextColor3: C.muted });

    remote('Announce').OnClientEvent.Connect((kind: unknown, ...args: unknown[]) => {
      if (kind === 'ko') {
        const assists = typeIs(args[5], 'table') ? (args[5] as defined[]).filter((v): v is number => typeIs(v, 'number')) : [];
        this.knockout(args[0] as number, args[1] as number, args[2], args[3] === true, (args[4] as number) ?? 0, assists);
      }
      else if (kind === 'banner') {
        const [style, text, team] = args as [string, string, number];
        const glyph = style === 'egg' || style === 'gold' ? 'egg' : style === 'hill' ? 'haystack' : 'twister';
        this.banner(sideWords(text, mySide()), team >= 0 ? matchColor(team, mySide()) : C.hay, glyph);
      }
    });
    remote('Feed').OnClientEvent.Connect((text: unknown) => {
      // Knockouts arrive as their own tickets; the rest is match news.
      // "Go!" and the countdown already show big in the middle; in the feed they only went stale (playtest #17, #44).
      if (!typeIs(text, 'string') || text === 'Go!' || text.find('starts in %d')[0] !== undefined || text.find('doors open in %d')[0] !== undefined) return;
      if (text.find('knocked out')[0] === undefined && text.find('got scrambled')[0] === undefined) this.newsLine(sideWords(text, mySide()));
    });
    remote('Projectile').OnClientEvent.Connect((shooter: unknown, id: unknown, _o: unknown, _d: unknown, target: unknown) => {
      if (target !== player.UserId || shooter === player.UserId || !typeIs(shooter, 'number') || !isWeaponId(id)) return;
      this.lockedOn(shooter, WEAPONS[id].lifetime);
    });
    remote('Explosion').OnClientEvent.Connect((at: unknown, id: unknown) => {
      // The chasing shot burst: the warning goes once it is near (or it was the only one).
      const me = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      if (this.lock && isWeaponId(id) && WEAPONS[id].homing !== undefined && typeIs(at, 'Vector3') && me && at.sub(me.Position).Magnitude < 40)
        this.lock.until = 0;
    });
    remote('Hit').OnClientEvent.Connect((attacker: unknown, victim: unknown, damage: unknown, kind: unknown) => {
      if (victim === player.UserId && attacker !== player.UserId && typeIs(attacker, 'number') && kind !== 'heal' && typeIs(damage, 'number'))
        this.hurtFrom(attacker, damage);
    });
  }

  /** Put a weapon in the slot being changed; picking what the other slot holds swaps the two. */
  private pickWeapon(id: WeaponId): void {
    const pair: [WeaponId, WeaponId] = [this.loadout[0], this.loadout[1]];
    const other = 1 - this.editing;
    if (pair[other] === id) pair[other] = pair[this.editing];
    pair[this.editing] = id;
    this.editing = other;
    this.carry(pair);
  }

  /** Carry these two from the next spawn: sent when the pressing stops. */
  private carry(pair: WeaponPair): void {
    this.loadout = [pair[0], pair[1]];
    play('swap');
    this.showWeapons();
    const stamp = ++this.loadoutSendAt;
    task.delay(0.25, () => {
      if (stamp === this.loadoutSendAt) remote('Loadout').FireServer(this.loadout[0], this.loadout[1]);
    });
  }

  private showWeapons(): void {
    this.weaponSlots.forEach((s, i) => {
      const id = this.loadout[i];
      if (s.shown !== id) {
        s.shown = id;
        s.icon?.Destroy();
        s.icon = weaponCard(id, 72, 40, s.button, false, false);
        s.icon.Position = UDim2.fromOffset(4, 4);
        dressCard(s.icon, id);
        s.name.Text = SHORT_NAME[id];
      }
      const edge = s.button.FindFirstChild('Edge') as UIStroke;
      edge.Color = i === this.editing ? C.hay : C.cream;
      edge.Transparency = i === this.editing ? 0 : 0.75;
    });
    for (const [id, cell] of this.weaponCells) {
      const on = this.loadout.includes(id);
      const edge = cell.FindFirstChild('Edge') as UIStroke;
      edge.Color = on ? C.hay : C.dark;
      edge.Thickness = on ? 3 : 2;
      edge.Transparency = on ? 0 : 0.5;
    }
    this.showPairs();
  }

  private showPairs(): void {
    const hero = animalOfId(player.UserId);
    const spots = savedPairs(hero);
    const kept: SavedPair[] = [];
    for (let i = 0; i < SAVED_PAIRS; i++) {
      const x = spots[i];
      if (x) kept.push(x);
    }
    const rows: [string, WeaponPair][] = kept.size() > 0 ? kept.map((x) => [PAIR_NAMES[x.name], x.weapons]) : READY_PAIRS[hero].map((x, i) => [READY_NAMES[i], x]);
    this.pairRow.ClearAllChildren();
    const w = (RESPAWN_W - 32 - 12) / 3;
    rows.forEach(([name, pair], i) => {
      const on = pair.every((x) => this.loadout.includes(x));
      const b = make('TextButton', { BackgroundColor3: C.pill, AutoButtonColor: false, Text: '', Position: UDim2.fromOffset(i * (w + 6), 0), Size: UDim2.fromOffset(w, 54) }, this.pairRow);
      corner(b, 10);
      make('UIStroke', { Thickness: 2, Color: on ? C.hay : C.cream, Transparency: on ? 0 : 0.75, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, b);
      title(b, { Text: name, Position: UDim2.fromOffset(0, 3), Size: new UDim2(1, 0, 0, 16), TextScaled: false, TextSize: 14, TextColor3: on ? C.hay : C.light });
      const cards = pairCards(b, pair, 58, 29);
      cards.AnchorPoint = new Vector2(0.5, 0);
      cards.Position = new UDim2(0.5, 0, 0, 21);
      b.Activated.Connect(() => this.carry(pair));
    });
  }

  private choose(id: AnimalId): void {
    remote('ChooseAnimal').FireServer(id);
    const icon = this.swaps.get(id);
    if (icon) popIn(icon);
  }

  /**
   * Too many lines: the oldest other people's knockout goes first, so match news (the circle
   * closing, the egg taken) and your own knockouts aren't pushed out in a big match (UX audit M12).
   */
  private trim(): void {
    const kids = (this.feed.GetChildren().filter((c) => c.IsA('Frame')) as Frame[]).sort((a, b) => a.LayoutOrder < b.LayoutOrder);
    // Five rows at most, so a big fight doesn't cover the corner of the view (playtest #74).
    if (kids.size() <= 5) return;
    const spare = kids.find((k) => k.GetAttribute('Spare') === true);
    (spare ?? kids[0]).Destroy();
  }

  private fadeOut(f: Frame, after: number): void {
    task.delay(after, () => {
      if (!f.Parent) return;
      tween(f, MOTION.FADE, { BackgroundTransparency: 1 });
      for (const d of f.GetDescendants()) {
        if (d.IsA('TextLabel')) tween(d, MOTION.FADE, { TextTransparency: 1, TextStrokeTransparency: 1 });
        else if (d.IsA('Frame')) tween(d, MOTION.FADE, { BackgroundTransparency: 1 });
        else if (d.IsA('ViewportFrame') || d.IsA('ImageLabel')) tween(d, MOTION.FADE, { ImageTransparency: 1 });
        else if (d.IsA('UIStroke')) tween(d, MOTION.FADE, { Transparency: 1 });
      }
      task.delay(0.25, () => f.Destroy());
    });
  }

  private knockout(attacker: number, victim: number, weapon: unknown, first: boolean, streak: number, assists: number[] = []): void {
    const helped = assists.includes(player.UserId);
    if (attacker === player.UserId && victim !== player.UserId) this.myStreak = streak;
    if (victim === player.UserId) {
      // A streak of three or more ending is worth a word (K17).
      if (this.myStreak >= 3) task.delay(0.6, () => this.banner(`STREAK ENDED AT ${this.myStreak}`, C.cream, 'crown', true));
      task.delay(0.7, () => (this.myStreak = 0));
      this.lastFall = this.whyFell(attacker, weapon);
    }
    if (helped) this.banner('+ASSIST', SILVER, 'crackedEgg', true);
    // The feed filter (Settings): only knockouts you were part of, or none at all.
    const filter = playerSettings().killFeed;
    const mine = attacker === player.UserId || victim === player.UserId || helped;
    if (filter === 'mine' && !mine) return;
    if (filter === 'team' && !mine) {
      const team = player.GetAttribute('Team');
      const ours = (id: number) => playerById(id)?.GetAttribute('Team') === team;
      if (!typeIs(team, 'number') || team < 0 || !(ours(attacker) || ours(victim))) return;
    }
    this.order++;
    // A dark pill (UI overhaul): the attacker's face and name in their colour, what did it, then
    // the victim's face and name. Your own knockouts get a full gold rim.
    const t = plate(this.feed, { Size: UDim2.fromOffset(0, 32), AutomaticSize: Enum.AutomaticSize.X, LayoutOrder: this.order }, attacker >= 0 ? nameColor(attacker) : C.creamDark);
    if (!mine) t.SetAttribute('Spare', true);
    if (mine) (t.FindFirstChild('Rim') as UIStroke).Transparency = 0;
    if (mine) (t.FindFirstChild('Rim') as UIStroke).Thickness = 2;
    const row = make('Frame', { BackgroundTransparency: 1, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 32), ZIndex: 3 }, t);
    make('UIPadding', { PaddingLeft: new UDim(0, 16), PaddingRight: new UDim(0, 10) }, row);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 6), SortOrder: Enum.SortOrder.LayoutOrder }, row);
    let n = 0;
    const word = (text: string, color: Color3) => title(row, { Text: text, TextColor3: color, TextStrokeTransparency: 0.4, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 20), TextScaled: false, TextSize: 17, LayoutOrder: n++, ZIndex: 3 });
    const face = (id: number) => {
      const f = animalIcon(animalOfId(id), 24, row, nameColor(id));
      f.LayoutOrder = n++;
      setSurround(f, PILL);
    };
    if (attacker >= 0) {
      face(attacker);
      word(nameOf(attacker), nameColor(attacker));
    }
    // The weapon as a flat silhouette in the attacker's colour (UI audit D22).
    if (isWeaponId(weapon)) {
      weaponSilhouette(weapon, 48, 22, row, attacker >= 0 ? nameColor(attacker) : C.light).LayoutOrder = n++;
      // A star for someone with 250 knockouts with that weapon (AAA audit 6.15).
      if (attacker >= 0 && keepsakesOn(playerById(attacker)?.GetAttribute(KEEPSAKE_ATTR), weapon) >= 3) {
        const star = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(16, 16), LayoutOrder: n++, ZIndex: 3 }, row);
        drawIcon(star, 'star', 16, KEEPSAKE_GOLD, C.dark);
      }
    }
    else if (weapon === 'Melee' || weapon === 'MudRush') word(weapon === 'Melee' ? 'BONK!' : 'MUD RUSH!', attacker >= 0 ? nameColor(attacker) : C.light);
    else glyphIcon('crackedEgg', 26, row, C.hay).LayoutOrder = n++;
    // What kind of hit (AAA audit 2.13), by shape as well as colour: a round dot for a blast, a diamond for energy.
    const kind = isWeaponId(weapon) ? WEAPONS[weapon].damageType : 'bullet';
    if (kind !== 'bullet') {
      const slot = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(12, 12), LayoutOrder: n++, ZIndex: 3 }, row);
      const dot = make('Frame', { BackgroundColor3: DAMAGE_INK[kind], BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(9, 9), Rotation: kind === 'energy' ? 45 : 0, ZIndex: 3 }, slot);
      if (kind === 'explosive') corner(dot, 5);
    }
    face(victim);
    word(nameOf(victim), victim === player.UserId ? C.hay : C.light);
    // Helpers (launch phase 4, item 79): "+1", or "+ you" when you were one of them.
    if (assists.size() > 0)
      // Says what the number is: helpers, not a score (playtest #73).
      word(helped ? (assists.size() > 1 ? `+ you +${assists.size() - 1}` : '+ you') : `+${assists.size()} helped`, C.hay);
    this.trim();
    slideIn(t, 'right');
    // Other people's knockouts go sooner than your own (playtest #74).
    this.fadeOut(t, mine ? 7 : 5);

    if (first) this.banner(`FIRST CLUCK: ${nameOf(attacker).upper()}`, C.hay, 'crackedEgg');
    if (attacker === player.UserId && streak >= 2) this.banner(streakName(streak), C.hay, 'crown');
    if (attacker === player.UserId && (isWeaponId(weapon) || weapon === 'Melee' || weapon === 'MudRush') && victim !== player.UserId && streak < 2 && !first) {
      // A quiet line for your own knockouts.
      this.banner(`KNOCKED OUT ${nameOf(victim).upper()}`, C.cream, 'crackedEgg', true);
    }
  }

  /** "Gravy got you with the Corn Popper from 11 m, 12 health left" (UX audit K5). */
  /** What happened, for choosing a tip. */
  private fall(ctx: HudContext): Fall {
    const how = player.GetAttribute('FellHow');
    const by = fighterById(player.GetAttribute('KnockedOutBy'));
    const hum = by?.Character?.FindFirstChildOfClass('Humanoid');
    const them = by?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const me = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const health = player.GetAttribute('KnockedOutHealth');
    return {
      how: how === 'self' || how === 'fall' || how === 'storm' ? how : 'shot',
      distance: them && me ? them.Position.sub(me.Position).Magnitude : undefined,
      still: this.last.still, reloading: this.last.reloading, overheated: this.last.overheated, powerReady: this.last.power,
      untouched: hum !== undefined && typeIs(health, 'number') && health >= hum.MaxHealth * 0.9,
      team: (ctx.mode?.teams ?? 0) > 0,
    };
  }

  private whyFell(attacker: number, weapon: unknown): string | undefined {
    // Knocked out with no one to blame: say what did it (UX audit K14).
    if (attacker < 0 || attacker === player.UserId) {
      const how = player.GetAttribute('FellHow');
      if (how === 'self') return 'Your own blast got you. Splash weapons hurt you too up close.';
      if (how === 'fall') return 'You fell off the farm. Jet back up before the tank runs dry.';
      if (how === 'storm') return 'The twister got you. Stay inside the circle.';
      return undefined;
    }
    const who = fighterById(attacker);
    const them = who?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const me = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const hum = who?.Character?.FindFirstChildOfClass('Humanoid');
    let line = `${nameOf(attacker, 18)} got you`;
    if (weapon === 'Melee') line += ' with a bonk';
    else if (weapon === 'MudRush') line += ' with a Mud Rush';
    else if (isWeaponId(weapon)) line += ` with the ${WEAPONS[weapon].displayName}`;
    if (them && me) line += ` from ${distanceText(them.Position.sub(me.Position).Magnitude)}`;
    if (hum && hum.Health > 0) line += `. They had ${math.ceil(hum.Health)} health left`;
    return `${line}.`;
  }

  private newsLine(text: string): void {
    this.order++;
    // The same dark pill as a knockout, with a picture of what happened, so match news isn't the
    // weaker line in the feed (UI audit D23). It wraps to two lines rather than running off the edge.
    const lower = text.lower();
    const glyph = lower.find('egg')[0] !== undefined ? 'egg' : lower.find('haystack')[0] !== undefined ? 'haystack' : lower.find('twister')[0] !== undefined ? 'twister' : 'flags';
    const t = plate(this.feed, { Size: UDim2.fromOffset(330, 0), AutomaticSize: Enum.AutomaticSize.Y, LayoutOrder: this.order }, C.hay);
    const ic = glyphIcon(glyph, 24, t, C.hay);
    ic.AnchorPoint = new Vector2(0, 0.5);
    ic.Position = new UDim2(0, 16, 0.5, 0);
    setSurround(ic, PILL);
    const line = title(t, {
      Text: text, Position: UDim2.fromOffset(46, 0), Size: new UDim2(1, -56, 0, 0), AutomaticSize: Enum.AutomaticSize.Y, TextWrapped: true,
      TextScaled: false, TextSize: 16, TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 3,
    });
    make('UIPadding', { PaddingTop: new UDim(0, 6), PaddingBottom: new UDim(0, 6) }, line);
    this.trim();
    slideIn(t, 'right');
    this.fadeOut(t, 6);
  }

  /** Queue an announcer banner; they play one after another. Small ones are short. */
  banner(text: string, color: Color3, glyph: 'egg' | 'haystack' | 'twister' | 'crown' | 'crackedEgg', small = false): void {
    if (small && this.queue.size() > 0) return;
    this.queue.push([text, color, glyph]);
    if (!this.bannerBusy) this.nextBanner();
  }

  private nextBanner(): void {
    // The team intro is up: hold banners until it slides away, so they don't show through
    // the gap between its panels (QA, Dec 2026).
    const wait = lineupStatus.until - os.clock();
    if (wait > 0 && this.queue.size() > 0) {
      this.bannerBusy = true;
      task.delay(wait, () => this.nextBanner());
      return;
    }
    const item = this.queue.shift();
    if (!item) {
      this.bannerBusy = false;
      return;
    }
    this.bannerBusy = true;
    const [text, color, glyph] = item;
    const t = plate(this.bannerHolder, { AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0), Size: UDim2.fromOffset(460, 54) }, color);
    const icon = glyphIcon(glyph, 44, t, color);
    icon.Position = UDim2.fromOffset(22, 5);
    setSurround(icon, PILL);
    // Light letters with a firm dark edge, the colour on the bar, icon and rim: blue words on the
    // dark plate over a blue sky couldn't be read (playtest #185).
    title(t, { Text: text, Position: UDim2.fromOffset(74, 8), Size: new UDim2(1, -90, 1, -16), TextColor3: C.light, TextStrokeTransparency: 0.1 });
    const rim = t.FindFirstChild('Rim') as UIStroke | undefined;
    if (rim && color !== C.cream) {
      rim.Color = color;
      rim.Thickness = 2.5;
      rim.Transparency = 0;
    }
    popIn(t);
    task.delay(MOTION.HOLD, () => {
      this.fadeOut(t, 0);
      task.delay(0.3, () => this.nextBanner());
    });
  }

  private hurtFrom(attacker: number, damage: number): void {
    const a = playerById(attacker)?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const me = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    if (!a || !me || a === me) return;
    // The same attacker again: their mark grows instead of another landing on top of it (AAA audit 4.12).
    let w = this.wedges.find((o) => o.attacker === attacker);
    if (!w) {
      const holder = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Size: UDim2.fromOffset(200, 200) }, this.centre);
      const bar = make('Frame', { AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 0, 6), BorderSizePixel: 0, BackgroundTransparency: 0.1 }, holder);
      corner(bar, 5);
      make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 0.8), new NumberSequenceKeypoint(0.5, 0), new NumberSequenceKeypoint(1, 0.8)]) }, bar);
      w = { attacker, f: holder, bar, from: a.Position, life: 0, damage: 0 };
      this.wedges.push(w);
      if (this.wedges.size() > 5) this.wedges.shift()?.f.Destroy();
    }
    w.from = a.Position;
    w.life = 1.2;
    w.damage += damage;
    const strength = math.clamp(w.damage / 30, 0.4, 1.2);
    w.bar.Size = UDim2.fromOffset(46 + strength * 30, 10);
    w.bar.BackgroundColor3 = hurtColor();
    const d = a.Position.sub(me.Position);
    const height = hitHeight(d.Y, new Vector2(d.X, d.Z).Magnitude);
    if (height !== w.height) {
      w.arrow?.Destroy();
      w.arrow = undefined;
      w.height = height;
      if (height) {
        // Upright whichever way the mark points, so up always means up.
        w.arrow = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 0, -14), Size: UDim2.fromOffset(26, 26) }, w.f);
        drawIcon(w.arrow, height, 26, hurtColor().Lerp(C.light, 0.25));
      }
    }
    this.aim(w, me.Position);
  }

  /** Keep a mark pointing at its spot as you turn. */
  private aim(w: Wedge, here: Vector3): void {
    const look = Workspace.CurrentCamera?.CFrame.LookVector;
    if (!look) return;
    const d = w.from.sub(here);
    w.f.Rotation = math.deg(math.atan2(d.X, -d.Z) - math.atan2(look.X, -look.Z));
    if (w.arrow) w.arrow.Rotation = -w.f.Rotation;
  }

  /**
   * Warn that a homing shot is chasing you: a pulsing line under the crosshair, an arrow at the edge
   * of the screen when the shot is out of view, and beeps that quicken as it nears (AAA audit 6.18).
   */
  private lockedOn(shooter: number, seconds: number): void {
    play('seekerWarn');
    if (!this.lock) {
      const holder = make('Frame', { BackgroundColor3: C.bad, BackgroundTransparency: 0.1, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Size: UDim2.fromOffset(58, 58) }, this.centre);
      corner(holder, 29);
      stroke(holder, C.light, 3);
      drawIcon(holder, 'right', 38, C.light);
      // Big and red, just under the crosshair, on a pill so it reads over any sky (UI audit D27).
      const label = title(this.centre, {
        Text: 'LOCKED ON: DODGE!', AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromOffset(0, 56), Size: UDim2.fromOffset(300, 40),
        BackgroundColor3: C.bad, BackgroundTransparency: 0.1, TextColor3: C.light, TextScaled: false, TextSize: 28,
      });
      corner(label, 12);
      stroke(label, C.dark, 2, 0.2);
      this.lock = { shooter, until: 0, holder, label, beepAt: 0, seenAt: 0 };
    }
    this.lock.seenAt = os.clock();
    this.lock.shooter = shooter;
    this.lock.until = os.clock() + math.min(seconds, 4);
  }

  private stepLock(ctx: HudContext): void {
    const l = this.lock;
    if (!l) return;
    const on = os.clock() < l.until && ctx.alive;
    l.holder.Visible = false;
    l.label.Visible = on;
    if (!on) return;
    const flash = flashScale() < 1 ? 0 : (math.cos(os.clock() * 14) + 1) / 2;
    l.label.BackgroundTransparency = 0.1 + flash * 0.35;
    const shot = chasingUs();
    if (!shot || !ctx.root || !ctx.cam) {
      // Landed, or shaken off.
      if (os.clock() - l.seenAt > 0.4) l.until = 0;
      return;
    }
    l.seenAt = os.clock();
    if (os.clock() >= l.beepAt) {
      const near = shot.sub(ctx.root.Position).Magnitude;
      l.beepAt = os.clock() + chaseBeep(near);
      play('chaseBeep', { pitch: 1.5 - math.clamp(near / 200, 0, 0.5) });
    }
    const [p, seen] = ctx.cam.WorldToViewportPoint(shot);
    if (seen && p.Z > 0) return;
    // Out of view: an arrow at the edge, the way to turn.
    const d = ctx.cam.CFrame.PointToObjectSpace(shot);
    const a = math.atan2(-d.Y, d.X);
    const view = ctx.cam.ViewportSize;
    l.holder.Visible = true;
    l.holder.Rotation = math.deg(a);
    l.holder.Position = UDim2.fromOffset(math.cos(a) * (view.X / 2 - 70), math.sin(a) * (view.Y / 2 - 90));
  }

  /** No news of a match going on elsewhere while in the practice yard. */
  setQuiet(on: boolean): void {
    this.feed.Visible = !on;
    if (on) this.bannerHolder.Visible = false;
    else if (this.quiet) this.bannerHolder.Visible = true;
    this.quiet = on;
  }
  private quiet = false;

  step(ctx: HudContext): void {
    this.stepLock(ctx);
    for (let i = this.wedges.size() - 1; i >= 0; i--) {
      const w = this.wedges[i];
      w.life -= ctx.dt;
      w.bar.BackgroundTransparency = 1 - math.clamp(w.life / 0.6, 0, 0.9);
      if (w.arrow) w.arrow.Visible = w.life > 0.25;
      if (ctx.root) this.aim(w, ctx.root.Position);
      if (w.life <= 0) {
        w.f.Destroy();
        this.wedges.remove(i);
      }
    }

    const kos = (player.GetAttribute('Knockouts') as number | undefined) ?? 0;
    if (kos > this.gave) this.losses = 0;
    this.gave = kos;
    if (ctx.phase !== 'live') {
      this.losses = 0;
      this.given.clear();
    }
    if (ctx.alive && ctx.hum)
      this.last = {
        still: ctx.hum.MoveDirection.Magnitude < 0.1 && ctx.hum.FloorMaterial !== Enum.Material.Air, reloading: weaponStatus.reloading.get(weaponStatus.current) === true,
        overheated: moveStatus.overheated, power: abilityState().share >= 1,
      };

    // Respawn screen: only between lives in modes that respawn.
    const at = player.GetAttribute('RespawnAt');
    const left = typeIs(at, 'number') ? at - Workspace.GetServerTimeNow() : -1;
    const show = !ctx.alive && ctx.phase === 'live' && left > -0.5 && ctx.mode !== undefined && ctx.mode.respawnSeconds >= 0;
    if (show && !this.wasDead) {
      // Why you lost the fight, when we know; a tip otherwise.
      // The knockout news can arrive just after the screen: ask again for a moment.
      this.respawnTip.Text = this.lastFall ?? this.whyFell(-1, undefined) ?? respawnTip();
      this.respawnTip.TextColor3 = C.cream;
      this.losses++;
      if (this.losses >= LOSING_STREAK) {
        // Once the news of who did it is in.
        task.delay(0.35, () => {
          if (!this.waiting) return;
          const tip = losingTip(this.fall(ctx), this.given);
          if (!tip) return;
          this.given.add(tip);
          this.respawnTip.Text = `TRY THIS: ${LOSING_TIPS[tip]}`;
          this.respawnTip.TextColor3 = C.hay;
        });
      }
      this.lastFall = undefined;
      this.loadout = chosenPair();
      this.editing = 0;
      this.pairsFor = '';
      this.showWeapons();
      this.spawnButton.Text = player.GetAttribute('SpawnPick') === 'team' ? 'BACK: NEAR MY TEAM' : 'BACK: AWAY FROM FIGHTS';
      this.spawnButton.Visible = typeIs(player.GetAttribute('Team'), 'number') && (player.GetAttribute('Team') as number) >= 0;
      // Keys only where there are keys: a phone gets the buttons alone (UI audit D37).
      const phone = isPhone();
      this.loadoutButton.Text = !phone && (UserInputService.KeyboardEnabled || usingPad()) ? `HERO SELECT  (${keyLabel('hero')})` : 'HERO SELECT';
      this.respawnKeys.Text = !phone && UserInputService.MouseEnabled ? `${keyLabel('locker')}: Locker  ·  click a hero to swap` : '';
      this.respawnFrom = math.max(left, 0.1);
      slideIn(this.respawn, 'left');
    }
    this.wasDead = show;
    this.waiting = show;
    this.respawn.Visible = show;
    if (show) {
      this.respawnCount.Text = left > 0 ? `${math.ceil(left)}` : 'GO!';
      this.respawnFill.Size = UDim2.fromScale(math.clamp(left / this.respawnFrom, 0, 1), 1);
      const chosen = player.GetAttribute('Animal');
      const def = ANIMAL_IDS.find((a) => a === chosen);
      // Another hero, or pairs saved since: that hero's own pairs.
      const whose = `${chosen}:${latestProfile.serial}`;
      if (whose !== this.pairsFor) {
        this.pairsFor = whose;
        this.showPairs();
      }
      this.backAs.Text = def ? `COMING BACK AS ${ANIMALS[def].displayName.upper()}` : '';
      for (const [id, icon] of this.swaps) {
        const on = id === chosen;
        (icon.FindFirstChildOfClass('UIStroke') as UIStroke).Color = on ? C.hay : C.dark;
        (icon.FindFirstChildOfClass('UIStroke') as UIStroke).Thickness = on ? 4 : 2;
        (icon.FindFirstChildOfClass('UIScale') ?? make('UIScale', {}, icon)).Scale = on ? 1.12 : 1;
      }
    }
  }
}
