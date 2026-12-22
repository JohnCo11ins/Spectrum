import { Players } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { defaultItem, slotAttr, type Slot } from 'shared/cosmetics';
import { FACES } from './faces';
import { HATS } from './hats';
import { Build } from './kit';
import { PACKS } from './packs';
import { applyPattern } from './patterns';

/**
 * What an animal wears (plan 11.01 to 11.03 and 11.08), drawn on this client for every animal
 * and on the locker's mannequin: a hat on the head, a face piece over the eyes, a jetpack shell
 * on the back and the colourway on the skin. Each piece rides on its bone every frame.
 *
 * Fit points were measured on the rest-pose models (as the eyelids were, client/eyes.ts): mesh
 * space as fractions of the mesh's height, X the animal's right, Y up, Z back.
 */

interface Fit {
  /** Top of the head, where a hat sits, and the head's width there. */
  crown: Vector3;
  headWidth: number;
  /** Halfway between the eyes on the face, and the distance between the eyes. */
  face: Vector3;
  eyeSpan: number;
}

/**
 * The painted-on jetpack's right-hand tank (the left mirrors it), as fractions of the mesh's
 * height in mesh space: its centre, and its width, height and depth. Measured from the meshes'
 * vertices (the tank is the part of the model furthest back and out to the side).
 */
const TANK: Record<AnimalId, { at: Vector3; size: Vector3 }> = {
  Chicken: { at: new Vector3(0.265, 0.0, 0.245), size: new Vector3(0.14, 0.49, 0.14) },
  Pig: { at: new Vector3(0.285, 0.027, 0.2), size: new Vector3(0.16, 0.535, 0.16) },
  Cow: { at: new Vector3(0.24, 0.16, 0.21), size: new Vector3(0.17, 0.54, 0.17) },
  Violet: { at: new Vector3(0.0358, 0.1658, 0.05), size: new Vector3(0.05, 0.175, 0.05) },
  Flint: { at: new Vector3(0.0407, 0.168, 0.0876), size: new Vector3(0.069, 0.17, 0.069) },
  Celeste: { at: new Vector3(0.0358, 0.1658, 0.05), size: new Vector3(0.05, 0.175, 0.05) },
};

const FIT: Record<AnimalId, Fit> = {
  Chicken: {
    crown: new Vector3(0, 2.12, -0.6).div(5.4),
    headWidth: 1.6 / 5.4,
    face: new Vector3(0, 1.21, -1.3).div(5.4),
    eyeSpan: 0.952 / 5.4,
  },
  Pig: {
    crown: new Vector3(0, 2.45, -0.55).div(6),
    headWidth: 2.0 / 6,
    face: new Vector3(0, 1.83, -1.32).div(6),
    eyeSpan: 1.168 / 6,
  },
  Cow: {
    crown: new Vector3(0, 2.92, -0.45).div(6.8),
    headWidth: 1.55 / 6.8,
    face: new Vector3(0, 2.38, -1.17).div(6.8),
    eyeSpan: 0.794 / 6.8,
  },
  // Measured on art/violet (1.9 m tall in Blender).
  Violet: {
    crown: new Vector3(0, 0.4474, -0.01),
    headWidth: 0.19 / 1.9,
    face: new Vector3(0, 0.3895, -0.0868),
    eyeSpan: 0.088 / 1.9,
  },
  // Measured on art/rival (1.916 m tall with his hair).
  Flint: {
    crown: new Vector3(-0.008, 0.468, -0.03),
    headWidth: 0.1,
    face: new Vector3(-0.008, 0.415, -0.092),
    eyeSpan: 0.085 / 1.916,
  },
  // Violet's, while she has Violet's body.
  Celeste: {
    crown: new Vector3(0, 0.4474, -0.01),
    headWidth: 0.19 / 1.9,
    face: new Vector3(0, 0.3895, -0.0868),
    eyeSpan: 0.088 / 1.9,
  },
};


class Worn {
  constructor(
    readonly build: Build,
    readonly rel: CFrame,
    readonly bone: Bone,
    readonly unit: number | Vector3,
  ) {}
  step(): void {
    this.build.place(this.bone.TransformedWorldCFrame.mul(this.rel), this.unit);
  }
}

export class Wear {
  private readonly folder: Folder;
  private readonly worn = new Map<string, Worn>();
  private readonly ids = new Map<Slot, string>();
  private readonly head?: Bone;
  private readonly spine?: Bone;
  private readonly size: number;
  private readonly shape: Vector3;
  private readonly fit: Fit;
  private check = 0;

  constructor(
    private readonly mesh: MeshPart,
    private readonly animal: AnimalId,
    /** What the wearer has in a slot (undefined for the default). */
    private readonly source: (slot: Slot) => string | undefined,
    /** Your own animal: its colourway is always painted, whatever the budget (patterns.ts). */
    private readonly own = true,
  ) {
    this.folder = new Instance('Folder');
    this.folder.Name = 'Cosmetics';
    this.folder.Parent = mesh.Parent;
    const head = mesh.FindFirstChild('Head', true);
    if (head?.IsA('Bone')) this.head = head;
    const spine = mesh.FindFirstChild('Spine', true);
    if (spine?.IsA('Bone')) this.spine = spine;
    this.size = mesh.Size.Y;
    const stretch = mesh.GetAttribute('Shape');
    this.shape = typeIs(stretch, 'Vector3') ? stretch : Vector3.one;
    this.fit = FIT[animal];
    this.refresh();
  }

  /** For a player's animal: read what they wear from their attributes. */
  static forPlayer(mesh: MeshPart, animal: AnimalId, owner: Player | undefined): Wear {
    return new Wear(
      mesh,
      animal,
      (slot) => {
        const v = owner?.GetAttribute(slotAttr(slot));
        return typeIs(v, 'string') ? v : undefined;
      },
      owner === undefined || owner === Players.LocalPlayer,
    );
  }

  /** Mesh-space point (fraction of height) to a frame relative to a bone's rest pose. */
  private anchor(point: Vector3, bone: Bone): CFrame {
    const spot = point.mul(this.size).mul(this.shape);
    return bone.WorldCFrame.ToObjectSpace(this.mesh.CFrame.mul(new CFrame(spot)));
  }

  private takeOff(slot: Slot): void {
    for (const [key, w] of this.worn)
      if (key === slot || key.sub(1, slot.size() + 1) === `${slot}:`) {
        w.build.destroy();
        this.worn.delete(key);
      }
  }

  private wear(slot: Slot, id: string): void {
    this.takeOff(slot);
    const f = this.fit;
    if (slot === 'jetpack') {
      const skin = PACKS[id];
      if (!skin || !this.spine) return;
      // Covers over each painted tank, and a piece across the gap between them.
      const t = TANK[this.animal];
      const k = this.size;
      const tank = new Vector3(t.size.X * this.shape.X, t.size.Y, t.size.Z).mul(k);
      for (const side of [1, -1]) {
        const b = new Build(this.folder);
        skin.tank(b, side);
        const point = new Vector3(t.at.X * side * this.shape.X, t.at.Y, t.at.Z).div(this.shape);
        this.put(`${slot}:${side}`, new Worn(b, this.anchor(point, this.spine), this.spine, tank));
      }
      if (skin.centre) {
        const b = new Build(this.folder);
        skin.centre(b);
        const gap = new Vector3((t.at.X * 2 - t.size.X) * this.shape.X * k, tank.Y * 0.9, tank.Z * 1.1);
        this.put(`${slot}:c`, new Worn(b, this.anchor(new Vector3(0, t.at.Y, t.at.Z).div(this.shape), this.spine), this.spine, gap));
      }
      return;
    }
    const fn = slot === 'hat' ? HATS[id] : slot === 'face' ? FACES[id] : undefined;
    const bone = this.head;
    if (!fn || !bone) return;
    const b = new Build(this.folder);
    fn(b);
    if (b.pieces.size() === 0) return;
    const point = slot === 'hat' ? f.crown : f.face;
    const unit = (slot === 'hat' ? f.headWidth : f.eyeSpan) * this.shape.X * this.size;
    this.put(slot, new Worn(b, this.anchor(point, bone), bone, unit));
  }

  /** Re-dress anything that changed. */
  refresh(): void {
    for (const slot of ['hat', 'face', 'jetpack', 'pattern'] as const) {
      const id = this.source(slot) ?? defaultItem(slot);
      if (this.ids.get(slot) === id) continue;
      this.ids.set(slot, id);
      if (slot === 'pattern') applyPattern(this.mesh, this.animal, id, this.own);
      else this.wear(slot, id);
    }
  }

  private visible = true;

  private put(key: string, w: Worn): void {
    this.worn.set(key, w);
    if (!this.visible) w.build.setVisible(false);
  }

  /** Hide everything worn (far-away animals, 12.03); hidden items aren't moved either. */
  setVisible(on: boolean): void {
    if (on === this.visible) return;
    this.visible = on;
    for (const [, w] of this.worn) w.build.setVisible(on);
  }

  step(dt: number): void {
    this.check -= dt;
    if (this.check <= 0) {
      this.check = 0.5;
      this.refresh();
    }
    if (this.visible) for (const [, w] of this.worn) w.step();
  }

  destroy(): void {
    for (const [, w] of this.worn) w.build.destroy();
    this.folder.Destroy();
  }
}
