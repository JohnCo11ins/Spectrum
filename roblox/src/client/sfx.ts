import { cityHeight } from 'shared/city';
import { onMap } from 'shared/citylife';
import { isAnimalId } from './animalid';
import { CollectionService, ContentProvider, Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import { remote, matchState } from 'shared/net';
import type { AnimalId } from 'shared/animals';
import { hitFamily, hitPitch } from 'shared/hits';
import { WEAPONS, isWeaponId } from 'shared/weapons';
import { Loop, allSoundIds, play, type CueName } from './sound';
import { playerById } from 'shared/roster';
import { moveStatus } from './controller';
import { afterShows, cinemaStatus } from './showstatus';
import { toast } from './ui/kit';
import { C } from './ui/style';
import { goesBack } from 'shared/mix';
import { talks } from 'shared/lines';
import { heroMoment } from './herovoice';
import { stirFight } from './sound';

/**
 * Where the game makes its sounds. Most are sounded where the thing happens (in brackets); the
 * ones driven by the server's news are sounded here.
 *
 * Weapons (client/weapons.ts): each weapon's own shot as it fires, for every animal; a dry click
 * on an empty magazine; the swap between weapons; reloading and the magazine going home; the
 * Thresher's barrels winding up; the Turnip Seeker locking on; a whoosh on every shot in flight;
 * the Pumpkin Lobber's bounces; a dirt or water hit where pellets, seeds and rails land; and each
 * weapon's own burst (egg splat with a shell crack, a turnip's dirt blast, a pumpkin's crack, the
 * Big Thump's huge boom).
 * Combat (here): a tick, thud or crackle when your shot lands (by the kind of weapon, rising as they
 * run out of health), a small bell on a head hit, a clang off a spawn shield, a stinger when it knocks an animal out, a thump when
 * you're hit with your animal's own cry, a cry from every animal knocked out (a squawk, a squeal, a
 * moo and its bell) with a poof, and a rush of air when you're knocked back.
 * Movement (client/movefx.ts, client/controller.ts, client/jetfx.ts): footsteps by animal and
 * ground (light feet, hooves, snow, water), the jump, landings and splash-downs, the slide's
 * scrape (dirt, rock, water), wind rising with speed, the jetpack's ignition, roar and flame,
 * and a chime as an animal spawns in.
 * Pickups and props (here, client/propfx.ts): taking a feed sack or a weapon crate, a supply drop's
 * chute opening and its landing, crates and fences breaking, glass cracking and shattering,
 * pumpkins smashing, hay being hit, barn doors creaking.
 * Objectives and the round (here, client/modes): the egg taken, an egg captured (a banjo flourish
 * and cheering), the haystack moving, the final circle's deep horn, golden moments, announcer
 * banners and knockout streaks, the countdown's wood block and the starting whistle, the clock
 * ticking through the last ten seconds, the win fanfare or the losing sting, fireworks,
 * the confetti cannon, the crop-duster's drone and the twister's roar.
 * Interface (here, client/ui): hovering and clicking any button, equipping, level ups, finished
 * challenges, XP, opening a feed sack and its reveal.
 * The world (here, client/sky.ts, client/worldfx.ts, client/propfx.ts): the farm by day with
 * birdsong, crickets at night, wind (a colder howl in winter), rain that swells with the weather,
 * thunder after each lightning strike (later the further off), the creek, hens round the coop,
 * sheep, goats and ducks calling now and then, and wings as a flock takes off.
 */

const player = Players.LocalPlayer;

function animalOf(userId: unknown): AnimalId | undefined {
  if (!typeIs(userId, 'number')) return undefined;
  const p = playerById(userId);
  const a = p?.GetAttribute('Animal');
  return isAnimalId(a) ? a : undefined;
}

function rootOf(userId: unknown): BasePart | undefined {
  if (!typeIs(userId, 'number')) return undefined;
  return playerById(userId)?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
}

const HURT: Record<AnimalId, CueName> = { Chicken: 'hurtChicken', Pig: 'hurtPig', Cow: 'hurtCow', Violet: 'hurtViolet', Flint: 'hurtFlint', Celeste: 'hurtCeleste' };
const KO: Record<AnimalId, CueName> = { Chicken: 'koChicken', Pig: 'koPig', Cow: 'koCow', Violet: 'koViolet', Flint: 'koFlint', Celeste: 'koCeleste' };

/** An animal's cry as it's knocked out (client/movefx.ts calls this where the burst goes off). */
export function knockoutCry(animal: AnimalId, at: Vector3): void {
  play(KO[animal], { at });
  if (talks(animal)) heroMoment(animal, 'down', at, 0);
}

/** The pitch of a double, triple, quadruple and longer streak: up a major chord. */
const STREAK_STEPS = [1, 1.26, 1.5, 2];

/** When each talker last said something about being hit. */
const yelped = new Map<unknown, number>();

function combat(): void {
  remote('Hit').OnClientEvent.Connect((attacker: unknown, victim: unknown, damage: unknown, kind: unknown, ko: unknown, at: unknown, _dtype: unknown, weapon: unknown, crit: unknown, left: unknown) => {
    const me = player.UserId;
    // The Patch Can working, for whoever holds it and whoever it mends.
    if (kind === 'heal' && (attacker === me || victim === me)) play('heal', { vol: victim === me ? 1 : 0.75 });
    if (!typeIs(damage, 'number') || kind === 'heal') return;
    if (kind === 'shield') {
      if (attacker === me) play('hitShield');
      return;
    }
    if ((weapon === 'Melee' || weapon === 'MudRush') && typeIs(at, 'Vector3')) play('bonkHit', { at });
    if (attacker === me && victim !== me) {
      if (ko === true) play('koConfirm');
      else {
        // The pitch climbs as they run out of health, so you can hear a fight nearly won.
        const up = hitPitch(typeIs(left, 'number') ? left : 1);
        const family = weapon === 'Melee' || weapon === 'MudRush' ? 'heavy' : isWeaponId(weapon) ? hitFamily(WEAPONS[weapon]) : 'light';
        if (family === 'heavy') play('hitHeavy', { pitch: 0.72 * up });
        else if (family === 'energy') play('hitEnergy', { pitch: 1.3 * up });
        else play('hitConfirm', { pitch: up });
        if (crit === true) play('hitHead');
      }
    }
    if (victim === me && ko !== true) play('hurt', { vol: math.clamp(0.6 + damage / 60, 0.6, 1.3) });
    // Every animal cries out where it's hit (launch phase 7, item 143), placed in 3D.
    const a = animalOf(victim);
    const root = rootOf(victim);
    if (a && root && ko !== true) {
      play(HURT[a], { at: root });
      // Violet and Flint have a word about it now and then, over the thud (AAA audit 11.8).
      if (talks(a) && os.clock() - (yelped.get(victim) ?? -9) > 3) {
        yelped.set(victim, os.clock());
        heroMoment(a, 'hurt', victim === me ? undefined : root, 0);
      }
    }
    if (victim === me || attacker === me) stirFight(0.12);
  });
  remote('Knockback').OnClientEvent.Connect(() => play('knockback'));
}

function news(): void {
  remote('Announce').OnClientEvent.Connect((kind: unknown, ...args: unknown[]) => {
    if (kind === 'ko') {
      const [attacker, , , first, streak, assists] = args;
      if (typeIs(assists, 'table') && (assists as defined[]).includes(player.UserId)) play('assist');
      if (attacker === player.UserId && typeIs(streak, 'number') && streak >= 2) {
        // Each knockout in a row steps up, and the long ones bring the crowd in.
        play('streak', { pitch: STREAK_STEPS[math.min(streak, 5) - 2] });
        if (streak >= 4) play('streakBig');
        if (streak >= 5) play('cheer');
      }
      else if (first === true) play('banner');
    } else if (kind === 'banner') {
      const style = args[0];
      if (style === 'egg') play('eggTaken');
      else if (style === 'hill') play('hillMoves');
      else if (style === 'gold') play('golden');
      else play('banner');
    }
  });
  const rewardSound = (kind: unknown) => {
    // On the results, the XP bar makes these two sounds itself as it fills.
    if (cinemaStatus.podium && (kind === 'level' || kind === 'round')) return;
    if (kind === 'level') play('levelUp');
    else if (kind === 'challenge') play('challenge');
    else if (kind === 'tier') play('golden');
    else if (kind === 'round') play('xp');
  };
  remote('Reward').OnClientEvent.Connect((kind: unknown) => afterShows(matchState(), () => rewardSound(kind)));
}

/** The round: countdown beeps, the starting whistle, the last ten seconds, the result. */
function round(): void {
  const state = matchState();
  let lastPhase = state.GetAttribute('phase');
  let lastSecond = -1;
  state.GetAttributeChangedSignal('phase').Connect(() => {
    const phase = state.GetAttribute('phase');
    if (phase === lastPhase) return;
    lastPhase = phase;
    if (phase === 'live') play('go');
    else if (phase === 'ended') {
      task.delay(0.4, () => {
        const team = player.GetAttribute('Team');
        const wt = state.GetAttribute('winnerTeam');
        const wp = state.GetAttribute('winnerPlayer');
        const won = (typeIs(wt, 'number') && wt >= 0 && wt === team) || wp === player.UserId;
        const draw = (!typeIs(wt, 'number') || wt < 0) && (!typeIs(wp, 'number') || wp < 0);
        play(draw ? 'draw' : won ? 'win' : 'lose');
      });
    }
  });
  state.GetAttributeChangedSignal('timeLeft').Connect(() => {
    const t = state.GetAttribute('timeLeft');
    if (!typeIs(t, 'number')) return;
    const s = math.ceil(t);
    if (s === lastSecond) return;
    lastSecond = s;
    const phase = state.GetAttribute('phase');
    if (phase === 'countdown' && s >= 1 && s <= 3) play('countTick', { pitch: s === 1 ? 1.25 : 1 });
    else if (phase === 'live' && s >= 1 && s <= 10) play('clockTick', { pitch: s <= 3 ? 1.5 : 1.25 });
  });
  // Eggs: the capture fanfare is sounded with its confetti (client/modes/heist.ts); a dropped egg
  // thuds where it falls.
  for (const i of [0, 1]) {
    let was = state.GetAttribute(`egg${i}`);
    state.GetAttributeChangedSignal(`egg${i}`).Connect(() => {
      const now = state.GetAttribute(`egg${i}`);
      const at = state.GetAttribute(`egg${i}Pos`);
      if (now === 'dropped' && was === 'carried' && typeIs(at, 'Vector3')) play('land', { at });
      was = now;
    });
  }
}

/** Battle royale loot: taking it, and supply drops opening their chutes and landing. */
function loot(): void {
  const watch = (m: Instance) => {
    if (!m.IsA('Model')) return;
    const where = () => m.GetPivot().Position;
    m.GetAttributeChangedSignal('Taken').Connect(() => {
      if (m.GetAttribute('Taken') !== true) return;
      play(m.GetAttribute('Kind') === 'sack' ? 'pickSack' : 'pickWeapon', { at: where() });
    });
    m.GetAttributeChangedSignal('Landed').Connect(() => {
      if (m.GetAttribute('Landed') === true) play('dropLand', { at: where() });
    });
    if (m.GetAttribute('Land') !== undefined && m.GetAttribute('Landed') !== true) play('chuteOpen', { at: where() });
  };
  CollectionService.GetInstanceAddedSignal('Loot').Connect((m) => task.defer(() => watch(m)));
  CollectionService.GetTagged('Loot').forEach(watch);
}

/** Props breaking (the server's Prop news). */
function props(): void {
  remote('Prop').OnClientEvent.Connect((what: unknown, at: unknown, _size: unknown, _color: unknown, kind: unknown) => {
    if (!typeIs(at, 'Vector3')) return;
    if (what === 'straw') play('hayHit', { at });
    else if (what === 'crack') play('crackGlass', { at });
    else if (what === 'break') {
      if (kind === 'glass') play('breakGlass', { at });
      else if (kind === 'pumpkin' || kind === 'fruit') play('smashPumpkin', { at, pitch: kind === 'fruit' ? 1.35 : undefined, vol: kind === 'fruit' ? 0.6 : undefined });
      else if (kind === 'metal' || kind === 'hydrant') play('breakMetal', { at });
      else if (kind === 'cloth') play('hayHit', { at });
      else play('breakWood', { at });
    }
  });
}

/** Every button in the interface: a soft tick on hover, and one of four related sounds when pressed (AAA audit 11.18). */
function buttons(): void {
  const gui = player.WaitForChild('PlayerGui');
  const hook = (d: Instance) => {
    if (!d.IsA('GuiButton')) return;
    // The attribute may be set just after the button is made.
    d.MouseEnter.Connect(() => d.GetAttribute('Quiet') !== true && play('hover'));
    // A tab sounds lighter than a button (UI audit A35): buttons that are tabs say so.
    d.Activated.Connect(() => {
      if (d.GetAttribute('Quiet') === true) return;
      if (d.GetAttribute('Sound') === 'tab') play('click', { pitch: 1.35, vol: 0.8 });
      else if (d.GetAttribute('Sound') === 'back' || d.Name === 'Close' || (d.IsA('TextButton') && goesBack(d.Text))) play('back');
      else play('click');
    });
  };
  // A button that is turned off never hears the press, so look for one under the pointer.
  UserInputService.InputBegan.Connect((input) => {
    const t = input.UserInputType;
    if (t !== Enum.UserInputType.MouseButton1 && t !== Enum.UserInputType.Touch) return;
    for (const o of (gui as PlayerGui).GetGuiObjectsAtPosition(input.Position.X, input.Position.Y)) {
      if (!o.IsA('GuiButton')) continue;
      if (!o.Interactable) {
        play('cant');
      }
      return;
    }
  });
  gui.DescendantAdded.Connect(hook);
  for (const d of gui.GetDescendants()) hook(d);
}

/** The farm's own sound: day, night, wind, rain, the creek and the animals about the place. */
function ambience(): void {
  const state = matchState();
  const day = new Loop('ambDay', undefined, 0.6);
  const birds = new Loop('ambBirds', undefined, 0.6);
  const night = new Loop('ambNight', undefined, 0.6);
  const wind = new Loop('ambWind', undefined, 0.6);
  const winter = new Loop('ambWinter', undefined, 0.6);
  const rain = new Loop('ambRain', undefined, 0.8);
  const speed = new Loop('speedWind', undefined, 4);
  const town = new Loop('ambCity', undefined, 0.6);
  // Water (the pond and the creek under each bridge) and the hen coops: found again each time a
  // new farm is built.
  let water: [Attachment, Loop][] = [];
  let coops: Model[] = [];
  const scan = () => {
    for (const [a, l] of water) {
      l.destroy();
      a.Destroy();
    }
    water = [];
    coops = [];
    const farm = Workspace.FindFirstChild('Farm');
    if (!farm) return;
    for (const d of farm.GetDescendants()) {
      if (!d.IsA('Model')) continue;
      if (d.Name === 'coop') coops.push(d);
      else if (d.Name === 'Bridge' || d.Name === 'PondDressing') {
        const a = new Instance('Attachment');
        a.WorldPosition = d.GetPivot().Position;
        a.Parent = Workspace.Terrain;
        water.push([a, new Loop('ambCreek', a, 1)]);
      }
    }
  };
  Workspace.ChildAdded.Connect((c) => {
    if (c.Name === 'Farm') task.delay(8, scan);
  });
  task.delay(5, scan);
  let henIn = 3;
  let owlIn = 12;
  let sirenIn = 20;
  let dripIn = 4;
  const [mx, mz] = onMap(296, 188);
  const metro = new Vector3(mx, cityHeight(mx, mz) + 10, mz);
  RunService.Heartbeat.Connect((dt) => {
    const clock = (state.GetAttribute('clock') as number | undefined) ?? 13;
    // 0 by day, 1 by night, easing through dawn and dusk.
    const dark = clock < 5 || clock > 20.5 ? 1 : clock < 7 ? (7 - clock) / 2 : clock > 18.5 ? (clock - 18.5) / 2 : 0;
    const weather = state.GetAttribute('weather');
    const wet = weather === 'storm' ? 1 : weather === 'drizzle' ? 0.45 : weather === 'overcast' ? 0.05 : 0;
    const cold = state.GetAttribute('biome') === 'winter';
    const built = Workspace.FindFirstChild('Farm') ? 1 : 0;
    // New Yolk City has its own: no crickets, birdsong or owls.
    const city = state.GetAttribute('cityMood') !== undefined;
    const on = city ? 0 : built;
    town.set(city ? built * (1 - wet * 0.4) : 0, dt);
    day.set(on * (1 - dark) * (1 - wet * 0.7), dt);
    birds.set(on * (1 - dark) * (1 - wet) * (cold ? 0.3 : 1), dt);
    night.set(on * dark * (1 - wet * 0.6) * (cold ? 0 : 1), dt);
    wind.set(city ? built * 0.25 : on * (cold ? 0.3 : 0.6 + wet * 0.6), dt);
    winter.set(on * (cold ? 1 : 0) + on * wet * 0.4, dt);
    rain.set(city ? built * wet * 0.8 : on * (cold ? 0 : wet), dt);

    // Wind past your ears as you go fast: jets, slides and long falls.
    const root = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const v = root ? root.AssemblyLinearVelocity.Magnitude : 0;
    // A long slide is louder and comes in sooner, so its pay-off is felt (UX audit M19).
    const k = moveStatus.sliding ? math.clamp((v - 25) / 55, 0, 1) * 1.3 : math.clamp((v - 35) / 70, 0, 1);
    speed.set(k, dt, 0.8 + math.min(k, 1) * 0.5);

    // Water runs only while near enough to hear (iced over in winter).
    const cam = Workspace.CurrentCamera?.CFrame.Position;
    for (const [a, l] of water) {
      const near = cam !== undefined && a.WorldPosition.sub(cam).Magnitude < 120;
      l.set(near ? on * (cold ? 0.25 : 1) : 0, dt);
    }

    if (city && built > 0 && cam) {
      // A siren far off now and then, and water dripping down in the metro. Both quiet: footsteps come first.
      sirenIn -= dt;
      if (sirenIn <= 0) {
        sirenIn = 55 + math.random() * 60;
        play('farSiren');
      }
      dripIn -= dt;
      if (dripIn <= 0) {
        dripIn = 5 + math.random() * 6;
        if (metro.sub(cam).Magnitude < 70) play('drip', { at: metro.add(new Vector3(math.random(-12, 12), 0, math.random(-12, 12))) });
      }
    }

    // An owl somewhere off in the dark, now and then.
    if (on > 0 && dark > 0.6 && !cold && wet < 0.5) owlIn -= dt;
    if (owlIn <= 0 && cam) {
      owlIn = 25 + math.random() * 40;
      const a = math.random() * math.pi * 2;
      play('owl', { at: cam.add(new Vector3(math.cos(a) * 110, 25, math.sin(a) * 110)) });
    }

    // Hens fuss in the coops now and then.
    henIn -= dt;
    if (henIn <= 0 && cam) {
      henIn = 3 + math.random() * 5;
      for (const c of coops) {
        const p = c.GetPivot().Position;
        if (c.Parent && p.sub(cam).Magnitude < 100) {
          play('hens', { at: p });
          break;
        }
      }
    }
  });
}

export function startSfx(): void {
  // Roblox's own character sounds include a person's "oof" on dying; animals use their own cries.
  const mute = (d: Instance) => {
    if (d.IsA('Sound') && d.Name === 'Died') d.Volume = 0;
  };
  for (const d of Workspace.GetDescendants()) mute(d);
  Workspace.DescendantAdded.Connect(mute);
  // Warm the cache so the first shot of the round isn't silent while its sound loads.
  task.spawn(() => {
    const list: Instance[] = [];
    for (const id of allSoundIds()) {
      const s = new Instance('Sound');
      s.SoundId = id;
      list.push(s);
    }
    // Count the ones that wouldn't load, and say so once (UX audit R14): silence looks like a bug.
    let failed = 0;
    pcall(() =>
      ContentProvider.PreloadAsync(list, (_id, status) => {
        if (status === Enum.AssetFetchStatus.Failure) failed++;
      }),
    );
    for (const s of list) s.Destroy();
    if (failed > 0) toast('SOME SOUNDS DIDN’T LOAD', `${failed} sound${failed === 1 ? '' : 's'} couldn't download, so parts of the game may be quiet. Rejoining usually fixes it.`, C.warn);
  });
  combat();
  news();
  round();
  loot();
  props();
  buttons();
  ambience();
}
