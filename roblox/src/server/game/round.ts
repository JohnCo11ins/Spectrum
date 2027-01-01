import { AnalyticsService, CollectionService, Players, RunService, Workspace } from '@rbxts/services';
import {
  dropEggs,
  moveCarried,
  newEgg,
  stepEggs,
  touchEggs,
  type Egg,
  type EggEvent,
  CARRYING_ATTR,
  EGG_GUARD_ATTR,
  EGG_GUARD_SECONDS,
} from 'shared/flag';
import { HILL_CONTESTED, HILL_RADIUS, hillRate, startHill, stepHill, type HillState } from 'shared/hill';
import { HOME_BARN, type Biome, heightAt, homeBarnFloor, planFarm, type FarmPlan, type Spot } from 'shared/mapgen';
import { planMountain } from 'shared/mountain';
import { planCity } from 'shared/city';
import { MOODS, type CityMood } from 'shared/citylife';
import { BadEggMode } from './badegg';
import { BLAST_REACH } from 'shared/badegg';
import { listenForRolls } from './roll';
import { HILL_SHIELD_SECONDS } from 'shared/horde';
import { HordeMode } from './horde';
import { COUNTDOWN_SECONDS, Match, NO_TEAM, SHIELD_ATTR, SPAWN_SHIELD_SECONDS, type MatchEvent } from 'shared/match';
import { MODES, MODE_IDS, onFoot, type ModeDef, type ModeId } from 'shared/modes';
import { matchState, remote, TEAM_COLORS } from 'shared/net';
import { TEAM_NAMES } from 'shared/sides';
import { weldArt } from '../world/dress';
import { plantHillStakes, tintHillStakes } from '../world/hillring';
import { Rng } from 'shared/rng';
import {
  outsideZone,
  planZone,
  startZone,
  stepZone,
  type ZoneCircle,
  type ZoneStage,
} from 'shared/zone';
import { SkyClock } from '../world/lighting';
import { buildProps } from '../world/props';
import { buildTerrain } from '../world/terrain';
import { freshBreath } from '../world/breathe';
import { fixFlicker } from '../world/zfix';
import { ANIMAL_IDS } from 'shared/animals';
import { spawnAIAnimal, spawnAnimal } from './characters';
import { aiPlayers, asFighter, asPlayer, fighterById, fighters, isAI, type Fighter } from 'shared/roster';
import { AIDirector } from '../ai/director';
import { Combat, CREDIT_SECONDS, inCombat, loadoutOf } from './combat';
import { tallyPick, tallyRotter } from 'shared/balance';
import { MoveGuard } from './guard';
import { Announcer, serverNow } from './announcer';
import { Loot } from './loot';
import { clearBases, dressBases } from '../world/bases';
import { allow } from './limits';
import { custom } from './custom';
import { customHour, customMood } from 'shared/custom';
import { canStartHere } from 'shared/cityrooms';
import { cityRoom, noteRound, startCityRooms, toFarm } from './cityrooms';
import { BIG_MODES, avoidBigModes } from 'shared/onboarding';
import { funnelStep } from './funnel';
import { friendTeam, friendsHere } from './social';
import { captured, leavingMatch } from './events';
import { MomentLog, momentWords, type MomentKind } from 'shared/moments';
import { LAST_NOUN, rankResults, type ResultRow } from 'shared/results';
import { YARD, YARD_ATTR, YARD_TURN, freePlot, plotAt } from 'shared/yard';
import { PLAYLISTS, holds, isPickable, shortened, tally, winningPlaylist, type PlaylistId } from 'shared/playlists';

/**
 * One round after another: pick a mode, grow a new farm from a fresh seed, run the match with
 * its objective, show the winner, repeat. All the rules live in shared/; this file connects them
 * to Roblox: characters, parts, attributes and remotes.
 */

/** How far under the ground surface an animal must be before it is put back on top. */
const UNDERGROUND = 20;
// Long enough to read your match, XP and challenges and choose what's next (UX audit E1). It's
// cut short once everyone has pressed PLAY AGAIN. The first few seconds are the last blow in slow
// motion and the Cluck of the Match (AAA audit 8.13, 8.14).
const END_SCREEN_SECONDS = 30;
const STATE_HZ = 10;
/** AI animals let go per frame at GO, so a full farm doesn't start moving all in one frame. */
const RELEASES_PER_FRAME = 8;
/** Seconds after a farm is built, or the first PLAY, before the countdown runs: every screen is still dark (client/ui/fade.ts). */
const SETTLE_SECONDS = 1.2;
const BR_DROP_HEIGHT = 260;
/** Studs kept between new animals at their spawns (playtest #15, #42, #179). */
const SPAWN_GAP = 7;
/** How far a new animal's first view should run before it meets a hill or a wall. */
const SPAWN_VIEW = 60;
/** The crop-duster (battle royale): height it flies at and its speed, studs a second. */
const PLANE_HEIGHT = 240;
const PLANE_SPEED = 110;
/** Team score milestones, as shares of the score to win (plan 10.13). */
const MILESTONES = [0.25, 0.5, 0.75];

/** Seconds between zone updates sent to clients. */
const ZONE_SEND_EVERY = 0.25;

export class Rounds {
  private mode!: ModeDef;
  private match!: Match;
  private plan!: FarmPlan;
  private rng = new Rng(1);
  private claims: { at: Vector3; t: number }[] = [];
  private modeIndex = 0;
  private readonly state = matchState();
  private readonly sky = new SkyClock(this.state);
  private readonly feed = remote('Feed');
  private readonly guard = new MoveGuard();
  private readonly combat: Combat;
  /** Zombie survival: the chopper left with nobody on the pad. */
  private leftBehind = false;
  /** Zombie survival: lost because the radio beacon went dark. */
  private beaconDark = false;
  /** Last Chopper Out (zombie survival): the Rotters, fence and rescue on Chopper Hill. */
  private readonly horde = new HordeMode(this.state, {
    killed: (by) => {
      const mp = this.match?.player(by.UserId);
      if (!mp || this.match.phase !== 'live') return;
      mp.knockouts++;
      mp.score++;
    },
    rescued: (saved) => {
      this.leftBehind = !saved;
      this.handleMatchEvents(this.match.endRescue(saved));
    },
    beaconLost: () => {
      // Already over (everyone went down in the last moments): that was the reason, not this.
      if (this.match?.phase !== 'live') return;
      this.beaconDark = true;
      this.handleMatchEvents(this.match.endRescue(false));
    },
    lives: () => this.match?.lives ?? 0,
    say: (text) => this.broadcast(text),
    hurryBack: (seconds) => {
      for (const id of this.match.hurryBack(seconds)) fighterById(id)?.SetAttribute('RespawnAt', serverNow() + seconds);
    },
    drop: (land, up, tier, taken) => this.loot.dropAt(land, up, tier, taken),
    tally: (by, weaponId, dealt, ko) => tallyRotter(this.combat.balance.tally, weaponId, isAI(by), dealt, ko),
  });
  /** Bad Egg: the rounds inside the match, the egg, and planting and defusing (server/game/badegg.ts). */
  private readonly bad = new BadEggMode(this.state, {
    broadcast: (text) => this.broadcast(text),
    fired: (f) => this.combat.firedAt(f),
    moment: (f, kind) => this.noteMoment(f, kind),
    won: (team, by, how, attackers) => {
      if (this.match.phase === 'live') noteRound(team === attackers ? 'attack' : 'defend', how);
      this.handleMatchEvents(this.winRound(team, by));
    },
    points: (f, n) => {
      const mp = this.match.player(f.UserId);
      if (mp) mp.score += n;
    },
    next: () => this.nextBadEggRound(),
    go: () => this.startBadEggRound(),
    boom: (at) => this.combat.wreck(at, BLAST_REACH),
  });
  /** People who pressed PLAY mid-round (Bad Egg), watching until the next one. */
  private readonly seats = new Set<Player>();
  /** The team each person was last on, so somebody who drops out comes back to it. */
  private readonly teamWas = new Map<number, number>();
  /** Everyone is about to be put in place together: no bodies made one by one. */
  private seating = false;
  private stateClock = 0;
  private zoneTick = 0;
  private endTimer = 0;
  private rescueClock = 0;
  /** Seconds the match has had no person playing in it. */
  private emptyFor = 0;
  /** Players who pressed PLAY AGAIN on this result screen. */
  private readonly again = new Set<number>();
  private roundSerial = 0;
  /** True while a new farm is being built over several frames. */
  private building = false;

  // Objectives (only the current mode's are set).
  private zoneStages: ZoneStage[] = [];
  private zone?: ZoneCircle;
  /** When the zone attributes were last sent (os.clock), or -1 to send at once. */
  private zoneSent = -1;
  /** Team last told it scores double on the haystack (-1 none). */
  private hillBoost = -1;
  private hill?: HillState;
  private hillMarker?: BasePart;
  private eggs: Egg[] = [];
  private eggParts: BasePart[] = [];

  private readonly news = new Announcer();
  /** The best stretch of anyone's match so far, for the Cluck of the Match. */
  private readonly moments = new MomentLog();
  /** The last knockout or capture, in server time: what the match ended on, if it ended on one. */
  private lastBlow?: { who: number; victim: number; at: number };
  private readonly loot: Loot;
  private readonly ai: AIDirector;
  /** The crop-duster's pass over the farm at the start of a battle royale. */
  private planeLine?: { from: Vector3; to: Vector3 };
  /** Whose body is being made right now. */
  private readonly spawning = new Set<Fighter>();
  /** Whose hero was changed before the start, waiting for a new body. */
  private readonly swapping = new Set<Player>();
  /** The countdown waits until then (os.clock). */
  private settleUntil = 0;
  /** Team milestones already announced this round. */
  private milestones = new Set<string>();

  constructor() {
    listenForRolls(() => this.bad.fighting() && onFoot(this.mode));
    this.combat = new Combat({
      splat: (p) => this.news.splat(p),
      felled: (a, _v, head, saved) => {
        this.noteMoment(a, 'ko');
        if (head) this.noteMoment(a, 'head');
        if (saved) this.noteMoment(a, 'save');
      },
      canHurt: (a, v) => {
        if (!this.match || this.match.phase !== 'live') return false;
        // Nobody is hurt in the practice yard.
        if (a.GetAttribute(YARD_ATTR) !== undefined || v.GetAttribute(YARD_ATTR) !== undefined) return false;
        // Between rounds nothing hurts: the point is already won.
        if (this.bad.active() && !this.bad.fighting()) return false;
        if (a === v) return true;
        if (this.mode.teams === 0) return true;
        return this.teamOf(a) !== this.teamOf(v);
      },
      isAlly: (a, v) => a !== v && this.mode.teams > 0 && this.teamOf(a) === this.teamOf(v),
      // The knockback a client was just sent shouldn't trip the move check.
      knocked: (p) => {
        const real = asPlayer(p);
        if (real) this.guard.grace(real, 1.2);
      },
      pushAI: (ai, v) => this.ai.push(ai, v),
      horde: () => (this.horde.active() ? this.horde : undefined),
      onFoot: () => onFoot(this.mode),
    });
    this.loot = new Loot(this.combat, (land) => {
      this.flyPlane(this.plotPlane(land), 0);
      this.news.banner('gold', 'SUPPLY DROP!');
      this.broadcast('A supply drop is coming down. Look for the smoke!');
    });
    this.ai = new AIDirector({
      match: () => this.match,
      mode: () => this.mode,
      plan: () => (this.building ? undefined : this.plan),
      combat: this.combat,
      state: this.state,
      teamOf: (f) => this.teamOf(f),
      eggs: () => this.eggs,
      badEgg: () => this.bad.rules,
      hillTop: () => (this.hill ? this.hillTop() : undefined),
      zone: () => this.zone,
      zoneNext: () => (this.zone ? this.zoneStages[math.min(this.zone.stage, this.zoneStages.size() - 1)] : undefined),
      admit: (ai) => this.admit(ai),
      leave: (ai) => this.leaveMatch(ai),
    });
    // Made now, so lobby menus can listen for a friend's call before anyone presses PLAY.
    // Every client waits for these as it starts, so they have to be there before they're first used.
    remote('PartyGo');
    remote('Recap');
    remote('Moment');
    remote('Ready').OnServerEvent.Connect((player) => {
      if (!allow(player, 'Ready', 2)) return;
      if (this.match?.phase === 'ended' && player.GetAttribute('InLobby') !== true) this.playAgain(player);
      else this.onReady(player);
    });
    // Back to the lobby menu from a match, spectating or the end screen (UX audit K1, K2, E2).
    remote('ToLobby').OnServerEvent.Connect((player) => {
      if (!allow(player, 'ToLobby', 1, 2) || player.GetAttribute('InLobby') === true || !this.match) return;
      this.toLobby(player);
    });
    startCityRooms({
      hosting: () => this.mode?.objective === 'bomb' && this.match !== undefined && this.match.phase !== 'ended',
      stays: (p) => {
        if (this.mode?.objective !== 'bomb' || !this.match) return false;
        if (friendsHere(p.UserId).some((f) => f.GetAttribute('InLobby') !== true)) return true;
        const playing = Players.GetPlayers().filter((o) => o !== p && o.GetAttribute('InLobby') !== true).size();
        return this.match.phase !== 'ended' && playing > 0 && playing < this.mode.maxPlayers;
      },
      canStart: (p) =>
        canStartHere({ people: Players.GetPlayers().size(), busy: this.building || !this.match || this.match.phase !== 'waiting' || this.someoneReady(p), wins: winningPlaylist(this.votes()) === 'city' }),
    });
    remote('Train').OnServerEvent.Connect((player, what) => {
      if (!allow(player, 'Train', 2, 4)) return;
      if (what === 'start') this.startTraining(player);
      else if (what === 'go') {
        // Their screen has the ground down: off they go.
        const root = player.GetAttribute(YARD_ATTR) !== undefined ? (player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined) : undefined;
        if (!root) return;
        root.Anchored = false;
        root.SetNetworkOwner(player);
      } else if (what === 'stop') this.stopTraining(player);
    });
    remote('Vote').OnServerEvent.Connect((player, playlist) => {
      if (!isPickable(playlist) || !allow(player, 'Vote', 2, 4)) return;
      const changed = player.GetAttribute('Playlist') !== playlist;
      player.SetAttribute('Playlist', playlist);
      this.publishVotes();
      // Which modes players vote for (launch item 186).
      if (changed && !RunService.IsStudio())
        pcall(() => AnalyticsService.LogCustomEvent(player, 'ModeVote', 1, { [Enum.AnalyticsCustomFieldKeys.CustomField01.Name]: playlist }));
    });
    // Come back near your team, or the spawn farthest from any fight (UX audit K9).
    remote('SpawnPick').OnServerEvent.Connect((player, pick) => {
      if ((pick === 'team' || pick === 'safe') && allow(player, 'SpawnPick', 2, 4)) player.SetAttribute('SpawnPick', pick);
    });
    remote('ChooseAnimal').OnServerEvent.Connect((player, animal) => {
      if (!allow(player, 'ChooseAnimal', 4, 6)) return;
      for (const id of ANIMAL_IDS) if (id === animal) player.SetAttribute('Animal', id);
      this.swapBody(player);
    });
    // Studio: a custom match made here starts on this server.
    custom.onChange = () => {
      if (!this.building && this.match && this.match.phase !== 'live') task.spawn(() => this.newRound());
    };
    Players.PlayerAdded.Connect((p) => this.onJoin(p));
    Players.PlayerRemoving.Connect((p) => this.onLeave(p));
    RunService.Heartbeat.Connect((dt) => this.heartbeat(dt));
    // Studio: changing the Workspace attribute DevEndRound ends the round now (memory checks, 12.14).
    if (RunService.IsStudio())
      Workspace.GetAttributeChangedSignal('DevEndRound').Connect(() => {
        if (this.match && this.match.phase === 'live') this.match.timeLeft = 0;
      });
  }

  start(): void {
    this.rng = new Rng((os.time() % 2147483646) + 1);
    this.modeIndex = this.rng.int(0, MODE_IDS.size() - 1);
    this.newRound();
    for (const p of Players.GetPlayers()) this.onJoin(p);
  }

  private teamOf(p: Fighter): number {
    return this.match.player(p.UserId)?.team ?? NO_TEAM;
  }

  private chooseMode(): ModeId {
    // Studio play-tests can pick the mode with a DevMode attribute on Workspace.
    const forced = Workspace.GetAttribute('DevMode');
    if (RunService.IsStudio() && typeIs(forced, 'string') && MODES[forced as ModeId] !== undefined)
      return forced as ModeId;
    if (custom.match) return custom.match.mode;
    if (cityRoom.on) return 'bad_egg';
    // The playlist the players voted for (lobby menu), then rotate through its modes, skipping
    // ones the server is too full for.
    const chosen = winningPlaylist(this.votes());
    const list = PLAYLISTS.find((p) => p.id === chosen)?.modes ?? MODE_IDS;
    this.state.SetAttribute('playlist', chosen);
    return this.nextOf(list, true);
  }

  /**
   * The mode `list` plays next, rotating through it and skipping ones the server is too full for.
   * `take` moves the rotation on; without it this only looks (the lobby's "next" line, UX audit L5).
   */
  private nextOf(list: readonly ModeId[], take: boolean): ModeId {
    const count = Players.GetPlayers().size();
    // A server of mostly new players starts somewhere smaller than a 64-animal royale
    // (launch phase 2, item 39), if the playlist has anything else.
    const matches = Players.GetPlayers().map((p) => {
      const m = p.GetAttribute('Matches');
      return typeIs(m, 'number') ? m : 0;
    });
    const small = avoidBigModes(matches);
    for (const pass of small ? [true, false] : [false])
      for (let i = 0; i < MODE_IDS.size(); i++) {
        const id = MODE_IDS[(this.modeIndex + i) % MODE_IDS.size()];
        if (list.includes(id) && MODES[id].maxPlayers >= count && !(pass && BIG_MODES.includes(id))) {
          if (take) this.modeIndex = (this.modeIndex + i + 1) % MODE_IDS.size();
          return id;
        }
      }
    return 'battle_royale';
  }

  private votes(): PlaylistId[] {
    // In a private server the owner's pick is the server's (UX audit G19): friends play the modes
    // they chose, with no outvoting.
    if (game.PrivateServerId !== '' && game.PrivateServerOwnerId !== 0) {
      const owner = Players.GetPlayerByUserId(game.PrivateServerOwnerId);
      const v = owner?.GetAttribute('Playlist');
      if (isPickable(v)) return [v];
    }
    const out: PlaylistId[] = [];
    for (const p of Players.GetPlayers()) {
      const v = p.GetAttribute('Playlist');
      // A vote for a mode this many people can't play would only end in some other one. (Bad Egg still
      // starts for them: PLAY takes them to a server of its own, cityrooms.ts.)
      if (isPickable(v) && holds(v, Players.GetPlayers().size())) out.push(v);
    }
    return out;
  }

  private publishVotes(): void {
    this.state.SetAttribute('votes', tally(this.votes()));
    // Each playlist's next mode, as "playlist:mode,...", so the lobby can say what comes (UX audit L5).
    this.state.SetAttribute('nextUp', PLAYLISTS.map((p) => `${p.id}:${this.nextOf(p.modes, false)}`).join(','));
  }

  private newRound(): void {
    // On one of the city's own servers, whoever picked something else for next goes to the farm for it.
    if (cityRoom.on) {
      const off = Players.GetPlayers().filter((p) => p.GetAttribute('InLobby') !== true && isPickable(p.GetAttribute('Playlist')) && p.GetAttribute('Playlist') !== 'city');
      for (const p of off) this.toLobby(p);
      toFarm(off);
    }
    this.roundSerial++;
    this.again.clear();
    this.state.SetAttribute('again', undefined);
    this.state.SetAttribute('againWaiting', undefined);
    this.state.SetAttribute('overtime', undefined);
    for (const f of fighters()) f.SetAttribute(CARRYING_ATTR, undefined);
    this.mode = MODES[this.chooseMode()];
    // Quick Matches (launch phase 5, item 56): half the score, five minutes.
    const short = !custom.match && PLAYLISTS.find((p) => p.id === winningPlaylist(this.votes()))?.short === true;
    if (short) this.mode = shortened(this.mode);
    this.state.SetAttribute('short', short);
    // Play-testing alone in Studio: let a match start with one animal.
    if (RunService.IsStudio()) this.mode = { ...this.mode, minPlayers: 1 };
    const fixed = RunService.IsStudio() ? Workspace.GetAttribute('DevSeed') : undefined;
    // Studio play-tests can pin the farm with a DevSeed attribute (same layout every round, for comparisons).
    const seed = typeIs(fixed, 'number') && fixed > 0 ? fixed : this.rng.int(1, 2147483646);
    const teams = this.mode.teams > 0 ? 2 : 1;
    this.plan = this.mode.objective === 'extract' ? planMountain(seed) : this.mode.objective === 'bomb' ? planCity(seed, (RunService.IsStudio() ? devMood() : undefined) ?? (custom.match ? customMood(custom.match.time) : undefined)) : planFarm(seed, {
      teams,
      // A heist barn has room for 16 spots a side, so a team never stacks up in it (playtest #179).
      spawnsPerTeam: this.mode.objective === 'flag' ? 16 : teams === 2 ? 8 : 24,
      homeBarns: this.mode.objective === 'flag',
      loot: this.mode.maxPlayers > 32 ? 75 : undefined,
      // A farm sized to the match (UX audit G18): a 4v4 on the full 64-animal farm meant long
      // walks to the fight. Battle royales keep the full size for the twister.
      half: this.mode.objective === 'survival' ? undefined : this.mode.maxPlayers <= 8 ? 420 : this.mode.maxPlayers <= 12 ? 480 : 540,
      // Studio play-tests can pick the season with a DevBiome attribute on Workspace.
      biome: RunService.IsStudio() ? devBiome() : undefined,
    });
    // The build is spread over many frames (12.11). Meanwhile animals stay put, so nobody drops
    // through ground being rebuilt under them, and the round loop waits for it to finish.
    this.building = true;
    // Clients go dark for it, so it doesn't look like lag (client/ui/fade.ts).
    this.state.SetAttribute('building', this.mode.name);
    const held: BasePart[] = [];
    for (const p of fighters()) {
      const root = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      if (root && !root.Anchored) {
        root.Anchored = true;
        held.push(root);
      }
    }
    const started = os.clock();
    freshBreath();
    buildTerrain(this.plan);
    buildProps(this.plan);
    // (The city's blocks meet edge to edge, and its streets have to stay level.)
    const flicker = this.plan.city ? 0 : fixFlicker(Workspace.WaitForChild('Farm'));
    if (RunService.IsStudio()) print(`[round] ${flicker} flickering parts moved apart`);
    for (const r of held) {
      if (!r.Parent?.Parent) continue;
      r.Anchored = false;
      // Whoever's body it is moves it again, also if it was caught before it had an owner.
      const who = fighters().find((p) => p.Character === r.Parent);
      if (who) r.SetNetworkOwner(asPlayer(who));
    }
    this.building = false;
    this.state.SetAttribute('building', undefined);
    if (RunService.IsStudio()) print(`[round] farm built in ${math.floor((os.clock() - started) * 100) / 100} s`);
    // Until there are enough players to count down, nobody is shut in a home barn.
    if (Players.GetPlayers().size() < this.mode.minPlayers) this.swingDoors(true);
    this.combat.clear();
    this.match = new Match(this.mode);
    this.clearObjectives();
    this.setupObjectives();
    this.state.SetAttribute('mode', this.mode.id);
    this.state.SetAttribute('modeName', this.mode.name);
    this.state.SetAttribute('tagline', this.mode.tagline);
    this.state.SetAttribute('seed', seed);
    this.sky.start(this.plan, this.mode.id, this.mode.timeLimit, custom.match && !this.plan.city ? customHour(custom.match.time) : undefined);
    this.state.SetAttribute('cityMood', this.plan.mood);
    this.state.SetAttribute('biome', this.plan.biome);
    this.state.SetAttribute('farm', this.plan.name);
    this.state.SetAttribute('farmHalf', this.plan.half);
    this.state.SetAttribute('winner', '');
    this.state.SetAttribute('winnerTeam', -1);
    this.state.SetAttribute('winnerPlayer', -1);
    this.state.SetAttribute('mercy', undefined);
    this.news.reset();
    this.moments.clear();
    this.lastBlow = undefined;
    this.state.SetAttribute('lastBlow', undefined);
    this.publishVotes();
    this.ai.newRound();
    this.seats.clear();
    for (const p of Players.GetPlayers()) this.admit(asFighter(p));
    this.ai.fill();
    this.settleUntil = os.clock() + SETTLE_SECONDS;
    this.publish();
  }

  // ---- players -------------------------------------------------------------

  private onJoin(player: Player): void {
    if (player.GetAttribute('Animal') === undefined) player.SetAttribute('Animal', 'Chicken');
    // New arrivals start in the lobby menu (client/ui/lobby.ts) and spawn once they press play.
    player.SetAttribute('InLobby', true);
    // Joined through a friend's invite while that friend is already playing: offer to go
    // straight in with them (once friendships are looked up, which takes a moment).
    task.delay(6, () => {
      if (!player.Parent || player.GetAttribute('InLobby') !== true) return;
      const playing = friendsHere(player.UserId).find((f) => f.GetAttribute('InLobby') !== true);
      if (playing) remote('PartyGo').FireClient(player, playing.UserId, playing.GetAttribute('Playlist'));
    });
    // Joining while a farm is going up: the new round lets everyone in once it's built.
    if (this.match && !this.building) {
      // A full match: an AI animal steps aside for a real one.
      // (Not in Bad Egg: a place is theirs once they press PLAY, and no teammate vanishes mid-round.)
      if (this.match.playerCount() >= this.mode.maxPlayers && this.mode.objective !== 'bomb') this.ai.makeRoom();
      this.admit(asFighter(player));
    }
  }

  /**
   * PLAY AGAIN on the result screen (launch phase 4, item 148). Everyone on the server plays the
   * next match together anyway; once every player still here has pressed it, the wait is cut
   * short. The count shows on the result screen.
   */
  private playAgain(player: Player): void {
    this.again.add(player.UserId);
    this.countAgain();
  }

  /** Out of the match and into the lobby menu. */
  private toLobby(player: Player): void {
    leavingMatch(player);
    this.again.delete(player.UserId);
    this.leaveMatch(asFighter(player));
    player.SetAttribute('InLobby', true);
    player.SetAttribute('Spectating', false);
    player.SetAttribute('RespawnAt', undefined);
    const body = player.Character;
    if (body) {
      player.Character = undefined;
      body.Destroy();
    }
    // Back on the list for this match (or the next), to spawn when they press PLAY again.
    if (!this.building) this.admit(asFighter(player));
    if (this.match.phase === 'ended') this.countAgain();
  }

  /** How many of the players still in the match have pressed PLAY AGAIN; all of them starts it sooner. */
  private countAgain(): void {
    const waiting = Players.GetPlayers().filter((p) => p.GetAttribute('InLobby') !== true);
    const ready = waiting.filter((p) => this.again.has(p.UserId)).size();
    this.state.SetAttribute('again', `${ready}/${waiting.size()}`);
    // Who hasn't pressed it yet, so a party can see (UX audit E13).
    this.state.SetAttribute('againWaiting', waiting.filter((p) => !this.again.has(p.UserId)).map((p) => p.DisplayName).join(', '));
    if (ready >= waiting.size()) this.endTimer = math.min(this.endTimer, 1.5);
  }

  /** Left the lobby: spawn now if the round wants them in. */
  /** A person (not an AI animal) has left the lobby and is in this match. */
  private someoneReady(except?: Player): boolean {
    for (const p of Players.GetPlayers())
      if (p !== except && p.GetAttribute('InLobby') !== true && this.match.player(p.UserId)) return true;
    return false;
  }

  /**
   * Pressing PLAY while no match is under way: if the farm waiting was built for a mode outside
   * the playlist the players picked, build the round again for their pick first.
   */
  private fitsVote(): boolean {
    if (custom.match || cityRoom.on) return true;
    const forced = Workspace.GetAttribute('DevMode');
    if (RunService.IsStudio() && typeIs(forced, 'string')) return true;
    const pick = PLAYLISTS.find((p) => p.id === winningPlaylist(this.votes()));
    if (!pick) return true;
    const short = pick.short === true;
    return pick.modes.includes(this.mode.id) && short === (this.state.GetAttribute('short') === true);
  }

  /**
   * Into the practice yard (AAA audit 12.16). They stay "in the lobby" to everything about the
   * match: their own screen builds the yard, and this only stands their animal in it, held still
   * until the ground is there.
   */
  private startTraining(player: Player): void {
    if (player.GetAttribute('InLobby') !== true || player.GetAttribute(YARD_ATTR) !== undefined) return;
    const taken: number[] = [];
    for (const p of Players.GetPlayers()) {
      const n = p.GetAttribute(YARD_ATTR);
      if (typeIs(n, 'number')) taken.push(n);
    }
    const plot = freePlot(taken);
    player.SetAttribute(YARD_ATTR, plot);
    task.spawn(() => {
      const mid = plotAt(plot);
      const frame = new CFrame(mid.x, mid.y, mid.z).mul(CFrame.Angles(0, math.rad(YARD_TURN), 0));
      const at = frame.mul(new Vector3(YARD.start.x, 0, YARD.start.z));
      const character = spawnAnimal(player, at, 0);
      const root = character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      if (!character || !root || player.GetAttribute(YARD_ATTR) !== plot) return;
      root.Anchored = true;
      character.PivotTo(new CFrame(at.add(new Vector3(0, 4, 0))).mul(frame.Rotation));
      character.SetAttribute('SpawnLook', frame.LookVector);
      this.combat.rearm(asFighter(player));
    });
  }

  /** Out of the yard, to the lobby menu or on into a match. */
  private stopTraining(player: Player): void {
    if (player.GetAttribute(YARD_ATTR) === undefined) return;
    player.SetAttribute(YARD_ATTR, undefined);
    player.SetAttribute('Armed', undefined);
    const body = player.Character;
    player.Character = undefined;
    body?.Destroy();
  }

  private onReady(player: Player): void {
    if (player.GetAttribute('InLobby') !== true) return;
    this.stopTraining(player);
    if (!this.building && this.match.phase === 'waiting' && !this.someoneReady(player) && !this.fitsVote())
      task.spawn(() => this.newRound());
    if (this.building) {
      // Pressed play while the farm is going up: spawn once it's built.
      task.spawn(() => {
        while (this.building) task.wait(0.1);
        this.onReady(player);
      });
      return;
    }
    if (!this.someoneReady()) this.settleUntil = os.clock() + SETTLE_SECONDS;
    player.SetAttribute('InLobby', false);
    if (this.mode.objective === 'bomb') this.seat(player);
    funnelStep(player, 'play');
    // Friends still in the lobby menu are asked to come along: a party goes in together.
    for (const f of friendsHere(player.UserId))
      if (f.GetAttribute('InLobby') === true) remote('PartyGo').FireClient(f, player.UserId, player.GetAttribute('Playlist'));
    const mp = this.match.player(player.UserId);
    const hum = player.Character?.FindFirstChildOfClass('Humanoid');
    if (mp && (this.match.phase !== 'live' || mp.alive) && (!hum || hum.Health <= 0)) this.spawn(asFighter(player));
  }

  /** Bad Egg: a place in the match for someone who has pressed PLAY, now or at the next round. */
  private seat(player: Player): void {
    if (this.match.player(player.UserId)) return;
    if (this.match.phase === 'live' && !this.match.between) {
      this.seats.add(player);
      player.SetAttribute('Team', NO_TEAM);
      player.SetAttribute('Spectating', true);
      remote('Notice').FireClient(player, "A round is under way. You're in from the next one: watch until then.");
      return;
    }
    this.seats.delete(player);
    if (this.match.playerCount() >= this.mode.maxPlayers) this.ai.makeRoom(this.teamWas.get(player.UserId));
    this.admit(asFighter(player));
  }

  private admit(player: Fighter): void {
    // Somebody in the lobby menu would hold a place on a team of five, doing nothing.
    if (this.mode.objective === 'bomb' && player.GetAttribute('InLobby') === true) return;
    // Friends together (launch phase 8, item 158).
    const prefer = friendTeam(
      player.UserId,
      (id) => this.match.player(id)?.team,
      (t) => this.match.teamCount(t),
      this.match.mode.teams,
    );
    // Friends always together (UX audit S2): if their team is the bigger one, an AI animal on
    // it moves to the smallest team to make room.
    if (prefer !== undefined && !this.match.player(player.UserId)) {
      let smallest = 0;
      for (let t = 1; t < this.match.mode.teams; t++) if (this.match.teamCount(t) < this.match.teamCount(smallest)) smallest = t;
      if (this.match.teamCount(prefer) > this.match.teamCount(smallest)) {
        const bot = aiPlayers().find((a) => this.match.player(a.UserId)?.team === prefer);
        const mb = bot && this.match.player(bot.UserId);
        if (bot && mb) {
          mb.team = smallest;
          bot.SetAttribute('Team', smallest);
          if (this.match.phase === 'live' && mb.alive) this.spawn(bot);
        }
      }
    }
    const mp = this.match.join(player.UserId, prefer ?? this.teamWas.get(player.UserId));
    if (mp && !isAI(player) && this.mode.objective === 'bomb') this.teamWas.set(player.UserId, mp.team);
    if (!mp) {
      player.SetAttribute('Team', NO_TEAM);
      player.SetAttribute('Spectating', true);
      // Why they're watching (UX audit R5): a full match, or a battle royale already under way.
      if (!isAI(player))
        remote('Notice').FireClient(
          player as Player,
          this.mode.respawnSeconds < 0 && this.match.phase === 'live'
            ? "This battle royale started before you arrived. You'll be in the next match: watch until then."
            : "This match is full. You'll be in the next one: watch until then.",
        );
      return;
    }
    // Back after a drop (UX audit R4): the score they had comes with them.
    const returned = mp.score > 0 || mp.knockouts > 0 || mp.deaths > 0;
    player.SetAttribute('Spectating', false);
    player.SetAttribute('Team', mp.team);
    player.SetAttribute('Score', mp.score);
    player.SetAttribute('Knockouts', mp.knockouts);
    if (!returned) {
      player.SetAttribute('Assists', 0);
      player.SetAttribute('Damage', 0);
      player.SetAttribute('Healed', 0);
      player.SetAttribute('Shots', 0);
      player.SetAttribute('ShotsHit', 0);
      // The mode's own goal, for the results (playtest #174, #200).
      player.SetAttribute('HillTime', 0);
      player.SetAttribute('Captures', 0);
      player.SetAttribute('EggPlays', 0);
      // For the awards (shared/awards.ts).
      for (const key of ['LongestShot', 'Saves', 'HeadHits', 'BestStreak']) player.SetAttribute(key, 0);
    }
    player.SetAttribute('Place', 0);
    player.SetAttribute('Streak', 0);
    if (returned && !isAI(player)) remote('Notice').FireClient(player as Player, 'Welcome back: your team and score are as you left them.');
    if (!this.seating && (this.match.phase !== 'live' || mp.alive)) this.spawn(player);
  }

  private onLeave(player: Player): void {
    this.seats.delete(player);
    this.leaveMatch(asFighter(player));
    this.spawning.delete(asFighter(player));
    this.guard.forget(player);
  }

  /** Out of the match (a player leaving the server, an AI animal stepping aside). */
  private leaveMatch(f: Fighter): void {
    this.handleEggEvents(dropEggs(this.eggs, f.UserId));
    this.match.leave(f.UserId);
    this.handleMatchEvents(this.match.drain());
  }

  /** A straight line across the farm through `over`, at a random heading, for the crop-duster. */
  private plotPlane(over: Vector3): { from: Vector3; to: Vector3 } {
    const a = this.rng.range(0, math.pi * 2);
    const dir = new Vector3(math.cos(a), 0, math.sin(a));
    const reach = this.plan.half * 1.6;
    const from = new Vector3(over.X, PLANE_HEIGHT, over.Z).sub(dir.mul(reach));
    const to = new Vector3(over.X, PLANE_HEIGHT, over.Z).add(dir.mul(reach));
    return { from, to };
  }

  /** Send the crop-duster along `line` (the client draws it, from the 'plane' attribute), half way `lead` seconds from now. */
  private flyPlane({ from, to }: { from: Vector3; to: Vector3 }, lead: number): void {
    const t0 = serverNow() + lead - to.sub(from).Magnitude / 2 / PLANE_SPEED;
    this.state.SetAttribute('plane', `${from.X},${from.Z},${to.X},${to.Z},${t0},${PLANE_SPEED},${PLANE_HEIGHT}`);
  }

  /**
   * Everyone waits for GO where they will start: held still, free to look about, aim and change
   * hero, and let go there (John, Dec 2026: the match used to show one spot and place you again
   * at GO). In the battle royales that's in the sky, beside the crop-duster. Not in the Heist,
   * whose shut barn doors do the same job, nor while a custom match still waits for more people.
   */
  private holding(): boolean {
    if (this.bad.active() && this.match.phase === 'live') return this.bad.ready();
    if (this.match.phase === 'live' || this.match.phase === 'ended' || this.mode.objective === 'flag') return false;
    return custom.match?.ai !== 'none' || this.match.phase === 'countdown' || this.match.playerCount() >= this.mode.minPlayers;
  }

  /** Before GO, of the match or (Bad Egg) of a round. */
  private beforeStart(): boolean {
    return this.match.phase === 'live' ? this.bad.ready() : this.match.phase !== 'ended';
  }

  /** A hero changed before the start: the new one takes the old one's place. */
  private swapBody(player: Player): void {
    const stale = () => {
      const body = player.Character;
      return this.match && !this.building && this.beforeStart() && player.GetAttribute('InLobby') !== true && this.alive(player) && body?.GetAttribute('Animal') !== player.GetAttribute('Animal');
    };
    if (this.swapping.has(player) || !stale()) return;
    this.swapping.add(player);
    // Once they settle on one: the picker sends each hero as it's looked at.
    task.delay(0.5, () => {
      this.swapping.delete(player);
      if (stale() && !this.spawning.has(asFighter(player))) this.spawn(asFighter(player), player.Character!.GetPivot());
    });
  }

  private alive(f: Fighter | Player): boolean {
    return (f.Character?.FindFirstChildOfClass('Humanoid')?.Health ?? 0) > 0;
  }

  /** Bodies are made a little above their spot and fall onto it; one held still is set down instead. */
  private standOnGround(body: Model, root: BasePart): void {
    const params = new RaycastParams();
    params.FilterType = Enum.RaycastFilterType.Exclude;
    const skip: Instance[] = [];
    for (const f of fighters()) if (f.Character) skip.push(f.Character);
    params.FilterDescendantsInstances = skip;
    const hit = Workspace.Raycast(root.Position, new Vector3(0, -14, 0), params);
    const hum = body.FindFirstChildOfClass('Humanoid');
    if (hit && hum) body.PivotTo(body.GetPivot().add(new Vector3(0, hit.Position.Y + hum.HipHeight + root.Size.Y / 2 - root.Position.Y, 0)));
  }

  /** GO for one animal: the body it has waited in, where it waited, with fresh weapons. */
  private release(f: Fighter): void {
    const body = f.Character;
    const root = body?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    if (!body || !root) return;
    const real = asPlayer(f);
    if (root.Anchored) {
      if (real) this.guard.grace(real, 3);
      root.Anchored = false;
      root.SetNetworkOwner(real);
    }
    this.combat.rearm(f);
    this.armFor(f, body);
  }

  /** The rest of a life's start: light weapons in the royales, spawn protection elsewhere (item 60). */
  private armFor(f: Fighter, body: Model): void {
    if (this.mode.objective === 'survival') this.combat.lightStart(f);
    f.SetAttribute('SpawnedAt', os.clock());
    // No damage for a moment, shown with a glow; firing ends it. Not in the battle royales, where
    // everyone drops in at once from the crop-duster.
    if (this.match.phase === 'live' && this.mode.respawnSeconds >= 0) {
      const hill = this.horde.active();
      body.SetAttribute(SHIELD_ATTR, Workspace.GetServerTimeNow() + (hill ? HILL_SHIELD_SECONDS : SPAWN_SHIELD_SECONDS));
      const at = body.GetPivot().Position;
      if (hill) this.horde.startle(at.X, at.Z);
    }
  }

  private spawnSpot(player: Fighter): Vector3 {
    const team = this.teamOf(player);
    let spot: Spot;
    if (this.mode.objective === 'survival' && this.planeLine && (this.match.phase === 'live' || this.holding())) {
      // Leap from the crop-duster: somewhere along the stretch it has just flown at GO, to one side
      // so it goes by close without flying through anyone.
      const { from, to } = this.planeLine;
      // AI animals leap out all along the flight, spread wide, so a full farm doesn't land in one heap.
      const spread = isAI(player);
      const t = spread ? this.rng.range(0.12, 0.88) : this.rng.range(0.3, 0.5);
      const side = to.sub(from).Unit.Cross(new Vector3(0, 1, 0)).mul(spread ? this.rng.range(-110, 110) : this.rng.range(24, 36) * (this.rng.range(0, 1) < 0.5 ? -1 : 1));
      const at = from.Lerp(to, t).add(side);
      const lim = this.plan.half * 0.85;
      const x = math.clamp(at.X, -lim, lim);
      const z = math.clamp(at.Z, -lim, lim);
      return new Vector3(x, math.max(PLANE_HEIGHT - 6, heightAt(this.plan, x, z) + 80), z);
    }
    if (this.mode.objective === 'survival') {
      // Drop in from the sky anywhere inside the first circle.
      const x = this.rng.range(-this.plan.half * 0.7, this.plan.half * 0.7);
      const z = this.rng.range(-this.plan.half * 0.7, this.plan.half * 0.7);
      return new Vector3(x, heightAt(this.plan, x, z) + BR_DROP_HEIGHT, z);
    } else {
      // The spawn farthest from any living enemy, of a few tried: in team modes too, so a team
      // pushed up to the other's base can't camp the spot their foes come back at (launch
      // phase 5, item 59). Every other animal counts as an enemy in free-for-all.
      // In the city the ends belong to the sides, which swap: attackers' first, defenders' second.
      const list = this.plan.spawns[this.bad.active() ? this.bad.end(team) : team >= 0 ? team : 0];
      // Near my team (UX audit K9): close to a living teammate, still clear of enemies.
      const nearTeam = team >= 0 && player.GetAttribute('SpawnPick') === 'team';
      // Every spot is weighed (a few dozen at most): far from enemies, and never on top of another
      // animal or one just placed there (playtest #15, #42, #179).
      const claims = this.spawnClaims();
      let best = list[0];
      let bestD = -math.huge;
      for (const s of list) {
        let nearest = math.huge;
        let mate = math.huge;
        let crowd = math.huge;
        for (const other of fighters()) {
          if (other === player) continue;
          const r = other.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
          const h = other.Character?.FindFirstChildOfClass('Humanoid');
          if (!r || !h || h.Health <= 0) continue;
          const d = new Vector2(r.Position.X - s.x, r.Position.Z - s.z).Magnitude;
          crowd = math.min(crowd, d);
          if (team >= 0 && this.teamOf(other) === team) mate = math.min(mate, d);
          else nearest = math.min(nearest, d);
        }
        // Not beside a Rotter (they aren't fighters, so nothing above saw them).
        if (this.horde.active()) nearest = math.min(nearest, this.horde.nearest(s.x, s.z) * 2);
        for (const c of claims) crowd = math.min(crowd, new Vector2(c.X - s.x, c.Z - s.z).Magnitude);
        let score = nearTeam ? math.min(nearest, 90) - (mate === math.huge ? 0 : mate * 0.5) : math.min(nearest, 400);
        if (crowd < SPAWN_GAP) score -= 10000 - crowd * 100;
        // Room to breathe too, so a teammate isn't standing in the camera (playtest #42): in a full
        // heist barn this spreads a team over every other spot.
        score += math.min(crowd, 16) * 6;
        // A little chance, so the same spot isn't always the one.
        score += this.rng.range(0, 25);
        if (score > bestD) {
          best = s;
          bestD = score;
        }
      }
      spot = best;
      // More animals than spots (a full brawl): step out round the spot to clear ground.
      if (spot.y === undefined) {
        const crowdAt = (x: number, z: number) => {
          let c = math.huge;
          for (const other of fighters()) {
            const r = other !== player ? (other.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined) : undefined;
            if (r) c = math.min(c, new Vector2(r.Position.X - x, r.Position.Z - z).Magnitude);
          }
          for (const q of claims) c = math.min(c, new Vector2(q.X - x, q.Z - z).Magnitude);
          return c;
        };
        if (crowdAt(spot.x, spot.z) < SPAWN_GAP) {
          let bx = spot.x;
          let bz = spot.z;
          let bc = crowdAt(bx, bz);
          for (const ring of [SPAWN_GAP, SPAWN_GAP * 2])
            for (let k = 0; k < 8 && bc < SPAWN_GAP; k++) {
              const a = (k / 8) * math.pi * 2;
              const x = spot.x + math.cos(a) * ring;
              const z = spot.z + math.sin(a) * ring;
              const c = crowdAt(x, z);
              if (c > bc) [bx, bz, bc] = [x, z, c];
            }
          spot = { x: bx, z: bz };
        }
      }
    }
    const at = new Vector3(spot.x, spot.y ?? heightAt(this.plan, spot.x, spot.z) + 3, spot.z);
    this.claims.push({ at, t: os.clock() });
    return at;
  }

  /** Where animals were just placed (their bodies may not be there yet), for a few seconds. */
  private spawnClaims(): Vector3[] {
    const now = os.clock();
    this.claims = this.claims.filter((c) => now - c.t < 3);
    return this.claims.map((c) => c.at);
  }

  /**
   * Which way a new animal faces: toward the fight (the haystack, the other barn, else the middle
   * of the farm), turned as little as needed so its first view isn't a hillside or a wall
   * (playtest #41, #154).
   */
  private spawnFacing(team: number, p: Vector3, indoors: boolean): Vector3 | undefined {
    let goal = new Vector3(0, p.Y, 0);
    if (this.hill) goal = this.hillTop();
    else if (this.mode.objective === 'flag' && team >= 0 && indoors && this.plan.flagBases.size() === 2) {
      // In the home barn, the spots are behind the egg stage: face it, and the doors beyond it.
      const b = this.plan.flagBases[team];
      return new Vector3(b.x, p.Y, b.z);
    }
    else if (this.mode.objective === 'flag' && team >= 0 && this.plan.flagBases.size() === 2) {
      const b = this.plan.flagBases[1 - team];
      goal = new Vector3(b.x, p.Y, b.z);
    }
    const to = new Vector3(goal.X - p.X, 0, goal.Z - p.Z);
    if (to.Magnitude < 12) return undefined;
    const params = new RaycastParams();
    params.FilterType = Enum.RaycastFilterType.Exclude;
    const skip: Instance[] = [];
    for (const f of fighters()) if (f.Character) skip.push(f.Character);
    params.FilterDescendantsInstances = skip;
    const eye = p.add(new Vector3(0, 3, 0));
    const base = math.atan2(to.Z, to.X);
    let bestDir = to.Unit;
    let bestClear = -1;
    for (const turn of [0, 25, -25, 50, -50, 80, -80, 120, -120, 180]) {
      const a = base + math.rad(turn);
      const dir = new Vector3(math.cos(a), 0, math.sin(a));
      // Level, and a little up the slope a player looks along.
      const hit = Workspace.Raycast(eye, dir.mul(SPAWN_VIEW), params) ?? Workspace.Raycast(eye, dir.add(new Vector3(0, 0.25, 0)).Unit.mul(SPAWN_VIEW), params);
      const clear = hit ? hit.Distance : SPAWN_VIEW;
      if (clear >= SPAWN_VIEW) return p.add(dir);
      if (clear > bestClear + 8) [bestDir, bestClear] = [dir, clear];
    }
    return p.add(bestDir);
  }


  /** Every spawn spot on the current farm, in the world (benchmark bots use these). */
  spawnPoints(): Vector3[] {
    const out: Vector3[] = [];
    if (!this.plan || this.building) return out;
    for (const team of this.plan.spawns)
      for (const s of team) out.push(new Vector3(s.x, s.y ?? heightAt(this.plan, s.x, s.z) + 3, s.z));
    return out;
  }

  /**
   * Swing the home barns' doors open or shut (capture the flag). The server only puts each leaf
   * where it ends up (so collisions are right straight away) and flags it with "Open"; clients
   * play the swing themselves (propfx.ts), since a server tween reaches them in choppy steps.
   */
  private swingDoors(open: boolean): void {
    for (const door of CollectionService.GetTagged('BarnDoor')) {
      if (!door.IsA('BasePart') || !door.IsDescendantOf(Workspace)) continue;
      const closed = door.GetAttribute('Closed');
      const hinge = door.GetAttribute('Hinge');
      const side = door.GetAttribute('Side');
      if (!typeIs(closed, 'CFrame') || !typeIs(hinge, 'CFrame') || !typeIs(side, 'number')) continue;
      if (door.GetAttribute('Open') === open) continue;
      // Outward, away from the barn: each leaf turns about its outer edge. propfx.ts doorSwung
      // does the same sum.
      const swung = hinge.mul(CFrame.Angles(0, math.rad(-side * 105), 0)).mul(hinge.Inverse()).mul(closed);
      door.CFrame = open ? swung : closed;
      door.SetAttribute('Open', open);
    }
  }

  /** A new body, at its spawn spot or exactly at `keep`. */
  private spawn(player: Fighter, keep?: CFrame): void {
    // Still in the lobby menu: they spawn when they press play (onReady).
    if (player.GetAttribute('InLobby') === true) return;
    const serial = this.roundSerial;
    player.SetAttribute('KnockedOutBy', undefined);
    player.SetAttribute('FellHow', undefined);
    this.spawning.add(player);
    task.spawn(() => {
      const hold = this.holding();
      const at = keep ? keep.Position.sub(new Vector3(0, 4, 0)) : this.spawnSpot(player);
      const real = asPlayer(player);
      if (real) {
        this.guard.grace(real, 3);
        // The ground there on its way before the body is.
        if (!keep) task.spawn(() => pcall(() => real.RequestStreamAroundAsync(at, 3)));
      }
      const character = real ? spawnAnimal(real, at, this.teamOf(player)) : isAI(player) ? spawnAIAnimal(player, at, this.teamOf(player)) : undefined;
      this.spawning.delete(player);
      if (!character || serial !== this.roundSerial) return;
      // GO may have come while the body was being made: then there's nothing to wait for.
      const root = character.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      if (root && hold && this.beforeStart()) {
        root.Anchored = true;
        if (this.mode.objective !== 'survival') this.standOnGround(character, root);
      }
      // Facing the middle of the farm, where the fight is, so the camera starts looking at it (UX audit M5).
      // Facing the fight and clear of hillsides (UX audit M5, playtest #41, #154). Not in the
      // royales, where everyone falls from the sky.
      const p = character.GetPivot().Position;
      const look = keep ? p.add(keep.LookVector) : this.mode.objective === 'survival' ? (new Vector2(p.X, p.Z).Magnitude > 12 ? new Vector3(0, p.Y, 0) : undefined) : this.spawnFacing(this.teamOf(player), p, this.mode.objective === 'flag');
      if (look) {
        character.PivotTo(CFrame.lookAt(p, new Vector3(look.X, p.Y, look.Z)));
        // The client turns its camera the same way (camera.ts faceSpawn).
        character.SetAttribute('SpawnLook', new Vector3(look.X - p.X, 0, look.Z - p.Z));
      }
      if (real) funnelStep(real, 'spawned');
      this.combat.rearm(player);
      this.armFor(player, character);
      const hum = character.FindFirstChildOfClass('Humanoid');
      hum?.Died.Connect(() => this.onDied(player, serial));
    });
  }

  private onDied(player: Fighter, serial: number): void {
    if (serial !== this.roundSerial) return;
    const by = player.GetAttribute('LastAttacker');
    const at = player.GetAttribute('LastAttackedAt');
    // How they went, when no one hit them last (UX audit K14): off the farm, or their own blast.
    const root = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const fell = !root || root.Position.Y < Workspace.FallenPartsDestroyHeight + 60;
    if (fell && player.GetAttribute('FellHow') === undefined) player.SetAttribute('FellHow', 'fall');
    // A push off the edge takes a while to land: falls keep the credit longer (K15).
    const window = fell ? CREDIT_SECONDS * 2 : CREDIT_SECONDS;
    const credited =
      typeIs(by, 'number') && typeIs(at, 'number') && os.clock() - at < window && player.GetAttribute('FellHow') !== 'self';
    const attacker = credited ? (by as number) : -1;
    player.SetAttribute('LastAttacker', undefined);
    // For the victim's kill cam.
    player.SetAttribute('KnockedOutBy', attacker);
    this.handleEggEvents(dropEggs(this.eggs, player.UserId));
    if (this.match.phase === 'live') {
      // Knockouts in a row without falling (plan 10.10: trails at 3, fire at 5).
      player.SetAttribute('Streak', 0);
      const killer = attacker >= 0 && attacker !== player.UserId ? fighterById(attacker) : undefined;
      if (killer) {
        const run = ((killer.GetAttribute('Streak') as number | undefined) ?? 0) + 1;
        killer.SetAttribute('Streak', run);
        if (run > ((killer.GetAttribute('BestStreak') as number | undefined) ?? 0)) killer.SetAttribute('BestStreak', run);
        this.lastBlow = { who: killer.UserId, victim: player.UserId, at: serverNow() };
      }
      // Who hurt them and what they did back, for the card beside the replay (AAA audit 8.10).
      const real = asPlayer(player);
      if (real) remote('Recap').FireClient(real, this.combat.fights.summary(player.UserId));
      // Assists: others who hurt it lately (launch phase 4, item 79).
      const assists = this.combat.assistsOn(player, attacker);
      for (const id of assists) {
        const f = fighterById(id);
        if (f && f !== player) f.SetAttribute('Assists', ((f.GetAttribute('Assists') as number | undefined) ?? 0) + 1);
      }
      // For the victim's card: what got them, and how much health the attacker had left.
      const killerHum = killer?.Character?.FindFirstChildOfClass('Humanoid');
      player.SetAttribute('KnockedOutWeapon', credited ? player.GetAttribute('LastWeapon') : undefined);
      player.SetAttribute('KnockedOutHealth', killerHum ? math.ceil(killerHum.Health) : undefined);
      this.news.knockout(attacker, player, credited ? player.GetAttribute('LastWeapon') : undefined, assists);
      // For the respawn screen's countdown.
      if (this.mode.respawnSeconds >= 0) player.SetAttribute('RespawnAt', serverNow() + this.match.comeback());
      this.handleMatchEvents(this.match.knockout(attacker, player.UserId));
    }
    else task.delay(2, () => serial === this.roundSerial && this.match.phase !== 'live' && this.spawn(player));
  }

  // ---- objectives ----------------------------------------------------------

  private clearObjectives(): void {
    this.horde.clear();
    this.bad.clear();
    this.leftBehind = false;
    this.beaconDark = false;
    this.loot.clear();
    clearBases();
    this.planeLine = undefined;
    this.milestones.clear();
    this.zone = undefined;
    this.hill = undefined;
    this.hillBoost = -1;
    this.hillMarker?.Destroy();
    this.hillMarker = undefined;
    for (const p of this.eggParts) p.Destroy();
    this.eggParts = [];
    this.eggs = [];
    for (const k of [
      'zoneX',
      'zoneZ',
      'zoneR',
      'zoneDps',
      'zoneClosing',
      'zoneAt',
      'zoneNextX',
      'zoneNextZ',
      'zoneNextR',
      'hillX',
      'hillY',
      'hillZ',
      'hillHolder',
      'egg0',
      'egg1',
      'egg0Pos',
      'egg1Pos',
      'egg0Carrier',
      'egg1Carrier',
      'egg0Return',
      'egg1Return',
      'hillNextX',
      'hillNextZ',
      'hillMoveIn',
      'zoneFinal',
      'plane',
      'milestone',
      'base0X',
      'base0Z',
      'base1X',
      'base1Z',
    ])
      this.state.SetAttribute(k, undefined);
  }

  private setupObjectives(): void {
    if (this.mode.objective === 'bomb') this.bad.setup(this.plan, this.rng);
    else if (this.mode.teams > 0) {
      dressBases(this.plan, this.mode.objective === 'flag');
      this.plan.flagBases.forEach((b, t) => {
        this.state.SetAttribute(`base${t}X`, b.x);
        this.state.SetAttribute(`base${t}Z`, b.z);
      });
    }
    if (this.mode.objective === 'extract') this.horde.setup(this.plan);
    if (this.mode.objective === 'survival') {
      this.loot.setup(this.plan, this.rng);
      this.planeLine = this.plotPlane(new Vector3(0, 0, 0));
      this.zoneStages = planZone(this.plan.seed, this.plan.half);
      this.zone = startZone(this.plan.half, this.zoneStages);
      // The twister wall itself is drawn by each client from the zone attributes
      // (client/objectivefx.ts): moving 64 server panels every frame cost each player hundreds
      // of kbps while the circle shrank (found in QA, Dec 2026).
      this.zoneSent = -1;
      this.placeZoneWall();
    } else if (this.mode.objective === 'hill') {
      this.hill = startHill(this.rng, this.plan.hillSites.size());
      const m = new Instance('Part');
      m.Name = 'HillRing';
      m.Shape = Enum.PartType.Cylinder;
      m.Anchored = true;
      m.CanCollide = false;
      m.CanQuery = false;
      m.CastShadow = false;
      m.Material = Enum.Material.Neon;
      m.Transparency = 0.55;
      m.Size = new Vector3(0.6, HILL_RADIUS * 2, HILL_RADIUS * 2);
      m.Color = Color3.fromRGB(255, 210, 60);
      const beam = new Instance('Part');
      beam.Name = 'HillBeacon';
      beam.Anchored = true;
      beam.CanCollide = false;
      beam.CanQuery = false;
      beam.CastShadow = false;
      beam.Material = Enum.Material.Neon;
      beam.Transparency = 0.7;
      beam.Size = new Vector3(3, 400, 3);
      beam.Parent = m;
      m.Parent = Workspace;
      this.hillMarker = m;
      this.placeHill();
    } else if (this.mode.objective === 'flag') {
      for (let t = 0; t < 2; t++) {
        const b = this.plan.flagBases[t];
        // The egg floats over the glowing pad: on the stage in a home barn, else at the coop's door (props.ts).
        const barn = this.plan.props.find((p) => p.kind === 'homeBarn' && p.x === b.x && p.z === b.z);
        const y = barn ? homeBarnFloor(this.plan, b, barn.yaw) + HOME_BARN.stage + 3 : heightAt(this.plan, b.x, b.z) + 3;
        this.eggs.push(newEgg(t, b.x, y, b.z));
        const egg = new Instance('Part');
        egg.Name = `GoldenEgg${t}`;
        egg.Shape = Enum.PartType.Ball;
        egg.Size = new Vector3(3, 3, 3);
        egg.Anchored = true;
        egg.CanCollide = false;
        egg.CanQuery = false;
        egg.Material = Enum.Material.Metal;
        egg.Reflectance = 0.35;
        egg.Color = Color3.fromRGB(255, 205, 50);
        const mesh = new Instance('SpecialMesh');
        mesh.MeshType = Enum.MeshType.Sphere;
        mesh.Scale = new Vector3(1, 1.3, 1);
        mesh.Parent = egg;
        const light = new Instance('PointLight');
        light.Color = TEAM_COLORS[t];
        light.Range = 12;
        light.Brightness = 1;
        light.Parent = egg;
        const tag = new Instance('Highlight');
        tag.FillTransparency = 1;
        tag.OutlineColor = TEAM_COLORS[t];
        tag.DepthMode = Enum.HighlightDepthMode.AlwaysOnTop;
        tag.Parent = egg;
        // Engraved gold bands, studs and gems set on the polished egg (object overhaul 4.02).
        weldArt(egg, 'goldenegg');
        egg.Parent = Workspace;
        this.eggParts.push(egg);
      }
      this.handleEggEvents([]); // publish the starting statuses
    }
  }

  /** Publish the zone to clients, a few times a second (they smooth the wall in between). */
  private placeZoneWall(): void {
    const z = this.zone;
    if (!z) return;
    const now = os.clock();
    if (this.zoneSent >= 0 && now - this.zoneSent < ZONE_SEND_EVERY) return;
    this.zoneSent = now;
    this.state.SetAttribute('zoneX', z.x);
    this.state.SetAttribute('zoneZ', z.z);
    this.state.SetAttribute('zoneR', z.radius);
    this.state.SetAttribute('zoneDps', z.dps);
    // When it next starts or stops moving, and where it's heading (UX audit G11).
    this.state.SetAttribute('zoneClosing', z.closing);
    this.state.SetAttribute('zoneAt', Workspace.GetServerTimeNow() + z.timer);
    const ahead = this.zoneStages[math.min(z.stage, this.zoneStages.size() - 1)];
    this.state.SetAttribute('zoneNextX', ahead.x);
    this.state.SetAttribute('zoneNextZ', ahead.z);
    this.state.SetAttribute('zoneNextR', ahead.radius);
  }

  private hillTop(): Vector3 {
    const site = this.plan.hillSites[this.hill?.active ?? 0];
    // Matches lowestGround() for a hill haystack in props.ts (radius 10).
    let low = heightAt(this.plan, site.x, site.z);
    for (const [dx, dz] of [
      [10, 10],
      [-10, 10],
      [10, -10],
      [-10, -10],
    ])
      low = math.min(low, heightAt(this.plan, site.x + dx, site.z + dz));
    return new Vector3(site.x, low, site.z);
  }

  private placeHill(): void {
    if (!this.hill || !this.hillMarker) return;
    const base = this.hillTop();
    this.hillMarker.CFrame = new CFrame(base.add(new Vector3(0, 0.5, 0))).mul(
      CFrame.Angles(0, 0, math.pi / 2),
    );
    const beam = this.hillMarker.FindFirstChild('HillBeacon') as BasePart | undefined;
    if (beam) beam.CFrame = new CFrame(base.add(new Vector3(0, 200, 0)));
    // Stakes and rope round the haystack (map objects plan 2.05) in place of the neon disc; the
    // clients draw their own beacon, so the server's column hides with it.
    this.hillMarker.FindFirstChild('HillStakes')?.Destroy();
    const site = this.plan.hillSites[this.hill.active];
    const stack = this.plan.props.find((p) => p.kind === 'haystack' && p.x === site.x && p.z === site.z);
    const stakes = plantHillStakes(this.hillMarker, this.plan, site.x, site.z, stack?.yaw ?? 0, this.hillMarker.Color);
    this.hillMarker.Transparency = stakes ? 1 : 0.55;
    if (beam) beam.Transparency = stakes ? 1 : 0.7;
    this.state.SetAttribute('hillX', base.X);
    this.state.SetAttribute('hillZ', base.Z);
    this.state.SetAttribute('hillY', base.Y + 20);
  }

  private stepObjectives(dt: number): void {
    if (this.match.phase !== 'live') return;
    this.bad.step(dt, (f) => this.match.player(f.UserId));
    if (this.match.phase !== 'live') return;
    if (!this.bad.active()) this.sky.step(dt, this.zone !== undefined && this.zone.stage >= this.zoneStages.size() - 2);
    this.horde.step(dt, this.match.phase === 'live');
    if (this.horde.active()) this.loot.settle(dt);
    if (this.zone) {
      const stageWas = this.zone.stage;
      this.zone = stepZone(this.zone, this.zoneStages, dt, this.plan.half);
      if (this.zone.stage !== stageWas && this.zone.stage === this.zoneStages.size() - 1)
        this.news.banner('circle', 'FINAL CIRCLE!');
      if (this.zone.stage !== stageWas) this.zoneSent = -1;
      this.placeZoneWall();
      this.state.SetAttribute('zoneFinal', this.zone.stage >= this.zoneStages.size() - 1);
      this.loot.step(dt, this.plan, this.rng, this.zone);
      this.zoneTick += dt;
      if (this.zoneTick >= 1) {
        this.zoneTick -= 1;
        for (const p of fighters()) {
          const root = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
          const hum = p.Character?.FindFirstChildOfClass('Humanoid');
          if (
            root &&
            hum &&
            hum.Health > 0 &&
            outsideZone(this.zone, root.Position.X, root.Position.Z)
          ) {
            hum.Health = math.max(0, hum.Health - this.zone.dps);
            inCombat(p);
            // For the respawn card's "why" (UX audit K14).
            if (hum.Health <= 0) p.SetAttribute('FellHow', 'storm');
          }
        }
      }
    }
    if (this.hill && this.hillMarker) {
      const top = this.hillTop();
      const teams: number[] = [];
      const standing: Fighter[] = [];
      for (const p of fighters()) {
        const root = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
        const hum = p.Character?.FindFirstChildOfClass('Humanoid');
        if (!root || !hum || hum.Health <= 0) continue;
        const flat = new Vector2(root.Position.X - top.X, root.Position.Z - top.Z).Magnitude;
        if (flat <= HILL_RADIUS && root.Position.Y - top.Y < 40) {
          teams.push(this.teamOf(p));
          standing.push(p);
        }
      }
      const scores = this.match.teamScores;
      const limit = this.mode.scoreLimit;
      const step = stepHill(this.hill, this.rng, this.plan.hillSites.size(), teams, dt, (t) => hillRate(t, scores, limit));
      const wasHolder = this.hill.holder;
      this.hill = step.state;
      // Each animal's own time on the haystack while their team holds it, for the results.
      if (this.hill.holder >= 0 && this.match.phase === 'live')
        for (const p of standing) if (this.teamOf(p) === this.hill.holder) bump(p, 'HillTime', dt);
      if (step.points > 0) this.match.addTeamScore(this.hill.holder, step.points);
      // Say so once when a trailing team starts scoring double on the haystack.
      const h0 = this.hill.holder;
      const boosted = h0 >= 0 && hillRate(h0, scores, limit) > 1 ? h0 : -1;
      if (boosted >= 0 && this.hillBoost !== boosted) this.broadcast(`${TEAM_NAMES[boosted]} is catching up: double points on the haystack!`);
      if (boosted >= 0 || (h0 >= 0 && hillRate(h0, scores, limit) === 1)) this.hillBoost = boosted;
      if (step.moved) {
        this.placeHill();
        this.broadcast('The haystack has moved!');
        this.news.banner('hill', 'THE HAYSTACK HAS MOVED!');
      }
      if (this.hill.holder !== wasHolder) {
        const h = this.hill.holder;
        this.hillMarker.Color =
          h >= 0
            ? TEAM_COLORS[h]
            : h === HILL_CONTESTED
              ? Color3.fromRGB(255, 255, 255)
              : Color3.fromRGB(255, 210, 60);
        const beam = this.hillMarker.FindFirstChild('HillBeacon') as BasePart | undefined;
        if (beam) beam.Color = this.hillMarker.Color;
        tintHillStakes(this.hillMarker.FindFirstChild('HillStakes'), this.hillMarker.Color);
      }
      this.state.SetAttribute('hillHolder', this.hill.holder);
      const coming = this.plan.hillSites[this.hill.next];
      this.state.SetAttribute('hillNextX', coming.x);
      this.state.SetAttribute('hillNextZ', coming.z);
      this.state.SetAttribute('hillMoveIn', this.hill.rotateIn);
    }
    if (this.eggs.size() > 0) {
      for (const p of fighters()) {
        const root = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
        const hum = p.Character?.FindFirstChildOfClass('Humanoid');
        if (!root || !hum || hum.Health <= 0) continue;
        const pos = root.Position;
        moveCarried(this.eggs, p.UserId, pos.X, pos.Y + 4, pos.Z);
        this.handleEggEvents(touchEggs(this.eggs, p.UserId, this.teamOf(p), pos.X, pos.Y, pos.Z));
      }
      this.handleEggEvents(stepEggs(this.eggs, dt));
      for (let i = 0; i < this.eggs.size(); i++) {
        const e = this.eggs[i];
        const spin = CFrame.Angles(0, os.clock() * 1.5, 0);
        // A dropped egg rocks on its side, quicker as its return gets close (plan 10.16).
        const hurry = e.status === 'dropped' ? 1 + (1 - e.returnIn / 20) * 2 : 0;
        const wobble =
          e.status === 'dropped'
            ? CFrame.Angles(math.sin(os.clock() * 6 * hurry) * 0.35, 0, math.cos(os.clock() * 5 * hurry) * 0.25)
            : new CFrame();
        this.eggParts[i].CFrame = new CFrame(
          e.x,
          e.y + (e.status === 'home' ? 1 + math.sin(os.clock() * 2) * 0.5 : 0),
          e.z,
        ).mul(spin.mul(wobble));
      }
    }
  }

  private handleEggEvents(events: EggEvent[]): void {
    for (const e of events) {
      const who = fighterById(e.player);
      // Quicker while carrying (item 5): only until the egg is dropped or scored.
      if (e.kind === 'dropped' || e.kind === 'captured') who?.SetAttribute(CARRYING_ATTR, undefined);
      const name = who ? who.DisplayName : 'The coop';
      if (e.kind === 'taken') {
        who?.SetAttribute(EGG_GUARD_ATTR, os.clock() + EGG_GUARD_SECONDS);
        who?.SetAttribute(CARRYING_ATTR, true);
        if (who) bump(who, 'EggPlays', 1);
        this.broadcast(`${name} grabbed the ${TEAM_NAMES[e.team]} golden egg!`);
        this.news.banner('egg', `${TEAM_NAMES[e.team].upper()} EGG TAKEN!`, e.team);
      }
      else if (e.kind === 'dropped')
        this.broadcast(`${name} dropped the ${TEAM_NAMES[e.team]} golden egg!`);
      else if (e.kind === 'returned') {
        if (who) {
          bump(who, 'EggPlays', 1);
          this.noteMoment(who, 'return');
        }
        this.broadcast(`The ${TEAM_NAMES[e.team]} golden egg is back home.`);
      } else if (e.kind === 'captured') {
        this.broadcast(`${name} captured the ${TEAM_NAMES[e.team]} golden egg!`);
        if (typeIs(e.player, 'number')) captured(e.player);
        if (who) {
          bump(who, 'Captures', 1);
          this.noteMoment(who, 'capture');
          this.lastBlow = { who: who.UserId, victim: -1, at: serverNow() };
        }
        this.news.banner('gold', `${name.upper()} SCORES!`, e.scoringTeam);
        this.match.addTeamScore(e.scoringTeam, 1, e.player);
      }
    }
    for (let i = 0; i < this.eggs.size(); i++)
      this.state.SetAttribute(`egg${i}`, this.eggs[i].status);
  }

  // ---- match flow ----------------------------------------------------------

  /**
   * A safety net (launch phase 4, item 82): an animal that ends up well under the ground (a hard
   * knock through a thin spot, or a physics hiccup) is put back on the surface where it is, still
   * moving sideways but not down, rather than falling forever or being stuck in the earth.
   */
  private rescueUnderground(): void {
    for (const f of fighters()) {
      const root = f.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      const hum = f.Character?.FindFirstChildOfClass('Humanoid');
      if (!root || !hum || hum.Health <= 0 || f.GetAttribute('InLobby') === true) continue;
      const pos = root.Position;
      const ground = heightAt(this.plan, pos.X, pos.Z);
      if (pos.Y > ground - UNDERGROUND) continue;
      const v = root.AssemblyLinearVelocity;
      const real = asPlayer(f);
      if (real) this.guard.grace(real, 1);
      root.AssemblyLinearVelocity = new Vector3(v.X * 0.3, 0, v.Z * 0.3);
      root.CFrame = new CFrame(new Vector3(pos.X, ground + 4, pos.Z)).mul(root.CFrame.Rotation);
      // Say what happened (UX audit R13).
      if (real) remote('Slowed').FireClient(real, 'rescue');
      warn(`[rescue] ${f.Name} was ${math.floor(ground - pos.Y)} studs under the ground at ${math.floor(pos.X)}, ${math.floor(pos.Z)}`);
    }
  }

  private heartbeat(dt: number): void {
    if (!this.match || this.building) return;
    if (this.match.phase === 'ended') {
      const was = math.ceil(this.endTimer);
      this.endTimer -= dt;
      if (this.endTimer <= 0) this.newRound();
      // The results count down to the next match, a second at a time.
      else if (math.ceil(this.endTimer) !== was) this.state.SetAttribute('timeLeft', this.endTimer);
      return;
    }
    // A match only AI animals are left in (every person went back to the lobby menu) is called
    // off, so the next PLAY starts a fresh match of the picked mode instead of waiting for the
    // AI animals to finish one nobody is watching.
    if (this.match.phase !== 'waiting' && !this.someoneReady()) {
      this.emptyFor += dt;
      if (this.emptyFor >= 3) {
        this.emptyFor = 0;
        task.spawn(() => this.newRound());
        return;
      }
    } else this.emptyFor = 0;
    // Nothing starts by itself: a match waits until a person has picked a mode and pressed PLAY.
    if (this.match.phase !== 'waiting' || (this.someoneReady() && os.clock() >= this.settleUntil)) this.handleMatchEvents(this.match.tick(dt));
    this.combat.step(dt);
    this.stepObjectives(dt);
    if (this.match.phase === 'live') this.news.step(this.plan);
    this.handleMatchEvents(this.match.drain());
    for (const p of Players.GetPlayers()) {
      if (p.GetAttribute(YARD_ATTR) !== undefined) continue;
      const root = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      if (root) this.guard.check(p, root, this.plan.city !== undefined);
    }
    this.rescueClock += dt;
    if (this.rescueClock >= 0.25) {
      this.rescueClock = 0;
      this.rescueUnderground();
    }
    this.ai.step(dt);
    this.stateClock += dt;
    if (this.stateClock >= 1 / STATE_HZ) {
      this.stateClock = 0;
      this.publish();
    }
  }

  /** GO: let everyone go where they stand. */
  private releaseAll(): void {
    const serial = this.roundSerial;
    const order = fighters().sort((a, b) => (isAI(a) ? 1 : 0) < (isAI(b) ? 1 : 0));
    task.spawn(() => {
      let n = 0;
      for (const p of order) {
        if (serial !== this.roundSerial || this.match.phase !== 'live') return;
        if (!this.match.player(p.UserId) || this.spawning.has(p)) continue;
        if (!this.alive(p)) this.spawn(p);
        // A hero picked in the last moment: the new one, on the same spot.
        else if (p.Character!.GetAttribute('Animal') !== p.GetAttribute('Animal')) this.spawn(p, p.Character!.GetPivot());
        else this.release(p);
        if (isAI(p) && ++n % RELEASES_PER_FRAME === 0) RunService.Heartbeat.Wait();
      }
    });
  }

  // ---- Bad Egg: a match of rounds --------------------------------------------

  private winRound(team: number, by: number): MatchEvent[] {
    this.match.addTeamScore(team, 1, by);
    return this.match.drain();
  }

  /**
   * The next round: people who were waiting take an AI animal's place, AI animals fill any other
   * gaps, and everyone gets a fresh body at their side's new end, held until GO.
   */
  private nextBadEggRound(): void {
    if (this.match.phase !== 'live') return;
    this.bad.begin();
    this.match.nextRound((id) => fighterById(id)?.GetAttribute('InLobby') !== true);
    this.seating = true;
    for (const p of [...this.seats]) if (p.Parent && p.GetAttribute('InLobby') !== true) this.seat(p);
    this.seats.clear();
    this.ai.fill();
    this.seating = false;
    this.combat.clear();
    for (const f of fighters()) if (this.match.player(f.UserId)?.alive) this.spawn(f);
  }

  private startBadEggRound(): void {
    this.match.between = false;
    this.broadcast('Go!');
    this.bad.go((f) => this.match.player(f.UserId));
    this.releaseAll();
  }

  private handleMatchEvents(events: MatchEvent[]): void {
    for (const e of events) {
      if (e.kind === 'phase') {
        if (e.phase === 'live') {
          if (!this.bad.active()) this.broadcast(this.mode.objective === 'flag' ? 'The doors are open. Go get their egg!' : 'Go!');
          this.swingDoors(true);
          // Everyone is already in place: let them go there, people first. Anyone without a body
          // (knocked out while waiting) gets one.
          if (this.bad.active()) this.startBadEggRound();
          else this.releaseAll();
        } else if (e.phase === 'countdown') {
          const secs = this.mode.countdown ?? COUNTDOWN_SECONDS;
          this.swingDoors(false);
          // The crop-duster flies in over everyone as they wait, and is half way across at GO.
          if (this.planeLine) this.flyPlane(this.planeLine, secs);
          // A custom match that waited for people: anyone who wandered off meanwhile goes to their start.
          if (this.holding())
            for (const f of fighters()) {
              const root = f.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
              if (root && !root.Anchored && this.alive(f) && !this.spawning.has(f) && this.match.player(f.UserId)) this.spawn(f);
            }
          this.broadcast(
            this.mode.objective === 'flag'
              ? `Pick your hero. The barn doors open in ${secs}…`
              : `${this.mode.name} starts in ${secs}…`,
          );
        } else if (e.phase === 'waiting') {
          this.swingDoors(true);
          // Too few left to start: nobody stands held while the match waits for more.
          if (!this.holding())
            for (const f of fighters()) {
              const root = f.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
              if (!root?.Anchored || !this.match.player(f.UserId)) continue;
              root.Anchored = false;
              root.SetNetworkOwner(asPlayer(f));
            }
        }
      } else if (e.kind === 'knockout') {
        const v = fighterById(e.victim);
        const a = fighterById(e.attacker);
        // Who knocked them out, so every client can play the attacker's knockout effect.
        if (v && a && a !== v) v.Character?.SetAttribute('KnockedBy', a.UserId);
        if (v && a && a !== v) this.broadcast(`${a.DisplayName} knocked out ${v.DisplayName}`);
        const ap = a ? asPlayer(a) : undefined;
        if (ap && a !== v) funnelStep(ap, 'knockout');
        else if (v) this.broadcast(`${v.DisplayName} got scrambled`);
      } else if (e.kind === 'respawn') {
        const p = fighterById(e.player);
        if (p) this.spawn(p);
      } else if (e.kind === 'eliminated') {
        const p = fighterById(e.player);
        if (p) {
          p.SetAttribute('Place', e.place);
          // The top bar already counts who's left, and the knockout line names them: a line for
          // every one flooded the feed in Barnyard War (playtest #139). Only the last few count.
          const left = this.match.aliveCount();
          if (left <= 5) this.broadcast(`${p.DisplayName} is out. ${left} left.`);
        }
      } else if (e.kind === 'overtime') {
        // Tied at time (launch phase 5, item 51).
        const what = this.mode.objective === 'flag' ? 'capture' : this.mode.objective === 'hill' ? 'point' : 'knockout';
        this.state.SetAttribute('overtime', true);
        this.news.banner('gold', 'SUDDEN DEATH!');
        this.broadcast(`Tied! Sudden death: the next ${what} wins.`);
      } else if (e.kind === 'end') {
        for (const f of fighters()) {
          if (f.GetAttribute('Spectating') === true || f.GetAttribute('InLobby') === true) continue;
          const won = f.UserId === e.winnerPlayer || (e.winnerTeam >= 0 && f.GetAttribute('Team') === e.winnerTeam);
          for (const id of this.combat.arsenal(f)?.loadout ?? loadoutOf(f)) tallyPick(this.combat.balance.tally, id, isAI(f), won);
        }
        if (this.mode.objective === 'extract') {
          const r = this.horde.summary();
          this.combat.balance.tally.horde = {
            rounds: 1,
            waves: r.wave,
            rescued: this.match.rescued ? 1 : 0,
            leftBehind: this.leftBehind ? 1 : 0,
            overrun: !this.match.rescued && !this.leftBehind && !this.beaconDark ? 1 : 0,
            rotterKills: r.kills,
            fenceLost: r.fenceLost,
            livesUsed: this.match.startLives - this.match.lives,
            beaconDark: this.beaconDark ? 1 : 0,
          };
        }
        this.combat.balance.finish(this.mode.id);
        this.endTimer = END_SCREEN_SECONDS;
        // A draw says how close it was (UX audit E15).
        let text = 'Draw!';
        if (this.mode.teams === 2) text = `Draw! ${this.match.teamScores[0]} to ${this.match.teamScores[1]}`;
        else if (this.mode.objective !== 'survival') {
          let top = 0;
          for (const f of fighters()) top = math.max(top, this.match.player(f.UserId)?.score ?? 0);
          if (top > 0) text = `Draw! Tied on ${top}`;
        }
        if (e.winnerTeam >= 0) {
          // With the final score (playtest #59), outside the last-team-standing mode.
          const sc = this.match.teamScores;
          text =
            this.mode.objective === 'survival' || sc.size() !== 2
              ? `${TEAM_NAMES[e.winnerTeam]} wins!`
              : `${TEAM_NAMES[e.winnerTeam]} wins ${sc[e.winnerTeam]} to ${sc[1 - e.winnerTeam]}!`;
        }
        else if (e.winnerPlayer >= 0) {
          const w = fighterById(e.winnerPlayer);
          text =
            this.mode.objective === 'survival'
              ? `${w?.DisplayName ?? 'Someone'} is the last ${LAST_NOUN[tostring(w?.Character?.GetAttribute('Animal') ?? '')] ?? 'one'} standing!`
              : `${w?.DisplayName ?? 'Someone'} wins!`;
        }
        if (this.mode.objective === 'extract') {
          let saved = 0;
          let all = 0;
          for (const f of fighters()) {
            if (f.GetAttribute('Spectating') === true || f.GetAttribute('InLobby') === true) continue;
            all++;
            if (f.GetAttribute('Rescued') === true) saved++;
          }
          text = this.match.rescued
            ? saved < all
              ? `Rescued! ${saved} of ${all} made it off the hill.`
              : 'Rescued! The chopper made it off the hill.'
            : this.leftBehind
              ? 'Left behind! Nobody made it to the pad.'
              : this.beaconDark
                ? 'The beacon went dark! The chopper never found the hill.'
                : 'Overrun! Everyone was down at once.';
        }
        if (this.match.mercy) {
          text = `${TEAM_NAMES[e.winnerTeam] ?? 'A team'} wins early: too far ahead to catch!`;
          this.state.SetAttribute('mercy', true);
        }
        // Won by a knockout or a capture just now, not by the clock: the screens slow it down.
        const blow = this.lastBlow;
        if (blow && serverNow() - blow.at < 1) {
          this.state.SetAttribute('lastBlow', `${blow.who},${blow.victim},${blow.at}`);
          const by = fighterById(blow.who);
          if (by) this.noteMoment(by, 'win');
        }
        this.finalPlaces(e.winnerTeam, e.winnerPlayer);
        this.state.SetAttribute('winner', text);
        this.state.SetAttribute('winnerTeam', e.winnerTeam);
        this.state.SetAttribute('winnerPlayer', e.winnerPlayer);
        this.broadcast(text);
        this.publish();
      }
    }
  }

  private publish(): void {
    const m = this.match;
    this.state.SetAttribute('phase', m.phase);
    this.state.SetAttribute('timeLeft', m.phase === 'ended' ? this.endTimer : m.phase === 'live' && this.bad.active() ? this.bad.clock() : m.timeLeft);
    this.state.SetAttribute('scores', m.teamScores.join(','));
    // Team milestones (plan 10.13): a banner and fireworks over the leading base.
    // Only in the bigger team modes (UX audit G15): in a 4v4 they went off every few minutes.
    if (m.phase === 'live' && this.mode.teams > 0 && this.mode.objective === 'knockouts' && this.mode.teamSize >= 8)
      m.teamScores.forEach((score, t) => {
        for (const share of MILESTONES) {
          const at = math.floor(this.mode.scoreLimit * share);
          const key = `${t}:${at}`;
          if (score < at || this.milestones.has(key)) continue;
          this.milestones.add(key);
          this.news.banner('gold', `${TEAM_NAMES[t].upper()} HITS ${at}!`, t);
          this.state.SetAttribute('milestone', `${t}:${at}:${this.roundSerial}`);
        }
      });
    this.state.SetAttribute('alive', m.aliveCount());
    this.state.SetAttribute('teamAlive', this.mode.teams > 0 ? m.aliveByTeam().join(',') : '');
    this.state.SetAttribute('players', m.playerCount());
    this.state.SetAttribute('minPlayers', this.mode.minPlayers);
    for (let i = 0; i < this.eggs.size(); i++) {
      const e = this.eggs[i];
      this.state.SetAttribute(`egg${i}Pos`, new Vector3(e.x, e.y, e.z));
      this.state.SetAttribute(`egg${i}Carrier`, e.carrier);
      this.state.SetAttribute(`egg${i}Return`, e.status === 'dropped' ? e.returnIn : 0);
    }
    for (const p of fighters()) {
      const mp = m.player(p.UserId);
      if (!mp) continue;
      p.SetAttribute('Score', mp.score);
      p.SetAttribute('Knockouts', mp.knockouts);
      p.SetAttribute('Deaths', mp.deaths);
      // Ping for the scoreboard (launch phase 4, item 146), in milliseconds, round trip.
      const real = asPlayer(p);
      if (real) {
        const ms = math.floor(real.GetNetworkPing() * 2000 + 0.5);
        const was = p.GetAttribute('Ping');
        if (!typeIs(was, 'number') || math.abs(was - ms) >= 5) p.SetAttribute('Ping', ms);
      }
    }
  }

  /**
   * Everyone's final place, by the mode's goal (shared/results.ts), so the podium, the awards and
   * "YOU: #N" all read the same order (playtest #121, #122, #85).
   */
  private finalPlaces(winnerTeam: number, winnerPlayer: number): void {
    const rows: ResultRow[] = [];
    const n = (f: Fighter, key: string) => {
      const v = f.GetAttribute(key);
      return typeIs(v, 'number') ? v : 0;
    };
    for (const f of fighters()) {
      const mp = this.match.player(f.UserId);
      if (!mp || f.GetAttribute('Spectating') === true) continue;
      rows.push({
        id: f.UserId, team: mp.team, alive: mp.alive, out: mp.place, knockouts: mp.knockouts, deaths: mp.deaths,
        splats: n(f, 'Splats'), hill: n(f, 'HillTime'), captures: n(f, 'Captures'), plays: n(f, 'EggPlays'),
      });
    }
    const order = rankResults(this.mode.objective, rows, winnerTeam, winnerPlayer);
    order.forEach((id, i) => fighterById(id)?.SetAttribute('Place', i + 1));
  }

  /** Something worth remembering: if it makes the best stretch of the match, every screen keeps that piece of its recording. */
  private noteMoment(who: Fighter, kind: MomentKind): void {
    const m = this.moments.note(who.UserId, kind, serverNow());
    if (m) remote('Moment').FireAllClients(m.who, m.from, m.to, momentWords(m.kos, m.kinds), m.score);
  }

  private broadcast(text: string): void {
    this.feed.FireAllClients(text);
  }
}

/** Studio only: try one of the city's weathers. */
function devMood(): CityMood | undefined {
  const m = Workspace.GetAttribute('DevMood');
  return typeIs(m, 'string') && m in MOODS ? (m as CityMood) : undefined;
}

function devBiome(): Biome | undefined {
  const b = Workspace.GetAttribute('DevBiome');
  return b === 'summer' || b === 'autumn' || b === 'winter' || b === 'spring' ? b : undefined;
}

/** Add to a number attribute (the results' per-animal goal counts). */
function bump(f: Fighter, key: string, by: number): void {
  const v = f.GetAttribute(key);
  f.SetAttribute(key, (typeIs(v, 'number') ? v : 0) + by);
}
