import type { EnemyArchetypeId } from './CombatStats';
import {
  MAP_ID_CROSSROAD_SHOPPING_DISTRICT,
  type MapId,
} from '../game/maps/MapRegistry';

export type SpawnDirection = 'north' | 'south' | 'east' | 'west' | 'around';

export interface SurvivorSpawnEntry {
  enemyId: EnemyArchetypeId;
  count: number;
  direction: SpawnDirection;
  /** Minimum / maximum distance from Miyo along nearby avenues/alleys */
  minDist: number;
  maxDist: number;
  /** Delay before the first unit of this entry appears */
  initialDelaySec: number;
  /** Stagger interval between units in this entry */
  staggerSec: number;
}

export interface SurvivorWaveDefinition {
  waveNumber: number;
  bannerKey?: string;
  entries: readonly SurvivorSpawnEntry[];
}

export interface SurvivorRunDefinition {
  id: string;
  mapId: MapId;
  playerSpawn: { x: number; z: number };
  waves: readonly SurvivorWaveDefinition[];
}

/**
 * Single Continuous Survivor Run on the 500x500 「十字商店街」 (Crossroad Shopping District).
 * Escalates smoothly from weak Trinity Mob patrols up to Shiroko boss encounters.
 */
export const CROSSROAD_SURVIVOR_RUN: SurvivorRunDefinition = {
  id: 'survivor-crossroad-district',
  mapId: MAP_ID_CROSSROAD_SHOPPING_DISTRICT,
  playerSpawn: { x: 0, z: 0 },
  waves: [
    {
      // Wave 1: Opening patrol approaching from North & East/West avenues
      waveNumber: 1,
      bannerKey: 'system:wave.survivorWave1',
      entries: [
        {
          enemyId: 'trinity_mob',
          count: 3,
          direction: 'north',
          minDist: 22,
          maxDist: 30,
          initialDelaySec: 0,
          staggerSec: 0.7,
        },
      ],
    },
    {
      // Wave 2: Multi-avenue encirclement
      waveNumber: 2,
      bannerKey: 'system:wave.survivorWave2',
      entries: [
        {
          enemyId: 'trinity_mob',
          count: 3,
          direction: 'east',
          minDist: 24,
          maxDist: 34,
          initialDelaySec: 0.8,
          staggerSec: 0.55,
        },
        {
          enemyId: 'trinity_mob',
          count: 2,
          direction: 'west',
          minDist: 24,
          maxDist: 34,
          initialDelaySec: 1.4,
          staggerSec: 0.65,
        },
      ],
    },
    {
      // Wave 3: First Boss Encounter (Shiroko + Trinity Mob escorts)
      waveNumber: 3,
      bannerKey: 'system:wave.survivorWaveBoss1',
      entries: [
        {
          enemyId: 'shiroko',
          count: 1,
          direction: 'north',
          minDist: 28,
          maxDist: 36,
          initialDelaySec: 0.8,
          staggerSec: 0,
        },
        {
          enemyId: 'trinity_mob',
          count: 6,
          direction: 'around',
          minDist: 25,
          maxDist: 38,
          initialDelaySec: 1.5,
          staggerSec: 0.5,
        },
      ],
    },
    {
      // Wave 4: Heavy four-direction shopping district siege
      waveNumber: 4,
      bannerKey: 'system:wave.survivorWave4',
      entries: [
        {
          enemyId: 'trinity_mob',
          count: 8,
          direction: 'around',
          minDist: 24,
          maxDist: 38,
          initialDelaySec: 0.8,
          staggerSec: 0.45,
        },
      ],
    },
    {
      // Wave 5: Final Climax (Twin Shiroko bosses + 10 Trinity Mobs)
      waveNumber: 5,
      bannerKey: 'system:wave.survivorWaveFinal',
      entries: [
        {
          enemyId: 'shiroko',
          count: 2,
          direction: 'around',
          minDist: 28,
          maxDist: 38,
          initialDelaySec: 0.9,
          staggerSec: 1.8,
        },
        {
          enemyId: 'trinity_mob',
          count: 10,
          direction: 'around',
          minDist: 24,
          maxDist: 40,
          initialDelaySec: 1.2,
          staggerSec: 0.4,
        },
      ],
    },
  ],
};
