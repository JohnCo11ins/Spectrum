import { inYard } from './yardStatus';
import { ABILITY_SOUND } from 'shared/mix';
import { sideOf } from './whose';
import { Players, RunService, TweenService, Workspace } from '@rbxts/services';
import {
  ABILITIES, ABILITY_AT, ABILITY_READY, ABILITY_UNTIL, DOORS, DOOR_SIZE, MUD, MUD_RADIUS, MUD_SECONDS, SANCTUARIES, SANCTUARY_RADIUS, VANISH_MATE, othersSide, readiness,
  type AbilityDef,
} from 'shared/abilities';
import { ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { remote } from 'shared/net';
import { eachFighter } from 'shared/roster';
import { cursorStatus, onAction } from './binds';
import { moveAbility, moveStatus } from './controller';
import { pickerStatus } from './pickerStage';
import { carry, play } from './sound';
import { hiddenFromMe, isVanished } from './vanish';
import { MUD_BROWN, dawnPool, doorPieces, featherPool, mudPool, returnPool, smokePool, sparkPool, splinterPool, type DoorPiece } from './abilityfx';
import { TEX, detail } from './weaponfx';
import { quickDraw, weaponStatus } from './weapons';

/**
 * The heroes' abilities on this screen (AAA audit phase 5): the key, the count until it's back
 * (read by the HUD and the phone button), and how everyone's abilities look: Eggbert's feathers,
 * Hamhock's mud, Big Moo's door, Violet's purple smoke and Flint's spark. The server stamps each
 * use on the character (server/game/abilities.ts); our own is drawn the moment the key goes down.
 */
const player = Players.LocalPlayer;
const abilityRemote = remote('Ability');

function heroOf(c: Instance | undefined): AnimalId {
  const a = c?.GetAttribute('Animal');
  return ANIMAL_IDS.find((id) => id === a) ?? 'Chicken';
}

function num(c: Instance | undefined, key: string): number | undefined {
  const v = c?.GetAttribute(key);
  return typeIs(v, 'number') ? v : undefined;
}

/** Pressed here, and the server hasn't said so yet: the count starts at once all the same. */
let pressed: { body: Model; at: number; confirmed: boolean } | undefined;

export interface AbilityState {
  def: AbilityDef;
  /** 0 just used, 1 ready. */
  share: number;
  /** Seconds until it's back. */
  left: number;
  /** Going on now, and how much of it is left, 1 to 0. */
  active: boolean;
  going: number;
}

export function abilityState(): AbilityState {
  const c = player.Character;
  const def = ABILITIES[heroOf(c ?? player)];
  const now = Workspace.GetServerTimeNow();
  let ready = num(c, ABILITY_READY);
  let ends = num(c, ABILITY_UNTIL);
  if (pressed && pressed.body === c && !pressed.confirmed && now - pressed.at < 1) {
    ready = pressed.at + def.cooldown;
    ends = pressed.at + def.seconds;
  }
  const left = math.max(0, (ready ?? 0) - now);
  const run = ends !== undefined ? math.max(0, ends - now) : 0;
  return { def, share: readiness(now, ready, def.cooldown), left, active: run > 0, going: math.clamp(run / def.seconds, 0, 1) };
}

function press(): void {
  const c = player.Character;
  const hum = c?.FindFirstChildOfClass('Humanoid');
  const cam = Workspace.CurrentCamera;
  // Held at the start until GO (server/game/round.ts): nothing to spend it on yet.
  if ((c?.FindFirstChild('HumanoidRootPart') as BasePart | undefined)?.Anchored) return;
  if (!c || !hum || !cam || hum.Health <= 0 || pickerStatus.open || cursorStatus.free || (player.GetAttribute('InLobby') === true && !inYard())) return;
  const s = abilityState();
  if (s.share < 1) {
    play('cant');
    return;
  }
  const dir = hum.MoveDirection.Magnitude > 0.3 ? hum.MoveDirection.Unit : cam.CFrame.LookVector;
  pressed = { body: c, at: Workspace.GetServerTimeNow(), confirmed: false };
  abilityRemote.FireServer(dir, weaponStatus.current);
  if (s.def.id === 'flapDash') moveAbility.dash?.();
  else if (s.def.id === 'mudRush') moveAbility.rush?.();
  else if (s.def.id === 'quickDraw') quickDraw(weaponStatus.current, s.def.seconds);
  show(c, s.def);
}

// ---- how each one looks ------------------------------------------------------------------------

/** One use of an ability, as everyone sees it. */
function show(c: Model, def: AbilityDef): void {
  const root = c.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  if (!root) return;
  const at = root.Position;
  const own = c === player.Character;
  // An enemy's ability is louder and lower, over a knock of its own; a friend's is light (AAA audit 11.10).
  const side = sideOf(c) ?? 'mate';
  const { vol, range, pitch } = ABILITY_SOUND[side];
  const sound = { at: root, side, vol, range, tune: pitch };
  if (side === 'foe') play('foeAbility', { at: root, side });
  if (def.id === 'flapDash') {
    const v = root.AssemblyLinearVelocity;
    // Feathers stream out behind: the holder's up axis points back along the dash.
    const back = v.Magnitude > 20 ? v.Unit.mul(-1) : root.CFrame.LookVector.mul(-1);
    featherPool.fire(CFrame.lookAt(at, at.add(back), math.abs(back.Y) > 0.95 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)).mul(CFrame.Angles(-math.pi / 2, 0, 0)), 1, undefined, detail(at, 5));
    play('flapDash', sound);
  } else if (def.id === 'mudRush') {
    play('mudRush', sound);
    // Mud thrown up either side for as long as it lasts.
    task.spawn(() => {
      for (let i = 0; i < math.floor(def.seconds / 0.09); i++) {
        if (!root.Parent) return;
        const p = root.Position.sub(new Vector3(0, 2, 0));
        mudPool.fire(new CFrame(p), 1, undefined, detail(p, 5) * 0.7);
        if (i % 4 === 3) play('mudStep', { at: root, vol, range });
        task.wait(0.09);
      }
    });
  } else if (def.id === 'barnDoor') play('barnDoor', sound);
  else if (def.id === 'sanctuary') play('sanctuary', sound); // the light itself comes from the circle the server lays
  else if (def.id === 'vanish') {
    // In your own eyes the cloud would blind you: a small puff at your feet, and purple at the
    // edges of the view while it lasts (screenfx.ts). Everyone else sees the whole cloud.
    if (own && moveStatus.firstPerson) smokePool.fire(new CFrame(at.sub(new Vector3(0, 2.6, 0))), 0.25, undefined, detail(at, 10) * 0.4);
    else smokePool.fire(new CFrame(at), 1, undefined, detail(at, 10));
    play('vanish', sound);
    if (own) vanishHum(root, def.seconds);
  } else {
    const hand = c.FindFirstChild('HeldWeapon', true);
    const p = hand && hand.IsA('BasePart') && !(own && moveStatus.firstPerson) ? hand.Position : at.add(root.CFrame.LookVector.mul(2));
    sparkPool.fire(new CFrame(p), 1, undefined, detail(p, 3));
    play('quickDraw', sound);
    if (own) task.delay(def.seconds, () => root.Parent && play('quickDrawEnd'));
  }
}

/** A low hum only you hear for as long as you're gone, so you know without looking. */
function vanishHum(root: BasePart, seconds: number): void {
  const hum = carry('vanishOn', root);
  if (!hum) return;
  const goal = hum.Volume;
  hum.Volume = 0;
  TweenService.Create(hum, new TweenInfo(0.4), { Volume: goal }).Play();
  task.spawn(() => {
    const until_ = os.clock() + seconds;
    task.wait(0.5);
    while (os.clock() < until_ && root.Parent && isVanished(root.Parent as Model)) task.wait(0.1);
    TweenService.Create(hum, new TweenInfo(0.3), { Volume: 0 }).Play();
    task.delay(0.35, () => hum.Destroy());
  });
}

// ---- Vanish: fading a body out and back ----------------------------------------------------------

type Fading = BasePart | Decal;
type Switched = ParticleEmitter | Trail | Beam | Light | Highlight | BillboardGui | Sparkles;

/** One vanished animal on this screen: what its pieces were before, so they come back as they were. */
class Veil {
  private readonly was = new Map<Fading, number>();
  private readonly set = new Map<Fading, number>();
  private readonly off = new Map<Switched, boolean>();
  private k = 0;
  private puffed = false;
  /** Nothing of them may show here (an enemy). */
  private hides = false;

  constructor(private readonly character: Model) {}

  /** Returns whether there is anything left to do. */
  step(dt: number): boolean {
    const c = this.character;
    if (!c.Parent) return false;
    const on = isVanished(c);
    if (!on && !this.puffed) {
      this.puffed = true;
      const root = c.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      if (root && (c.FindFirstChildOfClass('Humanoid')?.Health ?? 0) > 0) {
        returnPool.fire(new CFrame(root.Position), 1, undefined, detail(root.Position, 5));
        play('vanishEnd', { at: root });
      }
    }
    if (on) this.puffed = false;
    // Gone inside the first puff of smoke; back over a third of a second.
    this.k = math.clamp(this.k + (on ? dt / 0.12 : -dt / 0.3), 0, 1);
    const hidden = hiddenFromMe(c);
    const own = c === player.Character;
    if (on) this.hides = hidden;
    const goal = this.hides ? 1 : VANISH_MATE;
    // First person hides your own body already (controller.ts).
    if (!(own && moveStatus.firstPerson)) {
      for (const d of c.GetDescendants()) {
        if (d.IsA('BasePart') || d.IsA('Decal')) {
          const now = d.LocalTransparencyModifier;
          const mine = this.set.get(d);
          if (mine === undefined || math.abs(mine - now) > 1e-3) this.was.set(d, own ? 0 : now);
          const base = this.was.get(d) ?? 0;
          const v = math.max(base, goal * this.k);
          d.LocalTransparencyModifier = v;
          this.set.set(d, d.LocalTransparencyModifier);
        } else if (
          this.hides && on &&
          (d.IsA('ParticleEmitter') || d.IsA('Trail') || d.IsA('Beam') || d.IsA('Light') || d.IsA('Highlight') || d.IsA('BillboardGui') || d.IsA('Sparkles'))
        ) {
          if (d.Enabled) {
            this.off.set(d, true);
            d.Enabled = false;
          }
        }
      }
    }
    if (on || this.k > 0) return true;
    this.restore();
    return false;
  }

  restore(): void {
    for (const [d, v] of this.was) if (d.Parent) d.LocalTransparencyModifier = v;
    for (const [d] of this.off) if (d.Parent) d.Enabled = true;
    this.was.clear();
    this.off.clear();
  }
}

// ---- Barn Door: the planks ------------------------------------------------------------------------

interface Planks {
  part: BasePart;
  model: Model;
  pieces: DoorPiece[];
  raise: number;
  flash: number;
  health: number;
}
const planks = new Map<BasePart, Planks>();

function buildDoor(part: BasePart): void {
  const foe = othersSide(part.GetAttribute('By'), part.GetAttribute('Team'), player.UserId, player.GetAttribute('Team'));
  const own = part.GetAttribute('By') === player.UserId;
  const [model, pieces] = doorPieces(foe ? 'foe' : own ? 'own' : 'mate');
  model.Parent = Workspace;
  planks.set(part, { part, model, pieces, raise: 0, flash: 0, health: 1 });
  part.GetAttributeChangedSignal('Health').Connect(() => {
    const p = planks.get(part);
    const left = part.GetAttribute('Health');
    if (!p || !typeIs(left, 'number')) return;
    p.flash = 1;
    p.health = left;
    play('barnDoorHit', { at: part.Position });
  });
}

function stepDoors(dt: number): void {
  for (const [part, d] of planks) {
    if (!part.IsDescendantOf(Workspace)) {
      const broke = d.health <= 0.1;
      const at = d.pieces[0].part.Position;
      if (broke) splinterPool.fire(new CFrame(at), 1, undefined, detail(at, 8));
      play(broke ? 'barnDoorBreak' : 'creak', { at });
      d.model.Destroy();
      planks.delete(part);
      continue;
    }
    d.raise = math.min(1, d.raise + dt / 0.16);
    d.flash = math.max(0, d.flash - dt * 5);
    const up = 1 - (1 - d.raise) ** 2;
    // Swings up from the ground, and shudders when hit.
    const cf = part.CFrame.mul(new CFrame(0, (up - 1) * DOOR_SIZE[1] * 0.6, d.flash * 0.12)).mul(CFrame.Angles((1 - up) * 0.9, 0, 0));
    for (const p of d.pieces) {
      p.part.CFrame = cf.mul(p.off);
      // Worn down, it lets the light through.
      p.part.Transparency = math.clamp(p.clear + (1 - d.health) * 0.35 - d.flash * 0.15, 0, 0.95);
    }
  }
}

// ---- Mud Rush: the splats it leaves ------------------------------------------------------------

function buildMud(part: BasePart): void {
  const pieces: Part[] = [];
  for (let i = 0; i < 4; i++) {
    const a = math.random() * math.pi * 2;
    const r = i === 0 ? 0 : MUD_RADIUS * (0.35 + math.random() * 0.3);
    const d = i === 0 ? MUD_RADIUS * 1.5 : MUD_RADIUS * (0.7 + math.random() * 0.4);
    const p = new Instance('Part');
    p.Shape = Enum.PartType.Cylinder;
    p.Anchored = true;
    p.CanCollide = false;
    p.CanQuery = false;
    p.CanTouch = false;
    p.CastShadow = false;
    // Not glass: lit from above that goes white, and mud is dark.
    p.Material = Enum.Material.SmoothPlastic;
    p.Color = MUD_BROWN.Lerp(new Color3(0, 0, 0), math.random() * 0.2);
    p.Size = new Vector3(0.06, d, d);
    p.CFrame = part.CFrame.mul(new CFrame(math.cos(a) * r, 0.05 + i * 0.015, math.sin(a) * r)).mul(CFrame.Angles(0, 0, math.pi / 2));
    p.Parent = Workspace;
    pieces.push(p);
  }
  mudPool.fire(part.CFrame, 1, undefined, detail(part.Position, 5) * 0.6);
  task.delay(MUD_SECONDS - 0.8, () => {
    for (let i = 1; i <= 8; i++) {
      for (const p of pieces) p.Transparency = i / 8;
      task.wait(0.1);
    }
    for (const p of pieces) p.Destroy();
  });
}

// ---- Sanctuary: the circle of light -----------------------------------------------------------

const DAWN = Color3.fromRGB(255, 226, 150);
const DUSK = Color3.fromRGB(255, 120, 90);

/** A flat circle (its axis along X) lying on the hill at `at`, not cutting into it: tilted with the slope and lifted over the bumps. */
function lieOn(at: Vector3, radius: number): CFrame {
  const params = new RaycastParams();
  params.FilterType = Enum.RaycastFilterType.Include;
  params.FilterDescendantsInstances = [Workspace.Terrain];
  const spots: Vector3[] = [];
  let slope = Vector3.zero;
  const n = 12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * math.pi * 2;
    const out = new Vector3(math.cos(a), 0, math.sin(a)).mul(radius * 0.85);
    const hit = Workspace.Raycast(at.add(out).add(new Vector3(0, 12, 0)), new Vector3(0, -24, 0), params);
    // Indoors, on a roof or over a drop: flat, where she put it.
    if (!hit) return new CFrame(at.add(new Vector3(0, 0.12, 0))).mul(CFrame.Angles(0, 0, math.pi / 2));
    spots.push(hit.Position);
    slope = slope.add(out.mul((hit.Position.Y - at.Y) * (2 / (n * (radius * 0.85) ** 2))));
  }
  const up = new Vector3(-slope.X, 1, -slope.Z).Unit;
  let lift = 0;
  for (const s of spots) lift = math.max(lift, s.sub(at).Dot(up));
  const side = up.Cross(new Vector3(0, 0, 1)).Unit;
  return CFrame.fromMatrix(at.add(up.mul(0.12 + math.min(lift, 1.5))), up, side.mul(-1));
}

function buildCircle(part: BasePart): void {
  const foe = othersSide(part.GetAttribute('By'), part.GetAttribute('Team'), player.UserId, player.GetAttribute('Team'));
  const color = foe ? DUSK : DAWN;
  const seconds = part.GetAttribute('Seconds');
  const lasts = typeIs(seconds, 'number') ? seconds : ABILITIES.Celeste.seconds;
  const holder = new Instance('Model');
  holder.Name = 'SanctuaryLook';
  const disc = new Instance('Part');
  disc.Shape = Enum.PartType.Cylinder;
  disc.Anchored = true;
  disc.CanCollide = false;
  disc.CanQuery = false;
  disc.CanTouch = false;
  disc.CastShadow = false;
  disc.Material = Enum.Material.Neon;
  disc.Color = color;
  disc.Transparency = 1;
  disc.Parent = holder;
  // The edge is what matters: a bright band exactly where the shelter ends.
  const rim = new Instance('CylinderHandleAdornment');
  rim.Adornee = disc;
  rim.CFrame = CFrame.Angles(0, math.pi / 2, 0);
  rim.Height = 0.25;
  rim.Color3 = color;
  rim.Transparency = 1;
  rim.Parent = disc;
  const motes = new Instance('ParticleEmitter');
  motes.Texture = TEX.glint;
  motes.Color = new ColorSequence(color);
  motes.Size = new NumberSequence(0.6, 0);
  motes.Lifetime = new NumberRange(1, 1.8);
  motes.Speed = new NumberRange(3, 6);
  motes.EmissionDirection = Enum.NormalId.Right;
  motes.LightEmission = 1;
  motes.Rate = 26 * detail(part.Position, SANCTUARY_RADIUS);
  motes.Parent = disc;
  const light = new Instance('PointLight');
  light.Color = color;
  light.Range = SANCTUARY_RADIUS * 1.4;
  light.Brightness = 0;
  light.Shadows = false;
  light.Parent = disc;
  holder.Parent = Workspace;
  dawnPool.fire(new CFrame(part.Position.add(new Vector3(0, 0.5, 0))), 1, undefined, detail(part.Position, SANCTUARY_RADIUS));
  const base = lieOn(part.Position, SANCTUARY_RADIUS);
  const from = os.clock();
  let ended = false;
  const run = RunService.RenderStepped.Connect(() => {
    const t = os.clock() - from;
    // Cleared early (a new round), or run out: it closes over the last half second.
    if (t >= lasts + 0.5 || (t < lasts - 0.6 && !part.IsDescendantOf(Workspace))) {
      run.Disconnect();
      holder.Destroy();
      return;
    }
    if (!ended && t >= lasts) {
      ended = true;
      motes.Enabled = false;
      play('sanctuaryEnd', { at: part.Position });
    }
    const grown = 1 - (1 - math.min(1, t / 0.35)) ** 3;
    const k = grown * math.clamp((lasts + 0.5 - t) / 0.5, 0, 1);
    const r = SANCTUARY_RADIUS * grown;
    disc.Size = new Vector3(0.05, r * 2, r * 2);
    disc.CFrame = base;
    disc.Transparency = 1 - k * (0.16 + math.sin(t * 3) * 0.03);
    rim.Radius = math.max(0.4, r);
    rim.InnerRadius = math.max(0.1, r - 0.35);
    rim.Transparency = 1 - k * 0.75;
    light.Brightness = k * 0.8;
  });
}

/** Call `fn` for each part that is or comes into the server's folder `name`. */
function eachPart(name: string, fn: (p: BasePart) => void): void {
  task.spawn(() => {
    const folder = Workspace.WaitForChild(name);
    const add = (p: Instance) => p.IsA('BasePart') && fn(p);
    folder.ChildAdded.Connect(add);
    for (const p of folder.GetChildren()) add(p);
  });
}

export function startAbilities(): void {
  onAction('ability', press);
  const veils = new Map<Model, Veil>();
  eachFighter((f) => {
    const watch = (c: Model) => {
      c.GetAttributeChangedSignal(ABILITY_AT).Connect(() => {
        if (c.GetAttribute(ABILITY_AT) === undefined) return;
        const def = ABILITIES[heroOf(c)];
        if (def.id === 'vanish' && !veils.has(c)) veils.set(c, new Veil(c));
        // Our own was drawn as the key went down.
        if (pressed && pressed.body === c && !pressed.confirmed) {
          pressed.confirmed = true;
          return;
        }
        show(c, def);
      });
    };
    f.CharacterAdded.Connect(watch);
    if (f.Character) watch(f.Character);
  });
  eachPart(DOORS, buildDoor);
  eachPart(MUD, buildMud);
  eachPart(SANCTUARIES, buildCircle);
  RunService.RenderStepped.Connect((dt) => {
    stepDoors(dt);
    for (const [c, v] of veils) if (!v.step(dt)) veils.delete(c);
  });
}
