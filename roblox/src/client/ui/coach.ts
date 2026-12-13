import { Players, UserInputService, Workspace } from '@rbxts/services';
import { COMBAT_AT, RECOVER_DELAY } from 'shared/recovery';
import { Move } from 'shared/rig';
import { HINT_MATCHES, isNewPlayer } from 'shared/onboarding';
import { keyLabel } from '../binds';
import { moveStatus } from '../controller';
import { markTip, onboard } from '../onboarding';
import { weaponStatus } from '../weapons';
import type { HudContext } from './context';
import { C, body, corner, glass, make, popIn, stroke, title } from './style';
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

type Input = 'keys' | 'pad' | 'touch';

function inputKind(): Input {
  const t = UserInputService.GetLastInputType();
  if (t === Enum.UserInputType.Touch) return 'touch';
  if (t.Name.find('Gamepad')[0] !== undefined) return 'pad';
  return UserInputService.TouchEnabled && !UserInputService.KeyboardEnabled ? 'touch' : 'keys';
}

interface Step {
  text: (i: Input) => string;
  /** The key or button for it, shown on a cap (UI audit E15). */
  key?: (i: Input) => string;
}

const STEPS: Step[] = [
  { text: (i) => (i === 'touch' ? 'Drag on the left of the screen to move' : i === 'pad' ? 'Move with the left stick' : 'Move with W A S D') },
  { text: (i) => (i === 'touch' ? 'Tap the jump button to jump' : 'Press to jump'), key: (i) => (i === 'keys' ? 'Space' : keyLabel('jet')) },
  { text: (i) => (i === 'touch' ? 'Jump, then hold the jump button to fly with your jetpack' : 'Jump, then hold to fly with your jetpack'), key: () => keyLabel('jet') },
  { text: (i) => (i === 'touch' ? 'Tap the fire button to shoot' : i === 'pad' ? 'Pull the right trigger to shoot' : 'Click to shoot'), key: (i) => (i === 'pad' ? 'RT' : 'Click') },
  { text: (i) => (i === 'touch' ? 'Tap the weapon button to switch weapons' : 'Press 1 or 2, or this key, to switch weapons'), key: () => keyLabel('cycle') },
];

/** The three keys most worth knowing after a spawn, as caps (UI audit E14). */
function hintKeys(i: Input): [string, string][] {
  if (i === 'pad') return [[keyLabel('jet'), 'Hold to fly'], [keyLabel('cycle'), 'Switch weapon'], [keyLabel('reload'), 'Reload']];
  return [[keyLabel('jet'), 'Hold in the air to fly'], [keyLabel('cycle'), 'Switch weapon'], [keyLabel('reload'), 'Reload']];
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
  recover: (): Tip => ({ head: 'HEALING', line: 'Stay out of the fight for 5 seconds to heal.' }),
  slide: (): Tip => ({ head: 'DOWNHILL!', line: 'Hold to slide and build speed.', key: inputKind() === 'touch' ? undefined : keyLabel('slide') }),
  cursor: (): Tip => ({ head: 'MOUSE POINTER', line: 'Hold for the pointer and the menu buttons.', key: keyLabel('cursor') }),
  // Leaping from the crop-duster for the first time (launch phase 5, item 54).
  skydive: (): Tip => ({ head: 'SKYDIVING!', line: 'Steer as you fall. Hold just before landing.', key: inputKind() === 'touch' ? undefined : keyLabel('jet') }),
} as const;

export class Coach {
  private readonly card: TextButton;
  private readonly head: TextLabel;
  private readonly text: TextLabel;
  private readonly hint: Frame;
  private hintFor = '';
  private readonly cap: Frame;
  private readonly pips: Frame[] = [];
  private readonly skipNote: TextLabel;
  private step = -1;
  private moved = 0;
  private fires = 0;
  private weaponAt?: string;
  private doneUntil = 0;
  private tipUntil = 0;
  private hintUntil = 0;
  private lastSpawn?: Model;
  private slopeChecked = 0;
  private spawns = 0;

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
      const pip = make('Frame', { BackgroundColor3: C.dark, BorderSizePixel: 0, Position: UDim2.fromOffset(150 + i * 22, 8), Size: UDim2.fromOffset(16, 16), Visible: false }, this.card);
      corner(pip, 8);
      stroke(pip, C.hay, 1.5, 0.2);
      this.pips.push(pip);
    }
    // How to skip, written on the card (UI audit E13).
    this.skipNote = body(this.card, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -16, 0, 6), Size: UDim2.fromOffset(180, 18), TextScaled: false, TextSize: 13, TextXAlignment: Enum.TextXAlignment.Right, TextColor3: C.muted, Visible: false });
    this.hint = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -24), Size: UDim2.fromOffset(900, 34), Visible: false }, canvas);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Center, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 26) }, this.hint);
    this.card.Activated.Connect(() => this.skip());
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

  private skip(): void {
    if (!this.coaching()) return;
    this.step = STEPS.size();
    this.doneUntil = 0;
    markTip('coach');
  }

  private advance(): void {
    this.step++;
    popIn(this.card);
    if (this.step >= STEPS.size()) {
      this.doneUntil = os.clock() + 5;
      markTip('coach');
    }
  }

  private tip(id: keyof typeof TIPS): void {
    // One at a time: a tip waits while the coach or another tip is up.
    if (!onboard.known || onboard.tips.has(id) || this.coaching() || os.clock() < this.tipUntil || os.clock() < this.doneUntil) return;
    markTip(id);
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

    // Start the coach in a new player's first match, once they're up and about.
    if (this.step < 0 && live && onboard.known && isNewPlayer(onboard.matches) && !onboard.tips.has('coach')) {
      this.step = 0;
      this.weaponAt = weaponStatus.current;
      this.fires = 0;
      popIn(this.card);
    }

    if (this.coaching() && live && ctx.hum) {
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
        if (this.fires > 0) this.advance();
      } else if (s === 4) {
        if (weaponStatus.current !== this.weaponAt) this.advance();
      }
    }

    // One-time tips.
    if (live && moveStatus.overheated) this.tip('overheat');
    if (live && ctx.hum && ctx.hum.Health < ctx.hum.MaxHealth) {
      const at = player.GetAttribute(COMBAT_AT);
      // When the vitals' green "+" shows.
      if (typeIs(at, 'number') && Workspace.GetServerTimeNow() - at >= RECOVER_DELAY) this.tip('recover');
    }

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
    if (live && kind === 'keys' && this.spawns >= 2) this.tip('cursor');

    // What the card shows.
    let show = false;
    if (this.coaching() || now < this.doneUntil) {
      this.cap.Visible = false;
      this.text.Size = new UDim2(1, -32, 0, 30);
    }
    const coach = this.coaching() && live;
    for (let i = 0; i < this.pips.size(); i++) {
      const pip = this.pips[i];
      pip.Visible = coach || (now < this.doneUntil && live);
      const done = i < this.step;
      pip.BackgroundColor3 = done ? C.good : i === this.step ? C.hay : C.dark;
      pip.BackgroundTransparency = done || i === this.step ? 0 : 0.3;
      if (done && !pip.FindFirstChild('Icon')) drawIcon(pip, 'check', 12, C.light, C.good);
    }
    this.skipNote.Visible = coach;
    if (coach) {
      show = true;
      this.head.Text = 'HOW TO PLAY';
      const st = STEPS[this.step];
      this.text.Text = st.text(kind);
      this.skipNote.Text = kind === 'touch' ? 'Tap here to skip' : kind === 'pad' ? 'View button skips' : 'Enter skips';
      const key = kind !== 'touch' && st.key ? st.key(kind) : undefined;
      this.cap.Visible = key !== undefined;
      this.text.Size = new UDim2(1, key !== undefined ? -130 : -32, 0, 30);
      const capText = this.cap.FindFirstChildWhichIsA('TextLabel');
      if (capText && key !== undefined) capText.Text = key;
    } else if (now < this.doneUntil && live) {
      show = true;
      this.head.Text = "YOU'RE READY!";
      this.text.Text = ctx.mode ? ctx.mode.tagline : 'Good luck out there.';
    } else if (now < this.tipUntil && live) show = true;
    this.card.Visible = show;

    // Control hints for the first few matches, for a few seconds after each spawn.
    if (ctx.character !== this.lastSpawn) {
      this.lastSpawn = ctx.character;
      if (ctx.character) {
        this.hintUntil = now + 10;
        this.spawns++;
      }
    }
    const hints = onboard.known && onboard.matches < HINT_MATCHES && kind !== 'touch' && !this.coaching() && !show;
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
