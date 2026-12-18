import { CollectionService, Players, RunService, Stats, UserInputService } from '@rbxts/services';
import { BUDGETS, perf, tier } from '../perf';
import { BODY, C, corner, make, screen, stroke, title, LAYER } from './style';
import { matchState } from 'shared/net';
import { playerSettings } from '../settings';
import { toast } from './kit';
import { fxStats } from '../fxstats';

/**
 * A performance overlay for testing (plan 12.12), shown and hidden with F3. It shows frames a
 * second, the average and worst frame times against this device tier's budget, client memory,
 * how many parts and instances exist, and network use, each turning orange then red when it
 * goes over its budget. Numbers the engine doesn't share with scripts on a device are left out.
 */

/** Frame times of the last few seconds, for the average and the worst 1%. */
const times: number[] = [];
const KEEP = 240;

export const perfLog = {
  /** Every reading taken while the overlay (or a benchmark) is recording. */
  samples: [] as { t: number; ms: number; mem: number }[],
  recording: false,
};

function stat(name: string): number | undefined {
  const [ok, v] = pcall(() => (Stats as unknown as Record<string, unknown>)[name]);
  return ok && typeIs(v, 'number') ? v : undefined;
}

function memory(tag?: Enum.DeveloperMemoryTag): number | undefined {
  const [ok, v] = pcall(() => (tag ? Stats.GetMemoryUsageMbForTag(tag) : Stats.GetTotalMemoryUsageMb()));
  return ok && typeIs(v, 'number') ? v : undefined;
}

export function frameStats(): { avg: number; worst: number; fps: number } {
  if (times.size() === 0) return { avg: 0, worst: 0, fps: 0 };
  let sum = 0;
  for (const t of times) sum += t;
  const sorted = [...times].sort((a, b) => a > b);
  const worst = sorted[math.min(sorted.size() - 1, math.floor(sorted.size() * 0.01))];
  const avg = sum / times.size();
  return { avg: avg * 1000, worst: worst * 1000, fps: 1 / avg };
}

export function startPerfHud(): void {
  const canvas = screen('PerfHud', LAYER.perfHud);
  const panel = make('Frame', {
    BackgroundColor3: C.dark, BackgroundTransparency: 0.15, Size: UDim2.fromOffset(300, 293),
    Position: new UDim2(1, -316, 0, 70), Visible: false,
  }, canvas);
  corner(panel, 10);
  stroke(panel, C.hay, 2);
  title(panel, { Text: 'PERFORMANCE', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(200, 22), Position: UDim2.fromOffset(12, 8), TextColor3: C.hay });
  const lines: TextLabel[] = [];
  for (let i = 0; i < 12; i++)
    lines.push(make('TextLabel', {
      BackgroundTransparency: 1, Font: BODY, TextSize: 15, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.cream,
      Size: new UDim2(1, -24, 0, 20), Position: UDim2.fromOffset(12, 34 + i * 21), Text: '', RichText: true,
    }, panel));

  UserInputService.InputBegan.Connect((input, used) => {
    if (used || input.KeyCode !== Enum.KeyCode.F3) return;
    panel.Visible = !panel.Visible;
  });
  // On a phone or tablet: a three-finger tap shows or hides it.
  const fingers = new Set<InputObject>();
  UserInputService.TouchStarted.Connect((t) => {
    fingers.add(t);
    if (fingers.size() === 3) panel.Visible = !panel.Visible;
  });
  UserInputService.TouchEnded.Connect((t) => fingers.delete(t));

  // Frame rate and ping in a corner, for players who turn it on (UX audit C16).
  const corner0 = make('TextLabel', {
    BackgroundColor3: C.dark, BackgroundTransparency: 0.4, Font: BODY, TextSize: 14, TextColor3: C.cream, RichText: true,
    AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -2), Size: UDim2.fromOffset(170, 20), Text: '', Visible: false,
  }, canvas);
  corner(corner0, 6);
  // A bad connection, flagged in a match (UX audit R11), so lag isn't blamed on the aim.
  const lag = make('TextLabel', {
    BackgroundColor3: C.dark, BackgroundTransparency: 0.25, Font: BODY, TextSize: 14, TextColor3: C.warn, RichText: true,
    AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -26), Size: UDim2.fromOffset(330, 22), Text: '', Visible: false,
  }, canvas);
  corner(lag, 6);
  let lagFor = 0;
  // Running slow on automatic graphics: say Low may help, once (UX audit C15).
  let slowFor = 0;
  let suggested = false;
  let statsAt = 0;
  let checkAt = 0;
  let since = 0;
  let fxAt = os.clock();
  let fxRate = 0;
  RunService.Heartbeat.Connect((dt) => {
    const s = playerSettings();
    corner0.Visible = s.showStats;
    const ms = Players.LocalPlayer.GetAttribute('Ping');
    lagFor = typeIs(ms, 'number') && ms > 220 && Players.LocalPlayer.GetAttribute('InLobby') !== true ? lagFor + dt : 0;
    lag.Visible = lagFor > 3;
    if (lag.Visible) lag.Text = `<b>HIGH PING ${math.floor((ms as number) + 0.5)} MS</b>  ·  hits may land late`;
    if (s.showStats && os.clock() - statsAt > 0.5) {
      statsAt = os.clock();
      const fps = frameStats().fps;
      const ping = Players.LocalPlayer.GetAttribute('Ping');
      const pingText = typeIs(ping, 'number') ? `${math.floor(ping + 0.5)} ms` : '…';
      corner0.Text = `${math.floor(fps + 0.5)} FPS  ·  PING ${pingText}`;
      corner0.TextColor3 = fps < 25 || (typeIs(ping, 'number') && ping > 200) ? C.warn : C.cream;
    }
    if (!suggested && os.clock() - checkAt > 1 && s.quality === 'auto' && tier() !== 'low' && Players.LocalPlayer.GetAttribute('InLobby') !== true && times.size() >= KEEP) {
      checkAt = os.clock();
      slowFor = frameStats().fps < 26 ? slowFor + 1 : 0;
      if (slowFor > 20) {
        suggested = true;
        toast('RUNNING SLOWLY?', 'Low graphics quality, in Settings, makes it smoother and cooler on this device.', C.warn);
      }
    }
    times.push(dt);
    if (times.size() > KEEP) times.shift();
    const mem = memory() ?? 0;
    if (perfLog.recording) perfLog.samples.push({ t: os.clock(), ms: dt * 1000, mem });
    since += dt;
    if (!panel.Visible || since < 0.25) return;
    since = 0;
    const b = perf();
    const f = frameStats();
    const col = (v: number, limit: number) => (v <= limit ? '#9be27a' : v <= limit * 1.4 ? '#ffb347' : '#ff6a55');
    const show = (v: number | undefined, unit: string, limit?: number) =>
      v === undefined ? 'n/a' : limit !== undefined ? `<font color="${col(v, limit)}">${math.floor(v + 0.5)}${unit}</font>` : `${math.floor(v + 0.5)}${unit}`;
    const t = tier();
    // Weapon effects (weapon effects plan 1.13): particles a second, and what is alive now.
    const now = os.clock();
    if (now - fxAt >= 1) {
      fxRate = fxStats.emitted / (now - fxAt);
      fxStats.emitted = 0;
      fxAt = now;
    }
    const live: string[] = [];
    fxStats.counters.forEach((read, name) => live.push(`${name} ${read()}`));
    const rows = [
      `Tier <b>${t.upper()}</b> · budget ${math.floor(BUDGETS[t].frameMs * 10) / 10} ms (${math.floor(1000 / BUDGETS[t].frameMs + 0.5)} fps)`,
      `FPS ${show(f.fps, '')} · avg ${show(f.avg, ' ms', b.frameMs)}`,
      `Worst 1% ${show(f.worst, ' ms', b.frameMs * 2)}`,
      `Memory ${show(mem, ' MB', RunService.IsStudio() ? undefined : b.memoryMb)}${RunService.IsStudio() ? ' (includes Studio)' : ''}`,
      `Graphics memory ${show(memory(Enum.DeveloperMemoryTag.GraphicsTexture), ' MB')} tex, ${show(memory(Enum.DeveloperMemoryTag.GraphicsMeshParts), ' MB')} mesh`,
      `Instances ${show(stat('InstanceCount'), '')}`,
      `Parts ${show(stat('PrimitivesCount'), '')} · moving ${show(stat('MovingPrimitivesCount'), '')}`,
      `Animals ${Players.GetPlayers().size() + CollectionService.GetTagged('Bot').size()} · lights, effects and decals by tier`,
      `Network in ${show(stat('DataReceiveKbps'), ' kb/s')} · out ${show(stat('DataSendKbps'), ' kb/s')}`,
      `Heartbeat ${show(stat('HeartbeatTimeMs'), ' ms')} · physics ${show(stat('PhysicsStepTimeMs'), ' ms')}`,
      // The server's own frame rate (server/game/health.ts), for live checks (launch phase 6, item 120).
      `Weapon fx ${math.floor(fxRate + 0.5)} bits/s · ${live.join(' · ')}`,
      `Server ${show(matchState().GetAttribute('serverHz') as number | undefined, '/s')} · ping ${show(Players.LocalPlayer.GetAttribute('Ping') as number | undefined, ' ms')}`,
    ];
    rows.forEach((r, i) => (lines[i].Text = r));
  });
}
