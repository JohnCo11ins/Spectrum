import { Lighting, Workspace } from '@rbxts/services';
import type { Weather } from 'shared/mapgen';

/**
 * Time of day and weather from the farm plan. Technology is Future (set in the project file,
 * since scripts can't change it). Everything else is built here so each round looks different:
 * golden mornings, hazy noons, stormy dusks.
 */
function ensure<T extends keyof CreatableInstances>(
  className: T,
  name: string,
): CreatableInstances[T] {
  let inst = Lighting.FindFirstChild(name) as CreatableInstances[T] | undefined;
  if (!inst) {
    inst = new Instance(className);
    inst.Name = name;
    inst.Parent = Lighting;
  }
  return inst;
}

interface Look {
  density: number;
  haze: number;
  glare: number;
  cover: number;
  cloudDensity: number;
  brightness: number;
  saturation: number;
  contrast: number;
  tint: Color3;
  atmosphere: Color3;
  decay: Color3;
}

const LOOKS: Record<Weather, Look> = {
  clear: {
    density: 0.28,
    haze: 1.2,
    glare: 0.4,
    cover: 0.45,
    cloudDensity: 0.6,
    brightness: 3,
    saturation: 0.18,
    contrast: 0.08,
    tint: Color3.fromRGB(255, 250, 240),
    atmosphere: Color3.fromRGB(199, 220, 255),
    decay: Color3.fromRGB(120, 150, 200),
  },
  hazy: {
    density: 0.38,
    haze: 2.6,
    glare: 1.2,
    cover: 0.55,
    cloudDensity: 0.5,
    brightness: 2.8,
    saturation: 0.12,
    contrast: 0.05,
    tint: Color3.fromRGB(255, 240, 220),
    atmosphere: Color3.fromRGB(240, 220, 190),
    decay: Color3.fromRGB(190, 150, 110),
  },
  overcast: {
    density: 0.42,
    haze: 1.8,
    glare: 0,
    cover: 0.85,
    cloudDensity: 0.75,
    brightness: 2,
    saturation: 0,
    contrast: 0.02,
    tint: Color3.fromRGB(235, 240, 250),
    atmosphere: Color3.fromRGB(200, 205, 215),
    decay: Color3.fromRGB(130, 135, 150),
  },
  drizzle: {
    density: 0.5,
    haze: 2.2,
    glare: 0,
    cover: 0.92,
    cloudDensity: 0.85,
    brightness: 1.6,
    saturation: -0.05,
    contrast: 0,
    tint: Color3.fromRGB(220, 230, 245),
    atmosphere: Color3.fromRGB(170, 180, 195),
    decay: Color3.fromRGB(100, 110, 130),
  },
  storm: {
    density: 0.58,
    haze: 2.8,
    glare: 0,
    cover: 0.98,
    cloudDensity: 1,
    brightness: 1.2,
    saturation: -0.1,
    contrast: 0.12,
    tint: Color3.fromRGB(200, 215, 240),
    atmosphere: Color3.fromRGB(120, 130, 150),
    decay: Color3.fromRGB(60, 70, 95),
  },
};

export function applyLighting(clock: number, weather: Weather): void {
  const look = LOOKS[weather];
  Lighting.ClockTime = clock;
  Lighting.GeographicLatitude = 35;
  Lighting.Brightness = look.brightness;
  Lighting.ShadowSoftness = 0.15;
  Lighting.EnvironmentDiffuseScale = 1;
  Lighting.EnvironmentSpecularScale = 1;
  // Low sun: warm the ambient; midday: cooler and brighter.
  const golden = clock < 8 || clock > 17;
  Lighting.Ambient = golden ? Color3.fromRGB(70, 55, 45) : Color3.fromRGB(55, 60, 70);
  Lighting.OutdoorAmbient = golden ? Color3.fromRGB(150, 120, 100) : Color3.fromRGB(128, 135, 145);

  const atmo = ensure('Atmosphere', 'FarmAtmosphere');
  atmo.Density = look.density;
  atmo.Offset = 0.15;
  atmo.Haze = look.haze;
  atmo.Glare = look.glare;
  atmo.Color = golden ? look.atmosphere.Lerp(Color3.fromRGB(255, 190, 140), 0.4) : look.atmosphere;
  atmo.Decay = look.decay;

  const sky = ensure('Sky', 'FarmSky');
  sky.SunAngularSize = golden ? 18 : 11;
  sky.MoonAngularSize = 9;
  sky.CelestialBodiesShown = true;

  const bloom = ensure('BloomEffect', 'FarmBloom');
  bloom.Intensity = golden ? 0.9 : 0.6;
  bloom.Size = 28;
  bloom.Threshold = 1.6;

  const rays = ensure('SunRaysEffect', 'FarmSunRays');
  rays.Intensity = weather === 'clear' || weather === 'hazy' ? (golden ? 0.18 : 0.08) : 0.02;
  rays.Spread = 0.6;

  const grade = ensure('ColorCorrectionEffect', 'FarmGrade');
  grade.Saturation = look.saturation;
  grade.Contrast = look.contrast;
  grade.Brightness = 0.02;
  grade.TintColor = golden ? look.tint.Lerp(Color3.fromRGB(255, 220, 190), 0.5) : look.tint;

  const dof = ensure('DepthOfFieldEffect', 'FarmDepth');
  dof.FarIntensity = 0.12;
  dof.FocusDistance = 120;
  dof.InFocusRadius = 300;
  dof.NearIntensity = 0;

  const clouds = Workspace.Terrain.FindFirstChildOfClass('Clouds') ?? new Instance('Clouds');
  clouds.Cover = look.cover;
  clouds.Density = look.cloudDensity;
  clouds.Color =
    weather === 'storm' ? Color3.fromRGB(150, 155, 170) : Color3.fromRGB(255, 255, 255);
  clouds.Parent = Workspace.Terrain;

  // Wind sways grass and trees and pushes the clouds; stronger in bad weather.
  const wind = weather === 'storm' ? 28 : weather === 'drizzle' ? 16 : 7;
  Workspace.GlobalWind = new Vector3(wind, 0, wind * 0.4);
}
