import charactersMdRaw from '../../BlueArchiveModels/Characters.md?raw';
import type {
  CombatantStats,
  EnemyCategory,
  EnemyStrengthTier,
  UpgradeStatKey,
  UpgradeStatSpec,
} from './CombatStats';

export type StatSection = 'character' | 'weapon';

export interface LocalizedNames {
  en: string;
  'zh-TW': string;
  'zh-CN': string;
  ja: string;
  ko: string;
}

export interface StudentDefinition {
  id: string;
  canonicalName: string;
  names: LocalizedNames;
  modelFile: string;
  modelPath: string;
  upgradeSpecs: readonly UpgradeStatSpec[];
}

export interface EnemyRosterEntry {
  id: string;
  canonicalName: string;
  names: LocalizedNames;
  tier: EnemyStrengthTier;
  category: EnemyCategory;
  modelFile: string;
  modelPath: string;
  stats: CombatantStats;
  /** Optional single-clip combined attack animation (e.g. Hoshino Terror's Normal_Attack_Start_Ing_End) */
  combinedAttackClip: string | null;
  /** Exact clip-local fire timestamps (in seconds) during combinedAttackClip */
  combinedAttackFireTimes: readonly number[];
  xpReward: number;
  scoreReward: number;
  visualScale: number;
  ringColorHex: number | null;
}

export interface ParsedCharacterRoster {
  students: readonly StudentDefinition[];
  enemiesByTier: Readonly<Record<EnemyStrengthTier, readonly EnemyRosterEntry[]>>;
  allModelEntries: readonly { id: string; modelPath: string }[];
}

const TIER_REWARDS: Record<
  EnemyStrengthTier,
  { category: EnemyCategory; reward: number; visualScale: number; ringColorHex: number | null }
> = {
  Weak1: { category: 'weak', reward: 10, visualScale: 1.0, ringColorHex: null },
  Weak2: { category: 'weak', reward: 20, visualScale: 1.04, ringColorHex: 0x7be0ff },
  Weak3: { category: 'weak', reward: 30, visualScale: 1.08, ringColorHex: 0x67ffb8 },
  Elite1: { category: 'elite', reward: 60, visualScale: 1.15, ringColorHex: 0xffc845 },
  Elite2: { category: 'elite', reward: 80, visualScale: 1.2, ringColorHex: 0xff8c42 },
  Elite3: { category: 'elite', reward: 100, visualScale: 1.25, ringColorHex: 0xc86bff },
  Boss1: { category: 'boss', reward: 300, visualScale: 1.12, ringColorHex: 0xff3b6b },
  Boss2: { category: 'boss', reward: 400, visualScale: 1.18, ringColorHex: 0xff2244 },
  Boss3: { category: 'boss', reward: 500, visualScale: 1.26, ringColorHex: 0xff00aa },
};

const KNOWN_ENEMY_TIERS = new Set<string>(Object.keys(TIER_REWARDS));

export function normalizeCanonicalName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function slugifyModelId(modelFile: string): string {
  const stem = modelFile.replace(/\.glb$/i, '').trim();
  const normalized = stem.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return normalized || 'unknown';
}

function resolvePublicModelPath(modelFile: string): string {
  const clean = modelFile.trim();
  // Match public/assets/models/characters naming (spaces -> underscores, e.g. "Trinity Mob.glb" -> "Trinity_Mob.glb")
  const normalizedFilename = clean.replace(/\s+/g, '_');
  return `./assets/models/characters/${normalizedFilename}`;
}

function parseNumeric(token: string, fallback = 0): number {
  const m = token.match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : fallback;
}

function mapChineseStatLabel(label: string): { key: UpgradeStatKey; unit: '' | '%' | 'x' | 'u' | 'shots'; section: StatSection } | null {
  const clean = label.trim();
  if (/^生命值/.test(clean)) return { key: 'hp', unit: '', section: 'character' };
  if (/^攻擊力|^攻击力/.test(clean)) return { key: 'attack', unit: '', section: 'character' };
  if (/^暴[撃擊击]率/.test(clean)) return { key: 'critRate', unit: '%', section: 'character' };
  if (/^暴[撃擊击]傷害|^暴[撃擊击]伤害/.test(clean)) return { key: 'critDamage', unit: '%', section: 'character' };
  if (/^速度/.test(clean)) return { key: 'speed', unit: 'x', section: 'character' };
  if (/^閃避率|^闪避率/.test(clean)) return { key: 'evasion', unit: '%', section: 'character' };
  if (/^防禦[率度]|^防御[率度]/.test(clean)) return { key: 'defense', unit: '%', section: 'character' };
  if (/^最大裝彈數|^最大装弹数/.test(clean)) return { key: 'maxAmmo', unit: '', section: 'weapon' };
  if (/^最遠射程|^最远射程/.test(clean)) return { key: 'maxRange', unit: 'u', section: 'weapon' };
  if (/^每發射擊彈數|^每发射击弹数/.test(clean)) return { key: 'shotsPerAttack', unit: 'shots', section: 'weapon' };
  return null;
}

function parseUpgradeSpecTriple(
  key: UpgradeStatKey,
  section: StatSection,
  unit: '' | '%' | 'x' | 'u' | 'shots',
  rawValue: string,
): UpgradeStatSpec {
  const parts = rawValue.split('/').map((s) => s.trim());
  const base = parseNumeric(parts[0] ?? '0', 0);
  const max = parts.length >= 2 ? parseNumeric(parts[1], base) : base;
  const stepToken = parts[2] ?? '-';
  const isLocked = stepToken === '-' || stepToken === '' || stepToken === '0';
  const step = isLocked ? 0 : parseNumeric(stepToken, 0);
  const upgradeable = !isLocked && step > 0 && max > base;
  const maxLevel = upgradeable ? Math.max(0, Math.round((max - base) / step)) : 0;

  return {
    key,
    section,
    base,
    step,
    max,
    maxLevel,
    unit,
    upgradeable,
  };
}

interface RawCharacterBlock {
  sectionName: string;
  enName: string;
  zhName: string;
  jaName: string;
  koName: string;
  modelFile: string;
  combinedAttackClip: string | null;
  combinedAttackFireTimes: number[];
  rawStats: Map<UpgradeStatKey, { section: StatSection; unit: '' | '%' | 'x' | 'u' | 'shots'; rawValue: string }>;
}

function parseCharactersMarkdown(md: string): ParsedCharacterRoster {
  const lines = md.split(/\r?\n/);
  let currentTopSection = '';
  let currentSubSection: StatSection | 'ignore' = 'character';
  let currentBlock: RawCharacterBlock | null = null;
  const blocks: RawCharacterBlock[] = [];

  const flushBlock = () => {
    if (currentBlock && currentBlock.enName) {
      blocks.push(currentBlock);
    }
    currentBlock = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('<!--')) continue;

    // # Top Section # (Student, Weak1..3, Elite1..3, Boss1..3)
    const h1 = line.match(/^#\s+([^#]+?)\s*#*$/);
    if (h1 && !line.startsWith('##')) {
      flushBlock();
      currentTopSection = h1[1].trim();
      continue;
    }

    // ## Character Name ##
    const h2 = line.match(/^##\s+([^#]+?)\s*#*$/);
    if (h2 && !line.startsWith('###')) {
      flushBlock();
      currentSubSection = 'character';
      currentBlock = {
        sectionName: currentTopSection,
        enName: h2[1].trim(),
        zhName: h2[1].trim(),
        jaName: h2[1].trim(),
        koName: h2[1].trim(),
        modelFile: '',
        combinedAttackClip: null,
        combinedAttackFireTimes: [],
        rawStats: new Map(),
      };
      continue;
    }

    // ### Sub-section ### (角色特性 [ignored for now] / 角色能力 / 武器能力)
    const h3 = line.match(/^###\s+([^#]+?)\s*#*$/);
    if (h3) {
      const title = h3[1].trim();
      if (/特性|特征/.test(title)) {
        currentSubSection = 'ignore';
      } else if (/武器/.test(title)) {
        currentSubSection = 'weapon';
      } else {
        currentSubSection = 'character';
      }
      continue;
    }

    if (!currentBlock || currentSubSection === 'ignore') continue;

    // Bullet key：value
    const bullet = line.match(/^-\s*([^：:]+)[：:]\s*(.+)$/);
    if (!bullet) {
      // Parse special combined attack animation notes (e.g. Hoshino Terror: Normal_Attack_Start_Ing_End with 1.923s, 2.72s, ...)
      const combinedClipMatch = line.match(/\b([A-Za-z0-9_]*Normal_Attack_Start_Ing_End)\b/);
      if (combinedClipMatch) {
        currentBlock.combinedAttackClip = combinedClipMatch[1];
        const timeMatches = [...line.matchAll(/(\d+(?:\.\d+)?)s\b/g)]
          .map((m) => Number(m[1]))
          .filter((n) => Number.isFinite(n) && n >= 0)
          .sort((a, b) => a - b);
        if (timeMatches.length > 0) {
          currentBlock.combinedAttackFireTimes = timeMatches;
        }
      }
      continue;
    }
    const keyLabel = bullet[1].trim();
    const valStr = bullet[2].trim();

    if (/角色中文名稱|角色中文名称/.test(keyLabel)) {
      currentBlock.zhName = valStr;
    } else if (/角色日文名稱|角色日文名称/.test(keyLabel)) {
      currentBlock.jaName = valStr;
    } else if (/角色韓文名稱|角色韩文名称/.test(keyLabel)) {
      currentBlock.koName = valStr;
    } else if (/3D模組|3D模组/.test(keyLabel)) {
      currentBlock.modelFile = valStr;
    } else {
      const mapped = mapChineseStatLabel(keyLabel);
      if (mapped) {
        currentBlock.rawStats.set(mapped.key, {
          section: currentSubSection || mapped.section,
          unit: mapped.unit,
          rawValue: valStr,
        });
      }
    }
  }
  flushBlock();

  const students: StudentDefinition[] = [];
  const enemiesByTier: Record<EnemyStrengthTier, EnemyRosterEntry[]> = {
    Weak1: [],
    Weak2: [],
    Weak3: [],
    Elite1: [],
    Elite2: [],
    Elite3: [],
    Boss1: [],
    Boss2: [],
    Boss3: [],
  };
  const modelMap = new Map<string, string>();

  const statOrder: UpgradeStatKey[] = [
    'hp',
    'attack',
    'critRate',
    'critDamage',
    'speed',
    'evasion',
    'defense',
    'maxAmmo',
    'maxRange',
    'shotsPerAttack',
  ];

  for (const blk of blocks) {
    const modelId = slugifyModelId(blk.modelFile || blk.enName);
    const modelPath = resolvePublicModelPath(blk.modelFile || `${blk.enName}.glb`);
    modelMap.set(modelId, modelPath);

    const names: LocalizedNames = {
      en: blk.enName,
      'zh-TW': blk.zhName,
      'zh-CN': blk.zhName,
      ja: blk.jaName,
      ko: blk.koName,
    };

    if (blk.sectionName === 'Student') {
      const upgradeSpecs: UpgradeStatSpec[] = [];
      for (const k of statOrder) {
        const entry = blk.rawStats.get(k);
        if (entry) {
          upgradeSpecs.push(parseUpgradeSpecTriple(k, entry.section, entry.unit, entry.rawValue));
        }
      }
      students.push({
        id: modelId,
        canonicalName: normalizeCanonicalName(blk.enName),
        names,
        modelFile: blk.modelFile,
        modelPath,
        upgradeSpecs,
      });
    } else if (KNOWN_ENEMY_TIERS.has(blk.sectionName)) {
      const tier = blk.sectionName as EnemyStrengthTier;
      const meta = TIER_REWARDS[tier];
      const getVal = (k: UpgradeStatKey, fallback: number) => {
        const entry = blk.rawStats.get(k);
        return entry ? parseNumeric(entry.rawValue, fallback) : fallback;
      };
      const stats: CombatantStats = {
        maxHp: getVal('hp', 10),
        attack: getVal('attack', 10),
        critRate: getVal('critRate', 5),
        critDamage: getVal('critDamage', 50),
        speed: getVal('speed', 1.0),
        evasion: getVal('evasion', 10),
        defense: getVal('defense', 5),
        maxAmmo: getVal('maxAmmo', 10),
        maxRange: getVal('maxRange', 20),
        shotsPerAttack: Math.max(1, Math.round(getVal('shotsPerAttack', 1))),
      };
      enemiesByTier[tier].push({
        id: modelId,
        canonicalName: normalizeCanonicalName(blk.enName),
        names,
        tier,
        category: meta.category,
        modelFile: blk.modelFile,
        modelPath,
        stats,
        combinedAttackClip: blk.combinedAttackClip,
        combinedAttackFireTimes: blk.combinedAttackFireTimes,
        xpReward: meta.reward,
        scoreReward: meta.reward,
        visualScale: meta.visualScale,
        ringColorHex: meta.ringColorHex,
      });
    }
  }

  const allModelEntries = Array.from(modelMap.entries()).map(([id, modelPath]) => ({
    id,
    modelPath,
  }));

  return {
    students,
    enemiesByTier,
    allModelEntries,
  };
}

/**
 * Live parsed roster sourced directly from `BlueArchiveModels/Characters.md`.
 */
export const CHARACTER_ROSTER: ParsedCharacterRoster = parseCharactersMarkdown(charactersMdRaw);

export function getActiveStudent(studentId = 'miyo'): StudentDefinition {
  return (
    CHARACTER_ROSTER.students.find((s) => s.id === studentId) ??
    CHARACTER_ROSTER.students[0]
  );
}

/**
 * Returns all enemies in `tier` EXCLUDING any student whose canonical name matches
 * the currently selected playable Student (so the player never fights their own clone!).
 */
export function getEligibleEnemiesForTier(
  tier: EnemyStrengthTier,
  activePlayerCanonicalName: string,
): readonly EnemyRosterEntry[] {
  const playerNorm = normalizeCanonicalName(activePlayerCanonicalName);
  return CHARACTER_ROSTER.enemiesByTier[tier].filter(
    (enemy) => enemy.canonicalName !== playerNorm,
  );
}

/**
 * Resolves an eligible enemy for a requested tier, falling back cleanly within the same
 * Weak category when Weak2/Weak3 are not yet populated in Characters.md.
 * Elite and Boss tiers strictly return only populated, non-duplicate entries.
 */
export function pickEligibleEnemyForTier(
  tier: EnemyStrengthTier,
  activePlayerCanonicalName: string,
): EnemyRosterEntry | null {
  const direct = getEligibleEnemiesForTier(tier, activePlayerCanonicalName);
  if (direct.length > 0) {
    return direct[Math.floor(Math.random() * direct.length)];
  }

  // For Weak2 / Weak3 if not yet populated in Characters.md, fall back to Weak1 so combat stays active
  if (tier === 'Weak3') {
    const w2 = getEligibleEnemiesForTier('Weak2', activePlayerCanonicalName);
    if (w2.length > 0) return w2[Math.floor(Math.random() * w2.length)];
    const w1 = getEligibleEnemiesForTier('Weak1', activePlayerCanonicalName);
    if (w1.length > 0) return w1[Math.floor(Math.random() * w1.length)];
  } else if (tier === 'Weak2') {
    const w1 = getEligibleEnemiesForTier('Weak1', activePlayerCanonicalName);
    if (w1.length > 0) return w1[Math.floor(Math.random() * w1.length)];
  }

  return null;
}

/**
 * Picks a random eligible Elite enemy across Elite1..Elite3, excluding any entry
 * whose canonical name matches the currently selected playable Student.
 */
export function pickRandomEligibleElite(
  activePlayerCanonicalName: string,
): EnemyRosterEntry | null {
  const eliteTiers: readonly EnemyStrengthTier[] = ['Elite1', 'Elite2', 'Elite3'];
  const pool: EnemyRosterEntry[] = [];
  for (const tier of eliteTiers) {
    pool.push(...getEligibleEnemiesForTier(tier, activePlayerCanonicalName));
  }
  if (pool.length === 0) return null;
  return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * Picks a random eligible Boss enemy across Boss1..Boss3, excluding any entry
 * whose canonical name matches the currently selected playable Student.
 */
export function pickRandomEligibleBoss(
  activePlayerCanonicalName: string,
): EnemyRosterEntry | null {
  const bossTiers: readonly EnemyStrengthTier[] = ['Boss1', 'Boss2', 'Boss3'];
  const pool: EnemyRosterEntry[] = [];
  for (const tier of bossTiers) {
    pool.push(...getEligibleEnemiesForTier(tier, activePlayerCanonicalName));
  }
  if (pool.length === 0) return null;
  return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * Returns true if ANY enemy in the given category ('weak' | 'elite' | 'boss')
 * is available in `tiers` after excluding the player's selected student.
 */
export function hasAnyEligibleEnemyInTiers(
  tiers: readonly EnemyStrengthTier[],
  activePlayerCanonicalName: string,
): boolean {
  return tiers.some((t) => getEligibleEnemiesForTier(t, activePlayerCanonicalName).length > 0);
}
