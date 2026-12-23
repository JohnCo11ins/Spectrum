import { isAnimalId } from './animalid';
import { Players, RunService, Workspace } from '@rbxts/services';
import { eachFighter, everyone, playerFromCharacter } from 'shared/roster';
import { healthColor, sideColor } from './ui/style';
import type { AnimalId } from 'shared/animals';
import { steppedShare } from 'shared/hud';
import { animalIcon, setSurround } from './ui/icons';
import { drawIcon } from './ui/draw';
import { trimOf } from './ui/herocard';
import { HEROES } from 'shared/heroes';
import { WEAPONS } from 'shared/weapons';
import { healSlot, weaponStatus } from './weapons';
import { matchState } from 'shared/net';
import { characterOf } from 'shared/ballistics';
import { hiddenFromMe, openDoors } from './vanish';

/**
 * Name tags over other players' animals (and the AI animals'): small, in the player's colour,
 * fading out with distance and hidden when a wall or hill is in the way.
 */

const FADE_START = 60;
const FADE_END = 140;
const FONT = Enum.Font.FredokaOne;

interface Tag {
  who: Player;
  /** Watches for them changing team; let go with the tag. */
  teamConn?: RBXScriptConnection;
  character: Model;
  root: BasePart;
  gui: BillboardGui;
  label: TextLabel;
  blocked: boolean;
  /** A teammate (team modes): a marker that shows at any range and through walls (UX audit M16). */
  mate: boolean;
  marker: Frame;
  /** Their own colour, used in the solo modes. */
  own: Color3;
  team: boolean;
  /** Their health, for a few seconds after it changes (UX audit M17). */
  bar: Frame;
  fill: Frame;
  barUntil: number;
  /** The crosshair is (or just was) on them: name and health show at any range (AAA audit 2.11). */
  aimUntil: number;
  /** A teammate's health as a ring of dots round their marker (AAA audit 4.17), made when first shown. */
  ring?: { scale: UIScale; holder: Frame; dots: Frame[] };
  /** Their hero's face beside the name, close up (4.19). */
  face?: Frame;
}

/** Teammates' markers show this far, past where names fade. */
const MATE_RANGE = 600;
/**
 * Past name range or behind a hill, only the nearest few teammates keep their marker: 32 of
 * them in Barnyard War made a confetti of diamonds (playtest #76, #134).
 */
const MATE_MARKERS = 6;
const BAR_SECONDS = 3;
/** How far the crosshair picks out an enemy, and how long they stay picked out after it moves off. */
const AIM_RANGE = 400;
const AIM_SECONDS = 0.35;
/** Faces show this near, for this many at most, and go a little further out so they don't flicker. */
const FACE_RANGE = 45;
const FACE_SLACK = 12;
const FACES = 6;
const RING_DOTS = 12;
const RING_RADIUS = 11;

function sameTeam(p: Player): boolean {
  const mine = player.GetAttribute('Team');
  return typeIs(mine, 'number') && mine >= 0 && p.GetAttribute('Team') === mine;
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
    gui.Size = new UDim2(0, 200, 0, 60);
    gui.StudsOffsetWorldSpace = new Vector3(0, 5.5, 0);
    gui.AlwaysOnTop = true;
    gui.MaxDistance = MATE_RANGE;
    gui.ResetOnSpawn = false;
    const label = new Instance('TextLabel');
    label.Size = new UDim2(1, 0, 0, 22);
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
    // A teammate: a small diamond in the team colour under the name.
    const marker = new Instance('Frame');
    marker.AnchorPoint = new Vector2(0.5, 0.5);
    marker.Position = new UDim2(0.5, 0, 0, 40);
    marker.Size = UDim2.fromOffset(10, 10);
    marker.Rotation = 45;
    marker.BorderSizePixel = 0;
    marker.BackgroundColor3 = label.TextColor3;
    const edge = new Instance('UIStroke');
    edge.Color = new Color3(0.1, 0.06, 0.04);
    edge.Thickness = 2;
    edge.Parent = marker;
    marker.Parent = gui;
    // Health, under the name, after a hit.
    const bar = new Instance('Frame');
    bar.AnchorPoint = new Vector2(0.5, 0);
    bar.Position = new UDim2(0.5, 0, 0, 23);
    bar.Size = UDim2.fromOffset(70, 7);
    bar.BackgroundColor3 = new Color3(0.1, 0.06, 0.04);
    bar.BorderSizePixel = 0;
    bar.Visible = false;
    const fill = new Instance('Frame');
    fill.Size = UDim2.fromScale(1, 1);
    fill.BorderSizePixel = 0;
    fill.BackgroundColor3 = Color3.fromRGB(120, 220, 90);
    fill.Parent = bar;
    // Notches, so each step down is plain to see (AAA audit 4.18).
    for (let i = 1; i < 5; i++) {
      const notch = new Instance('Frame');
      notch.Position = UDim2.fromScale(i / 5, 0);
      notch.Size = new UDim2(0, 1, 1, 0);
      notch.BorderSizePixel = 0;
      notch.BackgroundColor3 = bar.BackgroundColor3;
      notch.ZIndex = 3;
      notch.Parent = bar;
    }
    bar.Parent = gui;
    gui.Parent = player.WaitForChild('PlayerGui');
    const tag: Tag = { who: p, character, root, gui, label, blocked: false, mate: sameTeam(p), own: label.TextColor3, team: false, marker, bar, fill, barUntil: 0, aimUntil: 0 };
    tags.set(character, tag);
    const hum = character.FindFirstChildOfClass('Humanoid');
    hum?.HealthChanged.Connect((hp) => {
      if (hp < hum.MaxHealth && hp > 0) tag.barUntil = os.clock() + BAR_SECONDS;
    });
    tag.teamConn = p.GetAttributeChangedSignal('Team').Connect(() => (tag.mate = sameTeam(p)));
  });
}

function stepRing(tag: Tag, humanoid: Humanoid | undefined, healer: boolean): void {
  if (!tag.marker.Visible || !humanoid) {
    if (tag.ring) tag.ring.holder.Visible = false;
    return;
  }
  if (!tag.ring) {
    const holder = new Instance('Frame');
    holder.BackgroundTransparency = 1;
    holder.AnchorPoint = new Vector2(0.5, 0.5);
    holder.Position = tag.marker.Position;
    holder.Size = UDim2.fromOffset(2, 2);
    const scale = new Instance('UIScale');
    scale.Parent = holder;
    const dots: Frame[] = [];
    for (let i = 0; i < RING_DOTS; i++) {
      const a = math.rad(-90 + (360 * (i + 0.5)) / RING_DOTS);
      const d = new Instance('Frame');
      d.AnchorPoint = new Vector2(0.5, 0.5);
      d.Position = new UDim2(0.5, math.cos(a) * RING_RADIUS, 0.5, math.sin(a) * RING_RADIUS);
      d.Size = UDim2.fromOffset(3, 5);
      d.Rotation = math.deg(a);
      d.BorderSizePixel = 0;
      d.Parent = holder;
      dots.push(d);
    }
    holder.Parent = tag.gui;
    tag.ring = { scale, holder, dots };
  }
  const share = math.clamp(humanoid.Health / math.max(1, humanoid.MaxHealth), 0, 1);
  const lit = steppedShare(share, RING_DOTS) * RING_DOTS;
  const color = healthColor(share);
  tag.ring.holder.Visible = true;
  // Bigger with the Patch Can in hand: these are the people to water.
  tag.ring.scale.Scale = healer ? 1.6 : 1;
  tag.ring.dots.forEach((d, i) => {
    d.BackgroundColor3 = i < lit ? color : tag.bar.BackgroundColor3;
    d.BackgroundTransparency = i < lit ? 0 : 0.35;
  });
}

function stepFace(tag: Tag, show: boolean): void {
  if (show && !tag.face) {
    const a = tag.character.GetAttribute('Animal');
    const id: AnimalId = isAnimalId(a) ? a : 'Chicken';
    const chip = new Instance('Frame');
    chip.BackgroundColor3 = tag.bar.BackgroundColor3;
    chip.BorderSizePixel = 0;
    chip.AnchorPoint = new Vector2(1, 0);
    chip.Size = UDim2.fromOffset(42, 22);
    const round = new Instance('UICorner');
    round.CornerRadius = new UDim(0, 6);
    round.Parent = chip;
    const icon = animalIcon(id, 20, chip);
    icon.Position = UDim2.fromOffset(1, 1);
    setSurround(icon, chip.BackgroundColor3);
    // Their job beside the face, and the trim they have earned round both.
    const job = drawIcon(chip, HEROES[id].job, 14, Color3.fromRGB(255, 246, 225), chip.BackgroundColor3);
    job.AnchorPoint = new Vector2(0, 0.5);
    job.Position = new UDim2(0, 24, 0.5, 0);
    const who = playerFromCharacter(tag.character);
    const trim = who ? trimOf(who, id) : undefined;
    if (trim) {
      const rim = new Instance('UIStroke');
      rim.Color = trim;
      rim.Thickness = 1.5;
      rim.Parent = chip;
    }
    chip.Parent = tag.gui;
    tag.face = chip;
  } else if (!show && tag.face) {
    tag.face.Destroy();
    tag.face = undefined;
  }
  if (tag.face) tag.face.Position = new UDim2(0.5, -tag.label.TextBounds.X / 2 - 5, 0, 0);
}

function watch(p: Player): void {
  p.CharacterAdded.Connect((c) => add(p, c));
  if (p.Character) add(p, p.Character);
}

export function startTags(): void {
  eachFighter(watch);
  // One listener for your own team, however many animals come and go: one per tag was never let go,
  // and kept every old tag in memory (performance audit 3).
  player.GetAttributeChangedSignal('Team').Connect(() => {
    for (const [, tag] of tags) tag.mate = sameTeam(tag.who);
  });

  const params = new RaycastParams();
  params.FilterType = Enum.RaycastFilterType.Exclude;
  let check = 0;
  const aim = new RaycastParams();
  aim.FilterType = Enum.RaycastFilterType.Exclude;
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
    // Who the crosshair is on. Walls stop the ray, so it never gives away someone hidden.
    aim.FilterDescendantsInstances = player.Character ? [player.Character, cam, ...openDoors(player.Character)] : [cam];
    const seen = Workspace.Raycast(cam.CFrame.Position, cam.CFrame.LookVector.mul(AIM_RANGE), aim);
    const onto = seen && characterOf(seen.Instance);
    const target = onto && !hiddenFromMe(onto) && tags.get(onto);
    if (target && !target.mate) target.aimUntil = os.clock() + AIM_SECONDS;
    const ended = matchState().GetAttribute('phase') === 'ended';
    const mine = player.GetAttribute('Team');
    const teams = typeIs(mine, 'number') && mine >= 0;
    const ally = sideColor(true);
    const foe = sideColor(false);
    // The nearest teammates, who keep their marker at range and behind cover.
    const near = new Set<Model>();
    const mates: [Model, number][] = [];
    for (const [character, tag] of tags) if (tag.mate && tag.root.Parent) mates.push([character, tag.root.Position.sub(cam.CFrame.Position).Magnitude]);
    mates.sort((a, b) => a[1] < b[1]);
    for (let i = 0; i < math.min(MATE_MARKERS, mates.size()); i++) near.add(mates[i][0]);
    const healer = WEAPONS[weaponStatus.current].heal !== undefined || healSlot() !== undefined;
    let faces = 0;
    for (const [, tag] of tags) if (tag.face) faces++;
    for (const [character, tag] of tags) {
      if (!character.Parent || !tag.root.Parent) {
        tag.gui.Destroy();
        tag.teamConn?.Disconnect();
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
      // A name and its health bar fade with distance and hide behind walls; a teammate's marker doesn't.
      const aimed = os.clock() < tag.aimUntil;
      const named = aimed || (!tag.blocked && fade < 1);
      const marked = tag.mate && (named || near.has(character));
      // None over the results: markers and the winner's own tag showed through the panels and
      // behind the title (playtest #86, #150, #32, #125).
      tag.gui.Enabled = !dead && !hiddenFromMe(character) && (named || marked) && !ended;
      // Team modes: names in friend or foe colours, lightened a touch so they read on fog.
      const color = teams ? (tag.mate ? ally : foe).Lerp(new Color3(1, 1, 1), 0.25) : tag.own;
      tag.label.TextColor3 = color;
      tag.marker.BackgroundColor3 = ally;
      tag.label.TextTransparency = aimed ? 0 : named ? fade : 1;
      tag.label.TextStrokeTransparency = aimed ? 0.5 : named ? 0.5 + fade * 0.5 : 1;
      tag.marker.Visible = marked;
      const showBar = named && !tag.mate && (aimed || os.clock() < tag.barUntil) && humanoid !== undefined;
      tag.bar.Visible = showBar;
      if (showBar && humanoid) {
        const k = math.clamp(humanoid.Health / math.max(1, humanoid.MaxHealth), 0, 1);
        tag.fill.Size = UDim2.fromScale(steppedShare(k), 1);
        tag.fill.BackgroundColor3 = healthColor(k);
      }
      stepRing(tag, near.has(character) ? humanoid : undefined, healer);
      const close = tag.gui.Enabled && named && dist < FACE_RANGE + (tag.face ? FACE_SLACK : 0);
      if (close && !tag.face) {
        if (faces < FACES) {
          faces++;
          stepFace(tag, true);
        }
      } else stepFace(tag, close);
    }
  });
}
