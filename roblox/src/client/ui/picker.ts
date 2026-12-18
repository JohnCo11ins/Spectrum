import { padTabs } from './menus';
import { Players } from '@rbxts/services';
import { heroPortrait } from './portrait';
import { ANIMALS, ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { HEROES_FOOT, HEROES_TOP, heroRows } from 'shared/layout';
import { remote } from 'shared/net';
import { DEFAULT_LOADOUT, WEAPONS, WEAPON_IDS, isWeaponId, weaponStats, type WeaponDef, type WeaponId } from 'shared/weapons';
import { heroStage } from '../pickerStage';
import { animalIcon, weaponCard } from './icons';
import { drawIcon } from './draw';
import { C, TYPE, body, button, calmUi, corner, glass, make, popIn, screen, setSelected, sign, slideIn, stroke, teamColor, title, tween, LAYER } from './style';
import { bar, closeButton, tooltip, type Bar } from './kit';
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
  private shownStats?: WeaponId;
  private readonly choosing: TextLabel;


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
    (['ABILITY', 'ABOUT'] as const).forEach((name, i) => {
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
    this.pages = [what, about];

    // Your team along the top: who is playing what, and one gentle hint (AAA audit 5.14).
    this.team = make('Frame', { Name: 'Team', BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, -35, 0, HEROES_TOP), Size: UDim2.fromOffset(500, 84), Visible: false }, this.root);
    this.teamRow = make('Frame', { BackgroundTransparency: 1, Size: new UDim2(1, 0, 0, 56) }, this.team);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Center, Padding: new UDim(0, 6), SortOrder: Enum.SortOrder.LayoutOrder }, this.teamRow);
    this.teamHintLabel = title(this.team, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 60), Size: UDim2.fromOffset(0, 22), AutomaticSize: Enum.AutomaticSize.X, TextScaled: false, TextSize: TYPE.small + 1, TextColor3: C.hay, BackgroundColor3: C.pill, BackgroundTransparency: 0.15, TextStrokeTransparency: 1 });
    corner(this.teamHintLabel, 11);
    make('UIPadding', { PaddingLeft: new UDim(0, 14), PaddingRight: new UDim(0, 14) }, this.teamHintLabel);

    this.play = button(this.root, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -30, 0, HEROES_TOP + 382), Size: UDim2.fromOffset(INFO_W, 62) });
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
    this.root.Visible = open && !this.slam.Visible;
    this.gui.Enabled = open;
    if (!open) this.slam.Visible = false;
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
