import { RunService, UserInputService, Workspace } from '@rbxts/services';
import { CUES, play, type CueName } from '../sound';
import { C, LAYER, TYPE, body, button, make, plate, screen, title } from './style';
import { closeButton, scrollArea } from './kit';

/**
 * The sound board: every sound in the game on one screen, to press and hear (sound overhaul phase 8).
 * While playing in Studio, the semicolon key shows and hides it. Studio only; players never see it.
 */

/** Where each sound goes on the board, by how its name starts; the first match wins. */
const GROUPS: readonly (readonly [string, readonly string[]])[] = [
  ['GUNS', ['fire', 'burst', 'tail', 'spin', 'railCrack', 'cornPop', 'turnipFlare', 'pumpHay', 'quickDraw']],
  ['RELOADS AND AMMO', ['reload', 'load', 'lastRound', 'lowAmmo', 'dryFire', 'scope', 'sweep', 'lockOn']],
  ['SHOTS IN THE AIR AND LANDING', ['flight', 'whiz', 'boom', 'splat', 'impact', 'crack', 'farRoll', 'bounce', 'dirt', 'smash', 'break', 'hay', 'seeker']],
  ['HITS AND HEALTH', ['hit', 'ko', 'hurt', 'heal', 'heart', 'knockback', 'bonk', 'streak']],
  ['MOVING AND JETPACK', ['jet', 'fuel', 'step', 'mudStep', 'slide', 'land', 'jump', 'wings', 'speed', 'mantle', 'emote']],
  ['ABILITIES AND VOICES', ['mud', 'castLight', 'starChime', 'sanctuary', 'vanish', 'flap', 'foeAbility', 'voice', 'crow', 'ability']],
  ['LAST CHOPPER OUT', ['rotter', 'runner', 'fence', 'wave', 'boss', 'chopper', 'honk', 'boar', 'gas', 'spit', 'flare', 'flood', 'radio', 'forest', 'twig', 'leaf', 'bloater']],
  ['WEATHER AND THE FARM', ['amb', 'thunder', 'twister', 'plane', 'hen', 'goat', 'owl', 'creak', 'barn', 'gate', 'mill', 'splash', 'water']],
];
const REST = 'MATCH NEWS, MENUS AND THE REST';

function groupOf(name: string): string {
  for (const [group, starts] of GROUPS) for (const s of starts) if (name.sub(1, s.size()) === s) return group;
  return REST;
}

const [ACROSS, WIDE, TALL] = [5, 212, 40];

export function startSoundBoard(): void {
  if (!RunService.IsStudio()) return;
  let canvas: Frame | undefined;
  let last: Sound | undefined;
  const hide = () => {
    canvas?.Parent?.Destroy();
    canvas = undefined;
    last?.Destroy();
  };
  const show = () => {
    canvas = screen('SoundBoard', LAYER.rewards - 1);
    const p = plate(canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(1180, 640) }, undefined);
    title(p, { Text: 'SOUND BOARD', Position: UDim2.fromOffset(24, 14), Size: UDim2.fromOffset(400, 34), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay });
    body(p, { Text: 'Press a name to hear it. Press again for another take.', Position: UDim2.fromOffset(440, 22), Size: UDim2.fromOffset(600, 20), TextScaled: false, TextSize: TYPE.min, TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Left });
    closeButton(p, { Position: new UDim2(1, -14, 0, 14) }, hide);
    const list = make('ScrollingFrame', { Position: UDim2.fromOffset(24, 64), Size: new UDim2(1, -48, 1, -84), BackgroundTransparency: 1, BorderSizePixel: 0 }, p);
    scrollArea(list);

    const sorted = new Map<string, CueName[]>();
    for (const [name] of pairs(CUES)) {
      const g = groupOf(name);
      const names = sorted.get(g) ?? [];
      names.push(name);
      sorted.set(g, names);
    }
    let y = 0;
    for (const group of [...GROUPS.map(([g]) => g), REST]) {
      const names = sorted.get(group);
      if (!names) continue;
      names.sort((a, b) => a < b);
      body(list, { Text: group, Position: UDim2.fromOffset(0, y), Size: UDim2.fromOffset(600, 22), TextScaled: false, TextSize: TYPE.min, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
      y += 28;
      names.forEach((name, i) => {
        const b = button(list, { Text: name, Position: UDim2.fromOffset((i % ACROSS) * (WIDE + 8), y + math.floor(i / ACROSS) * (TALL + 8)), Size: UDim2.fromOffset(WIDE, TALL) }, C.secondary);
        b.Activated.Connect(() => {
          last?.Destroy();
          last = play(name);
        });
      });
      y += math.ceil(names.size() / ACROSS) * (TALL + 8) + 14;
    }
    list.CanvasSize = UDim2.fromOffset(0, y);
  };
  // The test tools open it with the Workspace attribute DevSoundBoard.
  Workspace.GetAttributeChangedSignal('DevSoundBoard').Connect(() => {
    if (Workspace.GetAttribute('DevSoundBoard') === true) {
      if (!canvas) show();
    } else hide();
  });
  UserInputService.InputBegan.Connect((input) => {
    if (input.KeyCode !== Enum.KeyCode.Semicolon || UserInputService.GetFocusedTextBox()) return;
    if (canvas) hide();
    else show();
  });
}
