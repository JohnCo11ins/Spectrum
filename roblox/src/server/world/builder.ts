/**
 * Shared bits for building props from parts: the palette and a Builder that places parts in a
 * prop's local frame (origin on the ground, facing -Z), scaled by the plan.
 */
export const C = {
  barnRed: Color3.fromRGB(168, 44, 36),
  trim: Color3.fromRGB(240, 236, 226),
  roof: Color3.fromRGB(70, 62, 58),
  wood: Color3.fromRGB(140, 100, 64),
  darkWood: Color3.fromRGB(96, 66, 42),
  hay: Color3.fromRGB(226, 186, 92),
  metal: Color3.fromRGB(190, 196, 200),
  leaf: Color3.fromRGB(78, 128, 52),
  leaf2: Color3.fromRGB(102, 150, 60),
  apple: Color3.fromRGB(200, 40, 40),
  tractor: Color3.fromRGB(50, 140, 60),
  tyre: Color3.fromRGB(30, 30, 30),
  gold: Color3.fromRGB(255, 200, 40),
};

export class Builder {
  /**
   * While true, parts are marked "Shell": the outside that a ready-made model from
   * ReplicatedStorage.Props replaces (dress.ts). They stay for collisions and shots, hidden.
   */
  shell = false;
  constructor(
    readonly model: Model,
    readonly origin: CFrame,
    readonly s: number,
  ) {}

  part(
    size: Vector3,
    offset: CFrame,
    color: Color3,
    material: Enum.Material = Enum.Material.SmoothPlastic,
    kind: 'Block' | 'Wedge' | 'Cylinder' | 'Ball' = 'Block',
  ): BasePart {
    let p: BasePart;
    if (kind === 'Wedge') p = new Instance('WedgePart');
    else {
      const b = new Instance('Part');
      b.Shape =
        kind === 'Cylinder'
          ? Enum.PartType.Cylinder
          : kind === 'Ball'
            ? Enum.PartType.Ball
            : Enum.PartType.Block;
      p = b;
    }
    p.Anchored = true;
    p.Size = size.mul(this.s);
    // Ball parts are always perfectly round (Roblox sizes them by their smallest side), so an
    // oval one (a tree crown, a dome, a snow cap) keeps that round ball for collisions and wears
    // a sphere mesh stretched to the size asked for.
    if (kind === 'Ball' && (size.X !== size.Y || size.Y !== size.Z)) {
      const r = math.min(size.X, size.Y, size.Z);
      p.Size = Vector3.one.mul(r * this.s);
      const mesh = new Instance('SpecialMesh');
      mesh.MeshType = Enum.MeshType.Sphere;
      mesh.Scale = size.div(r);
      mesh.Parent = p;
    }
    const scaled = new CFrame(offset.Position.mul(this.s)).mul(offset.Rotation);
    p.CFrame = this.origin.mul(scaled);
    p.Color = color;
    p.Material = material;
    p.TopSurface = Enum.SurfaceType.Smooth;
    p.BottomSurface = Enum.SurfaceType.Smooth;
    if (this.shell) p.SetAttribute('Shell', true);
    p.Parent = this.model;
    return p;
  }
}

export const UP = CFrame.Angles(0, 0, math.pi / 2); // cylinders run along X; this stands them up

/**
 * Shape `p` as a ball of `size`: Ball parts are always perfectly round, so an oval one keeps a
 * round ball (its smallest side) for collisions and wears a sphere mesh stretched to `size`.
 */
export function ovalBall(p: Part, size: Vector3): void {
  p.Shape = Enum.PartType.Ball;
  const r = math.min(size.X, size.Y, size.Z);
  p.Size = Vector3.one.mul(r);
  if (size.X === size.Y && size.Y === size.Z) return;
  const mesh = new Instance('SpecialMesh');
  mesh.MeshType = Enum.MeshType.Sphere;
  mesh.Scale = size.div(r);
  mesh.Parent = p;
}
