import {
  AnalyticsService, BadgeService, DataStoreService, Players, PolicyService, RunService, ScriptContext, TextChatService,
} from '@rbxts/services';
import { BADGES, MODERATORS, REPORT_REASONS, type BadgeKey } from 'shared/live';
import { CITY_TESTER } from 'shared/citygate';
import { matchState, remote } from 'shared/net';
import { onCapture, onKnockout, type ProfileApi } from './events';
import { allow } from './limits';

/**
 * Safety and the live game (launch phase 9, items 177 to 192).
 *
 * - Moderation: the owner (and anyone in shared/live.ts MODERATORS) can type /kick, /ban and
 *   /unban in chat. Bans use Roblox's own ban list, so they hold on every server; every action
 *   is written to the ModLog data store with who, whom, when and why.
 * - Reports: a player's report from the scoreboard goes into the same log for the team to read
 *   (and the player is pointed to Roblox's own report button and offered a block).
 * - Errors: server script errors, and errors from players' devices (sent here at most once every
 *   10 seconds each), are logged to Roblox analytics as custom events.
 * - Analytics: each finished match by mode, the animal picked, and a player's second match.
 * - Badges, once their ids are filled in.
 * - Roblox's policy service is asked about every player, so features some countries restrict
 *   can be switched off for them (nothing in the game needs it today: no paid random items).
 */
const LOG_KEEP = 500;

export function startOps(api: ProfileApi): void {
  const studio = RunService.IsStudio();
  const log = studio ? undefined : DataStoreService.GetDataStore('ModLog');
  const state = matchState();

  /** Add an entry to this month's log. */
  const write = (kind: string, entry: Record<string, unknown>) => {
    const line = { kind, at: os.time(), job: game.JobId, ...entry };
    print(`[ops] ${kind} ${tostring(entry.target ?? '')} ${tostring(entry.reason ?? '')}`);
    if (!log) return;
    const key = os.date('!%Y-%m', os.time());
    task.spawn(() =>
      pcall(() =>
        log.UpdateAsync<defined[], defined[]>(key, (old) => {
          const list = typeIs(old, 'table') ? (old as defined[]) : [];
          list.push(line);
          while (list.size() > LOG_KEEP) list.remove(0);
          return $tuple(list);
        }),
      ),
    );
  };

  // ---- moderators ----------------------------------------------------------------------
  const isMod = (p: Player) => {
    if (studio) return true;
    if (MODERATORS.includes(p.UserId)) return true;
    if (game.CreatorType === Enum.CreatorType.User) return game.CreatorId === p.UserId;
    const [ok, rank] = pcall(() => p.GetRankInGroupAsync(game.CreatorId));
    return ok && typeIs(rank, 'number') && rank >= 254;
  };
  // Whoever runs the game can try the city with friends before it opens (shared/citygate.ts).
  const tester = (p: Player) => task.spawn(() => isMod(p) && p.SetAttribute(CITY_TESTER, true));
  Players.PlayerAdded.Connect(tester);
  for (const p of Players.GetPlayers()) tester(p);
  const find = (name: string) => {
    const n = name.lower();
    return Players.GetPlayers().find((o) => o.Name.lower() === n || o.DisplayName.lower() === n)
      ?? Players.GetPlayers().find((o) => o.Name.lower().sub(1, n.size()) === n);
  };
  // How to appeal, in every kick and ban message (UX audit R16).
  const APPEAL = 'Think this was a mistake? Message the game\'s creator on Roblox with your username and what happened.';
  // Made now, so clients waiting for it find it.
  const note = remote('ModNote');
  const tell = (p: Player, text: string) => note.FireClient(p, text);

  const command = (name: string, run: (mod: Player, args: string[]) => void) => {
    const c = new Instance('TextChatCommand');
    c.Name = `Cluck_${name}`;
    c.PrimaryAlias = `/${name}`;
    c.Triggered.Connect((source, text) => {
      const mod = Players.GetPlayerByUserId(source.UserId);
      if (!mod || !isMod(mod)) return;
      const args = text.split(' ').filter((w) => w !== '');
      args.remove(0);
      run(mod, args);
    });
    c.Parent = TextChatService;
  };

  command('kick', (mod, args) => {
    const who = args[0] !== undefined ? find(args[0]) : undefined;
    if (!who) return tell(mod, 'Usage: /kick name reason');
    const reason = args.filter((_, i) => i > 0).join(' ') || 'Removed by a moderator';
    write('kick', { by: mod.UserId, target: who.UserId, name: who.Name, reason });
    // The reason in plain words, and what to do about it (UX audit R16).
    who.Kick(`A Cluckstorm moderator removed you from this server. Reason: ${reason}. You can join again now. ${APPEAL}`);
    tell(mod, `Kicked ${who.Name}.`);
  });
  command('ban', (mod, args) => {
    // /ban name days reason (days 0 = for good)
    const who = args[0] !== undefined ? find(args[0]) : undefined;
    const days = tonumber(args[1]);
    if (!who || days === undefined) return tell(mod, 'Usage: /ban name days reason   (0 days = for good)');
    const reason = args.filter((_, i) => i > 1).join(' ') || 'Cheating';
    write('ban', { by: mod.UserId, target: who.UserId, name: who.Name, days, reason });
    const [ok, err] = pcall(() =>
      Players.BanAsync({
        UserIds: [who.UserId],
        Duration: days > 0 ? math.floor(days * 86400) : -1,
        DisplayReason: `${reason}. ${days > 0 ? `This lasts ${days} day${days === 1 ? '' : 's'}.` : ''} ${APPEAL}`.sub(1, 400),
        PrivateReason: `By ${mod.UserId}: ${reason}`,
        ApplyToUniverse: true,
        ExcludeAltAccounts: false,
      }),
    );
    if (!ok) {
      who.Kick(`A Cluckstorm moderator removed you. Reason: ${reason}. ${APPEAL}`);
      tell(mod, `Ban list unavailable (${tostring(err)}); kicked ${who.Name} instead.`);
    } else tell(mod, `Banned ${who.Name}${days > 0 ? ` for ${days} days` : ''}.`);
  });
  command('unban', (mod, args) => {
    const id = tonumber(args[0]);
    if (id === undefined) return tell(mod, 'Usage: /unban userId');
    write('unban', { by: mod.UserId, target: id });
    const [ok] = pcall(() => Players.UnbanAsync({ UserIds: [id], ApplyToUniverse: true }));
    tell(mod, ok ? `Unbanned ${id}.` : `Couldn't unban ${id}.`);
  });

  // ---- reports ------------------------------------------------------------------------
  remote('Report').OnServerEvent.Connect((p, target, reason) => {
    if (!typeIs(target, 'number') || !typeIs(reason, 'number') || !allow(p, 'Report', 0.1, 3)) return;
    const r = REPORT_REASONS[reason];
    if (r === undefined || target === p.UserId) return;
    const who = Players.GetPlayerByUserId(target);
    write('report', { by: p.UserId, target, name: who?.Name ?? '', reason: r, mode: state.GetAttribute('mode') });
  });

  // ---- errors -------------------------------------------------------------------------
  const seen = new Set<string>();
  const field = (k: string, v: string) => ({ [k]: v.sub(1, 50) });
  const report = (p: Player | undefined, kind: string, msg: string) => {
    const key = msg.sub(1, 120);
    if (seen.has(key) || seen.size() > 50) return;
    seen.add(key);
    const someone = p ?? Players.GetPlayers()[0];
    if (someone && !studio) pcall(() => AnalyticsService.LogCustomEvent(someone, kind, 1, field(Enum.AnalyticsCustomFieldKeys.CustomField01.Name, key)));
  };
  ScriptContext.Error.Connect((msg, trace) => report(undefined, 'ServerError', `${msg} @ ${trace.split('\n')[0] ?? ''}`));
  remote('ClientError').OnServerEvent.Connect((p, msg) => {
    if (!typeIs(msg, 'string') || !allow(p, 'ClientError', 0.1, 2)) return;
    report(p, 'ClientError', msg.sub(1, 200));
  });

  // ---- analytics and badges -------------------------------------------------------------
  const award = (p: Player, key: BadgeKey) => {
    const id = BADGES[key].id as number;
    if (id === 0 || studio) return;
    task.spawn(() => pcall(() => BadgeService.AwardBadge(p.UserId, id)));
  };
  api.onFinished((p, prof) => {
    const mode = state.GetAttribute('mode');
    const animal = p.GetAttribute('Animal');
    if (!studio) {
      pcall(() => AnalyticsService.LogCustomEvent(p, 'MatchFinished', 1, field(Enum.AnalyticsCustomFieldKeys.CustomField01.Name, tostring(mode))));
      pcall(() => AnalyticsService.LogCustomEvent(p, 'AnimalPlayed', 1, field(Enum.AnalyticsCustomFieldKeys.CustomField01.Name, tostring(animal))));
      if (prof.matches === 2) pcall(() => AnalyticsService.LogCustomEvent(p, 'SecondMatch', 1));
    }
    award(p, 'firstMatch');
    if (prof.stats.wins > 0) award(p, 'firstWin');
  });
  onKnockout((id) => {
    const p = Players.GetPlayerByUserId(id);
    if (p && p.Character?.GetAttribute('Move') === 1) award(p, 'jetKnockout');
  });
  const watch = (p: Player) => {
    p.GetAttributeChangedSignal('Level').Connect(() => {
      const lv = p.GetAttribute('Level');
      if (typeIs(lv, 'number') && lv >= 10) award(p, 'level10');
    });
    // Roblox's rules for some countries (item 182).
    task.spawn(() => {
      const [ok, info] = pcall(() => PolicyService.GetPolicyInfoForPlayerAsync(p));
      if (ok && typeIs(info, 'table')) p.SetAttribute('NoPaidRandom', (info as { ArePaidRandomItemsRestricted?: boolean }).ArePaidRandomItemsRestricted === true);
    });
  };
  Players.PlayerAdded.Connect(watch);
  for (const p of Players.GetPlayers()) watch(p);

  onCapture((id) => {
    const p = Players.GetPlayerByUserId(id);
    if (p) award(p, 'eggCapture');
  });
}

