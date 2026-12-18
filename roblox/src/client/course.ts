import { Players, RunService, Workspace } from '@rbxts/services';
import { HOOP_RADIUS } from 'shared/course';
import { bestTime, throughHoop } from 'shared/moves';
import { noteSettings, playerSettings } from './settings';
import { pickerStatus } from './pickerStage';
import { play } from './sound';
import { toast } from './ui/kit';
import { C, LAYER, make, screen, stroke, title } from './ui/style';

/**
 * The farm run (AAA audit 3.20): the hoops near the farm's edge, drawn and timed on this screen
 * only. Going through the first one starts the clock; each next one shows in turn. Your best
 * time is kept with your settings and shown over the start.
 */
const SEE = 420;
const PIECES = 16;
/** This long without reaching the next hoop and the run is off. */
const GIVE_UP = 20;

interface Ring {
  cf: CFrame;
  model: Model;
  parts: Part[];
  look: string;
}

const xyz = (v: Vector3) => ({ x: v.X, y: v.Y, z: v.Z });
const clock = (t: number) => string.format('%.2f', t);

function buildRing(cf: CFrame, index: number): Ring {
  const model = new Instance('Model');
  model.Name = `Hoop${index + 1}`;
  const parts: Part[] = [];
  const long = (2 * math.pi * HOOP_RADIUS) / PIECES + 0.3;
  for (let i = 0; i < PIECES; i++) {
    const p = new Instance('Part');
    p.Anchored = true;
    p.CanCollide = false;
    p.CanQuery = false;
    p.CanTouch = false;
    p.CastShadow = false;
    p.Size = new Vector3(long, 0.7, 0.7);
    p.Material = Enum.Material.SmoothPlastic;
    p.CFrame = cf.mul(CFrame.Angles(0, 0, (i / PIECES) * math.pi * 2)).mul(new CFrame(0, HOOP_RADIUS, 0));
    p.Parent = model;
    parts.push(p);
  }
  return { cf, model, parts, look: '' };
}

export function startCourse(): void {
  const player = Players.LocalPlayer;
  const home = new Instance('Folder');
  home.Name = 'FarmRun';
  home.Parent = Workspace;
  let rings: Ring[] = [];
  let at = 0;
  let began = 0;
  let last = 0;
  let before: Vector3 | undefined;

  const canvas = screen('CluckstormCourse', LAYER.hud);
  const timer = title(canvas, { Text: '', AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 150), Size: UDim2.fromOffset(260, 34), TextColor3: C.hay, Visible: false });

  const sign = make('BillboardGui', { Name: 'Sign', Size: UDim2.fromOffset(190, 54), StudsOffsetWorldSpace: new Vector3(0, HOOP_RADIUS + 3, 0), MaxDistance: 160, AlwaysOnTop: false, LightInfluence: 0 });
  title(sign, { Text: 'FARM RUN', Size: UDim2.fromScale(1, 0.5), TextColor3: C.hay });
  const bestText = title(sign, { Text: '', Size: UDim2.fromScale(1, 0.42), Position: UDim2.fromScale(0, 0.54), TextColor3: C.light });

  const load = (farm: Instance) => {
    // Off the old hoop first, or it goes with it and can't be used again.
    sign.Parent = undefined;
    for (const r of rings) r.model.Destroy();
    rings = [];
    at = 0;
    timer.Visible = false;
    for (let i = 1; ; i++) {
      const cf = farm.GetAttribute(`Hoop${i}`);
      if (!typeIs(cf, 'CFrame')) break;
      rings.push(buildRing(cf, i - 1));
    }
    if (rings.size() > 0) {
      sign.Adornee = rings[0].parts[0];
      sign.StudsOffsetWorldSpace = new Vector3(0, 4, 0);
      sign.Parent = rings[0].model;
    }
  };
  const watch = (farm: Instance) => {
    if (farm.Name !== 'Farm') return;
    load(farm);
    farm.GetAttributeChangedSignal('Hoops').Connect(() => farm.Parent && load(farm));
  };
  Workspace.ChildAdded.Connect(watch);
  const standing = Workspace.FindFirstChild('Farm');
  if (standing) watch(standing);

  const pass = (i: number, now: number) => {
    if (i === 0) {
      at = 1;
      began = now;
      last = now;
      play('hoop');
      return;
    }
    last = now;
    at++;
    if (at < rings.size()) {
      play('hoop', { pitch: 1.5 + at * 0.06 });
      return;
    }
    const time = math.floor((now - began) * 100 + 0.5) / 100;
    const best = playerSettings().courseBest;
    const record = bestTime(best, time) !== best;
    at = 0;
    play(record ? 'streak' : 'hoop');
    if (record) noteSettings({ courseBest: time });
    toast(record ? 'NEW BEST TIME' : 'FARM RUN', best <= 0 ? `Round in ${clock(time)} seconds` : `${clock(time)} seconds. Your best ${record ? 'was' : 'is'} ${clock(best)}`);
  };

  RunService.RenderStepped.Connect(() => {
    const cam = Workspace.CurrentCamera;
    const root = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const hum = player.Character?.FindFirstChildOfClass('Humanoid');
    const now = os.clock();
    const up = root !== undefined && hum !== undefined && hum.Health > 0;
    if (at > 0 && (!up || now - last > GIVE_UP)) at = 0;
    const pos = up ? root.Position : undefined;
    // A jump across the farm (a respawn) isn't going through anything.
    if (pos && before && pos.sub(before).Magnitude < 40) {
      const tries = at > 0 ? [at, 0] : [0];
      for (const i of tries) {
        const ring = rings[i];
        if (!ring) continue;
        if (throughHoop(xyz(ring.cf.PointToObjectSpace(before)), xyz(ring.cf.PointToObjectSpace(pos)), HOOP_RADIUS)) {
          pass(i, now);
          break;
        }
      }
    }
    before = pos;

    timer.Visible = at > 0 && !pickerStatus.open;
    if (timer.Visible) timer.Text = `${clock(now - began)}   ·   ${at} of ${rings.size()}`;
    const best = playerSettings().courseBest;
    bestText.Text = best > 0 ? `Your best: ${clock(best)}` : 'Go through to start';
    rings.forEach((r, i) => {
      // Only the way in shows until you take it, then the next two: nine hoops across every fight was clutter.
      const due = at === 0 ? i === 0 : i === at || i === at + 1;
      const near = due && cam !== undefined && r.cf.Position.sub(cam.CFrame.Position).Magnitude < SEE;
      const want = near ? home : undefined;
      if (r.model.Parent !== want) r.model.Parent = want;
      // The one to head for glows gold; the rest wait, faint.
      const look = i === at ? 'next' : 'wait';
      if (!near || look === r.look) return;
      r.look = look;
      for (const p of r.parts) {
        p.Material = look === 'next' ? Enum.Material.Neon : Enum.Material.SmoothPlastic;
        p.Color = look === 'next' ? Color3.fromRGB(240, 165, 45) : Color3.fromRGB(226, 186, 92);
        p.Transparency = look === 'next' ? 0.1 : 0.5;
      }
    });
  });
}
