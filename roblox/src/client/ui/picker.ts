import { Players } from '@rbxts/services';
import { heroPortrait } from './portrait';
import { ANIMALS, ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { remote } from 'shared/net';
import { DEFAULT_LOADOUT, WEAPONS, WEAPON_IDS, isWeaponId, weaponStatsLine, type WeaponId } from 'shared/weapons';
import { heroStage } from '../pickerStage';
import { weaponCard } from './icons';
import { drawIcon } from './draw';
import { C, DISPLAY, body, button, corner, glass, make, popIn, screen, slideIn, teamColor, title, LAYER } from './style';

/**
 * The hero picker (plan 9.16): a full screen over the 3D barn stage (pickerStage.ts) where the
 * chosen animal stands lit on a turntable. Seed packets down the left for the animals, a wood
 * sign on the right with the hero's role, stats and a tip, a big play button, and the loadout
 * along the bottom: the two weapons you carry and all twelve to choose from, each with its icon.
 */
const player = Players.LocalPlayer;

const TIPS: Record<AnimalId, string> = {
  Chicken: 'Jet high, strike from above and never stand still.',
  Pig: 'Slide down hills for speed, then turn and fight.',
  Cow: 'Hold the middle and soak the hits for your team.',
};

const STATS = [
  ['Health', C.good],
  ['Speed', C.sky],
  ['Jetpack', C.warn],
  ['Toughness', Color3.fromRGB(205, 110, 200)],
] as const;

function toughness(id: AnimalId): number {
  const d = ANIMALS[id];
  return (d.mass * 2) / (d.takeBullet + d.takeExplosive);
}

export class Picker {
  readonly root: Frame;
  private readonly gui: ScreenGui;
  private readonly stage = heroStage();
  private viewing: AnimalId = 'Chicken';
  private wasOpen = false;
  private closing = 0;
  private readonly most = { health: 0, speed: 0, jet: 0, tough: 0 };
  private readonly packets = new Map<AnimalId, TextButton>();
  private readonly portraits = new Map<AnimalId, ReturnType<typeof heroPortrait>>();
  private readonly heroName: TextLabel;
  private readonly heroRole: TextLabel;
  private readonly heroTip: TextLabel;
  private readonly fills: Frame[] = [];
  private readonly play: TextButton;
  private readonly playNote: TextLabel;
  private readonly chosen: WeaponId[] = [...DEFAULT_LOADOUT];
  private editing = 0;
  private hovered?: WeaponId;
  private readonly slots: { button: TextButton; icon?: Frame; name: TextLabel; shown?: WeaponId }[] = [];
  private readonly chips = new Map<WeaponId, TextButton>();
  private readonly weaponTip: TextLabel;
  private readonly weaponStats: TextLabel;

  constructor() {
    const canvas = screen('CluckstormPicker', LAYER.picker);
    this.gui = canvas.Parent as ScreenGui;
    this.root = make('Frame', { Size: UDim2.fromScale(1, 1), BackgroundTransparency: 1, Visible: false }, canvas);
    for (const id of ANIMAL_IDS) {
      const d = ANIMALS[id];
      this.most.health = math.max(this.most.health, d.health);
      this.most.speed = math.max(this.most.speed, d.walkSpeed);
      this.most.jet = math.max(this.most.jet, d.jetEnergy / d.jetDrain);
      this.most.tough = math.max(this.most.tough, toughness(id));
    }

    title(this.root, { Text: 'HERO & LOADOUT', AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 16), Size: UDim2.fromOffset(520, 46), TextColor3: C.hay });

    // Animals: seed packets down the left.
    ANIMAL_IDS.forEach((id, i) => {
      const p = glass('TextButton', this.root, { AnchorPoint: new Vector2(0, 0.5), Position: new UDim2(0, 30, 0.42, (i - 1) * 116), Size: UDim2.fromOffset(250, 104) });
      const icon = heroPortrait(id, 76, p, C.dark);
      icon.frame.Position = UDim2.fromOffset(12, 14);
      this.portraits.set(id, icon);
      title(p, { Text: ANIMALS[id].displayName.upper(), Position: UDim2.fromOffset(100, 30), Size: UDim2.fromOffset(140, 28), TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left });
      body(p, { Text: ANIMALS[id].role.split(':')[0].upper(), Position: UDim2.fromOffset(100, 60), Size: UDim2.fromOffset(140, 16), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay });
      // Which hero you're playing now: a drawn star, not a typed one (UI audit A28).
      const star = make('Frame', { Name: 'Star', BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -10, 0, 6), Size: UDim2.fromOffset(96, 18), Visible: false }, p);
      title(star, { Text: 'PLAYING', AnchorPoint: new Vector2(1, 0), Position: UDim2.fromScale(1, 0), Size: UDim2.fromOffset(74, 18), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Right });
      const mark = drawIcon(star, 'star', 14, C.hay);
      mark.AnchorPoint = new Vector2(0, 0.5);
      mark.Position = new UDim2(0, 4, 0.5, 0);
      p.Activated.Connect(() => {
        this.viewing = id;
        this.stage.show(id);
        popIn(p);
      });
      this.packets.set(id, p);
    });

    // The hero's sign on the right.
    const info = glass('Frame', this.root, { AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, -30, 0.4, 0), Size: UDim2.fromOffset(340, 290) });
    this.heroName = title(info, { Position: UDim2.fromOffset(0, 14), Size: new UDim2(1, 0, 0, 40), TextColor3: C.light });
    this.heroRole = body(info, { Position: UDim2.fromOffset(20, 56), Size: new UDim2(1, -40, 0, 38), TextColor3: C.hay });
    STATS.forEach(([name, color], i) => {
      const y = 104 + i * 32;
      title(info, { Text: name, Position: UDim2.fromOffset(20, y), Size: UDim2.fromOffset(110, 22), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.cream });
      const back = make('Frame', { Position: UDim2.fromOffset(136, y + 4), Size: new UDim2(1, -156, 0, 14), BackgroundColor3: Color3.fromRGB(255, 255, 255), BackgroundTransparency: 0.88, BorderSizePixel: 0 }, info);
      corner(back, 7);
      const fill = make('Frame', { Size: UDim2.fromScale(0.5, 1), BackgroundColor3: color, BorderSizePixel: 0 }, back);
      corner(fill, 7);
      this.fills.push(fill);
    });
    this.heroTip = body(info, { Position: UDim2.fromOffset(20, 236), Size: new UDim2(1, -40, 0, 40), TextColor3: C.cream });

    this.play = button(this.root, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -30, 0.4, 156), Size: UDim2.fromOffset(340, 66) });
    this.playNote = title(this.root, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -30, 0.4, 226), Size: UDim2.fromOffset(340, 20), Text: 'You switch when you next respawn', Visible: false });
    this.play.Activated.Connect(() => {
      if (this.closing > 0) return;
      remote('ChooseAnimal').FireServer(this.viewing);
      player.SetAttribute('HeroPick', this.viewing);
      this.stage.celebrate();
      // Let the cheer play for a moment before dropping back into the game.
      this.closing = os.clock() + 1.4;
    });

    // Loadout along the bottom.
    const saved = player.GetAttribute('Loadout');
    if (typeIs(saved, 'string')) {
      const parts = saved.split(',');
      if (isWeaponId(parts[0]) && isWeaponId(parts[1]) && parts[0] !== parts[1]) {
        this.chosen[0] = parts[0];
        this.chosen[1] = parts[1];
      }
    }
    const strip = glass('Frame', this.root, { AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -10), Size: UDim2.fromOffset(1000, 170) });
    for (let i = 0; i < 2; i++) {
      // A dark slot holding the weapon's own card (UI audit C24), its number in the corner.
      const b = make('TextButton', { BackgroundColor3: C.pill, AutoButtonColor: false, Text: '', Position: UDim2.fromOffset(16, 14 + i * 74), Size: UDim2.fromOffset(220, 66) }, strip);
      corner(b, 10);
      make('UIStroke', { Name: 'Edge', Thickness: 2, Color: C.cream, Transparency: 0.75, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, b);
      title(b, { Text: `${i + 1}`, Position: UDim2.fromOffset(6, 4), Size: UDim2.fromOffset(16, 18), TextColor3: C.hay, ZIndex: 9 });
      const name = title(b, { Position: UDim2.fromOffset(110, 10), Size: UDim2.fromOffset(102, 46), TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left, TextWrapped: true, TextScaled: true });
      make('UITextSizeConstraint', { MaxTextSize: 18 }, name);
      b.Activated.Connect(() => (this.editing = i));
      this.slots.push({ button: b, name });
    }
    this.weaponTip = body(strip, { Position: UDim2.fromOffset(250, 114), Size: UDim2.fromOffset(734, 24), TextColor3: C.cream, TextXAlignment: Enum.TextXAlignment.Left });
    // The numbers (launch phase 4, item 84): damage, reach, rate, magazine and reload.
    this.weaponStats = title(strip, { Position: UDim2.fromOffset(250, 140), Size: UDim2.fromOffset(734, 22), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
    WEAPON_IDS.forEach((id, i) => {
      const col = i % 6;
      const row = math.floor(i / 6);
      const chip = make('TextButton', { BackgroundColor3: C.cream, AutoButtonColor: false, Text: '', Position: UDim2.fromOffset(250 + col * 123, 10 + row * 52), Size: UDim2.fromOffset(117, 48) }, strip);
      make('UIStroke', { Name: 'Edge', Thickness: 2, Color: C.dark, Transparency: 0.6, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, chip);
      corner(chip, 14);
      // Each weapon on a little card in its own colour, the name along its foot.
      const card = weaponCard(id, 117, 48, chip, false);
      card.ZIndex = 1;
      title(chip, { Text: WEAPONS[id].displayName.upper(), AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 6, 1, -2), Size: new UDim2(1, -12, 0, 14), TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 8 });
      chip.MouseEnter.Connect(() => (this.hovered = id));
      chip.MouseLeave.Connect(() => this.hovered === id && (this.hovered = undefined));
      chip.Activated.Connect(() => {
        const other = 1 - this.editing;
        // Picking what the other slot holds swaps the two.
        if (this.chosen[other] === id) this.chosen[other] = this.chosen[this.editing];
        this.chosen[this.editing] = id;
        remote('Loadout').FireServer(this.chosen[0], this.chosen[1]);
        this.editing = other;
        popIn(chip);
        // Show it in action on the stage behind.
        this.stage.demo(id);
      });
      this.chips.set(id, chip);
    });
  }

  /** Lay out and run the picker for this frame; returns whether it is (still) open. */
  step(open: boolean, current: AnimalId | undefined, team: number, live: boolean, fromLobby = false): boolean {
    if (this.closing > 0 && os.clock() >= this.closing) {
      this.closing = 0;
      open = false;
    }
    this.root.Visible = open;
    this.gui.Enabled = open;
    // Only on a change: the lobby menu shares the stage and keeps it open while it is up.
    if (open !== this.wasOpen) this.stage.setOpen(open);
    if (open && this.stage.framing !== 'window') this.stage.framing = 'picker';
    if (!open) {
      this.wasOpen = false;
      return false;
    }
    // From the lobby, the hero picked there (not yet on a body) is the one being played.
    if (fromLobby) {
      const picked = player.GetAttribute('HeroPick');
      for (const id of ANIMAL_IDS) if (id === picked) current = id;
    }
    if (!this.wasOpen) {
      if (current) {
        this.viewing = current;
        this.stage.show(current);
      }
      for (const [, p] of this.packets) slideIn(p, 'left');
    }
    this.wasOpen = true;
    if (team >= 0) this.stage.tint(teamColor(team));
    const d = ANIMALS[this.viewing];
    this.heroName.Text = d.displayName.upper();
    this.heroRole.Text = d.role;
    this.heroTip.Text = TIPS[this.viewing];
    const shares = [d.health / this.most.health, d.walkSpeed / this.most.speed, d.jetEnergy / d.jetDrain / this.most.jet, toughness(this.viewing) / this.most.tough];
    this.fills.forEach((f, i) => {
      const want = math.clamp(shares[i], 0.08, 1);
      f.Size = UDim2.fromScale(f.Size.X.Scale + (want - f.Size.X.Scale) * 0.2, 1);
    });
    this.play.Text = fromLobby ? 'DONE' : this.viewing === current ? 'KEEP PLAYING' : `PLAY AS ${d.displayName.upper()}`;
    this.playNote.Visible = live && this.viewing !== current;
    for (const [id, p] of this.packets) {
      const on = id === this.viewing;
      const edge = p.FindFirstChild('Edge') as UIStroke;
      edge.Color = on ? C.hay : C.cream;
      edge.Transparency = on ? 0 : 0.75;
      edge.Thickness = on ? 3 : 2;
      (p.FindFirstChild('Star') as Frame).Visible = id === current;
      this.portraits.get(id)?.pick(on);
    }
    this.slots.forEach((s, i) => {
      const id = this.chosen[i];
      if (s.shown !== id) {
        s.shown = id;
        s.icon?.Destroy();
        s.icon = weaponCard(id, 96, 54, s.button, false, false);
        s.icon.Position = UDim2.fromOffset(6, 6);
      }
      s.name.Text = WEAPONS[id].displayName.upper();
      // The slot being changed: a gold edge.
      const edge = s.button.FindFirstChild('Edge') as UIStroke;
      const on = i === this.editing;
      edge.Color = on ? C.hay : C.cream;
      edge.Transparency = on ? 0 : 0.75;
      edge.Thickness = on ? 3 : 2;
    });
    const show = WEAPONS[this.hovered ?? this.chosen[this.editing]];
    this.weaponTip.Text = `${show.displayName}: ${show.role}. ${show.description}`;
    this.weaponStats.Text = weaponStatsLine(show);
    for (const [id, chip] of this.chips) {
      const slot = this.chosen.indexOf(id);
      chip.BackgroundColor3 = slot >= 0 ? Color3.fromRGB(255, 226, 140) : C.cream;
      const edge = chip.FindFirstChild('Edge') as UIStroke;
      // Picked: a thick gold edge. The rest: a thin dark one.
      edge.Color = slot >= 0 ? C.hay : C.dark;
      edge.Thickness = slot >= 0 ? 4 : 2;
      edge.Transparency = slot >= 0 ? 0 : 0.5;
    }
    return true;
  }
}
