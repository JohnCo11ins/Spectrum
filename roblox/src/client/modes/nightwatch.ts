import { CollectionService, Debris, Players, RunService, Workspace } from '@rbxts/services';
import { FENCE_SECTIONS, FOOT_R, FENCE_R, KILL_ZONE_R, TOP_Y, fenceSection } from 'shared/mountain';
import { beaconBand, COAST_BREAK_SECONDS } from 'shared/horde';
import { remote } from 'shared/net';
import { FLARE_GAP, FLARES_PER_WAVE, RADIO, RADIO_IDLE, fenceAlerts, groanGap, radioLine, sideCall, type FenceAlert, type RadioMoment } from 'shared/nightwatch';
import { onAction } from '../binds';
import { shakeLeaves } from '../foliage';
import { qualityLevel } from '../fxbudget';
import { currentGust, currentNight } from '../sky';
import { Loop, captionHook, duck, play, setStill } from '../sound';
import { say, warm, wanting } from '../speech';
import { drawIcon } from '../ui/draw';
import { C, BODY, corner, isPhone, make, stroke } from '../ui/style';
import { burstFromTrees } from '../worldfx';
import { modeId, num, state } from './kit';
import { NIGHT_KINDS, nightCall } from 'shared/hordeEvents';
import { boarComing, eyeSpots, moodNow, nightNow, sideShown, sides, signNow, waveStatus } from './mood';
import { AT_FENCE, CLIMBING, PERCHED, eachRotter, rotterAt } from './rotters';
import { EYES_AT } from './rotterlooks';

/**
 * Last Chopper Out by night (plan phase 4): what makes the dark woods feel alive and lets a new
 * player tell where the next attack is coming from. All of it on this client, from what the
 * Rotter snapshots and MatchState already say:
 *
 * - 4.02 eyes glowing between the trees, on Rotters still climbing far down the slope;
 * - 4.03 trees shaking, twigs snapping and birds bursting out where Rotters climb through;
 * - 4.04 groans placed in the world, mostly from Rotters clawing at the fence;
 * - 4.05 arrows at the screen's edge (or over the fence) for the sections under attack;
 * - 4.06 flares (Y by default): thrown on the server (server/game/flares.ts), flickering and hissing here;
 * - 4.07 wind gusting through the pines, rustles and creaks in the forest round the hill;
 * - 4.08 the rescue pilot on the radio between the big moments;
 * - 4.09 the floodlights by a fence section stutter and spark as it falls;
 * - before each wave (pacing plan phase 3), one sign at a time: the woods fall silent, birds burst
 *   out on the side the wave comes from, then eyes light up there and the pilot names it.
 *
 * - events (phase 4): the pilot's call and a sound as each is coming; and mending the fence.
 *
 * The mist and moonlight (4.01) are in client/sky.ts.
 */
const player = Players.LocalPlayer;

/** Is a Last Chopper Out round being played? */
function live(): boolean {
  return modeId() === 'zombie_survival' && state.GetAttribute('phase') === 'live' && state.GetAttribute('hordePhase') !== undefined;
}

function phase(): string {
  return tostring(state.GetAttribute('hordePhase') ?? '');
}

function forward(yaw: number): Vector3 {
  return new Vector3(math.cos(yaw), 0, math.sin(yaw));
}

function flat(v: Vector3): number {
  return math.sqrt(v.X * v.X + v.Z * v.Z);
}

const pick = <T>(list: T[]): T => list[math.random(0, list.size() - 1)];

// ---------------------------------------------------------------- 4.02 eyes in the trees

const EYE = Color3.fromRGB(196, 255, 90);
/** No eyes this near: the model's own glowing eyes show. */
const EYES_NEAR = 45;
const EYES_FAR = 620;

interface EyeSlot {
  spot: Attachment;
  dots: Frame[];
  glow: Frame;
  id?: number;
  alpha: number;
  blinkAt: number;
  blinkUntil: number;
}

function newEyes(): EyeSlot {
  const spot = new Instance('Attachment');
  spot.Name = 'RotterEyes';
  spot.Parent = Workspace.Terrain;
  // In studs as well as pixels: a pair you can still see a long way down the slope.
  const gui = make('BillboardGui', {
    Name: 'Eyes', Size: new UDim2(0.9, 6, 0.32, 3), LightInfluence: 0, AlwaysOnTop: false, MaxDistance: EYES_FAR,
    ResetOnSpawn: false, ClipsDescendants: false,
  }, spot);
  const glow = make('Frame', {
    Name: 'Glow', BackgroundColor3: EYE, BackgroundTransparency: 1, BorderSizePixel: 0,
    AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromScale(1.5, 2.6),
  }, gui);
  corner(glow, 99);
  const dots: Frame[] = [];
  for (const x of [0.17, 0.83]) {
    const d = make('Frame', {
      BackgroundColor3: EYE, BackgroundTransparency: 1, BorderSizePixel: 0, ZIndex: 2,
      AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(x, 0.5), Size: UDim2.fromScale(0.34, 1),
    }, gui);
    corner(d, 99);
    dots.push(d);
  }
  return { spot, dots, glow, alpha: 0, blinkAt: os.clock() + math.random() * 4, blinkUntil: 0 };
}

function eyes(): (dt: number, cam: Vector3, on: boolean) => void {
  const slots: EyeSlot[] = [];
  let choose = 0;
  return (dt, cam, on) => {
    const want = on ? (qualityLevel() >= 3 ? 36 : 16) : 0;
    while (slots.size() < want) slots.push(newEyes());
    const now = os.clock();
    choose -= dt;
    if (choose <= 0 && want > 0) {
      choose = 0.4;
      const taken = new Set<number>();
      for (const s of slots) if (s.id !== undefined) taken.add(s.id);
      const fresh: number[] = [];
      const keep = new Set<number>();
      eachRotter((id, pos, yaw, doing) => {
        if (doing !== CLIMBING && doing !== 4 && doing !== PERCHED) return;
        if (flat(pos) < FENCE_R + 14) return;
        const to = cam.sub(pos);
        const d = to.Magnitude;
        if (d < EYES_NEAR || d > EYES_FAR) return;
        // Only those looking up the hill your way.
        if (forward(yaw).Dot(new Vector3(to.X, 0, to.Z).Unit) < 0.15) return;
        if (taken.has(id)) keep.add(id);
        else fresh.push(id);
      });
      for (const s of slots) {
        if (s.id !== undefined && !keep.has(s.id)) s.id = undefined;
        if (s.id === undefined && s.alpha <= 0.02 && fresh.size() > 0) {
          // A random one, so the glints spread through the treeline.
          const k = math.random(0, fresh.size() - 1);
          s.id = fresh[k];
          fresh.remove(k);
        }
      }
    }
    // Brighter the darker it is.
    const dark = math.clamp((currentNight() - 0.2) / 0.5, 0, 1);
    slots.forEach((s, i) => {
      const at = s.id !== undefined && i < want ? rotterAt(s.id) : undefined;
      if (!at) s.id = undefined;
      // Lighting up slowly, going out quickly.
      s.alpha = at ? math.min(1, s.alpha + dt * 1.3) : math.max(0, s.alpha - dt * 4);
      if (at) {
        const [pos, yaw, kind] = at;
        const [up, ahead] = EYES_AT[kind];
        s.spot.WorldPosition = pos.add(new Vector3(0, up, 0)).add(forward(yaw).mul(ahead));
      }
      if (now > s.blinkAt) {
        s.blinkUntil = now + 0.13;
        s.blinkAt = now + 1.5 + math.random() * 5;
      }
      const a = s.alpha * dark * (now < s.blinkUntil ? 0 : 1);
      for (const d of s.dots) d.BackgroundTransparency = 1 - a;
      s.glow.BackgroundTransparency = 1 - a * 0.22;
    });
  };
}

// ---------------------------------------------------------------- 4.03 the woods stir, 4.04 groans

function stirrings(): (dt: number, cam: Vector3, on: boolean) => void {
  let woodsIn = 3;
  let groanIn = 1;
  let birdsAt = -99;
  let clawIn = 0;
  let lastPhase = '';
  return (dt, cam, on) => {
    if (!on) {
      lastPhase = '';
      return;
    }
    const p = phase();
    // A wave starting: long moans from down the slope.
    if (p === 'wave' && lastPhase !== 'wave' && lastPhase !== '') {
      const from = eyeSpots();
      play('waveSiren');
      for (let k = 0; k < 4; k++) {
        // From the sides they're really coming up.
        const s = from.size() > 0 ? from[k % from.size()][0] : undefined;
        const a = (s ? math.atan2(s.Z, s.X) : (k / 4) * math.pi * 2) + (math.random() - 0.5) * 0.4;
        task.delay(0.3 + k * 0.7 + math.random() * 0.5, () => play('rotterGroanFar', { at: new Vector3(math.cos(a) * 420, TOP_Y - 110, math.sin(a) * 420) }));
      }
    }
    // A wave seen off.
    if (p !== 'wave' && lastPhase === 'wave' && state.GetAttribute('hordeHeld') !== false) play('waveHeld');
    lastPhase = p;

    woodsIn -= dt;
    groanIn -= dt;
    clawIn -= dt;
    // The hush: nothing stirs but whoever is already at the wire.
    if (signNow() !== 'none') {
      woodsIn = math.max(woodsIn, 0.5);
      groanIn = math.max(groanIn, 0.5);
    }
    if (woodsIn > 0 && groanIn > 0 && clawIn > 0) return;
    let n = 0;
    const climbing: Vector3[] = [];
    const clawing: Vector3[] = [];
    const near: Vector3[] = [];
    eachRotter((_, pos, __, doing, attacking) => {
      n++;
      const d = pos.sub(cam).Magnitude;
      const r = flat(pos);
      if (doing === CLIMBING && r > KILL_ZONE_R + 10 && r < FOOT_R && d < 420) climbing.push(pos);
      if ((doing === AT_FENCE || attacking) && d < 280) clawing.push(pos);
      else if (d < 280) near.push(pos);
    });
    // The wire rattling where they claw at it, quicker the more there are.
    if (clawIn <= 0) {
      clawIn = clawing.size() > 0 ? math.clamp(1.1 - clawing.size() * 0.05, 0.28, 1.1) * (0.7 + math.random() * 0.6) : 0.4;
      if (clawing.size() > 0) play('fenceClaw', { at: pick(clawing).add(new Vector3(0, 3, 0)) });
    }
    if (woodsIn <= 0) {
      woodsIn = 2.2 + math.random() * 3;
      if (climbing.size() > 0) {
        const at = pick(climbing);
        shakeLeaves(at.add(new Vector3(0, 10, 0)), 16, 1.2);
        play('leafRustle', { at });
        if (math.random() < 0.6) play('twigSnap', { at });
        if (math.random() < 0.3) play('forestCreak', { at });
        const now = os.clock();
        if (now - birdsAt > 7 && math.random() < 0.55) {
          birdsAt = now;
          const up = at.add(new Vector3(0, 24, 0));
          // Away from the hill, out over the valley.
          burstFromTrees(up, new Vector3(0, up.Y, 0), math.random(4, 7));
          play('wingsFar', { at: up });
        }
      }
    }
    if (groanIn <= 0) {
      // With nobody about the gap is endless, so look again in a moment (playtest: counting down from
      // endless during setup, the groans never started).
      groanIn = math.min(groanGap(n) * (0.7 + math.random() * 0.6), 4);
      // Mostly from those clawing at the fence, so you hear where the attack is.
      const from = clawing.size() > 0 && (near.size() === 0 || math.random() < 0.7) ? clawing : near;
      if (from.size() > 0) play('rotterGroan', { at: pick(from).add(new Vector3(0, 4, 0)) });
    }
  };
}

// ---------------------------------------------------------------- 4.05 arrows for the fence

interface Arrow {
  box: Frame;
  chevron: Frame;
  rim: UIStroke;
  count: TextLabel;
}

function fenceArrows(): (dt: number, on: boolean) => void {
  const gui = make('ScreenGui', { Name: 'FenceAlerts', ResetOnSpawn: false, IgnoreGuiInset: true, ScreenInsets: Enum.ScreenInsets.None, DisplayOrder: 3, ZIndexBehavior: Enum.ZIndexBehavior.Sibling }, player.WaitForChild('PlayerGui'));
  const size = isPhone() ? 44 : 52;
  const arrows: Arrow[] = [];
  for (let i = 0; i < 3; i++) {
    const box = make('Frame', {
      Name: 'Alert', BackgroundColor3: C.pill, BackgroundTransparency: 0.2, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5),
      Size: UDim2.fromOffset(size, size), Visible: false,
    }, gui);
    corner(box, 99);
    const rim = stroke(box, C.hay, 2.5, 0);
    const chevron = make('Frame', { Name: 'Turn', BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromScale(1, 1) }, box);
    drawIcon(chevron, 'up', math.floor(size * 0.6), C.light);
    const count = make('TextLabel', {
      BackgroundTransparency: 1, Font: BODY, TextSize: isPhone() ? 13 : 14, TextColor3: C.light, TextStrokeTransparency: 0.4,
      AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 1, 2), Size: UDim2.fromOffset(80, 16), Text: '',
    }, box);
    arrows.push({ box, chevron, rim, count });
  }
  let alerts: FenceAlert[] = [];
  let sortIn = 0;
  return (dt, on) => {
    gui.Enabled = on;
    if (!on) return;
    sortIn -= dt;
    if (sortIn <= 0) {
      sortIn = 0.25;
      const at: [number, number][] = [];
      eachRotter((_, pos, __, doing, attacking) => {
        // Not those clawing at the beacon or a player well inside.
        if (doing === AT_FENCE || (attacking && flat(pos) > FENCE_R - 14)) at.push([pos.X, pos.Z]);
      });
      // With the chopper down only the pad matters (and its marker needs the room).
      if (state.GetAttribute('hordePhase') === 'landed') at.clear();
      alerts = fenceAlerts(at, tostring(state.GetAttribute('fenceLooks') ?? ''));
    }
    const cam = Workspace.CurrentCamera;
    const me = (player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined)?.Position;
    const view = cam?.ViewportSize ?? new Vector2(1280, 720);
    const centre = view.div(2);
    const pulse = 0.5 + 0.5 * math.sin(os.clock() * 7);
    /** Where this frame's badges are, so no two sit on top of each other (playtest: neighbours overlapped). */
    const taken: Vector2[] = [];
    const clear = (p: Vector2, step: Vector2): Vector2 => {
      // Each badge already placed can be in the way for two steps.
      for (let n = 0; n < arrows.size() * 2; n++) {
        if (!taken.some((q) => math.abs(q.X - p.X) < 110 && math.abs(q.Y - p.Y) < size + 22)) break;
        p = p.add(step);
      }
      taken.push(p);
      return p;
    };
    arrows.forEach((a, i) => {
      const al = alerts[i];
      const s = al ? fenceSection(al.section) : undefined;
      const spot = s ? new Vector3(s.x, TOP_Y + 7, s.z) : undefined;
      // Not while you're standing right there.
      if (!al || !spot || !cam || (me && new Vector2(me.X - spot.X, me.Z - spot.Z).Magnitude < 22)) {
        a.box.Visible = false;
        return;
      }
      a.box.Visible = true;
      const colour = al.look === 0 ? C.bad : al.look === 1 ? C.warn : C.hay;
      a.rim.Color = colour;
      a.rim.Transparency = al.look === 0 ? pulse * 0.6 : 0;
      a.count.Text = al.look === 0 ? 'BROKEN' : `${al.count} at the fence`;
      a.count.TextColor3 = colour;
      const [v, visible] = cam.WorldToViewportPoint(spot);
      const margin = 60;
      if (visible && v.X > margin && v.X < view.X - margin && v.Y > margin && v.Y < view.Y - margin) {
        // In sight: a marker over the section, pointing down at it.
        // Stacked upward where two sections are nearly in line.
        const over = clear(new Vector2(v.X, v.Y - 46), new Vector2(0, -(size + 24)));
        a.box.Position = UDim2.fromOffset(over.X, over.Y);
        a.chevron.Rotation = 180;
        return;
      }
      // Out of sight: at the edge of the screen, pointing the way to turn.
      let dir = new Vector2(v.X, v.Y).sub(centre);
      if (v.Z < 0) dir = dir.mul(-1);
      if (dir.Magnitude < 1) dir = new Vector2(0, 1);
      dir = dir.Unit;
      const rx = centre.X - margin - 20;
      const ry = centre.Y - margin - 20;
      const k = math.min(rx / math.max(math.abs(dir.X), 1e-3), ry / math.max(math.abs(dir.Y), 1e-3));
      // Sections side by side point nearly the same way: spread them along the edge.
      const side = rx / math.max(math.abs(dir.X), 1e-3) <= ry / math.max(math.abs(dir.Y), 1e-3);
      const at = centre.add(dir.mul(k));
      const p = clear(at, side ? new Vector2(0, at.Y > centre.Y ? -(size + 24) : size + 24) : new Vector2(at.X > centre.X ? -120 : 120, 0));
      a.box.Position = UDim2.fromOffset(p.X, p.Y);
      a.chevron.Rotation = math.deg(math.atan2(dir.Y, dir.X)) + 90;
    });
  };
}

// ---------------------------------------------------------------- 4.06 flares

function flares(): (dt: number) => void {
  let thrownAt = -99;
  onAction('flare', () => {
    if (!live() || phase() === 'gone') return;
    const left = player.GetAttribute('Flares');
    const n = typeIs(left, 'number') ? left : FLARES_PER_WAVE;
    const cam = Workspace.CurrentCamera;
    const root = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    if (!cam || !root || n <= 0 || os.clock() - thrownAt < FLARE_GAP) {
      if (n <= 0) play('cant');
      return;
    }
    thrownAt = os.clock();
    remote('Flare').FireServer(cam.CFrame.LookVector);
    play('flareThrow', { at: root.Position });
  });
  const burning = new Map<BasePart, { light?: PointLight; loop: Loop; base: number; seed: number }>();
  const add = (inst: Instance) => {
    if (!inst.IsA('BasePart') || burning.has(inst)) return;
    const tip = inst.WaitForChild('Tip', 3);
    if (!tip || !inst.Parent) return;
    const light = tip.FindFirstChild('Glow') as PointLight | undefined;
    burning.set(inst, { light, loop: new Loop('flareBurn', tip, 3), base: light?.Brightness ?? 3, seed: math.random() * 100 });
  };
  for (const f of CollectionService.GetTagged('Flare')) task.spawn(add, f);
  CollectionService.GetInstanceAddedSignal('Flare').Connect((f) => task.spawn(add, f));
  CollectionService.GetInstanceRemovedSignal('Flare').Connect((f) => {
    const b = f.IsA('BasePart') ? burning.get(f) : undefined;
    if (!b) return;
    b.loop.destroy();
    burning.delete(f as BasePart);
  });
  return (dt) => {
    const now = Workspace.GetServerTimeNow();
    const t = os.clock();
    for (const [part, b] of burning) {
      const ends = part.GetAttribute('Ends');
      const lit = typeIs(ends, 'number') && now < ends;
      b.loop.set(lit ? 1 : 0, dt, 0.9 + math.noise(t * 3, b.seed) * 0.15);
      if (b.light && lit) {
        // A flare never burns steady: it gutters and flares.
        const flick = 0.8 + math.noise(t * 11, b.seed) * 0.35 + math.noise(t * 31, b.seed + 7) * 0.12;
        const dim = math.clamp((ends as number) - now, 0, 3) / 3;
        b.light.Brightness = b.base * flick * (0.45 + 0.55 * dim);
      }
    }
  };
}

// ---------------------------------------------------------------- 4.07 wind and the forest

function forest(): (dt: number, cam: Vector3, on: boolean) => void {
  const gusts = new Loop('ambWind', undefined, 1.2);
  let rustleIn = 2;
  let creakIn = 8;
  return (dt, cam, on) => {
    const gust = currentGust();
    // The gusts on top of the farm's own wind bed (client/sfx.ts), rising and falling with the trees.
    gusts.set(on ? math.clamp((gust - 0.75) / 0.8, 0, 1) * 0.9 : 0, dt, 0.85 + gust * 0.15);
    if (!on) return;
    rustleIn -= dt * math.max(0.4, gust);
    creakIn -= dt;
    // Somewhere in the treeline round you, more in the gusts.
    const around = () => {
      const a = math.atan2(cam.Z, cam.X) + (math.random() - 0.5) * math.pi * 1.6;
      const r = KILL_ZONE_R + 15 + math.random() * 70;
      return new Vector3(math.cos(a) * r, TOP_Y - 18, math.sin(a) * r);
    };
    if (signNow() !== 'none') {
      rustleIn = math.max(rustleIn, 1);
      creakIn = math.max(creakIn, 2);
    }
    if (rustleIn <= 0) {
      rustleIn = 1.5 + math.random() * 2.5;
      play('leafRustle', { at: around(), vol: math.clamp(gust, 0.4, 1.3) * 0.8 });
    }
    if (creakIn <= 0) {
      creakIn = 6 + math.random() * 9;
      play('forestCreak', { at: around() });
    }
  };
}

// ---------------------------------------------------------------- 4.08 the pilot on the radio

function radio(): (dt: number, on: boolean) => void {
  const used = new Map<RadioMoment, number>();
  let quiet = 0;
  let lastPhase = '';
  let lastUp = -1;
  let downAt = -99;
  let close = false;
  let boar = false;
  let band = 0;
  let warmed = false;
  /** The side last fetched, and the one last called. */
  let fetched = '';
  let named = '';
  /** The event last fetched, and whether the one under way has been called. */
  let soon = '';
  let called = false;
  const call = (moment: RadioMoment, after = 0) => {
    const n = used.get(moment) ?? 0;
    used.set(moment, n + 1);
    tell(radioLine(moment, n), after);
  };
  const tell = (line: string, after = 0) => {
    quiet = 0;
    task.delay(after, () => {
      if (!live()) return;
      play('radioStatic');
      task.delay(0.3, () =>
        say('pilot', line, {
          wait: 4,
          started: (seconds) => {
            duck('rest', 0.8, seconds);
            captionHook.fn?.(`Radio: ${line}`);
            task.delay(seconds, () => play('radioStatic'));
          },
          // Not fetched in time: the words still come up for anyone with captions on.
          missed: () => captionHook.fn?.(`Radio: ${line}`),
        }),
      );
    });
  };
  return (dt, on) => {
    if (!on) {
      lastPhase = '';
      lastUp = -1;
      close = false;
      boar = false;
      band = 0;
      fetched = '';
      named = '';
      soon = '';
      called = false;
      return;
    }
    if (!warmed) {
      warmed = true;
      // Fetch the pilot's lines quietly, the first ones first.
      const all: string[] = [];
      for (const [, lines] of pairs(RADIO)) for (const l of lines) all.push(l);
      task.spawn(() => warm(() => {
        const due = all.find((l) => wanting('pilot', l));
        return due !== undefined ? ['pilot', due] : undefined;
      }));
    }
    quiet += dt;
    const p = phase();
    if (p !== lastPhase) {
      const was = lastPhase;
      lastPhase = p;
      if (p === 'setup') call('setup', 0.3);
      // Straight away, to be done before the pilot names the next side (no time for it before an early wave).
      else if (p === 'break' && was === 'wave' && state.GetAttribute('hordeHeld') !== false) {
        if (num('hordeEnds') - Workspace.GetServerTimeNow() > COAST_BREAK_SECONDS + 0.5) call('waveHeld', 0.2);
      }
      else if (p === 'inbound') call('inbound', 0.8);
      else if (p === 'landed') call('landed', 0.5);
    }
    if (p === 'inbound' && !close && num('chopperLand') - Workspace.GetServerTimeNow() < 12) {
      close = true;
      call('close');
    }
    const huge = boarComing() !== undefined;
    if (huge && !boar) call('boar', 0.8);
    boar = huge;
    // Which side is next: fetched as soon as the server has picked, said as the eyes light up.
    const from = sides();
    if (from.size() > 0) {
      const line = sideCall(from);
      const key = `${num('hordeWave')} ${line}`;
      if ((p === 'setup' || p === 'break') && fetched !== key) {
        fetched = key;
        task.spawn(() => warm(() => (wanting('pilot', line) ? ['pilot', line] : undefined)));
      }
      if (named !== key && signNow() === 'side') {
        named = key;
        tell(line);
      }
    }
    // An event: its line fetched as the wave starts, said as the warning comes, with a sound of its own.
    const due = tostring(state.GetAttribute('nightSoon') ?? '');
    if (due !== soon) {
      soon = due;
      const [name, side] = due.split(':');
      const kind = NIGHT_KINDS.find((k) => k === name);
      if (kind !== undefined) {
        const line = nightCall(kind, side ?? '');
        task.spawn(() => warm(() => (wanting('pilot', line) ? ['pilot', line] : undefined)));
      }
    }
    const night = nightNow();
    if (night && !called) {
      const at = night.at;
      if (night.kind === 'power') play('floodFlicker', { at: new Vector3(0, TOP_Y + 18, 0) });
      else if (night.kind === 'weak') play('bruteCry', { at });
      else if (night.kind === 'honker') play('rotterGroanFar', { at: new Vector3(0, TOP_Y, 0) });
      tell(nightCall(night.kind, night.side), 0.4);
    }
    called = night !== undefined;
    const up = num('fenceUp', -1);
    // Not over the pilot naming a side.
    if (lastUp >= 0 && up < lastUp && os.clock() - downAt > 25 && !sideShown() && !night?.warning) {
      downAt = os.clock();
      call('fenceDown', 1.5);
    }
    lastUp = up;
    const now = beaconBand(num('beaconHp', 1));
    if (now > band) call(now === 3 ? 'beaconDark' : now === 2 ? 'beaconLow' : 'beaconHalf', now === 3 ? 0.4 : 1);
    band = now;
    if (p === 'wave' && quiet > RADIO_IDLE) call('idle');
  };
}

// ---------------------------------------------------------------- signs of the next wave (pacing plan phase 3)

/** Past here a Rotter is out of the trees. */
const TREELINE = KILL_ZONE_R + 6;
/** The rush starts by now even if none has been seen (they can be held up on the trail). */
const BREAKS_BY = 32;

const FLY = 5.5;

/**
 * Birds bursting out of the trees at `at` and over the hill along `dir`. The farm's own brown birds
 * can't be made out against a night sky (playtest), so these are pale with moonlight and larger.
 */
function moonFlock(at: Vector3, dir: Vector3, n: number): void {
  const bits = new Instance('Folder');
  bits.Name = 'MoonFlock';
  bits.Parent = Workspace;
  const part = (cls: 'Part' | 'WedgePart', size: Vector3) => {
    const p = new Instance(cls);
    p.Size = size;
    p.Color = Color3.fromRGB(104, 116, 136);
    p.Material = Enum.Material.Neon;
    p.Anchored = true;
    p.CanCollide = false;
    p.CanQuery = false;
    p.CanTouch = false;
    p.CastShadow = false;
    p.Transparency = 1;
    p.Parent = bits;
    return p;
  };
  const side = new Vector3(-dir.Z, 0, dir.X);
  const birds: { body: BasePart; wings: BasePart[]; pos: Vector3; way: Vector3; wait: number; beat: number }[] = [];
  for (let i = 0; i < n; i++)
    birds.push({
      body: part('Part', new Vector3(0.45, 0.45, 1.5)),
      // Wedges lie flat as swept, pointed wings.
      wings: [part('WedgePart', new Vector3(0.12, 1.1, 2.3)), part('WedgePart', new Vector3(0.12, 1.1, 2.3))],
      pos: at.add(side.mul((math.random() - 0.5) * 22)).add(new Vector3(0, (math.random() - 0.5) * 8, 0)),
      way: dir.add(side.mul((math.random() - 0.5) * 0.9)).Unit,
      wait: math.random() * 0.6,
      beat: math.random(),
    });
  let t = 0;
  const conn = RunService.RenderStepped.Connect((dt) => {
    t += dt;
    if (t > FLY + 0.6) {
      conn.Disconnect();
      bits.Destroy();
      return;
    }
    for (const b of birds) {
      const k = t - b.wait;
      if (k < 0) continue;
      const vel = b.way.mul(math.min(34, 14 + k * 12)).add(new Vector3(0, k < 1 ? 9 : 3, 0));
      b.pos = b.pos.add(vel.mul(dt));
      // Hard flapping to get away, easing as they go.
      b.beat += dt * (k < 1.6 ? 7 : 5);
      const cf = CFrame.lookAt(b.pos, b.pos.add(vel));
      const lift = 0.15 + math.sin(b.beat * math.pi * 2) * 0.8;
      b.body.CFrame = cf;
      b.wings.forEach((w, i) => {
        const out = i === 0 ? 1 : -1;
        const root = cf.mul(new CFrame(0.15 * out, 0.1, 0)).mul(CFrame.Angles(0, 0, lift * out));
        w.CFrame = root.mul(CFrame.fromMatrix(new Vector3(1.15 * out, 0, 0), new Vector3(0, out, 0), new Vector3(0, 0, -1), new Vector3(-out, 0, 0)));
      });
      const clear = 1 - math.min(1, k / 0.25) * math.clamp((FLY - k) / 1, 0, 1);
      b.body.Transparency = clear;
      for (const w of b.wings) w.Transparency = clear;
    }
  });
}

function signs(): (dt: number, on: boolean) => void {
  let lastPhase = '';
  let waveAt = 0;
  let flown = '';
  let lookIn = 0;
  /** Rotters left over from the wave before. */
  const old = new Set<number>();
  return (dt, on) => {
    const sign = on ? signNow() : 'none';
    // The night and the wind drop away, and come back with the wave.
    setStill(on && moodNow() !== 'none' && sign !== 'none' ? (sign === 'side' ? 0.15 : 0.05) : 1);
    if (!on) {
      lastPhase = '';
      flown = '';
      waveStatus.broke = false;
      return;
    }
    const p = phase();
    if (p !== lastPhase) {
      lastPhase = p;
      if (p === 'wave') {
        waveAt = os.clock();
        waveStatus.broke = false;
        old.clear();
        eachRotter((id) => old.add(id));
      }
    }
    // Ready before the next wave: the music looked first and hit for an instant as it started (playtest).
    if (p !== 'wave') waveStatus.broke = false;
    const key = `${num('hordeWave')}`;
    if (sign === 'birds' && flown !== key) {
      flown = key;
      eyeSpots().forEach((side, i) =>
        task.delay(i * 0.35, () => {
          shakeLeaves(side[0], 18, 1.4);
          // Scared up by what's climbing behind them: over the hilltop and through the floodlights.
          const at = side[0].add(new Vector3(0, 8, 0));
          moonFlock(at, new Vector3(-at.X, 0, -at.Z).Unit, qualityLevel() >= 3 ? 14 : 8);
          play('wingsFar', { at });
          play('twigSnap', { at });
        }),
      );
    }
    if (p === 'wave' && !waveStatus.broke) {
      lookIn -= dt;
      if (lookIn > 0) return;
      lookIn = 0.15;
      let out = os.clock() - waveAt > BREAKS_BY;
      eachRotter((id, pos) => {
        if (!old.has(id) && flat(pos) < TREELINE) out = true;
      });
      if (out) {
        waveStatus.broke = true;
        play('waveBreaks');
      }
    }
  };
}

/** Eyes that light up in the trees on the next wave's sides, before there's anyone to own them. */
function waitingEyes(): (dt: number, on: boolean) => void {
  const slots: EyeSlot[] = [];
  let shown = '';
  return (dt, on) => {
    const lit = on && sideShown() && num('hordeWave') < num('hordeWaves', 99) + 1;
    const where = on ? tostring(state.GetAttribute('hordeEyes') ?? '') : '';
    if (lit && where !== shown) {
      shown = where;
      const all: Vector3[] = [];
      for (const side of eyeSpots()) for (const p of side) all.push(p);
      while (slots.size() < all.size()) {
        const s = newEyes();
        // Bigger than a real pair: they have to be spotted in three seconds.
        (s.glow.Parent as BillboardGui).Size = new UDim2(2.4, 6, 0.9, 3);
        slots.push(s);
      }
      slots.forEach((s, i) => {
        s.alpha = i < all.size() ? -math.random() * 0.8 : 0;
        s.id = i < all.size() ? i : undefined;
        if (all[i]) s.spot.WorldPosition = all[i];
      });
    }
    if (!lit) shown = '';
    const now = os.clock();
    for (const s of slots) {
      // One pair after another (each starts a little below nothing), and out together.
      s.alpha = lit && s.id !== undefined ? math.min(1, s.alpha + dt * 1.6) : math.max(0, s.alpha - dt * 1.5);
      if (now > s.blinkAt) {
        s.blinkUntil = now + 0.13;
        s.blinkAt = now + 1 + math.random() * 3;
      }
      const a = math.max(0, s.alpha) * (now < s.blinkUntil ? 0 : 1);
      for (const d of s.dots) d.BackgroundTransparency = 1 - a;
      s.glow.BackgroundTransparency = 1 - a * 0.3;
    }
  };
}

// ---------------------------------------------------------------- 4.09 floodlights stutter

const SPARK = 'rbxassetid://107452601866554'; // painted twinkle

function floodlights(): (on: boolean) => void {
  let lamps: BasePart[] = [];
  let looks = '';
  const find = () => {
    lamps = [];
    const top = Workspace.FindFirstChild('Farm')?.FindFirstChild('Hilltop') ?? Workspace.FindFirstChild('Hilltop');
    if (top) for (const d of top.GetDescendants()) if (d.IsA('BasePart') && d.Name === 'FloodLamp') lamps.push(d);
  };
  const flicker = (section: number) => {
    if (lamps.size() === 0 || !lamps[0].Parent) find();
    const s = fenceSection(section);
    let best = math.huge;
    for (const l of lamps) best = math.min(best, angleBetween(math.atan2(l.Position.Z, l.Position.X), s.angle));
    const these = lamps.filter((l) => angleBetween(math.atan2(l.Position.Z, l.Position.X), s.angle) <= best + 0.05);
    if (these.size() === 0) return;
    play('floodPop', { at: these[0].Position });
    play('floodFlicker', { at: these[0].Position });
    for (const l of these) {
      const sparks = new Instance('ParticleEmitter');
      sparks.Texture = SPARK;
      sparks.Color = new ColorSequence(Color3.fromRGB(255, 236, 190));
      sparks.LightEmission = 1;
      sparks.Size = new NumberSequence(0.3, 0);
      sparks.Lifetime = new NumberRange(0.4, 1);
      sparks.Speed = new NumberRange(8, 18);
      sparks.SpreadAngle = new Vector2(80, 80);
      sparks.Acceleration = new Vector3(0, -50, 0);
      sparks.Enabled = false;
      sparks.Parent = l;
      sparks.Emit(24);
      Debris.AddItem(sparks, 2);
    }
    task.spawn(() => {
      const stopAt = os.clock() + 2.4;
      let lit = true;
      while (os.clock() < stopAt) {
        lit = !lit && math.random() < 0.8;
        for (const l of these) {
          if (!l.Parent) continue;
          l.Transparency = lit ? 0 : 0.75;
          for (const c of l.GetChildren()) if (c.IsA('Light')) c.Enabled = lit;
        }
        task.wait(lit ? 0.04 + math.random() * 0.25 : 0.03 + math.random() * 0.12);
      }
      for (const l of these) {
        if (!l.Parent) continue;
        l.Transparency = 0;
        for (const c of l.GetChildren()) if (c.IsA('Light')) c.Enabled = true;
      }
    });
  };
  return (on) => {
    if (!on) {
      looks = '';
      lamps = [];
      return;
    }
    const now = tostring(state.GetAttribute('fenceLooks') ?? '');
    if (now === looks) return;
    if (looks.size() === now.size())
      for (let i = 0; i < math.min(now.size(), FENCE_SECTIONS); i++) {
        const [is, was] = [now.sub(i + 1, i + 1), looks.sub(i + 1, i + 1)];
        if (is >= was) continue; // whole still, or mended
        const s = fenceSection(i);
        play(is === '0' ? 'fenceFall' : 'fenceTear', { at: new Vector3(s.x, TOP_Y + 4, s.z) });
        if (is === '0') flicker(i);
      }
    looks = now;
  };
}

function angleBetween(a: number, b: number): number {
  const turn = math.pi * 2;
  const d = (((a - b) % turn) + turn) % turn;
  return math.min(d, turn - d);
}

// ---------------------------------------------------------------- mending the fence (pacing plan phase 4)

/** Wire rattling tight while you mend a section, and a chime once it's whole. The words are the goal line's. */
function mending(): (dt: number, on: boolean) => void {
  let rattle = 0;
  let share = 0;
  return (dt, on) => {
    const now = on ? player.GetAttribute('Mending') : undefined;
    if (!typeIs(now, 'number')) {
      if (on && share >= 0.9) play('heal');
      share = 0;
      rattle = 0;
      return;
    }
    share = now;
    rattle -= dt;
    if (rattle > 0) return;
    rattle = 0.75;
    play('fenceMend');
  };
}

// ---------------------------------------------------------------- start

export function startNightWatch(): void {
  const stepEyes = eyes();
  const stepStir = stirrings();
  const stepArrows = fenceArrows();
  const stepFlares = flares();
  const stepForest = forest();
  const stepRadio = radio();
  const stepLights = floodlights();
  const stepSigns = signs();
  const stepWaiting = waitingEyes();
  const stepMending = mending();
  RunService.RenderStepped.Connect((dt) => {
    const on = live();
    const cam = Workspace.CurrentCamera?.CFrame.Position ?? Vector3.zero;
    stepEyes(dt, cam, on);
    stepWaiting(dt, on);
    stepArrows(dt, on && phase() !== 'setup' && phase() !== 'gone');
    stepFlares(dt);
  });
  RunService.Heartbeat.Connect((dt) => {
    const on = live();
    const cam = Workspace.CurrentCamera?.CFrame.Position ?? Vector3.zero;
    stepSigns(dt, on);
    stepStir(dt, cam, on);
    stepForest(dt, cam, on);
    stepRadio(dt, on);
    stepLights(on);
    stepMending(dt, on);
  });
}
