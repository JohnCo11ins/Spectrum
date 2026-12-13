import { Players, RunService, Workspace } from '@rbxts/services';
import { eachFighter, everyone } from 'shared/roster';

/**
 * Name tags over other players' animals (and the AI animals'): small, in the player's colour,
 * fading out with distance and hidden when a wall or hill is in the way.
 */

const FADE_START = 60;
const FADE_END = 140;
const FONT = Enum.Font.FredokaOne;

interface Tag {
  character: Model;
  root: BasePart;
  gui: BillboardGui;
  label: TextLabel;
  blocked: boolean;
}

const tags = new Map<Model, Tag>();
const player = Players.LocalPlayer;

function add(p: Player, character: Model): void {
  if (p === player || tags.has(character)) return;
  task.spawn(() => {
    const root = character.WaitForChild('HumanoidRootPart', 10) as BasePart | undefined;
    if (!root || !character.Parent) return;
    const gui = new Instance('BillboardGui');
    gui.Name = `Tag_${p.Name}`;
    gui.Adornee = root;
    gui.Size = new UDim2(0, 160, 0, 22);
    gui.StudsOffsetWorldSpace = new Vector3(0, 5.5, 0);
    gui.AlwaysOnTop = true;
    gui.MaxDistance = FADE_END;
    gui.ResetOnSpawn = false;
    const label = new Instance('TextLabel');
    label.Size = UDim2.fromScale(1, 1);
    label.BackgroundTransparency = 1;
    label.Font = FONT;
    label.TextSize = 16;
    // AI animals carry a small "AI" after their name, so everyone can tell.
    label.RichText = true;
    // VIP pass holders carry a gold "VIP" (launch phase 8, item 170): letters look the same on
    // every device, where a typed star came out differently (UI audit A28).
    const star = p.GetAttribute('VIP') === true ? '<font color="#FFD65A" size="12">VIP</font> ' : '';
    label.Text = p.GetAttribute('AI') === true ? `${p.DisplayName} <font size="11" transparency="0.25">AI</font>` : `${star}${p.DisplayName}`;
    label.TextStrokeTransparency = 0.5;
    const color = character.GetAttribute('Color');
    label.TextColor3 = typeIs(color, 'Color3') ? color : new Color3(1, 1, 1);
    label.Parent = gui;
    gui.Parent = player.WaitForChild('PlayerGui');
    tags.set(character, { character, root, gui, label, blocked: false });
  });
}

function watch(p: Player): void {
  p.CharacterAdded.Connect((c) => add(p, c));
  if (p.Character) add(p, p.Character);
}

export function startTags(): void {
  eachFighter(watch);

  const params = new RaycastParams();
  params.FilterType = Enum.RaycastFilterType.Exclude;
  let check = 0;
  RunService.RenderStepped.Connect((dt) => {
    const cam = Workspace.CurrentCamera;
    if (!cam) return;
    check -= dt;
    const recheck = check <= 0;
    if (recheck) {
      check = 0.25;
      const ignore: Instance[] = [];
      for (const p of everyone()) if (p.Character) ignore.push(p.Character);
      params.FilterDescendantsInstances = ignore;
    }
    for (const [character, tag] of tags) {
      if (!character.Parent || !tag.root.Parent) {
        tag.gui.Destroy();
        tags.delete(character);
        continue;
      }
      const humanoid = character.FindFirstChildOfClass('Humanoid');
      const dead = !humanoid || humanoid.Health <= 0;
      const from = cam.CFrame.Position;
      const to = tag.root.Position.add(new Vector3(0, 2, 0));
      const dist = to.sub(from).Magnitude;
      if (recheck) {
        // Hidden behind terrain or buildings: one ray, ignoring animals.
        tag.blocked = Workspace.Raycast(from, to.sub(from), params) !== undefined;
      }
      const fade = math.clamp((dist - FADE_START) / (FADE_END - FADE_START), 0, 1);
      tag.gui.Enabled = !dead && !tag.blocked && fade < 1;
      tag.label.TextTransparency = fade;
      tag.label.TextStrokeTransparency = 0.5 + fade * 0.5;
    }
  });
}
