import { Players, UserInputService, Workspace } from '@rbxts/services';
import { ABILITY_AT } from 'shared/abilities';
import { COMBAT_AT, RECOVER_DELAY } from 'shared/recovery';
import { Move } from 'shared/rig';
import { HINT_MATCHES, isNewPlayer } from 'shared/onboarding';
import { inputKind, keyLabel } from '../binds';
import { onFootNow } from '../foot';
import { moveStatus } from '../controller';
import { markTip, onboard } from '../onboarding';
import { healSlot, hostile, weaponStatus } from '../weapons';
import { aimZoom } from '../aimarc';
import { isVanished } from '../vanish';
import type { HudContext } from './context';
import { C, LAYER, body, button, calmUi, corner, glass, isPhone, make, popIn, screen, stroke, title } from './style';
import { MATCH_STEPS, STREET_STEPS, StepWatch, YARD_STEPS, stepText, stepWhere, touchSteps, type Doings, type StepId, type TouchWhere } from 'shared/coach';
import { everyone } from 'shared/roster';
import { touchShown, type BindAction, type TouchButton } from 'shared/settings';
import { playerSettings } from '../settings';
import { WEAPONS } from 'shared/weapons';
import { YARD } from 'shared/yard';
import { play } from '../sound';
import { touchSpots } from '../scopeState';
import { guideLight, nextCrow, yardPlace, yardSpot } from '../yard';
import { inYard, yardStatus } from '../yardStatus';
import { drawIcon } from './draw';
import { keyCap } from './kit';

/**
 * Help for first-time players (launch phase 2, items 28, 30, 31 and 32):
 * - the coach, in a player's first match: five quick steps (move, jump, jetpack, fire, switch
 *   weapon), each ticked off by doing it, then the match's goal. Enter (or tapping the card)
 *   skips it;
 * - control hints for the first few matches: a line of keys for a few seconds after each spawn;
 * - one-time tips the first time the jetpack overheats and the first time health recovers.
 * The coach and the tips are remembered in the profile, so each shows once per player.
 */
const player = Players.LocalPlayer;

type Input = ReturnType<typeof inputKind>;

/** The key or button for a step, shown on a cap (UI audit E15), and the touch button the hand points at. */
const STEP_KEYS: Partial<Record<StepId, BindAction>> = { jump: 'jet', jet: 'jet', aim: 'aim', fire: 'fire', reload: 'reload', switch: 'cycle', ability: 'ability', slide: 'slide', more: 'fire' };
const HAND_ON: Partial<Record<StepId, TouchButton>> = { jump: 'jet', jet: 'jet', aim: 'aim', fire: 'fire', reload: 'reload', switch: 'cycle', ability: 'ability', slide: 'slide' };
/** Where a touch button is for this player. */
function touchWhere(b: TouchButton): TouchWhere {
  const s = playerSettings();
  return touchShown(b, s.touch[b]) ? 'screen' : s.touchDrawer ? 'drawer' : 'nowhere';
}
/** Held rather than tapped: the hand stays down. */
const HOLDS: readonly StepId[] = ['jet', 'fire', 'slide'];
/** Seconds on one step before it moves on by itself, so nobody is stuck on it. */
const STEP_SECONDS = 25;
/** In the practice yard there's time to get it right. */
const YARD_SECONDS = 45;
/** Seconds the match's goal shows before the steps (UX audit O10). */
const GOAL_SECONDS = 4;

/** The three keys most worth knowing after a spawn, as caps (UI audit E14). */
function hintKeys(i: Input): [string, string][] {
  // In the streets there is no jetpack and no slide.
  if (onFootNow()) return [[keyLabel('jet'), 'Jump'], [keyLabel('slide'), 'Roll'], [keyLabel('ability'), 'Ability'], [keyLabel('reload'), 'Reload'], [keyLabel('ping'), 'Ping'], [keyLabel('chat'), 'Tell your team']];
  if (i === 'pad') return [[keyLabel('jet'), 'Hold to fly'], [keyLabel('slide'), 'Slide'], [keyLabel('ability'), 'Ability'], [keyLabel('reload'), 'Reload'], [keyLabel('ping'), 'Ping']];
  // Slide early (UX audit C1); ping and quick chat for talking to the team (M26).
  return [[keyLabel('jet'), 'Hold in the air to fly'], [keyLabel('slide'), 'Slide'], [keyLabel('ability'), 'Ability'], [keyLabel('reload'), 'Reload'], [keyLabel('ping'), 'Ping'], [keyLabel('chat'), 'Quick chat']];
}

/**
 * One-time tips: a short headline, a few words, and the key to press on a key cap (UI audit D20),
 * so they can be read mid-flight.
 */
interface Tip {
  head: string;
  line: string;
  /** The key, shown on a cap (computers and controllers only). */
  key?: string;
}
const TIPS = {
  overheat: (): Tip => ({ head: 'JETPACK OVERHEATED', line: 'Land to cool it. It works again at half a tank.' }),
  recover: (): Tip => ({ head: 'HEALING', line: `Stay out of the fight for ${RECOVER_DELAY} seconds to heal.` }),
  slide: (): Tip => ({ head: 'DOWNHILL!', line: 'Hold to slide and build speed.', key: inputKind() === 'touch' ? undefined : keyLabel('slide') }),
  cursor: (): Tip => ({ head: 'MOUSE POINTER', line: 'Hold for the pointer and the menu buttons.', key: keyLabel('cursor') }),
  // Leaping from the crop-duster for the first time (launch phase 5, item 54).
  skydive: (): Tip => ({ head: 'SKYDIVING!', line: 'Steer as you fall. Hold just before landing.', key: inputKind() === 'touch' ? undefined : keyLabel('jet') }),
  // A first knockout, ever (UX audit O15).
  firstko: (): Tip => ({ head: 'YOUR FIRST KNOCKOUT!', line: 'Nice shot. Knockouts earn XP, and XP unlocks looks for the Locker.' }),
} as const;

export class Coach {
  private readonly card: TextButton;
  private readonly head: TextLabel;
  private readonly text: TextLabel;
  private readonly hint: Frame;
  private hintFor = '';
  private readonly cap: Frame;
  private readonly pips: Frame[] = [];
  private readonly skipButton: TextButton;
  private step = -1;
  private steps: readonly StepId[] = MATCH_STEPS;
  private watch?: StepWatch;
  /** Which steps were really done, not just waited out. */
  private did: boolean[] = [];
  /** Taught in the practice yard (client/yard.ts) rather than in a match. */
  private yard = false;
  private ahead?: Vector3;
  private foeAt = 0;
  private readonly hand: Frame;
  private readonly handArea: Frame;
  private doneUntil = 0;
  private tipUntil = 0;
  private tipId?: keyof typeof TIPS;
  private hintUntil = 0;
  private lastSpawn?: Model;
  private slopeChecked = 0;
  private spawns = 0;
  private goalUntil = 0;
  private replaying = false;
  private liveAt = 0;
  private stepAt = 0;
  private knockouts = 0;

  constructor(canvas: Instance) {
    this.card = glass('TextButton', canvas, {
      AnchorPoint: new Vector2(0.5, 1),
      Position: new UDim2(0.5, 0, 1, -16),
      Size: UDim2.fromOffset(520, 70),
      Visible: false,
      Text: '',
      AutoButtonColor: false,
    });
    this.head = title(this.card, { Position: UDim2.fromOffset(16, 6), Size: new UDim2(1, -32, 0, 20), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
    this.text = body(this.card, { Position: UDim2.fromOffset(16, 30), Size: new UDim2(1, -32, 0, 30), TextColor3: C.cream, TextXAlignment: Enum.TextXAlignment.Left, TextWrapped: true });
    this.cap = keyCap(this.card, { AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, -16, 0.5, 0), Size: UDim2.fromOffset(80, 36), Visible: false }, 'Shift');
    // Progress as five dots that tick off as each step is done (UI audit E12).
    for (let i = 0; i < YARD_STEPS.size(); i++) {
      const pip = make('Frame', { BackgroundColor3: C.dark, BorderSizePixel: 0, Position: UDim2.fromOffset(160 + i * 20, 9), Size: UDim2.fromOffset(14, 14), Visible: false }, this.card);
      corner(pip, 8);
      stroke(pip, C.hay, 1.5, 0.2);
      this.pips.push(pip);
    }
    // A plain SKIP button (UX audit O22), instead of the whole card skipping when touched by mistake.
    this.skipButton = button(this.card, { Text: 'SKIP', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -10, 0, 6), Size: UDim2.fromOffset(110, 24), Visible: false }, C.secondary);
    new Instance('UITextSizeConstraint', this.skipButton).MaxTextSize = 14;
    this.skipButton.Activated.Connect(() => this.skip());
    // A hand that shows a thumb what to do, over the touch buttons (AAA audit 12.14).
    this.handArea = screen('CoachHand', LAYER.touch + 1, false, 0.8);
    this.hand = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.45, 0.1), Size: UDim2.fromOffset(84, 84), Visible: false }, this.handArea);
    drawIcon(this.hand, 'hand', 84, C.dark, C.dark);
    drawIcon(this.hand, 'hand', 72, C.light, C.dark).ZIndex = 3;
    this.hint = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -24), Size: UDim2.fromOffset(900, 34), Visible: false }, canvas);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Center, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 26) }, this.hint);
    UserInputService.InputBegan.Connect((input, processed) => {
      if (!this.coaching()) return;
      if (!processed && input.KeyCode === Enum.KeyCode.Return) this.skip();
      // The view (back) button skips on a controller.
      if (input.KeyCode === Enum.KeyCode.ButtonSelect) this.skip();
    });
  }

  private coaching(): boolean {
    return this.step >= 0 && this.step < this.steps.size();
  }

  /** The goal card, the steps or the "ready" card: the coach is on screen. */
  private busy(): boolean {
    return this.coaching() || os.clock() < this.goalUntil || os.clock() < this.doneUntil;
  }

  private skip(): void {
    if (!this.coaching()) return;
    this.step = this.steps.size();
    this.doneUntil = 0;
    this.goalUntil = 0;
    this.point(undefined);
    markTip('coach');
    if (this.yard) this.leaveYard();
  }

  private leaveYard(): void {
    this.yard = false;
    this.step = -1;
    this.doneUntil = 0;
    yardStatus.leave?.();
  }

  private begin(all: readonly StepId[], first: number): void {
    const steps = inputKind() === 'touch' ? touchSteps(all, touchWhere) : all;
    this.steps = steps;
    this.step = 0;
    this.did = [];
    this.watch = new StepWatch(steps[0]);
    this.stepAt = first;
    popIn(this.card);
  }

  /** On to the next step, its watch starting fresh as its card comes up (12.15). */
  private advance(done: boolean): void {
    this.did[this.step] = done;
    this.step++;
    this.stepAt = os.clock();
    this.ahead = undefined;
    this.point(undefined);
    if (done) play('hoop');
    popIn(this.card);
    if (this.step >= this.steps.size()) {
      this.doneUntil = os.clock() + (this.yard ? 2.2 : 5);
      markTip('coach');
      if (this.yard) play('levelUp');
    } else this.watch = new StepWatch(this.steps[this.step]);
  }

  /** What the player is up to this frame, for the step's watch. */
  private doings(ctx: HudContext, hum: Humanoid): Doings {
    const move = ctx.character?.GetAttribute('Move');
    const st = hum.GetState();
    const cast = ctx.character?.GetAttribute(ABILITY_AT);
    return {
      moving: hum.MoveDirection.Magnitude > 0.1,
      airborne: st === Enum.HumanoidStateType.Jumping || st === Enum.HumanoidStateType.Freefall || move === Move.Air || move === Move.Jet,
      jetting: move === Move.Jet || moveStatus.thrusting,
      aiming: aimZoom.amount > 0.5,
      sliding: moveStatus.sliding,
      fires: weaponStatus.fires, reloads: weaponStatus.reloads, swaps: weaponStatus.swaps, heals: healSlot() !== undefined ? weaponStatus.heals : undefined,
      casts: typeIs(cast, 'number') ? cast : 0,
    };
  }

  /** The yard's steps end where they lead, not only with the press (12.16). */
  private yardDone(id: StepId, acted: boolean, root: BasePart): boolean {
    const at = yardPlace(root);
    if (id === 'move') return at.Z < YARD.light.z + 3;
    if (id === 'jump') return acted || at.Z < YARD.hay.z - 3;
    if (id === 'jet') return at.Z < YARD.stack.z + YARD.stack.d / 2 + 1 && (at.Y > YARD.stack.h || at.Z < YARD.stack.z - 8);
    if (id === 'fire') return yardStatus.downs >= 1;
    if (id === 'more') return yardStatus.downs >= YARD.crows.size();
    if (id === 'barn') return at.Z < YARD.barn.z + 8;
    return acted;
  }

  private shone?: Vector3;
  private point(at: Vector3 | undefined, column = true): void {
    if (at === this.shone && at === undefined) return;
    this.shone = at;
    guideLight(at, column);
  }

  /** Where the light stands for this step (12.14). */
  private light(ctx: HudContext, id: StepId): void {
    if (this.yard) {
      if (id === 'move') this.point(this.shone ?? yardSpot(YARD.light));
      else if (id === 'slide') this.point(this.shone ?? yardSpot({ x: 0, z: 0 }));
      else if (id === 'jump') this.point(this.shone ?? yardSpot({ x: 0, z: YARD.hay.z - 7 }));
      else if (id === 'jet') this.point(this.shone ?? yardSpot(YARD.stack, YARD.stack.h));
      else if (id === 'fire' || id === 'aim' || id === 'more') this.point(nextCrow(), false);
      else if (id === 'barn') this.point(this.shone ?? yardSpot(YARD.barn));
      else this.point(undefined);
      return;
    }
    if (id === 'move' && ctx.root && ctx.cam) {
      if (!this.ahead) {
        const look = ctx.cam.CFrame.LookVector;
        const flat = new Vector3(look.X, 0, look.Z);
        const to = ctx.root.Position.add((flat.Magnitude > 0.1 ? flat.Unit : ctx.root.CFrame.LookVector).mul(22));
        const hit = Workspace.Raycast(to.add(new Vector3(0, 30, 0)), new Vector3(0, -120, 0));
        this.ahead = hit ? hit.Position : to.sub(new Vector3(0, 3, 0));
      }
      this.point(this.ahead);
    } else if (id === 'fire' && ctx.root) {
      // Over the nearest one to shoot at, looked for a few times a second.
      if (os.clock() - this.foeAt < 0.25) return;
      this.foeAt = os.clock();
      let best: Vector3 | undefined;
      let bestD = 260;
      for (const p of everyone()) {
        if (p === player || !hostile(p.UserId) || isVanished(p.Character)) continue;
        const r = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
        if (!r || (p.Character?.FindFirstChildOfClass('Humanoid')?.Health ?? 0) <= 0) continue;
        const d = r.Position.sub(ctx.root.Position).Magnitude;
        if (d < bestD) {
          bestD = d;
          best = r.Position;
        }
      }
      this.point(best, false);
    } else this.point(undefined);
  }

  /** The hand over the thumb's place: pushing the stick, or pressing the step's button. */
  private showHand(id: StepId | undefined): void {
    const t = os.clock();
    const onto = id !== undefined ? HAND_ON[id] : undefined;
    // A button in the drawer: the hand shows the way in.
    const b = onto !== undefined ? touchSpots.get(touchWhere(onto) === 'drawer' ? 'more' : onto) : undefined;
    const area = this.handArea;
    const k = math.max(0.01, (area.FindFirstChild('Fit') as UIScale | undefined)?.Scale ?? 1);
    if (id === 'move') {
      // Up from where a left thumb rests, and again.
      const p = (t % 1.5) / 1.5;
      this.hand.Visible = true;
      this.hand.Position = new UDim2(0.17, 0, 0.72, -70 * math.sin(math.min(1, p * 1.4) * math.pi * 0.5));
    } else if (b && b.Visible) {
      const mid = b.AbsolutePosition.add(b.AbsoluteSize.div(2)).sub(area.AbsolutePosition).div(k);
      const down = id !== undefined && HOLDS.includes(id) ? math.clamp(math.sin((t % 2.4) / 2.4 * math.pi) * 3, 0, 1) : math.max(0, math.sin(t * 5));
      this.hand.Visible = true;
      this.hand.Position = UDim2.fromOffset(mid.X + (1 - down) * 14, mid.Y + (1 - down) * 18);
    } else this.hand.Visible = false;
  }

  private tip(id: keyof typeof TIPS): void {
    // One at a time: a tip waits while the coach or another tip is up.
    if (!onboard.known || onboard.tips.has(id) || this.busy() || os.clock() < this.tipUntil) return;
    // And for a calm moment (UX audit O14): not within 3 seconds of being in a fight.
    const fought = player.GetAttribute(COMBAT_AT);
    if (id !== 'firstko' && typeIs(fought, 'number') && Workspace.GetServerTimeNow() - fought < 3) return;
    markTip(id);
    this.tipId = id;
    const t = TIPS[id]();
    this.head.Text = t.head;
    this.text.Text = t.line;
    this.cap.Visible = t.key !== undefined;
    // Room for the key cap at the right.
    this.text.Size = new UDim2(1, t.key !== undefined ? -130 : -32, 0, 30);
    const capText = this.cap.FindFirstChildWhichIsA('TextLabel');
    if (capText && t.key !== undefined) capText.Text = t.key;
    this.tipUntil = os.clock() + 7;
    popIn(this.card);
  }

  update(ctx: HudContext): void {
    const live = ctx.phase === 'live' && ctx.alive && ctx.hum !== undefined;
    const kind = inputKind();
    const now = os.clock();

    // Asked for again from Settings (UX audit O11).
    if (onboard.replay && !this.busy()) {
      onboard.replay = false;
      this.step = -1;
      this.replaying = true;
    }
    // Start the coach in a new player's first match, once they're up and about: the goal first.
    if (!live) this.liveAt = now;
    if (yardStatus.on && !this.yard) {
      this.yard = true;
      this.goalUntil = 0;
      this.doneUntil = 0;
      this.begin(YARD_STEPS, now);
    } else if (this.yard && !yardStatus.on) {
      this.yard = false;
      this.step = -1;
      this.point(undefined);
    }
    if (!this.yard && !inYard() && this.step < 0 && live && now - this.liveAt > 1.5 && onboard.known && (this.replaying || (isNewPlayer(onboard.matches) && !onboard.tips.has('coach')))) {
      this.replaying = false;
      this.goalUntil = now + GOAL_SECONDS;
      this.begin(onFootNow() ? STREET_STEPS : MATCH_STEPS, now + GOAL_SECONDS);
    }

    const at = this.coaching() && live && now >= this.goalUntil ? this.steps[this.step] : undefined;
    if (at !== undefined && ctx.hum && ctx.root) {
      const acted = this.watch?.step(this.doings(ctx, ctx.hum), ctx.dt) === true;
      if (this.yard ? this.yardDone(at, acted, ctx.root) : acted) this.advance(true);
      // Nobody is stuck on one: after a while it moves on, unticked.
      else if (now - this.stepAt > (this.yard ? YARD_SECONDS : STEP_SECONDS)) this.advance(false);
      else this.light(ctx, at);
    } else if (!this.coaching() || !live) this.point(undefined);
    if (this.yard && !this.coaching() && now > this.doneUntil) this.leaveYard();

    // One-time tips.
    const kos = player.GetAttribute('Knockouts');
    if (typeIs(kos, 'number')) {
      if (kos > this.knockouts && live && onboard.matches < HINT_MATCHES) this.tip('firstko');
      this.knockouts = kos;
    }
    if (live && moveStatus.overheated) this.tip('overheat');
    // Steering a fall means nothing once you're down (playtest #127).
    if (this.tipId === 'skydive' && ctx.hum && ctx.hum.FloorMaterial !== Enum.Material.Air) this.tipUntil = math.min(this.tipUntil, now + 0.5);
    // No healing tip: the HEALING IN 3 pill by your health already teaches it, and the card on
    // top of it covered the middle of the view for no gain (playtest #135).

    // Downhill for the first time: how sliding works (item 94).
    if (live && !onFootNow() && (kind !== 'touch' || touchWhere('slide') === 'screen') && ctx.hum && ctx.root && !moveStatus.sliding && !moveStatus.free && ctx.hum.MoveDirection.Magnitude > 0.5 && now - this.slopeChecked > 0.3) {
      this.slopeChecked = now;
      const params = new RaycastParams();
      params.FilterDescendantsInstances = ctx.character ? [ctx.character] : [];
      params.FilterType = Enum.RaycastFilterType.Exclude;
      const hit = Workspace.Raycast(ctx.root.Position, new Vector3(0, -6, 0), params);
      // Steeper than about 14 degrees, and walking down it.
      if (hit && hit.Normal.Y < 0.97 && hit.Normal.Y > 0.5 && ctx.hum.MoveDirection.Dot(new Vector3(hit.Normal.X, 0, hit.Normal.Z).Unit) > 0.5) this.tip('slide');
    }
    // Falling from the crop-duster (battle royales).
    if (live && ctx.root && ctx.mode?.objective === 'survival' && ctx.root.AssemblyLinearVelocity.Y < -30 && ctx.hum?.FloorMaterial === Enum.Material.Air) this.tip('skydive');
    // The mouse pointer key, on a keyboard player's second life or later (item 97).
    if (live && kind === 'keys' && !isPhone() && this.spawns >= 2) this.tip('cursor');
    // Put the mouse down for a controller or the screen: the pointer tip means nothing now.
    if (this.tipId === 'cursor' && kind !== 'keys') this.tipUntil = 0;

    // What the card shows.
    let show = false;
    if (this.busy()) {
      this.cap.Visible = false;
      this.text.Size = new UDim2(1, -32, 0, 30);
    }
    const goal = now < this.goalUntil && live;
    const coach = this.coaching() && live && !goal;
    for (let i = 0; i < this.pips.size(); i++) {
      const pip = this.pips[i];
      pip.Visible = i < this.steps.size() && (coach || (now < this.doneUntil && live));
      const done = i < this.step && this.did[i] === true;
      pip.BackgroundColor3 = done ? C.good : i === this.step ? C.hay : C.dark;
      pip.BackgroundTransparency = done || i === this.step ? 0 : 0.3;
      if (!done) pip.FindFirstChild('Icon')?.Destroy();
      else if (!pip.FindFirstChild('Icon')) drawIcon(pip, 'check', 12, C.light, C.good);
    }
    this.skipButton.Visible = coach || goal;
    // Room for the SKIP button beside the heading.
    this.head.Size = new UDim2(1, this.skipButton.Visible ? -150 : -32, 0, 20);
    // The key cap sits under SKIP when that's showing, in the middle otherwise.
    this.cap.AnchorPoint = this.skipButton.Visible ? new Vector2(1, 1) : new Vector2(1, 0.5);
    this.cap.Position = this.skipButton.Visible ? new UDim2(1, -16, 1, -6) : new UDim2(1, -16, 0.5, 0);
    this.cap.Size = this.skipButton.Visible ? UDim2.fromOffset(96, 28) : UDim2.fromOffset(80, 36);
    this.skipButton.Text = kind === 'pad' ? 'SKIP (VIEW)' : kind === 'keys' ? 'SKIP (ENTER)' : 'SKIP';
    if (goal) {
      // What the match is about, before how to play it (UX audit O10), and that it's safe to learn (O6).
      show = true;
      const def = ctx.mode;
      this.head.Text = def ? `YOUR GOAL · ${def.name.upper()}` : 'YOUR GOAL';
      this.text.Text = `${def ? def.tagline : 'Knock out the other team.'}\nNobody can hurt you while you learn.`;
    } else if (coach) {
      show = true;
      this.head.Text = this.yard ? 'PRACTICE YARD' : 'HOW TO PLAY';
      const id = this.steps[this.step];
      const gun = weaponStatus.current;
      const full = !weaponStatus.reloading.get(gun) && (weaponStatus.ammo.get(gun) ?? 0) >= WEAPONS[gun].magazine;
      this.text.Text = id === 'jump' && kind === 'touch' && onFootNow() ? 'Tap JUMP to jump' : stepText(id, kind, this.yard, full, stepWhere(id, touchWhere) === 'drawer', healSlot() !== undefined);
      const bind = id === 'reload' && full ? 'fire' : STEP_KEYS[id];
      // The space bar jumps too, and is the key everyone knows.
      const key = kind === 'touch' || bind === undefined ? undefined : id === 'jump' && kind === 'keys' ? 'Space' : keyLabel(bind);
      this.cap.Visible = key !== undefined;
      this.text.Size = new UDim2(1, key !== undefined ? -130 : -32, 0, 30);
      const capText = this.cap.FindFirstChildWhichIsA('TextLabel');
      if (capText && key !== undefined) capText.Text = key;
    } else if (now < this.doneUntil && live) {
      show = true;
      this.head.Text = "YOU'RE READY!";
      this.text.Text = this.yard ? 'Now for the real thing.' : `${ctx.mode ? ctx.mode.tagline : 'Good luck out there.'} You can be hit now.`;
    } else if (now < this.tipUntil && live) show = true;
    this.card.Visible = show;
    this.showHand(coach && kind === 'touch' ? (this.steps[this.step] === 'reload' && this.text.Text.find('Shoot')[0] !== undefined ? 'fire' : this.steps[this.step]) : undefined);
    // The key cap presses itself (12.14).
    if (coach) this.cap.Position = this.cap.Position.add(UDim2.fromOffset(0, calmUi() ? 0 : math.max(0, math.sin(now * 6)) * 5));
    // Thumbs and their buttons have the bottom of a touch screen: there it's at the top, under the score.
    this.card.AnchorPoint = new Vector2(0.5, kind === 'touch' ? 0 : 1);
    this.card.Position = kind === 'touch' ? new UDim2(0.5, 0, 0, this.yard ? 16 : 176) : new UDim2(0.5, 0, 1, -16);
    // Two lines for the goal, one otherwise.
    this.card.Size = UDim2.fromOffset(goal ? 600 : 520, goal ? 92 : 70);
    if (goal) this.text.Size = new UDim2(1, -32, 0, 52);

    // Control hints for the first few matches, for a few seconds after each spawn.
    if (ctx.character !== this.lastSpawn) {
      this.lastSpawn = ctx.character;
      if (ctx.character) {
        this.hintUntil = now + 10;
        this.spawns++;
      }
    }
    // Held at the start (server/game/round.ts): the ten seconds run from GO.
    if (ctx.root?.Anchored) this.hintUntil = now + 10;
    const hints = onboard.known && onboard.matches < HINT_MATCHES && kind !== 'touch' && !this.busy() && !show;
    this.hint.Visible = hints && live && now < this.hintUntil;
    if (this.hint.Visible) {
      // A first match keeps to the four that matter; talking to the team comes next time.
      const all = hintKeys(kind);
      const keys = isNewPlayer(onboard.matches) ? all.filter((_, i) => i < 4) : all;
      const sig = keys.map((k) => k[0]).join('|');
      if (sig !== this.hintFor) {
        this.hintFor = sig;
        for (const c of this.hint.GetChildren()) if (c.IsA('Frame')) c.Destroy();
        keys.forEach(([key, what], i) => {
          const item = make('Frame', { BackgroundTransparency: 1, LayoutOrder: i, Size: UDim2.fromOffset(0, 34), AutomaticSize: Enum.AutomaticSize.X }, this.hint);
          make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 8) }, item);
          keyCap(item, { LayoutOrder: 0 }, key);
          body(item, { LayoutOrder: 1, Text: what, TextScaled: false, TextSize: 17, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 24), TextColor3: C.cream, TextStrokeTransparency: 0.4 });
        });
      }
    }
  }
}
