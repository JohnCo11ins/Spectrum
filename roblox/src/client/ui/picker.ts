import { padTabs } from './menus';
import { Players } from '@rbxts/services';
import { heroPortrait } from './portrait';
import { ANIMALS, ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { HEROES_FOOT, HEROES_TOP, heroRows } from 'shared/layout';
import { remote } from 'shared/net';
import { DEFAULT_LOADOUT, WEAPONS, WEAPON_IDS, isWeaponId, weaponStats, type WeaponDef, type WeaponId } from 'shared/weapons';
import { heroStage } from '../pickerStage';
import { weaponCard } from './icons';
import { drawIcon } from './draw';
import { C, DISPLAY, TYPE, body, button, corner, glass, make, popIn, screen, sign, slideIn, teamColor, title, LAYER } from './style';
import { closeButton } from './kit';
import { lobbyStatus, toughness } from './lobby';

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
  Violet: 'Strike, jet away before they turn, and strike again.',
  Flint: 'Take your time, pick one target and finish it.',
};

/** The same stats, order and capitals as the lobby (UI audit C6, C29). */
const STATS = [
  ['HEALTH', C.good],
  ['SPEED', C.sky],
  ['JETPACK', C.warn],
  ['TOUGHNESS', Color3.fromRGB(205, 110, 200)],
] as const;

const RANGE_WORD = { Close: 'CLOSE', Mid: 'MID', Long: 'LONG' } as const;

/** A weapon's numbers as label and value pairs, one pill each (UI audit C28). */
function statPairs(def: WeaponDef): [string, string][] {
  const st = weaponStats(def);
  const first: [string, string] = def.heal !== undefined ? ['HEALS', `${def.heal * (def.pellets ?? 1)}`] : ['DAMAGE', `${st.damage}`];
  const out: [string, string][] = [first, ['RANGE', RANGE_WORD[st.range]], ['SHOTS', `${st.rate}/s`], ['LOAD', `${st.magazine}`]];
  if (def.heal === undefined) out.push(['RELOAD', `${st.reload}s`]);
  return out;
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
  private readonly chosen: WeaponId[] = [...DEFAULT_LOADOUT];
  private editing = 0;
  private hovered?: WeaponId;
  private readonly slots: { button: TextButton; icon?: Frame; name: TextLabel; shown?: WeaponId }[] = [];
  private readonly chips = new Map<WeaponId, TextButton>();
  private readonly weaponTip: TextLabel;
  private readonly statRow: Frame;
  private shownStats?: WeaponId;
  private readonly choosing: TextLabel;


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

    // The title on a plate of its own, so it reads on any stage (UI audit C32), with a way out (C31).
    const head = sign(this.root, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 12), Size: UDim2.fromOffset(420, 56) }, 2);
    title(head, { Text: 'HERO & LOADOUT', Position: UDim2.fromOffset(16, 6), Size: new UDim2(1, -32, 1, -12), TextColor3: C.hay });
    closeButton(this.root, { Position: new UDim2(1, -30, 0, 18), Size: UDim2.fromOffset(48, 48) }, () => this.close());

    // Animals: seed packets down the left.
    // They share the height between the top of the screen and the loadout strip, however many there are.
    const column = make('Frame', { Name: 'Heroes', BackgroundTransparency: 1, Position: UDim2.fromOffset(30, HEROES_TOP), Size: new UDim2(0, 250, 1, -HEROES_TOP - HEROES_FOOT) }, this.root);
    const [pitch, tall] = heroRows(ANIMAL_IDS.size());
    ANIMAL_IDS.forEach((id, i) => {
      const p = glass('TextButton', column, { AnchorPoint: new Vector2(0, 0.5), Position: new UDim2(0, 0, 0.5, (i - (ANIMAL_IDS.size() - 1) / 2) * pitch), Size: UDim2.fromOffset(250, tall) });
      const icon = heroPortrait(id, tall - 16, p, C.dark);
      icon.frame.Position = UDim2.fromOffset(12, 8);
      this.portraits.set(id, icon);
      title(p, { Text: ANIMALS[id].displayName.upper(), AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 100, 0.5, 6), Size: UDim2.fromOffset(140, math.min(28, tall / 2 - 4)), TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left });
      body(p, { Text: ANIMALS[id].role.split(':')[0].upper(), Position: new UDim2(0, 100, 0.5, 8), Size: UDim2.fromOffset(140, 16), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay });
      // Which hero you're playing now: a gold tag on the packet's top edge (UI audit C23).
      const star = make('Frame', { Name: 'Star', BackgroundColor3: C.hay, BorderSizePixel: 0, AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, -12, 0, 0), Size: UDim2.fromOffset(112, 26), Visible: false, ZIndex: 5 }, p);
      corner(star, 999);
      title(star, { Text: 'PLAYING', Position: UDim2.fromOffset(30, 0), Size: new UDim2(1, -38, 1, 0), TextColor3: C.dark, TextStrokeTransparency: 1, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 6 });
      const mark = drawIcon(star, 'star', 18, C.dark);
      mark.AnchorPoint = new Vector2(0, 0.5);
      mark.Position = new UDim2(0, 8, 0.5, 0);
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
      title(info, { Text: name, Position: UDim2.fromOffset(20, y + 2), Size: UDim2.fromOffset(110, 18), TextScaled: false, TextSize: TYPE.small + 1, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.light });
      const back = make('Frame', { Position: UDim2.fromOffset(136, y + 4), Size: new UDim2(1, -156, 0, 14), BackgroundColor3: Color3.fromRGB(255, 255, 255), BackgroundTransparency: 0.88, BorderSizePixel: 0 }, info);
      corner(back, 7);
      const fill = make('Frame', { Size: UDim2.fromScale(0.5, 1), BackgroundColor3: color, BorderSizePixel: 0 }, back);
      corner(fill, 7);
      this.fills.push(fill);
    });
    this.heroTip = body(info, { Position: UDim2.fromOffset(20, 236), Size: new UDim2(1, -40, 0, 40), TextColor3: C.cream });

    this.play = button(this.root, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -30, 0.4, 156), Size: UDim2.fromOffset(340, 66) });
    // A controller starts on the main button (UI audit E22); LB and RB step through the animals (E24).
    this.play.SetAttribute('PadFirst', true);
    padTabs.set('CluckstormPicker', (dir) => {
      const i = ANIMAL_IDS.indexOf(this.viewing);
      this.viewing = ANIMAL_IDS[(i + dir + ANIMAL_IDS.size()) % ANIMAL_IDS.size()];
      this.stage.show(this.viewing);
    });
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
    // Which slot a pick goes into, said out loud (UI audit C25).
    this.choosing = title(strip, { Position: UDim2.fromOffset(250, 114), Size: UDim2.fromOffset(150, 22), TextScaled: false, TextSize: TYPE.small + 1, TextColor3: C.dark, BackgroundColor3: C.hay, BackgroundTransparency: 0, TextStrokeTransparency: 1 });
    corner(this.choosing, 999);
    this.weaponTip = body(strip, { Position: UDim2.fromOffset(410, 114), Size: UDim2.fromOffset(574, 24), TextTruncate: Enum.TextTruncate.AtEnd, TextColor3: C.cream, TextXAlignment: Enum.TextXAlignment.Left });
    // The numbers (launch phase 4, item 84): damage, reach, rate, magazine and reload.
    this.statRow = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(250, 140), Size: UDim2.fromOffset(734, 24) }, strip);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, Padding: new UDim(0, 6), VerticalAlignment: Enum.VerticalAlignment.Center, SortOrder: Enum.SortOrder.LayoutOrder }, this.statRow);
    WEAPON_IDS.forEach((id, i) => {
      const col = i % 6;
      const row = math.floor(i / 6);
      const chip = make('TextButton', { BackgroundColor3: C.cream, AutoButtonColor: false, Text: '', Position: UDim2.fromOffset(250 + col * 123, 10 + row * 52), Size: UDim2.fromOffset(117, 48) }, strip);
      make('UIStroke', { Name: 'Edge', Thickness: 2, Color: C.dark, Transparency: 0.6, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, chip);
      corner(chip, 14);
      // Each weapon on a little card in its own colour, the name along its foot.
      const card = weaponCard(id, 117, 48, chip, false);
      card.ZIndex = 1;
      // Every name one size (UI audit C26).
      title(chip, { Text: WEAPONS[id].displayName.upper(), AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 6, 1, -2), Size: new UDim2(1, -12, 0, 14), TextScaled: false, TextSize: 12, TextTruncate: Enum.TextTruncate.AtEnd, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 8 });
      // Hover, controller focus or a touch all show its tip and numbers (UI audit C27).
      chip.MouseEnter.Connect(() => (this.hovered = id));
      chip.MouseLeave.Connect(() => this.hovered === id && (this.hovered = undefined));
      chip.SelectionGained.Connect(() => (this.hovered = id));
      chip.SelectionLost.Connect(() => this.hovered === id && (this.hovered = undefined));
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

  /** Leave without changing hero, as Escape or B does. */
  private close(): void {
    if (this.closing > 0) return;
    // Before a match this keeps the hero you have, as if you'd pressed play.
    if (!lobbyStatus.open) lobbyStatus.chose = true;
    this.closing = os.clock();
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
    // Mid-match the switch waits for your next life: the button says so (UI audit C30).
    this.play.Text = fromLobby
      ? 'DONE'
      : this.viewing === current
        ? 'KEEP PLAYING'
        : live
          ? `PLAY AS ${d.displayName.upper()} (NEXT LIFE)`
          : `PLAY AS ${d.displayName.upper()}`;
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
      s.button.BackgroundColor3 = on ? C.secondary : C.pill;
    });
    const show = WEAPONS[this.hovered ?? this.chosen[this.editing]];
    this.weaponTip.Text = `${show.displayName}: ${show.role}. ${show.description}`;
    this.choosing.Text = `CHOOSING SLOT ${this.editing + 1}`;
    if (this.shownStats !== show.id) {
      this.shownStats = show.id;
      this.statRow.GetChildren().forEach((c) => c.IsA('Frame') && c.Destroy());
      statPairs(show).forEach(([label, value], i) => {
        const pill = make('Frame', { BackgroundColor3: C.pill, BorderSizePixel: 0, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 24), LayoutOrder: i }, this.statRow);
        corner(pill, 999);
        make('UIPadding', { PaddingLeft: new UDim(0, 10), PaddingRight: new UDim(0, 10) }, pill);
        make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, Padding: new UDim(0, 6), VerticalAlignment: Enum.VerticalAlignment.Center, SortOrder: Enum.SortOrder.LayoutOrder }, pill);
        body(pill, { Text: label, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 20), TextSize: TYPE.min, TextColor3: C.muted, LayoutOrder: 0 });
        title(pill, { Text: value, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 20), TextScaled: false, TextSize: TYPE.small + 1, TextColor3: C.hay, LayoutOrder: 1 });
      });
    }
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
