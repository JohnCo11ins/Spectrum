import { Debris, Players, RunService, TweenService, Workspace } from '@rbxts/services';
import { cityHeight, cityOpen } from 'shared/city';
import { flashScale, fxScale } from '../fxbudget';
import { TEX, emitter, fade, grow } from '../weaponfx';
import { playerById } from 'shared/roster';
import { lobbyStatus } from '../ui/lobby';
import { C, LAYER, corner, make, popIn, screen, title, calmUi, guiOf } from '../ui/style';
import { captionHook, play } from '../sound';
import { buzz } from '../haptics';
import { keyLabel } from '../binds';
import { usingTouch } from '../foot';
import { markTip, onboard } from '../onboarding';
import { toast } from '../ui/kit';
import { shake } from '../camshake';
import { pickerStatus } from '../pickerStage';
import { ROLL_AT } from 'shared/roll';
import type { TipId } from 'shared/onboarding';
import { attacking, eggFacts, eggSpot, eggStage, rootAt, stageLeft } from './eggwatch';
import { deco, modeId, num, state } from './kit';

/**
 * Bad Egg on this screen: which side you are on while you get ready, the alarm and the egg's
 * ticking once it is set, the bar while somebody sets it or makes it safe, and how the round
 * ended. The score, the clock, the line saying what to do and the markers are in ui/top.ts.
 */
const player = Players.LocalPlayer;
const STINK = Color3.fromRGB(140, 190, 60);

/** Pieces in the ring. */
const RING = 30;
/** How far off somebody at work on the egg can be heard. */
const WORK_RANGE = 75;

const ENDS: Record<string, [won: string, lost: string]> = {
  wipe: ['The other team is out', 'Your team is out'],
  boom: ['The stink egg went off', 'The stink egg went off'],
  defused: ['The stink egg was made safe', 'They made the stink egg safe'],
  time: ['They never set the egg', 'The egg was never set'],
};

export function startBadEgg(): void {
  const canvas = screen('BadEgg', LAYER.hud);
  const gui = guiOf(canvas);
  gui.Enabled = false;
  const big = title(canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.3), Size: UDim2.fromOffset(700, 46), Text: '' });
  const small = title(canvas, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0.3, 28), Size: UDim2.fromOffset(760, 26), Text: '', TextColor3: C.cream, TextScaled: false, TextSize: 21 });
  // Setting it, or making it safe: a ring under the crosshair, with the seconds left in it.
  const work = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0.58), Size: UDim2.fromOffset(300, 112), Visible: false }, canvas);
  const workText = title(work, { Size: new UDim2(1, 0, 0, 22), Text: '' });
  const plate = make('Frame', { BackgroundColor3: C.dark, BackgroundTransparency: 0.35, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 30), Size: UDim2.fromOffset(78, 78) }, work);
  corner(plate, 39);
  const workLeft = title(plate, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(44, 30), Text: '' });
  const ticks: Frame[] = [];
  for (let i = 0; i < RING; i++) {
    const a = (i / RING) * math.pi * 2;
    const t = make('Frame', { BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, math.sin(a) * 32, 0.5, -math.cos(a) * 32), Size: UDim2.fromOffset(5, 10), Rotation: math.deg(a) }, plate);
    corner(t, 2);
    ticks.push(t);
  }

  let stage = '';
  let alarmUntil = 0;
  let tickAt = 0;
  let workAt = 0;
  let hintAt = 0;
  let wornFor = 0;

  /** Said once to a player, ever, at the moment it is needed. */
  const hint = (id: TipId, head: string, line: string) => {
    if (!onboard.known || onboard.tips.has(id) || os.clock() < hintAt) return;
    hintAt = os.clock() + 6;
    markTip(id);
    toast(head, line);
  };
  const hints = (now: string, dt: number) => {
    const f = eggFacts();
    const hum = player.Character?.FindFirstChildOfClass('Humanoid');
    if (!f || !hum || hum.Health <= 0 || (now !== 'live' && now !== 'planted')) return;
    wornFor += dt;
    if (player.Character?.GetAttribute(ROLL_AT) !== undefined) markTip('badRoll');
    if (f.attacking && f.wearing && f.here) hint('badPlant', 'SET THE EGG', 'Stand still in the square.');
    else if (f.attacking && f.wearing) hint('badCarry', 'YOU HAVE THE EGG', 'Carry it to A or B.');
    else if (!f.attacking && now === 'planted' && f.here) hint('badDefuse', 'MAKE IT SAFE', 'Stand still by the egg.');
    else if (wornFor > 6) hint('badRoll', 'NO JETPACKS HERE', usingTouch() ? 'Hold JUMP to roll out of trouble.' : `Press ${keyLabel('slide')} to roll out of trouble.`);
  };

  /** The egg goes off: the site is lost in green stink, slime and feathers, and clear again in a few seconds. */
  const boom = (at: Vector3) => {
    play('boomBig', { at });
    play('stink', { at });
    const me = rootAt(player);
    if (me) shake(math.clamp(1 - me.sub(at).Magnitude / 200, 0.1, 1) * 0.8);
    const a = new Instance('Attachment');
    a.WorldPosition = at.add(new Vector3(0, 2, 0));
    a.Parent = Workspace.Terrain;
    const pale = STINK.Lerp(new Color3(1, 1, 0.8), 0.35);
    const rich = math.max(0.35, fxScale());
    const burst = (n: number, spec: Parameters<typeof emitter>[1]) => emitter(a, spec).Emit(math.ceil(n * rich));
    burst(26, { texture: TEX.smoke, color: pale, size: grow(6, 24), transparency: fade(0.15, 1), lifetime: [2.2, 3.6], speed: [14, 34], spread: 180, drag: 2.2, spin: [-40, 40] });
    burst(12, { texture: TEX.smoke, color: STINK, size: grow(4, 14), transparency: fade(0.05, 1), lifetime: [1.4, 2.2], speed: [20, 44], spread: 60, drag: 2 });
    burst(40, { texture: TEX.drop, color: STINK, size: grow(1.1, 0.5), transparency: fade(0, 0.6), lifetime: [0.9, 1.6], speed: [30, 60], spread: 65, accel: new Vector3(0, -80, 0) });
    burst(26, { texture: TEX.feather, color: new Color3(1, 0.98, 0.92), size: grow(0.9, 0.9), transparency: fade(0, 1), lifetime: [3, 5], speed: [12, 30], spread: 80, accel: new Vector3(0, -4, 0), drag: 1.6, spin: [-160, 160] });
    // (With flashes turned down there is no flash, only the cloud.)
    const glow = new Instance('PointLight');
    glow.Color = STINK;
    glow.Range = 50;
    glow.Brightness = 4 * flashScale();
    glow.Parent = a;
    TweenService.Create(glow, new TweenInfo(1.2), { Brightness: 0 }).Play();
    // Slime where it landed, drying up.
    for (let i = 0; i < math.ceil(12 * rich); i++) {
      const [turn, off] = [math.random() * math.pi * 2, 4 + math.random() * 22];
      const [x, z] = [at.X + math.cos(turn) * off, at.Z + math.sin(turn) * off];
      if (!cityOpen(x, z, 2)) continue;
      const wide = 2 + math.random() * 4;
      const blot = deco(Workspace, new Vector3(0.12, wide, wide), STINK.Lerp(new Color3(), math.random() * 0.25), Enum.Material.SmoothPlastic, Enum.PartType.Cylinder);
      blot.CFrame = new CFrame(x, cityHeight(x, z) + 0.12, z).mul(CFrame.Angles(0, 0, math.pi / 2));
      blot.Transparency = 1;
      TweenService.Create(blot, new TweenInfo(0.15, Enum.EasingStyle.Linear, Enum.EasingDirection.Out, 0, false, 0.3 + off / 50), { Transparency: 0 }).Play();
      task.delay(4, () => TweenService.Create(blot, new TweenInfo(1.5), { Transparency: 1 }).Play());
      Debris.AddItem(blot, 6);
    }
    Debris.AddItem(a, 6);
  };

  const changed = (now: string) => {
    if (now === 'planted') {
      alarmUntil = os.clock() + 3.5;
      captionHook.fn?.(`Alarm: the egg is set at ${tostring(state.GetAttribute('badSite'))}`, eggSpot());
      play('finalCircle');
      popIn(big);
    } else if (now === 'over') {
      const team = player.GetAttribute('Team');
      const won = state.GetAttribute('badWon') === team;
      if (typeIs(team, 'number') && team >= 0) play(won ? 'capture' : 'hillMoves');
      const at = eggSpot();
      if (state.GetAttribute('badHow') === 'boom' && at) boom(at);
      popIn(big);
    } else if (now === 'live' && num('badRound') > 1) play('go');
  };

  RunService.RenderStepped.Connect((dt) => {
    const now = modeId() === 'bad_egg' ? eggStage() : '';
    const phase = state.GetAttribute('phase');
    const on = now !== '' && (phase === 'live' || phase === 'countdown') && !lobbyStatus.open && !pickerStatus.open;
    if (now !== stage) {
      stage = now;
      if (on && phase === 'live') changed(now);
    }
    gui.Enabled = on;
    if (!on) return;
    hints(now, dt);
    const team = player.GetAttribute('Team');
    const playing = typeIs(team, 'number') && team >= 0;
    let line = '';
    let under = '';
    let color = C.light;
    if (now === 'ready') {
      const left = math.max(1, math.ceil(phase === 'countdown' ? num('timeLeft') : stageLeft()));
      line = !playing ? `Round ${num('badRound', 1)} in ${left}` : attacking() ? `YOU ATTACK  ·  ${left}` : `YOU DEFEND  ·  ${left}`;
      under = !playing ? '' : attacking() ? 'Set the stink egg at A or B, or knock them all out' : 'Keep the egg away from A and B, or knock them all out';
      color = attacking() && playing ? C.hay : C.light;
    } else if (now === 'planted' && os.clock() < alarmUntil) {
      line = `THE EGG IS SET AT ${tostring(state.GetAttribute('badSite'))}!`;
      under = !playing ? '' : attacking() ? 'Guard it until it goes off' : 'Get there and stand still by it to make it safe';
      color = math.sin(os.clock() * 10) > 0 || calmUi() ? C.bad.Lerp(C.light, 0.25) : C.hay;
    } else if (now === 'over') {
      const won = state.GetAttribute('badWon') === team;
      const ends = ENDS[tostring(state.GetAttribute('badHow'))];
      line = !playing ? 'ROUND OVER' : won ? 'ROUND WON' : 'ROUND LOST';
      under = `${ends ? ends[won || !playing ? 0 : 1] : ''}  ·  Sides swap next`;
      color = won ? C.good.Lerp(C.light, 0.2) : C.cream;
    }
    big.Text = line;
    small.Text = under;
    big.TextColor3 = color;

    // The ring: yours, or the teammate's you can hear at it. Never the other side's.
    const kind = state.GetAttribute('badWork');
    const who = playerById(state.GetAttribute('badWorker'));
    const mine = who !== undefined && who === player;
    work.Visible = typeIs(kind, 'string') && who !== undefined && (mine || (playing && who.GetAttribute('Team') === team));
    if (work.Visible) {
      const k = (Workspace.GetServerTimeNow() - num('badWorkAt')) / math.max(0.1, num('badWorkFor', 1));
      const color2 = kind === 'plant' ? C.hay : C.good;
      for (let i = 0; i < RING; i++) {
        const on2 = i < k * RING;
        ticks[i].BackgroundColor3 = on2 ? color2 : C.cream;
        ticks[i].BackgroundTransparency = on2 ? 0 : 0.75;
      }
      workLeft.Text = string.format('%.1f', math.max(0, (1 - k) * num('badWorkFor', 1)));
      workText.Text = mine ? (kind === 'plant' ? 'SETTING THE EGG' : 'MAKING IT SAFE') : `${who!.DisplayName} is ${kind === 'plant' ? 'setting the egg' : 'making it safe'}`;
    }

    // Somebody at work on it is heard by everyone near, whichever side.
    if (typeIs(kind, 'string') && os.clock() >= workAt) {
      workAt = os.clock() + 0.45;
      const spot = rootAt(who);
      const ear = Workspace.CurrentCamera?.CFrame.Position;
      if (spot && ear && ear.sub(spot).Magnitude < WORK_RANGE) {
        play('countTick', { at: spot, pitch: kind === 'plant' ? 0.55 : 0.8, range: WORK_RANGE });
        if (!mine) captionHook.fn?.(kind === 'plant' ? 'Somebody setting the egg' : 'Somebody at the egg', spot);
      }
      if (mine) buzz('work');
    }

    // The egg ticks, faster and faster, from where it lies.
    if (now === 'planted' && os.clock() >= tickAt) {
      const left = math.max(0, stageLeft());
      tickAt = os.clock() + math.clamp(left / 30, 0.14, 1);
      const at = eggSpot();
      if (at) play('countTick', { at, pitch: 1 + math.clamp(1 - left / 40, 0, 1) * 0.6 });
      const me = rootAt(player);
      if (at && me && me.sub(at).Magnitude < 60) buzz('tick');
      if (at) captionHook.fn?.('Egg ticking', at);
    }
  });
}
