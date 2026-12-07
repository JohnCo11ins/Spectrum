/**
 * Telemetry report (TDD 11): weapon kill share against the 25% target, the
 * vehicle kill share against the 20% target (Sprint 7), class and pack picks,
 * mid-airs, deploys, vehicle launches and losses.
 *
 *   npm run report:telemetry                      # simulate bot matches, report them
 *   npm run report:telemetry -- telemetry/matches.jsonl   # a server's TELEMETRY_DIR file
 *
 * Simulated matches: Frostline, 24 in-process bots, MATCHES matches of
 * MATCH_SECONDS each (default 3 x 300 s), in simulated time. Writes
 * artifacts/telemetry.md and artifacts/telemetry.jsonl.
 */
import { readFileSync } from 'node:fs';
import { GameServer, killShares, vehicleKillShare, type MatchSummary } from '@spectrum/server';
import { writeArtifact } from './lib.js';

/** The balance target: no carried weapon above this share of kills. */
export const KILL_SHARE_TARGET = 0.25;
/** Vehicles must not take over infantry play: under this share of all kills. */
export const VEHICLE_KILL_SHARE_TARGET = 0.2;

export function simulateMatches(
  matches: number,
  seconds: number,
  bots = 24,
  mapId = 'ctf_frostline',
): MatchSummary[] {
  const out: MatchSummary[] = [];
  for (let i = 0; i < matches; i++) {
    const server = new GameServer({
      port: 0,
      mapId,
      mapPool: [mapId],
      bots,
      botSeed: i,
      ctf: { warmupSeconds: 1, matchSeconds: seconds, captureLimit: 99 },
    });
    // Warm-up, then the match; a little over so the Ended phase is reached.
    server.simulate((seconds + 3) * 60);
    const s = server.matchSummaries.at(-1);
    if (s) out.push(s);
  }
  return out;
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export function report(summaries: readonly MatchSummary[]): {
  md: string;
  worstShare: number;
  vehicleShare: number;
} {
  const shares = killShares(summaries);
  const veh = vehicleKillShare(summaries);
  const totals = (key: keyof MatchSummary) =>
    summaries.reduce((a, m) => a + (typeof m[key] === 'number' ? (m[key] as number) : 0), 0);
  const merge = (
    key: 'classPicks' | 'packPicks' | 'deploys' | 'vehicleSpawns' | 'vehiclesDestroyed',
  ) => {
    const r: Record<string, number> = {};
    for (const m of summaries)
      for (const [k, v] of Object.entries(m[key] ?? {})) r[k] = (r[k] ?? 0) + v;
    return Object.entries(r).sort((a, b) => b[1] - a[1]);
  };
  const weapons: Record<string, { shots: number; hits: number; damage: number; midairs: number }> =
    {};
  for (const m of summaries)
    for (const [k, w] of Object.entries(m.weapons)) {
      const r = (weapons[k] ??= { shots: 0, hits: 0, damage: 0, midairs: 0 });
      r.shots += w.shots;
      r.hits += w.hits;
      r.damage += w.damage;
      r.midairs += w.midairs;
    }
  const worstShare = shares[0]?.share ?? 0;
  const minutes = totals('durationSeconds') / 60;
  const lines = [
    `# Telemetry report`,
    '',
    `${summaries.length} matches, ${minutes.toFixed(0)} minutes, ${totals('kills')} kills ` +
      `(${totals('midairKills')} mid-air), ${totals('midairs')} mid-air hits, ` +
      `${totals('flagTakes')} flag takes, ${summaries.reduce((a, m) => a + m.captures[0] + m.captures[1], 0)} captures, ` +
      `${totals('structuresDestroyed')} structures destroyed, ${totals('grenadesThrown')} grenades.`,
    '',
    `## Kill share (target: no weapon above ${pct(KILL_SHARE_TARGET)})`,
    '',
    '| Weapon | Kills | Share | Shots | Player hits | Accuracy | Damage | Mid-airs |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...shares.map((s) => {
      const w = weapons[s.weapon]!;
      const flag = s.share > KILL_SHARE_TARGET ? ' **over**' : '';
      return `| ${s.weapon} | ${s.kills} | ${pct(s.share)}${flag} | ${w.shots} | ${w.hits} | ${w.shots ? pct(w.hits / w.shots) : '-'} | ${w.damage} | ${w.midairs} |`;
    }),
    '',
    `Worst: ${shares[0]?.weapon ?? '-'} at ${pct(worstShare)} → ${worstShare <= KILL_SHARE_TARGET ? '**within target**' : '**over target**'}.`,
    '',
    `## Vehicles (target: under ${pct(VEHICLE_KILL_SHARE_TARGET)} of kills)`,
    '',
    `Vehicle kills (guns, roadkills, wreck blasts): ${veh.kills} of ${veh.total} → ${pct(veh.share)}, ` +
      `${veh.share < VEHICLE_KILL_SHARE_TARGET ? '**within target**' : '**over target**'}.`,
    '',
    `- Launched: ${
      merge('vehicleSpawns')
        .map(([k, v]) => `${k} ${v}`)
        .join(', ') || 'none'
    }`,
    `- Destroyed: ${
      merge('vehiclesDestroyed')
        .map(([k, v]) => `${k} ${v}`)
        .join(', ') || 'none'
    }`,
    '',
    '## Picks (lives) and deploys',
    '',
    `- Classes: ${merge('classPicks')
      .map(([k, v]) => `${k} ${v}`)
      .join(', ')}`,
    `- Packs: ${merge('packPicks')
      .map(([k, v]) => `${k} ${v}`)
      .join(', ')}`,
    `- Deploys: ${
      merge('deploys')
        .map(([k, v]) => `${k} ${v}`)
        .join(', ') || 'none'
    }`,
    '',
  ];
  return { md: lines.join('\n'), worstShare, vehicleShare: veh.share };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2];
  const summaries: MatchSummary[] = file
    ? readFileSync(file, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l) as MatchSummary)
    : simulateMatches(Number(process.env.MATCHES ?? 3), Number(process.env.MATCH_SECONDS ?? 300));
  const { md } = report(summaries);
  console.log(md);
  writeArtifact('telemetry.md', md);
  writeArtifact('telemetry.jsonl', summaries.map((s) => JSON.stringify(s)).join('\n') + '\n');
}
