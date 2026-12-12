import { Players, RunService, Workspace } from '@rbxts/services';
import {
  ITEMS, SEASON, SLOTS, challengesFor, cleanProfile, item, levelOf, rollSack, roundXp, slotAttr, tierAt, type Profile, type ProfileView,
} from 'shared/cosmetics';
import { matchState, remote } from 'shared/net';
import { Rng } from 'shared/rng';
import { allow } from './limits';
import { isTipId } from 'shared/onboarding';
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
    p.SetAttribute('Matches', prof.matches);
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
    const prof = saves.load(p);
    // Studio: a fresh profile each session, so the first-match help would show every time;
    // the Workspace attribute DevNewPlayer brings it back for testing.
    if (studio && Workspace.GetAttribute('DevNewPlayer') !== true && prof.matches === 0) prof.matches = 10;
    if (studio) for (const it of ITEMS) if (!prof.owned.includes(it.id)) prof.owned.push(it.id);
    roll(prof);
    if (p.Parent !== Players) return;
    profiles.set(p, prof);
    claimTiers(p, prof);
    wear(p, prof);
    push(p);
    funnelStep(p, 'lobby');
  };

  Players.PlayerAdded.Connect((p) => {
    funnelStep(p, 'joined');
    load(p);
  });
  for (const p of Players.GetPlayers()) task.spawn(load, p);
  Players.PlayerRemoving.Connect((p) => {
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

  remote('OpenSack').OnServerEvent.Connect((p) => {
    const prof = profiles.get(p);
    if (!prof || prof.sacks <= 0 || !allow(p, 'OpenSack', 1, 2)) return;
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
      funnelStep(p, 'finished');
      prof.matches++;
      p.SetAttribute('Matches', prof.matches);
      touch(p);
      push(p);
    }
  });
}
