import { ReplicatedStorage, RunService } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { AnimalRig, Move } from 'shared/rig';

/**
 * A live 3D preview of an animal for the picker: the animal stands on a slowly turning
 * turntable, breathing and fidgeting with the same rig as in the game, lit from the front.
 */
/** On screen: every GUI ancestor is visible. */
function shown(gui: GuiObject): boolean {
  let node: Instance | undefined = gui;
  while (node) {
    if (node.IsA('GuiObject') && !node.Visible) return false;
    if (node.IsA('LayerCollector')) return node.Enabled;
    node = node.Parent;
  }
  return false;
}

export function turntable(parent: GuiObject, animal: AnimalId): void {
  const view = new Instance('ViewportFrame');
  view.Name = 'Turntable';
  view.Size = UDim2.fromScale(1, 1);
  view.BackgroundTransparency = 1;
  view.Ambient = Color3.fromRGB(150, 140, 130);
  view.LightColor = Color3.fromRGB(255, 245, 230);
  view.LightDirection = new Vector3(-0.5, -0.8, -1);
  view.Parent = parent;

  task.spawn(() => {
    const bodies = ReplicatedStorage.WaitForChild('AnimalBodies', 30);
    const template = bodies?.WaitForChild(animal, 30);
    if (!template || !template.IsA('Model') || !view.Parent) return;
    // Bones only bend inside a WorldModel.
    const world = new Instance('WorldModel');
    world.Parent = view;
    // The body can arrive before its mesh has replicated; wait for it.
    const part = template.WaitForChild('AnimalPart', 30);
    if (!part || !part.IsA('BasePart') || !view.Parent) return;
    const body = template.Clone();
    const mesh = body.FindFirstChild('AnimalPart') as BasePart;
    body.PrimaryPart = mesh;
    mesh.Anchored = true;
    body.PivotTo(new CFrame());
    body.Parent = world;
    const cam = new Instance('Camera');
    cam.FieldOfView = 30;
    const h = mesh.Size.Y;
    cam.CFrame = CFrame.lookAt(new Vector3(0, h * 0.15, -h * 2.6), new Vector3(0, -h * 0.05, 0));
    cam.Parent = view;
    view.CurrentCamera = cam;

    const rig = new AnimalRig(animal, mesh, new CFrame(), 0);
    let spin = 0; // facing the camera
    const conn = RunService.RenderStepped.Connect((dt) => {
      if (!view.Parent) {
        conn.Disconnect();
        return;
      }
      if (!shown(view)) return;
      spin += dt * 0.6;
      rig.step({
        dt,
        velocity: Vector3.zero,
        move: Move.Walk,
        grounded: true,
        aimYaw: 0,
        aimPitch: 0,
        rootYaw: 0,
        dead: false,
      });
      mesh.CFrame = CFrame.Angles(0, spin, 0).mul(rig.body);
    });
  });
}
