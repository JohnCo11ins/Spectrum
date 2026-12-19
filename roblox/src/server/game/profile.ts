import { AnalyticsService, Players, RunService, Workspace } from '@rbxts/services';
import {
  FIRST_WIN_XP, PRAISE_XP, ITEMS, PREMIUM_ROAD, RECEIPTS_KEPT, OUTFITS, SACK_XP, SEASON, SEASON_ENDS, SEASON_ID, SLOTS, cleanProfile, rerollFor, todaysChallenges, item, levelOf, rollSack, roundXp,
  slotAttr, tierAt, weekOf, weeklyFor, type ChallengeDef, type Profile, type ProfileView,
} from 'shared/cosmetics';
import { onKnockout, onLeaveMatch } from './events';
import { startStore } from './store';
import { custom } from './custom';
import { friendsHere, startSocial } from './social';
import { startOps } from './ops';
import { matchState, remote } from 'shared/net';
import { Rng } from 'shared/rng';
import { allow } from './limits';
import { LEARNING_ATTR, LEARNING_SECONDS, isNewPlayer, isTipId } from 'shared/onboarding';
import { isWeaponId } from 'shared/weapons';
import { KEEPSAKE_ATTR, PAIR_NAMES, SAVED_PAIRS, cleanPairs, keepsakes, packKeepsakes, packPair, readPair } from 'shared/arsenal';
import { ANIMAL_IDS } from 'shared/animals';
import { heroLevel, heroLevelAttr, heroPoints, newHeroRecord, spotlight, type HeroRecord } from 'shared/heroes';
import { forgetFunnel, funnelStep } from './funnel';
import { SaveStore } from './saves';

/**
 * Each player's cosmetics and progress (plan phase 11): what they own and wear, their XP and
 * level, season rewards, feed sacks and today's challenges. Saved through SaveStore (./saves.ts):
 * locked to one server, retried, autosaved and backed up; in Studio it lasts the session. What a player wears is published as player
 * attributes (Cos_hat and so on) so every client can draw it.
 *
 * In Studio every item is unlocked, so the whole catalogue can be tried on while building.
 */

const today = () => math.floor(os.time() / 86400);

export function startProfiles(): void {
  const profiles = new Map<Player, Profile>();
  const net = remote('Profile');
  const saveNote = remote('SaveStatus');
  const reward = remote('Reward');
  const unboxed = remote('Unboxed');
  const rng = new Rng(os.time() % 100000);
  const studio = RunService.IsStudio();
  const state = matchState();

  // Same data store as before, so existing progress carries over (old saves are upgraded).
  const saves = new SaveStore<Profile>({
    name: 'CluckProfile-v1',
    label: 'profile',
    clean: cleanProfile,
    current: (p) => profiles.get(p),
    status: (p, s) => saveNote.FireClient(p, s),
  });
  const touch = (p: Player) => saves.touch(p);

  const shown = (list: ChallengeDef[], progress: Record<string, number>, done: string[]) =>
    list.map((c) => ({
      id: c.id,
      text: c.text,
      goal: c.goal,
      xp: c.xp,
      progress: math.min(progress[c.id] ?? 0, c.goal),
      done: done.includes(c.id),
      where: c.where,
    }));
  const view = (p: Player, prof: Profile): ProfileView => {
    const lv = levelOf(prof.xp);
    return {
      profile: prof,
      level: lv.level,
      into: lv.into,
      need: lv.need,
      challenges: shown(todaysChallenges(prof), prof.progress, prof.done),
      weekly: shown(weeklyFor(prof.week), prof.wprogress, prof.wdone),
      seasonPass: p.GetAttribute('SeasonPass') === true,
      vip: p.GetAttribute('VIP') === true,
    };
  };
  const push = (p: Player) => {
    const prof = profiles.get(p);
    if (!prof) return;
    net.FireClient(p, view(p, prof));
    // A short record anyone can see on the scoreboard (UX audit P20).
    p.SetAttribute('Record', `${prof.stats.wins} wins · ${prof.stats.knockouts} knockouts · ${prof.stats.matches} matches`);
  };
  // Safe while learning in a first match (UX audit O6), until the coach is done or skipped, the
  // match ends, or two minutes after their first spawn.
  const learnOver = new Set<Player>();
  const setLearning = (p: Player, prof: Profile) => {
    const on = !learnOver.has(p) && isNewPlayer(prof.matches) && !prof.tips.includes('coach');
    p.SetAttribute(LEARNING_ATTR, on ? true : undefined);
    if (on && p.GetAttribute('LearnTimer') === undefined) {
      p.SetAttribute('LearnTimer', true);
      const c = p.CharacterAdded.Connect(() => {
        c.Disconnect();
        task.delay(LEARNING_SECONDS, () => {
          learnOver.add(p);
          p.SetAttribute(LEARNING_ATTR, undefined);
        });
      });
    }
  };
  Players.PlayerRemoving.Connect((p) => learnOver.delete(p));

  /** This player's record with the hero they are playing (AAA audit 5.19). */
  const heroRecord = (p: Player, prof: Profile): HeroRecord | undefined => {
    const id = p.Character?.GetAttribute('Animal') ?? p.GetAttribute('Animal');
    if (!ANIMAL_IDS.some((x) => x === id)) return undefined;
    let r = prof.heroes[id as string];
    if (!r) prof.heroes[id as string] = r = newHeroRecord();
    return r;
  };
  /** Their level with each hero, for everyone to see (the trim on tags and the scoreboard). */
  const showHeroes = (p: Player, prof: Profile) => {
    for (const id of ANIMAL_IDS) {
      const r = prof.heroes[id];
      if (r) p.SetAttribute(heroLevelAttr(id), heroLevel(heroPoints(r)).level);
    }
  };

  const wear = (p: Player, prof: Profile) => {
    for (const slot of SLOTS) {
      const id = prof.equipped[slot];
      p.SetAttribute(slotAttr(slot), id ?? undefined);
    }
    p.SetAttribute('Level', levelOf(prof.xp).level);
    p.SetAttribute('Matches', prof.matches);
    p.SetAttribute(KEEPSAKE_ATTR, packKeepsakes(prof.stats.weapons));
    showHeroes(p, prof);
    setLearning(p, prof);
  };

  /** New day: fresh challenges. New week: fresh weekly ones. */
  const roll = (prof: Profile) => {
    const d = today();
    if (prof.day !== d) {
      prof.day = d;
      prof.progress = {};
      prof.done = [];
    }
    const w = weekOf(d);
    if (prof.week !== w) {
      prof.week = w;
      prof.wprogress = {};
      prof.wdone = [];
    }
  };

  /** Give items (packs, the group card, the Golden Road); returns the ones that were new. */
  const give = (p: Player, prof: Profile, ids: string[]): string[] => {
    const added: string[] = [];
    for (const id of ids) if (item(id) && !prof.owned.includes(id)) {
      prof.owned.push(id);
      added.push(id);
    }
    return added;
  };

  /** Golden Road rewards for every tier reached, for season pass owners (item 168). */
  const claimPremium = (p: Player, prof: Profile) => {
    if (p.GetAttribute('SeasonPass') !== true) return;
    const reached = tierAt(levelOf(prof.xp).level);
    for (const r of PREMIUM_ROAD) {
      if (r.tier <= prof.premiumClaimed || r.tier > reached) continue;
      prof.premiumClaimed = r.tier;
      if (r.item && give(p, prof, [r.item]).size() > 0) reward.FireClient(p, 'tier', r.tier, r.item, 0);
    }
  };

  /** Give the season rewards for every tier reached and not yet given. */
  const claimTiers = (p: Player, prof: Profile) => {
    const reached = tierAt(levelOf(prof.xp).level);
    while (prof.claimed < reached) {
      prof.claimed++;
      const r = SEASON[prof.claimed - 1];
      if (r.item && !prof.owned.includes(r.item)) prof.owned.push(r.item);
      if (r.sacks) prof.sacks += r.sacks;
      reward.FireClient(p, 'tier', prof.claimed, r.item ?? '', r.sacks ?? 0);
    }
  };

  const addXp = (p: Player, prof: Profile, amount: number) => {
    const before = levelOf(prof.xp).level;
    prof.xp += amount;
    const after = levelOf(prof.xp).level;
    if (after > before) {
      p.SetAttribute('Level', after);
      // The tier reached at this level, so the level-up card can say what it unlocked (item 21).
      const r = SEASON[tierAt(after) - 1];
      reward.FireClient(p, 'level', after, r?.item ?? '', r?.sacks ?? 0);
      claimTiers(p, prof);
      claimPremium(p, prof);
    }
  };

  /** Count towards today's and this week's challenges; finishing one pays its XP. */
  const count = (p: Player, stat: string, n: number) => {
    const prof = profiles.get(p);
    if (!prof || n <= 0 || custom.match) return;
    roll(prof);
    let changed = false;
    const tick = (list: ChallengeDef[], progress: Record<string, number>, done: string[]) => {
      for (const c of list) {
        if (c.stat !== stat || done.includes(c.id)) continue;
        const now = math.min((progress[c.id] ?? 0) + n, c.goal);
        progress[c.id] = now;
        changed = true;
        if (now >= c.goal) {
          done.push(c.id);
          reward.FireClient(p, 'challenge', c.text, c.xp);
          addXp(p, prof, c.xp);
        } else if (c.goal >= 3 && (now === c.goal - 1 || (now * 2 >= c.goal && (now - n) * 2 < c.goal)))
          // Progress in the match (UX audit P8): at halfway and one to go, not every tick.
          reward.FireClient(p, 'cprogress', c.text, now, c.goal);
      }
    };
    tick(todaysChallenges(prof), prof.progress, prof.done);
    tick(weeklyFor(prof.week), prof.wprogress, prof.wdone);
    if (changed) touch(p);
  };

  /** The season has ended: show once what this player earned in it (item 26). */
  const seasonEnd = (p: Player, prof: Profile) => {
    if (os.time() < SEASON_ENDS || prof.seasonSeen >= SEASON_ID) return;
    prof.seasonSeen = SEASON_ID;
    const earned: string[] = [];
    for (let t = 1; t <= prof.claimed; t++) {
      const id = SEASON[t - 1].item;
      if (id) earned.push(id);
    }
    for (const r of PREMIUM_ROAD) if (r.tier <= prof.premiumClaimed && r.item) earned.push(r.item);
    reward.FireClient(p, 'seasonEnd', levelOf(prof.xp).level, prof.claimed, earned);
    touch(p);
  };

  const load = (p: Player) => {
    const prof = saves.load(p);
    // Studio: a fresh profile each session, so the first-match help would show every time;
    // the Workspace attribute DevNewPlayer brings it back for testing.
    if (studio && Workspace.GetAttribute('DevNewPlayer') !== true && prof.matches === 0) prof.matches = 10;
    if (studio) for (const it of ITEMS) if (!prof.owned.includes(it.id)) prof.owned.push(it.id);
    // Coming back (launch phase 9, item 185): the day of their last challenges is the last day
    // they played, so a gap of one day is a next-day return.
    if (prof.day > 0 && prof.matches > 0 && !studio) {
      const gap = today() - prof.day;
      if (gap === 1) pcall(() => AnalyticsService.LogCustomEvent(p, 'ReturnedNextDay', 1));
      else if (gap > 1 && gap <= 7) pcall(() => AnalyticsService.LogCustomEvent(p, 'ReturnedThisWeek', gap));
    }
    // A welcome back for anyone returning on a new day (UX audit P22), sent once they're in.
    const back = prof.day > 0 && prof.matches > 0 && today() - prof.day >= 1;
    roll(prof);
    if (p.Parent !== Players) return;
    profiles.set(p, prof);
    if (back) task.delay(4, () => p.Parent === Players && reward.FireClient(p, 'welcome', prof.firstWinDay !== today() ? FIRST_WIN_XP : 0));
    claimTiers(p, prof);
    wear(p, prof);
    push(p);
    funnelStep(p, 'lobby');
    task.delay(8, () => {
      if (profiles.get(p) === prof) seasonEnd(p, prof);
    });
  };

  // The shop, friends and the group: they need the profiles, so they get these hooks.
  const finishedFns: ((p: Player, prof: Profile) => void)[] = [];
  const api = {
    onFinished: (fn: (p: Player, prof: Profile) => void) => finishedFns.push(fn),
    get: (p: Player) => profiles.get(p),
    loaded: (p: Player) => saves.loaded(p),
    touch,
    push,
    save: (p: Player) => saves.save(p),
    give,
    claimPremium,
    reward: (p: Player, ...args: unknown[]) => reward.FireClient(p, ...args),
    receiptsKept: RECEIPTS_KEPT,
  };
  startStore(api);
  startSocial(api);
  startOps(api);

  // Lifetime knockouts by weapon (item 25).
  onKnockout((id, weapon) => {
    const p = Players.GetPlayerByUserId(id);
    const prof = p && profiles.get(p);
    if (!prof || custom.match) return;
    prof.stats.knockouts++;
    const hero = heroRecord(p, prof);
    if (hero) hero.kos++;
    // A bonk isn't one of the weapons in the career list.
    if (!isWeaponId(weapon)) return;
    const kos = (prof.stats.weapons[weapon] ?? 0) + 1;
    prof.stats.weapons[weapon] = kos;
    // A keepsake for the weapon at set counts (AAA audit 6.15).
    if (keepsakes(kos) > keepsakes(kos - 1)) {
      p.SetAttribute(KEEPSAKE_ATTR, packKeepsakes(prof.stats.weapons));
      reward.FireClient(p, 'keepsake', weapon, keepsakes(kos));
    }
  });

  Players.PlayerAdded.Connect((p) => {
    funnelStep(p, 'joined');
    load(p);
  });
  for (const p of Players.GetPlayers()) task.spawn(load, p);
  Players.PlayerRemoving.Connect((p) => {
    paidEarly(p);
    saves.leave(p);
    profiles.delete(p);
    forgetFunnel(p);
  });

  // A one-time tip was shown (shared/onboarding.ts): remember it.
  remote('TipSeen').OnServerEvent.Connect((p, id) => {
    const prof = profiles.get(p);
    if (!prof || !isTipId(id) || prof.tips.includes(id) || !allow(p, 'TipSeen', 2, 4)) return;
    prof.tips.push(id);
    touch(p);
    if (id === 'coach') setLearning(p, prof);
  });

  remote('Equip').OnServerEvent.Connect((p, slot, id) => {
    const prof = profiles.get(p);
    if (!prof || !typeIs(slot, 'string') || !typeIs(id, 'string') || !allow(p, 'Equip', 4, 8)) return;
    const it = item(id);
    if (!it || it.slot !== slot || !prof.owned.includes(id)) return;
    prof.equipped[it.slot] = id;
    p.SetAttribute(slotAttr(it.slot), id);
    touch(p);
    push(p);
  });

  // Saved outfits (UX audit P17): save what you have on, or put a saved look back on.
  remote('Outfit').OnServerEvent.Connect((p, action, index) => {
    const prof = profiles.get(p);
    if (!prof || !typeIs(index, 'number') || index < 1 || index > OUTFITS || index % 1 !== 0 || !allow(p, 'Outfit', 2, 4)) return;
    if (action === 'save') {
      while (prof.outfits.size() < index) prof.outfits.push('');
      const parts: string[] = [];
      for (const s of SLOTS) {
        const id = prof.equipped[s];
        if (id !== undefined) parts.push(`${s}=${id}`);
      }
      prof.outfits[index - 1] = parts.join(';');
    } else if (action === 'wear') {
      const saved = prof.outfits[index - 1];
      if (saved === undefined || saved === '') return;
      const want = new Map<string, string>();
      for (const pair of saved.split(';')) {
        const [s, id] = pair.split('=') as [string, string | undefined];
        const it = id !== undefined ? item(id) : undefined;
        if (it && it.slot === s && prof.owned.includes(it.id)) want.set(s, it.id);
      }
      for (const s of SLOTS) {
        const id = want.get(s);
        prof.equipped[s] = id;
        p.SetAttribute(slotAttr(s), id);
      }
    } else return;
    touch(p);
    push(p);
  });

  // Saved weapon pairs (AAA audit 6.7): keep the two given, or step a kept pair to the next name.
  remote('Pair').OnServerEvent.Connect((p, action, hero, spot, a, b) => {
    const prof = profiles.get(p);
    if (!prof || !ANIMAL_IDS.some((x) => x === hero) || !typeIs(spot, 'number') || spot < 1 || spot > SAVED_PAIRS || spot % 1 !== 0) return;
    if (!allow(p, 'Pair', 3, 8)) return;
    const list = cleanPairs(prof.pairs[hero as string]);
    const old = readPair(list[spot - 1]);
    if (action === 'save') {
      if (!isWeaponId(a) || !isWeaponId(b) || a === b) return;
      list[spot - 1] = packPair({ weapons: [a, b], name: old?.name ?? 0 });
    } else if (action === 'name' && old) list[spot - 1] = packPair({ weapons: old.weapons, name: (old.name + 1) % PAIR_NAMES.size() });
    else return;
    prof.pairs[hero as string] = list;
    touch(p);
    push(p);
  });

  // Swap one of today's challenges, once a day (UX audit P9).
  remote('Reroll').OnServerEvent.Connect((p, id) => {
    const prof = profiles.get(p);
    if (!prof || !typeIs(id, 'string') || !allow(p, 'Reroll', 1, 2)) return;
    roll(prof);
    if (prof.rerollDay === prof.day || prof.done.includes(id)) return;
    const swap = rerollFor(todaysChallenges(prof), id, prof.day);
    if (!swap) return;
    prof.rerollDay = prof.day;
    prof.reroll = `${id}>${swap.id}`;
    touch(p);
    push(p);
  });

  remote('OpenSack').OnServerEvent.Connect((p) => {
    const prof = profiles.get(p);
    if (!prof || prof.sacks <= 0 || !allow(p, 'OpenSack', 1, 2)) return;
    // In Studio everything is owned, so pretend only starters are, to show a real draw.
    const owned = new Set(studio ? ITEMS.filter((i) => i.starter).map((i) => i.id) : prof.owned);
    const got = rollSack(rng, owned);
    if (!got) {
      // Everything found: the sack turns into XP rather than doing nothing (UX audit P5).
      prof.sacks--;
      touch(p);
      reward.FireClient(p, 'sackXp', SACK_XP);
      addXp(p, prof, SACK_XP);
      push(p);
      return;
    }
    prof.sacks--;
    if (!prof.owned.includes(got.id)) prof.owned.push(got.id);
    touch(p);
    unboxed.FireClient(p, got.id);
    push(p);
  });

  // Emotes: the server stamps the character so everyone plays it (not mid-round while moving fast).
  const emoteAt = new Map<Player, number>();
  remote('Emote').OnServerEvent.Connect((p, id) => {
    const prof = profiles.get(p);
    const c = p.Character;
    if (!prof || !c || !typeIs(id, 'string') || !allow(p, 'Emote', 2, 3)) return;
    const it = item(id);
    if (!it || it.slot !== 'emote' || !prof.owned.includes(id)) return;
    const now = os.clock();
    if (now - (emoteAt.get(p) ?? 0) < 1) return;
    emoteAt.set(p, now);
    c.SetAttribute('Emote', `${id}:${math.floor(now * 10) % 100000}`);
  });

  // Movement for challenges: time jetting and the number of slides, from the pose relay.
  const jet = new Map<Player, number>();
  // And time in matches with each hero, added up every ten seconds.
  let heroFor = 0;
  RunService.Heartbeat.Connect((dt) => {
    heroFor += dt;
    if (heroFor >= 10) {
      if (state.GetAttribute('phase') === 'live')
        for (const [p, prof] of profiles) {
          const hero = p.GetAttribute('InLobby') !== true && p.Character ? heroRecord(p, prof) : undefined;
          if (!hero) continue;
          hero.time += math.floor(heroFor);
          touch(p);
        }
      heroFor = 0;
    }
    for (const p of Players.GetPlayers()) {
      const c = p.Character;
      if (c?.GetAttribute('Move') === 1) jet.set(p, (jet.get(p) ?? 0) + dt);
      const j = jet.get(p) ?? 0;
      if (j >= 5) {
        jet.set(p, j - 5);
        count(p, 'jetTime', 5);
      }
    }
  });
  const watchSlides = (c: Model, p: Player) => {
    let last = c.GetAttribute('Move');
    c.GetAttributeChangedSignal('Move').Connect(() => {
      const m = c.GetAttribute('Move');
      if (m === 2 && last !== 2) count(p, 'slides', 1);
      last = m;
    });
  };
  const watchPlayer = (p: Player) => {
    p.CharacterAdded.Connect((c) => watchSlides(c, p));
    if (p.Character) watchSlides(p.Character, p);
  };
  Players.PlayerAdded.Connect(watchPlayer);
  for (const p of Players.GetPlayers()) watchPlayer(p);

  // The end of a round: XP for everyone who played, and the round's challenge counts.
  let liveSince = os.clock();
  /**
   * Leaving mid-match (item 19): keep the XP earned so far (time played, knockouts and points,
   * no finishing bonus), so leaving early still earns something. Only after a real minute.
   */
  function paidEarly(p: Player): void {
    const prof = profiles.get(p);
    if (!prof || state.GetAttribute('phase') !== 'live' || p.GetAttribute('InLobby') === true) return;
    const seconds = os.clock() - liveSince;
    if (seconds < 60) return;
    const xp = roundXp({
      knockouts: (p.GetAttribute('Knockouts') as number | undefined) ?? 0,
      score: (p.GetAttribute('Score') as number | undefined) ?? 0,
      won: false,
      seconds,
      finished: false,
      healed: (p.GetAttribute('Healed') as number | undefined) ?? 0,
      vip: p.GetAttribute('VIP') === true,
      custom: custom.match !== undefined,
    });
    addXp(p, prof, xp.total);
  }
  // One thumbs up for each other player on the results screen (AAA audit 8.18): a little XP for them.
  const praised = new Set<string>();
  remote('Praise').OnServerEvent.Connect((p, id) => {
    if (!typeIs(id, 'number') || state.GetAttribute('phase') !== 'ended' || !allow(p, 'Praise', 4, 8)) return;
    const to = Players.GetPlayerByUserId(id);
    const prof = to && profiles.get(to);
    const key = `${p.UserId}:${id}`;
    if (!to || !prof || to === p || praised.has(key)) return;
    // Both have to have played.
    if (p.GetAttribute('Spectating') === true || to.GetAttribute('Spectating') === true || p.GetAttribute('InLobby') === true) return;
    praised.add(key);
    const xp = custom.match ? 0 : PRAISE_XP;
    to.SetAttribute('Praised', ((to.GetAttribute('Praised') as number | undefined) ?? 0) + 1);
    remote('Praise').FireClient(to, p.UserId, xp);
    if (xp <= 0) return;
    addXp(to, prof, xp);
    touch(to);
    push(to);
  });
  // Going back to the lobby mid-match pays the same as leaving the game (UX audit K1).
  onLeaveMatch(paidEarly);
  state.GetAttributeChangedSignal('phase').Connect(() => {
    const phase = state.GetAttribute('phase');
    if (phase === 'live') {
      liveSince = os.clock();
      praised.clear();
      for (const p of Players.GetPlayers()) p.SetAttribute('Praised', undefined);
    }
    if (phase !== 'ended') return;
    const seconds = os.clock() - liveSince;
    const winnerTeam = state.GetAttribute('winnerTeam');
    const winnerPlayer = state.GetAttribute('winnerPlayer');
    for (const p of Players.GetPlayers()) {
      const prof = profiles.get(p);
      if (!prof || p.GetAttribute('InLobby') === true) continue;
      const knockouts = (p.GetAttribute('Knockouts') as number | undefined) ?? 0;
      const score = (p.GetAttribute('Score') as number | undefined) ?? 0;
      const team = p.GetAttribute('Team');
      const won = (typeIs(winnerTeam, 'number') && winnerTeam >= 0 && team === winnerTeam) || winnerPlayer === p.UserId;
      const firstWin = won && !custom.match && prof.firstWinDay !== today();
      if (firstWin) prof.firstWinDay = today();
      const withFriends = friendsHere(p.UserId).some((f) => f.GetAttribute('InLobby') !== true);
      // The hero of the day pays once, for the first match finished as them (AAA audit 5.20).
      const played = p.Character?.GetAttribute('Animal') ?? p.GetAttribute('Animal');
      const spot = !custom.match && played === spotlight(today()) && prof.spotlightDay !== today();
      if (spot) prof.spotlightDay = today();
      const xp = roundXp({ knockouts, score, won, seconds, firstWin, vip: p.GetAttribute('VIP') === true, friends: withFriends, spotlight: spot, healed: (p.GetAttribute('Healed') as number | undefined) ?? 0, custom: custom.match !== undefined });
      const hero = heroRecord(p, prof);
      if (hero) {
        hero.matches++;
        if (won && !custom.match) hero.wins++;
        showHeroes(p, prof);
      }
      // Lifetime numbers (item 25); knockouts are counted as they happen.
      prof.stats.matches++;
      if (won && !custom.match) prof.stats.wins++;
      prof.stats.assists += (p.GetAttribute('Assists') as number | undefined) ?? 0;
      const animal = p.GetAttribute('Animal');
      if (typeIs(animal, 'string')) prof.stats.animals[animal] = (prof.stats.animals[animal] ?? 0) + 1;
      addXp(p, prof, xp.total);
      // Where this match leaves them, for the end screen's "N XP to level L" (UX audit E8).
      const after = levelOf(prof.xp);
      reward.FireClient(p, 'round', xp.parts, after.level, after.into, after.need);
      count(p, 'rounds', 1);
      count(p, 'knockouts', knockouts);
      count(p, 'objective', score);
      if (won) count(p, 'wins', 1);
      funnelStep(p, 'finished');
      prof.matches++;
      p.SetAttribute('Matches', prof.matches);
      setLearning(p, prof);
      for (const fn of finishedFns) task.spawn(fn, p, prof);
      touch(p);
      push(p);
    }
  });
}
