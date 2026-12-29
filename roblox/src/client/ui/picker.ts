import { lockerStatus, padTabs } from './menus';
import { Players } from '@rbxts/services';
import { heroPortrait } from './portrait';
import { ANIMALS, ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { HEROES_FOOT, HEROES_TOP, heroRows, phoneHeroRows } from 'shared/layout';
import { PHONE_ROOM } from 'shared/uifit';
import { remote } from 'shared/net';
import { WEAPONS, isWeaponId, type WeaponId } from 'shared/weapons';
import { FALLBACK_KIT, slotName, kitOf } from 'shared/kits';
import { SHORT_NAME, WATCH_OUT, compareWeapons } from 'shared/arsenal';
import { RangeStrip, dressCard, weaponJobBadge } from './arms';
import { inputKind, keyLabel } from '../binds';
import { heroStage } from '../pickerStage';
import { animalIcon, weaponCard } from './icons';
import { drawIcon } from './draw';
import { C, TYPE, body, button, calmUi, corner, glass, make, popIn, screen, setSelected, sign, slideIn, stroke, teamColor, title, tween, LAYER, phoneMenus } from './style';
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
/** A phone gets a layout of its own (launch audit): narrower columns, three short pages and no team row. */
const ph = phoneMenus();
const INFO_W = ph ? 300 : 360;
const INFO_H = ph ? 276 : 374;
const TOP = ph ? 64 : HEROES_TOP;
const EDGE = ph ? 14 : 30;
const HERO_W = ph ? 188 : 250;
/** The strip along the bottom with the hero's two weapons. */
const STRIP_W = ph ? 264 : 380;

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
  /** The two weapons of the hero being looked at: their kit, main first. */
  private readonly chosen: WeaponId[] = [...FALLBACK_KIT];
  private hovered?: WeaponId;
  private readonly slots: { button: TextButton; icon?: Frame; name: TextLabel; shown?: WeaponId }[] = [];
  private readonly weaponTip: TextLabel;
  private readonly statRow: Frame;
  private shownStats?: string;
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
  private readonly lane: Frame;
  private readonly laneHint: TextLabel;
  private readonly laneSlots: { button: TextButton; icon?: Frame; name: TextLabel; count: TextLabel; shown?: WeaponId }[] = [];
  private readonly aimLayer: ScreenGui;
  private readonly aimMark: Frame;


  constructor() {
    const canvas = screen('CluckstormPicker', LAYER.picker, false, 0, undefined, PHONE_ROOM);
    this.gui = canvas.Parent as ScreenGui;
    this.root = make('Frame', { Size: UDim2.fromScale(1, 1), BackgroundTransparency: 1, Visible: false }, canvas);

    // The title on a plate of its own, so it reads on any stage (UI audit C32), with a way out (C31).
    const head = sign(this.root, { AnchorPoint: new Vector2(0.5, 0), Position: ph ? new UDim2(0.5, -56, 0, 8) : new UDim2(0.5, 0, 0, 12), Size: ph ? UDim2.fromOffset(230, 44) : UDim2.fromOffset(420, 56) }, 2);
    title(head, { Text: 'HERO SELECT', Position: UDim2.fromOffset(16, 6), Size: new UDim2(1, -32, 1, -12), TextColor3: C.hay });
    closeButton(this.root, { Position: new UDim2(1, -EDGE, 0, ph ? 8 : 18), Size: UDim2.fromOffset(48, 48) }, () => this.close());

    // Animals: seed packets down the left.
    // They share the height between the top of the screen and the loadout strip, however many there are.
    const column = make('Frame', { Name: 'Heroes', BackgroundTransparency: 1, Position: UDim2.fromOffset(EDGE, TOP), Size: new UDim2(0, HERO_W, 1, ph ? -TOP - 8 : -HEROES_TOP - HEROES_FOOT) }, this.root);
    const [pitch, tall] = ph ? phoneHeroRows(ANIMAL_IDS.size()) : heroRows(ANIMAL_IDS.size());
    const face = tall - (ph ? 8 : 16);
    const textX = ph ? face + 18 : 100;
    ANIMAL_IDS.forEach((id, i) => {
      const p = glass('TextButton', column, { AnchorPoint: new Vector2(0, 0.5), Position: new UDim2(0, 0, 0.5, (i - (ANIMAL_IDS.size() - 1) / 2) * pitch), Size: UDim2.fromOffset(HERO_W, tall) });
      const icon = heroPortrait(id, face, p, C.dark);
      icon.frame.Position = ph ? UDim2.fromOffset(8, 4) : UDim2.fromOffset(12, 8);
      this.portraits.set(id, icon);
      title(p, { Text: ANIMALS[id].displayName.upper(), AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, textX, 0.5, ph ? 1 : 6), Size: UDim2.fromOffset(HERO_W - textX - 10, math.min(28, tall / 2 - 4)), TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left });
      // Their job, as the same picture everywhere, and the trim you have earned with them round the portrait.
      const job = jobBadge(id, ph ? 18 : 22, p);
      job.Position = new UDim2(0, textX, 0.5, ph ? 3 : 8);
      body(p, { Text: JOB_NAMES[HEROES[id].job].upper(), Position: new UDim2(0, textX + (ph ? 23 : 28), 0.5, ph ? 4 : 11), Size: UDim2.fromOffset(ph ? 90 : 112, 16), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay });
      if (spotlight(dayNow()) === id) {
        const tag = title(p, { Text: ph ? `+${SPOTLIGHT_XP} XP` : `TODAY +${SPOTLIGHT_XP} XP`, AnchorPoint: new Vector2(0, 0.5), Position: new UDim2(0, ph ? 4 : 12, 0, ph ? -5 : 0), Size: UDim2.fromOffset(ph ? 66 : 112, ph ? 18 : 22), TextScaled: false, TextSize: TYPE.min + 1, BackgroundColor3: C.reward, BackgroundTransparency: 0, TextColor3: C.dark, TextStrokeTransparency: 1, ZIndex: 6 });
        corner(tag, 11);
        tooltip(tag, `Hero of the day: ${SPOTLIGHT_XP} bonus XP for your first match finished as ${ANIMALS[id].displayName}`);
      }
      // Which hero you're playing now: a gold tag on the packet's top edge (UI audit C23).
      const star = make('Frame', { Name: 'Star', BackgroundColor3: C.hay, BorderSizePixel: 0, AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, ph ? -4 : -12, 0, ph ? -5 : 0), Size: ph ? UDim2.fromOffset(84, 20) : UDim2.fromOffset(112, 26), Visible: false, ZIndex: 5 }, p);
      corner(star, 999);
      title(star, { Text: 'PLAYING', Position: UDim2.fromOffset(ph ? 22 : 30, 0), Size: new UDim2(1, ph ? -28 : -38, 1, 0), TextColor3: C.dark, TextStrokeTransparency: 1, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 6 });
      const mark = drawIcon(star, 'star', ph ? 14 : 18, C.dark);
      mark.AnchorPoint = new Vector2(0, 0.5);
      mark.Position = new UDim2(0, ph ? 5 : 8, 0.5, 0);
      p.Activated.Connect(() => {
        this.viewing = id;
        this.stage.show(id);
        popIn(p);
      });
      this.packets.set(id, p);
    });

    // The hero's panel on the right: who they are, what they can do, and how they compare.
    const info = glass('Frame', this.root, { Name: 'Info', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -EDGE, 0, TOP), Size: UDim2.fromOffset(INFO_W, INFO_H) });
    this.info = info;
    this.heroName = title(info, { Position: UDim2.fromOffset(62, ph ? 8 : 10), Size: UDim2.fromOffset(INFO_W - 80, ph ? 26 : 32), TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left });
    this.heroRole = title(info, { Position: UDim2.fromOffset(62, ph ? 34 : 42), Size: UDim2.fromOffset(INFO_W - 80, 18), TextScaled: false, TextSize: TYPE.small + 1, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
    this.jobSpot = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(16, ph ? 10 : 14), Size: UDim2.fromOffset(40, 40) }, info);
    (ph ? ['ABILITY', 'STATS', 'ABOUT'] : ['ABILITY', 'ABOUT']).forEach((name, i) => {
      const b = button(info, { Text: name, Position: ph ? UDim2.fromOffset(12 + i * 94, 58) : UDim2.fromOffset(16 + i * 110, 68), Size: ph ? UDim2.fromOffset(88, 38) : UDim2.fromOffset(102, 28) }, C.secondary);
      make('UITextSizeConstraint', { MaxTextSize: ph ? 16 : 14 }, b);
      b.Activated.Connect(() => (this.tab = i));
      this.tabs.push(b);
    });
    const page = (name: string) => make('Frame', { Name: name, BackgroundTransparency: 1, Position: UDim2.fromOffset(ph ? 12 : 16, 104), Size: new UDim2(1, ph ? -24 : -32, 1, -112) }, info);
    const w = INFO_W - (ph ? 24 : 32);
    // The ability first, with a button to see it done on the stage.
    const what = page('Ability');
    const box = make('Frame', { BackgroundColor3: C.pill, BackgroundTransparency: 0.15, BorderSizePixel: 0, Size: UDim2.fromOffset(w, ph ? 84 : 78) }, what);
    corner(box, 10);
    this.abilitySpot = make('Frame', { BackgroundColor3: C.secondary, BorderSizePixel: 0, Position: UDim2.fromOffset(10, 10), Size: UDim2.fromOffset(44, 44) }, box);
    corner(this.abilitySpot, 22);
    this.abilityWait = body(box, { Position: UDim2.fromOffset(4, 56), Size: UDim2.fromOffset(56, 16), TextScaled: false, TextSize: TYPE.min, TextColor3: C.muted });
    this.abilityName = title(box, { Position: UDim2.fromOffset(64, 7), Size: UDim2.fromOffset(w - 148, 18), TextScaled: false, TextSize: ph ? 16 : TYPE.small + 3, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
    this.abilityLine = body(box, { Position: UDim2.fromOffset(64, ph ? 34 : 29), Size: UDim2.fromOffset(w - 70, 47), TextScaled: false, TextSize: TYPE.small, TextWrapped: true, TextColor3: C.cream, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top });
    const see = button(box, { Text: 'SEE IT', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -6, 0, 4), Size: ph ? UDim2.fromOffset(76, 30) : UDim2.fromOffset(70, 20) }, C.cream);
    make('UITextSizeConstraint', { MaxTextSize: 13 }, see);
    see.Activated.Connect(() => this.stage.demoAbility());
    // How they compare: under the ability, or on a page of its own on a phone.
    const stats = ph ? page('Stats') : what;
    this.bars = new StatBars(stats, 0, ph ? 0 : 88, w, ph ? 20 : 22, 'Chicken');
    for (let i = 0; i < 4; i++) {
      const y = (ph ? 90 : 180) + i * (ph ? 19 : 20);
      const sign = drawIcon(what, i < 2 ? 'star' : 'cross', 12, i < 2 ? C.good : C.bad);
      sign.AnchorPoint = new Vector2(0, 0);
      sign.Position = UDim2.fromOffset(2, y + 3);
      this.points.push(body(what, { Position: UDim2.fromOffset(22, y), Size: UDim2.fromOffset(w - 22, 18), TextScaled: false, TextSize: TYPE.small, TextColor3: C.cream, TextXAlignment: Enum.TextXAlignment.Left, TextTruncate: Enum.TextTruncate.AtEnd }));
    }
    // Who they are, and how far you have come with them.
    const about = page('About');
    this.story = body(about, { Size: UDim2.fromOffset(w, ph ? 122 : 104), TextScaled: false, TextSize: ph ? TYPE.small : TYPE.small + 2, TextWrapped: true, TextColor3: C.cream, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top });
    this.likes = body(about, { Position: UDim2.fromOffset(0, ph ? 126 : 110), Size: UDim2.fromOffset(w, 18), TextScaled: false, TextSize: TYPE.small + 1, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, TextTruncate: Enum.TextTruncate.AtEnd });
    this.rival = body(about, { Position: UDim2.fromOffset(0, ph ? 146 : 130), Size: UDim2.fromOffset(w, 18), TextScaled: false, TextSize: TYPE.small + 1, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
    const mine = make('Frame', { BackgroundColor3: C.pill, BackgroundTransparency: 0.15, BorderSizePixel: 0, Position: UDim2.fromOffset(0, ph ? 84 : 160), Size: UDim2.fromOffset(w, ph ? 80 : 98) }, ph ? stats : about);
    corner(mine, 10);
    this.mineEdge = stroke(mine, C.cream, 2, 0.4);
    this.mineHead = title(mine, { Position: UDim2.fromOffset(12, ph ? 5 : 8), Size: UDim2.fromOffset(w - 24, 18), TextScaled: false, TextSize: TYPE.small + 2, TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left });
    this.mineBar = bar(mine, { Position: UDim2.fromOffset(12, ph ? 26 : 32), Size: UDim2.fromOffset(w - 24, ph ? 8 : 10) }, C.hay, 0);
    this.mineLine = body(mine, { Position: UDim2.fromOffset(12, ph ? 38 : 48), Size: UDim2.fromOffset(w - 24, 18), TextScaled: false, TextSize: TYPE.small, TextColor3: C.cream, TextXAlignment: Enum.TextXAlignment.Left });
    this.mineNext = body(mine, { Position: UDim2.fromOffset(12, ph ? 57 : 70), Size: UDim2.fromOffset(w - 24, 18), TextScaled: false, TextSize: TYPE.small, TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Left });
    this.pages = ph ? [what, stats, about] : [what, about];

    // Your team along the top: who is playing what, and one gentle hint (AAA audit 5.14).
    this.team = make('Frame', { Name: 'Team', BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, ph ? -56 : -35, 0, TOP), Size: UDim2.fromOffset(500, 84), Visible: false }, this.root);
    this.teamRow = make('Frame', { BackgroundTransparency: 1, Size: new UDim2(1, 0, 0, 56), Visible: !ph }, this.team);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Center, Padding: new UDim(0, 6), SortOrder: Enum.SortOrder.LayoutOrder }, this.teamRow);
    this.teamHintLabel = title(this.team, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, ph ? 0 : 60), Size: UDim2.fromOffset(0, 22), AutomaticSize: Enum.AutomaticSize.X, TextScaled: false, TextSize: ph ? TYPE.small : TYPE.small + 1, TextColor3: C.hay, BackgroundColor3: C.pill, BackgroundTransparency: 0.15, TextStrokeTransparency: 1 });
    corner(this.teamHintLabel, 11);
    make('UIPadding', { PaddingLeft: new UDim(0, 14), PaddingRight: new UDim(0, 14) }, this.teamHintLabel);

    this.play = button(this.root, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -EDGE, 0, TOP + INFO_H + 8), Size: UDim2.fromOffset(INFO_W - (ph ? 100 : 112), 62) });
    const tryThem = button(this.root, { Text: 'TRY THEM', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -EDGE - INFO_W + (ph ? 92 : 104), 0, TOP + INFO_H + 8), Size: UDim2.fromOffset(ph ? 92 : 104, 62) }, C.secondary);
    make('UITextSizeConstraint', { MaxTextSize: 18 }, tryThem);
    tooltip(tryThem, "Shoot at three dummies with this hero's two weapons");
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

    // The hero's own two weapons along the bottom (hero kits, Dec 2026): a main weapon and a pistol.
    const strip = glass('Frame', this.root, { AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, ph ? -56 : 0, 1, -10), Size: UDim2.fromOffset(STRIP_W, ph ? 92 : 170) });
    this.stripScale = make('UIScale', {}, strip);
    for (let i = 0; i < 2; i++) {
      // A dark slot holding the weapon's own card (UI audit C24), its number in the corner.
      const b = make('TextButton', { BackgroundColor3: C.pill, AutoButtonColor: false, Text: '', Position: ph ? UDim2.fromOffset(8 + i * 126, 8) : UDim2.fromOffset(14, 12 + i * 76), Size: ph ? UDim2.fromOffset(122, 76) : UDim2.fromOffset(STRIP_W - 28, 70) }, strip);
      corner(b, 10);
      make('UIStroke', { Name: 'Edge', Thickness: 2, Color: C.cream, Transparency: 0.75, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, b);
      const num = title(b, { Text: `${i + 1}`, Position: UDim2.fromOffset(7, 6), Size: UDim2.fromOffset(16, 18), TextColor3: C.light, TextStrokeTransparency: 1, ZIndex: 9 });
      make('UIStroke', { Thickness: 2, Color: C.dark, ApplyStrokeMode: Enum.ApplyStrokeMode.Contextual }, num);
      title(b, { Name: 'Slot', Text: slotName(FALLBACK_KIT, i), Position: UDim2.fromOffset(112, 8), Size: new UDim2(1, -118, 0, 16), TextScaled: false, TextSize: TYPE.small, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, Visible: !ph });
      const name = ph
        ? title(b, { AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 4, 1, -4), Size: new UDim2(1, -8, 0, 18), TextColor3: C.light, TextScaled: true })
        : title(b, { Position: UDim2.fromOffset(112, 26), Size: new UDim2(1, -118, 0, 36), TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left, TextWrapped: true, TextScaled: true });
      make('UITextSizeConstraint', { MaxTextSize: ph ? 15 : 18 }, name);
      // Hover, controller focus or a touch all show its card (UI audit C27).
      b.MouseEnter.Connect(() => (this.hovered = this.chosen[i]));
      b.MouseLeave.Connect(() => (this.hovered = undefined));
      b.SelectionGained.Connect(() => (this.hovered = this.chosen[i]));
      b.SelectionLost.Connect(() => (this.hovered = undefined));
      b.Activated.Connect(() => {
        this.lingerUntil = os.clock() + 3;
        this.lingerOn = this.chosen[i];
        // Show it in action on the stage behind.
        this.stage.demo(this.chosen[i]);
      });
      this.slots.push({ button: b, name });
    }

    // The weapon under the pointer, over the stage: its numbers against the one it would replace
    // (6.1), where it works best (6.5) and what beats it (6.20).
    const card = glass('Frame', this.root, { Name: 'WeaponDetail', AnchorPoint: new Vector2(0.5, 1), Position: ph ? new UDim2(0.5, 0, 1, -108) : new UDim2(0.5, -54, 1, -188), Size: UDim2.fromOffset(590, 144), BackgroundTransparency: ph ? 0.04 : 0.25, Visible: false, ZIndex: 14 });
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
    const sign2 = sign(lane, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, ph ? 6 : 0, 0, 12), Size: UDim2.fromOffset(ph ? 390 : 460, 78) }, 2);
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
    // The Locker's window shows your hero on the stage, not the lane: opening it ends the practice.
    if (lockerStatus.open) return this.leavePractice();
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
    const room = this.root.AbsoluteSize.X / math.max(0.1, canvasScale(this.root.Parent as Frame)) - (ph ? 20 : 290 + INFO_W + 40);
    this.detailScale.Scale = math.clamp(room / 590, 0.6, 1);
    const key = id;
    if (this.shownStats === key) return;
    this.shownStats = key;
    const show = WEAPONS[id];
    this.detailJob.ClearAllChildren();
    weaponJobBadge(id, 28, this.detailJob);
    this.detailName.Text = show.displayName.upper();
    this.weaponTip.Text = show.description;
    this.detailVs.Text = slotName(this.chosen, this.chosen.indexOf(id));
    this.watch.Text = `Watch out for ${WATCH_OUT[id]}`;
    this.strip.show(id);
    this.statRow.GetChildren().forEach((c) => c.IsA('GuiObject') && c.Destroy());
    compareWeapons(show).forEach((r, i) => {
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
    const list = mates.map((p) => ({ p, hero: of(p), weapons: [...kitOf(of(p))] as string[] }));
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
    // Out of the way of the Locker: its window looks through to the stage.
    this.root.Visible = open && !lockerStatus.open && !this.slam.Visible && !this.practising() && !lobbyStatus.practice;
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
    // The weapons are the hero's own: they follow whoever is being looked at.
    [this.chosen[0], this.chosen[1]] = kitOf(this.viewing);
    this.slots.forEach((s, i) => {
      const id = this.chosen[i];
      if (s.shown !== id) {
        s.shown = id;
        s.icon?.Destroy();
        s.icon = ph ? weaponCard(id, 86, 48, s.button, false, false) : weaponCard(id, 96, 54, s.button, false, false);
        s.icon.Position = ph ? UDim2.fromOffset(18, 4) : UDim2.fromOffset(6, 8);
        dressCard(s.icon, id);
      }
      s.name.Text = WEAPONS[id].displayName.upper();
      const slot = s.button.FindFirstChild('Slot');
      if (slot && slot.IsA('TextLabel')) slot.Text = slotName(this.chosen, i);
    });
    // A window narrower than the strip shrinks it rather than cutting off its ends.
    this.stripScale.Scale = math.min(1, (this.root.AbsoluteSize.X / math.max(0.1, canvasScale(this.root.Parent as Frame)) - 20) / STRIP_W);
    this.stepDetail();
    this.stepPractice();
    return true;
  }
}
