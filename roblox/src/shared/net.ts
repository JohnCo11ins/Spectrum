import { ReplicatedStorage, RunService } from '@rbxts/services';

/**
 * Remote names, in one place. The server creates them under ReplicatedStorage.Net at start;
 * clients wait for them. Every payload is checked on the server before use.
 *
 * Client to server:
 *   ChooseAnimal(animal: AnimalId)
 *   Fire(weapon: WeaponId, origin: Vector3, direction: Vector3)
 *   Reload()
 *   Pose(aimPitch: number, move: number, weapon: WeaponId)    (about 10 times a second)
 *   Roll()    (Bad Egg: rolling aside; the server keeps the wait between rolls)
 *   Loadout(first: WeaponId, second: WeaponId)
 *   Pair(action: 'save' | 'name', hero: AnimalId, spot: 1 to 3, first?: WeaponId, second?: WeaponId)  (a saved pair)
 * Server to client:
 *   Projectile(shooter: number, weapon: WeaponId, origin: Vector3, direction: Vector3, target: number)
 *   Tracer(shooter: number, weapon: WeaponId, origin: Vector3, stops: Vector3[])  (hitscan lines)
 *   Explosion(position: Vector3, weapon: WeaponId)
 *   Hit(attacker, victim, damage, kind: direct | splash | heal | shield, knockedOut, where, damageType, weapon id,
 *       headHit: boolean, health left as a share)      (attacker and victim only)
 *   Melee(direction: Vector3) (from a client: a close-range bonk)
 *   Knockback(velocity: Vector3)                              (to the animal knocked back)
 *   Feed(text: string)                                        (kill feed and match news)
 *   Ammo(weapon: WeaponId, inMag: number, reloading: boolean) (to the shooter)
 *   Prop(what: 'break' | 'crack' | 'straw', at: Vector3, size: Vector3, color: Color3, kind: string) (to all)
 *   Settings(settings: PlayerSettings) (to a player on joining; from the client when they change)
 *   Announce(kind, ...) (to all: knockouts and banners, see server/game/announcer.ts)
 *   Vote(playlist: PlaylistId) (from a client: the playlist they want next, see shared/playlists.ts)
 *   Ready() (from a client: they left the lobby menu and want to play)
 *   ToLobby() (from a client: leave the match for the lobby menu; UX audit K1, K2, E2)
 *   Notice(text) (to a player: a plain note, such as why they're watching; UX audit R5)
 *   Rejoin(placeId, jobId) (to a player: their last match is still on elsewhere; UX audit R4)
 *   ServerClosing(seconds) (to everyone: an update is closing this server; UX audit R3)
 *   Slowed(kind) (to a player: 'snap' moved back by the speed check, 'rescue' lifted out of the
 *     ground, 'busy' a press came too fast; UX audit R12, R13, R15)
 *   PartyGo(leader: number, playlist: PlaylistId | undefined) (to a player still in the lobby menu:
 *     a friend in this server just started playing, so they can come along)
 *   Profile(view: ProfileView) (to a player: their cosmetics and progress, see server/game/profile.ts)
 *   Equip(slot, id) / OpenSack() / Emote(id) (from a client)
 *   Unboxed(id) (to a player: what their feed sack held)
 *   Reward(kind, ...) (to a player: XP after a round, level ups, finished challenges, season rewards)
 *   AISkill(skill: 'easy' | 'normal' | 'hard') (from a client: how good they want the AI animals, see server/ai)
 *   Doing(what: Doing) (from a client in the lobby: what they have open, for their party; shared/party.ts)
 *   Nudge(userId) (from the party's leader); Nudge(from: number) (to the friend being hurried)
 *   PartyInvite('ask' | 'yes' | 'no', userId) (from a client); PartyInvite('asked' | 'joined', from: number) back
 *   Ping(at, kind) (from a client); Ping(from, at, kind, serial) (to the team)
 *   PingReply(serial) (from a client: on my way); PingReply(serial, who: number) (to the team)
 *   FriendServers(jobs: { [jobId]: friend's UserId }) (from a client); their cards back, see server/game/servers.ts
 *   Custom('make', options) / Custom('join', code) / Custom('leave') (from a client);
 *     Custom('made' | 'asked' | 'going' | 'fail', ...) back, see server/game/custom.ts
 *   Recap(rows: FightRow[]) (to a player just knocked out: who hurt them and what they did back; shared/fights.ts)
 *   Watch(userId | 0) (from a client: who they're watching while out);
 *     Watch(userId, weapons: WeaponId[], left: number[], reloading: WeaponId | '') back, as it changes
 *   Moment(who, from, to, words, score) (to everyone: the best moment of the match so far, in server time; shared/moments.ts)
 *   Praise(userId) (from a client on the results screen); Praise(from: number, xp: number) (to the one praised)
 *   Train('start' | 'go' | 'stop') (from a client in the lobby: the practice yard, shared/yard.ts)
 *   Feedback(kind, note, device) (from a client: a bug report or idea); Feedback(ok, message) back
 */
export const REMOTES = [
  'Roll',
  'ChooseAnimal',
  'Fire',
  'Reload',
  'Projectile',
  'Explosion',
  'Hit',
  'Knockback',
  'Feed',
  'Ammo',
  'Pose',
  'Tracer',
  'Prop',
  'Settings',
  'Announce',
  'Vote',
  'Ready',
  'Profile',
  'Equip',
  'OpenSack',
  'Reroll',
  'Outfit',
  'Wardrobe',
  'ClaimRoad',
  'FriendJump',
  'SpawnPick',
  'Unboxed',
  'Reward',
  'Emote',
  'AISkill',
  'SaveStatus',
  'TipSeen',
  'Feedback',
  'QuickChat',
  'Ping',
  'Report',
  'ClientError',
  'ModNote',
  'PartyGo',
  'ToLobby',
  'Notice',
  'Rejoin',
  'ServerClosing',
  'Slowed',
  'Scope',
  'Melee',
  'Ability',
  'Doing',
  'Nudge',
  'PartyInvite',
  'PingReply',
  'FriendServers',
  'Custom',
  'Recap',
  'Watch',
  'Moment',
  'Praise',
  'Train',
  // Zombie survival (server/game/horde.ts): Rotter snapshots, and kills for the bursts.
  'Horde',
  'HordeDie',
  // A special's move for every client to show (plan phase 5): HordeAct(what, id, ...).
  'HordeAct',
  // A flare thrown on the hill (plan 4.06): Flare(look) from a client.
  'Flare',
  // Bad Egg's servers of ten (server/game/cityrooms.ts): City('go' | 'farm' | 'back' | 'friend', job)
  // from the lobby, and City('here' | 'going' | 'fail', why) back.
  'City',
] as const;
export type RemoteName = (typeof REMOTES)[number];

const FOLDER = 'Net';

export function remote(name: RemoteName): RemoteEvent {
  if (RunService.IsServer()) {
    let folder = ReplicatedStorage.FindFirstChild(FOLDER);
    if (!folder) {
      folder = new Instance('Folder');
      folder.Name = FOLDER;
      folder.Parent = ReplicatedStorage;
    }
    let r = folder.FindFirstChild(name) as RemoteEvent | undefined;
    if (!r) {
      r = new Instance('RemoteEvent');
      r.Name = name;
      r.Parent = folder;
    }
    return r;
  }
  return ReplicatedStorage.WaitForChild(FOLDER).WaitForChild(name) as RemoteEvent;
}

/**
 * Match state the HUD reads, replicated as attributes on ReplicatedStorage.MatchState so
 * there is nothing to sync by hand. Keys:
 *   mode (ModeId), phase (Phase), timeLeft (number), scores (string "a,b"),
 *   seed (number), weather (string), biome, farm (the farm's name), farmHalf (half its width),
 *   zoneX, zoneZ, zoneR, zoneDps (battle royale), hillX, hillZ, hillHolder (king of the hill),
 *   egg0, egg1 (status), egg0Pos, egg1Pos (Vector3) (golden egg heist),
 *   winner (string, set when the match ends), winnerTeam and winnerPlayer (team index or UserId, -1 if none),
 *   clock, clockAt, clockRate, weather, weatherFrom, weatherAt (the sky: server/world/lighting.ts)
 * Character attributes AimPitch (radians), Move (0 walk, 1 jet, 2 slide, 3 air) and Weapon come from
 * the owner's Pose reports, so every client can animate every animal the same way.
 * Player attributes: Animal (AnimalId), Team (number), Score, Knockouts, KnockedOutBy (attacker's
 * UserId or -1, set on a knockout and cleared on respawn, for the kill cam), Energy (0..1, set by
 * the client for its own HUD only), Place.
 */
export const STATE = 'MatchState';

export function matchState(): Folder {
  if (RunService.IsServer()) {
    let f = ReplicatedStorage.FindFirstChild(STATE) as Folder | undefined;
    if (!f) {
      f = new Instance('Folder');
      f.Name = STATE;
      f.Parent = ReplicatedStorage;
    }
    return f;
  }
  return ReplicatedStorage.WaitForChild(STATE) as Folder;
}

export const TEAM_COLORS = [Color3.fromRGB(235, 92, 64), Color3.fromRGB(70, 140, 235)];
