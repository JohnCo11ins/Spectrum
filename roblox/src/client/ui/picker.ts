import { padTabs } from './menus';
import { Players } from '@rbxts/services';
import { heroPortrait } from './portrait';
import { ANIMALS, ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { HEROES_FOOT, HEROES_TOP, heroRows } from 'shared/layout';
import { remote } from 'shared/net';
import { DEFAULT_LOADOUT, WEAPONS, isWeaponId, type WeaponId } from 'shared/weapons';
import {
  BY_JOB, PAIR_NAMES, READY_NAMES, READY_PAIRS, SAVED_PAIRS, SHORT_NAME, WATCH_OUT, WEAPON_JOB, WEAPON_JOBS, WEAPON_JOB_NAMES, compareWeapons, pairGap,
  type WeaponJob, type WeaponPair,
} from 'shared/arsenal';
import { RangeStrip, chosenPair, dressCard, pairCards, savedPairs, weaponJobBadge } from './arms';
import { inputKind, keyLabel } from '../binds';
import { heroStage } from '../pickerStage';
import { animalIcon, weaponCard } from './icons';
import { drawIcon } from './draw';
import { C, TYPE, body, button, calmUi, corner, glass, make, popIn, screen, setSelected, sign, slideIn, stroke, teamColor, title, tween, LAYER } from './style';
import { bar, canvasScale, closeButton, tooltip, type Bar } from './kit';
import { lobbyStatus } from './lobby';
import { ABILITIES } from 'shared/abilities';
import { HEROES, JOB_NAMES, SPOTLIGHT_XP, heroLevel, heroPoints, newHeroRecord, nextTrim, spotlight, teamHint, trimAt } from 'shared/heroes';
import { everyone } from 'shared/roster';
import { latestProfile } from '../onboarding';
import { play } from '../sound';
import { StatBars, TRIM_COLORS, dayNow, jobBadge, trimOf } from './herocard';

/**
 * The hero picker (plan 9.16): a full screen over the 3D barn stage (pickerStage.ts) where the
 * chosen animal stands lit on a turntable. Seed packets down the left for the animals, a wood
 * sign on the right with the hero's role, stats and a tip, a big play button, and the loadout
 * along the bottom: the two weapons you carry and all twelve to choose from, each with its icon.
 */
const player = Players.LocalPlayer;

/** Width of the hero's panel. */
const INFO_W = 360;

export class Picker {
  readonly root: Frame;
  private readonly gui: ScreenGui;
  private readonly stage = heroStage();
  private viewing: AnimalId = 'Chicken';
  private wasOpen = false;
  private closing = 0;
  private readonly packets = new Map<AnimalId, TextButton>();
  private readonly portraits = new Map<AnimalId, ReturnType<typeof heroPortrait>>();
  private readonly heroName: TextLabel;
  private readonly heroRole: TextLabel;
  private readonly info: Frame;
  private readonly jobSpot: Frame;
  private readonly tabs: TextButton[] = [];
  private readonly pages: Frame[];
  private tab = 0;
  private readonly abilitySpot: Frame;
  private readonly abilityName: TextLabel;
  private readonly abilityLine: TextLabel;
  private readonly abilityWait: TextLabel;
  private readonly bars: StatBars;
  private readonly points: TextLabel[] = [];
  private readonly story: TextLabel;
  private readonly likes: TextLabel;
  private readonly rival: TextLabel;
  private readonly mineEdge: UIStroke;
  private readonly mineHead: TextLabel;
  private readonly mineBar: Bar;
  private readonly mineLine: TextLabel;
  private readonly mineNext: TextLabel;
  private readonly team: Frame;
  private readonly teamRow: Frame;
  private readonly teamHintLabel: TextLabel;
  private teamAt = 0;
  private teamKey = '';
  private filled = '';
  private steppedAt = 0;
  private readonly slam: TextLabel;
  private readonly slamScale: UIScale;
  private readonly play: TextButton;
  private readonly chosen: WeaponId[] = [...DEFAULT_LOADOUT];
  private editing = 0;
  private hovered?: WeaponId;
  private readonly slots: { button: TextButton; icon?: Frame; name: TextLabel; shown?: WeaponId }[] = [];
  private readonly chips = new Map<WeaponId, TextButton>();
  private readonly weaponTip: TextLabel;
  private readonly statRow: Frame;
  private shownStats?: string;
  private readonly choosing: TextLabel;
  private readonly filters: [WeaponJob | undefined, TextButton][] = [];
  private filter?: WeaponJob;
  private readonly readies: TextButton[] = [];
  private readonly readyWord: TextLabel;
  private readonly gapNote: TextLabel;
  private readonly detail: Frame;
  private readonly detailScale: UIScale;
  private readonly stripScale: UIScale;
  private readonly detailJob: Frame;
  private readonly detailName: TextLabel;
  /** The weapon the numbers are set against. */
  private readonly detailVs: TextLabel;
  private readonly watch: TextLabel;
  private readonly strip: RangeStrip;
  /** A weapon just picked stays on show a moment (a finger doesn't hover). */
  private lingerUntil = 0;
  private lingerOn?: WeaponId;
  private sent = 0;
  private readonly pairsPage: Frame;
  private pairsKey = '';
  private readonly lane: Frame;
  private readonly laneHint: TextLabel;
  private readonly laneSlots: { button: TextButton; icon?: Frame; name: TextLabel; count: TextLabel; shown?: WeaponId }[] = [];
  private readonly aimLayer: ScreenGui;
  private readonly aimMark: Frame;


  constructor() {
    const canvas = screen('CluckstormPicker', LAYER.picker);
    this.gui = canvas.Parent as ScreenGui;
    this.root = make('Frame', { Size: UDim2.fromScale(1, 1), BackgroundTransparency: 1, Visible: false }, canvas);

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
      // Their job, as the same picture everywhere, and the trim you have earned with them round the portrait.
      const job = jobBadge(id, 22, p);
      job.Position = new UDim2(0, 100, 0.5, 8);
      body(p, { Text: JOB_NAMES[HEROES[id].job].upper(), Position: new UDim2(0, 128, 0.5, 11), Size: UDim2.fromOffset(112, 16), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay });
      if (spotlight(dayNow()) === id) {
        const tag = title(p, { Text: `TODAY +${SPOTLIGHT_XP} XP`, AnchorPoint: new Vector2(0, 0.5), Position: new UDim2(0, 12, 0, 0), Size: UDim2.fromOffset(112, 22), TextScaled: false, TextSize: TYPE.min + 1, BackgroundColor3: C.reward, BackgroundTransparency: 0, TextColor3: C.dark, TextStrokeTransparency: 1, ZIndex: 6 });
        corner(tag, 11);
        tooltip(tag, `Hero of the day: ${SPOTLIGHT_XP} bonus XP for your first match finished as ${ANIMALS[id].displayName}`);
      }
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

    // The hero's panel on the right: who they are, what they can do, and how they compare.
    const info = glass('Frame', this.root, { Name: 'Info', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -30, 0, HEROES_TOP), Size: UDim2.fromOffset(INFO_W, 374) });
    this.info = info;
    this.heroName = title(info, { Position: UDim2.fromOffset(62, 10), Size: UDim2.fromOffset(INFO_W - 80, 32), TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left });
    this.heroRole = title(info, { Position: UDim2.fromOffset(62, 42), Size: UDim2.fromOffset(INFO_W - 80, 18), TextScaled: false, TextSize: TYPE.small + 1, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
    this.jobSpot = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(16, 14), Size: UDim2.fromOffset(40, 40) }, info);
    (['ABILITY', 'ABOUT', 'PAIRS'] as const).forEach((name, i) => {
      const b = button(info, { Text: name, Position: UDim2.fromOffset(16 + i * 110, 68), Size: UDim2.fromOffset(102, 28) }, C.secondary);
      make('UITextSizeConstraint', { MaxTextSize: 14 }, b);
      b.Activated.Connect(() => (this.tab = i));
      this.tabs.push(b);
    });
    const page = (name: string) => make('Frame', { Name: name, BackgroundTransparency: 1, Position: UDim2.fromOffset(16, 104), Size: new UDim2(1, -32, 1, -112) }, info);
    const w = INFO_W - 32;
    // The ability first, with a button to see it done on the stage.
    const what = page('Ability');
    const box = make('Frame', { BackgroundColor3: C.pill, BackgroundTransparency: 0.15, BorderSizePixel: 0, Size: UDim2.fromOffset(w, 78) }, what);
    corner(box, 10);
    this.abilitySpot = make('Frame', { BackgroundColor3: C.secondary, BorderSizePixel: 0, Position: UDim2.fromOffset(10, 10), Size: UDim2.fromOffset(44, 44) }, box);
    corner(this.abilitySpot, 22);
    this.abilityWait = body(box, { Position: UDim2.fromOffset(4, 56), Size: UDim2.fromOffset(56, 16), TextScaled: false, TextSize: TYPE.min, TextColor3: C.muted });
    this.abilityName = title(box, { Position: UDim2.fromOffset(64, 7), Size: UDim2.fromOffset(w - 148, 18), TextScaled: false, TextSize: TYPE.small + 3, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
    this.abilityLine = body(box, { Position: UDim2.fromOffset(64, 29), Size: UDim2.fromOffset(w - 70, 47), TextScaled: false, TextSize: TYPE.small, TextWrapped: true, TextColor3: C.cream, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top });
    const see = button(box, { Text: 'SEE IT', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -6, 0, 4), Size: UDim2.fromOffset(70, 20) }, C.cream);
    make('UITextSizeConstraint', { MaxTextSize: 13 }, see);
    see.Activated.Connect(() => this.stage.demoAbility());
    this.bars = new StatBars(what, 0, 88, w, 22, 'Chicken');
    for (let i = 0; i < 4; i++) {
      const y = 180 + i * 20;
      const sign = drawIcon(what, i < 2 ? 'star' : 'cross', 12, i < 2 ? C.good : C.bad);
      sign.AnchorPoint = new Vector2(0, 0);
      sign.Position = UDim2.fromOffset(2, y + 3);
      this.points.push(body(what, { Position: UDim2.fromOffset(22, y), Size: UDim2.fromOffset(w - 22, 18), TextScaled: false, TextSize: TYPE.small, TextColor3: C.cream, TextXAlignment: Enum.TextXAlignment.Left, TextTruncate: Enum.TextTruncate.AtEnd }));
    }
    // Who they are, and how far you have come with them.
    const about = page('About');
    this.story = body(about, { Size: UDim2.fromOffset(w, 104), TextScaled: false, TextSize: TYPE.small + 2, TextWrapped: true, TextColor3: C.cream, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top });
    this.likes = body(about, { Position: UDim2.fromOffset(0, 110), Size: UDim2.fromOffset(w, 18), TextScaled: false, TextSize: TYPE.small + 1, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, TextTruncate: Enum.TextTruncate.AtEnd });
    this.rival = body(about, { Position: UDim2.fromOffset(0, 130), Size: UDim2.fromOffset(w, 18), TextScaled: false, TextSize: TYPE.small + 1, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
    const mine = make('Frame', { BackgroundColor3: C.pill, BackgroundTransparency: 0.15, BorderSizePixel: 0, Position: UDim2.fromOffset(0, 160), Size: UDim2.fromOffset(w, 98) }, about);
    corner(mine, 10);
    this.mineEdge = stroke(mine, C.cream, 2, 0.4);
    this.mineHead = title(mine, { Position: UDim2.fromOffset(12, 8), Size: UDim2.fromOffset(w - 24, 18), TextScaled: false, TextSize: TYPE.small + 2, TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left });
    this.mineBar = bar(mine, { Position: UDim2.fromOffset(12, 32), Size: UDim2.fromOffset(w - 24, 10) }, C.hay, 0);
    this.mineLine = body(mine, { Position: UDim2.fromOffset(12, 48), Size: UDim2.fromOffset(w - 24, 18), TextScaled: false, TextSize: TYPE.small, TextColor3: C.cream, TextXAlignment: Enum.TextXAlignment.Left });
    this.mineNext = body(mine, { Position: UDim2.fromOffset(12, 70), Size: UDim2.fromOffset(w - 24, 18), TextScaled: false, TextSize: TYPE.small, TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Left });
    this.pairsPage = page('Pairs');
    this.pages = [what, about, this.pairsPage];

    // Your team along the top: who is playing what, and one gentle hint (AAA audit 5.14).
    this.team = make('Frame', { Name: 'Team', BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, -35, 0, HEROES_TOP), Size: UDim2.fromOffset(500, 84), Visible: false }, this.root);
    this.teamRow = make('Frame', { BackgroundTransparency: 1, Size: new UDim2(1, 0, 0, 56) }, this.team);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Center, Padding: new UDim(0, 6), SortOrder: Enum.SortOrder.LayoutOrder }, this.teamRow);
    this.teamHintLabel = title(this.team, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 60), Size: UDim2.fromOffset(0, 22), AutomaticSize: Enum.AutomaticSize.X, TextScaled: false, TextSize: TYPE.small + 1, TextColor3: C.hay, BackgroundColor3: C.pill, BackgroundTransparency: 0.15, TextStrokeTransparency: 1 });
    corner(this.teamHintLabel, 11);
    make('UIPadding', { PaddingLeft: new UDim(0, 14), PaddingRight: new UDim(0, 14) }, this.teamHintLabel);

    this.play = button(this.root, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -30, 0, HEROES_TOP + 382), Size: UDim2.fromOffset(INFO_W - 112, 62) });
    const tryThem = button(this.root, { Text: 'TRY THEM', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -30 - INFO_W + 104, 0, HEROES_TOP + 382), Size: UDim2.fromOffset(104, 62) }, C.secondary);
    make('UITextSizeConstraint', { MaxTextSize: 18 }, tryThem);
    tooltip(tryThem, 'Shoot at three dummies with the two weapons you have picked');
    tryThem.Activated.Connect(() => this.startPractice());
    // Locked in: the hero's name lands across the middle (5.16).
    this.slam = title(canvas, { Name: 'Slam', Visible: false, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.62), Size: UDim2.fromOffset(900, 110), TextColor3: C.hay, ZIndex: 30 });
    this.slamScale = make('UIScale', {}, this.slam);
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
      this.lockIn();
    });

    // Loadout along the bottom.
    [this.chosen[0], this.chosen[1]] = chosenPair();
    const strip = glass('Frame', this.root, { AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -10), Size: UDim2.fromOffset(1000, 170) });
    this.stripScale = make('UIScale', {}, strip);
    for (let i = 0; i < 2; i++) {
      // A dark slot holding the weapon's own card (UI audit C24), its number in the corner.
      const b = make('TextButton', { BackgroundColor3: C.pill, AutoButtonColor: false, Text: '', Position: UDim2.fromOffset(14, 12 + i * 76), Size: UDim2.fromOffset(224, 70) }, strip);
      corner(b, 10);
      make('UIStroke', { Name: 'Edge', Thickness: 2, Color: C.cream, Transparency: 0.75, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, b);
      const num = title(b, { Text: `${i + 1}`, Position: UDim2.fromOffset(7, 6), Size: UDim2.fromOffset(16, 18), TextColor3: C.light, TextStrokeTransparency: 1, ZIndex: 9 });
      make('UIStroke', { Thickness: 2, Color: C.dark, ApplyStrokeMode: Enum.ApplyStrokeMode.Contextual }, num);
      const name = title(b, { Position: UDim2.fromOffset(112, 8), Size: UDim2.fromOffset(106, 34), TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left, TextWrapped: true, TextScaled: true });
      make('UITextSizeConstraint', { MaxTextSize: 18 }, name);
      b.Activated.Connect(() => (this.editing = i));
      b.MouseEnter.Connect(() => (this.hovered = this.chosen[i]));
      b.MouseLeave.Connect(() => (this.hovered = undefined));
      this.slots.push({ button: b, name });
    }
    // Which slot a pick goes into, said out loud on the slot itself (UI audit C25).
    this.choosing = title(strip, { Text: 'CHANGING', Size: UDim2.fromOffset(92, 20), TextScaled: false, TextSize: TYPE.small, TextColor3: C.dark, BackgroundColor3: C.hay, BackgroundTransparency: 0, TextStrokeTransparency: 1, ZIndex: 12 });
    corner(this.choosing, 999);

    this.gapNote = title(strip, { AnchorPoint: new Vector2(0, 0.5), Position: UDim2.fromOffset(14, 0), Size: UDim2.fromOffset(150, 20), TextScaled: false, TextSize: TYPE.small, TextColor3: C.dark, BackgroundColor3: C.warn, BackgroundTransparency: 0, TextStrokeTransparency: 1, ZIndex: 12, Visible: false });
    corner(this.gapNote, 999);

    // What each is for: press a job to pick those out (AAA audit 6.4).
    (['all', ...WEAPON_JOBS] as const).forEach((job, i) => {
      const x = i === 0 ? 250 : 250 + 48 + (i - 1) * 100;
      const b = button(strip, { Text: '', Position: UDim2.fromOffset(x, 9), Size: UDim2.fromOffset(i === 0 ? 42 : 94, 26) }, C.secondary);
      if (job !== 'all')
        for (const [name, ink] of [['Mark', C.hay], ['MarkOn', C.dark]] as const) {
          const mark = drawIcon(b, job, 16, ink, C.secondary);
          mark.Name = name;
          mark.AnchorPoint = new Vector2(0, 0.5);
          mark.Position = new UDim2(0, 0, 0.5, 0);
        }
      title(b, { Name: 'Word', Text: job === 'all' ? 'ALL' : WEAPON_JOB_NAMES[job].upper(), AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, job === 'all' ? 0 : 10, 0.5, 0), Size: UDim2.fromOffset(80, 18), TextScaled: false, TextSize: TYPE.small, TextColor3: C.light, ZIndex: b.ZIndex + 2 });
      b.Activated.Connect(() => (this.filter = job === 'all' || this.filter === job ? undefined : job));
      this.filters.push([job === 'all' ? undefined : job, b]);
    });
    // A good pair in one press (6.2), and a word when the two you have leave a hole.
    this.readyWord = title(strip, { Text: 'GOOD PAIRS', Position: UDim2.fromOffset(700, 9), Size: UDim2.fromOffset(88, 26), TextScaled: false, TextSize: TYPE.small, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
    READY_NAMES.forEach((name, i) => {
      const b = button(strip, { Text: name, Position: UDim2.fromOffset(792 + i * 66, 9), Size: UDim2.fromOffset(62, 26) }, C.hay);
      make('UITextSizeConstraint', { MaxTextSize: 14 }, b);
      tooltip(b, () => {
        const [p, q] = READY_PAIRS[this.viewing][i];
        return `${WEAPONS[p].displayName} and ${WEAPONS[q].displayName}`;
      });
      b.Activated.Connect(() => this.equip(READY_PAIRS[this.viewing][i]));
      this.readies.push(b);
    });

    BY_JOB.forEach((id, i) => {
      const col = i % 6;
      const row = math.floor(i / 6);
      const chip = make('TextButton', { BackgroundColor3: C.cream, AutoButtonColor: false, Text: '', Position: UDim2.fromOffset(250 + col * 123, 42 + row * 62), Size: UDim2.fromOffset(117, 57) }, strip);
      make('UIStroke', { Name: 'Edge', Thickness: 2, Color: C.dark, Transparency: 0.6, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, chip);
      corner(chip, 14);
      // Each weapon on a little card in its own colour, its short name along the foot at a size
      // anyone can read (6.3), and what it's for in the corner.
      const card = weaponCard(id, 117, 57, chip, false);
      card.ZIndex = 1;
      const word = title(chip, { Text: SHORT_NAME[id], AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 7, 1, -2), Size: new UDim2(1, -12, 0, 18), TextScaled: false, TextSize: 17, TextStrokeTransparency: 1, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 8 });
      // A firm dark edge, so white reads on the yellow cards too.
      make('UIStroke', { Thickness: 2, Color: C.dark, ApplyStrokeMode: Enum.ApplyStrokeMode.Contextual }, word);
      const job = weaponJobBadge(id, 20, chip);
      job.Position = UDim2.fromOffset(4, 4);
      const dim = make('Frame', { Name: 'Dim', BackgroundColor3: C.dark, BackgroundTransparency: 0.35, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), ZIndex: 10, Visible: false }, chip);
      corner(dim, 14);
      // Hover, controller focus or a touch all show its card (UI audit C27).
      chip.MouseEnter.Connect(() => (this.hovered = id));
      chip.MouseLeave.Connect(() => this.hovered === id && (this.hovered = undefined));
      chip.SelectionGained.Connect(() => (this.hovered = id));
      chip.SelectionLost.Connect(() => this.hovered === id && (this.hovered = undefined));
      chip.Activated.Connect(() => {
        const other = 1 - this.editing;
        // Picking what the other slot holds swaps the two.
        const pair: [WeaponId, WeaponId] = [this.chosen[0], this.chosen[1]];
        if (pair[other] === id) pair[other] = pair[this.editing];
        pair[this.editing] = id;
        this.editing = other;
        this.wear(pair);
        popIn(chip);
        this.lingerUntil = os.clock() + 3;
        this.lingerOn = id;
        // Show it in action on the stage behind.
        this.stage.demo(id);
      });
      this.chips.set(id, chip);
    });

    // The weapon under the pointer, over the stage: its numbers against the one it would replace
    // (6.1), where it works best (6.5) and what beats it (6.20).
    const card = glass('Frame', this.root, { Name: 'WeaponDetail', AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, -54, 1, -188), Size: UDim2.fromOffset(590, 144), Visible: false, ZIndex: 14 });
    this.detail = card;
    this.detailScale = make('UIScale', {}, card);
    this.detailJob = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(14, 10), Size: UDim2.fromOffset(28, 28), ZIndex: 15 }, card);
    this.detailName = title(card, { Position: UDim2.fromOffset(50, 10), Size: UDim2.fromOffset(300, 26), TextScaled: false, TextSize: TYPE.heading, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 15 });
    this.detailVs = title(card, { Position: UDim2.fromOffset(250, 16), Size: UDim2.fromOffset(104, 18), TextScaled: false, TextSize: TYPE.small, TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Right, ZIndex: 15 });
    this.weaponTip = body(card, { Position: UDim2.fromOffset(14, 77), Size: UDim2.fromOffset(562, 36), TextScaled: false, TextSize: TYPE.small + 1, TextWrapped: true, TextColor3: C.cream, TextYAlignment: Enum.TextYAlignment.Center, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 15 });
    this.watch = body(card, { Position: UDim2.fromOffset(14, 118), Size: UDim2.fromOffset(562, 18), TextScaled: false, TextSize: TYPE.small + 1, TextTruncate: Enum.TextTruncate.AtEnd, TextColor3: C.warn, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 15 });
    this.strip = new RangeStrip(card, 210);
    this.strip.frame.Position = UDim2.fromOffset(366, 12);
    this.strip.frame.ZIndex = 15;
    this.statRow = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(12, 46), Size: UDim2.fromOffset(566, 26), ZIndex: 15 }, card);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, Padding: new UDim(0, 6), VerticalAlignment: Enum.VerticalAlignment.Center, SortOrder: Enum.SortOrder.LayoutOrder }, this.statRow);

    // Next door to shoot at dummies (6.6).
    const lane = make('Frame', { Name: 'Practice', BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), Visible: false }, canvas);
    this.lane = lane;
    const sign2 = sign(lane, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 12), Size: UDim2.fromOffset(460, 78) }, 2);
    title(sign2, { Text: 'TRY THEM OUT', Position: UDim2.fromOffset(16, 6), Size: new UDim2(1, -32, 0, 36), TextColor3: C.hay });
    this.laneHint = body(sign2, { Position: UDim2.fromOffset(16, 46), Size: new UDim2(1, -32, 0, 22), TextScaled: false, TextSize: TYPE.body });
    const back = button(lane, { Text: 'BACK', AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 30, 1, -24), Size: UDim2.fromOffset(150, 56) }, C.hay);
    back.Activated.Connect(() => this.leavePractice());
    for (let i = 0; i < 2; i++) {
      const b = make('TextButton', { BackgroundColor3: C.pill, AutoButtonColor: false, Text: '', AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, i === 0 ? -108 : 108, 1, -24), Size: UDim2.fromOffset(206, 66) }, lane);
      corner(b, 12);
      make('UIStroke', { Name: 'Edge', Thickness: 2, Color: C.cream, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, b);
      const words = title(b, { Position: UDim2.fromOffset(104, 8), Size: UDim2.fromOffset(96, 24), TextScaled: false, TextSize: 17, TextXAlignment: Enum.TextXAlignment.Left });
      const count = title(b, { Name: 'Count', Position: UDim2.fromOffset(104, 32), Size: UDim2.fromOffset(96, 26), TextScaled: false, TextSize: 20, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
      b.Activated.Connect(() => this.stage.range.take(this.chosen[i]));
      this.laneSlots.push({ button: b, name: words, count });
    }
    // The aim, where the pointer is: measured in real pixels, so on a layer of its own.
    const aimLayer = make('ScreenGui', { Name: 'PracticeAim', ResetOnSpawn: false, IgnoreGuiInset: true, ScreenInsets: Enum.ScreenInsets.None, DisplayOrder: LAYER.picker, Enabled: false }, this.gui.Parent);
    this.aimLayer = aimLayer;
    this.aimMark = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Size: UDim2.fromOffset(44, 44) }, aimLayer);
    drawIcon(this.aimMark, 'crosshair', 44, C.light, C.dark);
  }

  /** Carry these two: kept here, sent on, and shown in hand. */
  private wear(pair: WeaponPair): void {
    this.chosen[0] = pair[0];
    this.chosen[1] = pair[1];
    const stamp = ++this.sent;
    // Quick picks go out as one, so the last is never lost to the server's limit on how often.
    task.delay(0.25, () => stamp === this.sent && remote('Loadout').FireServer(this.chosen[0], this.chosen[1]));
  }

  private equip(pair: WeaponPair): void {
    this.wear(pair);
    this.editing = 0;
    play('swap');
    for (const s of this.slots) popIn(s.button);
  }

  /** The three saved spots for this hero (6.7). */
  private fillPairs(): void {
    const saved = savedPairs(this.viewing);
    const key = `${this.viewing}:${latestProfile.serial}:${this.chosen.join(',')}`;
    if (key === this.pairsKey) return;
    this.pairsKey = key;
    this.pairsPage.ClearAllChildren();
    const w = INFO_W - 32;
    body(this.pairsPage, { Text: `Keep three pairs for ${ANIMALS[this.viewing].displayName}. They are on the card while you wait to come back, too.`, Size: UDim2.fromOffset(w, 36), TextScaled: false, TextSize: TYPE.small, TextWrapped: true, TextColor3: C.cream, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top });
    for (let i = 0; i < SAVED_PAIRS; i++) {
      const p = saved[i];
      const row = make('Frame', { BackgroundColor3: C.pill, BackgroundTransparency: 0.15, BorderSizePixel: 0, Position: UDim2.fromOffset(0, 42 + i * 74), Size: UDim2.fromOffset(w, 68) }, this.pairsPage);
      corner(row, 10);
      const on = p !== undefined && p.weapons.every((x) => this.chosen.includes(x));
      if (on) stroke(row, C.hay, 2);
      const spot = i + 1;
      if (p) {
        const name = button(row, { Text: PAIR_NAMES[p.name], Position: UDim2.fromOffset(8, 6), Size: UDim2.fromOffset(112, 24) }, C.secondary);
        make('UITextSizeConstraint', { MaxTextSize: 14 }, name);
        tooltip(name, 'Press to change the name');
        name.Activated.Connect(() => remote('Pair').FireServer('name', this.viewing, spot));
        const cards = pairCards(row, p.weapons, 54, 30);
        cards.Position = UDim2.fromOffset(8, 34);
      } else body(row, { Text: 'Empty', Position: UDim2.fromOffset(14, 0), Size: new UDim2(0, 100, 1, 0), TextScaled: false, TextSize: TYPE.body, TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Left });
      if (p && !on) {
        const use = button(row, { Text: 'USE', AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, -114, 0.5, 0), Size: UDim2.fromOffset(74, 40) }, C.hay);
        make('UITextSizeConstraint', { MaxTextSize: 17 }, use);
        use.Activated.Connect(() => this.equip(p.weapons));
      } else if (on) title(row, { Text: 'IN HAND', AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, -16, 0.5, 0), Size: UDim2.fromOffset(78, 20), TextScaled: false, TextSize: TYPE.small, TextColor3: C.hay });
      const save = button(row, { Text: p ? 'REPLACE' : 'SAVE THESE', AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, -8, 0.5, 0), Size: UDim2.fromOffset(98, 40) }, C.secondary);
      make('UITextSizeConstraint', { MaxTextSize: 14 }, save);
      save.Visible = !on;
      save.Activated.Connect(() => remote('Pair').FireServer('save', this.viewing, spot, this.chosen[0], this.chosen[1]));
    }
  }

  // ---- next door ----

  practising(): boolean {
    return this.stage.range.active;
  }

  private startPractice(): void {
    this.stage.practise([...this.chosen]);
  }

  leavePractice(): void {
    this.stage.endPractice();
    // Came straight here from the lobby: straight back to it.
    if (lobbyStatus.practice) {
      lobbyStatus.practice = false;
      lobbyStatus.loadout = false;
    }
  }

  private stepPractice(): void {
    const on = this.practising();
    this.lane.Visible = on;
    this.aimLayer.Enabled = on;
    if (!on) return;
    const st = this.stage.range.status;
    this.aimMark.Position = UDim2.fromOffset(st.aim.X, st.aim.Y);
    const kind = inputKind();
    this.laneHint.Text = kind === 'touch' ? 'Touch a dummy to shoot it' : kind === 'pad' ? `Right stick to aim, ${keyLabel('fire')} to shoot, ${keyLabel('cycle')} to swap` : `Point, then ${keyLabel('fire')} to shoot. ${keyLabel('slot1')} and ${keyLabel('slot2')} to swap, ${keyLabel('reload')} to reload`;
    this.laneSlots.forEach((s, i) => {
      const id = this.chosen[i];
      if (s.shown !== id) {
        s.shown = id;
        s.icon?.Destroy();
        s.icon = weaponCard(id, 92, 54, s.button, false, false);
        s.icon.Position = UDim2.fromOffset(6, 6);
        s.name.Text = SHORT_NAME[id];
      }
      const held = st.weapon === id;
      const edge = s.button.FindFirstChild('Edge') as UIStroke;
      edge.Color = held ? C.hay : C.cream;
      edge.Transparency = held ? 0 : 0.75;
      s.count.Text = held ? (st.reloading ? 'LOADING' : `${st.ammo}/${WEAPONS[id].magazine}`) : `PRESS ${i + 1}`;
      if (!held && kind !== 'keys') s.count.Text = '';
    });
  }

  /** The card over the stage for the weapon being looked at. */
  private stepDetail(): void {
    const id = this.hovered ?? (os.clock() < this.lingerUntil ? this.lingerOn : undefined);
    this.detail.Visible = id !== undefined;
    if (!id) return;
    // Narrow screens: it shrinks to fit between the heroes and the panel.
    const room = this.root.AbsoluteSize.X / math.max(0.1, canvasScale(this.root.Parent as Frame)) - 290 - INFO_W - 40;
    this.detailScale.Scale = math.clamp(room / 590, 0.6, 1);
    const against = this.chosen.includes(id) ? undefined : this.chosen[this.editing];
    const key = `${id}:${against}`;
    if (this.shownStats === key) return;
    this.shownStats = key;
    const show = WEAPONS[id];
    this.detailJob.ClearAllChildren();
    weaponJobBadge(id, 28, this.detailJob);
    this.detailName.Text = show.displayName.upper();
    this.weaponTip.Text = show.description;
    this.detailVs.Text = against ? `vs ${SHORT_NAME[against]}` : '';
    this.watch.Text = `Watch out for ${WATCH_OUT[id]}`;
    this.strip.show(id);
    this.statRow.GetChildren().forEach((c) => c.IsA('GuiObject') && c.Destroy());
    compareWeapons(show, against ? WEAPONS[against] : undefined).forEach((r, i) => {
      const pill = make('Frame', { BackgroundColor3: C.pill, BorderSizePixel: 0, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 26), LayoutOrder: i, ZIndex: 15 }, this.statRow);
      corner(pill, 999);
      make('UIPadding', { PaddingLeft: new UDim(0, 10), PaddingRight: new UDim(0, 10) }, pill);
      make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, Padding: new UDim(0, 6), VerticalAlignment: Enum.VerticalAlignment.Center, SortOrder: Enum.SortOrder.LayoutOrder }, pill);
      body(pill, { Text: r.label, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 20), TextScaled: false, TextSize: TYPE.min + 1, TextColor3: C.muted, LayoutOrder: 0, ZIndex: 16 });
      title(pill, { Text: r.value, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 20), TextScaled: false, TextSize: TYPE.small + 2, TextColor3: C.light, LayoutOrder: 1, ZIndex: 16 });
      // Better or worse in words of colour and an arrow, so it reads without the colour.
      if (r.diff !== '') {
        const arrow = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(12, 12), LayoutOrder: 2, ZIndex: 16 }, pill);
        drawIcon(arrow, r.better ? 'up' : 'down', 12, r.better ? C.good : C.bad);
        title(pill, { Text: r.diff, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 20), TextScaled: false, TextSize: TYPE.small + 1, TextColor3: r.better ? C.good : C.bad, LayoutOrder: 3, ZIndex: 16 });
      }
    });
  }

  /** Chosen: the menu clears at once, the hero cheers in a flare of light and the name lands; half a second and you're away. */
  private lockIn(): void {
    this.closing = os.clock() + 0.5;
    this.stage.celebrate();
    play('heroLock');
    this.root.Visible = false;
    this.slam.Text = ANIMALS[this.viewing].displayName.upper();
    this.slam.Visible = true;
    this.slamScale.Scale = calmUi() ? 1 : 1.9;
    tween(this.slamScale, new TweenInfo(0.16, Enum.EasingStyle.Quad, Enum.EasingDirection.In), { Scale: 1 });
  }

  /** The panel's words, rebuilt only when the hero, the one being played or your record changes. */
  private fillHero(current: AnimalId | undefined): void {
    const id = this.viewing;
    const key = `${id}:${current}:${latestProfile.serial}:${this.tab}`;
    if (key === this.filled) return;
    this.filled = key;
    const h = HEROES[id];
    const ab = ABILITIES[id];
    this.heroName.Text = ANIMALS[id].displayName.upper();
    this.heroRole.Text = JOB_NAMES[h.job].upper();
    this.jobSpot.ClearAllChildren();
    jobBadge(id, 40, this.jobSpot);
    this.tabs.forEach((b, i) => setSelected(b, i === this.tab));
    this.pages.forEach((p, i) => (p.Visible = i === this.tab));
    this.abilitySpot.FindFirstChild('Icon')?.Destroy();
    drawIcon(this.abilitySpot, ab.id, 28, C.light, C.secondary);
    this.abilityName.Text = ab.name.upper();
    this.abilityWait.Text = `${ab.cooldown} SEC`;
    this.abilityLine.Text = ab.line;
    this.bars.show(id, current);
    [...h.good, ...h.weak].forEach((t, i) => (this.points[i].Text = t));
    this.story.Text = h.story;
    this.likes.Text = `Likes: ${h.likes}`;
    this.rival.Text = `Rival: ${ANIMALS[h.rival].displayName}`;
    const rec = latestProfile.view?.profile.heroes[id] ?? newHeroRecord();
    const lv = heroLevel(heroPoints(rec));
    this.mineHead.Text = `YOUR ${ANIMALS[id].displayName.upper()}: LEVEL ${lv.level}`;
    this.mineBar.set(lv.into / lv.need);
    this.mineEdge.Color = TRIM_COLORS[trimAt(lv.level)];
    this.mineLine.Text = `${math.floor(rec.time / 60)} min  ·  ${rec.matches} ${rec.matches === 1 ? 'match' : 'matches'}  ·  ${rec.wins} ${rec.wins === 1 ? 'win' : 'wins'}  ·  ${rec.kos} ${rec.kos === 1 ? 'knockout' : 'knockouts'}`;
    const up = nextTrim(lv.level);
    this.mineNext.Text = up ? `${up[0] === 'bronze' ? 'Bronze' : up[0] === 'silver' ? 'Silver' : 'Gold'} trim at level ${up[1]}` : 'Gold trim: as far as it goes';
  }

  /** Your team's heroes and weapons while you choose. */
  private stepTeam(team: number): void {
    if (os.clock() < this.teamAt) return;
    this.teamAt = os.clock() + 0.5;
    const mates = team >= 0 ? everyone().filter((p) => p.GetAttribute('Team') === team && p.GetAttribute('Spectating') !== true) : [];
    const shown = mates.size() >= 2 && !lobbyStatus.open;
    this.team.Visible = shown;
    if (!shown) return;
    const rank = (p: Player) => (p === player ? 0 : p.GetAttribute('AI') === true ? 2 : 1);
    mates.sort((a, b) => rank(a) < rank(b));
    const of = (p: Player): AnimalId => (p === player ? this.viewing : (ANIMAL_IDS.find((id) => id === (p.GetAttribute('Animal') ?? p.Character?.GetAttribute('Animal'))) ?? 'Chicken'));
    const guns = (p: Player): string[] => {
      if (p === player) return [...this.chosen];
      const raw = p.GetAttribute('Loadout');
      return typeIs(raw, 'string') ? raw.split(',') : [...DEFAULT_LOADOUT];
    };
    const list = mates.map((p) => ({ p, hero: of(p), weapons: guns(p) }));
    const hint = teamHint(list);
    this.teamHintLabel.Visible = hint !== undefined;
    this.teamHintLabel.Text = hint ?? '';
    const key = list.map((m) => `${m.p.UserId}${m.hero}${m.weapons.join('/')}`).join(',');
    if (key === this.teamKey) return;
    this.teamKey = key;
    this.teamRow.GetChildren().forEach((c) => c.IsA('Frame') && c.Destroy());
    list.forEach((m, i) => {
      if (i >= 8) return;
      const cell = make('Frame', { BackgroundColor3: C.pill, BackgroundTransparency: 0.2, BorderSizePixel: 0, LayoutOrder: i, Size: UDim2.fromOffset(56, 56) }, this.teamRow);
      corner(cell, 10);
      if (m.p === player) stroke(cell, C.hay, 2);
      const face = animalIcon(m.hero, 34, cell);
      face.Position = UDim2.fromOffset(3, 2);
      const job = jobBadge(m.hero, 17, cell);
      job.Position = UDim2.fromOffset(37, 3);
      const names: string[] = [];
      m.weapons.forEach((w, j) => {
        if (!isWeaponId(w) || j > 1) return;
        names.push(WEAPONS[w].displayName);
        const g = weaponCard(w, 25, 16, cell, false, false);
        g.Position = UDim2.fromOffset(2 + j * 27, 38);
      });
      tooltip(cell, `${m.p === player ? 'You' : m.p.DisplayName}: ${ANIMALS[m.hero].displayName}, ${JOB_NAMES[HEROES[m.hero].job].lower()}${names.size() > 0 ? `. ${names.join(' and ')}` : ''}`);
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
    // Locked in, the menu is already gone and only the name is up.
    this.root.Visible = open && !this.slam.Visible && !this.practising() && !lobbyStatus.practice;
    this.gui.Enabled = open;
    if (!open) this.slam.Visible = false;
    if (!open) this.aimLayer.Enabled = false;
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
      // Changed on the respawn card or in the lobby since.
      [this.chosen[0], this.chosen[1]] = chosenPair();
      if (current) {
        this.viewing = current;
        this.stage.show(current);
      }
      for (const [, p] of this.packets) slideIn(p, 'left');
      if (lobbyStatus.practice) task.defer(() => lobbyStatus.practice && this.startPractice());
    }
    this.wasOpen = true;
    if (team >= 0) this.stage.tint(teamColor(team));
    const mine = current ?? ANIMAL_IDS.find((id) => id === player.GetAttribute('Animal'));
    const d = ANIMALS[this.viewing];
    this.fillHero(mine);
    const now = os.clock();
    this.bars.step(math.min(0.1, now - this.steppedAt));
    this.steppedAt = now;
    this.stepTeam(team);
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
      const trim = trimOf(player, id);
      edge.Color = on ? C.hay : (trim ?? C.cream);
      edge.Transparency = on ? 0 : trim ? 0.25 : 0.75;
      edge.Thickness = on ? 3 : 2;
      (p.FindFirstChild('Star') as Frame).Visible = id === mine;
      this.portraits.get(id)?.pick(on);
    }
    this.slots.forEach((s, i) => {
      const id = this.chosen[i];
      if (s.shown !== id) {
        s.shown = id;
        s.icon?.Destroy();
        s.icon = weaponCard(id, 96, 54, s.button, false, false);
        s.icon.Position = UDim2.fromOffset(6, 8);
        dressCard(s.icon, id);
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
    this.choosing.Position = UDim2.fromOffset(128, 58 + this.editing * 76);
    // A window narrower than the strip shrinks it rather than cutting off its ends.
    this.stripScale.Scale = math.min(1, (this.root.AbsoluteSize.X / math.max(0.1, canvasScale(this.root.Parent as Frame)) - 20) / 1000);
    this.stepDetail();
    this.stepPractice();
    if (this.tab === 2) this.fillPairs();
    for (const [job, b] of this.filters) {
      const on = job === this.filter;
      setSelected(b, on);
      (b.FindFirstChild('Word') as TextLabel).TextColor3 = on ? C.dark : C.light;
      const mark = b.FindFirstChild('Mark') as Frame | undefined;
      if (mark) mark.Visible = !on;
      const markOn = b.FindFirstChild('MarkOn') as Frame | undefined;
      if (markOn) markOn.Visible = on;
    }
    const gap = pairGap(this.chosen[0], this.chosen[1]);
    this.readyWord.Text = gap ? 'TRY A PAIR' : 'GOOD PAIRS';
    this.gapNote.Visible = gap !== undefined;
    this.gapNote.Text = gap ?? '';
    this.readies.forEach((b, i) => setSelected(b, READY_PAIRS[this.viewing][i].every((id) => this.chosen.includes(id))));
    for (const [id, chip] of this.chips) {
      const slot = this.chosen.indexOf(id);
      chip.BackgroundColor3 = slot >= 0 ? Color3.fromRGB(255, 226, 140) : C.cream;
      const edge = chip.FindFirstChild('Edge') as UIStroke;
      // Picked: a thick gold edge. The rest: a thin dark one.
      edge.Color = slot >= 0 ? C.hay : C.dark;
      edge.Thickness = slot >= 0 ? 4 : 2;
      edge.Transparency = slot >= 0 ? 0 : 0.5;
      (chip.FindFirstChild('Dim') as Frame).Visible = this.filter !== undefined && WEAPON_JOB[id] !== this.filter;
    }
    return true;
  }
}
