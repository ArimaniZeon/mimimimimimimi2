import type { EnemyStrengthTier } from './CombatStats';
import {
  MAP_ID_CROSSROAD_SHOPPING_DISTRICT,
  type MapId,
} from '../game/maps/MapRegistry';

export type SpawnDirection = 'north' | 'south' | 'east' | 'west' | 'around';

export interface EndlessLevelSpawnRule {
  /** Minimum player level for this rule (LV0, LV1, LV2, ...) */
  minLevel: number;
  /** Repeating Weak spawn pattern matching the exact ratio rules (e.g., 2 W1 -> 1 W2, 4 W1 + 2 W2 -> 1 W3) */
  weakCycle: readonly EnemyStrengthTier[];
  /** Repeating Elite spawn pattern (empty before LV3) */
  eliteCycle: readonly EnemyStrengthTier[];
  /** Boss tier eligible to appear (null before Boss levels) */
  bossTier: EnemyStrengthTier | null;
  /** Seconds between Weak spawns */
  weakIntervalSec: number;
  /** Seconds between Elite spawns (0 = disabled) */
  eliteIntervalSec: number;
  /** Seconds after previous Boss death / level entry before next Boss enters (0 = disabled) */
  bossIntervalSec: number;
  /** Desired active Weak count kept on field (capped globally at 20) */
  targetWeakCount: number;
  /** Desired active Elite count kept on field (capped globally at 5) */
  targetEliteCount: number;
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
 * Endless Level-Driven Spawn Rules (No Waves, Unbounded Difficulty Scaling):
 * - LV0: Weak1 only
 * - LV1: Every 2 Weak1 brings 1 Weak2
 * - LV2: Every 4 Weak1 + 2 Weak2 brings 1 Weak3
 * - LV3: Adds Elite1 alongside Weak1/Weak2/Weak3
 * - LV4: Adds Elite2
 * - LV5: Adds Elite3 + Boss1
 * - LV6: Escalates to Boss2 + heavier Weak2/Weak3/Elite pressure
 * - LV7: Escalates to Elite2/Elite3 + Boss2
 * - LV8+: Full Weak1..3 + Elite1..3 + Boss3, plus continuous HP/EXP & cadence scaling!
 */
const LEVEL_RULES: readonly EndlessLevelSpawnRule[] = [
  {
    minLevel: 0,
    weakCycle: ['Weak1'],
    eliteCycle: [],
    bossTier: null,
    weakIntervalSec: 2.2,
    eliteIntervalSec: 0,
    bossIntervalSec: 0,
    targetWeakCount: 6,
    targetEliteCount: 0,
  },
  {
    minLevel: 1,
    // Every 2 Weak1 brings 1 Weak2
    weakCycle: ['Weak1', 'Weak1', 'Weak2'],
    eliteCycle: [],
    bossTier: null,
    weakIntervalSec: 1.9,
    eliteIntervalSec: 0,
    bossIntervalSec: 0,
    targetWeakCount: 8,
    targetEliteCount: 0,
  },
  {
    minLevel: 2,
    // Every 4 Weak1 + 2 Weak2 brings 1 Weak3
    weakCycle: ['Weak1', 'Weak1', 'Weak2', 'Weak1', 'Weak1', 'Weak2', 'Weak3'],
    eliteCycle: [],
    bossTier: null,
    weakIntervalSec: 1.65,
    eliteIntervalSec: 0,
    bossIntervalSec: 0,
    targetWeakCount: 10,
    targetEliteCount: 0,
  },
  {
    minLevel: 3,
    // Weak1 + Weak2 + Weak3 + Elite1
    weakCycle: ['Weak1', 'Weak1', 'Weak2', 'Weak1', 'Weak1', 'Weak2', 'Weak3'],
    eliteCycle: ['Elite1'],
    bossTier: null,
    weakIntervalSec: 1.45,
    eliteIntervalSec: 9.0,
    bossIntervalSec: 0,
    targetWeakCount: 12,
    targetEliteCount: 2,
  },
  {
    minLevel: 4,
    // Weak1..3 + Elite1 & Elite2
    weakCycle: ['Weak1', 'Weak2', 'Weak1', 'Weak2', 'Weak3', 'Weak2', 'Weak3'],
    eliteCycle: ['Elite1', 'Elite1', 'Elite2'],
    bossTier: null,
    weakIntervalSec: 1.3,
    eliteIntervalSec: 7.5,
    bossIntervalSec: 0,
    targetWeakCount: 14,
    targetEliteCount: 3,
  },
  {
    minLevel: 5,
    // Weak1..3 + Elite1..3 + Boss1
    weakCycle: ['Weak1', 'Weak2', 'Weak2', 'Weak3', 'Weak2', 'Weak3'],
    eliteCycle: ['Elite1', 'Elite2', 'Elite1', 'Elite2', 'Elite3'],
    bossTier: 'Boss1',
    weakIntervalSec: 1.15,
    eliteIntervalSec: 6.5,
    bossIntervalSec: 14.0,
    targetWeakCount: 16,
    targetEliteCount: 3,
  },
  {
    minLevel: 6,
    // Heavier Weak2/Weak3 + Elite1..3 + Boss2
    weakCycle: ['Weak2', 'Weak2', 'Weak3', 'Weak1', 'Weak2', 'Weak3'],
    eliteCycle: ['Elite1', 'Elite2', 'Elite2', 'Elite3'],
    bossTier: 'Boss2',
    weakIntervalSec: 1.0,
    eliteIntervalSec: 5.5,
    bossIntervalSec: 13.0,
    targetWeakCount: 18,
    targetEliteCount: 4,
  },
  {
    minLevel: 7,
    // Intense Weak2/Weak3 + Elite2/Elite3 + Boss2
    weakCycle: ['Weak2', 'Weak3', 'Weak2', 'Weak3', 'Weak3'],
    eliteCycle: ['Elite2', 'Elite2', 'Elite3'],
    bossTier: 'Boss2',
    weakIntervalSec: 0.9,
    eliteIntervalSec: 4.8,
    bossIntervalSec: 12.0,
    targetWeakCount: 19,
    targetEliteCount: 5,
  },
  {
    minLevel: 8,
    // Max tier mix: Weak2/Weak3 + Elite2/Elite3 + Boss3 (scales endlessly above LV8)
    weakCycle: ['Weak2', 'Weak3', 'Weak3', 'Weak2', 'Weak3'],
    eliteCycle: ['Elite2', 'Elite3', 'Elite3'],
    bossTier: 'Boss3',
    weakIntervalSec: 0.8,
    eliteIntervalSec: 4.2,
    bossIntervalSec: 11.0,
    targetWeakCount: 20,
    targetEliteCount: 5,
  },
];

export function getEndlessSpawnRuleForLevel(playerLevel: number): EndlessLevelSpawnRule {
  const lv = Math.max(0, Math.floor(playerLevel));
  let chosen = LEVEL_RULES[0];
  for (const rule of LEVEL_RULES) {
    if (lv >= rule.minLevel) {
      chosen = rule;
    }
  }
  if (lv <= 8) return chosen;

  const extra = lv - 8;
  return {
    ...chosen,
    weakIntervalSec: Math.max(0.45, chosen.weakIntervalSec - extra * 0.04),
    eliteIntervalSec: Math.max(2.5, chosen.eliteIntervalSec - extra * 0.18),
    bossIntervalSec: Math.max(7.0, chosen.bossIntervalSec - extra * 0.4),
  };
}
