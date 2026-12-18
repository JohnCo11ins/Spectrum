import { GuiService, Lighting, Players, ReplicatedStorage, RunService, Workspace } from '@rbxts/services';
import { pauseSky } from './sky';
import { ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { WEAPONS, type WeaponId } from 'shared/weapons';
import { HEROES, type StageProp } from 'shared/heroes';
import { ABILITIES, DOOR_SIZE } from 'shared/abilities';
import { doorPieces, featherPool, mudPool, returnPool, smokePool, sparkPool } from './abilityfx';
import { blast, releaseShot, shotPart, tracer } from './arsenalfx';
import { AnimalRig, Move } from 'shared/rig';
import { Wear } from './cosmetics/wear';
import { HeldProp } from './held';
import { PracticeRange } from './range';
import { EyeLids } from './eyes';
import { DEFAULT_LOADOUT, isWeaponId } from 'shared/weapons';

/**
 * The animal picker's stage: a little barn room far above the map, built only on this client,
 * with one animal at a time (the hero) on a spotlit turntable in the middle. Switching hops the
 * new animal in; choosing makes it cheer. While the picker is open the camera is
 * held here (after every other camera script), so the animals render at full game quality
 * instead of in flat preview boxes. client/hud.ts draws the names, stats and buttons on top.
 */
export const pickerStatus = { open: false };

const ORIGIN = new Vector3(0, 2600, 0);
/** How far in front of the hero the stage camera may stand: the front wall's inside face is at 26. */
const CAMERA_MAX_Z = 23.5;
const WOOD = Color3.fromRGB(150, 62, 44);
const TRIM = Color3.fromRGB(235, 225, 205);
const BIND = 'PickerStage';
/** What each animal gets up to while waiting in the lobby. */
const IDLE: Record<AnimalId, string[]> = {
  Chicken: ['em_strut', 'em_wave', 'em_spin', 'em_laugh'],
  Pig: ['em_shuffle', 'em_wave', 'em_laugh', 'em_disco'],
  Cow: ['em_moo', 'em_wave', 'em_flex', 'em_salute'],
  // Arrogant and annoyed, with her own moves (John, Dec 18).
  Violet: ['vi_eyeroll', 'vi_nails', 'vi_tap', 'vi_flip', 'vi_dismiss', 'vi_scoff', 'vi_catwalk', 'vi_catwalk', 'em_allnight', 'em_crystal', 'em_denim'],
  // Calm and unimpressed, with his own.
  Flint: ['fl_scarf', 'fl_leave', 'fl_dust', 'fl_wait', 'fl_yawn', 'fl_salute'],
};

interface Actor {
  id: AnimalId;
  mesh: BasePart;
  rig: AnimalRig;
  base: CFrame;
  spot: SpotLight;
  spin: number;
  height: number;
  body: Model;
  /** What the player has on (hats, face pieces, jetpack covers, colourway), for the hero. */
  wear?: Wear;
  /** The first weapon of your loadout, in hand (playtest #4). */
  held?: HeldProp;
  /** Violet's faces (her moves change them). */
  eyes?: EyeLids;
}

function part(props: Partial<WritableInstanceProperties<Part>>, parent: Instance): Part {
  const p = new Instance('Part');
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.TopSurface = Enum.SurfaceType.Smooth;
  p.BottomSurface = Enum.SurfaceType.Smooth;
  for (const [k, v] of pairs(props as object)) (p as unknown as Record<string, unknown>)[k as string] = v;
  p.Parent = parent;
  return p;
}

/** Fade a body on the stage: 0 as it is, 1 gone. */
function ghost(body: Model, k: number): void {
  for (const d of body.GetDescendants()) if (d.IsA('BasePart') || d.IsA('Decal')) d.LocalTransparencyModifier = k;
}

/** Something of the hero's own, to the side of the turntable and behind it. */
function stageProp(kind: StageProp): Model {
  const m = new Instance('Model');
  m.Name = `Prop_${kind}`;
  const at = (x: number, y: number, z: number) => new CFrame(ORIGIN.add(new Vector3(x * 0.78, y, z - 2.5)));
  const upright = CFrame.Angles(0, 0, math.pi / 2);
  const tube = (x: number, y: number, z: number, d: number, h: number, color: Color3, material: Enum.Material) =>
    part({ Shape: Enum.PartType.Cylinder, Size: new Vector3(h, d, d), CFrame: at(x, y, z).mul(upright), Material: material, Color: color }, m);
  const ball = (x: number, y: number, z: number, d: number, color: Color3, material: Enum.Material) =>
    part({ Shape: Enum.PartType.Ball, Size: new Vector3(d, d, d), CFrame: at(x, y, z), Material: material, Color: color }, m);
  if (kind === 'straw') {
    const STRAW = Color3.fromRGB(226, 190, 96);
    const bale = (x: number, y: number, z: number, turn: number) => {
      const cf = at(x, y, z).mul(CFrame.Angles(0, turn, 0));
      part({ Size: new Vector3(4, 2.2, 2.4), CFrame: cf, Material: Enum.Material.Fabric, Color: STRAW }, m);
      for (const s of [-1, 1]) part({ Size: new Vector3(0.14, 2.26, 2.46), CFrame: cf.mul(new CFrame(s * 1.1, 0, 0)), Material: Enum.Material.Fabric, Color: Color3.fromRGB(150, 60, 44) }, m);
    };
    bale(-8, 1.1, -4.5, 0.3);
    bale(-9.4, 1.1, -8, -0.2);
    bale(-8.5, 3.3, -6.2, 0.9);
    // A nest with three eggs.
    tube(8, 0.35, -4, 4, 0.7, STRAW, Enum.Material.Fabric);
    for (const [x, z] of [[7.5, -3.6], [8.5, -3.7], [8, -4.6]]) ball(x, 1, z, 1, Color3.fromRGB(250, 240, 222), Enum.Material.SmoothPlastic);
  } else if (kind === 'mud') {
    const MUD = Color3.fromRGB(84, 56, 36);
    for (const [x, z, d] of [[-7.5, -3, 6], [-9.5, -5, 4.5], [-6, -5.5, 3.6]]) {
      tube(x, 0.06, z, d, 0.1, MUD, Enum.Material.SmoothPlastic);
    }
    // A trough.
    const WOODEN = Color3.fromRGB(134, 94, 60);
    part({ Size: new Vector3(6, 0.3, 2), CFrame: at(8.5, 0.6, -5), Material: Enum.Material.WoodPlanks, Color: WOODEN }, m);
    for (const s of [-1, 1]) {
      part({ Size: new Vector3(6, 1.5, 0.3), CFrame: at(8.5, 1.2, -5 + s * 1.1).mul(CFrame.Angles(s * 0.25, 0, 0)), Material: Enum.Material.WoodPlanks, Color: WOODEN }, m);
      part({ Size: new Vector3(0.3, 1.5, 2.4), CFrame: at(8.5 + s * 3, 1.1, -5), Material: Enum.Material.WoodPlanks, Color: WOODEN }, m);
    }
    part({ Size: new Vector3(5.6, 0.2, 1.9), CFrame: at(8.5, 1.5, -5), Material: Enum.Material.Fabric, Color: Color3.fromRGB(200, 170, 100) }, m);
  } else if (kind === 'churns') {
    const TIN = Color3.fromRGB(196, 204, 214);
    for (const [x, z] of [[-7.5, -4], [-10, -5.5], [8, -5]]) {
      tube(x, 1.5, z, 2.2, 3, TIN, Enum.Material.Metal);
      tube(x, 3.3, z, 1.5, 0.8, TIN, Enum.Material.Metal);
      tube(x, 3.85, z, 1.9, 0.35, TIN.Lerp(new Color3(0, 0, 0), 0.15), Enum.Material.Metal);
      tube(x, 0.8, z, 2.28, 0.2, TIN.Lerp(new Color3(0, 0, 0), 0.2), Enum.Material.Metal);
    }
    // A bucket of milk.
    tube(10.4, 0.8, -3.6, 1.8, 1.6, Color3.fromRGB(134, 94, 60), Enum.Material.Wood);
    tube(10.4, 1.62, -3.6, 1.5, 0.06, Color3.fromRGB(250, 248, 240), Enum.Material.SmoothPlastic);
  } else if (kind === 'flowers') {
    const petals = [Color3.fromRGB(166, 104, 224), Color3.fromRGB(226, 150, 230), Color3.fromRGB(250, 236, 255)];
    for (const side of [-1, 1]) {
      const x0 = side * 8.6;
      part({ Size: new Vector3(5.4, 1.2, 2), CFrame: at(x0, 0.6, -4.5), Material: Enum.Material.WoodPlanks, Color: Color3.fromRGB(134, 94, 60) }, m);
      part({ Size: new Vector3(5, 0.2, 1.6), CFrame: at(x0, 1.2, -4.5), Material: Enum.Material.Ground, Color: Color3.fromRGB(70, 48, 34) }, m);
      for (let i = 0; i < 7; i++) {
        const x = x0 - 2.1 + i * 0.7;
        const z = -4.5 + (i % 2 === 0 ? 0.35 : -0.35);
        const h = 1.6 + ((i * 7) % 4) * 0.35;
        tube(x, 1.2 + h / 2, z, 0.14, h, Color3.fromRGB(84, 140, 66), Enum.Material.Grass);
        for (let j = 0; j < 5; j++) {
          const a = (j / 5) * math.pi * 2;
          ball(x + math.cos(a) * 0.32, 1.2 + h + math.sin(a) * 0.32, z, 0.42, petals[i % 3], Enum.Material.SmoothPlastic);
        }
        ball(x, 1.2 + h, z + 0.12, 0.34, Color3.fromRGB(255, 214, 96), Enum.Material.SmoothPlastic);
      }
    }
  } else {
    const IRON = Color3.fromRGB(62, 64, 72);
    // An anvil on its stump, a hammer across it, and a forge glowing on the other side.
    tube(-8, 0.9, -4, 3, 1.8, Color3.fromRGB(120, 84, 56), Enum.Material.Wood);
    part({ Size: new Vector3(1.8, 0.5, 1.5), CFrame: at(-8, 2.05, -4), Material: Enum.Material.Metal, Color: IRON }, m);
    part({ Size: new Vector3(1, 0.7, 0.9), CFrame: at(-8, 2.6, -4), Material: Enum.Material.Metal, Color: IRON }, m);
    part({ Size: new Vector3(3, 0.8, 1.4), CFrame: at(-8, 3.3, -4), Material: Enum.Material.Metal, Color: IRON }, m);
    part({ Size: new Vector3(1.3, 0.5, 0.8), CFrame: at(-5.9, 3.4, -4), Material: Enum.Material.Metal, Color: IRON }, m);
    part({ Size: new Vector3(2, 0.22, 0.22), CFrame: at(-8.4, 3.85, -3.8).mul(CFrame.Angles(0, 0.5, 0)), Material: Enum.Material.Wood, Color: Color3.fromRGB(160, 116, 76) }, m);
    part({ Size: new Vector3(0.6, 0.6, 1.1), CFrame: at(-7.5, 4, -4.3).mul(CFrame.Angles(0, 0.5, 0)), Material: Enum.Material.Metal, Color: IRON }, m);
    part({ Size: new Vector3(4.4, 2.2, 3), CFrame: at(8.6, 1.1, -5.5), Material: Enum.Material.Brick, Color: Color3.fromRGB(124, 84, 70) }, m);
    const coals = part({ Size: new Vector3(3.6, 0.3, 2.2), CFrame: at(8.6, 2.2, -5.4), Material: Enum.Material.Neon, Color: Color3.fromRGB(255, 120, 40) }, m);
    const glow = new Instance('PointLight');
    glow.Color = Color3.fromRGB(255, 140, 60);
    glow.Range = 14;
    glow.Brightness = 2;
    glow.Parent = coals;
  }
  return m;
}

export class PickerStage {
  private readonly model = new Instance('Model');
  private readonly actors: Actor[] = [];
  private camera = new CFrame();
  private bound = false;
  private hero?: AnimalId;
  private hop = 1;
  private drift = 0;
  private teamColor?: Color3;
  /** The light behind the hero and the key light in front: each hero's own colour (AAA audit 5.18). */
  private rim?: SpotLight;
  private key?: SpotLight;
  private readonly props = new Map<AnimalId, Model>();
  /** Counts down from 1 as a pick is locked in: the light flares and the camera pushes in (5.16). */
  private lock = 0;
  /** The hero's ability being shown: when it began. */
  private act?: { id: AnimalId; t: number; puffs: number; door?: [Model, ReturnType<typeof doorPieces>[1]] };
  private demoAt = 0;
  /** The shooting lane next door (AAA audit 6.6): while it's open the hero stands there instead. */
  readonly range = new PracticeRange();
  private savedFov = 70;
  private savedLight?: { clock: number; brightness: number; ambient: Color3; outdoor: Color3; effects: Map<PostEffect, boolean> };
  /**
   * 'picker' frames the hero a little left (stats on the right); 'lobby' stands it in the middle;
   * 'window' fits it into `window`, a see-through gap in a menu (the Locker's try-on spot).
   */
  framing: 'picker' | 'lobby' | 'window' = 'picker';
  window?: GuiObject;
  /** In the window: 'head' zooms in on the face, for trying on hats and faces (UI audit C37). */
  windowFocus: 'head' | 'body' = 'body';
  /** A move to show for a moment (the Locker's FLY and SLIDE, UX audit P18). */
  pose?: { move: Move; until: number };
  private zoom = 0;
  private frameX = 0.12;
  /** In the lobby the hero plays a little emote now and then (launch phase 7, item 137). */
  private idleAt = 0;

  constructor() {
    this.model.Name = 'PickerStage';
    const m = this.model;
    const at = (x: number, y: number, z: number) => new CFrame(ORIGIN.add(new Vector3(x, y, z)));
    // The room: plank floor, red barn walls with white trim, and a dark beam ceiling.
    part({ Size: new Vector3(46, 1, 46), CFrame: at(0, -0.5, 4), Material: Enum.Material.WoodPlanks, Color: Color3.fromRGB(120, 86, 58) }, m);
    part({ Size: new Vector3(46, 22, 1), CFrame: at(0, 10, -14), Material: Enum.Material.WoodPlanks, Color: WOOD }, m);
    for (const s of [-1, 1]) {
      part({ Size: new Vector3(1, 22, 46), CFrame: at(s * 23, 10, 4), Material: Enum.Material.WoodPlanks, Color: WOOD }, m);
      // White X-brace boards, like a barn door.
      for (const tilt of [-1, 1])
        part(
          {
            Size: new Vector3(0.6, 15, 0.3),
            CFrame: at(s * 15, 6.5, -13.4).mul(CFrame.Angles(0, 0, tilt * 0.62)),
            Material: Enum.Material.WoodPlanks,
            Color: TRIM,
          },
          m,
        );
      part({ Size: new Vector3(11, 0.6, 0.3), CFrame: at(s * 15, 1.6, -13.4), Material: Enum.Material.WoodPlanks, Color: TRIM }, m);
      part({ Size: new Vector3(11, 0.6, 0.3), CFrame: at(s * 15, 11.4, -13.4), Material: Enum.Material.WoodPlanks, Color: TRIM }, m);
    }
    part({ Size: new Vector3(46, 1, 46), CFrame: at(0, 20.5, 4), Material: Enum.Material.Wood, Color: Color3.fromRGB(70, 46, 34) }, m);
    // A wall behind the camera too: the room is closed, so the outdoor sky and time of day
    // never change how it's lit.
    part({ Size: new Vector3(46, 22, 1), CFrame: at(0, 10, 26.5), Material: Enum.Material.WoodPlanks, Color: WOOD }, m);
    // Hay bales in the back corners.
    for (const [x, z] of [[-19, -11], [19, -11], [-20, -7.5]] as const)
      part({ Size: new Vector3(4, 2.4, 2.6), CFrame: at(x, 1.2, z), Material: Enum.Material.Grass, Color: Color3.fromRGB(222, 186, 92) }, m);
    // Soft warm fill from above so nothing is pitch black, whatever the time of day.
    const fill = part({ Size: new Vector3(40, 0.2, 20), CFrame: at(0, 19.9, -2), Transparency: 1 }, m);
    const glow = new Instance('SurfaceLight');
    glow.Face = Enum.NormalId.Bottom;
    glow.Brightness = 1.2;
    glow.Range = 26;
    glow.Angle = 90;
    glow.Color = Color3.fromRGB(255, 225, 185);
    glow.Shadows = false;
    glow.Parent = fill;
    // Dust drifting in the light, and the odd bit of straw falling from the loft, so the barn
    // isn't still apart from the hero (UX audit L20).
    const air = part({ Size: new Vector3(30, 0.2, 18), CFrame: at(0, 16, 0), Transparency: 1 }, m);
    const dust = new Instance('ParticleEmitter');
    dust.Texture = 'rbxasset://textures/particles/sparkles_main.dds';
    dust.Color = new ColorSequence(Color3.fromRGB(255, 236, 200));
    dust.LightEmission = 0.4;
    dust.Size = new NumberSequence(0.08);
    dust.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.3, 0.45), new NumberSequenceKeypoint(1, 1)]);
    dust.Lifetime = new NumberRange(8, 12);
    dust.Rate = 6;
    dust.Speed = new NumberRange(0.3, 0.8);
    dust.SpreadAngle = new Vector2(180, 180);
    dust.Acceleration = new Vector3(0, -0.12, 0);
    dust.EmissionDirection = Enum.NormalId.Bottom;
    dust.Parent = air;
    const straw = new Instance('ParticleEmitter');
    straw.Texture = 'rbxasset://textures/particles/smoke_main.dds';
    straw.Color = new ColorSequence(Color3.fromRGB(222, 186, 92));
    straw.Size = new NumberSequence(0.12);
    straw.Lifetime = new NumberRange(5, 7);
    straw.Rate = 0.6;
    straw.Speed = new NumberRange(0.5, 1);
    straw.RotSpeed = new NumberRange(-90, 90);
    straw.Rotation = new NumberRange(0, 360);
    straw.Acceleration = new Vector3(0.3, -1.2, 0);
    straw.EmissionDirection = Enum.NormalId.Bottom;
    straw.Parent = air;
    this.model.Parent = undefined;
  }

  /** Builds the turntable and stands the animals on it, once the server's bodies arrive. */
  private load(): void {
    if (this.actors.size() > 0) return;
    const bodies = ReplicatedStorage.FindFirstChild('AnimalBodies');
    if (!bodies) return;
    const top = ORIGIN.add(new Vector3(0, 0.8, 0));
    // A round wooden turntable with a white rim.
    part(
      {
        Shape: Enum.PartType.Cylinder,
        Size: new Vector3(0.8, 9, 9),
        CFrame: new CFrame(ORIGIN.add(new Vector3(0, 0.4, 0))).mul(CFrame.Angles(0, 0, math.pi / 2)),
        Material: Enum.Material.Wood,
        Color: Color3.fromRGB(176, 128, 84),
      },
      this.model,
    );
    part(
      {
        Shape: Enum.PartType.Cylinder,
        Size: new Vector3(0.5, 9.8, 9.8),
        CFrame: new CFrame(ORIGIN.add(new Vector3(0, 0.25, 0))).mul(CFrame.Angles(0, 0, math.pi / 2)),
        Material: Enum.Material.SmoothPlastic,
        Color: TRIM,
      },
      this.model,
    );
    // Key light from above and in front, and a cooler rim light from behind.
    const lamp = (from: Vector3, brightness: number, color: Color3, angle: number) => {
      const holder = part({ Size: new Vector3(0.2, 0.2, 0.2), CFrame: CFrame.lookAt(top.add(from), top.add(new Vector3(0, 2, 0))), Transparency: 1 }, this.model);
      const spot = new Instance('SpotLight');
      spot.Face = Enum.NormalId.Front;
      spot.Angle = angle;
      spot.Range = 30;
      spot.Brightness = brightness;
      spot.Color = color;
      spot.Shadows = true;
      spot.Parent = holder;
      return spot;
    };
    const key = lamp(new Vector3(4, 13, 10), 4, Color3.fromRGB(255, 238, 210), 40);
    this.key = key;
    this.rim = lamp(new Vector3(-6, 9, -8), 3.4, Color3.fromRGB(190, 215, 255), 45);
    ANIMAL_IDS.forEach((id) => {
      const template = bodies.FindFirstChild(id);
      const src = template?.FindFirstChild('AnimalPart');
      if (!template || !template.IsA('Model') || !src || !src.IsA('BasePart')) return;
      const body = template.Clone();
      const mesh = body.FindFirstChild('AnimalPart') as BasePart;
      for (const d of body.GetDescendants()) if (d.IsA('BasePart')) d.Anchored = true;
      body.PrimaryPart = mesh;
      const height = mesh.Size.Y;
      // Stand the body on the turntable: the mesh's centre sits half its height up.
      const base = new CFrame(top.add(new Vector3(0, height / 2, 0)));
      body.PivotTo(base);
      body.Parent = undefined;
      const rig = new AnimalRig(id, mesh, new CFrame(), 0);
      this.actors.push({ id, mesh, rig, base, spot: key, spin: 0, height, body });
    });
    if (this.teamColor) this.tint(this.teamColor);
    this.show(this.hero ?? 'Chicken');
  }

  /** Puts this animal on the stage; it hops in when it changes. */
  show(id: AnimalId): void {
    if (this.hero === id && this.actors.some((a) => a.body.Parent !== undefined)) return;
    this.endAct();
    this.hero = id;
    this.hop = 0;
    this.dress(id);
    // In hero select their ability plays once they have landed.
    this.demoAt = os.clock() + 1.1;
    for (const a of this.actors) {
      a.body.Parent = a.id === id ? this.model : undefined;
      if (a.id === id) a.spin = -0.5;
    }
  }

  /**
   * Fire `id` across the stage from the hero, so a weapon can be seen before taking it into a
   * match (launch phase 2, item 36): its shot flies (or its tracer flashes) to a spot in front
   * of the hero, and explosive ones go off there. Only an effect: nothing on the stage is hit.
   */
  demo(id: WeaponId): void {
    const hero = this.actors.find((a) => a.id === this.hero && a.body.Parent !== undefined);
    const cam = Workspace.CurrentCamera;
    if (!hero || !cam) return;
    const def = WEAPONS[id];
    const from = hero.mesh.Position.add(new Vector3(0, hero.height * 0.2, 0));
    // Out to the hero's right and a little towards the camera, onto the plank floor.
    const right = cam.CFrame.RightVector;
    const flat = new Vector3(right.X, 0, right.Z).Unit;
    const toCam = new Vector3(-cam.CFrame.LookVector.X, 0, -cam.CFrame.LookVector.Z).Unit;
    const to = new Vector3(from.X, ORIGIN.Y + 0.3, from.Z).add(flat.mul(5)).add(toCam.mul(4));
    if (def.mode !== 'projectile') {
      tracer(id, from, [to]);
      return;
    }
    const shot = shotPart(def);
    const flight = 0.6;
    const t0 = os.clock();
    const conn = RunService.RenderStepped.Connect(() => {
      const k = math.min((os.clock() - t0) / flight, 1);
      // A little arc on the way.
      const pos = from.Lerp(to, k).add(new Vector3(0, math.sin(k * math.pi) * 3, 0));
      shot.CFrame = CFrame.lookAt(pos, to);
      if (k >= 1) {
        conn.Disconnect();
        releaseShot(shot);
        if (def.splashRadius > 0) blast(to, id, math.min(def.splashRadius, 6));
      }
    });
  }

  /** Take the hero next door to shoot at the dummies, and back. */
  practise(weapons: WeaponId[]): void {
    this.endAct();
    this.range.open(weapons);
  }
  endPractice(): void {
    this.range.close();
    this.hop = 1;
  }

  /** The hero is chosen: they cheer, their light flares and the camera steps in. */
  celebrate(): void {
    this.endAct();
    this.lock = 1;
    this.actors.find((a) => a.id === this.hero)?.rig.cheer();
  }

  /** The hero's own corner of the barn: their light, and something of theirs beside them. */
  private dress(id: AnimalId): void {
    const [r, g, b] = HEROES[id].light;
    if (this.rim) this.rim.Color = Color3.fromRGB(r, g, b);
    let set = this.props.get(id);
    if (!set) {
      set = stageProp(HEROES[id].prop);
      this.props.set(id, set);
    }
    for (const [, m] of this.props) m.Parent = m === set ? this.model : undefined;
  }

  /** Show the hero's ability on the stage (AAA audit 5.9). */
  demoAbility(): void {
    this.endAct();
    const hero = this.actors.find((a) => a.id === this.hero && a.body.Parent !== undefined);
    if (!hero) return;
    this.demoAt = 0;
    this.act = { id: hero.id, t: 0, puffs: 0 };
  }

  private endAct(): void {
    const act = this.act;
    if (!act) return;
    this.act = undefined;
    act.door?.[0].Destroy();
    const a = this.actors.find((x) => x.id === act.id);
    if (a) ghost(a.body, 0);
  }

  /** One frame of the ability: where it moves the hero from their spot, and how they move. */
  private stepAct(a: Actor, dt: number): { off: Vector3; move?: Move; face?: number } {
    const act = this.act;
    if (!act || act.id !== a.id) return { off: Vector3.zero };
    const first = act.t === 0;
    act.t += dt;
    const t = act.t;
    const at = a.mesh.Position;
    const kind = ABILITIES[a.id].id;
    if (kind === 'flapDash' || kind === 'mudRush') {
      // Out to one side, across to the other, and home.
      const leg = kind === 'flapDash' ? 0.2 : 0.55;
      const rest = 0.35;
      const far = 6.5;
      const n = math.floor(t / (leg + rest));
      const k = math.min(1, (t - n * (leg + rest)) / leg);
      const stops = [0, far, -far, 0];
      if (n >= 3) {
        this.endAct();
        return { off: Vector3.zero };
      }
      const x = stops[n] + (stops[n + 1] - stops[n]) * k;
      const right = stops[n + 1] > stops[n];
      if (k < 1) {
        if (kind === 'flapDash' && act.puffs <= n) {
          act.puffs = n + 1;
          featherPool.fire(new CFrame(at).mul(CFrame.Angles(0, 0, right ? math.pi / 2 : -math.pi / 2)), 1);
        } else if (kind === 'mudRush' && t > act.puffs * 0.08) {
          act.puffs = math.floor(t / 0.08) + 1;
          mudPool.fire(new CFrame(at.X, ORIGIN.Y + 1, at.Z), 0.8);
        }
      }
      return { off: new Vector3(x, kind === 'flapDash' ? 1.2 : 0, 0), move: kind === 'flapDash' ? Move.Jet : k < 1 ? Move.Slide : undefined, face: k < 1 ? (right ? -math.pi / 2 : math.pi / 2) : undefined };
    }
    if (kind === 'barnDoor') {
      if (!act.door) {
        act.door = doorPieces('mate');
        act.door[0].Parent = this.model;
      }
      const up = math.clamp(math.min(t / 0.18, (2.6 - t) / 0.18), 0, 1);
      // Three shots land on it.
      let knock = 0;
      for (const hit of [0.7, 1.2, 1.7]) {
        if (t > hit) knock = math.max(knock, 1 - (t - hit) * 5);
        if (t > hit && act.puffs < hit) {
          act.puffs = hit;
          sparkPool.fire(new CFrame(a.base.Position.add(new Vector3((hit - 1.2) * 3, 1.2, 4.6))), 1);
        }
      }
      const s = math.min(1, (a.height * 1.15) / DOOR_SIZE[1]);
      const cf = new CFrame(ORIGIN.add(new Vector3(0, 0.8 + (DOOR_SIZE[1] * s) / 2 + (up - 1) * DOOR_SIZE[1] * 0.7, 4.2 - knock * 0.15))).mul(CFrame.Angles(-(1 - up) * 0.9, 0, 0));
      for (const p of act.door[1]) p.part.CFrame = cf.mul(p.off);
      if (t > 2.6) this.endAct();
      return { off: Vector3.zero, face: 0 };
    }
    if (kind === 'vanish') {
      if (first) smokePool.fire(new CFrame(a.base.Position), 0.8);
      const back = 2.4;
      if (t >= back && act.puffs === 0) {
        act.puffs = 1;
        returnPool.fire(new CFrame(a.base.Position), 1);
      }
      ghost(a.body, t < back ? math.min(1, t / 0.12) : math.max(0, 1 - (t - back) / 0.3));
      if (t > back + 0.35) this.endAct();
      return { off: Vector3.zero };
    }
    // Quick Draw: two shots, hardly apart.
    if (first) sparkPool.fire(new CFrame(at.add(new Vector3(0, 0, 2))), 1);
    const gun = this.firstWeapon();
    if (t > 0.35 && act.puffs < 1) {
      act.puffs = 1;
      this.demo(gun);
    } else if (t > 0.55 && act.puffs < 2) {
      act.puffs = 2;
      this.demo(gun);
    }
    if (t > 1) this.endAct();
    return { off: Vector3.zero };
  }

  private firstWeapon(): WeaponId {
    const saved = Players.LocalPlayer.GetAttribute('Loadout');
    const first = typeIs(saved, 'string') ? saved.split(',')[0] : undefined;
    return isWeaponId(first) ? first : DEFAULT_LOADOUT[0];
  }

  /** Team gear (straps and jetpack trim) in the player's colour. */
  tint(color: Color3): void {
    this.teamColor = color;
    for (const a of this.actors)
      for (const d of a.mesh.GetDescendants()) if (d.IsA('SurfaceAppearance')) d.Color = color;
  }

  setOpen(on: boolean): void {
    if (on === pickerStatus.open) return;
    pickerStatus.open = on;
    const cam = Workspace.CurrentCamera;
    if (on) {
      if (cam) this.savedFov = cam.FieldOfView;
      this.brighten();
      this.load();
      this.model.Parent = Workspace;
      if (!this.bound) {
        this.bound = true;
        // After the normal camera and the kill cam, so the stage wins while it's open.
        RunService.BindToRenderStep(BIND, Enum.RenderPriority.Camera.Value + 5, (dt) => this.step(dt));
      }
    } else {
      this.endAct();
      this.range.close();
      this.lock = 0;
      this.model.Parent = undefined;
      if (cam) cam.FieldOfView = this.savedFov;
      this.restoreLight();
      if (this.bound) {
        this.bound = false;
        RunService.UnbindFromRenderStep(BIND);
      }
    }
  }

  /**
   * The map's time of day and weather grade would tint the stage (dark at night, blue in rain),
   * so while it's open this client lights it like a clear midday, then puts the map's back.
   */
  private brighten(): void {
    pauseSky(true);
    const effects = new Map<PostEffect, boolean>();
    for (const e of Lighting.GetChildren())
      if (e.IsA('PostEffect') && !e.IsA('BloomEffect')) {
        effects.set(e, e.Enabled);
        e.Enabled = false;
      }
    this.savedLight = {
      clock: Lighting.ClockTime,
      brightness: Lighting.Brightness,
      ambient: Lighting.Ambient,
      outdoor: Lighting.OutdoorAmbient,
      effects,
    };
    Lighting.ClockTime = 13;
    Lighting.Brightness = 2;
    Lighting.Ambient = Color3.fromRGB(55, 60, 70);
    Lighting.OutdoorAmbient = Color3.fromRGB(128, 135, 145);
  }

  private restoreLight(): void {
    const l = this.savedLight;
    if (!l) return;
    pauseSky(false);
    this.savedLight = undefined;
    Lighting.ClockTime = l.clock;
    Lighting.Brightness = l.brightness;
    Lighting.Ambient = l.ambient;
    Lighting.OutdoorAmbient = l.outdoor;
    for (const [e, on] of l.effects) if (e.Parent) e.Enabled = on;
  }

  private step(dt: number): void {
    const cam = Workspace.CurrentCamera;
    if (!cam) return;
    if (this.actors.size() === 0) this.load();
    const a = this.actors.find((x) => x.id === this.hero);
    if (this.range.active && a) {
      if (!a.held) a.held = new HeldProp(a.body, a.rig, Players.LocalPlayer);
      this.range.step(dt, { body: a.body, mesh: a.mesh, rig: a.rig, held: a.held, height: a.height });
      a.wear?.step(dt);
      return;
    }
    this.drift += dt;
    // Framed on the hero, a little left of centre (the stats sit on the right), drifting slowly.
    const h = a ? a.height : 4;
    // The lobby menu has panels down both sides: the hero stands in the middle, a step further off.
    const lobby = this.framing === 'lobby';
    this.frameX += ((lobby ? 0 : 0.12) - this.frameX) * math.min(1, dt * 4);
    const look = ORIGIN.add(new Vector3(h * this.frameX, 0.8 + h * 0.45, 0));
    // The room's front wall stands 26 studs out: a tall hero (Big Moo) would put the camera behind
    // it, so the camera stops short of the wall and widens its view to frame the hero the same.
    const win = this.framing === 'window' ? this.window : undefined;
    if (win && win.AbsoluteSize.Y > 10 && a) {
      // Fit the hero (with a little room) into the window's rectangle on screen: the camera
      // looks straight down -Z from in front, so the hero's offset from the camera sets where
      // it lands. Height decides the field of view; the camera stands as far back as the room allows.
      const view = cam.ViewportSize;
      // A GUI's position is measured from under the top bar, the camera's from the very top.
      const inset = GuiService.GetGuiInset()[0].Y;
      const cx = (win.AbsolutePosition.X + win.AbsoluteSize.X / 2) / view.X;
      const cy = (win.AbsolutePosition.Y + inset + win.AbsoluteSize.Y * 0.52) / view.Y;
      const share = win.AbsoluteSize.Y / view.Y;
      this.zoom += ((this.windowFocus === 'head' ? 1 : 0) - this.zoom) * math.min(1, dt * 5);
      const z = this.zoom;
      const centre = ORIGIN.add(new Vector3(0, 0.8 + h * (0.5 + 0.22 * z), 0));
      const dist = CAMERA_MAX_Z;
      const tanHalf = (h * (0.8 - 0.3 * z)) / dist / share;
      const aspect = view.X / view.Y;
      const camAt = centre.add(new Vector3(-(cx - 0.5) * 2 * dist * tanHalf * aspect, (cy - 0.5) * 2 * dist * tanHalf, dist));
      cam.CFrame = new CFrame(camAt);
      cam.Focus = cam.CFrame;
      cam.FieldOfView = math.deg(2 * math.atan(tanHalf));
    }
    this.lock = math.max(0, this.lock - dt * 1.6);
    if (this.key) this.key.Brightness = 4 + this.lock * 7;
    if (this.rim) this.rim.Brightness = 3.4 + this.lock * 9;
    const push = 1 - 0.16 * math.sin(math.min(1, this.lock * 1.2) * math.pi * 0.5);
    const want = (h * (lobby ? 3.3 : 2.9) + 3) * push;
    const back = math.min(want, CAMERA_MAX_Z);
    const from = look.add(new Vector3(math.sin(this.drift * 0.25) * h * 0.25, h * 0.22, back));
    if (!(win && win.AbsoluteSize.Y > 10 && a)) {
      cam.CFrame = CFrame.lookAt(from, look);
      cam.Focus = cam.CFrame;
      cam.FieldOfView = math.deg(2 * math.atan((math.tan(math.rad(20)) * want) / back));
    }
    if (!a) return;
    // Hop in: dropped from above with a small bounce.
    const wasUp = this.hop < 0.6;
    this.hop = math.min(1, this.hop + dt * 2.2);
    const k = this.hop;
    if (wasUp && k >= 0.6) a.rig.heroLand();
    if (this.framing === 'picker' && this.demoAt > 0 && os.clock() > this.demoAt && this.lock <= 0) this.demoAbility();
    const act = this.stepAct(a, dt);
    const lift = k < 0.6 ? (1 - k / 0.6) ** 2 * h * 0.9 : math.sin(((k - 0.6) / 0.4) * math.pi) * h * 0.05;
    a.spin += dt * 0.35;
    if (lobby && k >= 1 && os.clock() > this.idleAt) {
      if (this.idleAt > 0) {
        const own = IDLE[a.id];
        a.rig.emote(own[math.random(0, own.size() - 1)]);
      }
      this.idleAt = os.clock() + 7 + math.random() * 6;
    }
    // The hero wears what you have on, so the Locker's try-on and the lobby show your look.
    if (!a.wear) a.wear = Wear.forPlayer(a.mesh as MeshPart, a.id, Players.LocalPlayer);
    const posed = this.pose && os.clock() < this.pose.until ? this.pose.move : act.move;
    a.rig.step({
      dt,
      velocity: posed === Move.Slide ? new Vector3(0, 0, -30) : Vector3.zero,
      move: posed ?? (k < 0.6 ? Move.Jet : Move.Walk),
      grounded: posed === Move.Jet ? false : k >= 0.6,
      aimYaw: 0,
      aimPitch: 0,
      rootYaw: 0,
      dead: false,
    });
    // Turned so it faces the camera (+Z) at spin 0, swinging gently either side.
    const face = act.face ?? math.sin(a.spin) * 0.6 * (1 - this.lock);
    a.mesh.CFrame = a.base.add(new Vector3(0, lift, 0)).add(act.off).mul(CFrame.Angles(0, face + math.pi, 0)).mul(a.rig.body);
    a.wear.step(dt);
    if (a.id === 'Violet') {
      if (!a.eyes) {
        const headBone = a.mesh.FindFirstChild('Head', true);
        if (headBone && headBone.IsA('Bone')) a.eyes = new EyeLids(a.mesh, headBone, a.id);
      }
      if (a.eyes) {
        a.eyes.mood = a.rig.mood();
        a.eyes.step(dt, 1, false, false);
      }
    }
    // The hero holds the first weapon of your loadout, so the stage shows what you'll carry
    // (it stood empty-handed beside the loadout, playtest #4). Not while trying on hats.
    if (!a.held) a.held = new HeldProp(a.body, a.rig, Players.LocalPlayer);
    a.held.set(this.windowFocus === 'head' ? undefined : this.firstWeapon());
    a.held.step(a.mesh.CFrame);
  }
}

let shared: PickerStage | undefined;
/** The one stage, shared by the lobby menu and the hero picker. */
export function heroStage(): PickerStage {
  shared = shared ?? new PickerStage();
  return shared;
}
