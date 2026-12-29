import { GuiService, Players, UserInputService, Workspace } from '@rbxts/services';
import type { AnimalRig } from 'shared/rig';
import { Move } from 'shared/rig';
import { bounceOff, characterOf, flyStep, spreadDir, traceLine, type Flight } from 'shared/ballistics';
import { rangeShare } from 'shared/hits';
import { distanceText } from 'shared/hud';
import { WEAPONS, WEAPON_ART, WEAPON_HOLD, holdOf, splashAt, type WeaponDef, type WeaponId } from 'shared/weapons';
import { blast, placeShot, releaseShot, shotHit, shotPart, shotPose, shotTick, tracer, wakeShot, lightThread, flareLight } from './arsenalfx';
import { flareStop } from 'shared/charge';
import { throwFlare } from './flares';
import { isAction } from './binds';
import type { HeldProp } from './held';
import { reloadOver, reloadStarted } from './reloadsounds';
import { play, type CueName } from './sound';
import { matchState } from 'shared/net';
import { art, buildSet } from './showfarm';

/**
 * A shooting lane with three dummies, near, middle and far (AAA audit 6.6): fire your own two
 * weapons before taking them into a match. It stands beside the hero picker's stage, on this client
 * only, and uses the real weapons' numbers and flight. You point (mouse, finger or right stick)
 * and the hero shoots there; each dummy shows its health and how long it took to knock down.
 *
 * It needs only someone to stand in it (`Shooter`), so it can be opened from anywhere.
 */
export interface Shooter {
  body: Model;
  mesh: BasePart;
  rig: AnimalRig;
  held: HeldProp;
  height: number;
}

export interface RangeStatus {
  weapon: WeaponId;
  ammo: number;
  reloading: boolean;
  /** Where the aim is on screen, pixels from the top left of the whole view. */
  aim: Vector2;
}

const BASE = new Vector3(240, 2600, 0);
const FIRE: Record<WeaponId, CueName> = {
  EggLauncher: 'fireEgg', CornPopper: 'fireCorn', Thresher: 'fireThresher', PeaRailgun: 'fireRail', TurnipSeeker: 'fireTurnip', PumpkinLobber: 'fireLob',
  BigThump: 'fireThump', ChiliSizzler: 'fireChili', SunflowerPip: 'firePip', BeeZapper: 'fireZap', PatchCan: 'firePatch', Haybaler: 'fireHay', StarCrossbow: 'fireStar', DawnFlare: 'castLight',
};
/** How far off each dummy stands, and to which side. */
const STANDS = [[18, -7], [60, 8], [125, -6]] as const;
const LANE = 150;
/** The farm's scarecrow, brought to the dummies' own height. */
const CROW = 0.66;
/** As tough as Gravy, the one in the middle. */
const HEALTH = 115;

function part(parent: Instance, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material, shape: Enum.PartType = Enum.PartType.Block): Part {
  const p = new Instance('Part');
  p.Anchored = true;
  p.CanCollide = false;
  p.CanTouch = false;
  p.TopSurface = Enum.SurfaceType.Smooth;
  p.BottomSurface = Enum.SurfaceType.Smooth;
  p.Shape = shape;
  p.Size = size;
  p.CFrame = cf;
  p.Color = color;
  p.Material = material;
  p.Parent = parent;
  return p;
}

class Dummy {
  readonly model = new Instance('Model');
  private readonly parts: { part: Part; off: CFrame }[] = [];
  private readonly crow?: Model;
  private readonly fill: Frame;
  private readonly words: TextLabel;
  private readonly gui: Frame;
  readonly chest: Vector3;
  private health = HEALTH;
  private firstHit?: number;
  private down = 0;
  private knock = 0;
  private tally = 0;
  private tallyAt = 0;
  private leant = 0;

  constructor(parent: Instance, labels: Instance, private readonly at: CFrame, private readonly far: number, index: number) {
    this.model.Name = 'Dummy';
    const straw = Color3.fromRGB(226, 190, 96);
    const shirt = Color3.fromRGB(176, 62, 48);
    const add = (name: string, size: Vector3, off: CFrame, color: Color3, material: Enum.Material, shape?: Enum.PartType) => {
      const p = part(this.model, size, at.mul(off), color, material, shape);
      p.Name = name;
      this.parts.push({ part: p, off });
      return p;
    };
    add('Post', new Vector3(0.5, 3, 0.5), new CFrame(0, 1.5, 0), Color3.fromRGB(120, 84, 56), Enum.Material.Wood);
    const torso = add('Body', new Vector3(2.6, 2.8, 1.8), new CFrame(0, 3.1, 0), shirt, Enum.Material.Fabric);
    add('Belt', new Vector3(2.7, 0.5, 1.9), new CFrame(0, 1.9, 0), straw, Enum.Material.Fabric);
    for (const s of [-1, 1]) {
      add('Arm', new Vector3(2, 0.8, 0.8), new CFrame(s * 2.1, 4, 0), shirt, Enum.Material.Fabric);
      add('Hand', new Vector3(0.7, 0.7, 0.7), new CFrame(s * 3.3, 4, 0), straw, Enum.Material.Fabric);
    }
    add('Head', new Vector3(2, 2, 2), new CFrame(0, 5.5, 0), Color3.fromRGB(240, 140, 48), Enum.Material.SmoothPlastic, Enum.PartType.Ball);
    add('Brim', new Vector3(0.2, 3, 3), new CFrame(0, 6.3, 0).mul(CFrame.Angles(0, 0, math.pi / 2)), straw, Enum.Material.Fabric, Enum.PartType.Cylinder);
    add('Hat', new Vector3(1.1, 1.7, 1.7), new CFrame(0, 6.9, 0).mul(CFrame.Angles(0, 0, math.pi / 2)), straw, Enum.Material.Fabric, Enum.PartType.Cylinder);
    for (const s of [-1, 1]) add('Eye', new Vector3(0.3, 0.42, 0.2), new CFrame(s * 0.4, 5.65, 0.92), Color3.fromRGB(40, 26, 18), Enum.Material.SmoothPlastic);
    // One of the farm's own scarecrows, drawn over these parts: they stay as what shots meet.
    this.crow = art(this.model, `scarecrow${index}`, new CFrame(), { shirt: [shirt, Color3.fromRGB(52, 110, 160), Color3.fromRGB(90, 130, 60)][index % 3], pants: Color3.fromRGB(60, 80, 130) }, CROW, 1, [], at);
    if (this.crow) for (const p of this.parts) p.part.Transparency = 1;
    // What the shot tracing takes for a body.
    const hum = new Instance('Humanoid');
    hum.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None;
    hum.HealthDisplayType = Enum.HumanoidHealthDisplayType.AlwaysOff;
    hum.RequiresNeck = false;
    hum.BreakJointsOnDeath = false;
    hum.Parent = this.model;
    this.model.PrimaryPart = torso;
    this.chest = at.mul(new Vector3(0, 3.4, 0));

    // On the screen rather than in the world, so it is the same size near and far.
    const gui = new Instance('Frame');
    gui.BackgroundTransparency = 1;
    gui.AnchorPoint = new Vector2(0.5, 1);
    gui.Size = UDim2.fromOffset(190, 46);
    gui.Parent = labels;
    this.gui = gui;
    const words = new Instance('TextLabel');
    words.BackgroundTransparency = 1;
    words.Size = new UDim2(1, 0, 0, 28);
    words.Font = Enum.Font.FredokaOne;
    words.TextSize = 22;
    words.TextColor3 = Color3.fromRGB(255, 249, 232);
    words.TextStrokeColor3 = Color3.fromRGB(40, 28, 20);
    words.TextStrokeTransparency = 0;
    words.Parent = gui;
    this.words = words;
    const track = new Instance('Frame');
    track.BackgroundColor3 = Color3.fromRGB(40, 28, 20);
    track.BorderSizePixel = 0;
    track.AnchorPoint = new Vector2(0.5, 0);
    track.Position = new UDim2(0.5, 0, 0, 31);
    track.Size = UDim2.fromOffset(72, 9);
    track.Parent = gui;
    const fill = new Instance('Frame');
    fill.BorderSizePixel = 0;
    fill.BackgroundColor3 = Color3.fromRGB(96, 200, 80);
    fill.Size = UDim2.fromScale(1, 1);
    fill.Parent = track;
    for (const f of [track, fill]) {
      const c = new Instance('UICorner');
      c.CornerRadius = new UDim(1, 0);
      c.Parent = f;
    }
    this.fill = fill;
    this.model.Parent = parent;
  }

  up(): boolean {
    return this.down <= 0;
  }

  /** Back to full, or hurt already for a weapon that heals. */
  reset(heals: boolean): void {
    this.health = heals ? HEALTH * 0.3 : HEALTH;
    this.down = 0;
    this.firstHit = undefined;
    this.tally = 0;
  }

  take(amount: number, heal: boolean, head = false): void {
    if (!this.up() || amount <= 0) return;
    const now = os.clock();
    this.firstHit = this.firstHit ?? now;
    if (heal) {
      this.health = math.min(HEALTH, this.health + amount);
      this.words.TextColor3 = Color3.fromRGB(140, 235, 120);
    } else {
      this.health -= amount;
      this.knock = 1;
      this.words.TextColor3 = head ? Color3.fromRGB(255, 214, 70) : Color3.fromRGB(255, 249, 232);
      play('hitConfirm');
    }
    this.tally = now - this.tallyAt < 0.8 ? this.tally + amount : amount;
    this.tallyAt = now;
    this.words.Text = `${heal ? '+' : ''}${math.floor(this.tally + 0.5)}${head ? '!' : ''}`;
    if (this.health <= 0) {
      const took = now - this.firstHit;
      this.words.Text = took < 0.05 ? 'ONE SHOT!' : `DOWN IN ${string.format('%.1f', took)}s`;
      this.words.TextColor3 = Color3.fromRGB(255, 214, 70);
      this.down = 1.8;
      play('koConfirm');
    } else if (heal && this.health >= HEALTH) {
      this.words.Text = 'ALL BETTER!';
      this.down = 1.2;
    }
  }

  step(dt: number, heals: boolean): void {
    this.knock = math.max(0, this.knock - dt * 5);
    const fell = this.down > 0 && this.health <= 0;
    if (this.down > 0) {
      this.down -= dt;
      if (this.down <= 0) this.reset(heals);
    } else if (os.clock() - this.tallyAt > 1.5) {
      this.words.Text = distanceText(this.far);
      this.words.TextColor3 = Color3.fromRGB(255, 249, 232);
      // Left alone a while: whole again, so the next try starts fresh.
      if (os.clock() - this.tallyAt > 3 && this.firstHit !== undefined) this.reset(heals);
    }
    this.fill.Size = UDim2.fromScale(math.clamp(this.health / HEALTH, 0, 1), 1);
    const cam = Workspace.CurrentCamera;
    if (cam) {
      const [p] = cam.WorldToViewportPoint(this.at.mul(new Vector3(0, 8, 0)));
      this.gui.Visible = p.Z > 0;
      this.gui.Position = UDim2.fromOffset(p.X, p.Y);
    }
    const lie = fell ? math.clamp((1.8 - this.down) * 6, 0, 1) * math.clamp(this.down * 5, 0, 1) : 0;
    const lean = this.at.mul(CFrame.Angles(-(lie * 1.45) - this.knock * 0.12, 0, 0));
    for (const p of this.parts) p.part.CFrame = lean.mul(p.off);
    // Moved only while it rocks or falls: it is many pieces.
    if (this.crow && lie + this.knock !== this.leant) this.crow.PivotTo(lean);
    this.leant = lie + this.knock;
  }
}

interface Round extends Flight {
  part: BasePart;
  def: WeaponDef;
  spin: number;
  from: Vector3;
  target?: Dummy;
  awake: boolean;
}

export class PracticeRange {
  active = false;
  readonly status: RangeStatus = { weapon: 'EggLauncher', ammo: 0, reloading: false, aim: Vector2.zero };
  private readonly model = new Instance('Model');
  private readonly labels = new Instance('ScreenGui');
  private readonly dummies: Dummy[] = [];
  private readonly rounds: Round[] = [];
  private readonly ammo = new Map<WeaponId, number>();
  private slots: WeaponId[] = [];
  private nextFire = 0;
  private reloadUntil = 0;
  private spin = 0;
  private held = false;
  private fresh = false;
  private stick = Vector2.zero;
  private cons: RBXScriptConnection[] = [];
  private built = false;

  private build(): void {
    if (this.built) return;
    this.built = true;
    const m = this.model;
    m.Name = 'PracticeRange';
    this.labels.Name = 'PracticeLabels';
    this.labels.ResetOnSpawn = false;
    this.labels.IgnoreGuiInset = true;
    this.labels.ScreenInsets = Enum.ScreenInsets.None;
    this.labels.Parent = Players.LocalPlayer.WaitForChild('PlayerGui');
    const at = (x: number, y: number, z: number) => new CFrame(BASE.add(new Vector3(x, y, z)));
    // A lane through the real farm, as the practice yard is (client/yard.ts): the barn at its far end
    // stops the long shots, with the rail fence down both sides.
    const said = matchState().GetAttribute('biome');
    const season = typeIs(said, 'string') ? said : 'autumn';
    const snow = season === 'winter';
    buildSet({ season, plain: true, frame: at(0, 0, 20 - LANE + 60) }).Parent = m;
    part(m, new Vector3(520, 1, 460), at(0, -0.5, -170), Color3.fromRGB(122, 150, 74), snow ? Enum.Material.Snow : Enum.Material.Grass);
    part(m, new Vector3(16, 0.1, LANE + 12), at(0, 0.04, -LANE / 2 + 4), Color3.fromRGB(158, 128, 88), Enum.Material.Sand);
    part(m, new Vector3(70, 60, 1), at(0, 29, -LANE - 16), Color3.fromRGB(150, 62, 44), Enum.Material.WoodPlanks).Transparency = 1;
    const put = (name: string, x: number, y: number, z: number, turn = 0, scale = 1) => art(m, name, new CFrame(x, y, z).mul(CFrame.Angles(0, turn, 0)), undefined, scale, 1, [], at(0, 0, 0));
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) put('fencerail', s * 16, 0, -6 - i * 33.2, (s * math.pi) / 2);
    // Hay beside each dummy, so the distance can be judged.
    STANDS.forEach(([far, x], i) => {
      const side = -math.sign(x) * 11;
      for (const [dx, y, dz] of [[-2.4, 1.3, 0], [2.4, 1.3, 0.3], [0.2, 3.9, 0.1]]) put('bale', side + dx, y, -far + dz, y > 2 ? 0.1 : 0);
      if (i > 0) put(i === 1 ? 'milkcans' : 'cratestack', -side * 1.12, 0, -far - 6, i);
      this.dummies.push(new Dummy(m, this.labels, at(x, 0, -far), far, i));
    });
  }

  open(slots: WeaponId[]): void {
    this.build();
    this.active = true;
    this.slots = [...slots];
    this.ammo.clear();
    this.take(slots[0]);
    this.model.Parent = Workspace;
    this.labels.Enabled = true;
    const view = Workspace.CurrentCamera?.ViewportSize ?? new Vector2(1280, 720);
    this.status.aim = view.mul(0.5);
    this.held = false;
    this.cons = [
      UserInputService.InputBegan.Connect((input, processed) => {
        const mouse = input.UserInputType.Name.find('MouseButton')[0] !== undefined;
        // The player's own keys and buttons; a click that went to a menu button isn't a shot.
        if (processed && mouse) return;
        if (isAction(input, 'reload')) this.reload();
        else if (isAction(input, 'cycle')) this.swap();
        else if (isAction(input, 'slot1')) this.take(this.slots[0]);
        else if (isAction(input, 'slot2')) this.take(this.slots[1]);
        else if (input.UserInputType === Enum.UserInputType.Touch && !processed) {
          this.point(input);
          this.pull(true);
        } else if (isAction(input, 'fire')) {
          if (mouse) this.point(input);
          this.pull(true);
        }
      }),
      UserInputService.InputChanged.Connect((input) => {
        if (input.UserInputType === Enum.UserInputType.MouseMovement || input.UserInputType === Enum.UserInputType.Touch) this.point(input);
        else if (input.UserInputType === Enum.UserInputType.MouseWheel) this.swap();
        else if (input.KeyCode === Enum.KeyCode.Thumbstick2) this.stick = input.Position.Magnitude > 0.15 ? new Vector2(input.Position.X, -input.Position.Y) : Vector2.zero;
      }),
      UserInputService.InputEnded.Connect((input) => {
        if (input.UserInputType === Enum.UserInputType.Touch || isAction(input, 'fire')) this.pull(false);
      }),
    ];
  }

  close(): void {
    if (!this.active) return;
    this.active = false;
    for (const c of this.cons) c.Disconnect();
    this.cons = [];
    for (const r of this.rounds) releaseShot(r.part);
    this.rounds.clear();
    reloadOver(this.status.weapon, false);
    this.model.Parent = undefined;
    this.labels.Enabled = false;
    this.held = false;
    this.stick = Vector2.zero;
    this.spin = 0;
  }

  /** Put this weapon in hand. */
  take(id: WeaponId): void {
    if (this.status.reloading) reloadOver(this.status.weapon, false);
    this.status.weapon = id;
    this.status.reloading = false;
    this.status.ammo = this.ammo.get(id) ?? WEAPONS[id].magazine;
    this.spin = 0;
    this.nextFire = math.max(this.nextFire, os.clock() + 0.25);
    play('swap');
    for (const d of this.dummies) d.reset(WEAPONS[id].heal !== undefined);
  }

  swap(): void {
    this.take(this.slots[this.status.weapon === this.slots[0] ? 1 : 0]);
  }

  reload(): void {
    const s = this.status;
    if (s.reloading || s.ammo >= WEAPONS[s.weapon].magazine) return;
    // Charged by the hero's other half in a match; here they just fill.
    if (WEAPONS[s.weapon].charge) {
      s.ammo = WEAPONS[s.weapon].magazine;
      return;
    }
    s.reloading = true;
    this.reloadUntil = os.clock() + WEAPONS[s.weapon].reloadSeconds;
    reloadStarted(s.weapon);
  }

  private pull(on: boolean): void {
    this.held = on;
    if (on) this.fresh = true;
  }

  private point(input: InputObject): void {
    const cam = Workspace.CurrentCamera;
    if (!cam) return;
    // Input is measured from under the top bar; the view from the very top.
    const at = input.UserInputType === Enum.UserInputType.Touch ? new Vector2(input.Position.X, input.Position.Y) : UserInputService.GetMouseLocation();
    const inset = input.UserInputType === Enum.UserInputType.Touch ? GuiService.GetGuiInset()[0].Y : 0;
    this.status.aim = new Vector2(at.X, at.Y + inset);
  }

  /** One frame: the camera, the hero, the trigger and whatever is in the air. */
  step(dt: number, who: Shooter): void {
    const cam = Workspace.CurrentCamera;
    if (!cam) return;
    const h = who.height;
    const view = cam.ViewportSize;
    if (this.stick.Magnitude > 0) {
      const a = this.status.aim.add(this.stick.mul(view.Y * 0.9 * dt));
      this.status.aim = new Vector2(math.clamp(a.X, 0, view.X), math.clamp(a.Y, 0, view.Y));
    }
    const eye = BASE.add(new Vector3(h * 0.75, h * 1.05 + 0.8, h * 1.7 + 2.5));
    cam.CFrame = CFrame.lookAt(eye, BASE.add(new Vector3(h * 0.35, h * 0.55, -50)));
    cam.Focus = cam.CFrame;
    cam.FieldOfView = 60;

    const ray = cam.ViewportPointToRay(this.status.aim.X, this.status.aim.Y);
    const params = new RaycastParams();
    params.FilterType = Enum.RaycastFilterType.Include;
    params.FilterDescendantsInstances = [this.model];
    const hit = Workspace.Raycast(ray.Origin, ray.Direction.mul(400), params);
    const target = hit ? hit.Position : ray.Origin.add(ray.Direction.mul(400));
    const chest = BASE.add(new Vector3(0, h * 0.62, 0));
    const way = target.sub(chest).Unit;

    const s = this.status;
    const def = WEAPONS[s.weapon];
    const now = os.clock();
    if (def.spinUp !== undefined) this.spin = math.clamp(this.spin + (this.held && !s.reloading ? dt / def.spinUp : -dt / (def.spinUp * 1.5)), 0, 1);
    if (s.reloading && now >= this.reloadUntil) {
      s.reloading = false;
      s.ammo = def.magazine;
      reloadOver(s.weapon, true);
    }
    if (this.held && !s.reloading && now >= this.nextFire && (def.spinUp === undefined || this.spin >= 1)) {
      if (s.ammo <= 0) this.reload();
      else if (def.auto || this.fresh || now >= this.nextFire + def.fireInterval * 0.15) this.fire(def, who, way);
    }
    this.ammo.set(s.weapon, s.ammo);

    const yaw = math.atan2(-way.X, -way.Z);
    who.rig.step({ dt, velocity: Vector3.zero, move: Move.Walk, grounded: true, aimYaw: yaw, aimPitch: math.asin(math.clamp(way.Y, -1, 1)), rootYaw: yaw, dead: false });
    who.mesh.CFrame = new CFrame(BASE.add(new Vector3(0, h / 2, 0))).mul(CFrame.Angles(0, yaw, 0)).mul(who.rig.body);
    who.held.spin = this.spin;
    who.held.set(s.weapon);
    who.held.step(who.mesh.CFrame);
    this.stepRounds(dt);
    for (const d of this.dummies) d.step(dt, def.heal !== undefined);
  }

  private muzzle(who: Shooter, id: WeaponId): Vector3 {
    const gun = who.body.FindFirstChild('HeldWeapon');
    if (!gun || !gun.IsA('BasePart')) return who.mesh.Position;
    const [x, y, z] = holdOf(id)?.muzzle ?? [0, 0, 0.5];
    return gun.CFrame.mul(new Vector3(x, y, z).mul(gun.Size.Z));
  }

  private fire(def: WeaponDef, who: Shooter, way: Vector3): void {
    this.fresh = false;
    this.nextFire = os.clock() + def.fireInterval;
    const n = math.min(def.burst ?? 1, this.status.ammo);
    this.status.ammo -= n;
    const id = def.id;
    for (let i = 0; i < n; i++)
      task.delay(i * (def.burstGap ?? 0), () => {
        if (!this.active || this.status.weapon !== id) return;
        this.shoot(def, who, way);
      });
    if (this.status.ammo <= 0) task.delay(def.fireInterval * 0.5 + 0.05, () => this.active && this.status.weapon === id && this.reload());
  }

  private shoot(def: WeaponDef, who: Shooter, way: Vector3): void {
    const from = BASE.add(new Vector3(0, who.height * 0.62, 0));
    const barrel = this.muzzle(who, def.id);
    who.rig.fire(def.kick);
    play(FIRE[def.id], { at: barrel });
    if (def.healBurst !== undefined) {
      const far = flareStop(def, this.dummies.map((d) => {
        const to = d.chest.sub(from);
        return { x: to.X, y: to.Y, z: to.Z, share: 0.5 };
      }), way.X, way.Y, way.Z);
      const at = from.add(way.mul(far));
      throwFlare(def.id, barrel, at);
      task.delay(far / def.projectileSpeed, () => {
        if (!this.active) return;
        flareLight(at);
        for (const d of this.dummies) {
          if (d.chest.sub(at).Magnitude > def.healBurst!) continue;
          lightThread(at, d.chest);
          this.land(d, def, at, d.chest);
        }
      });
      return;
    }
    if (def.mode !== 'projectile') {
      const stops: Vector3[] = [];
      const struck = new Set<Dummy>();
      for (let i = 0; i < (def.pellets ?? 1); i++) {
        const tr = traceLine(from, spreadDir(way, def.spread), def, [who.body]);
        stops.push(tr.stop);
        if (tr.surface) shotHit(def.id, tr.surface);
        for (const h of tr.hits) {
          const d = this.dummies.find((x) => x.model === h.model);
          if (!d || (def.once && struck.has(d))) continue;
          struck.add(d);
          this.land(d, def, from, h.at);
        }
      }
      tracer(def.id, barrel, stops);
      return;
    }
    const shot = shotPart(def);
    const dir = spreadDir(way, def.spread);
    const r: Round = { part: shot, def, pos: from, vel: dir.mul(def.projectileSpeed), t: 0, spin: 0, from, awake: false };
    if (def.homing !== undefined) {
      let best = math.rad(def.lockCone ?? 10);
      for (const d of this.dummies) {
        const to = d.chest.sub(from);
        const off = math.acos(math.clamp(to.Unit.Dot(dir), -1, 1));
        if (d.up() && to.Magnitude < (def.lockRange ?? 200) && off < best) {
          best = off;
          r.target = d;
        }
      }
      if (r.target) play('lockOn');
    }
    this.rounds.push(r);
  }

  private land(d: Dummy, def: WeaponDef, from: Vector3, at: Vector3): void {
    if (def.heal !== undefined) return d.take(def.heal, true);
    const head = def.crit !== undefined && at.Y - d.chest.Y > 1.1;
    d.take(def.directDamage * rangeShare(def, at.sub(from).Magnitude) * (head ? def.crit! : 1), false, head);
  }

  private burst(at: Vector3, def: WeaponDef): void {
    if (def.splashRadius <= 0) return;
    blast(at, def.id, def.splashRadius);
    play(def.id === 'EggLauncher' ? 'splatEgg' : def.id === 'BigThump' ? 'boomBig' : def.id === 'PumpkinLobber' ? 'boomPumpkin' : 'boomTurnip', { at });
    for (const d of this.dummies) d.take(splashAt(def, d.chest.sub(at).Magnitude), false);
  }

  private stepRounds(dt: number): void {
    const params = new RaycastParams();
    params.FilterType = Enum.RaycastFilterType.Include;
    params.FilterDescendantsInstances = [this.model];
    for (let i = this.rounds.size() - 1; i >= 0; i--) {
      const r = this.rounds[i];
      const hit = flyStep(r, r.def, dt, params, r.target?.chest);
      let over = r.t >= r.def.lifetime;
      if (hit) {
        const model = characterOf(hit.Instance);
        if (!model && r.def.bounce !== undefined && !over) {
          bounceOff(r, hit, r.def);
          play('bounceLob', { at: r.pos, vol: 0.7 });
        } else {
          over = true;
          const d = this.dummies.find((x) => x.model === model);
          if (d && r.def.directDamage > 0) this.land(d, r.def, r.from, hit.Position);
          if (r.def.splashRadius > 0) this.burst(hit.Position, r.def);
          else shotHit(r.def.id, hit);
        }
      } else if (over) this.burst(r.pos, r.def);
      if (over) {
        releaseShot(r.part);
        this.rounds.remove(i);
        continue;
      }
      r.spin += dt * (r.def.splashRadius > 0 ? 9 : 25);
      placeShot(r.part, CFrame.lookAt(r.pos, r.pos.add(r.vel)).mul(shotPose(r.def.id, r.spin)));
      shotTick(r.part, r.def.id, r.t, r.def.lifetime);
      if (!r.awake) {
        wakeShot(r.part);
        r.awake = true;
      }
    }
  }
}
