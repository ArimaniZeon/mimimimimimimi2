export type UpgradeStatKey =
  | 'hp'
  | 'attack'
  | 'critRate'
  | 'critDamage'
  | 'speed'
  | 'evasion'
  | 'defense'
  | 'maxAmmo'
  | 'maxRange';

export type MiyoUpgradeLevels = Record<UpgradeStatKey, number>;

export type EnemyArchetypeId = 'trinity_mob' | 'shiroko';

/**
 * Extensible enemy strength tier definition.
 * Weak enemies yield low EXP; elite/boss enemies yield significantly higher EXP.
 */
export type EnemyTier = 'weak' | 'elite' | 'boss';

export interface EnemyProfile {
  id: EnemyArchetypeId;
  tier: EnemyTier;
  xpReward: number;
  stats: CombatantStats;
}

export interface CombatantStats {
  maxHp: number;
  attack: number;
  critRate: number; // percentage 0..100
  critDamage: number; // percentage (e.g. 200..500 -> 2.0x..5.0x; <100 e.g. 50 -> +50% = 1.5x)
  speed: number; // multiplier e.g. 1.0..3.0
  evasion: number; // percentage 0..100
  defense: number; // percentage 0..100 (chance to halve incoming damage)
  maxAmmo: number;
  maxRange: number; // world units
}

export interface UpgradeStatSpec {
  key: UpgradeStatKey;
  base: number;
  step: number;
  max: number;
  maxLevel: number;
  unit: '' | '%' | 'x' | 'u';
}

export const MIYO_UPGRADE_SPECS: readonly UpgradeStatSpec[] = [
  { key: 'hp', base: 100, step: 50, max: 500, maxLevel: 8, unit: '' },
  { key: 'attack', base: 10, step: 10, max: 100, maxLevel: 9, unit: '' },
  { key: 'critRate', base: 5, step: 5, max: 100, maxLevel: 19, unit: '%' },
  { key: 'critDamage', base: 200, step: 10, max: 500, maxLevel: 30, unit: '%' },
  { key: 'speed', base: 1.0, step: 0.2, max: 3.0, maxLevel: 10, unit: 'x' },
  { key: 'evasion', base: 20, step: 5, max: 50, maxLevel: 6, unit: '%' },
  { key: 'defense', base: 10, step: 5, max: 50, maxLevel: 8, unit: '%' },
  { key: 'maxAmmo', base: 5, step: 1, max: 9, maxLevel: 4, unit: '' },
  { key: 'maxRange', base: 30, step: 5, max: 70, maxLevel: 8, unit: 'u' },
] as const;

export const UPGRADE_SPEC_BY_KEY: Record<UpgradeStatKey, UpgradeStatSpec> = MIYO_UPGRADE_SPECS.reduce(
  (acc, spec) => {
    acc[spec.key] = spec;
    return acc;
  },
  {} as Record<UpgradeStatKey, UpgradeStatSpec>,
);

export const TRINITY_MOB_ENEMY_STATS: CombatantStats = {
  maxHp: 10,
  attack: 20,
  critRate: 5,
  critDamage: 50,
  speed: 1.0,
  evasion: 10,
  defense: 5,
  maxAmmo: 30,
  maxRange: 20,
};

export const SHIROKO_ENEMY_STATS: CombatantStats = {
  maxHp: 100,
  attack: 20,
  critRate: 20,
  critDamage: 200,
  speed: 1.0,
  evasion: 40,
  defense: 20,
  maxAmmo: 30,
  maxRange: 20,
};

export const ENEMY_PROFILES_BY_ID: Record<EnemyArchetypeId, EnemyProfile> = {
  trinity_mob: {
    id: 'trinity_mob',
    tier: 'weak',
    xpReward: 20,
    stats: TRINITY_MOB_ENEMY_STATS,
  },
  shiroko: {
    id: 'shiroko',
    tier: 'boss',
    xpReward: 120,
    stats: SHIROKO_ENEMY_STATS,
  },
};

export const ENEMY_STATS_BY_ID: Record<EnemyArchetypeId, CombatantStats> = {
  trinity_mob: TRINITY_MOB_ENEMY_STATS,
  shiroko: SHIROKO_ENEMY_STATS,
};

/** Skill points awarded every time Miyo levels up */
export const LEVEL_UP_SKILL_POINTS = 5;

/**
 * EXP required to advance from `level` to `level + 1`.
 * Brisk Survivor curve so early weak kills quickly trigger the first level-up,
 * while stronger bosses grant huge EXP surges.
 */
export function getXpRequiredForLevel(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  return Math.round(40 + (lv - 1) * 30 + Math.pow(lv - 1, 1.35) * 10);
}

export function createDefaultUpgradeLevels(): MiyoUpgradeLevels {
  return {
    hp: 0,
    attack: 0,
    critRate: 0,
    critDamage: 0,
    speed: 0,
    evasion: 0,
    defense: 0,
    maxAmmo: 0,
    maxRange: 0,
  };
}

export function sanitizeUpgradeLevels(raw?: Partial<Record<string, unknown>> | null): MiyoUpgradeLevels {
  const clean = createDefaultUpgradeLevels();
  if (!raw || typeof raw !== 'object') return clean;

  for (const spec of MIYO_UPGRADE_SPECS) {
    const val = raw[spec.key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      clean[spec.key] = Math.max(0, Math.min(spec.maxLevel, Math.floor(val)));
    }
  }
  return clean;
}

export function computeStatValue(spec: UpgradeStatSpec, level: number): number {
  const clampedLevel = Math.max(0, Math.min(spec.maxLevel, Math.floor(level)));
  const raw = spec.base + spec.step * clampedLevel;
  const rounded = Math.round(raw * 1000) / 1000;
  return Math.min(spec.max, rounded);
}

export function computeMiyoStats(levels: MiyoUpgradeLevels): CombatantStats {
  return {
    maxHp: computeStatValue(UPGRADE_SPEC_BY_KEY.hp, levels.hp),
    attack: computeStatValue(UPGRADE_SPEC_BY_KEY.attack, levels.attack),
    critRate: computeStatValue(UPGRADE_SPEC_BY_KEY.critRate, levels.critRate),
    critDamage: computeStatValue(UPGRADE_SPEC_BY_KEY.critDamage, levels.critDamage),
    speed: computeStatValue(UPGRADE_SPEC_BY_KEY.speed, levels.speed),
    evasion: computeStatValue(UPGRADE_SPEC_BY_KEY.evasion, levels.evasion),
    defense: computeStatValue(UPGRADE_SPEC_BY_KEY.defense, levels.defense),
    maxAmmo: computeStatValue(UPGRADE_SPEC_BY_KEY.maxAmmo, levels.maxAmmo),
    maxRange: computeStatValue(UPGRADE_SPEC_BY_KEY.maxRange, levels.maxRange),
  };
}

export function formatStatValue(spec: UpgradeStatSpec, value: number, unitLabel?: string): string {
  switch (spec.unit) {
    case '%':
      return `${Math.round(value)}%`;
    case 'x':
      return `${value.toFixed(1)}x`;
    case 'u':
      return unitLabel ? `${Math.round(value)} ${unitLabel}` : `${Math.round(value)}`;
    default:
      return `${Math.round(value)}`;
  }
}

export interface HitResolution {
  evaded: boolean;
  crit: boolean;
  guarded: boolean;
  damage: number;
}

export function resolveHitDamage(attacker: CombatantStats, defender: CombatantStats): HitResolution {
  // 1. Evasion roll: completely avoids bullet damage
  if (Math.random() * 100 < defender.evasion) {
    return { evaded: true, crit: false, guarded: false, damage: 0 };
  }

  // 2. Critical hit roll (values >= 100 act as total multiplier e.g. 200% = 2.0x; < 100 e.g. 50% = +50% = 1.5x)
  const crit = Math.random() * 100 < attacker.critRate;
  const critMultiplier = attacker.critDamage >= 100 ? attacker.critDamage / 100 : 1 + attacker.critDamage / 100;
  let damage = attacker.attack * (crit ? critMultiplier : 1);

  // 3. Defense roll: halves incoming damage
  const guarded = Math.random() * 100 < defender.defense;
  if (guarded) {
    damage *= 0.5;
  }

  return {
    evaded: false,
    crit,
    guarded,
    damage: Math.max(1, Math.round(damage)),
  };
}
