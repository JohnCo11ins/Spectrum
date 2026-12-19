import { Players, ReplicatedStorage, RunService } from '@rbxts/services';
import { YARD_ATTR } from './yard';

/**
 * Everyone in the match: real players and the AI animals that fill the empty places.
 *
 * An AI animal is not a Roblox Player, so the game talks to both through `Fighter`, the few
 * things the rules need: an id, a name, the body, and attributes. Real players are Fighters as
 * they are. Each AI animal is an `AIPlayer`, backed by a Configuration in ReplicatedStorage.AI
 * that carries the same attributes a player has (Team, Score, Knockouts, Animal, ...), with an
 * ObjectValue "Character" pointing at its body, so every client sees it just like a player.
 *
 * AI ids start at AI_ID_BASE, far above any real Roblox user id, so they never clash, and the
 * -1 that means "nobody" (falls, the twister) keeps its meaning.
 */
export const AI_ID_BASE = 1e12;
const FOLDER = 'AI';

export interface Fighter {
  readonly UserId: number;
  readonly Name: string;
  readonly DisplayName: string;
  readonly Character: Model | undefined;
  GetAttribute(name: string): AttributeValue | undefined;
  SetAttribute(name: string, value?: AttributeValue): void;
  GetAttributeChangedSignal(name: string): RBXScriptSignal;
}

export class AIPlayer implements Fighter {
  readonly UserId: number;
  readonly Name: string;
  readonly DisplayName: string;
  Character: Model | undefined;
  /** Fires with each new body, like Player.CharacterAdded. */
  readonly CharacterAdded: RBXScriptSignal<(character: Model) => void>;
  private readonly added = new Instance('BindableEvent');
  private readonly link: ObjectValue;

  constructor(readonly card: Configuration) {
    this.UserId = card.GetAttribute('Id') as number;
    this.Name = card.Name;
    this.DisplayName = (card.GetAttribute('DisplayName') as string | undefined) ?? card.Name;
    this.CharacterAdded = this.added.Event as RBXScriptSignal<(character: Model) => void>;
    let link = card.FindFirstChild('Character') as ObjectValue | undefined;
    if (!link) {
      link = new Instance('ObjectValue');
      link.Name = 'Character';
      link.Parent = card;
    }
    this.link = link;
    this.Character = link.Value?.IsA('Model') ? link.Value : undefined;
    if (RunService.IsClient())
      link.Changed.Connect(() => {
        const m = this.link.Value;
        this.Character = m?.IsA('Model') ? m : undefined;
        if (this.Character) this.added.Fire(this.Character);
      });
  }

  GetAttribute(name: string): AttributeValue | undefined {
    return this.card.GetAttribute(name);
  }

  SetAttribute(name: string, value?: AttributeValue): void {
    this.card.SetAttribute(name, value);
  }

  GetAttributeChangedSignal(name: string): RBXScriptSignal {
    return this.card.GetAttributeChangedSignal(name);
  }

  /** Server: a new body (or none). */
  setCharacter(model: Model | undefined): void {
    this.Character = model;
    this.link.Value = model;
    if (model) this.added.Fire(model);
  }

  destroy(): void {
    this.card.Destroy();
    this.added.Destroy();
  }
}

const ais = new Map<number, AIPlayer>();

/** A plain signal: BindableEvents copy tables and drop their methods, so AIPlayers can't go through one. */
class Signal<T> {
  private readonly fns: ((v: T) => void)[] = [];
  Connect(fn: (v: T) => void): void {
    this.fns.push(fn);
  }
  Fire(v: T): void {
    for (const fn of [...this.fns]) task.spawn(fn, v);
  }
}
const addedEvent = new Signal<AIPlayer>();
const removingEvent = new Signal<AIPlayer>();
/** An AI animal joined or is leaving (both sides). */
export const AIAdded = addedEvent;
export const AIRemoving = removingEvent;

function folder(): Folder {
  let f = ReplicatedStorage.FindFirstChild(FOLDER) as Folder | undefined;
  if (!f && RunService.IsServer()) {
    f = new Instance('Folder');
    f.Name = FOLDER;
    f.Parent = ReplicatedStorage;
  }
  return f ?? (ReplicatedStorage.WaitForChild(FOLDER) as Folder);
}

/** Server: make a new AI animal (it is in every client's roster at once). */
export function addAI(id: number, displayName: string, attrs: Record<string, AttributeValue>): AIPlayer {
  const card = new Instance('Configuration');
  card.Name = displayName;
  card.SetAttribute('Id', id);
  card.SetAttribute('DisplayName', displayName);
  for (const [k, v] of pairs(attrs)) card.SetAttribute(k as string, v);
  const ai = new AIPlayer(card);
  card.Parent = folder();
  ais.set(id, ai);
  addedEvent.Fire(ai);
  return ai;
}

/** Server: an AI animal leaves. */
export function removeAI(ai: AIPlayer): void {
  if (!ais.has(ai.UserId)) return;
  removingEvent.Fire(ai);
  ais.delete(ai.UserId);
  ai.setCharacter(undefined);
  ai.destroy();
}

let synced = false;
/** Client: follow the server's AI animals. Safe to call more than once. */
function syncClient(): void {
  if (synced || !RunService.IsClient()) return;
  synced = true;
  task.spawn(() => {
    const f = folder();
    const join = (card: Instance) => {
      if (!card.IsA('Configuration')) return;
      const id = card.GetAttribute('Id');
      if (!typeIs(id, 'number') || ais.has(id)) return;
      card.WaitForChild('Character', 5);
      if (!card.Parent) return;
      const ai = new AIPlayer(card);
      ais.set(id, ai);
      addedEvent.Fire(ai);
    };
    for (const c of f.GetChildren()) join(c);
    f.ChildAdded.Connect((c) => task.spawn(join, c));
    f.ChildRemoved.Connect((c) => {
      const id = c.GetAttribute('Id');
      const ai = typeIs(id, 'number') ? ais.get(id) : undefined;
      if (!ai) return;
      removingEvent.Fire(ai);
      ais.delete(ai.UserId);
    });
  });
}

/** Call once at start on both sides: the server makes the AI folder, clients follow what is in it. */
export function startRoster(): void {
  if (RunService.IsServer()) folder();
  else syncClient();
}

export function asFighter(p: Player): Fighter {
  return p as unknown as Fighter;
}

/** Every real player and AI animal. Someone in the practice yard (shared/yard.ts) has a body but is no part of the match: only their own screen counts them. */
export function fighters(): Fighter[] {
  const me = RunService.IsClient() ? Players.LocalPlayer : undefined;
  const out = Players.GetPlayers().filter((p) => p === me || p.GetAttribute(YARD_ATTR) === undefined) as unknown as Fighter[];
  for (const [, ai] of ais) out.push(ai);
  return out;
}

/** Just the AI animals. */
export function aiPlayers(): AIPlayer[] {
  const out: AIPlayer[] = [];
  for (const [, ai] of ais) out.push(ai);
  return out;
}

export function isAIId(id: unknown): boolean {
  return typeIs(id, 'number') && id >= AI_ID_BASE;
}

export function isAI(f: Fighter | undefined): f is AIPlayer {
  return f !== undefined && !typeIs(f, 'Instance');
}

/** The real player behind a Fighter, or undefined for an AI animal. */
export function asPlayer(f: Fighter | undefined): Player | undefined {
  return f !== undefined && typeIs(f, 'Instance') ? (f as unknown as Player) : undefined;
}

export function fighterById(id: unknown): Fighter | undefined {
  if (!typeIs(id, 'number')) return undefined;
  if (id >= AI_ID_BASE) return ais.get(id);
  const p = Players.GetPlayerByUserId(id);
  return p ? asFighter(p) : undefined;
}

export function fighterFromCharacter(model: Instance | undefined): Fighter | undefined {
  if (!model || !model.IsA('Model')) return undefined;
  const p = Players.GetPlayerFromCharacter(model);
  if (p) return asFighter(p);
  for (const [, ai] of ais) if (ai.Character === model) return ai;
  return undefined;
}

/** The Fighter whose body holds `part`, if any. */
export function fighterFromPart(part: Instance | undefined): Fighter | undefined {
  let node = part;
  while (node && node.Parent !== undefined) {
    if (node.IsA('Model')) {
      const f = fighterFromCharacter(node);
      if (f) return f;
    }
    node = node.Parent;
  }
  return undefined;
}

/** Every body in the match (for raycasts that should skip animals). */
export function bodies(): Model[] {
  const out: Model[] = [];
  for (const f of fighters()) if (f.Character) out.push(f.Character);
  return out;
}

/*
 * For drawing code on clients, written for Players: an AI animal can stand in for a Player
 * where only Character, CharacterAdded, UserId, Name, DisplayName and attributes are used.
 * (Never call Instance methods such as IsA, Destroy or friend checks on what these return.)
 */

/** A player or AI animal by id, typed as a Player for drawing code. */
export function playerById(id: unknown): Player | undefined {
  return fighterById(id) as unknown as Player | undefined;
}

/** Every player and AI animal, typed as Players for drawing code. */
export function everyone(): Player[] {
  return fighters() as unknown as Player[];
}

/** The player or AI animal a body belongs to, typed as a Player for drawing code. */
export function playerFromCharacter(model: Instance | undefined): Player | undefined {
  return fighterFromCharacter(model) as unknown as Player | undefined;
}

/** Call `cb` for every player and AI animal now and as they join. */
export function eachFighter(cb: (f: Player) => void): void {
  for (const f of everyone()) cb(f);
  Players.PlayerAdded.Connect(cb);
  AIAdded.Connect((ai) => cb(ai as unknown as Player));
}
