import { CollectionService, Players, RunService, Workspace } from '@rbxts/services';
import { ANIMALS, ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { TrailFx, watchKnockouts } from './cosmetics/fx';
import { Wear } from './cosmetics/wear';
import { remote } from 'shared/net';
import { AnimalRig, Move, yawOf } from 'shared/rig';
import { ABILITY_AT } from 'shared/abilities';
import { WEAPONS, type WeaponId } from 'shared/weapons';
import { moveStatus } from './controller';
import { pickerStatus } from './pickerStage';
import { cinemaStatus } from './showstatus';
import { ViewModel } from './viewmodel';
import { Gear, hayPuff } from './gear';
import { JetFx } from './jetfx';
import { MoveFx } from './movefx';
import { EyeLids } from './eyes';
import { emoteSound } from './emotesound';
import { HeldProp } from './held';

const HELD_SCALE = 1.25;
import { Splats } from './splats';
import { INSPECT_SECONDS, weaponStatus } from './weapons';
import { sideColor } from './ui/style';
import { perf } from './perf';
import { hiddenFromMe } from './vanish';
import { eachFighter, playerById, playerFromCharacter } from 'shared/roster';

/**
 * Animates every animal on this client, the local player's and everyone else's, with the
 * procedural rig in shared/rig.ts. Nothing depends on animation assets or replication: each
 * client poses every animal from its velocity, its owner's reported aim and movement state
 * (the Pose remote, relayed as character attributes) and the combat events it already gets.
 *
 * The visual mesh hangs off the root on a local Weld whose offset the rig rewrites each frame;
 * the server's WeldConstraint is switched off on this client only.
 */

const player = Players.LocalPlayer;
/** How near (studs) another animal must be to catch the eye, and how often eyes wander. */
const LOOK_RANGE = 28;
const LOOK_EVERY = 2.5;

/** How fast animals animate: slowed for slow-motion moments (client/modes/slowmo.ts). */
export const animTime = { scale: 1 };

/**
 * Team readability (art style guide): every animal gets a soft back light in its colour so a dark
 * jetpack doesn't vanish against dark ground. Its outline is outlines.ts's business.
 */
function teamLook(character: Model, mesh: MeshPart, own: boolean, color?: Color3): PointLight | undefined {
  // Off until outlines.ts, which alone looks after them, gets to it (within a third of a second).
  const style = (h: Highlight) => {
    h.Enabled = false;
  };
  const outline = character.FindFirstChildWhichIsA('Highlight', true);
  if (outline) style(outline);
  else {
    const conn = character.DescendantAdded.Connect((d) => {
      if (!d.IsA('Highlight')) return;
      conn.Disconnect();
      style(d);
    });
  }
  if (!color) return undefined;
  const at = new Instance('Attachment');
  at.Name = 'RimLight';
  at.Position = new Vector3(0, mesh.Size.Y * 0.15, mesh.Size.Z * 0.75);
  at.Parent = mesh;
  const light = new Instance('PointLight');
  light.Color = color;
  light.Brightness = 0.6;
  light.Range = mesh.Size.Y * 0.9;
  light.Shadows = false;
  light.Parent = at;
  return light;
}

/**
 * The colour to draw an animal's team gear in (pennant, harness, jetpack trim and glow): friend or
 * foe, as on names and markers, so the whole game uses one pair of colours. The server's barn
 * colour made a teammate in the Red Barn look like an enemy. In the solo modes, their own.
 */
function gearColor(character: Model, own: boolean): Color3 | undefined {
  const team = character.GetAttribute('Team');
  const mine = player.GetAttribute('Team');
  if (typeIs(team, 'number') && team >= 0 && (own || (typeIs(mine, 'number') && mine >= 0))) return sideColor(own || team === mine);
  const color = character.GetAttribute('Color');
  return typeIs(color, 'Color3') ? color : undefined;
}

function isWeapon(id: unknown): id is WeaponId {
  return typeIs(id, 'string') && WEAPONS[id as WeaponId] !== undefined;
}

/** Seconds the flare pistol stays in hand after a heal (a little over one shot to the next), and to load it again. */
const FLARE_OUT = 1.3;
const FLARE_LOAD = 0.75;

class Tracked {
  readonly rig: AnimalRig;
  private readonly weld: Weld;
  private readonly params = new RaycastParams();
  private readonly reach: number;
  private skipped = 0;
  private tick = 0;
  /** Spreads which frame each animal updates on, so they don't all land on the same one. */
  private readonly stagger = math.random(0, 3);
  private detailed = true;
  lastHitFrom?: Vector3;
  lastHitAt = 0;
  /** What this animal is looking at (another animal), and when to look round again. */
  lookTarget?: Tracked;
  lookUntil = 0;
  private lookNext = math.random() * 2;
  private health: number;
  private weapon?: unknown;
  private readonly gear?: Gear;
  private readonly jet?: JetFx;
  private readonly moveFx: MoveFx;
  private readonly eyes?: EyeLids;
  private readonly wear: Wear;
  private readonly trails: TrailFx;
  private readonly koWatch: RBXScriptConnection;
  private readonly emoteWatch: RBXScriptConnection;
  private readonly splats: Splats;
  private readonly held: HeldProp;
  /** The flare pistol, while it is out to heal, and until when. */
  private flareOut?: { id: WeaponId; till: number };
  /** The weapon we last chose ourselves. */
  private picked?: WeaponId;
  private readonly glow?: PointLight;
  private painted?: Color3;
  private repaintAt = 0;
  /** Your own animal only: the first-person arms. */
  private readonly view?: ViewModel;

  constructor(
    readonly character: Model,
    readonly root: BasePart,
    private readonly mesh: MeshPart,
    readonly humanoid: Humanoid,
    animal: AnimalId,
    private readonly local_: boolean,
    fresh: boolean,
  ) {
    const rest = root.CFrame.ToObjectSpace(mesh.CFrame);
    this.rig = new AnimalRig(animal, mesh, rest, yawOf(root.CFrame.LookVector));
    const weld = new Instance('Weld');
    weld.Name = 'AnimalPose';
    weld.Part0 = root;
    weld.Part1 = mesh;
    weld.C0 = rest;
    weld.Parent = mesh;
    this.weld = weld;
    for (const c of mesh.GetChildren()) if (c.IsA('WeldConstraint')) c.Enabled = false;
    this.params.FilterDescendantsInstances = [character];
    this.params.FilterType = Enum.RaycastFilterType.Exclude;
    this.reach = math.abs(rest.Position.Y) + mesh.Size.Y / 2 + 1.5;

    const color = gearColor(character, local_);
    // The pennant shows a team: none in the solo modes, where it read as stray geometry or as
    // a teammate's flag (playtest #24, #94).
    const team = character.GetAttribute('Team');
    const flag = typeIs(team, 'number') && team >= 0 ? color : undefined;
    this.gear = new Gear(mesh, animal, flag, local_);
    this.glow = teamLook(character, mesh, local_, color);
    this.recolor();
    const spine = mesh.FindFirstChild('Spine', true);
    if (spine && spine.IsA('Bone')) this.jet = new JetFx(mesh, spine, animal, character);
    const head = mesh.FindFirstChild('Head', true);
    if (head && head.IsA('Bone')) this.eyes = new EyeLids(mesh, head, animal);
    this.splats = new Splats(mesh, animal);
    this.wear = Wear.forPlayer(mesh, animal, playerFromCharacter(character));
    this.trails = new TrailFx(root, playerFromCharacter(character), math.abs(rest.Position.Y) + mesh.Size.Y / 2);
    this.koWatch = watchKnockouts(character, root);
    // Emotes: the server stamps `id:n` on the character so everyone sees it. In Studio a
    // DevPose attribute also holds a victory pose, to look at them without a round.
    this.emoteWatch = character.AttributeChanged.Connect((name) => {
      const v = character.GetAttribute(name);
      if (name === 'Emote' && typeIs(v, 'string')) {
        this.rig.emote(v.split(':')[0]);
        emoteSound(v.split(':')[0], root);
      }
      // Other animals' reloads (our own starts from the Ammo message, a moment sooner).
      else if (name === 'Reload' && !local_ && typeIs(v, 'string')) {
        const w = v.split(':')[0];
        if (isWeapon(w)) this.rig.reload(WEAPONS[w].reloadSeconds);
        else this.rig.stopReload();
      }
      else if (name === 'Melee' && !local_) this.rig.melee();
      else if (name === ABILITY_AT && v !== undefined) {
        if (animal === 'Celeste') this.rig.sanctuary();
        else this.rig.gesture();
      }
      else if (name === 'DevPose' && RunService.IsStudio()) this.rig.victoryPose(typeIs(v, 'string') ? v : undefined);
    });
    this.moveFx = new MoveFx(
      root,
      animal,
      math.abs(rest.Position.Y) + mesh.Size.Y / 2,
      math.max(1, mesh.Size.Y / 2 + rest.Position.Y),
      color,
      fresh,
    );
    // In matches weapons are drawn a quarter bigger than life, and held out toward the right
    // shoulder (shared/rig.ts HOLD_SIDE), so what an animal carries reads across the field (launch
    // phase 4, item 73).
    this.rig.propScale = HELD_SCALE;
    this.held = new HeldProp(character, this.rig);
    if (local_) this.view = new ViewModel(mesh, animal);
    if (fresh) {
      this.rig.spawnIn();
      task.delay(0.3, () => {
        if (root.Parent) hayPuff(root.Position.add(new Vector3(0, rest.Position.Y - mesh.Size.Y / 2, 0)));
      });
    }

    this.health = humanoid.Health;
    humanoid.HealthChanged.Connect((h) => {
      const lost = this.health - h;
      this.health = h;
      if (lost > 0 && h <= 0) for (const [, t] of tracked) t.noticeKnockout(this);
      if (lost <= 0 || h <= 0) return;
      const recent = os.clock() - this.lastHitAt < 0.5;
      this.rig.hit(recent ? this.lastHitFrom : undefined, lost >= 25, lost >= 60);
      // The first-person weapon jolts too (combat audit 1.13); the arms themselves don't flail.
      this.view?.hurt(recent ? this.lastHitFrom : undefined, lost >= 25);
      this.eyes?.hit();
      this.splats.hit(lost);
    });
  }

  /** Team gear in the colours this player sees sides in; again when they or the sides change. */
  private recolor(): void {
    const color = gearColor(this.character, this.local_);
    if (!color || color === this.painted) return;
    this.painted = color;
    this.gear?.setColor(color);
    if (this.glow) this.glow.Color = color;
    // The skins' straps and trim take the SurfaceAppearance's colour (server/game/characters.ts tintGear).
    for (const d of this.mesh.GetDescendants())
      if (d.IsA('SurfaceAppearance') && d.Parent?.Name.sub(1, 5) !== 'Face_') d.Color = color;
  }

  /**
   * Another animal close by and in front, now and then, for the head to turn to: animals
   * notice each other instead of staring into space. A knocked-out one nearby (see
   * noticeKnockout) holds the look for a moment.
   */
  private interest(): Vector3 | undefined {
    const now = os.clock();
    if (now >= this.lookNext && now >= this.lookUntil) {
      this.lookNext = now + LOOK_EVERY * (0.6 + math.random() * 0.8);
      this.lookTarget = undefined;
      if (math.random() < 0.7) {
        const at = this.root.Position;
        const fwd = this.root.CFrame.LookVector;
        let best = LOOK_RANGE;
        for (const [, t] of tracked) {
          if (t === this || !t.alive() || hiddenFromMe(t.character)) continue;
          const off = t.root.Position.sub(at);
          const d = off.Magnitude;
          if (d < best && d > 1 && off.Unit.Dot(fwd) > -0.2) {
            best = d;
            this.lookTarget = t;
          }
        }
      }
    }
    const t = this.lookTarget;
    if (!t || !t.alive() || hiddenFromMe(t.character)) return undefined;
    return t.root.Position.sub(this.root.Position);
  }

  /** `victim` was just knocked out: if it's close, turn to look at it for a moment. */
  noticeKnockout(victim: Tracked): void {
    if (victim === this || this.local_) return;
    if (victim.root.Position.sub(this.root.Position).Magnitude > LOOK_RANGE * 1.5) return;
    this.lookTarget = victim;
    this.lookUntil = os.clock() + 1.5 + math.random();
    this.rig.notice();
  }

  private probe(at: Vector3): number | undefined {
    const hit = Workspace.Raycast(at.add(new Vector3(0, 2.5, 0)), new Vector3(0, -6, 0), this.params);
    return hit?.Position.Y;
  }

  alive(): boolean {
    return this.root.Parent !== undefined && this.mesh.Parent !== undefined && this.character.Parent !== undefined;
  }

  step(dt: number, camPos: Vector3, camLook?: Vector3): void {
    // Distant animals update less often (12.06): every frame up close, every 2nd frame farther,
    // every 4th far away or out of sight behind the camera. Distances follow the device's budget.
    const toAnimal = this.root.Position.sub(camPos);
    const dist = toAnimal.Magnitude;
    const b = perf();
    const behind = camLook !== undefined && dist > b.animUnseen && toAnimal.Dot(camLook) < 0;
    // Whoever is near the crosshair animates every frame, however far: that's who you're fighting
    // (combat audit 2.22).
    const aimedAt = camLook !== undefined && dist > 1 && dist < 600 && toAnimal.Unit.Dot(camLook) > 0.985;
    const every = this.local_ || aimedAt ? 1 : behind || dist > b.animHalf ? 4 : dist > b.animFull ? 2 : 1;
    this.skipped += dt;
    this.tick++;
    if ((this.tick + this.stagger) % every !== 0) return;
    const frameDt = this.skipped;
    this.skipped = 0;
    // Hats, glasses, eyes and body splats only show on animals near enough to see them (12.03).
    const detailed = this.local_ || dist < b.animalDetail;
    if (detailed !== this.detailed) {
      this.detailed = detailed;
      this.wear.setVisible(detailed);
    }

    const ground = Workspace.Raycast(this.root.Position, new Vector3(0, -this.reach, 0), this.params);
    if (this.flareOut && os.clock() > this.flareOut.till) this.flareOut = undefined;
    // Swapped to another weapon by hand: that one, at once.
    if (this.local_ && weaponStatus.current !== this.picked) {
      this.picked = weaponStatus.current;
      this.putFlareAway();
    }
    const weapon = this.flareOut?.id ?? (this.local_ ? weaponStatus.current : this.character.GetAttribute('Weapon'));
    if (this.weapon !== undefined && weapon !== this.weapon) {
      this.rig.swap();
      // Half a crossbow reload isn't carried over to the flare pistol, nor the other way round.
      if ((isWeapon(weapon) && WEAPONS[weapon].healBurst !== undefined) || WEAPONS[this.weapon as WeaponId]?.healBurst !== undefined) this.stopReload();
      // First person draws its own switch, timed to when the weapon can fire (combat audit 1.15).
    }
    this.weapon = weapon;
    const holding = isWeapon(weapon) ? weapon : 'EggLauncher';
    this.held.set(holding);
    this.view?.setWeapon(holding);
    // Foot placement costs two raycasts a frame, so only for animals near the camera.
    const near = dist < 80 && ground !== undefined;
    let move: Move;
    let aimYaw: number;
    let aimPitch: number;
    const cam = Workspace.CurrentCamera;
    // Our own animal aims where we look, except while a scripted camera (intro, victory) circles it.
    if (this.local_ && cam && cam.CameraType === Enum.CameraType.Custom) {
      move = ownMove();
      aimYaw = yawOf(cam.CFrame.LookVector);
      aimPitch = math.asin(math.clamp(cam.CFrame.LookVector.Y, -1, 1));
    } else {
      const m = this.character.GetAttribute('Move');
      move = typeIs(m, 'number') ? (m as Move) : Move.Walk;
      if (move === Move.Air) move = Move.Walk; // air is decided from the ground check
      aimYaw = yawOf(this.root.CFrame.LookVector);
      const p = this.character.GetAttribute('AimPitch');
      aimPitch = typeIs(p, 'number') ? p : 0;
    }
    const input = {
      dt: frameDt,
      velocity: this.root.AssemblyLinearVelocity,
      move,
      grounded: ground !== undefined,
      normal: ground?.Normal,
      aimYaw,
      aimPitch,
      rootYaw: yawOf(this.root.CFrame.LookVector),
      dead: this.humanoid.Health <= 0,
      health: this.humanoid.Health / math.max(this.humanoid.MaxHealth, 1),
      lookAt: detailed && !this.local_ ? this.interest() : undefined,
      groundY: near ? ground!.Position.Y : undefined,
      groundAt: near ? (at: Vector3) => this.probe(at) : undefined,
    };
    if (input.dead) {
      const how = this.character.GetAttribute('KnockedHow');
      this.rig.fall = how === 'launch' || how === 'spin' ? how : 'crumple';
    }
    // Ears, comb and bell only swing on animals near enough to see them.
    this.rig.soft = detailed;
    this.rig.step(input);
    // Not over the replays, the podium or the results: the camera there isn't your own eyes (launch audit 3).
    const show = cinemaStatus.titleCard || cinemaStatus.podium || cinemaStatus.results;
    this.view?.step(input, moveStatus.firstPerson && this.humanoid.Health > 0 && !pickerStatus.open && !show);
    this.weld.C0 = this.rig.body;
    if (this.local_) {
      this.held.spin = weaponStatus.spin;
      const began = weaponStatus.inspectAt;
      // Turned over in the hands, for anyone playing in third person.
      const p = began !== undefined ? math.clamp((os.clock() - began) / INSPECT_SECONDS, 0, 1) : 0;
      this.held.turn = p * p * (3 - 2 * p) * math.pi * 2;
    }
    this.held.step(this.root.CFrame.mul(this.rig.body));
    if (os.clock() > this.repaintAt) {
      this.repaintAt = os.clock() + 1;
      this.recolor();
    }
    this.gear?.step(frameDt, this.root.AssemblyLinearVelocity.Magnitude);
    const dead = this.humanoid.Health <= 0;
    // Vanished from this screen: no trail, jet flame, dust or footsteps to give her away.
    const hidden = hiddenFromMe(this.character);
    this.splats.step(frameDt, this.humanoid.Health / math.max(this.humanoid.MaxHealth, 1), dist < 120);
    this.wear.step(frameDt);
    this.trails.step(frameDt, move === Move.Jet && !dead && !hidden, move === Move.Slide && !dead && !hidden, dist < 150);
    if (this.eyes) {
      const snapped = this.rig.takeSnap();
      if (detailed) {
        if (snapped) this.eyes.blink();
        this.eyes.mood = this.rig.mood();
        this.eyes.step(frameDt, this.humanoid.Health / math.max(this.humanoid.MaxHealth, 1), dead, move === Move.Jet);
      } else this.eyes.hide();
    }
    this.jet?.step(frameDt, move === Move.Jet && !dead && !hidden, this.root.AssemblyLinearVelocity, this.local_ ? moveStatus.energy / math.max(1, moveStatus.maxEnergy) : undefined);
    this.moveFx.step(frameDt, this.root.AssemblyLinearVelocity, move, ground, hidden ? 1e5 : dist, this.rig.stride(), dead);
  }

  destroy(): void {
    this.gear?.destroy();
    this.jet?.destroy();
    this.moveFx.destroy();
    this.eyes?.destroy();
    this.wear.destroy();
    this.trails.destroy();
    this.koWatch.Disconnect();
    this.emoteWatch.Disconnect();
    this.splats.destroy();
    this.held.destroy();
    this.view?.destroy();
  }

  fire(kick: number): void {
    this.rig.fire(kick);
    this.eyes?.smirk();
    this.view?.rig.fire(kick);
    this.view?.kick(kick);
  }

  /** Celeste draws her flare pistol to heal, then snaps it open and drops in the next shell. */
  drawFlare(id: WeaponId): void {
    const out = { id, till: os.clock() + FLARE_OUT };
    this.flareOut = out;
    task.delay(0.3, () => this.flareOut === out && this.root.Parent && this.reload(FLARE_LOAD));
  }

  /** Back to the main weapon at once (it has just been fired). */
  putFlareAway(): void {
    if (!this.flareOut) return;
    this.flareOut = undefined;
    this.stopReload();
  }

  /** Violet laughs (the other heroes have no face to change). */
  laugh(seconds: number): void {
    this.eyes?.laugh(seconds);
  }

  melee(): void {
    this.rig.melee();
    this.view?.rig.melee();
  }

  stopReload(): void {
    this.rig.stopReload();
    this.view?.reload(undefined);
  }

  reload(seconds: number): void {
    this.rig.reload(seconds);
    // First person plays its own reload in view (combat audit 1.14), not the body's tilt.
    this.view?.reload(seconds);
  }
}

function animalOf(character: Model): AnimalId | undefined {
  const a = character.GetAttribute('Animal');
  for (const id of ANIMAL_IDS) if (id === a) return id;
  return undefined;
}

const tracked = new Map<Model, Tracked>();
const pending = new Set<Model>();

function track(character: Model): void {
  if (tracked.has(character) || pending.has(character)) return;
  pending.add(character);
  const seen = os.clock();
  task.spawn(() => {
    const root = character.WaitForChild('HumanoidRootPart', 10) as BasePart | undefined;
    const humanoid = character.WaitForChild('Humanoid', 10) as Humanoid | undefined;
    const body = character.WaitForChild('Animal', 10);
    const mesh = body?.WaitForChild('AnimalPart', 10);
    pending.delete(character);
    if (!root || !humanoid || !mesh || !mesh.IsA('MeshPart') || !character.Parent) return;
    if (!mesh.FindFirstChildWhichIsA('Bone')) return; // parts-built stand-in: nothing to rig
    const animal = animalOf(character);
    if (!animal) return;
    // Animals spawning now (not ones already in the match when we joined) drop in with a puff.
    const fresh = os.clock() - seen < 3 && humanoid.Health > 0;
    // Dressing an animal (rig, cosmetics, gear, effects) is heavy: in Barnyard War 64 arrive at
    // GO and froze the screen for up to 0.7 s at a time (playtest #146). A few a frame, yours first.
    const make = () => {
      if (!character.Parent || tracked.has(character)) return;
      tracked.set(character, new Tracked(character, root, mesh, humanoid, animal, character === player.Character, fresh));
    };
    if (character === player.Character) make();
    else queue.push(make);
  });
}

/** Animals waiting to be dressed, a few each frame (see track). */
const queue: (() => void)[] = [];
const PER_FRAME = 3;

/** Have this animal celebrate (the kill cam shows the victim their attacker cheering). */
export function cheer(character: Model): void {
  const t = tracked.get(character);
  t?.rig.cheer();
  t?.laugh(2.4);
}

function trackedFor(userId: unknown): Tracked | undefined {
  if (!typeIs(userId, 'number')) return undefined;
  const c = playerById(userId)?.Character;
  return c ? tracked.get(c) : undefined;
}


/** How our own animal is moving, for its rig and for everyone else's screen. */
function ownMove(): Move {
  return moveStatus.sliding ? Move.Slide : moveStatus.thrusting ? Move.Jet : moveStatus.crouching ? Move.Crouch : Move.Walk;
}

export function startAnimals(): void {
  const watch = (p: Player) => {
    p.CharacterAdded.Connect(track);
    if (p.Character) track(p.Character);
  };
  eachFighter(watch);
  // Benchmark bots (Studio, server/game/bots.ts) are drawn like anyone else.
  for (const b of CollectionService.GetTagged('Bot')) if (b.IsA('Model')) track(b);
  CollectionService.GetInstanceAddedSignal('Bot').Connect((b) => b.IsA('Model') && track(b));

  // Each frame, after physics and before the frame is drawn.
  RunService.PreRender.Connect((dt) => {
    for (let i = 0; i < PER_FRAME && queue.size() > 0; i++) queue.shift()!();
    const camPos = Workspace.CurrentCamera?.CFrame.Position ?? Vector3.zero;
    const camLook = Workspace.CurrentCamera?.CFrame.LookVector;
    for (const [character, t] of tracked) {
      if (!t.alive()) {
        t.destroy();
        tracked.delete(character);
      }
      else t.step(dt * animTime.scale, camPos, camLook);
    }
  });

  // Combat events: recoil on every shooter, reload on ours, hit direction when we know it.
  // Every shot kicks, the hitscan ones too (the railgun's recoil went missing: only flying shots
  // came back with one). Our own shots kick at once, on the trigger, not when the server echoes.
  const kickOf = (weapon: WeaponId) => WEAPONS[weapon].kick;
  const kicked = (shooter: unknown, weapon: unknown, origin: unknown, stops: unknown) => {
    if (!isWeapon(weapon) || shooter === player.UserId || kickOf(weapon) <= 0) return;
    // A flare tells us twice, as it leaves and as it bursts: only the first is a shot.
    if (WEAPONS[weapon].healBurst !== undefined) {
      const first = typeIs(stops, 'table') ? (stops as unknown[])[0] : undefined;
      if (!typeIs(origin, 'Vector3') || !typeIs(first, 'Vector3') || first.sub(origin).Magnitude < 0.1) return;
      trackedFor(shooter)?.drawFlare(weapon);
    } else trackedFor(shooter)?.putFlareAway();
    trackedFor(shooter)?.fire(math.clamp(kickOf(weapon), 0.3, 3));
  };
  remote('Projectile').OnClientEvent.Connect(kicked);
  remote('Tracer').OnClientEvent.Connect(kicked);
  weaponStatus.onHeal = (id) => trackedFor(player.UserId)?.drawFlare(id);
  weaponStatus.onKick = (id) => {
    if (WEAPONS[id].healBurst === undefined) trackedFor(player.UserId)?.putFlareAway();
    if (kickOf(id) > 0) trackedFor(player.UserId)?.fire(math.clamp(kickOf(id), 0.3, 3));
  };
  weaponStatus.onMelee = () => trackedFor(player.UserId)?.melee();
  remote('Ammo').OnClientEvent.Connect((weapon: unknown, left: unknown, reloading: unknown) => {
    if (!isWeapon(weapon)) return;
    // A shot called the reload off (AAA audit 2.8).
    if (reloading !== true && typeIs(left, 'number') && left < WEAPONS[weapon].magazine) trackedFor(player.UserId)?.stopReload();
    // Reloading in the background, with the other weapon in hand.
    if (reloading !== true || weapon !== weaponStatus.current) return;
    trackedFor(player.UserId)?.reload(WEAPONS[weapon].reloadSeconds);
  });
  remote('Hit').OnClientEvent.Connect((attacker: unknown, victim: unknown) => {
    const a = trackedFor(attacker);
    const v = trackedFor(victim);
    if (!a || !v) return;
    v.lastHitFrom = a.character.GetPivot().Position.sub(v.character.GetPivot().Position);
    v.lastHitAt = os.clock();
  });
  remote('Knockback').OnClientEvent.Connect(() => trackedFor(player.UserId)?.rig.knock());

  // Tell everyone else how we're aiming and moving, 20 times a second (combat audit 2.17: at 10
  // other players' guns visibly stepped behind their aim).
  const pose = remote('Pose');
  let acc = 0;
  RunService.Heartbeat.Connect((dt) => {
    acc += dt;
    if (acc < 0.05) return;
    acc = 0;
    const cam = Workspace.CurrentCamera;
    if (!cam || !player.Character) return;
    const pitch = math.asin(math.clamp(cam.CFrame.LookVector.Y, -1, 1));
    const move = ownMove();
    pose.FireServer(math.floor(pitch * 100) / 100, move, weaponStatus.current);
  });
}
