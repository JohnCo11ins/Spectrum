import {
  AdditiveBlending,
  DoubleSide,
  MeshBasicMaterial,
  NormalBlending,
  type Object3D,
} from 'three';
import type { MaterialLibrary } from './kit.js';
import * as farm from './farmProps.js';
import * as props from './props.js';
import * as st from './structures.js';
import { pilot } from './character.js';
import { VEHICLE_RECIPES } from './vehicles.js';
import { weaponModel, WEAPON_MODEL_IDS } from './weapons.js';

export type AssetCategory = 'prop' | 'struct' | 'char' | 'weapon' | 'veh';

export interface AssetBudget {
  /** Triangles at full detail. */
  triangles: number;
  drawCalls: number;
  materials: number;
  /** Largest dimension, metres (catches unit mistakes: a 100× rock). */
  maxSize: number;
}

export interface AssetDef {
  id: string;
  category: AssetCategory;
  /** May use the reserved team colours. */
  team: boolean;
  budget: AssetBudget;
  description: string;
  build(mats: MaterialLibrary): Object3D;
}

/**
 * Every asset in the game, with its budget. The validator builds each one and
 * fails CI when a recipe breaks its budget, its naming, or the palette. New
 * art = a recipe + an entry here.
 */
const B = (
  triangles: number,
  drawCalls: number,
  materials: number,
  maxSize: number,
): AssetBudget => ({
  triangles,
  drawCalls,
  materials,
  maxSize,
});

const holo = () =>
  new MeshBasicMaterial({
    name: 'holo',
    color: 0xff8a1f, // Sunflare, as the team-0 previews around it
    transparent: true,
    opacity: 0.18,
    side: DoubleSide,
    blending: AdditiveBlending,
    depthWrite: false,
  });

export const ASSETS: AssetDef[] = [
  ...[0, 1, 2].map((v): AssetDef => ({
    id: `prop_pine_${v}`,
    category: 'prop',
    team: false,
    budget: B(700, 4, 4, 16),
    description: 'Snow-capped pine (instanced on the map)',
    build: (m) => props.pineTree(m, v),
  })),
  ...[0, 1, 2].map((v): AssetDef => ({
    id: `prop_boulder_${v}`,
    category: 'prop',
    team: false,
    budget: B(1200, 4, 4, 14),
    description: 'Faceted boulder with a snow blanket',
    build: (m) => props.boulder(m, v),
  })),
  ...[0, 1].map((v): AssetDef => ({
    id: `prop_ice_shards_${v}`,
    category: 'prop',
    team: false,
    budget: B(600, 4, 4, 10),
    description: 'Cluster of ice and crystal shards',
    build: (m) => props.iceShards(m, v),
  })),
  ...[0, 1].map((v): AssetDef => ({
    id: `prop_crystal_shards_${v}`,
    category: 'prop',
    team: false,
    budget: B(600, 4, 4, 10),
    description: 'Crystal outcrop on dark rock (Duskreach)',
    build: (m) => props.crystalShards(m, v),
  })),
  ...[0, 1].map((v): AssetDef => ({
    id: `prop_snow_drift_${v}`,
    category: 'prop',
    team: false,
    budget: B(300, 1, 1, 14),
    description: 'Low snow drift',
    build: (m) => props.snowDrift(m, v),
  })),
  {
    id: 'prop_cairn',
    category: 'prop',
    team: false,
    budget: B(400, 4, 4, 8),
    description: 'Stacked-stone trail marker with a pennant (landmark)',
    build: (m) => props.cairn(m),
  },
  {
    id: 'prop_lamp_post',
    category: 'prop',
    team: false,
    budget: B(250, 3, 3, 6),
    description: 'Warm lamp post along base approaches',
    build: (m) => props.lampPost(m),
  },
  ...[0, 1, 2].map((v): AssetDef => ({
    id: `prop_orchard_${v}`,
    category: 'prop',
    team: false,
    budget: B(900, 5, 5, 12),
    description: 'Round orchard tree with apples (farm maps)',
    build: (m) => farm.orchardTree(m, v),
  })),
  ...[0, 1].map((v): AssetDef => ({
    id: `prop_hay_${v}`,
    category: 'prop',
    team: false,
    budget: B(500, 3, 3, 6),
    description: 'Round hay bale, or a stack of square bales (farm maps)',
    build: (m) => farm.hayBale(m, v),
  })),
  {
    id: 'prop_scarecrow',
    category: 'prop',
    team: false,
    budget: B(500, 6, 6, 6),
    description: 'Scarecrow: landmark marker on farm maps',
    build: (m) => farm.scarecrow(m),
  },
  {
    id: 'prop_lantern_post',
    category: 'prop',
    team: false,
    budget: B(250, 4, 4, 6),
    description: 'Wooden lantern post along farmyard approaches',
    build: (m) => farm.lanternPost(m),
  },
  {
    id: 'prop_spire_crown',
    category: 'prop',
    team: false,
    budget: B(400, 3, 3, 20),
    description: "The Spire's crystal crown (centre landmark)",
    build: (m) => props.spireCrown(m),
  },
  ...[0, 1].map((v): AssetDef => ({
    id: `prop_cloud_${v}`,
    category: 'prop',
    team: false,
    budget: B(800, 1, 1, 160),
    description: 'Low-poly cloud puff (sky layer)',
    build: (m) => props.cloudPuff(m, v),
  })),
  {
    id: 'struct_generator',
    category: 'struct',
    team: true,
    budget: B(2500, 8, 7, 5),
    description: 'Generator: spinning core and rings',
    build: (m) => st.generator(m, 0, m.get('teamGlow', { team: 0, emissive: 0.6 })).root,
  },
  {
    id: 'struct_station',
    category: 'struct',
    team: true,
    budget: B(1500, 8, 7, 5),
    description: 'Inventory station: pad, console, hologram',
    build: (m) => st.station(m, 0, m.get('teamGlow', { team: 0, emissive: 0.6 }), holo()).root,
  },
  {
    id: 'struct_sensor',
    category: 'struct',
    team: true,
    budget: B(800, 6, 6, 6),
    description: 'Sensor mast with a rotating dish',
    build: (m) => st.sensor(m, 0, m.get('teamGlow', { team: 0, emissive: 0.6 })).root,
  },
  {
    id: 'struct_turret',
    category: 'struct',
    team: true,
    budget: B(1500, 8, 6, 4),
    description: 'Base turret: dome head, twin barrels',
    build: (m) => st.turret(m, 0, m.get('teamGlow', { team: 0, emissive: 0.6 })).root,
  },
  {
    id: 'struct_mini_turret',
    category: 'struct',
    team: true,
    budget: B(1500, 8, 6, 3),
    description: 'Deployable mini turret',
    build: (m) => st.turret(m, 0, m.get('teamGlow', { team: 0, emissive: 0.6 }), true).root,
  },
  {
    id: 'struct_motion_sensor',
    category: 'struct',
    team: true,
    budget: B(800, 6, 6, 2),
    description: 'Deployable motion sensor: tripod and pulsing eye',
    build: (m) => st.motionSensor(m, 0, m.get('teamGlow', { team: 0, emissive: 0.6 })).root,
  },
  {
    id: 'struct_beacon',
    category: 'struct',
    team: true,
    budget: B(400, 5, 5, 2),
    description: 'Inventory beacon (respawn point) with a hovering crystal',
    build: (m) => st.beacon(m, 0, m.get('teamGlow', { team: 0, emissive: 0.6 })).root,
  },
  {
    id: 'struct_remote_station',
    category: 'struct',
    team: true,
    budget: B(1200, 8, 7, 3),
    description: 'Deployable inventory station',
    build: (m) =>
      st.remoteStation(m, 0, m.get('teamGlow', { team: 0, emissive: 0.6 }), holo()).root,
  },
  {
    id: 'struct_force_field',
    category: 'struct',
    team: true,
    budget: B(900, 6, 6, 9),
    description: 'Force field wall: emitter posts and a team pane (8 x 4 m)',
    build: (m) => {
      // As in game: a normal-blended wall, so it shows over bright snow.
      const wall = holo();
      wall.blending = NormalBlending;
      wall.opacity = 0.35;
      return st.forceField(m, 0, m.get('teamGlow', { team: 0, emissive: 0.6 }), wall).root;
    },
  },
  {
    id: 'struct_jump_pad',
    category: 'struct',
    team: true,
    budget: B(800, 6, 6, 4),
    description: 'Jump pad with chevrons and a glowing ring',
    build: (m) => st.jumpPad(m, 0, m.get('teamGlow', { team: 0, emissive: 0.6 })).root,
  },
  {
    id: 'struct_launch_pad',
    category: 'struct',
    team: true,
    budget: B(1600, 7, 6, 8),
    description: 'Launch Pad: 7 m vehicle platform, chevrons, lamps, console',
    build: (m) => st.launchPad(m, 0, m.get('teamGlow', { team: 0, emissive: 0.6 })).root,
  },
  {
    id: 'struct_flag',
    category: 'struct',
    team: true,
    budget: B(1400, 8, 8, 4),
    description: 'The flag: a golden egg over a straw nest, team ribbon and gem',
    build: (m) => st.flag(m, 0).root,
  },
  ...(['Light', 'Medium', 'Heavy'] as const).map((a): AssetDef => ({
    id: `char_pilot_${a.toLowerCase()}`,
    category: 'char',
    team: true,
    budget: B(a === 'Heavy' ? 6500 : 6000, 7, 7, 3),
    description: `${a} pilot (skinned, 13 bones)`,
    build: (m) => pilot(m, 0, a).root,
  })),
  ...(
    [
      ['skimmer', 'Skimmer hover bike: open saddle, side pods, rear thruster', 3],
      ['swift', 'Swift light fighter: canopy, swept wings, twin engines', 5],
      ['ferry', 'Ferry transport: glass nose, side benches, ducted fans, belly gun', 7.5],
    ] as const
  ).map(([id, description, size], kind): AssetDef => ({
    id: `veh_${id}`,
    category: 'veh',
    team: true,
    budget: B(kind === 2 ? 4000 : 2500, kind === 2 ? 14 : 8, 7, size),
    description,
    build: (m) => VEHICLE_RECIPES[kind]!(m, 0, m.get('teamGlow', { team: 0, emissive: 0.6 })).root,
  })),
  ...WEAPON_MODEL_IDS.map((id): AssetDef => ({
    id: `weapon_${id}`,
    category: 'weapon',
    team: true,
    budget: B(1500, 5, 5, 1.6),
    description: 'First-person weapon model',
    build: (m) => weaponModel(m, id, 0),
  })),
];
