import type { EnemyArchetypeId } from './CombatStats';

export type StageCategory = 'main' | 'branch' | 'secret';

export interface WaveEnemySpawn {
  enemyId: EnemyArchetypeId;
  x: number;
  z: number;
  /** Delay in seconds after the wave starts before this enemy enters (for sequential reinforcements) */
  delaySec?: number;
}

export interface StageWaveDefinition {
  waveNumber: number;
  bannerKey?: string;
  spawns: readonly WaveEnemySpawn[];
}

export interface StageProgressContext {
  completedStageIds: readonly string[];
  unlockedSecretIds: readonly string[];
  bestStageRanks: Readonly<Record<string, 'victory' | 'mediocre'>>;
}

export interface StageDefinition {
  id: string;
  code: string;
  order: number;
  category: StageCategory;
  titleKey: string;
  descKey: string;
  /** Prerequisite stage IDs that must all be cleared before this stage appears */
  prerequisiteStageIds: readonly string[];
  /** Optional branch identifier for future branching story routes */
  branchTag?: string;
  /** Secret stages remain invisible until unlocked via secret condition / unlockedSecretIds */
  hiddenUntilUnlocked?: boolean;
  unlockCondition?: (ctx: StageProgressContext) => boolean;
  playerSpawn: { x: number; z: number };
  waves: readonly StageWaveDefinition[];
}

/**
 * Master Stage Registry:
 * - Supports main story stages, branching stages (category: 'branch'), and hidden/secret stages (category: 'secret').
 * - Stage Select UI displays unlocked stages sorted from NEWEST (highest order) to OLDEST (lowest order).
 */
export const STAGE_REGISTRY: readonly StageDefinition[] = [
  {
    id: 'stage-1',
    code: 'STAGE 1',
    order: 10,
    category: 'main',
    titleKey: 'ui:stages.stage1.title',
    descKey: 'ui:stages.stage1.desc',
    prerequisiteStageIds: [],
    playerSpawn: { x: 0, z: 5.5 },
    waves: [
      {
        // Wave 1: 1 Trinity Mob spawns across the street opposite Miyo at stage start
        waveNumber: 1,
        spawns: [{ enemyId: 'trinity_mob', x: 0, z: -19.5, delaySec: 0 }],
      },
      {
        // Wave 2: After Wave 1 dies, 2 Trinity Mobs reinforce sequentially at Wave 1's initial position
        waveNumber: 2,
        bannerKey: 'system:wave.stage1Wave2',
        spawns: [
          { enemyId: 'trinity_mob', x: 0, z: -19.5, delaySec: 0 },
          { enemyId: 'trinity_mob', x: 0, z: -19.5, delaySec: 1.7 },
        ],
      },
      {
        // Wave 3: After all Wave 2 enemies die, 3 Trinity Mobs spawn simultaneously at BOTH ends of the street (2 north + 1 south)
        waveNumber: 3,
        bannerKey: 'system:wave.stage1Wave3',
        spawns: [
          { enemyId: 'trinity_mob', x: -2.2, z: -35.5, delaySec: 0 },
          { enemyId: 'trinity_mob', x: 2.2, z: -36.5, delaySec: 0 },
          { enemyId: 'trinity_mob', x: 0, z: 16.5, delaySec: 0 },
        ],
      },
    ],
  },
  {
    id: 'stage-2',
    code: 'STAGE 2',
    order: 20,
    category: 'main',
    titleKey: 'ui:stages.stage2.title',
    descKey: 'ui:stages.stage2.desc',
    prerequisiteStageIds: ['stage-1'],
    playerSpawn: { x: 0, z: 5.5 },
    waves: [
      {
        waveNumber: 1,
        spawns: [{ enemyId: 'shiroko', x: 0.6, z: -19.5, delaySec: 0 }],
      },
    ],
  },
] as const;

export function getStageById(stageId: string): StageDefinition {
  return STAGE_REGISTRY.find((s) => s.id === stageId) ?? STAGE_REGISTRY[0];
}

export function isStageUnlocked(stage: StageDefinition, ctx: StageProgressContext): boolean {
  const completedSet = new Set(ctx.completedStageIds);
  for (const reqId of stage.prerequisiteStageIds) {
    if (!completedSet.has(reqId)) return false;
  }

  if (stage.hiddenUntilUnlocked || stage.category === 'secret') {
    const secretUnlocked = ctx.unlockedSecretIds.includes(stage.id);
    const condOk = stage.unlockCondition ? stage.unlockCondition(ctx) : false;
    return secretUnlocked || condOk;
  }

  if (stage.unlockCondition && !stage.unlockCondition(ctx)) {
    return false;
  }

  return true;
}

/**
 * Returns unlocked stages ordered from NEWEST (top) to OLDEST (bottom).
 */
export function getVisibleStagesNewestFirst(ctx: StageProgressContext): StageDefinition[] {
  return STAGE_REGISTRY.filter((stage) => isStageUnlocked(stage, ctx)).sort(
    (a, b) => b.order - a.order,
  );
}
