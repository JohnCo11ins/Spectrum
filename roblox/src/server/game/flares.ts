import { CollectionService, Debris, Players, RunService, Workspace } from '@rbxts/services';
import { FLARE_FLOAT, FLARE_SECONDS, flareVelocity } from 'shared/nightwatch';

/**
 * Flares on Chopper Hill (plan 4.06): a red stick thrown in a long lob from the hilltop that burns
 * for half a minute, lighting the slope and the trees round it. Built here so everyone sees the
 * same flare in the same place; each client adds the flicker and the hiss (client/modes/nightwatch.ts),
 * found by the "Flare" tag. The time it goes out is its "Ends" attribute (server time).
 */
const FIRE = 'rbxassetid://93612994219752'; // painted flame tongue (as the jetpack's)
const SMOKE = 'rbxassetid://95699298649893'; // painted puff
const SPARK = 'rbxassetid://107452601866554'; // painted twinkle

function seq(...pts: [number, number][]): NumberSequence {
  return new NumberSequence(pts.map(([t, v]) => new NumberSequenceKeypoint(t, v)));
}

/** Throw a flare from `from` along `look`, into `folder`. */
export function throwFlare(folder: Instance, from: Vector3, look: Vector3): void {
  const stick = new Instance('Part');
  stick.Name = 'Flare';
  stick.Shape = Enum.PartType.Cylinder;
  stick.Size = new Vector3(1.2, 0.36, 0.36);
  stick.Color = Color3.fromRGB(220, 40, 30);
  stick.Material = Enum.Material.SmoothPlastic;
  stick.CanTouch = false;
  stick.CanQuery = false;
  stick.CastShadow = false;
  stick.CustomPhysicalProperties = new PhysicalProperties(0.6, 0.8, 0.1);
  stick.CFrame = new CFrame(from).mul(CFrame.Angles(math.random() * 3, math.random() * 3, 0));
  // The burning end.
  const tip = new Instance('Attachment');
  tip.Name = 'Tip';
  tip.Position = new Vector3(0.62, 0, 0);
  tip.Parent = stick;
  const light = new Instance('PointLight');
  light.Name = 'Glow';
  light.Color = Color3.fromRGB(255, 72, 48);
  light.Range = 58;
  light.Brightness = 3.2;
  light.Shadows = true;
  light.Parent = tip;
  const flame = new Instance('ParticleEmitter');
  flame.Name = 'Flame';
  flame.Texture = FIRE;
  flame.Color = new ColorSequence(Color3.fromRGB(255, 230, 200), Color3.fromRGB(255, 60, 40));
  flame.LightEmission = 1;
  flame.Size = seq([0, 0.9], [1, 0.2]);
  flame.Transparency = seq([0, 0.1], [1, 1]);
  flame.Lifetime = new NumberRange(0.15, 0.3);
  flame.Rate = 40;
  flame.Speed = new NumberRange(2, 4);
  flame.SpreadAngle = new Vector2(20, 20);
  flame.EmissionDirection = Enum.NormalId.Top;
  flame.Parent = tip;
  const sparks = new Instance('ParticleEmitter');
  sparks.Name = 'Sparks';
  sparks.Texture = SPARK;
  sparks.Color = new ColorSequence(Color3.fromRGB(255, 200, 150));
  sparks.LightEmission = 1;
  sparks.Size = seq([0, 0.25], [1, 0]);
  sparks.Lifetime = new NumberRange(0.4, 0.9);
  sparks.Rate = 25;
  sparks.Speed = new NumberRange(6, 12);
  sparks.SpreadAngle = new Vector2(60, 60);
  sparks.Acceleration = new Vector3(0, -30, 0);
  sparks.EmissionDirection = Enum.NormalId.Top;
  sparks.Parent = tip;
  const smoke = new Instance('ParticleEmitter');
  smoke.Name = 'Smoke';
  smoke.Texture = SMOKE;
  // Lit red from inside, drifting up into the dark.
  smoke.Color = new ColorSequence(Color3.fromRGB(230, 110, 100), Color3.fromRGB(90, 70, 70));
  smoke.LightInfluence = 0.4;
  smoke.Size = seq([0, 1.2], [1, 7]);
  smoke.Transparency = seq([0, 0.55], [1, 1]);
  smoke.Lifetime = new NumberRange(3, 4.5);
  smoke.Rate = 6;
  smoke.Speed = new NumberRange(3, 5);
  smoke.Acceleration = new Vector3(0, 2, 0);
  smoke.RotSpeed = new NumberRange(-20, 20);
  smoke.Rotation = new NumberRange(0, 360);
  smoke.EmissionDirection = Enum.NormalId.Top;
  smoke.Parent = tip;
  // A long lob: it feels only part of gravity while it flies.
  const lift = new Instance('VectorForce');
  lift.Name = 'Float';
  lift.Attachment0 = tip;
  lift.RelativeTo = Enum.ActuatorRelativeTo.World;
  lift.ApplyAtCenterOfMass = true;
  lift.Parent = stick;
  stick.SetAttribute('Ends', Workspace.GetServerTimeNow() + FLARE_SECONDS);
  stick.Parent = folder;
  lift.Force = new Vector3(0, stick.GetMass() * Workspace.Gravity * FLARE_FLOAT, 0);
  stick.SetNetworkOwner(undefined);
  const [vx, vy, vz] = flareVelocity(look.X, look.Y, look.Z);
  stick.AssemblyLinearVelocity = new Vector3(vx, vy, vz);
  stick.AssemblyAngularVelocity = new Vector3(math.random(-8, 8), math.random(-8, 8), math.random(-8, 8));
  CollectionService.AddTag(stick, 'Flare');
  // It sticks where it first lands: a round stick on this slope rolls all the way to the foot of the
  // hill otherwise (playtest). The branches it passes through aren't solid, so they don't stop it.
  const ground = new RaycastParams();
  ground.FilterType = Enum.RaycastFilterType.Exclude;
  ground.RespectCanCollide = true;
  const people: Instance[] = [stick];
  for (const p of Players.GetPlayers()) if (p.Character) people.push(p.Character);
  ground.FilterDescendantsInstances = people;
  let was = stick.Position;
  const flight = RunService.Heartbeat.Connect(() => {
    if (!stick.Parent) return flight.Disconnect();
    const here = stick.Position;
    const hit = Workspace.Raycast(was, here.sub(was).add(new Vector3(0, -0.6, 0)), ground);
    was = here;
    // Only ground it can lie on: off a trunk or a rock face it drops on down.
    if (!hit || hit.Normal.Y < 0.5) return;
    flight.Disconnect();
    lift.Destroy();
    stick.Anchored = true;
    // Standing in the grass at a slant, the burning end up.
    stick.CFrame = new CFrame(hit.Position.add(new Vector3(0, 0.45, 0))).mul(CFrame.Angles(0, math.random() * math.pi * 2, math.rad(60)));
  });
  // Burns down: the flame shrinks for its last few seconds, then it's gone.
  task.delay(FLARE_SECONDS - 3, () => {
    if (!stick.Parent) return;
    flame.Rate = 15;
    sparks.Rate = 5;
    light.Brightness = 1.4;
  });
  Debris.AddItem(stick, FLARE_SECONDS + 2);
  task.delay(FLARE_SECONDS, () => {
    if (!stick.Parent) return;
    flame.Enabled = false;
    sparks.Enabled = false;
    smoke.Enabled = false;
    light.Enabled = false;
  });
}
