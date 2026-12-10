import { DataStoreService, Players, RunService } from '@rbxts/services';
import {
  ITEMS, SEASON, SLOTS, challengesFor, cleanProfile, item, levelOf, rollSack, roundXp, slotAttr, tierAt, type Profile,
} from 'shared/cosmetics';
import { matchState, remote } from 'shared/net';
import { Rng } from 'shared/rng';

/**
 * Each player's cosmetics and progress (plan phase 11): what they own and wear, their XP and
 * level, season rewards, feed sacks and today's challenges. Saved in a data store (in Studio
 * without data store access it lasts the session). What a player wears is published as player
 * attributes (Cos_hat and so on) so every client can draw it.
 *
 * In Studio every item is unlocked, so the whole catalogue can be tried on while building.
 */

/** What the client gets: the profile plus the numbers it would otherwise work out itself. */
export interface ProfileView {
  profile: Profile;
  level: number;
  into: number;
  need: number;
  challenges: { id: string; text: string; goal: number; xp: number; progress: number; done: boolean }[];
}

const KEY = (p: Player) => `u${p.UserId}`;
const today = () => math.floor(os.time() / 86400);

export function startProfiles(): void {
  const [ok, store] = pcall(() => DataStoreService.GetDataStore('CluckProfile-v1'));
  const profiles = new Map<Player, Profile>();
  const dirty = new Set<Player>();
  const net = remote('Profile');
  const reward = remote('Reward');
  const unboxed = remote('Unboxed');
  const rng = new Rng(os.time() % 100000);
  const studio = RunService.IsStudio();
  const state = matchState();

  const save = (p: Player) => {
    const prof = profiles.get(p);
    if (!ok || !prof || !dirty.has(p)) return;
    dirty.delete(p);
    const [saved, err] = pcall(() => store.SetAsync(KEY(p), prof));
    if (!saved) warn(`[profile] couldn't save for ${p.Name}: ${err}`);
  };
  const touch = (p: Player) => {
    if (dirty.has(p)) return;
    dirty.add(p);
    task.delay(20, () => save(p));
  };

  const view = (p: Player, prof: Profile): ProfileView => {
    const lv = levelOf(prof.xp);
    return {
      profile: prof,
      level: lv.level,
      into: lv.into,
      need: lv.need,
      challenges: challengesFor(prof.day).map((c) => ({
        id: c.id,
        text: c.text,
        goal: c.goal,
        xp: c.xp,
        progress: math.min(prof.progress[c.id] ?? 0, c.goal),
        done: prof.done.includes(c.id),
      })),
    };
  };
  const push = (p: Player) => {
    const prof = profiles.get(p);
    if (prof) net.FireClient(p, view(p, prof));
  };
  const wear = (p: Player, prof: Profile) => {
    for (const slot of SLOTS) {
      const id = prof.equipped[slot];
      p.SetAttribute(slotAttr(slot), id ?? undefined);
    }
    p.SetAttribute('Level', levelOf(prof.xp).level);
  };

  /** New day: fresh challenges. */
  const roll = (prof: Profile) => {
    const d = today();
    if (prof.day === d) return;
    prof.day = d;
    prof.progress = {};
    prof.done = [];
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
      reward.FireClient(p, 'level', after);
      claimTiers(p, prof);
    }
  };

  /** Count towards today's challenges; finishing one pays its XP. */
  const count = (p: Player, stat: string, n: number) => {
    const prof = profiles.get(p);
    if (!prof || n <= 0) return;
    roll(prof);
    let changed = false;
    for (const c of challengesFor(prof.day)) {
      if (c.stat !== stat || prof.done.includes(c.id)) continue;
      const now = math.min((prof.progress[c.id] ?? 0) + n, c.goal);
      prof.progress[c.id] = now;
      changed = true;
      if (now >= c.goal) {
        prof.done.push(c.id);
        reward.FireClient(p, 'challenge', c.text, c.xp);
        addXp(p, prof, c.xp);
      }
    }
    if (changed) touch(p);
  };

  const load = (p: Player) => {
    let raw: unknown;
    if (ok) {
      const [got, value] = pcall(() => store.GetAsync(KEY(p))[0]);
      if (got) raw = value;
    }
    const prof = cleanProfile(raw);
    if (studio) for (const it of ITEMS) if (!prof.owned.includes(it.id)) prof.owned.push(it.id);
    roll(prof);
    if (p.Parent !== Players) return;
    profiles.set(p, prof);
    claimTiers(p, prof);
    wear(p, prof);
    push(p);
  };

  Players.PlayerAdded.Connect((p) => load(p));
  for (const p of Players.GetPlayers()) task.spawn(load, p);
  Players.PlayerRemoving.Connect((p) => {
    save(p);
    profiles.delete(p);
    dirty.delete(p);
  });
  game.BindToClose(() => {
    for (const p of Players.GetPlayers()) save(p);
  });

  remote('Equip').OnServerEvent.Connect((p, slot, id) => {
    const prof = profiles.get(p);
    if (!prof || !typeIs(slot, 'string') || !typeIs(id, 'string')) return;
    const it = item(id);
    if (!it || it.slot !== slot || !prof.owned.includes(id)) return;
    prof.equipped[it.slot] = id;
    p.SetAttribute(slotAttr(it.slot), id);
    touch(p);
    push(p);
  });

  remote('OpenSack').OnServerEvent.Connect((p) => {
    const prof = profiles.get(p);
    if (!prof || prof.sacks <= 0) return;
    // In Studio everything is owned, so pretend only starters are, to show a real draw.
    const owned = new Set(studio ? ITEMS.filter((i) => i.starter).map((i) => i.id) : prof.owned);
    const got = rollSack(rng, owned);
    if (!got) return;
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
    if (!prof || !c || !typeIs(id, 'string')) return;
    const it = item(id);
    if (!it || it.slot !== 'emote' || !prof.owned.includes(id)) return;
    const now = os.clock();
    if (now - (emoteAt.get(p) ?? 0) < 1) return;
    emoteAt.set(p, now);
    c.SetAttribute('Emote', `${id}:${math.floor(now * 10) % 100000}`);
  });

  // Movement for challenges: time jetting and the number of slides, from the pose relay.
  const jet = new Map<Player, number>();
  RunService.Heartbeat.Connect((dt) => {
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
  state.GetAttributeChangedSignal('phase').Connect(() => {
    const phase = state.GetAttribute('phase');
    if (phase === 'live') liveSince = os.clock();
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
      const xp = roundXp({ knockouts, score, won, seconds });
      reward.FireClient(p, 'round', xp.parts, levelOf(prof.xp).level, levelOf(prof.xp).into, levelOf(prof.xp).need);
      addXp(p, prof, xp.total);
      count(p, 'rounds', 1);
      count(p, 'knockouts', knockouts);
      count(p, 'objective', score);
      if (won) count(p, 'wins', 1);
      touch(p);
      push(p);
    }
  });
}
