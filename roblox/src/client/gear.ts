import { Debris, Workspace } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { CELESTE_BODY } from 'shared/celesteArt';

/**
 * Team gear drawn on this client for every animal, following the animated body each frame: a
 * pennant flying from the jetpack in their side's colour as you see it, yours or the enemy's. Also the hay puff an animal drops out of when it spawns.
 */

/** Distance from the spine bone back to the jetpack, in studs. */
const BACK: Record<AnimalId, number> = { Chicken: 2, Pig: 2.1, Cow: 2.2, Violet: 0.75, Flint: 1, Celeste: CELESTE_BODY ? 0.7 : 0.75 };
/** A shorter pole and a smaller pennant: from behind, a big one covered a teammate's head (playtest #81). */
const POLE = 2;

/** An anchored, non-colliding display part. */
export function piece(size: Vector3, color: Color3, material: Enum.Material, parent: Instance): Part {
  const p = new Instance('Part');
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  p.Size = size;
  p.Color = color;
  p.Material = material;
  p.Parent = parent;
  return p;
}

export class Gear {
  private readonly folder: Folder;
  private readonly pole?: Part;
  private readonly flag?: Part;
  private readonly back: number;
  private readonly spine?: Bone;
  private t = math.random() * 10;

  constructor(
    private readonly mesh: BasePart,
    animal: AnimalId,
    color: Color3 | undefined,
    own = false,
  ) {
    this.back = BACK[animal];
    const spine = mesh.FindFirstChild('Spine', true);
    if (spine && spine.IsA('Bone')) this.spine = spine;
    this.folder = new Instance('Folder');
    this.folder.Name = 'TeamGear';
    if (color) {
      this.pole = piece(new Vector3(0.12, POLE, 0.12), Color3.fromRGB(70, 70, 75), Enum.Material.Metal, this.folder);
      this.flag = piece(new Vector3(0.06, 0.6, 0.9), color, Enum.Material.Fabric, this.folder);
      // Your own pennant sits right beside the crosshair from behind: show it faintly
      // (QA, Dec 2026). Others see it in full.
      if (own) {
        this.pole.Transparency = 0.75;
        this.flag.Transparency = 0.75;
      }
    }
    this.folder.Parent = mesh.Parent;
  }

  /** The pennant in another colour: the player changed their colours, or whose side this is. */
  setColor(color: Color3): void {
    if (this.flag) this.flag.Color = color;
  }

  step(dt: number, speed: number): void {
    if (!this.spine) return;
    this.t += dt * (4 + math.min(speed, 60) / 8);
    const body = this.mesh.CFrame.Rotation;
    const at = new CFrame(this.spine.WorldPosition).mul(body);
    if (!this.pole || !this.flag) return;
    const pole = at.mul(new CFrame(0.9, 0.9 + POLE / 2, this.back));
    this.pole.CFrame = pole;
    // The pennant streams back harder the faster the animal goes.
    const stream = math.clamp(speed / 50, 0, 1);
    this.flag.CFrame = pole
      .mul(new CFrame(0, POLE / 2 - 0.32, 0))
      .mul(CFrame.Angles(0, math.sin(this.t) * (0.35 - stream * 0.2), 0))
      .mul(new CFrame(0, 0, 0.45));
  }

  destroy(): void {
    this.folder.Destroy();
  }
}

/** A puff of straw where an animal lands on spawning. */
export function hayPuff(at: Vector3): void {
  const holder = new Instance('Part');
  holder.Anchored = true;
  holder.CanCollide = false;
  holder.CanQuery = false;
  holder.Transparency = 1;
  holder.Size = Vector3.one;
  holder.Position = at;
  holder.Parent = Workspace;

  const dust = new Instance('ParticleEmitter');
  dust.Texture = 'rbxassetid://89840777116820'; // painted dust (11)
  dust.Color = new ColorSequence(Color3.fromRGB(235, 205, 130), Color3.fromRGB(200, 170, 110));
  dust.Size = new NumberSequence([new NumberSequenceKeypoint(0, 1.5), new NumberSequenceKeypoint(1, 4)]);
  dust.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.2), new NumberSequenceKeypoint(1, 1)]);
  dust.Lifetime = new NumberRange(0.5, 0.9);
  dust.Speed = new NumberRange(6, 12);
  dust.SpreadAngle = new Vector2(180, 30);
  dust.Drag = 4;
  dust.Enabled = false;
  dust.Parent = holder;
  dust.Emit(18);

  const straw = new Instance('ParticleEmitter');
  straw.Texture = 'rbxasset://textures/particles/sparkles_main.dds';
  straw.Color = new ColorSequence(Color3.fromRGB(250, 220, 100));
  straw.Size = new NumberSequence(0.35);
  straw.Lifetime = new NumberRange(0.6, 1.1);
  straw.Speed = new NumberRange(10, 20);
  straw.SpreadAngle = new Vector2(60, 60);
  straw.Acceleration = new Vector3(0, -40, 0);
  straw.RotSpeed = new NumberRange(-300, 300);
  straw.Enabled = false;
  straw.Parent = holder;
  straw.Emit(24);

  Debris.AddItem(holder, 2);
}
