import { ReplicatedStorage } from '@rbxts/services';
import type { Item } from 'shared/cosmetics';
import { WEAPON_ART, WEAPON_SKINS, type WeaponSkinId } from 'shared/weapons';
import { paintWeapon } from '../held';
import { bitShape } from './bits';
import { cardFrame } from './cards';
import { dressEgg, lookOf } from './fx';
import { HATS } from './hats';
import { FACES } from './faces';
import { Build } from './kit';
import { PACKS } from './packs';
import { PATTERNS } from './patterns';

/**
 * A picture of each cosmetic for the locker and the unboxing reveal: the real 3D piece in a
 * small viewport where there is one (hats, faces, jetpack covers, eggs, trail bits), a painted
 * swatch or card otherwise.
 */

const EMOTE_GLYPH: Record<string, string> = {
  em_wave: '👋', em_strut: '🐓', em_moo: '🐄', em_laugh: '😂', em_flex: '💪', em_shuffle: '🕺',
  em_salute: '🫡', em_spin: '🌀', em_taunt: '😜', em_disco: '🪩',
  po_cheer: '🙌', po_wave: '👋', po_hips: '😤', po_bow: '🙇', po_flex: '💪', po_point: '👉',
  po_salute: '🫡', po_thinker: '🤔', po_crossed: '😎', po_hero: '🦸',
};

function viewport(parent: Instance, size: number): [ViewportFrame, Model] {
  const v = new Instance('ViewportFrame');
  v.BackgroundTransparency = 1;
  v.Size = UDim2.fromOffset(size, size);
  v.AnchorPoint = new Vector2(0.5, 0.5);
  v.Position = UDim2.fromScale(0.5, 0.5);
  v.Ambient = Color3.fromRGB(170, 160, 150);
  v.LightColor = Color3.fromRGB(255, 248, 235);
  v.LightDirection = new Vector3(-0.5, -1, -0.6);
  v.Parent = parent;
  const m = new Instance('Model');
  m.Parent = v;
  return [v, m];
}

/** Point a viewport's camera at what is in it, from the front and a little above. */
function frameIt(v: ViewportFrame, m: Model, yaw = 0.5, pitch = 0.35): void {
  const [cf, size] = m.GetBoundingBox();
  const r = size.Magnitude / 2;
  const cam = new Instance('Camera');
  cam.FieldOfView = 30;
  const dir = new Vector3(math.sin(yaw) * math.cos(pitch), math.sin(pitch), -math.cos(yaw) * math.cos(pitch));
  const dist = r / math.tan(math.rad(15)) * 1.05;
  cam.CFrame = CFrame.lookAt(cf.Position.add(dir.mul(dist)), cf.Position);
  cam.Parent = v;
  v.CurrentCamera = cam;
}

function built(parent: Instance, size: number, fill: (b: Build) => void, yaw?: number, pitch?: number): boolean {
  const [v, m] = viewport(parent, size);
  const b = new Build(m);
  fill(b);
  if (b.pieces.size() === 0) {
    v.Destroy();
    return false;
  }
  b.place(new CFrame(), 1);
  frameIt(v, m, yaw, pitch);
  return true;
}

function glyph(parent: Instance, text: string): void {
  const t = new Instance('TextLabel');
  t.BackgroundTransparency = 1;
  t.Size = UDim2.fromScale(0.8, 0.8);
  t.AnchorPoint = new Vector2(0.5, 0.5);
  t.Position = UDim2.fromScale(0.5, 0.5);
  t.TextScaled = true;
  t.Font = Enum.Font.FredokaOne;
  t.TextColor3 = Color3.fromRGB(255, 250, 240);
  t.Text = text;
  t.Parent = parent;
}

/** Fill `parent` (a square frame) with a picture of the item. */
export function itemIcon(parent: GuiObject, it: Item, size: number): void {
  const id = it.id;
  switch (it.slot) {
    case 'hat':
      if (built(parent, size, (b) => HATS[id]?.(b))) return;
      break;
    case 'face':
      if (built(parent, size, (b) => FACES[id]?.(b), 0, 0.1)) return;
      break;
    case 'jetpack': {
      const skin = PACKS[id];
      if (!skin) break;
      const [v, m] = viewport(parent, size);
      let n = 0;
      for (const side of [-1, 1]) {
        const b = new Build(m);
        skin.tank(b, side);
        b.place(new CFrame(side * 0.62, 0, 0), new Vector3(0.5, 1, 0.5));
        n += b.pieces.size();
      }
      if (skin.centre) {
        const b = new Build(m);
        skin.centre(b);
        b.place(new CFrame(0, 0, 0), new Vector3(0.74, 0.9, 0.55));
        n += b.pieces.size();
      }
      if (n === 0) {
        v.Destroy();
        break;
      }
      frameIt(v, m, math.pi + 0.5, 0.25);
      return;
    }
    case 'pattern': {
      const p = PATTERNS[id];
      const ball = new Instance('Frame');
      ball.Size = UDim2.fromScale(0.7, 0.7);
      ball.AnchorPoint = new Vector2(0.5, 0.5);
      ball.Position = UDim2.fromScale(0.5, 0.5);
      ball.BorderSizePixel = 0;
      const base = p ? Color3.fromRGB(p.base[0], p.base[1], p.base[2]) : Color3.fromRGB(240, 230, 210);
      const second = p?.second ? Color3.fromRGB(p.second[0], p.second[1], p.second[2]) : base;
      ball.BackgroundColor3 = base;
      const c = new Instance('UICorner');
      c.CornerRadius = new UDim(0.5, 0);
      c.Parent = ball;
      const g = new Instance('UIGradient');
      g.Color = new ColorSequence([new ColorSequenceKeypoint(0, base), new ColorSequenceKeypoint(0.55, base), new ColorSequenceKeypoint(1, second)]);
      g.Rotation = 45;
      g.Parent = ball;
      const s = new Instance('UIStroke');
      s.Color = Color3.fromRGB(40, 30, 20);
      s.Thickness = 2;
      s.Transparency = 0.4;
      s.Parent = ball;
      ball.Parent = parent;
      return;
    }
    case 'egg': {
      const [v, m] = viewport(parent, size);
      const egg = new Instance('Part');
      egg.Size = new Vector3(1, 1, 1);
      egg.Color = Color3.fromRGB(250, 244, 230);
      const sm = new Instance('SpecialMesh');
      sm.MeshType = Enum.MeshType.Sphere;
      sm.Scale = new Vector3(0.8, 1.05, 0.8);
      sm.Parent = egg;
      egg.CFrame = new CFrame();
      egg.Parent = m;
      dressEgg(egg, id);
      for (const d of egg.GetDescendants()) if (d.IsA('WeldConstraint')) d.Destroy();
      frameIt(v, m, 0.3, 0.2);
      return;
    }
    case 'jetTrail':
    case 'slideTrail':
    case 'knockout': {
      const look = lookOf(id);
      if (!look) break;
      const [v, m] = viewport(parent, size);
      const [kind, colors] = look;
      const spots = [new Vector3(-0.7, 0.5, 0), new Vector3(0.6, 0.6, 0.2), new Vector3(0, -0.1, -0.2), new Vector3(-0.5, -0.7, 0.1), new Vector3(0.7, -0.6, 0)];
      spots.forEach((at, i) => {
        const [parts, offs] = bitShape(kind, colors[i % colors.size()]);
        const cf = new CFrame(at).mul(CFrame.Angles(0, 0, (i - 2) * 0.4));
        parts.forEach((p, j) => {
          p.CFrame = cf.mul(offs[j]);
          p.Transparency = math.min(p.Transparency, 0.4);
          p.Parent = m;
        });
      });
      frameIt(v, m, 0, 0);
      return;
    }
    case 'weaponSkin': {
      const skin = WEAPON_SKINS[id as keyof typeof WEAPON_SKINS];
      const [v, m] = viewport(parent, size);
      // The Egg Launcher in the skin. (The models are named by art, so it's 'Ringer': looking
      // for 'EggLauncher' always fell back to the flat swatch below.)
      const base = ReplicatedStorage.FindFirstChild('Weapons')?.FindFirstChild(WEAPON_ART.EggLauncher);
      if (base && base.IsA('BasePart')) {
        const w = base.Clone();
        w.Anchored = true;
        w.CFrame = new CFrame();
        paintWeapon(w, 'EggLauncher', (skin ? id : 'ws_classic') as WeaponSkinId);
        w.Parent = m;
        frameIt(v, m, math.pi / 2 + 0.3, 0.2);
        return;
      }
      v.Destroy();
      const sw = new Instance('Frame');
      sw.Size = UDim2.fromScale(0.6, 0.6);
      sw.AnchorPoint = new Vector2(0.5, 0.5);
      sw.Position = UDim2.fromScale(0.5, 0.5);
      sw.BackgroundColor3 = skin ? Color3.fromRGB(skin.tint[0], skin.tint[1], skin.tint[2]) : Color3.fromRGB(200, 200, 200);
      const c = new Instance('UICorner');
      c.CornerRadius = new UDim(0.25, 0);
      c.Parent = sw;
      sw.Parent = parent;
      return;
    }
    case 'card':
      cardFrame(parent, id, { Size: UDim2.fromScale(0.92, 0.5), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5) });
      return;
    case 'emote':
    case 'pose':
      glyph(parent, EMOTE_GLYPH[id] ?? '★');
      return;
  }
  glyph(parent, '—');
}
