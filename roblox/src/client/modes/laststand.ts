import { Players, RunService, Workspace } from '@rbxts/services';
import { beaconBand } from 'shared/horde';
import { play } from '../sound';
import { C, calmUi, guiOf, isPhone, screen, title, tween } from '../ui/style';
import { modeId, num, state } from './kit';
import { nightWords } from 'shared/hordeEvents';
import { boarComing, chopperCalled, nightNow, sideShown, sideWords, signNow } from './mood';
import { sideOf } from 'shared/nightwatch';
import { onPad } from './rotters';

/**
 * Last Chopper Out's three ways to lose, made plain (pacing plan phase 2):
 *
 * - the radio beacon: the floodlights dim at half its health, turn red with an alarm at a quarter
 *   and die with it, and the lamp on its mast changes with them;
 * - everyone down: "2 CHANCES LEFT", then "LAST CHANCE" in large red letters;
 * - the chopper leaving: a large countdown for anyone not on the pad (the arrow is in ui/top.ts).
 *
 * An event's warning (phase 4) shows here in words too, and a power cut puts the lights out.
 *
 * The rules and the numbers are the server's (server/game/horde.ts).
 */
const player = Players.LocalPlayer;

function live(): boolean {
  return modeId() === 'zombie_survival' && state.GetAttribute('phase') === 'live' && state.GetAttribute('hordePhase') !== undefined && player.GetAttribute('InLobby') !== true;
}

// ---------------------------------------------------------------- the words

function words(): (on: boolean) => void {
  const canvas = screen('LastStand', 6);
  const gui = guiOf(canvas);
  gui.Enabled = false;
  const phone = isPhone();
  const line = (y: number, h: number, w: number) =>
    title(canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, y), Size: UDim2.fromOffset(w, h), TextStrokeTransparency: 0, Visible: false });
  // Clear of the card you wait on while you're down: above it, or beside it on a phone, where it's wider.
  const big = line(phone ? 0.36 : 0.25, phone ? 64 : 84, phone ? 420 : 760);
  if (phone) big.Position = UDim2.fromScale(0.7, 0.36);
  const scale = new Instance('UIScale');
  scale.Parent = big;
  const count = line(phone ? 0.42 : 0.3, phone ? 40 : 56, phone ? 440 : 700);
  const usual = count.Position;
  // Higher, clear of the marker over the trees it's talking about (playtest).
  const higher = usual.sub(UDim2.fromScale(0, phone ? 0.11 : 0.08));
  let lives = -1;
  let ends = 0;
  let second = -1;
  return (on) => {
    gui.Enabled = on;
    if (!on) {
      lives = -1;
      ends = 0;
      big.Visible = false;
      count.Visible = false;
      return;
    }
    const now = os.clock();
    const left = num('lives', -1);
    if (lives >= 0 && left >= 0 && left < lives) {
      const last = left === 0;
      big.Text = last ? 'LAST CHANCE' : `${left + 1} CHANCES LEFT`;
      big.TextColor3 = last ? C.bad : C.hay;
      big.TextTransparency = 0;
      big.TextStrokeTransparency = 0;
      big.Visible = true;
      ends = now + (last ? 3.5 : 2.5);
      play(last ? 'beaconAlarm' : 'cant');
      if (!calmUi()) {
        scale.Scale = 1.25;
        tween(scale, new TweenInfo(0.35, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale: 1 });
      }
    }
    lives = left;
    if (big.Visible) {
      const fade = math.clamp((now - ends + 0.5) / 0.5, 0, 1);
      big.TextTransparency = fade;
      big.TextStrokeTransparency = fade;
      if (fade >= 1) big.Visible = false;
    }
    // The chopper won't wait: everyone not on the pad sees how long is left.
    const lift = state.GetAttribute('chopperLift');
    const wait = typeIs(lift, 'number') ? lift - Workspace.GetServerTimeNow() : -1;
    count.Visible = state.GetAttribute('hordePhase') === 'landed' && wait > 0 && !onPad() && !big.Visible;
    if (count.Visible) {
      count.Position = usual;
      const s = math.ceil(wait);
      count.Text = `CHOPPER LEAVES IN ${s}`;
      count.TextColor3 = s <= 5 ? C.bad : C.hay;
      if (s !== second && s <= 5) play('clockTick');
      second = s;
    } else if (signNow() === 'side' && sideShown() && !big.Visible) {
      // The pilot's call in words, for playing with the sound off.
      count.Visible = true;
      count.Position = higher;
      count.Text = sideWords();
      count.TextColor3 = C.warn;
    } else if (chopperCalled() && !big.Visible) {
      count.Visible = true;
      count.Position = higher;
      count.Text = 'CHOPPER INBOUND';
      count.TextColor3 = C.hay;
    } else if (boarComing() && !big.Visible) {
      const from = boarComing()!;
      count.Visible = true;
      count.Position = higher;
      count.Text = `OLD BOAR: ${sideOf(from.X, from.Z).upper()} SIDE`;
      count.TextColor3 = C.bad;
    } else if (!big.Visible) {
      const night = nightNow();
      if (night?.warning) {
        count.Visible = true;
        count.Position = higher;
        count.Text = nightWords(night.kind, night.side);
        count.TextColor3 = night.kind === 'drop' ? C.hay : C.warn;
      }
    }
  };
}

// ---------------------------------------------------------------- the lights and the alarm

const RED = Color3.fromRGB(255, 70, 50);
const LAMP = [Color3.fromRGB(90, 255, 110), Color3.fromRGB(255, 180, 60), RED, Color3.fromRGB(40, 38, 36)];
/** How bright the floodlights burn at each band of the beacon's health. */
const BRIGHT = [1, 0.5, 0.65, 0];

interface Glow {
  lamp: BasePart;
  color: Color3;
  lights: [Light, number, Color3][];
  /** One of the floodlights, which the beacon's health shows in. The rest only go out in a power cut. */
  flood: boolean;
}

const OUT = ['FloodLamp', 'TowerLamp', 'FloodWash'];

/** How much power reaches the lights: failing in slow dips as a power cut is coming (never a strobe), then none. */
function powerNow(): number {
  const night = nightNow();
  if (night?.kind !== 'power') return 1;
  if (!night.warning) return 0;
  return calmUi() ? 0.45 : 0.3 + 0.5 * math.abs(math.sin(os.clock() * 4));
}

function lights(): (dt: number, on: boolean) => void {
  let glows: Glow[] = [];
  let mast: BasePart | undefined;
  let hill: Instance | undefined;
  let shown = 0;
  let fed = 1;
  let lookIn = 0;
  let alarmIn = 0;
  let hitIn = 0;
  /** Lamps this client has now (the hill can still be arriving), each with how it was built. */
  const find = () => {
    const top = Workspace.FindFirstChild('Farm')?.FindFirstChild('Hilltop') ?? Workspace.FindFirstChild('Hilltop');
    if (top !== hill) {
      hill = top;
      glows = [];
      mast = undefined;
    }
    if (!top) return;
    const had = new Set<BasePart>();
    glows = glows.filter((g) => g.lamp.IsDescendantOf(top));
    for (const g of glows) had.add(g.lamp);
    for (const d of top.GetDescendants()) {
      if (!d.IsA('BasePart')) continue;
      if (d.Name === 'BeaconLamp') mast = d;
      if (!OUT.includes(d.Name) || had.has(d)) continue;
      glows.push({ lamp: d, color: d.Color, lights: d.GetChildren().filter((c): c is Light => c.IsA('Light')).map((l) => [l, l.Brightness, l.Color]), flood: d.Name === 'FloodLamp' });
    }
  };
  const show = (beacon: number, power: number) => {
    for (const g of glows) {
      const band = g.flood || beacon === 3 ? beacon : 0;
      const lit = band === 3 ? LAMP[3] : band === 2 ? RED : g.color.Lerp(new Color3(), 1 - BRIGHT[band]);
      g.lamp.Color = LAMP[3].Lerp(lit, power);
      for (const [l, bright, color] of g.lights) {
        l.Brightness = bright * BRIGHT[band] * power;
        l.Color = band === 2 ? RED : color;
      }
    }
    if (!mast) return;
    // The beacon itself runs on, or there'd be nothing to guard.
    const band = beacon;
    mast.Color = LAMP[band];
    const shine = mast.FindFirstChildOfClass('PointLight');
    if (shine) {
      shine.Color = LAMP[band];
      shine.Enabled = band < 3;
    }
  };
  return (dt, on) => {
    if (!on || state.GetAttribute('beaconHp') === undefined) {
      shown = 0;
      fed = 1;
      lookIn = 0;
      return;
    }
    const band = beaconBand(num('beaconHp', 1));
    const at = state.GetAttribute('beaconAt');
    const spot = typeIs(at, 'Vector3') ? at.add(new Vector3(0, 4, 0)) : undefined;
    if (band > shown) play('floodPop', { at: spot });
    lookIn -= dt;
    const power = powerNow();
    if (power <= 0 && fed > 0) play('floodPop', { at: spot });
    if (power >= 1 && fed < 1) play('floodFlicker', { at: spot });
    const looked = band !== shown || lookIn <= 0;
    if (looked) {
      lookIn = 2;
      shown = band;
      find();
    }
    if (looked || math.abs(power - fed) > 0.02) {
      fed = power;
      show(band, power);
    }
    alarmIn -= dt;
    // Not once the chopper is down: the beacon has done its job.
    const calling = state.GetAttribute('hordePhase') !== 'landed' && state.GetAttribute('hordePhase') !== 'gone';
    if (band === 2 && calling && alarmIn <= 0) {
      alarmIn = 5;
      play('beaconAlarm', { at: spot });
    }
    hitIn -= dt;
    if (state.GetAttribute('beaconHit') === true && hitIn <= 0) {
      hitIn = 0.7 + math.random() * 0.5;
      play('beaconHit', { at: spot });
    }
  };
}

export function startLastStand(): void {
  const stepWords = words();
  const stepLights = lights();
  RunService.Heartbeat.Connect((dt) => {
    const on = live();
    stepWords(on);
    stepLights(dt, on);
  });
}
