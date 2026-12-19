import { Players, RunService, Workspace } from '@rbxts/services';
import { ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { itemsIn, slotAttr, type Slot } from 'shared/cosmetics';
import type { Egg } from 'shared/flag';
import type { FarmPlan } from 'shared/mapgen';
import type { Match } from 'shared/match';
import type { ModeDef } from 'shared/modes';
import { remote } from 'shared/net';
import { addAI, AI_ID_BASE, aiPlayers, fighters, removeAI, type AIPlayer, type Fighter } from 'shared/roster';
import type { WeaponId } from 'shared/weapons';
import type { ZoneCircle, ZoneStage } from 'shared/zone';
import { forgetColor, stockBodies } from '../game/characters';
import type { Combat } from '../game/combat';
import { allow } from '../game/limits';
import { custom } from '../game/custom';
import { skillVote } from 'shared/onboarding';
import { aiEase } from 'shared/aim';
import { Brain, SKILL_IDS, type AIWorld, type Skill } from './brain';

/**
 * AI animals (the farm's regulars): they fill every place real players leave empty, so a match
 * is always full, and one steps aside whenever a person joins. They join teams, take damage,
 * get knocked out, score and show in the feed and scoreboards exactly like players.
 *
 * Skill: each player picks Easy, Normal or Hard in the lobby (the AISkill remote); the server
 * plays the level most of them picked (Normal on a tie or with no picks).
 *
 * Studio: a number in the Workspace attribute DevBots caps how many AI animals join (0 for none).
 */
export interface AIHooks {
  match: () => Match;
  mode: () => ModeDef;
  plan: () => FarmPlan | undefined;
  combat: Combat;
  state: Instance;
  teamOf: (f: Fighter) => number;
  eggs: () => Egg[];
  hillTop: () => Vector3 | undefined;
  zone: () => ZoneCircle | undefined;
  zoneNext: () => ZoneStage | undefined;
  /** Put an AI animal into the current match (and spawn it). */
  admit: (ai: AIPlayer) => void;
  /** Take an AI animal out of the current match. */
  leave: (ai: AIPlayer) => void;
}

/** Farther than this from every person, an AI animal steps every other frame. */
const FAR_STUDS = 300;

/** Each AI animal's character: how it fights and how much it shows off (see brain.ts). */
const TEMPERS = ['bold', 'cautious', 'showoff', 'steady'] as const;

/** How likely an AI animal is to wear something in each slot. */
const DRESS: [Slot, number][] = [
  ['hat', 0.55],
  ['face', 0.3],
  ['pattern', 0.45],
  ['jetpack', 0.4],
  ['jetTrail', 0.35],
  ['slideTrail', 0.25],
  ['egg', 0.3],
  ['weaponSkin', 0.35],
  ['knockout', 0.4],
  ['emote', 0.7],
];

/** Something to wear in `slot`: common things most often, legendary ones rarely. */
function wardrobe(slot: Slot): string | undefined {
  const all = itemsIn(slot);
  if (all.size() === 0) return undefined;
  const weight = [8, 4, 1.5, 0.4];
  let total = 0;
  for (const it of all) total += weight[it.rarity] ?? 1;
  let roll = math.random() * total;
  for (const it of all) {
    roll -= weight[it.rarity] ?? 1;
    if (roll <= 0) return it.id;
  }
  return all[0].id;
}

/**
 * AI names by animal, so a pig isn't "Rooster Ruth" or a cow "Henrietta", and nobody takes a
 * hero's own name (Eggbert), plus farm names that suit any animal (playtest #62, #72, #175).
 */
const NAMES: Record<AnimalId, string[]> = {
  Chicken: ['Nugget', 'Drumstick', 'Henrietta', 'Clucky', 'Sir Clucks', 'Pecky', 'Omelette', 'Feathers', 'Rooster Ruth', 'Scramble', 'Yolko Ono', 'Hen Solo', 'Cluck Norris', 'Peckham', 'Eggatha'],
  Pig: ['Porkchop', 'Truffles', 'Hamlet', 'Mudpie', 'Bacon Bits', 'Snortimer', 'Pigwig', 'Wilbert', 'Squealy', 'Hogsworth', 'Oinkster', 'Sausage', 'Gammon', 'Rasher', 'Hammy', 'Chop Suey', 'Steaky', 'Gravy'],
  Cow: ['Bessie', 'Moolissa', 'Daisy', 'Buttercup', 'Clover', 'Moocifer', 'Milkshake', 'Brisket', 'Cud Lightyear', 'Moo Shu', 'Udderly Bob', 'Mooana'],
  Violet: ['Lilac', 'Iris', 'Plum', 'Mauve', 'Juniper', 'Orchid', 'Heather', 'Indigo', 'Amethyst', 'Lavender', 'Hazel', 'Rosie'],
  Flint: ['Slate', 'Ash', 'Cole', 'Onyx', 'Cinder', 'Jasper', 'Rook', 'Grey', 'Sable', 'Wick', 'Harrow', 'Crowley'],
};
const ANY_NAMES = [
  'Waffles', 'Biscuit', 'Hay Day', 'Pickles', 'Tater Tot', 'Sprout', 'Turnip Tom', 'Corn Dog', 'Pumpkin Pie', 'Radish', 'Chili Bean', 'Parsnip', 'Barley',
  'Haystack Hal', 'Tractor Ted', 'Barnaby', 'Fenwick', 'Rusty', 'Dusty', 'Muddy Mae', 'Puddles', 'Wellington', 'Pitchfork', 'Scarecrow', 'Thistle',
];

/** Loadouts the AI animals carry: pairs that cover close and far. */
const KITS: [WeaponId, WeaponId][] = [
  ['EggLauncher', 'CornPopper'],
  ['Thresher', 'PumpkinLobber'],
  ['PeaRailgun', 'SunflowerPip'],
  ['ChiliSizzler', 'BeeZapper'],
  ['Haybaler', 'TurnipSeeker'],
  ['CornPopper', 'BigThump'],
  ['SunflowerPip', 'EggLauncher'],
  ['Thresher', 'Haybaler'],
];
/** Team modes: some carry the Patch Can and water their teammates. */
const MEDIC: [WeaponId, WeaponId] = ['CornPopper', 'PatchCan'];

export class AIDirector {
  private readonly brains = new Map<AIPlayer, Brain>();
  private nextId = 1;
  private fillClock = 0;
  private skillNow: Skill = 'normal';
  private readonly deadSince = new Map<AIPlayer, number>();
  /** How sharp the AI plays this match, from how the people are doing (shared/aim.ts aiEase). */
  private ease = 1;

  private readonly world: AIWorld;

  constructor(private readonly hooks: AIHooks) {
    this.world = {
      phase: () => this.hooks.match().phase,
      mode: () => this.hooks.mode(),
      plan: () => this.hooks.plan(),
      combat: this.hooks.combat,
      teamOf: (f: Fighter) => this.hooks.teamOf(f),
      canHurt: (a: Fighter, v: Fighter) => {
        if (a === v) return false;
        if (!this.hooks.match().player(v.UserId)) return false;
        return this.hooks.mode().teams === 0 || this.hooks.teamOf(a) !== this.hooks.teamOf(v);
      },
      others: () => this.roster,
      eggs: () => this.hooks.eggs(),
      hillTop: () => this.hooks.hillTop(),
      zone: () => this.hooks.zone(),
      zoneNext: () => this.hooks.zoneNext(),
      skill: () => this.skillNow,
      ease: () => this.ease,
    };
    stockBodies(24);
    remote('AISkill').OnServerEvent.Connect((player, skill, chose) => {
      if (!SKILL_IDS.includes(skill as Skill) || !allow(player, 'AISkill', 1, 3)) return;
      player.SetAttribute('AISkill', skill as string);
      // Picked on the buttons, rather than the menu's default (new players count as Easy then).
      if (chose === true) player.SetAttribute('AISkillChosen', true);
      this.tallySkill();
    });
    // A profile arriving tells us whether a player is new.
    const watch = (p: Player) => p.GetAttributeChangedSignal('Matches').Connect(() => this.tallySkill());
    Players.PlayerAdded.Connect(watch);
    for (const p of Players.GetPlayers()) watch(p);
    Players.PlayerRemoving.Connect(() => task.defer(() => this.tallySkill()));
    this.tallySkill();
  }

  private tallySkill(): void {
    const count = new Map<Skill, number>();
    for (const p of Players.GetPlayers()) {
      const raw = p.GetAttribute('AISkill');
      const m = p.GetAttribute('Matches');
      const picked = SKILL_IDS.includes(raw as Skill) ? (raw as Skill) : undefined;
      // A new player who hasn't picked counts for Easy (launch phase 2, item 29).
      const s = skillVote<Skill>(picked, p.GetAttribute('AISkillChosen') === true, typeIs(m, 'number') ? m : 0, 'easy', 'normal');
      count.set(s, (count.get(s) ?? 0) + 1);
    }
    let best: Skill = 'normal';
    let bestN = 0;
    let tie = false;
    for (const s of SKILL_IDS) {
      const n = count.get(s) ?? 0;
      if (n > bestN) {
        best = s;
        bestN = n;
        tie = false;
      } else if (n === bestN && n > 0) tie = true;
    }
    this.skillNow = tie ? 'normal' : best;
    // In a custom match the level is whatever its maker chose.
    const set = custom.match?.ai;
    if (set !== undefined && set !== 'none') this.skillNow = set;
    this.hooks.state.SetAttribute('aiSkill', this.skillNow);
  }

  /** How many animals a match of this mode should have, players and AI together. */
  private wanted(): number {
    const mode = this.hooks.mode();
    // Nobody here to play with them: no AI animals.
    if (Players.GetPlayers().size() === 0 || custom.match?.ai === 'none') return 0;
    // Zombie survival is players against the Rotters: AI teammates come in a later phase.
    if (mode.objective === 'extract') return 0;
    let n = mode.maxPlayers;
    if (RunService.IsStudio()) {
      const cap = Workspace.GetAttribute('DevBots');
      if (typeIs(cap, 'number')) {
        const humans = Players.GetPlayers().size();
        n = math.min(n, humans + math.max(0, math.floor(cap)));
      }
    }
    return n;
  }

  private create(): AIPlayer {
    const used = new Set<string>();
    for (const ai of aiPlayers()) used.add(ai.DisplayName);
    // The animal the AI side has fewest of, so rosters mix (11 pigs of 16, playtest #69).
    const count = new Map<AnimalId, number>();
    for (const ai of aiPlayers()) {
      const a = ai.GetAttribute('Animal') as AnimalId | undefined;
      if (a !== undefined) count.set(a, (count.get(a) ?? 0) + 1);
    }
    let fewest = math.huge;
    for (const id of ANIMAL_IDS) fewest = math.min(fewest, count.get(id) ?? 0);
    const open = ANIMAL_IDS.filter((id) => (count.get(id) ?? 0) === fewest);
    const animal = open[math.random(0, open.size() - 1)];
    // A name that suits it: its own most of the time, a farm name now and then.
    const pool = math.random() < 0.7 ? NAMES[animal] : ANY_NAMES;
    const free = [...NAMES[animal], ...ANY_NAMES].filter((n) => !used.has(n));
    let name = pool[math.random(0, pool.size() - 1)];
    if (used.has(name) && free.size() > 0) name = free[math.random(0, free.size() - 1)];
    if (used.has(name)) name = `${name} ${math.random(2, 99)}`;
    const id = AI_ID_BASE + this.nextId++;
    const teams = this.hooks.mode().teams > 0;
    const kit = teams && math.random() < 0.15 ? MEDIC : KITS[math.random(0, KITS.size() - 1)];
    const attrs: Record<string, AttributeValue> = {
      AI: true,
      Animal: animal,
      Loadout: `${kit[0]},${kit[1]}`,
      Temper: TEMPERS[math.random(0, TEMPERS.size() - 1)],
    };
    // Dressed up like players are: each slot filled now and then, the plainer things most often.
    for (const [slot, chance] of DRESS) {
      if (math.random() >= chance) continue;
      const pick = wardrobe(slot);
      if (pick !== undefined) attrs[slotAttr(slot)] = pick;
    }
    const ai = addAI(id, name, attrs);
    ai.CharacterAdded.Connect((model) => this.attach(ai, model));
    return ai;
  }

  private attach(ai: AIPlayer, model: Model): void {
    this.brains.get(ai)?.destroy();
    this.deadSince.delete(ai);
    task.defer(() => {
      if (ai.Character !== model || !model.Parent) return;
      this.brains.set(ai, new Brain(ai, model, this.world));
    });
  }

  /** Everyone in the match, refreshed each frame (the brains read it many times). */
  private roster: Fighter[] = [];

  /** Follow how the people in the match are doing, a step at a time so it never lurches. */
  private updateEase(): void {
    const m = this.hooks.match();
    let kos = 0;
    let outs = 0;
    for (const p of Players.GetPlayers()) {
      const mp = m?.player(p.UserId);
      if (!mp) continue;
      kos += mp.knockouts;
      outs += mp.deaths;
    }
    const goal = aiEase(kos, outs);
    this.ease += math.clamp(goal - this.ease, -0.05, 0.05);
  }

  /** A new round: every AI animal stays, and is put in the new match by fill(). */
  newRound(): void {
    this.ease = 1;
    for (const [, b] of this.brains) b.destroy();
    this.brains.clear();
    this.far.clear();
    this.owed.clear();
    this.deadSince.clear();
  }

  /** Bring the match up to full with AI animals, or send extras away. */
  fill(): void {
    const m = this.hooks.match();
    if (!m || !this.hooks.plan()) return;
    const mode = this.hooks.mode();
    const want = this.wanted();
    const closed = mode.respawnSeconds < 0 && m.phase === 'live';
    // AI animals from the last round rejoin first.
    for (const ai of aiPlayers()) {
      if (m.player(ai.UserId)) continue;
      if (closed || m.playerCount() >= want) this.dismiss(ai);
      else this.hooks.admit(ai);
    }
    if (!closed) {
      let guard = 0;
      while (m.playerCount() < want && guard++ < 80) {
        const before = m.playerCount();
        this.hooks.admit(this.create());
        if (m.playerCount() === before) break;
      }
    }
    while (m.playerCount() > want && this.makeRoom()) {
      // keep going
    }
  }

  /** Send one AI animal away to free a place: from the bigger team, one already knocked out if possible. */
  makeRoom(): boolean {
    const m = this.hooks.match();
    const mode = this.hooks.mode();
    let pick: AIPlayer | undefined;
    let pickScore = -math.huge;
    for (const ai of aiPlayers()) {
      const mp = m.player(ai.UserId);
      let score = math.random();
      if (mp) {
        if (mode.teams > 0) score += m.teamCount(mp.team) * 10;
        if (!mp.alive) score += 5;
      } else score += 1000;
      if (score > pickScore) {
        pick = ai;
        pickScore = score;
      }
    }
    if (!pick) return false;
    this.dismiss(pick);
    return true;
  }

  private dismiss(ai: AIPlayer): void {
    this.hooks.leave(ai);
    this.brains.get(ai)?.destroy();
    this.brains.delete(ai);
    this.deadSince.delete(ai);
    ai.Character?.Destroy();
    forgetColor(ai.UserId);
    removeAI(ai);
  }

  push(ai: AIPlayer, v: Vector3): void {
    this.brains.get(ai)?.knock(v);
  }

  /**
   * AI animals no person is near (launch phase 6, item 123) think and steer every other frame,
   * with the time saved up, so a 64-animal Barnyard War spends its server time where people can
   * see. Who is near is checked once a second.
   */
  private far = new Set<Brain>();
  private farClock = 0;
  private frame = 0;
  private owed = new Map<Brain, number>();

  private updateFar(): void {
    this.far.clear();
    const people: Vector3[] = [];
    for (const p of Players.GetPlayers()) {
      const r = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      if (r) people.push(r.Position);
    }
    for (const [, b] of this.brains) {
      if (!b.alive()) continue;
      const at = b.root.Position;
      let near = false;
      for (const p of people)
        if (p.sub(at).Magnitude < FAR_STUDS) {
          near = true;
          break;
        }
      if (!near) this.far.add(b);
    }
    // Brains that came near, or are gone, owe nothing.
    for (const [b] of this.owed) if (!this.far.has(b)) this.owed.delete(b);
  }

  step(dt: number): void {
    const now = os.clock();
    this.roster = fighters();
    this.frame++;
    this.farClock += dt;
    if (this.farClock >= 1) {
      this.farClock = 0;
      this.updateFar();
    }
    for (const [ai, b] of this.brains) {
      if (b.alive()) {
        if (this.far.has(b)) {
          const owed = (this.owed.get(b) ?? 0) + dt;
          if ((this.frame + ai.UserId) % 2 === 0) {
            this.owed.set(b, owed);
            continue;
          }
          this.owed.delete(b);
          b.step(owed, now);
        } else b.step(dt, now);
      }
      else {
        // Out for good (battle royale): clear the body away after a while.
        const since = this.deadSince.get(ai);
        if (since === undefined) this.deadSince.set(ai, now);
        else if (now - since > 8 && this.hooks.mode().respawnSeconds < 0) {
          b.destroy();
          this.brains.delete(ai);
          ai.Character?.Destroy();
        }
      }
    }
    this.fillClock += dt;
    if (this.fillClock >= 2) {
      this.fillClock = 0;
      this.fill();
      this.updateEase();
    }
  }
}
