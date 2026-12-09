import { KeyframeSequenceProvider, Players, RunService } from '@rbxts/services';
import { moveStatus } from './controller';

/**
 * Plays the animal's own animations (from the Meshy rigs) on the local player's animal: idle,
 * run (sped up with the animal's speed), fall in the air and while jetting, death. The local
 * player owns its character, so the animations replicate to everyone else.
 *
 * The clips are KeyframeSequences in ReplicatedStorage.Animals.<Animal>.Anims. Registering them
 * only works in Studio; a published game needs them uploaded as Animation assets (to do).
 */
type Clip = 'idle' | 'run' | 'fall' | 'death';

const player = Players.LocalPlayer;
const idCache = new Map<KeyframeSequence, string>();

function animationFor(kfs: KeyframeSequence): Animation {
  let id = idCache.get(kfs);
  if (id === undefined) {
    id = KeyframeSequenceProvider.RegisterKeyframeSequence(kfs);
    idCache.set(kfs, id);
  }
  const a = new Instance('Animation');
  a.AnimationId = id;
  return a;
}

class Animate {
  private tracks = new Map<Clip, AnimationTrack>();
  private current?: Clip;
  private humanoid?: Humanoid;
  private serial = 0;

  constructor() {
    player.CharacterAdded.Connect((c) => this.attach(c));
    if (player.Character) task.spawn(() => this.attach(player.Character!));
    RunService.RenderStepped.Connect(() => this.step());
  }

  private attach(character: Model): void {
    // A newer character can arrive while this one is still loading: the newest one wins.
    const serial = ++this.serial;
    this.tracks.clear();
    this.current = undefined;
    this.humanoid = character.WaitForChild('Humanoid') as Humanoid;
    const body = character.WaitForChild('Animal', 10);
    const anims = body?.FindFirstChild('Anims');
    const animator = body?.FindFirstChildOfClass('AnimationController')?.FindFirstChildOfClass(
      'Animator',
    );
    if (!anims || !animator) return; // parts-built stand-in: nothing to animate
    for (const clip of ['idle', 'run', 'fall', 'death'] as Clip[]) {
      if (serial !== this.serial) return;
      const kfs = anims.FindFirstChild(clip);
      if (!kfs || !kfs.IsA('KeyframeSequence')) continue;
      const [ok, track] = pcall(() => animator.LoadAnimation(animationFor(kfs)));
      if (!ok || !typeIs(track, 'Instance')) continue;
      track.Looped = clip !== 'death';
      track.Priority = clip === 'death' ? Enum.AnimationPriority.Action : Enum.AnimationPriority.Core;
      this.tracks.set(clip, track);
    }
    if (serial !== this.serial) return;
    this.humanoid.Died.Connect(() => this.play('death', 1));
  }

  private play(clip: Clip, speed: number): void {
    const track = this.tracks.get(clip);
    if (!track) return;
    if (this.current !== clip) {
      if (this.current) this.tracks.get(this.current)?.Stop(0.2);
      track.Play(0.2);
      this.current = clip;
    }
    track.AdjustSpeed(speed);
  }

  private step(): void {
    const hum = this.humanoid;
    if (!hum || hum.Health <= 0 || this.tracks.size() === 0) return;
    const airborne = hum.FloorMaterial === Enum.Material.Air;
    if (moveStatus.thrusting || (airborne && !moveStatus.sliding)) this.play('fall', 1);
    else if (moveStatus.sliding) this.play('idle', 1);
    else {
      const speed = hum.MoveDirection.Magnitude * hum.WalkSpeed;
      if (speed > 2) this.play('run', math.clamp(speed / 16, 0.6, 1.6));
      else this.play('idle', 1);
    }
  }
}

export function startAnimate(): void {
  new Animate();
}
