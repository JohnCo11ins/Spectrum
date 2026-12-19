import { Players, RunService, Workspace } from '@rbxts/services';
import { matchState } from 'shared/net';
import { MODES, type ModeDef, type ModeId } from 'shared/modes';
import { sideName } from 'shared/sides';
import { everyone } from 'shared/roster';
import { handBack } from '../cinema';
import { pickerStatus } from '../pickerStage';
import { titleCard } from '../showstatus';
import { strawRow } from '../showfarm';
import { heroOf, showStage, type ShowCamera, type StandSpec as AnySpec } from '../showstage';
import { perf } from '../perf';
import { toCanvas } from './context';
import { jobBadge, trimOf } from './herocard';
import { lobbyStatus } from './lobby';
import { C, LAYER, TYPE, body, corner, make, matchColor, mySide, popIn, screen, slideIn, plate, stroke, title } from './style';

/**
 * The lineup (plan 10.12; AAA audit 8.5, 8.6): in the last seconds of the countdown the real heroes
 * stand in front of the barn in their outfits, each striking their pose. In a team match your side
 * is on the left and theirs on the right, four in front and the rest on straw behind; in a solo one
 * it's you, last match's winner and the highest levels here. It's gone as GO fires, so GO and the
 * doors opening are never behind it (playtest #64, #178). It never takes the mouse.
 */
/** Everyone in a lineup is somebody. */
type StandSpec = AnySpec & { who: Player };
const me = Players.LocalPlayer;
const state = matchState();
/** Seconds left on the countdown when it comes up, when it goes, and when the heroes start dressing for it. */
const SHOW = 4.6;
const HIDE = 0.35;
const DRESS = 7.6;

/** os.clock() until which the lineup covers the screen; announcer banners wait for it. */
export const lineupStatus = { until: 0, onShow: undefined as (() => void) | undefined, hidden: false };

/** Who won the last match here (UserId), for the solo lineup. */
let lastWinner: number | undefined;

interface Tag {
  who: Player;
  frame: Frame;
}

const levelOf = (p: Player): number => {
  const v = p.GetAttribute('Level');
  return typeIs(v, 'number') ? v : 0;
};
const rank = (p: Player) => (p === me ? 0 : p.GetAttribute('AI') === true ? 2 : 1);

/** A side's heroes: up to eight, you and real players in front. */
function sideSpecs(team: number, left: boolean, most: number): { specs: StandSpec[]; more: number } {
  const people = everyone().filter((p) => p.GetAttribute('Team') === team && p.GetAttribute('Spectating') !== true);
  people.sort((a, b) => (rank(a) !== rank(b) ? rank(a) < rank(b) : a.UserId < b.UserId));
  const s = left ? -1 : 1;
  const color = matchColor(team, mySide());
  const specs = people.filter((_, i) => i < most).map((who, i) => {
    const back = i >= 4;
    const k = i % 4;
    return {
      who, side: color, poseAt: 0.35 + k * 0.16 + (back ? 0.5 : 0),
      at: back ? new Vector3(s * (6.3 + k * 5.2), 3.2, -6.5) : new Vector3(s * (3.7 + k * 5.2), 0, 1.5 - k * 0.5),
      face: -s * 0.22,
    };
  });
  return { specs, more: math.max(0, people.size() - most) };
}

/** A solo match: you in front, the last winner beside you, then the highest levels. */
function soloSpecs(): StandSpec[] {
  const people = everyone().filter((p) => p !== me && p.GetAttribute('Spectating') !== true);
  people.sort((a, b) => {
    if ((a.UserId === lastWinner) !== (b.UserId === lastWinner)) return a.UserId === lastWinner;
    if (rank(a) !== rank(b)) return rank(a) < rank(b);
    if (levelOf(a) !== levelOf(b)) return levelOf(a) > levelOf(b);
    return a.UserId < b.UserId;
  });
  const spots: [number, number][] = [[-6.2, -0.5], [6.2, -0.5], [-12, -3], [12, -3]];
  const out: StandSpec[] = [{ who: me, at: new Vector3(0, 0, 3.5), face: 0, poseAt: 0.3 }];
  spots.forEach(([x, z], i) => {
    const who = people[i];
    if (who) out.push({ who, at: new Vector3(x, 0, z), face: -x * 0.025, poseAt: 0.5 + i * 0.16 });
  });
  return out;
}

/** Wide enough for everyone, easing in a little. */
const cameraFor = (half: number, up: number): ShowCamera => (t, aspect) => {
  const fov = 38;
  const d = math.max(20, half / (math.tan(math.rad(fov / 2)) * math.max(1, aspect)));
  const k = math.max(0, 1 - t / 4.5);
  return { at: new Vector3(k * 4, up + 0.4 + k * 1.2, d * (1 + k * 0.14)), look: new Vector3(0, up + d * 0.125, 0), fov };
};

export function startLineup(): void {
  const canvas = screen('Lineup', LAYER.lineup);
  let dressedFor: unknown;
  let shownFor: unknown;
  let up = false;
  let root: Frame | undefined;
  let tags: Tag[] = [];
  let more: [number, number] = [0, 0];
  let clock: TextLabel | undefined;

  const teamsOf = (): ModeDef | undefined => {
    const id = state.GetAttribute('mode');
    return typeIs(id, 'string') ? (MODES as Record<string, ModeDef | undefined>)[id as ModeId] : undefined;
  };

  const tag = (who: Player, color: Color3, sub?: string): Tag => {
    const mine = who === me;
    const f = make('Frame', { BackgroundColor3: C.pill, BackgroundTransparency: 0.15, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 1), Size: UDim2.fromOffset(sub !== undefined ? 150 : 112, sub !== undefined ? 46 : 26), Visible: false }, root!);
    corner(f, 9);
    stroke(f, mine ? C.hay : color, mine ? 2.5 : 1.5, mine ? 0 : 0.25);
    // Their job, in the trim they have earned (AAA audit 5.13, 5.19).
    const hero = heroOf(who);
    const job = jobBadge(hero, 20, f, trimOf(who, hero) ?? C.hay);
    job.Position = UDim2.fromOffset(4, 3);
    title(f, { Text: mine ? 'YOU' : who.DisplayName, Position: UDim2.fromOffset(28, 4), Size: new UDim2(1, -34, 0, 18), TextScaled: false, TextSize: 15, TextTruncate: Enum.TextTruncate.AtEnd, TextXAlignment: sub !== undefined ? Enum.TextXAlignment.Center : Enum.TextXAlignment.Left, TextColor3: mine ? C.hay : C.light });
    if (sub !== undefined) body(f, { Text: sub, Position: UDim2.fromOffset(6, 25), Size: new UDim2(1, -12, 0, 17), TextScaled: false, TextSize: TYPE.small, TextColor3: C.cream });
    return { who, frame: f };
  };

  let specs: StandSpec[] = [];
  // Two sides face off; one side (zombie survival, everyone together) stands as a group.
  const dress = (def: ModeDef) => {
    const low = perf().lights <= 6;
    if (def.teams > 1) {
      const first = mySide() === 1 ? 1 : 0;
      // A weak device dresses four a side.
      const a = sideSpecs(first, true, low ? 4 : 8);
      const b = sideSpecs(1 - first, false, low ? 4 : 8);
      specs = [...a.specs, ...b.specs];
      more = [a.more, b.more];
      const deep = a.specs.size() > 4 || b.specs.size() > 4;
      const widest = math.max(2, math.min(4, math.max(a.specs.size(), b.specs.size())));
      showStage.prepare(specs, cameraFor(3.7 + (widest - 1) * 5.2 + (deep ? 5.6 : 3.4), deep ? 4.6 : 3.4), {
        sides: [matchColor(first, mySide()), matchColor(1 - first, mySide())],
        extras: (m) => {
          if (deep) for (const s of [-1, 1]) strawRow(m, s * 14.1, -6.5, 4, 5.2, 3.2);
        },
      });
    } else {
      specs = soloSpecs();
      more = [0, 0];
      showStage.prepare(specs, cameraFor(specs.size() > 3 ? 16 : 10.5, 3.3));
    }
  };

  const show = (def: ModeDef, left: number) => {
    up = true;
    titleCard(true);
    lineupStatus.until = os.clock() + left + 0.1;
    lineupStatus.onShow?.();
    showStage.open();
    root = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) }, canvas);
    const mine = mySide();
    tags = specs.map((s) => {
      if (def.teams > 1) return tag(s.who, s.side ?? C.hay);
      const lv = levelOf(s.who);
      const sub = s.who.UserId === lastWinner ? 'LAST WINNER' : lv > 0 ? `LEVEL ${lv}` : s.who === me ? 'READY' : 'AI PLAYER';
      return tag(s.who, s.who.UserId === lastWinner ? C.hay : C.cream, sub);
    });
    title(root, { Text: def.name.upper(), AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 14), Size: UDim2.fromOffset(440, 30), TextColor3: C.hay, TextStrokeTransparency: 0 });
    // The beeps are client/sfx.ts's.
    clock = title(root, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 46), Size: UDim2.fromOffset(160, 84), TextColor3: C.light, TextStrokeTransparency: 0 });
    if (def.teams > 1) {
      const first = mine === 1 ? 1 : 0;
      for (const [t, onLeft, extra] of [[first, true, more[0]], [1 - first, false, more[1]]] as const) {
        const color = matchColor(t, mine);
        const f = plate(root, { AnchorPoint: new Vector2(onLeft ? 0 : 1, 0), Position: onLeft ? UDim2.fromOffset(40, 40) : new UDim2(1, -40, 0, 40), Size: UDim2.fromOffset(330, 52) }, color);
        title(f, { Text: sideName(t, mine).upper(), Position: UDim2.fromOffset(16, 10), Size: new UDim2(1, extra > 0 ? -130 : -32, 0, 32), ZIndex: 3, TextColor3: color.Lerp(C.light, 0.35), TextXAlignment: onLeft || extra > 0 ? Enum.TextXAlignment.Left : Enum.TextXAlignment.Right });
        if (extra > 0) title(f, { Text: `+${extra} MORE`, AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -16, 0, 15), Size: UDim2.fromOffset(100, 22), TextXAlignment: Enum.TextXAlignment.Right, TextColor3: C.light, ZIndex: 3 });
        slideIn(f, onLeft ? 'left' : 'right');
      }
    }
  };

  const hide = (live: boolean) => {
    if (!up) return;
    up = false;
    lineupStatus.until = os.clock();
    showStage.close();
    titleCard(false);
    root?.Destroy();
    root = undefined;
    tags = [];
    clock = undefined;
    if (live) handBack();
  };

  state.GetAttributeChangedSignal('phase').Connect(() => {
    if (state.GetAttribute('phase') !== 'ended') return;
    const w = state.GetAttribute('winnerPlayer');
    const named = typeIs(w, 'number') && w >= 0 ? w : undefined;
    lastWinner = named ?? everyone().find((p) => p.GetAttribute('Place') === 1)?.UserId ?? lastWinner;
  });

  RunService.RenderStepped.Connect(() => {
    const phase = state.GetAttribute('phase');
    const left = (state.GetAttribute('timeLeft') as number | undefined) ?? 0;
    const seed = state.GetAttribute('seed');
    const away = lobbyStatus.open || lineupStatus.hidden || pickerStatus.open || me.GetAttribute('Spectating') === true;
    if (phase !== 'countdown' || left > DRESS + 1) {
      dressedFor = undefined;
      shownFor = undefined;
      if (up) hide(true);
      else if (phase === 'live' && showStage.ready() && !showStage.isOpen()) showStage.close();
      return;
    }
    const def = teamsOf();
    if (!def) return;
    if (up) {
      // GO is near, or the lobby or the hero picker has opened over it: away it goes.
      if (left <= HIDE || away) return hide(!away);
      const n = `${math.ceil(left)}`;
      if (clock && clock.Text !== n) {
        clock.Text = n;
        popIn(clock);
      }
      const cam = Workspace.CurrentCamera;
      if (!cam) return;
      const placed: Vector2[] = [];
      for (const t of tags) {
        const head = showStage.headOf(t.who);
        if (!head) continue;
        const [spot, seen] = toCanvas(canvas, cam, head);
        // A name behind a tall hero in front sits above theirs, not under it.
        let y = spot.Y;
        const size = t.frame.Size;
        for (const p of placed) if (math.abs(p.X - spot.X) < size.X.Offset + 4 && math.abs(p.Y - y) < size.Y.Offset + 4) y = p.Y - size.Y.Offset - 4;
        const at = new Vector2(spot.X, y);
        if (seen) placed.push(at);
        t.frame.Position = UDim2.fromOffset(at.X, at.Y);
        if (seen && !t.frame.Visible) {
          t.frame.Visible = true;
          popIn(t.frame);
        }
      }
      return;
    }
    // Not over the lobby menu or the hero picker: someone still choosing isn't in the match yet.
    if (away || left <= 1) return;
    if (left <= DRESS && dressedFor !== seed) {
      dressedFor = seed;
      dress(def);
    }
    if (left <= SHOW && shownFor !== seed && dressedFor === seed) {
      shownFor = seed;
      show(def, left);
    }
  });
}
