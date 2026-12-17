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
 * Broad enemy category used to enforce simultaneous field population caps:
 * - weak:  max 20 simultaneous
 * - elite: max 5 simultaneous
 * - boss:  max 1 simultaneous
 */
export type EnemyCategory = 'weak' | 'elite' | 'boss';

/**
 * 9-tier enemy strength classification:
 * - Weak1 (10), Weak2 (20), Weak3 (30)
 * - Elite1 (60), Elite2 (80), Elite3 (100)
 * - Boss1 (300), Boss2 (400), Boss3 (500)
 */
export type EnemyStrengthTier =
  | 'Weak1'
  | 'Weak2'
  | 'Weak3'
  | 'Elite1'
  | 'Elite2'
  | 'Elite3'
  | 'Boss1'
  | 'Boss2'
  | 'Boss3';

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

export interface EnemyTierProfile {
  tier: EnemyStrengthTier;
  category: EnemyCategory;
  archetypeId: EnemyArchetypeId;
  xpReward: number;
  scoreReward: number;
  visualScale: number;
  /** Optional ground rank ring color (hex) so Elite & Boss units stand out clearly */
  ringColorHex: number | null;
  stats: CombatantStats;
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

export const ENEMY_TIER_PROFILES: Record<EnemyStrengthTier, EnemyTierProfile> = {
  Weak1: {
    tier: 'Weak1',
    category: 'weak',
    archetypeId: 'trinity_mob',
    xpReward: 10,
    scoreReward: 10,
    visualScale: 1.0,
    ringColorHex: null,
    stats: { ...TRINITY_MOB_ENEMY_STATS, maxHp: 10, attack: 16 },
  },
  Weak2: {
    tier: 'Weak2',
    category: 'weak',
    archetypeId: 'trinity_mob',
    xpReward: 20,
    scoreReward: 20,
    visualScale: 1.04,
    ringColorHex: 0x7be0ff,
    stats: { ...TRINITY_MOB_ENEMY_STATS, maxHp: 15, attack: 18, evasion: 12, defense: 6 },
  },
  Weak3: {
    tier: 'Weak3',
    category: 'weak',
    archetypeId: 'trinity_mob',
    xpReward: 30,
    scoreReward: 30,
    visualScale: 1.08,
    ringColorHex: 0x67ffb8,
    stats: { ...TRINITY_MOB_ENEMY_STATS, maxHp: 20, attack: 20, evasion: 14, defense: 8, maxRange: 21 },
  },
  Elite1: {
    tier: 'Elite1',
    category: 'elite',
    archetypeId: 'trinity_mob',
    xpReward: 60,
    scoreReward: 60,
    visualScale: 1.15,
    ringColorHex: 0xffc845,
    stats: {
      maxHp: 40,
      attack: 22,
      critRate: 10,
      critDamage: 150,
      speed: 1.05,
      evasion: 16,
      defense: 12,
      maxAmmo: 30,
      maxRange: 21,
    },
  },
  Elite2: {
    tier: 'Elite2',
    category: 'elite',
    archetypeId: 'trinity_mob',
    xpReward: 80,
    scoreReward: 80,
    visualScale: 1.2,
    ringColorHex: 0xff8c42,
    stats: {
      maxHp: 60,
      attack: 24,
      critRate: 12,
      critDamage: 160,
      speed: 1.08,
      evasion: 20,
      defense: 15,
      maxAmmo: 30,
      maxRange: 22,
    },
  },
  Elite3: {
    tier: 'Elite3',
    category: 'elite',
    archetypeId: 'trinity_mob',
    xpReward: 100,
    scoreReward: 100,
    visualScale: 1.25,
    ringColorHex: 0xc86bff,
    stats: {
      maxHp: 80,
      attack: 26,
      critRate: 15,
      critDamage: 175,
      speed: 1.1,
      evasion: 22,
      defense: 18,
      maxAmmo: 30,
      maxRange: 23,
    },
  },
  Boss1: {
    tier: 'Boss1',
    category: 'boss',
    archetypeId: 'shiroko',
    xpReward: 300,
    scoreReward: 300,
    visualScale: 1.1,
    ringColorHex: 0xff3b6b,
    stats: { ...SHIROKO_ENEMY_STATS, maxHp: 100, attack: 20, evasion: 30, defense: 20, maxRange: 20 },
  },
  Boss2: {
    tier: 'Boss2',
    category: 'boss',
    archetypeId: 'shiroko',
    xpReward: 400,
    scoreReward: 400,
    visualScale: 1.18,
    ringColorHex: 0xff2244,
    stats: { ...SHIROKO_ENEMY_STATS, maxHp: 150, attack: 24, critRate: 22, critDamage: 200, evasion: 35, defense: 22, maxRange: 22 },
  },
  Boss3: {
    tier: 'Boss3',
    category: 'boss',
    archetypeId: 'shiroko',
    xpReward: 500,
    scoreReward: 500,
    visualScale: 1.26,
    ringColorHex: 0xff00aa,
    stats: { ...SHIROKO_ENEMY_STATS, maxHp: 200, attack: 28, critRate: 25, critDamage: 220, evasion: 38, defense: 25, maxRange: 24 },
  },
};

export const ENEMY_STATS_BY_ID: Record<EnemyArchetypeId, CombatantStats> = {
  trinity_mob: TRINITY_MOB_ENEMY_STATS,
  shiroko: SHIROKO_ENEMY_STATS,
};

/**
 * Simultaneous battlefield population caps (for mobile & web performance).
 */
export const MAX_CONCURRENT_ENEMIES: Record<EnemyCategory, number> = {
  weak: 20,
  elite: 5,
  boss: 1,
};

/** Skill points awarded every time Miyo levels up (+1 SP per level) */
export const LEVEL_UP_SKILL_POINTS = 1;

/**
 * Gentle stepped enemy scaling grouped every 5 player levels:
 * - First 5 levels (LV 0..4): 1.0x base settings (unchanged)
 * - Every 5 levels thereafter (LV 5..9 = 1.1x, LV 10..14 = 1.2x, LV 15..19 = 1.3x, ...)
 *   increases enemy HP (and matching EXP/Score) by +0.1x per 5-level bracket.
 */
export function resolveEnemyTierRuntime(
  tier: EnemyStrengthTier,
  playerLevel: number,
): { stats: CombatantStats; xpReward: number; scoreReward: number } {
  const base = ENEMY_TIER_PROFILES[tier];
  const fiveLevelBracket = Math.floor(Math.max(0, Math.floor(playerLevel)) / 5);
  if (fiveLevelBracket === 0) {
    return {
      stats: { ...base.stats },
      xpReward: base.xpReward,
      scoreReward: base.scoreReward,
    };
  }

  const bracketMultiplier = 1 + fiveLevelBracket * 0.1;
  return {
    stats: {
      ...base.stats,
      maxHp: Math.round(base.stats.maxHp * bracketMultiplier),
    },
    xpReward: Math.round(base.xpReward * bracketMultiplier),
    scoreReward: Math.round(base.scoreReward * bracketMultiplier),
  };
}

/**
 * EXP required to advance from `level` (starting at LV 0) to `level + 1`.
 * Clean multiples of 10 aligned with the 9-tier EXP table (10..500).
 */
export function getXpRequiredForLevel(level: number): number {
  const lv = Math.max(0, Math.floor(level));
  const raw = 30 + lv * 25 + Math.pow(lv, 1.7) * 18;
  return Math.max(30, Math.round(raw / 10) * 10);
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
