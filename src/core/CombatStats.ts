import { getActiveStudent, type EnemyRosterEntry, type StatSection } from './CharacterRoster';

export type UpgradeStatKey =
  | 'hp'
  | 'attack'
  | 'critRate'
  | 'critDamage'
  | 'speed'
  | 'evasion'
  | 'defense'
  | 'maxAmmo'
  | 'maxRange'
  | 'shotsPerAttack';

export type MiyoUpgradeLevels = Record<UpgradeStatKey, number>;

export type EnemyCategory = 'weak' | 'elite' | 'boss';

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
  critDamage: number; // bonus percentage added on crit: total = attack + attack * (critDamage / 100)
  speed: number; // multiplier e.g. 1.0..3.0
  evasion: number; // percentage 0..100
  defense: number; // percentage 0..100 (chance to halve incoming damage)
  maxAmmo: number;
  maxRange: number; // world units
  shotsPerAttack: number; // bullets fired per Normal_Attack_Ing before Normal_Attack_End
}

export interface UpgradeStatSpec {
  key: UpgradeStatKey;
  section: StatSection;
  base: number;
  step: number;
  max: number;
  maxLevel: number;
  unit: '' | '%' | 'x' | 'u' | 'shots';
  upgradeable: boolean;
}

/**
 * Fallback specs matching `BlueArchiveModels/Characters.md` for Sakurai Miyo
 * (live values are loaded directly from `CHARACTER_ROSTER` via `getStudentUpgradeSpecs`).
 */
const DEFAULT_MIYO_SPECS: readonly UpgradeStatSpec[] = [
  { key: 'hp', section: 'character', base: 100, step: 50, max: 500, maxLevel: 8, unit: '', upgradeable: true },
  { key: 'attack', section: 'character', base: 10, step: 10, max: 100, maxLevel: 9, unit: '', upgradeable: true },
  { key: 'critRate', section: 'character', base: 10, step: 10, max: 100, maxLevel: 9, unit: '%', upgradeable: true },
  { key: 'critDamage', section: 'character', base: 100, step: 50, max: 500, maxLevel: 8, unit: '%', upgradeable: true },
  { key: 'speed', section: 'character', base: 1.0, step: 0.2, max: 3.0, maxLevel: 10, unit: 'x', upgradeable: true },
  { key: 'evasion', section: 'character', base: 10, step: 5, max: 50, maxLevel: 8, unit: '%', upgradeable: true },
  { key: 'defense', section: 'character', base: 10, step: 5, max: 50, maxLevel: 8, unit: '%', upgradeable: true },
  { key: 'maxAmmo', section: 'weapon', base: 5, step: 1, max: 9, maxLevel: 4, unit: '', upgradeable: true },
  { key: 'maxRange', section: 'weapon', base: 30, step: 5, max: 70, maxLevel: 8, unit: 'u', upgradeable: true },
  { key: 'shotsPerAttack', section: 'weapon', base: 1, step: 0, max: 1, maxLevel: 0, unit: 'shots', upgradeable: false },
] as const;

export function getStudentUpgradeSpecs(studentId = 'miyo'): readonly UpgradeStatSpec[] {
  const student = getActiveStudent(studentId);
  return student && student.upgradeSpecs.length > 0 ? student.upgradeSpecs : DEFAULT_MIYO_SPECS;
}

export const MIYO_UPGRADE_SPECS: readonly UpgradeStatSpec[] = getStudentUpgradeSpecs('miyo');

export const UPGRADE_SPEC_BY_KEY: Record<UpgradeStatKey, UpgradeStatSpec> = MIYO_UPGRADE_SPECS.reduce(
  (acc, spec) => {
    acc[spec.key] = spec;
    return acc;
  },
  {} as Record<UpgradeStatKey, UpgradeStatSpec>,
);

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
 * - First 5 levels (LV 0..4): 1.0x base settings from Characters.md
 * - Every 5 levels thereafter (LV 5..9 = 1.1x, LV 10..14 = 1.2x, LV 15..19 = 1.3x, ...)
 *   increases enemy HP (and matching EXP/Score) by +0.1x per 5-level bracket.
 */
export function resolveEnemyRosterRuntime(
  entry: EnemyRosterEntry,
  playerLevel: number,
): { stats: CombatantStats; xpReward: number; scoreReward: number } {
  const fiveLevelBracket = Math.floor(Math.max(0, Math.floor(playerLevel)) / 5);
  if (fiveLevelBracket === 0) {
    return {
      stats: { ...entry.stats },
      xpReward: entry.xpReward,
      scoreReward: entry.scoreReward,
    };
  }

  const bracketMultiplier = 1 + fiveLevelBracket * 0.1;
  return {
    stats: {
      ...entry.stats,
      maxHp: Math.round(entry.stats.maxHp * bracketMultiplier),
    },
    xpReward: Math.round(entry.xpReward * bracketMultiplier),
    scoreReward: Math.round(entry.scoreReward * bracketMultiplier),
  };
}

/**
 * EXP required to advance from `level` (starting at LV 0) to `level + 1`.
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
    shotsPerAttack: 0,
  };
}

export function sanitizeUpgradeLevels(
  raw?: Partial<Record<string, unknown>> | null,
  specs: readonly UpgradeStatSpec[] = MIYO_UPGRADE_SPECS,
): MiyoUpgradeLevels {
  const clean = createDefaultUpgradeLevels();
  if (!raw || typeof raw !== 'object') return clean;

  for (const spec of specs) {
    const val = raw[spec.key];
    if (spec.upgradeable && typeof val === 'number' && Number.isFinite(val)) {
      clean[spec.key] = Math.max(0, Math.min(spec.maxLevel, Math.floor(val)));
    } else {
      clean[spec.key] = 0;
    }
  }
  return clean;
}

export function computeStatValue(spec: UpgradeStatSpec, level: number): number {
  if (!spec.upgradeable || spec.step <= 0) {
    return spec.base;
  }
  const clampedLevel = Math.max(0, Math.min(spec.maxLevel, Math.floor(level)));
  const raw = spec.base + spec.step * clampedLevel;
  const rounded = Math.round(raw * 1000) / 1000;
  return Math.min(spec.max, rounded);
}

export function computeStudentStats(
  levels: MiyoUpgradeLevels,
  specs: readonly UpgradeStatSpec[] = MIYO_UPGRADE_SPECS,
): CombatantStats {
  const byKey = {} as Record<UpgradeStatKey, UpgradeStatSpec>;
  for (const s of specs) {
    byKey[s.key] = s;
  }
  const val = (key: UpgradeStatKey, fallback: number) =>
    byKey[key] ? computeStatValue(byKey[key], levels[key] ?? 0) : fallback;

  return {
    maxHp: val('hp', 100),
    attack: val('attack', 10),
    critRate: val('critRate', 10),
    critDamage: val('critDamage', 100),
    speed: val('speed', 1.0),
    evasion: val('evasion', 10),
    defense: val('defense', 10),
    maxAmmo: val('maxAmmo', 5),
    maxRange: val('maxRange', 30),
    shotsPerAttack: Math.max(1, Math.round(val('shotsPerAttack', 1))),
  };
}

export function computeMiyoStats(levels: MiyoUpgradeLevels): CombatantStats {
  return computeStudentStats(levels, MIYO_UPGRADE_SPECS);
}

export function formatStatValue(
  spec: UpgradeStatSpec,
  value: number,
  labels?: { distanceUnit?: string; shotsUnit?: string },
): string {
  switch (spec.unit) {
    case '%':
      return `${Math.round(value)}%`;
    case 'x':
      return `${value.toFixed(1)}x`;
    case 'u':
      return labels?.distanceUnit ? `${Math.round(value)} ${labels.distanceUnit}` : `${Math.round(value)}`;
    case 'shots':
      return labels?.shotsUnit ? `${Math.round(value)} ${labels.shotsUnit}` : `${Math.round(value)}`;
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

/**
 * Exact combat damage resolution:
 * 1. Evasion roll: avoids incoming bullet completely
 * 2. Crit roll: total damage = baseAttack + baseAttack * (critDamage / 100)
 * 3. Defense roll: halves incoming damage
 */
export function resolveHitDamage(attacker: CombatantStats, defender: CombatantStats): HitResolution {
  if (Math.random() * 100 < defender.evasion) {
    return { evaded: true, crit: false, guarded: false, damage: 0 };
  }

  const crit = Math.random() * 100 < attacker.critRate;
  let damage = crit ? attacker.attack + attacker.attack * (attacker.critDamage / 100) : attacker.attack;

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
