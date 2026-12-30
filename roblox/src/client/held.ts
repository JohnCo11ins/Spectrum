import { Players, ReplicatedStorage } from '@rbxts/services';
import type { AnimalRig, HeldWeapon } from 'shared/rig';
import { WEAPON_ART, WEAPON_HOLD, WEAPON_SKINS, holdOf, WEAPON_TINT, type WeaponId, type WeaponSkinId } from 'shared/weapons';
import { playerFromCharacter } from 'shared/roster';
import { KEEPSAKE_ATTR, keepsakesOn } from 'shared/arsenal';

/** The painted twinkle from the effects set (client/weaponfx.ts TEX.glint). */
const GLINT = 'rbxassetid://107452601866554';

/**
 * The weapon an animal carries, drawn on this client from the painted models in
 * ReplicatedStorage.Weapons (filled in by the server at start, see server/game/weaponArt.ts).
 * The rig works out where the weapon sits and bends the arms to hold it; this places the model
 * there each frame. It lives inside the character, so first person hides it with the body.
 */
export class HeldProp {
  private part?: MeshPart;
  private id?: WeaponId;

  private skin?: string;
  private away = false;
  /** How far the Thresher's barrels have spun up, 0 to 1 (AAA audit 6.13). */
  spin = 0;
  /** Turned about its own middle, radians (looking it over). */
  turn = 0;
  private disc?: Part;
  private bolt?: [Part, Part];
  private realBolt?: MeshPart;
  private string?: [Part, Part];
  private pieces?: { frame: MeshPart; barrel: MeshPart; fresh: MeshPart; spent: MeshPart };
  /** Where the hands go, in the drawn weapon's own space (the first-person hands sit on these). */
  points?: { grip: Vector3; support: Vector3 };
  /** The weapon as it is drawn now. */
  where(): CFrame | undefined {
    return this.part?.CFrame;
  }
  private charm?: { egg: Part; cord: Part; swing: Vector3; last?: Vector3 };
  private kept = '';
  /** Each weapon's model once made, kept out of the world while the other is in hand. */
  private readonly parked = new Map<WeaponId, MeshPart>();

  constructor(
    private readonly character: Model,
    private readonly rig: AnimalRig,
    /** Whose skin to wear; found from the character when not given. */
    private readonly owner?: Player,
    /** Which skin to show instead of the owner's (trying one on in the Locker). */
    private readonly skinNow?: () => string | undefined,
  ) {}

  /** Tint the model with the owner's chosen skin (their Cos_weaponSkin attribute), if it changed. */
  private applySkin(force = false): void {
    const owner = this.owner ?? playerFromCharacter(this.character);
    const want = this.skinNow ? this.skinNow() : owner?.GetAttribute('Cos_weaponSkin');
    const id = typeIs(want, 'string') && WEAPON_SKINS[want as WeaponSkinId] ? want : 'ws_classic';
    if (!this.part || (!force && id === this.skin)) return;
    this.skin = id;
    const skin = WEAPON_SKINS[id as WeaponSkinId];
    const [r, g, b] = skin.tint;
    // A weapon borrowing another's model wears its own tint under the skin.
    const [tr, tg, tb] = (this.id && WEAPON_TINT[this.id]) || [255, 255, 255];
    let c = Color3.fromRGB((r * tr) / 255, (g * tg) / 255, (b * tb) / 255);
    // A dark skin multiplied over the paint turned the weapon to mud (combat audit 9.13): lift the
    // darkest ones so the painted detail still reads.
    const lum = 0.3 * c.R + 0.59 * c.G + 0.11 * c.B;
    if (lum < 0.4) c = c.Lerp(new Color3(1, 1, 1), (0.4 - lum) * 0.7);
    for (const d of this.part.GetDescendants()) if (d.IsA('SurfaceAppearance')) d.Color = c;
    // The fancier skins catch the light: a glint that runs along the barrel now and then.
    this.part.FindFirstChild('SkinGlint')?.Destroy();
    // A painted twinkle catching the light here and there along the weapon, now and then, in
    // place of Roblox's old Sparkles (combat audit 9.11).
    if (skin.shine) {
      const glint = new Instance('ParticleEmitter');
      glint.Name = 'SkinGlint';
      glint.Texture = GLINT;
      glint.Color = new ColorSequence(c.Lerp(new Color3(1, 1, 1), 0.6));
      glint.LightEmission = 1;
      glint.Size = new NumberSequence([new NumberSequenceKeypoint(0, 0), new NumberSequenceKeypoint(0.4, this.part.Size.Z * 0.09), new NumberSequenceKeypoint(1, 0)]);
      glint.Lifetime = new NumberRange(0.3, 0.4);
      glint.Rate = 1.2;
      glint.Speed = new NumberRange(0);
      glint.Rotation = new NumberRange(0, 90);
      glint.RotSpeed = new NumberRange(-90, 90);
      glint.Shape = Enum.ParticleEmitterShape.Box;
      glint.ShapeStyle = Enum.ParticleEmitterShapeStyle.Surface;
      glint.LockedToPart = true;
      glint.Parent = this.part;
    }
  }

  /** Switch to this weapon (or none). Waits quietly if the models aren't ready yet. */
  set(id: WeaponId | undefined): void {
    if (id === this.id && (this.part || !id)) return;
    this.id = id;
    // Kept rather than destroyed: switching back takes the same model up again instead of
    // cloning and repainting it, which could hitch (combat audit 9.16).
    if (this.part) {
      for (const x of this.part.GetChildren()) if (x.Name === 'WeaponExtra') x.Destroy();
      this.part.Parent = undefined;
    }
    this.part = undefined;
    this.disc = undefined;
    this.bolt = undefined;
    this.realBolt = undefined;
    this.string = undefined;
    this.pieces = undefined;
    this.charm = undefined;
    this.kept = '';
    if (!id) {
      this.rig.setWeapon(undefined);
      return;
    }
    const art = WEAPON_ART[id];
    const hold = holdOf(id);
    const folder = ReplicatedStorage.FindFirstChild('Weapons');
    const template = folder?.FindFirstChild(art);
    if (!hold || !folder || folder.GetAttribute('Ready') !== true || !template || !template.IsA('MeshPart')) {
      this.rig.setWeapon(undefined);
      return;
    }
    const k = (this.rig.armReach * hold.length * this.rig.propScale) / template.Size.Z;
    const kept = this.parked.get(id);
    const part = kept ?? template.Clone();
    this.parked.set(id, part);
    part.Name = 'HeldWeapon';
    part.Size = template.Size.mul(k);
    part.Anchored = true;
    part.CanCollide = false;
    part.CanQuery = false;
    part.CanTouch = false;
    part.Massless = true;
    part.Parent = this.character;
    this.part = part;
    this.away = false;
    this.applySkin(true);
    const [gx, gy, gz] = hold.grip;
    const [sx, sy, sz] = hold.support;
    const held: HeldWeapon = {
      style: hold.style,
      grip: new Vector3(gx, gy, gz).mul(k),
      support: new Vector3(sx, sy, sz).mul(k),
      length: part.Size.Z,
      nock: hold.nock ? new Vector3(...hold.nock).mul(k) : undefined,
      slack: hold.string ? new Vector3(...hold.string.slack).mul(k) : undefined,
      hinge: hold.hinge ? { pin: new Vector3(...hold.hinge.pin).mul(k), seat: new Vector3(...hold.hinge.seat).mul(k) } : undefined,
    };
    this.points = { grip: held.grip, support: held.support };
    this.rig.setWeapon(held);
  }

  /** Place the model where the rig put it. `body` is the mesh's world CFrame. */
  step(body: CFrame): void {
    if (this.id && !this.part) this.set(this.id); // the models arrived since
    const at = this.rig.weapon;
    if (!this.part || !at) return;
    this.part.CFrame = this.turn === 0 ? body.mul(at) : body.mul(at).mul(CFrame.Angles(0, this.turn, 0));
    this.stepDisc();
    this.stepBolt(body);
    this.stepString();
    this.stepHinge(body);
    this.stepCharm();
    // Put away while its owner dances.
    if (this.rig.stowed !== this.away) {
      this.away = this.rig.stowed;
      this.part.Transparency = this.away ? 1 : 0;
      if (this.charm) this.charm.egg.Transparency = this.charm.cord.Transparency = this.away ? 1 : 0;
      const glint = this.part.FindFirstChild('SkinGlint');
      if (glint && glint.IsA('ParticleEmitter')) glint.Enabled = !this.away;
    }
    this.applySkin();
  }

  private extra(shape: Enum.PartType, size: Vector3, color: Color3, material: Enum.Material): Part {
    const p = new Instance('Part');
    p.Name = 'WeaponExtra';
    p.Shape = shape;
    p.Size = size;
    p.Color = color;
    p.Material = material;
    p.Anchored = true;
    p.CanCollide = false;
    p.CanQuery = false;
    p.CanTouch = false;
    p.CastShadow = false;
    p.Parent = this.part;
    return p;
  }

  /** Celeste's bolt, in her hand or in the groove: a glowing shaft with a gold tip, until it has a model of its own. */
  private stepBolt(body: CFrame): void {
    const at = this.rig.bolt;
    const size = this.id && holdOf(this.id)?.string?.bolt;
    if (size) {
      const made = ReplicatedStorage.FindFirstChild('Weapons')?.FindFirstChild('StarBolt');
      if (at && !this.realBolt && made && made.IsA('MeshPart')) {
        const b = made.Clone();
        b.Name = 'WeaponExtra';
        b.Size = made.Size.mul((this.part!.Size.Z * size) / made.Size.Z);
        b.Parent = this.part;
        this.realBolt = b;
        this.applySkin(true);
      }
      if (this.realBolt) {
        this.realBolt.Transparency = at && !this.away ? 0 : 1;
        if (at) this.realBolt.CFrame = body.mul(at).mul(new CFrame(0, 0, this.realBolt.Size.Z / 2));
        return;
      }
    }
    const L = this.part!.Size.Z * 0.42;
    if (at && !this.bolt) {
      this.bolt = [
        this.extra(Enum.PartType.Cylinder, new Vector3(L * 0.8, L * 0.11, L * 0.11), Color3.fromRGB(150, 220, 255), Enum.Material.Neon),
        this.extra(Enum.PartType.Cylinder, new Vector3(L * 0.2, L * 0.15, L * 0.15), Color3.fromRGB(240, 190, 80), Enum.Material.Metal),
      ];
    }
    if (!this.bolt) return;
    const [shaft, tip] = this.bolt;
    shaft.Transparency = tip.Transparency = at && !this.away ? 0 : 1;
    if (!at) return;
    const w = body.mul(at);
    const lie = CFrame.Angles(0, math.pi / 2, 0);
    shaft.CFrame = w.mul(new CFrame(0, 0, L * 0.4)).mul(lie);
    tip.CFrame = w.mul(new CFrame(0, 0, L * 0.9)).mul(lie);
  }

  /** The crossbow's string: from the end of each limb to its middle, wherever that has got to. */
  private stepString(): void {
    const part = this.part!;
    const mid = this.rig.string;
    const spec = this.id && holdOf(this.id)?.string;
    if (!spec || !mid) return;
    const L = part.Size.Z;
    if (!this.string) {
      const make = () => this.extra(Enum.PartType.Cylinder, new Vector3(L * 0.4, L * 0.009, L * 0.009), Color3.fromRGB(238, 226, 205), Enum.Material.Fabric);
      this.string = [make(), make()];
    }
    const [x, y, z] = spec.tip;
    const to = part.CFrame.mul(mid);
    this.string.forEach((s, i) => {
      const from = part.CFrame.mul(new Vector3(i === 0 ? x : -x, y, z).mul(L));
      s.Transparency = this.away ? 1 : 0;
      s.Size = new Vector3(from.sub(to).Magnitude, s.Size.Y, s.Size.Z);
      s.CFrame = CFrame.lookAt(from.Lerp(to, 0.5), to).mul(CFrame.Angles(0, math.pi / 2, 0));
    });
  }

  /** The flare pistol broken open: the whole model gives way to its frame, its barrel on the hinge, and the flares. */
  private stepHinge(body: CFrame): void {
    const part = this.part!;
    const hinge = this.id && holdOf(this.id)?.hinge;
    const at = this.rig.broken;
    if (!hinge || (!at && !this.pieces)) return;
    if (!this.pieces) {
      const folder = ReplicatedStorage.FindFirstChild('Weapons')!;
      const whole = folder.FindFirstChild(WEAPON_ART[this.id!]) as MeshPart | undefined;
      const make = (name: string) => {
        const t = folder.FindFirstChild(name);
        if (!whole || !t || !t.IsA('MeshPart')) return undefined;
        const p = t.Clone();
        p.Name = 'WeaponExtra';
        p.Size = t.Size.mul(part.Size.Z / whole.Size.Z);
        p.Parent = part;
        return p;
      };
      const [frame, barrel, fresh, spent] = [make('FlareFrame'), make('FlareBarrel'), make('FlareShell'), make('FlareShell')];
      if (!frame || !barrel || !fresh || !spent) return;
      this.pieces = { frame, barrel, fresh, spent };
      this.applySkin(true);
    }
    const { frame, barrel, fresh, spent } = this.pieces;
    const shown = at !== undefined && !this.away;
    part.Transparency = shown || this.away ? 1 : 0;
    frame.Transparency = barrel.Transparency = shown ? 0 : 1;
    fresh.Transparency = shown && at.fresh ? 0 : 1;
    spent.Transparency = shown && at.spent ? 0 : 1;
    if (!at) return;
    const L = part.Size.Z;
    const pin = new Vector3(...hinge.pin);
    frame.CFrame = part.CFrame.mul(new CFrame(new Vector3(...hinge.frame).mul(L)));
    barrel.CFrame = part.CFrame.mul(new CFrame(pin.mul(L))).mul(CFrame.Angles(at.open, 0, 0)).mul(new CFrame(new Vector3(...hinge.barrel).sub(pin).mul(L)));
    if (at.fresh) fresh.CFrame = body.mul(at.fresh);
    if (at.spent) spent.CFrame = body.mul(at.spent);
  }

  /** Spinning barrels smear into a disc across the muzzle. One plain part, so it costs the same on any graphics level. */
  private stepDisc(): void {
    const part = this.part!;
    if (this.id !== 'Thresher' || (this.spin < 0.08 && !this.disc)) return;
    const L = part.Size.Z;
    if (!this.disc) this.disc = this.extra(Enum.PartType.Cylinder, new Vector3(L * 0.03, L * 0.2, L * 0.2), Color3.fromRGB(196, 190, 180), Enum.Material.SmoothPlastic);
    const [mx, my, mz] = WEAPON_HOLD[WEAPON_ART.Thresher]!.muzzle;
    this.disc.Transparency = this.away ? 1 : 1 - 0.5 * math.clamp((this.spin - 0.08) / 0.7, 0, 1) * (0.85 + 0.15 * math.sin(os.clock() * 50));
    this.disc.CFrame = part.CFrame.mul(new CFrame(mx * L, my * L, (mz - 0.02) * L)).mul(CFrame.Angles(0, math.pi / 2, 0));
  }

  /** The first keepsake (6.15): a little golden egg on a cord under the barrel, swinging as you move. */
  private stepCharm(): void {
    const part = this.part!;
    const owner = this.owner ?? playerFromCharacter(this.character);
    const raw = owner?.GetAttribute(KEEPSAKE_ATTR);
    const key = typeIs(raw, 'string') ? raw : '';
    if (key !== this.kept) {
      this.kept = key;
      const earned = this.id !== undefined && keepsakesOn(key, this.id) > 0;
      if (earned && !this.charm) {
        const s = part.Size.Z;
        const egg = this.extra(Enum.PartType.Ball, Vector3.one.mul(s * 0.1), Color3.fromRGB(255, 200, 60), Enum.Material.Metal);
        const cord = this.extra(Enum.PartType.Block, new Vector3(s * 0.014, s * 0.08, s * 0.014), Color3.fromRGB(120, 60, 40), Enum.Material.Fabric);
        this.charm = { egg, cord, swing: new Vector3(0, -1, 0) };
      }
    }
    const c = this.charm;
    if (!c || !this.id) return;
    const s = part.Size.Z;
    const [x, y, z] = holdOf(this.id)!.support;
    const top = part.CFrame.mul(new Vector3(x * s, (y + 0.01) * s, (z + 0.12) * s));
    // Hangs straight down, lagging behind when the weapon moves.
    const drift = c.last ? c.last.sub(top).div(s) : Vector3.zero;
    c.last = top;
    const pull = new Vector3(0, -1, 0).add(drift.Magnitude > 0 ? drift.Unit.mul(math.min(0.9, drift.Magnitude * 5)) : Vector3.zero);
    c.swing = c.swing.Lerp(pull, 0.12);
    const down = c.swing.Unit;
    c.cord.CFrame = CFrame.lookAt(top.add(down.mul(s * 0.04)), top).mul(CFrame.Angles(math.pi / 2, 0, 0));
    c.egg.CFrame = new CFrame(top.add(down.mul(s * 0.115)));
  }

  destroy(): void {
    this.part?.Destroy();
    this.part = undefined;
    for (const [, p] of this.parked) p.Destroy();
    this.parked.clear();
  }
}
