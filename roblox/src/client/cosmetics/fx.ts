import { Players, Workspace } from '@rbxts/services';
import { slotAttr, type Slot } from 'shared/cosmetics';
import { burst, bit, type BitKind } from './bits';
import { playerById } from 'shared/roster';

/**
 * Cosmetic effects in motion (plan 11.04, 11.05, 11.06, 11.09): jet trails while flying, slide
 * trails while sliding, the knockout effect a player shows when they knock someone out, and egg
 * skins on the Egg Launcher's eggs.
 */

const rgb = (r: number, g: number, b: number) => Color3.fromRGB(r, g, b);
const RAINBOW = [rgb(232, 60, 60), rgb(245, 140, 40), rgb(250, 210, 50), rgb(80, 190, 90), rgb(60, 140, 230), rgb(150, 90, 220)];

/** A kind of bit and its colours, for trails. */
interface Look {
  kind: BitKind;
  colors: Color3[];
  size: number;
  /** Bits a second. */
  rate: number;
  grav?: number;
}

const JET: Record<string, Look> = {
  jt_bubbles: { kind: 'bubble', colors: [rgb(200, 235, 255), rgb(235, 210, 255)], size: 0.8, rate: 16, grav: -4 },
  jt_leaves: { kind: 'leaf', colors: [rgb(220, 120, 40), rgb(200, 70, 40), rgb(230, 170, 50)], size: 0.6, rate: 14, grav: 6 },
  jt_snow: { kind: 'snow', colors: [rgb(240, 248, 255)], size: 0.5, rate: 18, grav: 3 },
  jt_hearts: { kind: 'heart', colors: [rgb(255, 80, 120), rgb(255, 150, 190)], size: 0.55, rate: 14, grav: -3 },
  jt_feathers: { kind: 'feather', colors: [rgb(255, 252, 244), rgb(240, 220, 190)], size: 0.7, rate: 12, grav: 4 },
  jt_petals: { kind: 'petal', colors: [rgb(255, 210, 40), rgb(255, 180, 20)], size: 0.6, rate: 16, grav: 5 },
  jt_sparkles: { kind: 'sparkle', colors: [rgb(255, 250, 210), rgb(255, 220, 120)], size: 0.6, rate: 22, grav: 0 },
  jt_stars: { kind: 'star', colors: [rgb(255, 225, 90), rgb(255, 250, 200)], size: 0.6, rate: 14, grav: 2 },
};

const SLIDE: Record<string, Look> = {
  st_leaves: { kind: 'leaf', colors: [rgb(210, 110, 40), rgb(190, 60, 40), rgb(225, 165, 50)], size: 0.55, rate: 24 },
  st_snow: { kind: 'snow', colors: [rgb(240, 248, 255)], size: 0.4, rate: 30 },
  st_bubbles: { kind: 'bubble', colors: [rgb(220, 240, 255), rgb(255, 230, 250)], size: 0.6, rate: 20, grav: -6 },
  st_mud: { kind: 'mud', colors: RAINBOW, size: 0.5, rate: 34 },
  st_petals: { kind: 'petal', colors: [rgb(255, 160, 190), rgb(255, 250, 250), rgb(200, 160, 255)], size: 0.5, rate: 26 },
  st_hearts: { kind: 'heart', colors: [rgb(255, 80, 120), rgb(255, 160, 200)], size: 0.45, rate: 20, grav: -2 },
  st_glitter: { kind: 'glitter', colors: [rgb(255, 120, 220), rgb(120, 220, 255), rgb(255, 240, 120)], size: 0.35, rate: 40 },
  st_sparks: { kind: 'spark', colors: [rgb(255, 230, 150), rgb(255, 150, 50)], size: 0.5, rate: 40, grav: 40 },
  st_gold: { kind: 'coin', colors: [rgb(255, 205, 60)], size: 0.5, rate: 24, grav: 45 },
};

export function wearing(owner: Player | undefined, slot: Slot): string | undefined {
  const v = owner?.GetAttribute(slotAttr(slot));
  return typeIs(v, 'string') ? v : undefined;
}

/** The trails one animal leaves; stepped with the animal. */
export class TrailFx {
  private jetDebt = 0;
  private slideDebt = 0;
  private ribbon?: Trail;

  constructor(
    private readonly root: BasePart,
    private readonly owner: Player | undefined,
    /** Studs from the root down to the feet. */
    private readonly down: number,
    /** What to show instead of what the owner wears (trying one on in the Locker). */
    private readonly shows?: (slot: Slot) => string | undefined,
  ) {}

  step(dt: number, jetting: boolean, sliding: boolean, near: boolean): void {
    const jet = this.shows ? this.shows('jetTrail') : wearing(this.owner, 'jetTrail');
    const slide = this.shows ? this.shows('slideTrail') : wearing(this.owner, 'slideTrail');
    const cf = this.root.CFrame;
    const vel = this.root.AssemblyLinearVelocity;

    // The rainbow ribbon is a real trail from the jetpack.
    if (jet === 'jt_rainbow') {
      if (!this.ribbon) this.ribbon = this.makeRibbon();
      this.ribbon.Enabled = jetting && near;
    } else if (this.ribbon) {
      this.ribbon.Parent?.Destroy();
      this.ribbon = undefined;
    }

    const look = jet !== undefined ? JET[jet] : undefined;
    if (look && jetting && near) {
      this.jetDebt += dt * look.rate;
      while (this.jetDebt >= 1) {
        this.jetDebt -= 1;
        const side = math.random() < 0.5 ? -1 : 1;
        const at = cf.PointToWorldSpace(new Vector3(side * this.down * 0.35, -this.down * 0.45, this.down * 0.45));
        bit({
          kind: look.kind,
          color: look.colors[math.random(1, look.colors.size()) - 1],
          at,
          vel: vel.mul(0.15).add(new Vector3((math.random() - 0.5) * 6, -8 - math.random() * 6, (math.random() - 0.5) * 6)),
          size: look.size * 1.5,
          life: 1.1,
          grav: look.grav ?? 4,
          drag: 2.5,
        });
      }
    } else this.jetDebt = 0;

    const sl = slide !== undefined ? SLIDE[slide] : undefined;
    if (sl && sliding && near) {
      this.slideDebt += dt * sl.rate;
      while (this.slideDebt >= 1) {
        this.slideDebt -= 1;
        const at = cf.PointToWorldSpace(new Vector3((math.random() - 0.5) * this.down, -this.down * 0.9, this.down * 0.3));
        const back = cf.LookVector.mul(-6);
        bit({
          kind: sl.kind,
          color: sl.colors[math.random(1, sl.colors.size()) - 1],
          at,
          vel: back.add(new Vector3((math.random() - 0.5) * 8, 6 + math.random() * 8, (math.random() - 0.5) * 8)),
          size: sl.size * 1.4,
          life: 0.9,
          grav: sl.grav ?? 30,
          drag: 1.5,
        });
      }
    } else this.slideDebt = 0;
  }

  private makeRibbon(): Trail {
    const holder = new Instance('Folder');
    holder.Name = 'RainbowRibbon';
    const a0 = new Instance('Attachment');
    a0.Position = new Vector3(-this.down * 0.4, -this.down * 0.4, this.down * 0.45);
    a0.Parent = this.root;
    const a1 = new Instance('Attachment');
    a1.Position = new Vector3(this.down * 0.4, -this.down * 0.4, this.down * 0.45);
    a1.Parent = this.root;
    const t = new Instance('Trail');
    t.Attachment0 = a0;
    t.Attachment1 = a1;
    t.Lifetime = 0.9;
    t.LightEmission = 0.4;
    t.Color = new ColorSequence(RAINBOW.map((c, i) => new ColorSequenceKeypoint(i / (RAINBOW.size() - 1), c)));
    t.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.1), new NumberSequenceKeypoint(1, 1)]);
    t.Parent = holder;
    holder.Parent = this.root;
    holder.Destroying.Connect(() => {
      a0.Destroy();
      a1.Destroy();
    });
    return t;
  }

  destroy(): void {
    this.ribbon?.Parent?.Destroy();
  }
}

/** What a trail or knockout effect is made of, for its locker icon. */
const KO_LOOK: Record<string, [BitKind, Color3[]]> = {
  ko_feathers: ['feather', [rgb(255, 252, 244), rgb(240, 220, 190)]],
  ko_hay: ['hay', [rgb(236, 205, 120), rgb(214, 170, 80)]],
  ko_bubbles: ['bubble', [rgb(200, 235, 255), rgb(235, 210, 255)]],
  ko_confetti: ['confetti', RAINBOW],
  ko_popcorn: ['popcorn', [rgb(255, 252, 240)]],
  ko_hearts: ['heart', [rgb(255, 70, 110), rgb(255, 150, 190)]],
  ko_firework: ['sparkle', [rgb(255, 90, 120), rgb(255, 220, 90), rgb(120, 220, 255)]],
  ko_lightning: ['sparkle', [rgb(255, 240, 120), rgb(200, 230, 255)]],
  ko_coins: ['coin', [rgb(255, 205, 60), rgb(255, 225, 120)]],
  jt_rainbow: ['confetti', RAINBOW],
};
export function lookOf(id: string): [BitKind, Color3[]] | undefined {
  const l = JET[id] ?? SLIDE[id];
  if (l) return [l.kind, l.colors];
  return KO_LOOK[id];
}

// ---------------------------------------------------------------- knockout effects

/** The attacker's knockout effect, where their victim went down. */
export function knockoutFx(id: string, at: Vector3): void {
  const up = at.add(new Vector3(0, 1.5, 0));
  switch (id) {
    case 'ko_feathers':
      burst('feather', [rgb(255, 252, 244), rgb(240, 220, 190), rgb(220, 200, 170)], up, 34, 22, { grav: 3, drag: 2.5, size: 0.9, life: 2.4 });
      break;
    case 'ko_hay':
      burst('hay', [rgb(236, 205, 120), rgb(214, 170, 80)], up, 40, 30, { grav: 30, size: 0.9 });
      break;
    case 'ko_bubbles':
      burst('bubble', [rgb(200, 235, 255), rgb(235, 210, 255), rgb(210, 255, 230)], up, 24, 14, { grav: -5, drag: 2, size: 1.1, life: 2 });
      break;
    case 'ko_confetti':
      burst('confetti', RAINBOW, up, 50, 34, { grav: 14, drag: 2.5, size: 0.8, spin: 14, life: 2.2 });
      break;
    case 'ko_popcorn':
      burst('popcorn', [rgb(255, 252, 240)], up, 34, 30, { grav: 35, size: 0.9, spin: 10 });
      break;
    case 'ko_hearts':
      burst('heart', [rgb(255, 70, 110), rgb(255, 150, 190), rgb(220, 40, 80)], up, 22, 16, { grav: -4, drag: 2, size: 0.9, spin: 3, life: 2 });
      break;
    case 'ko_firework':
      // A rocket streak up, then a ring of sparkles.
      for (let i = 0; i < 8; i++) task.delay(i * 0.03, () => bit({ kind: 'spark', color: rgb(255, 220, 140), at: at.add(new Vector3(0, i * 1.2, 0)), vel: new Vector3(0, 8, 0), life: 0.3, grav: 0, size: 0.8 }));
      task.delay(0.3, () => {
        const top = at.add(new Vector3(0, 11, 0));
        burst('sparkle', [rgb(255, 90, 120), rgb(255, 220, 90), rgb(120, 220, 255)], top, 46, 30, { grav: 6, drag: 2, size: 0.9, spin: 2 });
        burst('star', [rgb(255, 240, 160)], top, 10, 18, { grav: 8, drag: 2, size: 0.7 });
      });
      break;
    case 'ko_lightning': {
      // A zig-zag bolt from the sky and a scorch of sparks.
      let p = at.add(new Vector3(0, 30, 0));
      const parts: Part[] = [];
      for (let i = 0; i < 7; i++) {
        const q = i === 6 ? at : p.add(new Vector3((math.random() - 0.5) * 5, -30 / 7, (math.random() - 0.5) * 5));
        const seg = new Instance('Part');
        seg.Anchored = true;
        seg.CanCollide = false;
        seg.CanQuery = false;
        seg.CanTouch = false;
        seg.CastShadow = false;
        seg.Material = Enum.Material.Neon;
        seg.Color = rgb(200, 230, 255);
        seg.Size = new Vector3(0.35, 0.35, q.sub(p).Magnitude);
        seg.CFrame = CFrame.lookAt(p.add(q).div(2), q);
        seg.Parent = Workspace;
        parts.push(seg);
        p = q;
      }
      task.delay(0.18, () => parts.forEach((s) => s.Destroy()));
      burst('spark', [rgb(200, 230, 255), rgb(255, 255, 255)], at, 30, 30, { grav: 40, size: 0.9 });
      break;
    }
    case 'ko_coins':
      burst('coin', [rgb(255, 205, 60), rgb(255, 225, 120)], up, 36, 32, { grav: 45, size: 1.1, spin: 14, life: 1.8 });
      burst('sparkle', [rgb(255, 250, 210)], up, 12, 14, { grav: 0, size: 0.7 });
      break;
    default:
      break;
  }
}

/** Play the attacker's chosen effect whenever an animal is knocked out (KnockedBy on the character). */
export function watchKnockouts(character: Model, root: BasePart): RBXScriptConnection {
  return character.GetAttributeChangedSignal('KnockedBy').Connect(() => {
    const by = character.GetAttribute('KnockedBy');
    if (!typeIs(by, 'number')) return;
    const attacker = playerById(by);
    const id = wearing(attacker, 'knockout');
    if (id) knockoutFx(id, root.Position);
  });
}

// ---------------------------------------------------------------- egg skins

/** Dress an Egg Launcher egg in its shooter's egg skin. */
export function skinEgg(egg: BasePart, shooter: Player | undefined): void {
  const id = wearing(shooter, 'egg');
  if (id) dressEgg(egg, id);
}

/** Dress an egg in an egg skin by id. */
export function dressEgg(egg: BasePart, id: string): void {
  if (id === 'egg_standard') return;
  const spots = (color: Color3, n: number, size: number) => {
    for (let i = 0; i < n; i++) {
      const s = new Instance('Part');
      s.CanCollide = false;
      s.CanQuery = false;
      s.CanTouch = false;
      s.CastShadow = false;
      s.Massless = true;
      s.Color = color;
      s.Material = Enum.Material.SmoothPlastic;
      const m = new Instance('SpecialMesh');
      m.MeshType = Enum.MeshType.Sphere;
      m.Parent = s;
      const r = size * (0.8 + math.random() * 0.6);
      s.Size = new Vector3(r, r, r * 0.3).mul(egg.Size.X);
      const dir = new Vector3(math.random() - 0.5, math.random() - 0.5, math.random() - 0.5).Unit;
      s.CFrame = egg.CFrame.mul(CFrame.lookAt(dir.mul(egg.Size.X * 0.47), dir.mul(2)));
      const w = new Instance('WeldConstraint');
      w.Part0 = egg;
      w.Part1 = s;
      w.Parent = s;
      s.Parent = egg;
    }
  };
  const band = (color: Color3, y: number) => {
    const s = new Instance('Part');
    s.Shape = Enum.PartType.Cylinder;
    s.CanCollide = false;
    s.CanQuery = false;
    s.CanTouch = false;
    s.CastShadow = false;
    s.Massless = true;
    s.Color = color;
    s.Material = Enum.Material.SmoothPlastic;
    s.Size = new Vector3(egg.Size.X * 0.12, egg.Size.X * (0.95 - math.abs(y) * 0.8), egg.Size.X * (0.95 - math.abs(y) * 0.8));
    s.CFrame = egg.CFrame.mul(new CFrame(0, 0, y * egg.Size.Z * 0.5)).mul(CFrame.Angles(0, math.pi / 2, 0));
    const w = new Instance('WeldConstraint');
    w.Part0 = egg;
    w.Part1 = s;
    w.Parent = s;
    s.Parent = egg;
  };
  switch (id) {
    case 'egg_brown':
      egg.Color = rgb(196, 140, 92);
      break;
    case 'egg_quail':
      egg.Color = rgb(226, 214, 190);
      spots(rgb(70, 50, 40), 16, 0.22);
      break;
    case 'egg_robin':
      egg.Color = rgb(150, 210, 220);
      spots(rgb(90, 70, 60), 10, 0.12);
      break;
    case 'egg_chocolate':
      egg.Color = rgb(110, 62, 36);
      band(rgb(232, 50, 70), 0);
      break;
    case 'egg_easter':
      egg.Color = rgb(255, 210, 230);
      band(rgb(120, 200, 255), -0.35);
      band(rgb(255, 230, 110), 0);
      band(rgb(150, 230, 150), 0.35);
      break;
    case 'egg_rotten':
      egg.Color = rgb(150, 160, 90);
      spots(rgb(90, 100, 50), 10, 0.3);
      break;
    case 'egg_dino':
      egg.Color = rgb(140, 190, 110);
      spots(rgb(70, 120, 60), 14, 0.32);
      break;
    case 'egg_marble':
      egg.Color = rgb(236, 232, 226);
      egg.Material = Enum.Material.Marble;
      break;
    case 'egg_golden':
      egg.Color = rgb(255, 200, 60);
      egg.Material = Enum.Material.Metal;
      egg.Reflectance = 0.3;
      break;
    case 'egg_galaxy':
      egg.Color = rgb(40, 30, 90);
      spots(rgb(250, 246, 255), 16, 0.12);
      for (const d of egg.GetChildren()) if (d.IsA('Part')) d.Material = Enum.Material.Neon;
      break;
  }
}
