import { Workspace } from '@rbxts/services';
import { fighters, type Fighter } from 'shared/roster';
import { heightAt, type FarmPlan } from 'shared/mapgen';
import { remote } from 'shared/net';
import { isWeaponId, type WeaponId } from 'shared/weapons';

/**
 * Round news for the HUD (plan 9.08, 9.12, 9.19): knockouts with the weapon used, announcer
 * banners (first knockout, knockout streaks, the egg taken, the haystack moving, the final
 * circle) and the stats the end-of-round awards read: splats landed, longest slide and highest
 * jet. Sent on the Announce remote; stats ride on player attributes (Splats, LongestSlide,
 * HighestJet), cleared each round.
 *
 * Announce(kind, ...):
 *   'ko', attacker UserId (-1 none), victim UserId, weapon id ('' none), first (bool), streak (number),
 *   assists (UserIds of others who hurt the victim lately)
 *   'banner', style ('egg' | 'hill' | 'circle' | 'gold'), text, team (-1 none)
 */
const STREAK_GAP = 4.5;

interface Track {
  sliding: boolean;
  slideFrom?: Vector3;
  slideDist: number;
  last?: Vector3;
}

export class Announcer {
  private readonly net = remote('Announce');
  private first = true;
  private streaks = new Map<number, { count: number; at: number }>();
  private tracks = new Map<Fighter, Track>();

  /** A new round: no knockouts yet, every stat back to zero. */
  reset(): void {
    this.first = true;
    this.streaks.clear();
    this.tracks.clear();
    for (const p of fighters()) {
      p.SetAttribute('Splats', 0);
      p.SetAttribute('LongestSlide', 0);
      p.SetAttribute('HighestJet', 0);
    }
  }

  knockout(attacker: number, victim: Fighter, weapon: unknown, assists: number[] = []): void {
    const a = attacker >= 0 && attacker !== victim.UserId ? attacker : -1;
    let streak = 0;
    let first = false;
    if (a >= 0) {
      const now = os.clock();
      const s = this.streaks.get(a);
      streak = s && now - s.at < STREAK_GAP ? s.count + 1 : 1;
      this.streaks.set(a, { count: streak, at: now });
      first = this.first;
      this.first = false;
    }
    const w = isWeaponId(weapon) || weapon === 'Melee' || weapon === 'MudRush' ? weapon : '';
    this.net.FireAllClients('ko', a, victim.UserId, w, first, streak, assists);
  }

  banner(style: 'egg' | 'hill' | 'circle' | 'gold', text: string, team = -1): void {
    this.net.FireAllClients('banner', style, text, team);
  }

  /** A hit landed on another animal. */
  splat(attacker: Fighter): void {
    attacker.SetAttribute('Splats', ((attacker.GetAttribute('Splats') as number | undefined) ?? 0) + 1);
  }

  /** Each frame while live: measure slides and jet heights. */
  step(plan: FarmPlan): void {
    // No slides or jets in the city.
    if (plan.city) return;
    for (const p of fighters()) {
      const c = p.Character;
      const root = c?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      const hum = c?.FindFirstChildOfClass('Humanoid');
      if (!c || !root || !hum || hum.Health <= 0) {
        this.tracks.delete(p);
        continue;
      }
      let t = this.tracks.get(p);
      if (!t) {
        t = { sliding: false, slideDist: 0 };
        this.tracks.set(p, t);
      }
      const move = c.GetAttribute('Move');
      const pos = root.Position;
      if (move === 2) {
        if (!t.sliding) {
          t.sliding = true;
          t.slideDist = 0;
        } else if (t.last) t.slideDist += new Vector2(pos.X - t.last.X, pos.Z - t.last.Z).Magnitude;
      } else if (t.sliding) {
        t.sliding = false;
        if (t.slideDist > ((p.GetAttribute('LongestSlide') as number | undefined) ?? 0))
          p.SetAttribute('LongestSlide', math.floor(t.slideDist));
      }
      if (move === 1 || move === 3) {
        const h = pos.Y - heightAt(plan, pos.X, pos.Z);
        if (h > ((p.GetAttribute('HighestJet') as number | undefined) ?? 0) + 1) p.SetAttribute('HighestJet', math.floor(h));
      }
      t.last = pos;
    }
  }
}

/** Server time, which every client can read too (for countdowns). */
export function serverNow(): number {
  return Workspace.GetServerTimeNow();
}
