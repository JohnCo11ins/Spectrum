import { Players, Workspace } from '@rbxts/services';
import { DEFUSE_REACH, SAME_FLOOR } from 'shared/badegg';
import { citySites } from 'shared/city';
import type { BadEggFacts } from 'shared/goal';
import { playerById } from 'shared/roster';
import { num, state } from './kit';

/** Bad Egg's round as this screen sees it: read from MatchState (server/game/badegg.ts writes it). */
const player = Players.LocalPlayer;
export const SITES = citySites();

export function eggStage(): string {
  return tostring(state.GetAttribute('badStage') ?? '');
}

export function attacking(): boolean {
  return player.GetAttribute('Team') === state.GetAttribute('badAttack');
}

export function wearer(): Player | undefined {
  return state.GetAttribute('badEgg') === 'carried' ? playerById(state.GetAttribute('badCarrier')) : undefined;
}

/** Where the egg lies, once somebody has dropped or set it. */
export function eggSpot(): Vector3 | undefined {
  const at = state.GetAttribute('badPos');
  return typeIs(at, 'Vector3') ? at : undefined;
}

export function rootAt(p: Player | undefined): Vector3 | undefined {
  return (p?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined)?.Position;
}

/** Seconds left in this stage, by the server's clock. */
export function stageLeft(): number {
  return num('badAt') - Workspace.GetServerTimeNow();
}

export function eggFacts(): BadEggFacts | undefined {
  const stage = eggStage();
  if (stage === '') return undefined;
  const has = wearer();
  const me = rootAt(player);
  const egg = eggSpot();
  const here = me !== undefined && (stage === 'planted'
    ? egg !== undefined && math.abs(me.Y - egg.Y) < SAME_FLOOR && new Vector2(me.X - egg.X, me.Z - egg.Z).Magnitude <= DEFUSE_REACH
    : SITES.some((s) => me.X >= s.x0 && me.X <= s.x1 && me.Z >= s.z0 && me.Z <= s.z1 && math.abs(me.Y - s.y) < SAME_FLOOR));
  const site = state.GetAttribute('badSite');
  return {
    stage, attacking: attacking(), wearing: has === player, here,
    wearer: has !== undefined && has !== player ? has.DisplayName : undefined,
    egg: tostring(state.GetAttribute('badEgg') ?? 'none'),
    site: typeIs(site, 'string') ? site : undefined,
  };
}
