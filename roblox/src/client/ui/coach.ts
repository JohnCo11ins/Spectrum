import { Players, UserInputService, Workspace } from '@rbxts/services';
import { ABILITY_AT } from 'shared/abilities';
import { COMBAT_AT, RECOVER_DELAY } from 'shared/recovery';
import { Move } from 'shared/rig';
import { HINT_MATCHES, isNewPlayer } from 'shared/onboarding';
import { inputKind, keyLabel } from '../binds';
import { moveStatus } from '../controller';
import { markTip, onboard } from '../onboarding';
import { weaponStatus } from '../weapons';
import { aimZoom } from '../aimarc';
import { lineupStatus } from './lineup';
import type { HudContext } from './context';
import { C, body, button, corner, glass, isPhone, make, popIn, stroke, title } from './style';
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

interface Step {
  text: (i: Input) => string;
  /** The key or button for it, shown on a cap (UI audit E15). */
  key?: (i: Input) => string;
  /** Not on this kind of input (touch has no separate aim). */
  skip?: (i: Input) => boolean;
}

/**
 * The coach's steps (UX audit O7 to O9, C1): jump is a tap and the jetpack a hold, so they're
 * taught that way; then aim, fire, reload, switch and slide, the moves a first fight needs.
 */
const STEPS: Step[] = [
  { text: (i) => (i === 'touch' ? 'Drag on the left of the screen to move' : i === 'pad' ? 'Move with the left stick' : 'Move with W A S D') },
  { text: (i) => (i === 'touch' ? 'TAP the jump button to jump' : 'TAP to jump'), key: (i) => (i === 'keys' ? 'Space' : keyLabel('jet')) },
  { text: (i) => (i === 'touch' ? 'Jump, then HOLD the jump button to fly with your jetpack' : 'Jump, then HOLD to fly with your jetpack'), key: () => keyLabel('jet') },
  { text: (i) => (i === 'pad' ? 'Hold the left trigger to aim' : 'Hold right click to aim'), key: (i) => (i === 'pad' ? 'LT' : 'Right click'), skip: (i) => i === 'touch' },
  { text: (i) => (i === 'touch' ? 'Tap the fire button to shoot' : i === 'pad' ? 'Pull the right trigger to shoot' : 'Click to shoot'), key: (i) => (i === 'pad' ? 'RT' : 'Click') },
  { text: (i) => (i === 'touch' ? 'Tap the reload button to fill up' : 'Press to reload'), key: () => keyLabel('reload') },
  { text: (i) => (i === 'touch' ? 'Tap the weapon button to switch weapons' : 'Press 1 or 2, or this key, to switch weapons'), key: () => keyLabel('cycle') },
  { text: (i) => (i === 'touch' ? 'Tap the ability button for your hero\'s own move' : 'Press for your hero\'s own move'), key: () => keyLabel('ability') },
  { text: (i) => (i === 'touch' ? 'While running, tap the slide button to slide' : 'While running, HOLD to slide'), key: () => keyLabel('slide') },
];
/** Seconds on one step before it moves on by itself, so nobody is stuck on it. */
const STEP_SECONDS = 25;
/** Seconds the match's goal shows before the steps (UX audit O10). */
const GOAL_SECONDS = 4;

/** The three keys most worth knowing after a spawn, as caps (UI audit E14). */
function hintKeys(i: Input): [string, string][] {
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
  private moved = 0;
  private fires = 0;
  private weaponAt?: string;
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
    for (let i = 0; i < STEPS.size(); i++) {
      const pip = make('Frame', { BackgroundColor3: C.dark, BorderSizePixel: 0, Position: UDim2.fromOffset(150 + i * 20, 9), Size: UDim2.fromOffset(14, 14), Visible: false }, this.card);
      corner(pip, 8);
      stroke(pip, C.hay, 1.5, 0.2);
      this.pips.push(pip);
    }
    // A plain SKIP button (UX audit O22), instead of the whole card skipping when touched by mistake.
    this.skipButton = button(this.card, { Text: 'SKIP', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -10, 0, 6), Size: UDim2.fromOffset(110, 24), Visible: false }, C.secondary);
    new Instance('UITextSizeConstraint', this.skipButton).MaxTextSize = 14;
    this.skipButton.Activated.Connect(() => this.skip());
    this.hint = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -24), Size: UDim2.fromOffset(900, 34), Visible: false }, canvas);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Center, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 26) }, this.hint);
    UserInputService.InputBegan.Connect((input, processed) => {
      if (!this.coaching()) return;
      if (!processed && input.KeyCode === Enum.KeyCode.Return) this.skip();
      // The view (back) button skips on a controller.
      if (input.KeyCode === Enum.KeyCode.ButtonSelect) this.skip();
    });
  }

  /** A shot left this player's weapon. */
  fired(): void {
    this.fires++;
  }

  private coaching(): boolean {
    return this.step >= 0 && this.step < STEPS.size();
  }

  /** The goal card, the steps or the "ready" card: the coach is on screen. */
  private busy(): boolean {
    return this.coaching() || os.clock() < this.goalUntil || os.clock() < this.doneUntil;
  }

  private skip(): void {
    if (!this.coaching()) return;
    this.step = STEPS.size();
    this.doneUntil = 0;
    this.goalUntil = 0;
    markTip('coach');
  }

  private advance(): void {
    this.step++;
    this.stepAt = os.clock();
    popIn(this.card);
    if (this.step >= STEPS.size()) {
      this.doneUntil = os.clock() + 5;
      markTip('coach');
    }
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
      this.moved = 0;
      this.replaying = true;
    }
    // Start the coach in a new player's first match, once they're up and about: the goal first.
    // After the team intro, which can take a moment to appear.
    if (!live) this.liveAt = now;
    if (this.step < 0 && live && now - this.liveAt > 1.5 && now >= lineupStatus.until && onboard.known && (this.replaying || (isNewPlayer(onboard.matches) && !onboard.tips.has('coach')))) {
      this.replaying = false;
      this.step = 0;
      this.stepAt = now + GOAL_SECONDS;
      this.goalUntil = now + GOAL_SECONDS;
      this.weaponAt = weaponStatus.current;
      this.fires = 0;
      popIn(this.card);
    }

    if (this.coaching() && live && ctx.hum && now >= this.goalUntil) {
      // Steps this input doesn't have, or that have waited long enough, move on by themselves.
      while (this.coaching() && STEPS[this.step].skip?.(kind)) this.advance();
      if (this.coaching() && now - this.stepAt > STEP_SECONDS) this.advance();
    }
    if (this.coaching() && live && ctx.hum && now >= this.goalUntil) {
      const s = this.step;
      if (s === 0) {
        this.moved = ctx.hum.MoveDirection.Magnitude > 0.1 ? this.moved + ctx.dt : this.moved;
        if (this.moved > 0.8) this.advance();
      } else if (s === 1) {
        const st = ctx.hum.GetState();
        if (st === Enum.HumanoidStateType.Jumping || st === Enum.HumanoidStateType.Freefall || ctx.character?.GetAttribute('Move') === Move.Air) this.advance();
      } else if (s === 2) {
        if (ctx.character?.GetAttribute('Move') === Move.Jet || moveStatus.thrusting) this.advance();
      } else if (s === 3) {
        if (aimZoom.amount > 0.5) this.advance();
      } else if (s === 4) {
        if (this.fires > 0) this.advance();
      } else if (s === 5) {
        if (weaponStatus.reloading.size() > 0) this.advance();
      } else if (s === 6) {
        if (weaponStatus.current !== this.weaponAt) this.advance();
      } else if (s === 7) {
        if (ctx.character?.GetAttribute(ABILITY_AT) !== undefined) this.advance();
      } else if (s === 8) {
        if (moveStatus.sliding) this.advance();
      }
    }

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
    if (live && ctx.hum && ctx.root && !moveStatus.sliding && !moveStatus.free && ctx.hum.MoveDirection.Magnitude > 0.5 && now - this.slopeChecked > 0.3) {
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
      pip.Visible = coach || (now < this.doneUntil && live);
      const done = i < this.step;
      pip.BackgroundColor3 = done ? C.good : i === this.step ? C.hay : C.dark;
      pip.BackgroundTransparency = done || i === this.step ? 0 : 0.3;
      if (done && !pip.FindFirstChild('Icon')) drawIcon(pip, 'check', 12, C.light, C.good);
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
      this.head.Text = 'HOW TO PLAY';
      const st = STEPS[this.step];
      this.text.Text = st.text(kind);
      const key = kind !== 'touch' && st.key ? st.key(kind) : undefined;
      this.cap.Visible = key !== undefined;
      this.text.Size = new UDim2(1, key !== undefined ? -130 : -32, 0, 30);
      const capText = this.cap.FindFirstChildWhichIsA('TextLabel');
      if (capText && key !== undefined) capText.Text = key;
    } else if (now < this.doneUntil && live) {
      show = true;
      this.head.Text = "YOU'RE READY!";
      this.text.Text = `${ctx.mode ? ctx.mode.tagline : 'Good luck out there.'} You can be hit now.`;
    } else if (now < this.tipUntil && live) show = true;
    this.card.Visible = show;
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
    const hints = onboard.known && onboard.matches < HINT_MATCHES && kind !== 'touch' && !this.busy() && !show;
    this.hint.Visible = hints && live && now < this.hintUntil;
    if (this.hint.Visible) {
      const keys = hintKeys(kind);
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
