/**
 * Building blocks for worn cosmetics (hats, face pieces, jetpacks). Each piece is designed in
 * its own units (a hat in head widths, glasses in eye spacings, a jetpack in pack heights) and
 * stored with its offset from an anchor; the wearer scales and places it every frame.
 */

export type Shape = 'block' | 'ball' | 'cyl' | 'egg' | 'wedge' | 'tube';

export interface Piece {
  part: BasePart;
  /** Offset from the anchor, in design units. */
  offset: CFrame;
  /** Size in design units. */
  size: Vector3;
}

export class Build {
  readonly pieces: Piece[] = [];
  constructor(readonly folder: Instance) {}

  /**
   * One piece. `size` is X, Y, Z in design units; cylinders ('cyl') stand upright (Y is their
   * height, X and Z their width); 'egg' is an ellipsoid; 'tube' a cylinder lying along Z.
   */
  add(shape: Shape, size: Vector3, at: CFrame, color: Color3, material: Enum.Material = Enum.Material.SmoothPlastic, transparency = 0): BasePart {
    let p: BasePart;
    if (shape === 'wedge') p = new Instance('WedgePart');
    else {
      const part = new Instance('Part');
      // Spheres and cylinders are special meshes, so they can be stretched into ovals.
      if (shape !== 'block') {
        const m = new Instance('SpecialMesh');
        m.MeshType = shape === 'ball' || shape === 'egg' ? Enum.MeshType.Sphere : Enum.MeshType.Cylinder;
        m.Parent = part;
      }
      p = part;
    }
    p.Anchored = true;
    p.CanCollide = false;
    p.CanQuery = false;
    p.CanTouch = false;
    p.CastShadow = false;
    p.Massless = true;
    p.Color = color;
    p.Material = material;
    p.Transparency = transparency;
    p.TopSurface = Enum.SurfaceType.Smooth;
    p.BottomSurface = Enum.SurfaceType.Smooth;
    p.Name = 'Cosmetic';
    // Roblox cylinders run along X: turn them to stand up (cyl) or lie along Z (tube).
    let offset = at;
    let real = size;
    if (shape === 'cyl') {
      offset = at.mul(CFrame.Angles(0, 0, math.pi / 2));
      real = new Vector3(size.Y, size.X, size.Z);
    } else if (shape === 'tube') {
      offset = at.mul(CFrame.Angles(0, math.pi / 2, 0));
      real = new Vector3(size.Z, size.Y, size.X);
    }
    p.Parent = this.folder;
    this.pieces.push({ part: p, offset, size: real });
    return p;
  }

  /** A ring of `n` short blocks: a hoop, rim or frame that is only an edge. */
  ring(at: CFrame, radius: number, n: number, thick: number, depth: number, color: Color3, material: Enum.Material = Enum.Material.SmoothPlastic, rx = 1, ry = 1): void {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * math.pi * 2;
      const b = ((i + 1) / n) * math.pi * 2;
      const p0 = new Vector3(math.cos(a) * radius * rx, math.sin(a) * radius * ry, 0);
      const p1 = new Vector3(math.cos(b) * radius * rx, math.sin(b) * radius * ry, 0);
      const mid = p0.add(p1).div(2);
      const len = p1.sub(p0).Magnitude + thick * 0.6;
      const ang = math.atan2(p1.Y - p0.Y, p1.X - p0.X);
      this.add('block', new Vector3(len, thick, depth), at.mul(new CFrame(mid)).mul(CFrame.Angles(0, 0, ang)), color, material);
    }
  }

  /** A flat ring lying in the XZ plane (a hat band seen from above), made of segments. */
  hoop(at: CFrame, radius: number, n: number, width: number, height: number, color: Color3, material: Enum.Material = Enum.Material.SmoothPlastic): void {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * math.pi * 2;
      const len = ((2 * math.pi * radius) / n) * 1.08;
      this.add('block', new Vector3(width, height, len), at.mul(new CFrame(math.cos(a) * radius, 0, math.sin(a) * radius)).mul(CFrame.Angles(0, -a, 0)), color, material);
    }
  }

  /**
   * Place every piece: anchor frame in the world, and how many studs one design unit is,
   * either the same every way or a separate scale along the anchor's X, Y and Z (each piece is
   * stretched by how much of each of its own axes lies along those).
   */
  place(anchor: CFrame, unit: number | Vector3): void {
    const s = typeIs(unit, 'number') ? new Vector3(unit, unit, unit) : unit;
    const even = s.X === s.Y && s.Y === s.Z;
    for (const p of this.pieces) {
      const r = p.offset.Rotation;
      if (even) p.part.Size = p.size.mul(s.X);
      else {
        const f = (d: Vector3) => math.abs(d.X) * s.X + math.abs(d.Y) * s.Y + math.abs(d.Z) * s.Z;
        p.part.Size = new Vector3(p.size.X * f(r.XVector), p.size.Y * f(r.YVector), p.size.Z * f(r.ZVector));
      }
      const o = p.offset.Position;
      p.part.CFrame = anchor.mul(new CFrame(o.X * s.X, o.Y * s.Y, o.Z * s.Z)).mul(r);
    }
  }

  setVisible(on: boolean): void {
    for (const p of this.pieces) p.part.LocalTransparencyModifier = on ? 0 : 1;
  }

  destroy(): void {
    for (const p of this.pieces) p.part.Destroy();
    this.pieces.clear();
  }
}

export const rgb = (r: number, g: number, b: number) => Color3.fromRGB(r, g, b);
export const M = Enum.Material;
export const at = (x: number, y: number, z: number) => new CFrame(x, y, z);
export const turn = (x: number, y: number, z: number) => CFrame.Angles(x, y, z);
