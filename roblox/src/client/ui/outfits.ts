import { ReplicatedStorage } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { ANIMALS } from 'shared/animals';
import { OUTFITS, type ProfileView } from 'shared/cosmetics';
import { remote } from 'shared/net';
import { AnimalRig, Move } from 'shared/rig';
import { OUTFIT_NAMES, readOutfit, type Outfit } from 'shared/wardrobe';
import { Wear } from '../cosmetics/wear';
import { play } from '../sound';
import { drawIcon } from './draw';
import { HERO_BACKDROP } from './icons';
import { confirm, toast, tooltip } from './kit';
import { C, TYPE, body, button, corner, make, stroke, title, phoneMenus } from './style';

/** Ten saved outfits, each with a picture of the hero in it and a name to pick (AAA audit 9.6). */

/** A still picture of a hero wearing an outfit. */
function picture(parent: Frame, hero: AnimalId, o: Outfit): void {
  const vp = make('ViewportFrame', {
    BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), Ambient: Color3.fromRGB(200, 190, 180), LightColor: Color3.fromRGB(255, 244, 225),
    LightDirection: new Vector3(-0.3, -0.6, -1), ZIndex: parent.ZIndex + 1,
  }, parent);
  const src = ReplicatedStorage.FindFirstChild('AnimalBodies')?.FindFirstChild(hero)?.Clone();
  const mesh = src?.FindFirstChildWhichIsA('MeshPart', true);
  if (!src || !mesh) return;
  const world = make('WorldModel', {}, vp);
  const holder = make('Model', {}, world);
  mesh.Anchored = true;
  mesh.Parent = holder;
  src.Destroy();
  const h = mesh.Size.Y;
  const cam = make('Camera', { FieldOfView: 26 }, vp);
  vp.CurrentCamera = cam;
  cam.CFrame = CFrame.lookAt(new Vector3(0, h * 0.62, h * 2.6), new Vector3(0, h * 0.53, 0));
  const rig = new AnimalRig(hero, mesh, new CFrame(), 0);
  // A few steps so they settle out of the model's T-pose, then hold still.
  for (let i = 0; i < 20; i++) rig.step({ dt: 0.05, velocity: Vector3.zero, move: Move.Walk, grounded: true, aimYaw: 0, aimPitch: 0, rootYaw: 0, dead: false });
  mesh.CFrame = new CFrame(0, h / 2, 0).mul(CFrame.Angles(0, math.pi + 0.3, 0)).mul(rig.body);
  const wear = new Wear(mesh, hero, (slot) => o.look[slot], false);
  // The bones are posed by the next frame: put everything worn in place then.
  task.delay(0.05, () => vp.Parent && wear.step(0));
  task.delay(0.3, () => vp.Parent && wear.step(0));
  vp.Destroying.Connect(() => wear.destroy());
}

export function outfitsPage(page: Frame, v: ProfileView, hero: AnimalId): void {
  const w = 143;
  // Three to a row on a phone, sliding up and down.
  const ph = phoneMenus();
  const row = ph ? 3 : 5;
  const parent = ph
    ? make('ScrollingFrame', { BackgroundTransparency: 1, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), CanvasSize: UDim2.fromOffset(0, math.ceil(OUTFITS / row) * 214), ScrollBarThickness: 6, ScrollBarImageColor3: C.hay }, page)
    : page;
  const h = 200;
  for (let i = 0; i < OUTFITS; i++) {
    const o = readOutfit(v.profile.outfits[i], i);
    const card = make('Frame', { BackgroundColor3: o ? new Color3(1, 1, 1) : C.pill, BackgroundTransparency: o ? 0 : 0.35, BorderSizePixel: 0, Position: UDim2.fromOffset(2 + (i % row) * (w + 10), 2 + math.floor(i / row) * (h + 14)), Size: UDim2.fromOffset(w, h), ClipsDescendants: true }, parent);
    corner(card, 12);
    stroke(card, C.hay, 2, o ? 0.2 : 0.7);
    if (!o) {
      const plus = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.34), Size: UDim2.fromOffset(34, 34) }, card);
      for (const [x, y] of [[34, 6], [6, 34]]) corner(make('Frame', { BackgroundColor3: C.hay, BackgroundTransparency: 0.3, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(x, y) }, plus), 3);
      body(card, { Text: 'Empty', Position: UDim2.fromOffset(0, 102), Size: new UDim2(1, 0, 0, 20), TextScaled: false, TextSize: TYPE.small, TextColor3: C.muted });
      const save = button(card, { Text: 'SAVE LOOK', AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -10), Size: UDim2.fromOffset(w - 20, 34), TextScaled: false, TextSize: 15 }, C.secondary);
      tooltip(save, `Keep what ${ANIMALS[hero].displayName} has on now`);
      save.Activated.Connect(() => {
        remote('Outfit').FireServer('save', i + 1);
        play('equip');
        toast('LOOK SAVED', OUTFIT_NAMES[i % OUTFIT_NAMES.size()], C.hay);
      });
      continue;
    }
    const who = o.hero ?? hero;
    const [top, bottom] = HERO_BACKDROP[who];
    make('UIGradient', { Color: new ColorSequence(top, bottom), Rotation: 90 }, card);
    picture(make('Frame', { BackgroundTransparency: 1, Size: new UDim2(1, 0, 0, 128) }, card), who, o);
    const name = button(card, { Text: OUTFIT_NAMES[o.name].upper(), Position: UDim2.fromOffset(6, 126), Size: UDim2.fromOffset(w - 12, 26), TextScaled: false, TextSize: 14, TextColor3: C.hay, ZIndex: 3 }, C.secondary);
    tooltip(name, 'Press to change the name');
    name.Activated.Connect(() => remote('Outfit').FireServer('name', i + 1));
    const on = button(card, { Text: 'WEAR', Position: UDim2.fromOffset(6, 158), Size: UDim2.fromOffset(w - 54, 36), TextScaled: false, TextSize: 16, ZIndex: 3 }, C.hay);
    tooltip(on, `Put this on ${ANIMALS[hero].displayName}`);
    on.Activated.Connect(() => {
      remote('Outfit').FireServer('wear', i + 1);
      play('equip');
      toast('OUTFIT ON', OUTFIT_NAMES[o.name], C.hay);
    });
    const bin = button(card, { Text: '', Position: UDim2.fromOffset(w - 42, 158), Size: UDim2.fromOffset(36, 36), ZIndex: 3 }, C.secondary);
    drawIcon(bin, 'cross', 18, C.light);
    tooltip(bin, 'Empty this place');
    bin.Activated.Connect(() => confirm('Remove this outfit?', `${OUTFIT_NAMES[o.name]} will be forgotten. You keep every item in it.`, 'REMOVE', () => remote('Outfit').FireServer('clear', i + 1)));
  }
}
