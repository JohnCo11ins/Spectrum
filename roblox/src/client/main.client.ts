import { CollectionService, Players, RunService, StarterGui } from '@rbxts/services';
import { startAnimals } from './animals';
import { startShowcase } from './showcase';
import { startTags } from './tags';
import { startController } from './controller';
import { startHud } from './hud';
import { startHaptics } from './haptics';
import { startKillCam } from './killcam';
import { startReplay } from './replay';
import { startWeapons } from './weapons';
import { startAimArc } from './aimarc';
import { startScope } from './scope';
import { startLanding } from './landing';
import { startCourse } from './course';
import { startScreenFx } from './screenfx';
import { startObjectiveFx } from './objectivefx';
import { startWorldFx } from './worldfx';
import { startFxGallery } from './fxgallery';
import { startHitboxView } from './hitboxview';
import { startFoliage } from './foliage';
import { startLod } from './lod';
import { startPerfHud } from './ui/perfhud';
import { startCaptions } from './ui/captions';
import { startPointer } from './ui/pointer';
import { startSoundRing } from './ui/soundring';
import { startPhoto } from './ui/photo';
import { startPropFx } from './propfx';
import { startSky } from './sky';
import { startSettings } from './settings';
import { startCamera } from './camera';
import { startModeFx } from './modes';
import { startBinds } from './binds';
import { startCinema } from './cinema';
import { startLocker } from './ui/locker';
import { startGallery } from './ui/gallery';
import { startSoundBoard } from './ui/soundboard';
import { startViews } from './ui/views';
import { startSfx } from './sfx';
import { startShield } from './shield';
import { startOutlines } from './outlines';
import { startCaller } from './caller';
import { startMixer } from './mixer';
import { startMusic } from './music';
import { startSocial } from './social';
import { startOps } from './ops';
import { startAbilities } from './abilities';
import { startRoster } from 'shared/roster';

// Cluckstorm client.
StarterGui.SetCoreGuiEnabled(Enum.CoreGuiType.Health, false);
StarterGui.SetCoreGuiEnabled(Enum.CoreGuiType.Backpack, false);
startRoster();
startSky();
startSettings();
startBinds();
startController();
startCamera();
startAnimals();
startShowcase();
startTags();
startWeapons();
startAimArc();
startScope();
startLanding();
startCourse();
// Landscape only on phones (launch phase 3, item 112): the HUD and touch buttons are laid out for it.
(Players.LocalPlayer.WaitForChild('PlayerGui') as PlayerGui).ScreenOrientation = Enum.ScreenOrientation.LandscapeSensor;
startHud();
startHaptics();
// The recorder runs first: the kill cam and the ending both play its film.
startReplay();
startKillCam();
startCinema();
startLocker();
startGallery();
startSoundBoard();
startViews();
startScreenFx();
startObjectiveFx();
startModeFx();
startWorldFx();
startFxGallery();
startHitboxView();
startFoliage();
startLod();
startPerfHud();
startCaptions();
startSoundRing();
startPointer();
startPhoto();
startPropFx();
startSfx();
startShield();
startOutlines();
startMixer();
startMusic();
startCaller();
startSocial();
startOps();
startAbilities();

// Windmill blades turn locally: smooth, and nothing to replicate. Each "Spin" model pivots on
// its hub, whose X axis is the axle.
RunService.RenderStepped.Connect((dt) => {
  for (const m of CollectionService.GetTagged('Spin')) {
    if (m.IsA('Model')) m.PivotTo(m.GetPivot().mul(CFrame.Angles(dt * 0.8, 0, 0)));
  }
});
