export interface VersionRecord {
  version: string;
  date: string;
  type: 'major' | 'minor' | 'patch';
  summaryKey: string;
}

/**
 * Current game version following Ver.X-Y-Z format:
 *   X = Major release
 *   Y = Minor feature update
 *   Z = Patch / bugfix
 */
export const APP_SEMVER = '2.5.0';
export const GAME_VERSION = 'Ver.2-5-0';

export const VERSION_HISTORY: readonly VersionRecord[] = [
  {
    version: 'Ver.2-5-0',
    date: '2026-12-18',
    type: 'minor',
    summaryKey: 'ui:changelog.v2_5_0',
  },
  {
    version: 'Ver.2-4-3',
    date: '2026-12-18',
    type: 'patch',
    summaryKey: 'ui:changelog.v2_4_3',
  },
  {
    version: 'Ver.2-4-2',
    date: '2026-12-18',
    type: 'patch',
    summaryKey: 'ui:changelog.v2_4_2',
  },
  {
    version: 'Ver.2-4-1',
    date: '2026-12-18',
    type: 'patch',
    summaryKey: 'ui:changelog.v2_4_1',
  },
  {
    version: 'Ver.2-4-0',
    date: '2026-12-17',
    type: 'minor',
    summaryKey: 'ui:changelog.v2_4_0',
  },
  {
    version: 'Ver.2-3-0',
    date: '2026-12-17',
    type: 'minor',
    summaryKey: 'ui:changelog.v2_3_0',
  },
  {
    version: 'Ver.2-2-2',
    date: '2026-12-17',
    type: 'patch',
    summaryKey: 'ui:changelog.v2_2_2',
  },
  {
    version: 'Ver.2-2-1',
    date: '2026-12-17',
    type: 'patch',
    summaryKey: 'ui:changelog.v2_2_1',
  },
  {
    version: 'Ver.2-2-0',
    date: '2026-12-17',
    type: 'minor',
    summaryKey: 'ui:changelog.v2_2_0',
  },
  {
    version: 'Ver.2-1-0',
    date: '2026-12-17',
    type: 'minor',
    summaryKey: 'ui:changelog.v2_1_0',
  },
  {
    version: 'Ver.2-0-1',
    date: '2026-12-17',
    type: 'patch',
    summaryKey: 'ui:changelog.v2_0_1',
  },
  {
    version: 'Ver.2-0-0',
    date: '2026-12-17',
    type: 'major',
    summaryKey: 'ui:changelog.v2_0_0',
  },
  {
    version: 'Ver.1-2-1',
    date: '2026-12-16',
    type: 'patch',
    summaryKey: 'ui:changelog.v1_2_1',
  },
  {
    version: 'Ver.1-2-0',
    date: '2026-12-16',
    type: 'minor',
    summaryKey: 'ui:changelog.v1_2_0',
  },
  {
    version: 'Ver.1-1-1',
    date: '2026-12-16',
    type: 'patch',
    summaryKey: 'ui:changelog.v1_1_1',
  },
  {
    version: 'Ver.1-1-0',
    date: '2026-12-16',
    type: 'minor',
    summaryKey: 'ui:changelog.v1_1_0',
  },
  {
    version: 'Ver.1-0-1',
    date: '2026-12-16',
    type: 'patch',
    summaryKey: 'ui:changelog.v1_0_1',
  },
  {
    version: 'Ver.1-0-0',
    date: '2026-12-16',
    type: 'major',
    summaryKey: 'ui:changelog.v1_0_0',
  },
  {
    version: 'Ver.0-3-0',
    date: '2026-12-15',
    type: 'minor',
    summaryKey: 'ui:changelog.v0_3_0',
  },
  {
    version: 'Ver.0-2-0',
    date: '2026-12-15',
    type: 'minor',
    summaryKey: 'ui:changelog.v0_2_0',
  },
  {
    version: 'Ver.0-1-0',
    date: '2026-12-15',
    type: 'minor',
    summaryKey: 'ui:changelog.v0_1_0',
  },
] as const;
