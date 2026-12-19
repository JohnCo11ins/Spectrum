import { Players, ReplicatedStorage, RunService, Workspace } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { matchState, remote } from 'shared/net';
import { MOMENT_LEAD, MOMENT_TAIL } from 'shared/moments';
import { AnimalRig, Move, yawOf } from 'shared/rig';
import { everyone } from 'shared/roster';
import { isWeaponId, WEAPONS, type WeaponId } from 'shared/weapons';
import { Wear } from './cosmetics/wear';
import { HeldProp } from './held';
import { perf } from './perf';
import { knockoutCry } from './sfx';
import { heroOf } from './showstage';
import { veil } from './vanish';
import { clearShots, replayShot, shotTap, weaponStatus, type ShotNote } from './weapons';

/**
 * Replays (AAA audit 8.7, 8.8, 8.13, 8.14). This screen always remembers the last few seconds of the
 * match: where every animal was, how it moved and what it aimed at, and every shot as it was drawn.
 * A piece of that can be played back with stand-ins dressed as the real animals, their shots, tracers,
 * bursts and sounds, seen through the attacker's eyes (the kill cam) or from outside (the last blow of
 * the match, and the Cluck of the Match). The match going on meanwhile is kept out of the picture.
 */
const me = Players.LocalPlayer;
/** Seconds remembered: the longest moment with its lead and tail, and a little over. */
const KEEP = 9.5;
const HZ = 20;
const HZ_CROWD = 10;

interface Sample {
  t: number;
  root: CFrame;
  look: Vector3;
  vel: Vector3;
  move: Move;
  weapon?: WeaponId;
  up: boolean;
}

interface Track {
  who: Player;
  animal: AnimalId;
  /** From the middle of the root to the ground it stands on. */
  foot: number;
  /** From the middle of the root up to their eyes. */
  eye: number;
  samples: Sample[];
}

interface TimedShot {
  t: number;
  s: ShotNote;
}

export interface Clip {
  from: number;
  to: number;
  tracks: Map<number, Track>;
  shots: TimedShot[];
}

const tracks = new Map<number, Track>();
let shots: TimedShot[] = [];
const serverNow = () => Workspace.GetServerTimeNow();

function eyeOver(c: Model): number {
  const body = c.FindFirstChild('AnimalPart', true);
  return (body && body.IsA('BasePart') ? body.Size.Y : 4) * 0.3 + 0.6;
}

function record(now: number): void {
  const cam = Workspace.CurrentCamera;
  const there = new Set<number>();
  for (const p of everyone()) {
    const c = p.Character;
    const root = c?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const hum = c?.FindFirstChildOfClass('Humanoid');
    if (!c || !root || !hum) continue;
    there.add(p.UserId);
    let look: Vector3;
    if (p === me && cam && cam.CameraType === Enum.CameraType.Custom) look = cam.CFrame.LookVector;
    else {
      const pitch = (c.GetAttribute('AimPitch') as number | undefined) ?? 0;
      const flat = new Vector3(root.CFrame.LookVector.X, 0, root.CFrame.LookVector.Z);
      const f = flat.Magnitude > 1e-3 ? flat.Unit : new Vector3(0, 0, -1);
      look = f.mul(math.cos(pitch)).add(new Vector3(0, math.sin(pitch), 0));
    }
    const animal = heroOf(p);
    let t = tracks.get(p.UserId);
    if (!t || t.animal !== animal || t.who !== p) tracks.set(p.UserId, (t = { who: p, animal, foot: hum.HipHeight + root.Size.Y / 2, eye: eyeOver(c), samples: [] }));
    const m = c.GetAttribute('Move');
    const w = p === me ? weaponStatus.current : c.GetAttribute('Weapon');
    t.samples.push({
      t: now, root: root.CFrame, look, vel: root.AssemblyLinearVelocity, move: typeIs(m, 'number') ? (m as Move) : Move.Walk,
      weapon: isWeaponId(w) ? w : undefined, up: hum.Health > 0,
    });
    // Dropped a batch at a time, not one by one off the front.
    if (t.samples[0].t < now - KEEP * 1.4) t.samples = t.samples.filter((s) => s.t >= now - KEEP);
  }
  for (const [id, t] of tracks) if (!there.has(id) && t.samples[t.samples.size() - 1].t < now - KEEP) tracks.delete(id);
  if (shots.size() > 0 && shots[0].t < now - KEEP * 1.4) shots = shots.filter((s) => s.t >= now - KEEP);
}

/** The recorded moment at `t`, blended between the two round it. */
function sampleAt(list: Sample[], t: number): Sample | undefined {
  const n = list.size();
  if (n === 0) return undefined;
  if (t <= list[0].t) return list[0];
  for (let i = 1; i < n; i++) {
    const b = list[i];
    if (b.t < t) continue;
    const a = list[i - 1];
    // Somewhere else between two looks (a respawn): no gliding across the farm.
    if (b.root.Position.sub(a.root.Position).Magnitude > 60) return a;
    const k = (t - a.t) / math.max(b.t - a.t, 1e-3);
    const look = a.look.Lerp(b.look, k);
    return { t, root: a.root.Lerp(b.root, k), look: look.Magnitude > 1e-3 ? look.Unit : b.look, vel: a.vel.Lerp(b.vel, k), move: a.move, weapon: a.weapon, up: a.up };
  }
  return list[n - 1];
}

/** Cut a piece out of what is remembered, in server time. */
export function takeClip(from: number, to: number): Clip {
  const out: Clip = { from, to, tracks: new Map(), shots: shots.filter((s) => s.t >= from && s.t <= to) };
  for (const [id, t] of tracks) {
    const samples = t.samples.filter((s) => s.t >= from - 0.2 && s.t <= to + 0.2);
    if (samples.size() >= 2) out.tracks.set(id, { ...t, samples });
  }
  return out;
}

// ---------------------------------------------------------------- keeping the match out of the picture

const hiddenParts = new Map<BasePart | Decal, number>();
let hideAgain = 0;

function hideMatch(near: Vector3): void {
  const now = os.clock();
  const all = now >= hideAgain;
  if (all) hideAgain = now + 0.2;
  for (const p of everyone()) {
    // Our own body is put back by the controller every frame, so it's hidden every frame too.
    if (!all && p !== me) continue;
    const c = p.Character;
    if (!c) continue;
    if (p !== me && c.GetPivot().Position.sub(near).Magnitude > 500) continue;
    for (const d of c.GetDescendants())
      if (d.IsA('BasePart') || d.IsA('Decal')) {
        if (!hiddenParts.has(d)) hiddenParts.set(d, p === me ? 0 : d.LocalTransparencyModifier);
        d.LocalTransparencyModifier = 1;
      } else if (d.IsA('BillboardGui') || d.IsA('Highlight')) d.Enabled = false;
  }
}

function showMatch(): void {
  for (const [d, v] of hiddenParts) if (d.Parent) d.LocalTransparencyModifier = v;
  hiddenParts.clear();
  hideAgain = 0;
}

// ---------------------------------------------------------------- playing one

interface Standin {
  id: number;
  track: Track;
  body: Model;
  mesh: BasePart;
  rig: AnimalRig;
  wear: Wear;
  held: HeldProp;
  weapon?: WeaponId;
  down: boolean;
}

export type ReplayView = 'eyes' | 'chase' | 'orbit';

export interface ReplayOpts {
  clip: Clip;
  /** Whose moment it is. */
  star: number;
  /** Always in the picture: the ones knocked out. */
  with?: number[];
  view: ReplayView;
  speed?: number;
}

let playing: Replay | undefined;

export class Replay {
  private readonly folder = new Instance('Folder');
  private readonly cast: Standin[] = [];
  private t: number;
  private nextShot = 0;
  private camAt?: CFrame;
  private readonly speed: number;
  private started = false;
  private over = false;
  private readonly rays = new RaycastParams();

  constructor(private readonly opts: ReplayOpts) {
    this.t = opts.clip.from;
    this.speed = opts.speed ?? 1;
    this.folder.Name = 'Replay';
    this.rays.FilterType = Enum.RaycastFilterType.Exclude;
    this.dress();
  }

  /** The star, whoever they knocked out, and those nearest, as many as the device can dress. */
  private dress(): void {
    const { clip, star } = this.opts;
    const mid = (clip.from + clip.to) / 2;
    const lead = clip.tracks.get(star);
    const at = lead && sampleAt(lead.samples, clip.to)?.root.Position;
    const most = perf().lights <= 6 ? 3 : perf().lights <= 14 ? 5 : 8;
    const ids: number[] = [];
    if (this.opts.view !== 'eyes') ids.push(star);
    for (const id of this.opts.with ?? []) if (!ids.includes(id)) ids.push(id);
    if (at) {
      const rest: { id: number; d: number }[] = [];
      for (const [id, tr] of clip.tracks) {
        const s = id !== star && !ids.includes(id) ? sampleAt(tr.samples, mid) : undefined;
        const d = s ? s.root.Position.sub(at).Magnitude : math.huge;
        if (d < 160) rest.push({ id, d });
      }
      rest.sort((a, b) => a.d < b.d);
      for (const r of rest) if (ids.size() < most) ids.push(r.id);
    }
    const bodies = ReplicatedStorage.FindFirstChild('AnimalBodies');
    for (const id of ids) {
      const track = clip.tracks.get(id);
      const template = track && bodies?.FindFirstChild(track.animal);
      if (!track || !template || !template.IsA('Model')) continue;
      const body = template.Clone();
      const mesh = body.FindFirstChild('AnimalPart');
      if (!mesh || !mesh.IsA('BasePart')) continue;
      for (const d of body.GetDescendants())
        if (d.IsA('BasePart')) {
          d.Anchored = true;
          d.CanCollide = false;
          d.CanTouch = false;
        }
      body.PrimaryPart = mesh;
      body.Parent = this.folder;
      const first = sampleAt(track.samples, clip.from)!;
      const rig = new AnimalRig(track.animal, mesh, new CFrame(0, mesh.Size.Y / 2 - track.foot, 0), yawOf(first.look));
      this.cast.push({ id, track, body, mesh, rig, wear: Wear.forPlayer(mesh as MeshPart, track.animal, track.who), held: new HeldProp(body, rig, track.who), down: !first.up });
    }
  }

  /** The weapon in the star's hands at this moment. */
  weapon(): WeaponId | undefined {
    const tr = this.opts.clip.tracks.get(this.opts.star);
    return tr && sampleAt(tr.samples, this.t)?.weapon;
  }

  private begin(): void {
    this.started = true;
    playing?.destroy();
    playing = this;
    clearShots();
    shotTap.quiet = true;
    veil.all = true;
    this.folder.Parent = Workspace;
  }

  /** One frame. Returns false once it has run out. */
  step(dt: number, cam: Camera): boolean {
    if (this.over) return false;
    if (!this.started) this.begin();
    const { clip, star } = this.opts;
    const before = this.t;
    this.t = math.min(this.t + dt * this.speed, clip.to);
    const lead = clip.tracks.get(star);
    const s = lead && sampleAt(lead.samples, this.t);
    if (!lead || !s) return false;
    for (const a of this.cast) this.pose(a, dt * this.speed);
    // Everything fired since the last frame.
    const real: Instance[] = [];
    for (const p of everyone()) if (p.Character) real.push(p.Character);
    while (this.nextShot < clip.shots.size() && clip.shots[this.nextShot].t <= this.t) {
      const shot = clip.shots[this.nextShot++];
      if (shot.t < before - 0.3) continue;
      this.fire(shot.s, s, real);
    }
    this.rays.FilterDescendantsInstances = [...real, this.folder, cam];
    this.look(cam, dt, lead, s);
    hideMatch(s.root.Position);
    return this.t < clip.to;
  }

  private fire(note: ShotNote, s: Sample, real: Instance[]): void {
    const actor = this.cast.find((a) => a.id === note.shooter);
    let barrel: Vector3 | undefined;
    const skip = [...real];
    if (actor) {
      const gun = actor.body.FindFirstChild('HeldWeapon');
      if (gun && gun.IsA('BasePart')) barrel = gun.CFrame.mul(new CFrame(0, 0, gun.Size.Z / 2)).Position;
      if (note.kind !== 'burst') actor.rig.fire(math.clamp(WEAPONS[note.id].kick, 0.3, 3));
      skip.push(actor.body);
    } else if (note.shooter === this.opts.star) {
      // Through their eyes: from just below and right of the view.
      const eye = CFrame.lookAt(this.eyeOf(this.opts.clip.tracks.get(note.shooter)!, s), this.eyeOf(this.opts.clip.tracks.get(note.shooter)!, s).add(s.look));
      barrel = eye.mul(new CFrame(1.3, -1, -2.4)).Position;
    }
    replayShot(note, barrel, skip);
  }

  private pose(a: Standin, dt: number): void {
    const s = sampleAt(a.track.samples, this.t);
    if (!s) return;
    if (!s.up && !a.down) {
      a.down = true;
      knockoutCry(a.track.animal, s.root.Position);
    }
    if (s.weapon !== a.weapon) {
      a.weapon = s.weapon;
      a.held.set(s.weapon);
    }
    const feet = s.root.Position.sub(new Vector3(0, a.track.foot, 0));
    const ground = Workspace.Raycast(feet.add(new Vector3(0, 2, 0)), new Vector3(0, -3.6, 0), this.rays);
    a.rig.step({
      dt, velocity: s.vel, move: s.move === Move.Air ? Move.Walk : s.move, grounded: ground !== undefined, normal: ground?.Normal,
      aimYaw: yawOf(s.look), aimPitch: math.asin(math.clamp(s.look.Y, -1, 1)), rootYaw: yawOf(s.root.LookVector), dead: !s.up,
    });
    a.mesh.CFrame = s.root.mul(a.rig.body);
    a.wear.step(dt);
    a.held.step(a.mesh.CFrame);
  }

  private eyeOf(track: Track, s: Sample): Vector3 {
    return s.root.Position.add(new Vector3(0, track.eye, 0));
  }

  /** Pulled in if a wall is in the way. */
  private clear(from: Vector3, want: Vector3): Vector3 {
    const hit = Workspace.Raycast(from, want.sub(from), this.rays);
    return hit ? from.Lerp(hit.Position, 0.88) : want;
  }

  private look(cam: Camera, dt: number, lead: Track, s: Sample): void {
    const { clip, view } = this.opts;
    let want: CFrame;
    let follow = 1;
    if (view === 'eyes') {
      const eye = this.eyeOf(lead, s);
      want = CFrame.lookAt(eye, eye.add(s.look));
      // Others' aim reaches us ten times a second: eased, so the view doesn't step.
      follow = math.min(1, dt * 16);
      if (this.camAt) want = want.Rotation.add(eye);
    } else if (view === 'chase') {
      const flat = new Vector3(s.look.X, 0, s.look.Z);
      const f = flat.Magnitude > 1e-3 ? flat.Unit : s.root.LookVector;
      const head = s.root.Position.add(new Vector3(0, 3.4, 0));
      const right = f.Cross(new Vector3(0, 1, 0));
      const at = this.clear(head, head.sub(f.mul(11)).add(right.mul(3.2)).add(new Vector3(0, 2.4 - s.look.Y * 5, 0)));
      want = CFrame.lookAt(at, head.add(s.look.mul(30)));
      follow = math.min(1, dt * 9);
    } else {
      // The last blow: from the side, both of them in it, easing round and in.
      const other = clip.tracks.get(this.opts.with?.[0] ?? -1);
      const there = other && sampleAt(other.samples, this.t);
      const a = s.root.Position;
      const b = there ? there.root.Position : a;
      const far = b.sub(a);
      // Too far apart for one picture: the one going down has it.
      const wide = far.Magnitude < 46;
      const mid = wide ? a.Lerp(b, 0.62) : b;
      const flat = new Vector3(far.X, 0, far.Z);
      const along = flat.Magnitude > 1 ? flat.Unit : new Vector3(s.look.X, 0, s.look.Z + 1e-3).Unit;
      const k = (this.t - clip.from) / math.max(0.1, clip.to - clip.from);
      const side = CFrame.Angles(0, math.rad(66 + k * 34), 0).VectorToWorldSpace(along.mul(-1));
      const d = math.max(13, (wide ? far.Magnitude * 0.85 : 0) + 8) * (1.12 - k * 0.22);
      const focus = mid.add(new Vector3(0, 1.5, 0));
      want = CFrame.lookAt(this.clear(focus, focus.add(side.mul(d)).add(new Vector3(0, d * 0.28, 0))), focus);
      follow = math.min(1, dt * 10);
    }
    if (!this.camAt) this.camAt = want;
    else if (view === 'eyes') this.camAt = this.camAt.Rotation.Lerp(want.Rotation, follow).add(want.Position);
    else this.camAt = this.camAt.Lerp(want, follow);
    cam.CameraType = Enum.CameraType.Scriptable;
    cam.CFrame = this.camAt;
    cam.Focus = this.camAt;
  }

  destroy(): void {
    if (this.over) return;
    this.over = true;
    for (const a of this.cast) {
      a.wear.destroy();
      a.held.destroy();
    }
    this.folder.Destroy();
    if (!this.started) return;
    clearShots();
    if (playing !== this) return;
    playing = undefined;
    shotTap.quiet = false;
    veil.all = false;
    showMatch();
  }
}

// ---------------------------------------------------------------- the Cluck of the Match

export interface Highlight {
  who: number;
  words: string;
  clip: Clip;
}
/** The best moment so far, kept as it happens (the server says which, shared/moments.ts). */
export const highlight: { best?: Highlight } = {};

export function startReplay(): void {
  const state = matchState();
  shotTap.note = (s) => {
    // Not the ones being replayed, which don't come through here.
    if (state.GetAttribute('phase') !== 'countdown') shots.push({ t: serverNow(), s });
  };
  let acc = 0;
  RunService.Heartbeat.Connect((dt) => {
    acc += dt;
    if (acc < 1 / (tracks.size() > 24 ? HZ_CROWD : HZ)) return;
    acc = 0;
    if (me.GetAttribute('InLobby') !== true) record(serverNow());
  });
  let asked = 0;
  remote('Moment').OnClientEvent.Connect((who: unknown, from: unknown, to: unknown, words: unknown) => {
    if (!typeIs(who, 'number') || !typeIs(from, 'number') || !typeIs(to, 'number') || !typeIs(words, 'string')) return;
    const mine = ++asked;
    // Once its tail has happened too; if a better one comes first, that one is kept instead.
    task.delay(math.max(0, to + MOMENT_TAIL - serverNow()), () => {
      if (mine !== asked || me.GetAttribute('InLobby') === true) return;
      const clip = takeClip(from - MOMENT_LEAD, to + MOMENT_TAIL);
      if (clip.tracks.has(who)) highlight.best = { who, words, clip };
    });
  });
  state.GetAttributeChangedSignal('seed').Connect(() => {
    asked++;
    highlight.best = undefined;
    shots = [];
    tracks.clear();
  });
}
