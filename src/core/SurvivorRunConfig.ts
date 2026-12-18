import {
  MAP_ID_CROSSROAD_SHOPPING_DISTRICT,
  type MapId,
} from '../game/maps/MapRegistry';

export type SpawnDirection = 'north' | 'south' | 'east' | 'west' | 'around';

export interface CascadeSpawnConfig {
  /** Seconds between each random Weak1 spawn */
  weak1IntervalSec: number;
  /** Cumulative Weak1 spawns needed to trigger 1 random Weak2 */
  weak1PerWeak2: number;
  /** Cumulative Weak2 spawns needed to trigger 1 random Weak3 */
  weak2PerWeak3: number;
  /** Cumulative Weak3 spawns needed to trigger 1 random Elite (pooled across Elite1..Elite3) */
  weak3PerElite: number;
  /** Cumulative Elite spawns needed to trigger 1 random Boss (pooled across Boss1..Boss3) */
  elitePerBoss: number;
}

export interface SurvivorRunDefinition {
  id: string;
  mapId: MapId;
  playerSpawn: { x: number; z: number };
}

export const CROSSROAD_SURVIVOR_RUN: SurvivorRunDefinition = {
  id: 'survivor-crossroad-district',
  mapId: MAP_ID_CROSSROAD_SHOPPING_DISTRICT,
  playerSpawn: { x: 0, z: 0 },
};

/**
 * Cascade Endless Enemy Spawning Rules:
 * - Weak1: 1 random Weak1 spawns every 5.0s
 * - Every 4 Weak1 spawned -> +1 random Weak2
 * - Every 4 Weak2 spawned -> +1 random Weak3
 * - Every 4 Weak3 spawned -> +1 random Elite (across Elite1..Elite3, excluding active Student)
 * - Every 4 Elite spawned -> +1 random Boss (across Boss1..Boss3, excluding active Student)
 */
export const CASCADE_SPAWN_CONFIG: CascadeSpawnConfig = {
  weak1IntervalSec: 5.0,
  weak1PerWeak2: 4,
  weak2PerWeak3: 4,
  weak3PerElite: 4,
  elitePerBoss: 4,
};
