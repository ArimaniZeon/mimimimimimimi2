import './styles/main.css';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { OrientationManager } from './core/OrientationManager';
import { SaveManager } from './core/SaveManager';
import { SettingsManager } from './core/SettingsManager';
import { AudioManager } from './core/AudioManager';
import {
  CHARACTER_ROSTER,
  getActiveStudent,
  type StatSection,
} from './core/CharacterRoster';
import {
  computeStatValue,
  computeStudentStats,
  createDefaultUpgradeLevels,
  formatStatValue,
  getStudentUpgradeSpecs,
  getXpRequiredForLevel,
  LEVEL_UP_SKILL_POINTS,
  type MiyoUpgradeLevels,
  type UpgradeStatKey,
  type UpgradeStatSpec,
} from './core/CombatStats';
import { CROSSROAD_SURVIVOR_RUN } from './core/SurvivorRunConfig';
import { GAME_VERSION } from './core/VersionInfo';
import { AppUpdater, formatByteSizeMB, type AvailableUpdate } from './core/AppUpdater';
import { I18nManager } from './i18n/I18nManager';
import { ModelLoader } from './game/ModelLoader';
import {
  ShooterScene,
  type CombatFeedbackEvent,
  type RunResultSummary,
  type ShooterStateSnapshot,
} from './game/ShooterScene';
import { VirtualJoystick } from './ui/VirtualJoystick';
import { AimFirePad } from './ui/AimFirePad';

function registerPwaServiceWorker(): void {
  if (!('serviceWorker' in navigator) || window.location.protocol === 'file:') {
    return;
  }

  // Inside native Capacitor Android WebView, assets are served locally from the APK / OTA bundle.
  // Never register a PWA Service Worker there (and clean up any legacy one) so OTA reloads
  // always serve the freshly activated bundle without stale SW cache interference.
  if (Capacitor.isNativePlatform()) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
    return;
  }

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            reg.update().catch(() => {});
          }
        });
      })
      .catch(() => {
        // Ignore SW registration failure in unsupported environments
      });
  });
}

function formatDurationMMSS(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

async function bootstrap(): Promise<void> {
  // Immediately mark current native bundle as healthy to prevent OTA rollback
  const appUpdater = new AppUpdater();
  void appUpdater.notifyReady();

  registerPwaServiceWorker();

  const viewport = document.getElementById('game-viewport')!;
  const damageVignette = document.getElementById('damage-vignette')!;

  // Title Screen Elements
  const titleScreen = document.getElementById('title-screen')!;
  const btnTitleStart = document.getElementById('btn-title-start') as HTMLButtonElement;
  const btnTitleContinue = document.getElementById('btn-title-continue') as HTMLButtonElement;
  const btnTitleSettings = document.getElementById('btn-title-settings') as HTMLButtonElement;
  const btnTitleAbout = document.getElementById('btn-title-about') as HTMLButtonElement;

  // Gameplay Minimal Floating HUD & Controls
  const combatFeedbackEl = document.getElementById('combat-feedback')!;
  const hudStatusTrigger = document.getElementById('hud-status-trigger') as HTMLButtonElement;
  const hudLevelBox = document.getElementById('hud-level-box')!;
  const statLevelEl = document.getElementById('stat-level')!;
  const statXpTextEl = document.getElementById('stat-xp-text')!;
  const hudXpFill = document.getElementById('hud-xp-fill') as HTMLElement;
  const controlsLayer = document.getElementById('controls-layer')!;
  const controlsHint = document.getElementById('controls-hint')!;
  const statHp = document.getElementById('stat-hp')!;
  const playerHpFill = document.getElementById('player-hp-fill') as HTMLElement;
  const joystickEl = document.getElementById('virtual-joystick')!;
  const aimFirePadEl = document.getElementById('aim-fire-pad')!;
  const btnReload = document.getElementById('btn-reload') as HTMLButtonElement;
  const statAmmo = document.getElementById('stat-ammo')!;
  const toastEl = document.getElementById('system-toast')!;

  // Pause Overlay Elements (4 Fluorescent Green Buttons)
  const pauseOverlay = document.getElementById('pause-overlay')!;
  const btnPauseResume = document.getElementById('btn-pause-resume') as HTMLButtonElement;
  const btnPauseStats = document.getElementById('btn-pause-stats') as HTMLButtonElement;
  const btnPauseRestart = document.getElementById('btn-pause-restart') as HTMLButtonElement;
  const btnPauseTitle = document.getElementById('btn-pause-title') as HTMLButtonElement;

  // Read-Only Stats View Modal (Opened from Pause -> View Stats)
  const statsViewOverlay = document.getElementById('stats-view-overlay')!;
  const statsViewLevelPill = document.getElementById('stats-view-level-pill')!;
  const statsViewSp = document.getElementById('stats-view-sp')!;
  const statsViewList = document.getElementById('stats-view-list')!;
  const btnStatsViewClose = document.getElementById('btn-stats-view-close') as HTMLButtonElement;

  // Result Overlay Elements (Endless Survivor Run — No Upgrade Button)
  const resultOverlay = document.getElementById('result-overlay')!;
  const resultTitle = document.getElementById('result-title')!;
  const resultLevel = document.getElementById('result-level')!;
  const resultScore = document.getElementById('result-score')!;
  const resultKills = document.getElementById('result-kills')!;
  const resultTime = document.getElementById('result-time')!;
  const btnResultRetry = document.getElementById('btn-result-retry') as HTMLButtonElement;
  const btnResultTitle = document.getElementById('btn-result-title')!;

  // Level-Up Upgrade Modal & Confirmation Dialog Elements
  const upgradeOverlay = document.getElementById('upgrade-overlay')!;
  const upgradeLevelPill = document.getElementById('upgrade-level-pill')!;
  const upgradeSpCount = document.getElementById('upgrade-sp-count')!;
  const upgradeList = document.getElementById('upgrade-list')!;
  const btnUpgradeConfirm = document.getElementById('btn-upgrade-confirm') as HTMLButtonElement;
  const confirmUpgradeOverlay = document.getElementById('confirm-upgrade-overlay')!;
  const confirmUpgradeMessage = document.getElementById('confirm-upgrade-message')!;
  const btnConfirmCancel = document.getElementById('btn-confirm-cancel') as HTMLButtonElement;
  const btnConfirmOk = document.getElementById('btn-confirm-ok') as HTMLButtonElement;

  // Story Dialogue Elements
  const storyOverlay = document.getElementById('story-overlay')!;
  const dialogueSpeaker = document.getElementById('dialogue-speaker')!;
  const dialogueProgress = document.getElementById('dialogue-progress')!;
  const dialogueText = document.getElementById('dialogue-text')!;
  const btnStoryNext = document.getElementById('btn-story-next')!;
  const btnStoryClose = document.getElementById('btn-story-close')!;

  // Settings Modal Elements
  const settingsOverlay = document.getElementById('settings-overlay')!;
  const settingsLanguageSelect = document.getElementById('settings-language-select') as HTMLSelectElement;
  const settingsVolumeRange = document.getElementById('settings-volume-range') as HTMLInputElement;
  const settingsVolumeValue = document.getElementById('settings-volume-value')!;
  const settingsMuteToggle = document.getElementById('settings-mute-toggle') as HTMLInputElement;
  const settingsMuteLabel = document.getElementById('settings-mute-label')!;
  const btnClearSave = document.getElementById('btn-clear-save')!;
  const btnSettingsClose = document.getElementById('btn-settings-close')!;

  // About Modal Elements
  const aboutOverlay = document.getElementById('about-overlay')!;
  const aboutVersionNumber = document.getElementById('about-version-number')!;
  const btnAboutClose = document.getElementById('btn-about-close')!;

  // Native OTA App Update Prompt Elements
  const updateOverlay = document.getElementById('update-overlay')!;
  const updateMessage = document.getElementById('update-message')!;
  const updateCurrentVer = document.getElementById('update-current-ver')!;
  const updateLatestVer = document.getElementById('update-latest-ver')!;
  const updateSizeChip = document.getElementById('update-size-chip')!;
  const updateNotes = document.getElementById('update-notes')!;
  const updateProgressWrap = document.getElementById('update-progress-wrap')!;
  const updateProgressFill = document.getElementById('update-progress-fill') as HTMLElement;
  const updateProgressText = document.getElementById('update-progress-text')!;
  const updateError = document.getElementById('update-error')!;
  const btnUpdateLater = document.getElementById('btn-update-later') as HTMLButtonElement;
  const btnUpdateDownload = document.getElementById('btn-update-download') as HTMLButtonElement;

  // 1. Initialize Localization, Save, Settings & Audio
  const i18n = new I18nManager();
  await i18n.init();
  i18n.applyToDOM();
  document.title = i18n.t('ui:game.title');
  aboutVersionNumber.textContent = GAME_VERSION;

  const saveManager = new SaveManager();
  const settingsManager = new SettingsManager();
  const audio = new AudioManager();
  audio.applySettings(settingsManager.getSettings());

  // Active Student sourced directly from BlueArchiveModels/Characters.md
  const activeStudent = getActiveStudent('miyo');
  const activeSpecs = getStudentUpgradeSpecs(activeStudent.id);
  const specByKey = activeSpecs.reduce(
    (acc, spec) => {
      acc[spec.key] = spec;
      return acc;
    },
    {} as Record<UpgradeStatKey, UpgradeStatSpec>,
  );

  // Active Endless Survivor Run Progression State (Starts at LV 0)
  let level = 0;
  let xp = 0;
  let skillPoints = 0;
  let upgrades: MiyoUpgradeLevels = createDefaultUpgradeLevels();

  // Draft Upgrade Allocation State (committed only on Confirm)
  let draftSkillPoints = 0;
  let draftUpgrades: MiyoUpgradeLevels = createDefaultUpgradeLevels();
  let draftHealFull = false;

  let toastTimer = 0;
  const showToast = (message: string, durationMs = 2200) => {
    toastEl.textContent = message;
    toastEl.classList.remove('hidden');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.classList.add('hidden');
    }, durationMs);
  };

  const renderLevelHud = () => {
    const required = getXpRequiredForLevel(level);
    const pct = Math.max(0, Math.min(100, (xp / Math.max(1, required)) * 100));
    statLevelEl.textContent = String(level);
    statXpTextEl.textContent = `${xp} / ${required}`;
    hudXpFill.style.width = `${pct.toFixed(1)}%`;
  };
  renderLevelHud();

  let feedbackTimer = 0;
  const showCombatFeedback = (event: CombatFeedbackEvent) => {
    let text = '';
    let cssClass = 'combat-feedback';

    if (event.target === 'enemy') {
      switch (event.kind) {
        case 'crit':
          text = i18n.t('system:combat.critHit', { damage: event.damage });
          cssClass += ' kind-crit';
          audio.playCritHit();
          break;
        case 'guard':
          text = i18n.t('system:combat.guardHit', { damage: event.damage });
          cssClass += ' kind-guard';
          audio.playHit();
          break;
        case 'dodge':
          text = i18n.t('system:combat.enemyDodged');
          cssClass += ' kind-dodge';
          audio.playDodge();
          break;
        case 'cover_block':
          text = i18n.t('system:combat.coverBlocked');
          cssClass += ' kind-guard';
          break;
        case 'out_of_range':
          text = i18n.t('system:combat.outOfRange', {
            distance: event.distance ?? 0,
            maxRange: event.maxRange ?? 30,
          });
          cssClass += ' kind-out-of-range';
          break;
        default:
          text = i18n.t('system:combat.normalHit', { damage: event.damage });
          audio.playHit();
          break;
      }
    } else {
      switch (event.kind) {
        case 'dodge':
          text = i18n.t('system:combat.playerDodged');
          cssClass += ' kind-dodge';
          audio.playDodge();
          break;
        case 'cover_block':
          text = i18n.t('system:combat.coverShielded');
          cssClass += ' kind-guard';
          break;
        case 'crit':
          text = i18n.t('system:combat.playerCritDamaged', { damage: event.damage });
          cssClass += ' kind-player-hit';
          break;
        case 'guard':
          text = i18n.t('system:combat.playerGuarded', { damage: event.damage });
          cssClass += ' kind-guard';
          break;
        default:
          text = i18n.t('system:combat.playerDamaged', { damage: event.damage });
          cssClass += ' kind-player-hit';
          break;
      }
    }

    if (!text) return;
    combatFeedbackEl.className = cssClass;
    combatFeedbackEl.textContent = text;
    window.clearTimeout(feedbackTimer);
    feedbackTimer = window.setTimeout(() => {
      combatFeedbackEl.classList.add('hidden');
    }, 900);
  };

  let damageTimer = 0;
  const flashDamage = () => {
    damageVignette.classList.add('is-flashing');
    window.clearTimeout(damageTimer);
    damageTimer = window.setTimeout(() => {
      damageVignette.classList.remove('is-flashing');
    }, 240);
  };

  // 2. Initialize Forced Landscape Orientation Manager
  const orientation = new OrientationManager();
  await orientation.init();

  // On mobile web / PWA, enter immersive fullscreen on user gesture to remove top/bottom system bars
  if (!Capacitor.isNativePlatform()) {
    const requestMobileFullscreen = () => {
      orientation.tryLockWebLandscape();
    };
    window.addEventListener('pointerdown', requestMobileFullscreen, { passive: true });
  }

  // 3. Save UI Helper
  const refreshSaveUI = () => {
    const hasSave = saveManager.hasSaveData();
    btnTitleContinue.disabled = !hasSave;
    btnTitleContinue.setAttribute('aria-disabled', String(!hasSave));
    btnTitleContinue.classList.toggle('is-disabled', !hasSave);
    btnClearSave.classList.toggle('hidden', !hasSave);
  };

  // 4. Initialize 3D Survivor Scene on 500x500 Crossroad Shopping District (Pure Unlit)
  const MIYO_CHARACTER_ID = 'miyo';
  let inGameplay = false;
  let isPaused = false;
  let levelUpUpgradeActive = false;
  let lastResult: RunResultSummary | null = null;

  const renderResultCard = (summary: RunResultSummary) => {
    const titleKey =
      summary.rank === 'victory'
        ? 'ui:result.victoryTitle'
        : summary.rank === 'defeat'
          ? 'ui:result.defeatTitle'
          : 'ui:result.mediocreTitle';
    resultTitle.textContent = i18n.t(titleKey);
    resultTitle.classList.toggle('rank-mediocre', summary.rank === 'mediocre');
    resultTitle.classList.toggle('rank-defeat', summary.rank === 'defeat');
    resultLevel.textContent = `Lv. ${level}`;
    resultScore.textContent = String(summary.score);
    resultKills.textContent = String(summary.kills);
    resultTime.textContent = formatDurationMMSS(summary.elapsedSec);
  };

  const persistActiveRun = () => {
    if (!inGameplay) return;
    const snap = scene.getStateSnapshot();
    saveManager.save({
      inProgress: true,
      mapId: CROSSROAD_SURVIVOR_RUN.mapId,
      characterId: MIYO_CHARACTER_ID,
      level,
      xp,
      score: snap.score,
      kills: snap.kills,
      elapsedSec: snap.elapsedSec,
      hp: snap.hp,
      ammo: snap.ammo,
      skillPoints,
      upgrades,
    });
    refreshSaveUI();
  };

  // Level-Up Auto-Upgrade Modal Renderer (Top: Heal Full HP [1 SP], Below: Character Stats & Weapon Stats)
  const renderUpgradeModal = () => {
    upgradeLevelPill.textContent = `Lv. ${level}`;
    upgradeSpCount.textContent = String(draftSkillPoints);
    upgradeList.innerHTML = '';

    const unitLabels = {
      distanceUnit: i18n.t('ui:upgrade.unitDistance'),
      shotsUnit: i18n.t('ui:upgrade.unitShots'),
    };

    const snap = scene.getStateSnapshot();
    const draftedMaxHp = computeStatValue(specByKey.hp, draftUpgrades.hp);
    const currentHp = Math.min(snap.hp, draftedMaxHp);
    const alreadyFullHp = currentHp >= draftedMaxHp;

    // 1. Top Option: Heal to Full HP (Costs 1 SP)
    const healCard = document.createElement('div');
    healCard.className = `upgrade-heal-card${draftHealFull ? ' is-drafted' : ''}`;
    const healPreview = draftHealFull
      ? `${currentHp} / ${draftedMaxHp} → ${draftedMaxHp} / ${draftedMaxHp}`
      : alreadyFullHp
        ? `${currentHp} / ${draftedMaxHp} (${i18n.t('ui:upgrade.healAlreadyFull')})`
        : `${currentHp} / ${draftedMaxHp} → ${draftedMaxHp} / ${draftedMaxHp}`;

    healCard.innerHTML = `
      <div class="upgrade-heal-info">
        <span class="upgrade-heal-title">${i18n.t('ui:upgrade.healTitle')}</span>
        <p class="upgrade-heal-desc">${i18n.t('ui:upgrade.healDesc')} (${healPreview})</p>
      </div>
      <div class="upgrade-btn-group">
        <button class="btn-upgrade-minus btn-heal-undo" type="button" ${draftHealFull ? '' : 'disabled'}>-1</button>
        <button class="btn-upgrade-plus btn-heal-apply" type="button" ${
          draftHealFull || alreadyFullHp || draftSkillPoints <= 0 ? 'disabled' : ''
        }>${draftHealFull ? i18n.t('ui:upgrade.healSelected') : '+1'}</button>
      </div>
    `;

    healCard.querySelector<HTMLButtonElement>('.btn-heal-undo')?.addEventListener('click', () => {
      if (!draftHealFull) return;
      audio.playUiClick();
      draftHealFull = false;
      draftSkillPoints += 1;
      renderUpgradeModal();
    });

    healCard.querySelector<HTMLButtonElement>('.btn-heal-apply')?.addEventListener('click', () => {
      if (draftHealFull || alreadyFullHp || draftSkillPoints <= 0) return;
      audio.playUiClick();
      draftHealFull = true;
      draftSkillPoints -= 1;
      renderUpgradeModal();
    });

    upgradeList.appendChild(healCard);

    // 2. Two Sections: Character Stats (角色能力) & Weapon Stats (武器能力)
    const renderSection = (section: StatSection, headingKey: string) => {
      const specs = activeSpecs.filter((s) => s.section === section);
      if (specs.length === 0) return;

      const secWrap = document.createElement('div');
      secWrap.className = 'upgrade-section';

      const heading = document.createElement('h3');
      heading.className = 'upgrade-section-heading';
      heading.textContent = i18n.t(headingKey);
      secWrap.appendChild(heading);

      const grid = document.createElement('div');
      grid.className = 'upgrade-grid';

      for (const spec of specs) {
        const committedLv = upgrades[spec.key];
        const draftLv = draftUpgrades[spec.key];
        const isLocked = !spec.upgradeable;
        const isMax = isLocked || draftLv >= spec.maxLevel;
        const canUndo = !isLocked && draftLv > committedLv;
        const curVal = computeStatValue(spec, draftLv);
        const nextVal = isMax ? curVal : computeStatValue(spec, draftLv + 1);
        const pct = isLocked
          ? 100
          : spec.maxLevel > 0
            ? Math.round((draftLv / spec.maxLevel) * 100)
            : 100;

        const card = document.createElement('div');
        card.className = `upgrade-item${isLocked ? ' is-locked' : ''}`;

        const curText = formatStatValue(spec, curVal, unitLabels);
        const nextText = isLocked
          ? ''
          : isMax
            ? i18n.t('ui:upgrade.maxBadge')
            : `→ ${formatStatValue(spec, nextVal, unitLabels)}`;

        const levelBadge = isLocked
          ? i18n.t('ui:upgrade.fixedBadge')
          : `Lv.${draftLv} / ${spec.maxLevel}`;

        const controlsHtml = isLocked
          ? `<span class="upgrade-locked-tag">${i18n.t('ui:upgrade.notUpgradeable')}</span>`
          : `<div class="upgrade-btn-group">
              <button class="btn-upgrade-minus" type="button" ${canUndo ? '' : 'disabled'}>-1</button>
              <button class="btn-upgrade-plus" type="button" ${
                isMax || draftSkillPoints <= 0 ? 'disabled' : ''
              }>${isMax ? i18n.t('ui:upgrade.maxBadge') : '+1'}</button>
            </div>`;

        card.innerHTML = `
          <div class="upgrade-item-top">
            <span class="upgrade-item-name">${i18n.t(`ui:upgrade.stats.${spec.key}.name`)}</span>
            <span class="upgrade-item-lv">${levelBadge}</span>
          </div>
          <p class="upgrade-item-desc">${i18n.t(`ui:upgrade.stats.${spec.key}.desc`)}</p>
          <div class="upgrade-bar"><div class="upgrade-bar-fill" style="width:${pct}%"></div></div>
          <div class="upgrade-item-bottom">
            <span class="upgrade-item-val">${curText} <span class="upgrade-item-next">${nextText}</span></span>
            ${controlsHtml}
          </div>
        `;

        if (!isLocked) {
          card.querySelector<HTMLButtonElement>('.btn-upgrade-minus')?.addEventListener('click', () => {
            const key = spec.key as UpgradeStatKey;
            if (draftUpgrades[key] <= upgrades[key]) return;
            audio.playUiClick();
            draftUpgrades = { ...draftUpgrades, [key]: draftUpgrades[key] - 1 };
            draftSkillPoints += 1;
            renderUpgradeModal();
          });

          card.querySelector<HTMLButtonElement>('.btn-upgrade-plus')?.addEventListener('click', () => {
            const key = spec.key as UpgradeStatKey;
            const statSpec = specByKey[key];
            if (!statSpec?.upgradeable || draftSkillPoints <= 0 || draftUpgrades[key] >= statSpec.maxLevel) return;
            audio.playUiClick();
            draftSkillPoints -= 1;
            draftUpgrades = { ...draftUpgrades, [key]: draftUpgrades[key] + 1 };
            renderUpgradeModal();
          });
        }

        grid.appendChild(card);
      }

      secWrap.appendChild(grid);
      upgradeList.appendChild(secWrap);
    };

    renderSection('character', 'ui:upgrade.sectionCharacter');
    renderSection('weapon', 'ui:upgrade.sectionWeapon');
  };

  // Read-Only Stats View Modal Renderer (Pause -> View Stats; Split into Character & Weapon Stats)
  const renderStatsViewModal = () => {
    const required = getXpRequiredForLevel(level);
    statsViewLevelPill.textContent = `Lv. ${level} (${xp}/${required})`;
    statsViewSp.textContent = String(skillPoints);
    statsViewList.innerHTML = '';
    const unitLabels = {
      distanceUnit: i18n.t('ui:upgrade.unitDistance'),
      shotsUnit: i18n.t('ui:upgrade.unitShots'),
    };

    const renderReadOnlySection = (section: StatSection, headingKey: string) => {
      const specs = activeSpecs.filter((s) => s.section === section);
      if (specs.length === 0) return;

      const secWrap = document.createElement('div');
      secWrap.className = 'upgrade-section';

      const heading = document.createElement('h3');
      heading.className = 'upgrade-section-heading';
      heading.textContent = i18n.t(headingKey);
      secWrap.appendChild(heading);

      const grid = document.createElement('div');
      grid.className = 'upgrade-grid';

      for (const spec of specs) {
        const lv = upgrades[spec.key];
        const isLocked = !spec.upgradeable;
        const curVal = computeStatValue(spec, lv);
        const pct = isLocked ? 100 : spec.maxLevel > 0 ? Math.round((lv / spec.maxLevel) * 100) : 100;
        const curText = formatStatValue(spec, curVal, unitLabels);
        const levelBadge = isLocked ? i18n.t('ui:upgrade.fixedBadge') : `Lv.${lv} / ${spec.maxLevel}`;

        const card = document.createElement('div');
        card.className = `upgrade-item${isLocked ? ' is-locked' : ''}`;
        card.innerHTML = `
          <div class="upgrade-item-top">
            <span class="upgrade-item-name">${i18n.t(`ui:upgrade.stats.${spec.key}.name`)}</span>
            <span class="upgrade-item-lv">${levelBadge}</span>
          </div>
          <p class="upgrade-item-desc">${i18n.t(`ui:upgrade.stats.${spec.key}.desc`)}</p>
          <div class="upgrade-bar"><div class="upgrade-bar-fill" style="width:${pct}%"></div></div>
          <div class="upgrade-item-bottom">
            <span class="upgrade-item-val">${curText}</span>
          </div>
        `;
        grid.appendChild(card);
      }

      secWrap.appendChild(grid);
      statsViewList.appendChild(secWrap);
    };

    renderReadOnlySection('character', 'ui:upgrade.sectionCharacter');
    renderReadOnlySection('weapon', 'ui:upgrade.sectionWeapon');
  };

  const triggerLevelUpUpgradeModal = (levelsGained: number) => {
    if (!inGameplay) return;
    levelUpUpgradeActive = true;
    isPaused = true;
    document.body.classList.remove('is-playing');
    joystick.reset();
    aimFirePad.reset();
    scene.setPaused(true);
    scene.setInputBlocked(true);
    pauseOverlay.classList.add('hidden');
    statsViewOverlay.classList.add('hidden');

    audio.playLevelUp();
    showToast(
      i18n.t('system:status.levelUp', {
        level,
        sp: levelsGained * LEVEL_UP_SKILL_POINTS,
      }),
      2600,
    );

    draftSkillPoints = skillPoints;
    draftUpgrades = { ...upgrades };
    draftHealFull = false;
    renderUpgradeModal();
    upgradeOverlay.classList.remove('hidden');
  };

  const scene = new ShooterScene(viewport, {
    onAmmoChange: (ammo, _maxAmmo, reloading) => {
      statAmmo.textContent = reloading ? '...' : String(ammo);
      btnReload.classList.toggle('is-empty', ammo === 0);
      btnReload.classList.toggle('is-reloading', reloading);
    },
    onHpChange: (hp, maxHp) => {
      statHp.textContent = `${hp} / ${maxHp}`;
      const pct = Math.max(0, Math.min(100, (hp / Math.max(1, maxHp)) * 100));
      playerHpFill.style.width = `${pct.toFixed(1)}%`;
      hudStatusTrigger.classList.toggle('is-low', hp <= maxHp * 0.35);
    },
    onEnemyKilled: (_tier, xpReward) => {
      xp += xpReward;
      let levelsGained = 0;
      while (xp >= getXpRequiredForLevel(level)) {
        xp -= getXpRequiredForLevel(level);
        level += 1;
        skillPoints += LEVEL_UP_SKILL_POINTS;
        levelsGained += 1;
      }
      renderLevelHud();

      if (levelsGained > 0) {
        scene.setPlayerLevel(level);
        // No automatic HP restore on level-up; player may spend 1 SP on "Heal HP" in the panel
        triggerLevelUpUpgradeModal(levelsGained);
      }
    },
    onShotFired: () => {
      audio.playShot();
    },
    onEnemyShotFired: () => {
      audio.playEnemyShot();
    },
    onCombatFeedback: (event) => {
      showCombatFeedback(event);
    },
    onPlayerDamaged: () => {
      audio.playDamage();
      flashDamage();
    },
    onOutOfAmmo: () => {
      showToast(i18n.t('system:status.outOfAmmo'), 2200);
    },
    onReloadStart: () => {
      audio.playReload();
      showToast(i18n.t('system:status.reloading'), 1500);
    },
    onReloadComplete: (ammo, maxAmmo) => {
      showToast(i18n.t('system:status.reloaded', { ammo, maxAmmo }), 1300);
    },
    onRunFinished: (summary) => {
      inGameplay = false;
      isPaused = false;
      levelUpUpgradeActive = false;
      lastResult = summary;

      // Survivor run finished — clear in-progress run save so Continue only resumes active runs
      saveManager.clear();
      refreshSaveUI();

      document.body.classList.remove('is-playing');
      scene.setPaused(false);
      scene.setInputBlocked(true);
      joystick.reset();
      aimFirePad.reset();
      pauseOverlay.classList.add('hidden');
      statsViewOverlay.classList.add('hidden');
      upgradeOverlay.classList.add('hidden');
      confirmUpgradeOverlay.classList.add('hidden');
      combatFeedbackEl.classList.add('hidden');
      hudStatusTrigger.classList.add('hidden');
      hudLevelBox.classList.add('hidden');
      controlsLayer.classList.add('hidden');
      controlsHint.classList.add('hidden');
      renderResultCard(summary);
      resultOverlay.classList.remove('hidden');
    },
  });

  scene.setActiveStudentName(activeStudent.canonicalName);
  scene.setPlayerStats(computeStudentStats(upgrades, activeSpecs));

  // Bottom-left Circular Orb Joystick
  const joystick = new VirtualJoystick(joystickEl, (x, y) => {
    scene.setJoystickVector(x, y);
  });

  // Bottom-right Continuous 360° Analog Camera Look Orb
  const aimFirePad = new AimFirePad(aimFirePadEl, {
    onStickChange: (x, y) => scene.setCameraStickVector(x, y),
  });

  scene.updateViewport(orientation.getMetrics());
  orientation.onChange((metrics) => {
    scene.updateViewport(metrics);
  });

  // 5. Pause & Resume System
  const pauseGame = () => {
    if (!inGameplay || isPaused || levelUpUpgradeActive) return;
    isPaused = true;
    document.body.classList.remove('is-playing');
    joystick.reset();
    aimFirePad.reset();
    scene.setPaused(true);
    scene.setInputBlocked(true);
    persistActiveRun();
    pauseOverlay.classList.remove('hidden');
  };

  const resumeGame = () => {
    if (!inGameplay || !isPaused || levelUpUpgradeActive) return;
    isPaused = false;
    statsViewOverlay.classList.add('hidden');
    pauseOverlay.classList.add('hidden');
    document.body.classList.add('is-playing');
    scene.setPaused(false);
    scene.setInputBlocked(false);
  };

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && inGameplay && !isPaused && !levelUpUpgradeActive) pauseGame();
  });
  window.addEventListener('blur', () => {
    if (inGameplay && !isPaused && !levelUpUpgradeActive) pauseGame();
  });
  window.addEventListener('pagehide', () => {
    if (inGameplay && !isPaused && !levelUpUpgradeActive) pauseGame();
  });
  if (Capacitor.isNativePlatform()) {
    CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) {
        void orientation.hideNativeSystemBars();
      } else if (inGameplay && !isPaused && !levelUpUpgradeActive) {
        pauseGame();
      }
    }).catch(() => {});
  }

  // 6. Screen Transition Helpers (Title <-> Endless Crossroad Survivor <-> Result)
  const launchSurvivorRun = (initialSnap?: Partial<ShooterStateSnapshot>) => {
    scene.setActiveStudentName(activeStudent.canonicalName);
  scene.setPlayerStats(computeStudentStats(upgrades, activeSpecs));
    scene.startSurvivorRun(CROSSROAD_SURVIVOR_RUN, {
      ...initialSnap,
      level,
    });
    renderLevelHud();

    orientation.tryLockWebLandscape();
    inGameplay = true;
    isPaused = false;
    levelUpUpgradeActive = false;
    lastResult = null;
    document.body.classList.add('is-playing');
    titleScreen.classList.add('hidden');
    pauseOverlay.classList.add('hidden');
    statsViewOverlay.classList.add('hidden');
    resultOverlay.classList.add('hidden');
    upgradeOverlay.classList.add('hidden');
    confirmUpgradeOverlay.classList.add('hidden');
    hudStatusTrigger.classList.remove('hidden');
    hudLevelBox.classList.remove('hidden');
    controlsLayer.classList.remove('hidden');
    controlsHint.classList.remove('hidden');
    scene.setSceneMode('playing');
    scene.setPaused(false);
    scene.setInputBlocked(false);
  };

  const startFreshRun = () => {
    level = 0;
    xp = 0;
    skillPoints = 0;
    upgrades = createDefaultUpgradeLevels();
    launchSurvivorRun();
    persistActiveRun();
  };

  const returnToTitle = () => {
    if (inGameplay) {
      persistActiveRun();
    }
    inGameplay = false;
    isPaused = false;
    levelUpUpgradeActive = false;
    lastResult = null;
    document.body.classList.remove('is-playing');
    scene.setPaused(false);
    scene.setInputBlocked(false);
    joystick.reset();
    aimFirePad.reset();
    pauseOverlay.classList.add('hidden');
    statsViewOverlay.classList.add('hidden');
    storyOverlay.classList.add('hidden');
    resultOverlay.classList.add('hidden');
    upgradeOverlay.classList.add('hidden');
    confirmUpgradeOverlay.classList.add('hidden');
    combatFeedbackEl.classList.add('hidden');
    hudStatusTrigger.classList.add('hidden');
    hudLevelBox.classList.add('hidden');
    controlsLayer.classList.add('hidden');
    controlsHint.classList.add('hidden');
    titleScreen.classList.remove('hidden');
    scene.setSceneMode('title');
    refreshSaveUI();
  };

  // 7. Populate Settings Controls (Language, Volume, Mute)
  for (const lang of i18n.getLanguages()) {
    const opt = document.createElement('option');
    opt.value = lang.code;
    opt.textContent = lang.name;
    settingsLanguageSelect.appendChild(opt);
  }
  settingsLanguageSelect.value = i18n.getCurrentLanguage();

  const renderAudioSettings = () => {
    const cfg = settingsManager.getSettings();
    settingsVolumeRange.value = String(cfg.volume);
    settingsVolumeValue.textContent = `${cfg.volume}%`;
    settingsVolumeRange.classList.toggle('is-muted', cfg.muted);
    settingsMuteToggle.checked = cfg.muted;
    settingsMuteLabel.textContent = i18n.t(cfg.muted ? 'ui:settings.muteOn' : 'ui:settings.muteOff');
  };
  renderAudioSettings();

  settingsManager.onChange((next) => {
    audio.applySettings(next);
    renderAudioSettings();
  });

  settingsVolumeRange.addEventListener('input', () => {
    settingsManager.setVolume(Number(settingsVolumeRange.value));
  });
  settingsVolumeRange.addEventListener('change', () => audio.playUiClick());

  settingsMuteToggle.addEventListener('change', () => {
    settingsManager.setMuted(settingsMuteToggle.checked);
    if (!settingsMuteToggle.checked) audio.playUiClick();
  });

  settingsLanguageSelect.addEventListener('change', () => {
    audio.playUiClick();
    void i18n.setLanguage(settingsLanguageSelect.value).then(() => {
      const langName = i18n.getCurrentLanguageEntry()?.name ?? i18n.getCurrentLanguage();
      showToast(i18n.t('system:status.languageChanged', { language: langName }), 1800);
    });
  });

  btnClearSave.addEventListener('click', () => {
    audio.playUiClick();
    saveManager.clear();
    level = 0;
    xp = 0;
    skillPoints = 0;
    upgrades = createDefaultUpgradeLevels();
    scene.setActiveStudentName(activeStudent.canonicalName);
  scene.setPlayerStats(computeStudentStats(upgrades, activeSpecs));
    renderLevelHud();
    refreshSaveUI();
    showToast(i18n.t('system:status.saveCleared'), 1800);
  });

  // 8. Preload all .glb templates listed in BlueArchiveModels/Characters.md (Pure Unlit)
  const modelLoader = new ModelLoader();
  const manifest = await modelLoader.loadManifest();
  const manifestById = new Map(manifest.characters.map((c) => [c.id, c]));

  const preloadConfigs = CHARACTER_ROSTER.allModelEntries.map((entry) => {
    const fromManifest = manifestById.get(entry.id);
    return (
      fromManifest ?? {
        id: entry.id,
        nameKey: `ui:characters.${entry.id}`,
        modelPath: entry.modelPath,
        targetHeight: 1.55,
        rotationY: Math.PI,
      }
    );
  });

  const loadedModels = await Promise.all(preloadConfigs.map((cfg) => modelLoader.loadCharacter(cfg)));
  const activePlayerModel = loadedModels.find((m) => m.config.id === activeStudent.id) ?? loadedModels[0];
  if (activePlayerModel) {
    scene.setCharacter(activePlayerModel);
  }
  // Enemy clones disable GPU castShadow and use lightweight blob shadows for smooth mobile crowds
  scene.setEnemySpawner((modelId) =>
    modelLoader.spawnCharacterInstance(modelId, { castShadow: false }),
  );

  // 9. Title, Pause, Read-Only Stats View, Result & Level-Up Upgrade Actions
  refreshSaveUI();

  btnTitleStart.addEventListener('click', () => {
    audio.playUiClick();
    startFreshRun();
    showToast(i18n.t('system:status.newGameStarted'), 1800);
  });

  btnTitleContinue.addEventListener('click', () => {
    if (btnTitleContinue.disabled || !saveManager.hasSaveData()) {
      return;
    }
    const saved = saveManager.load();
    if (!saved || !saved.inProgress) {
      refreshSaveUI();
      return;
    }
    audio.playUiClick();
    level = saved.level;
    xp = saved.xp;
    skillPoints = saved.skillPoints;
    upgrades = saved.upgrades;
    launchSurvivorRun({
      kills: saved.kills,
      score: saved.score,
      elapsedSec: saved.elapsedSec,
      hp: saved.hp,
      ammo: saved.ammo,
    });
    showToast(i18n.t('system:status.gameResumed', { level: saved.level }), 1800);
  });

  // Top-Left Miyo HP Bar pauses gameplay
  hudStatusTrigger.addEventListener('click', (e) => {
    e.stopPropagation();
    audio.playUiClick();
    pauseGame();
  });

  // Pause Menu (Exact Order: Resume -> View Stats -> Restart -> Return to Title)
  btnPauseResume.addEventListener('click', () => {
    audio.playUiClick();
    resumeGame();
  });

  btnPauseStats.addEventListener('click', () => {
    audio.playUiClick();
    renderStatsViewModal();
    statsViewOverlay.classList.remove('hidden');
  });

  btnStatsViewClose.addEventListener('click', () => {
    audio.playUiClick();
    statsViewOverlay.classList.add('hidden');
  });

  btnPauseRestart.addEventListener('click', () => {
    audio.playUiClick();
    startFreshRun();
  });

  btnPauseTitle.addEventListener('click', () => {
    audio.playUiClick();
    returnToTitle();
  });

  // Result Overlay (No Upgrade Button — Survivor single-run)
  btnResultRetry.addEventListener('click', () => {
    audio.playUiClick();
    startFreshRun();
  });

  btnResultTitle.addEventListener('click', () => {
    audio.playUiClick();
    returnToTitle();
  });

  // Level-Up Upgrade Confirm -> Confirmation Dialog -> Commit & Resume Battle!
  btnUpgradeConfirm.addEventListener('click', () => {
    audio.playUiClick();
    const spent = Math.max(0, skillPoints - draftSkillPoints);
    confirmUpgradeMessage.textContent = i18n.t('ui:upgrade.confirmMessage', {
      spent,
      remaining: draftSkillPoints,
    });
    confirmUpgradeOverlay.classList.remove('hidden');
  });

  btnConfirmCancel.addEventListener('click', () => {
    audio.playUiClick();
    confirmUpgradeOverlay.classList.add('hidden');
  });

  btnConfirmOk.addEventListener('click', () => {
    audio.playUiClick();
    skillPoints = draftSkillPoints;
    upgrades = { ...draftUpgrades };
    scene.setPlayerStats(computeStudentStats(upgrades, activeSpecs));
    // Heal to full HP ONLY if the player explicitly spent 1 SP on "Heal HP"!
    if (draftHealFull) {
      scene.healToFull();
      draftHealFull = false;
    }
    persistActiveRun();

    confirmUpgradeOverlay.classList.add('hidden');
    upgradeOverlay.classList.add('hidden');
    levelUpUpgradeActive = false;
    isPaused = false;
    document.body.classList.add('is-playing');
    scene.setPaused(false);
    scene.setInputBlocked(false);
    showToast(i18n.t('system:status.upgradeSaved'), 1600);
  });

  btnTitleSettings.addEventListener('click', () => {
    audio.playUiClick();
    scene.setInputBlocked(true);
    refreshSaveUI();
    renderAudioSettings();
    settingsOverlay.classList.remove('hidden');
  });

  btnTitleAbout.addEventListener('click', () => {
    audio.playUiClick();
    aboutVersionNumber.textContent = GAME_VERSION;
    aboutOverlay.classList.remove('hidden');
  });

  btnSettingsClose.addEventListener('click', () => {
    audio.playUiClick();
    settingsOverlay.classList.add('hidden');
    if (inGameplay && !isPaused) {
      scene.setInputBlocked(false);
    }
  });

  btnAboutClose.addEventListener('click', () => {
    audio.playUiClick();
    aboutOverlay.classList.add('hidden');
  });

  // 10. Story Dialogue Overlay
  let storyIndex = 0;
  const renderStoryLine = () => {
    const chapter = i18n.getStoryChapter('prologue');
    if (!chapter || chapter.lines.length === 0) {
      storyOverlay.classList.add('hidden');
      if (inGameplay && !isPaused) scene.setInputBlocked(false);
      return;
    }
    const line = chapter.lines[storyIndex];
    dialogueSpeaker.textContent = line.speaker;
    dialogueProgress.textContent = `${chapter.title} (${storyIndex + 1} / ${chapter.lines.length})`;
    dialogueText.textContent = line.text;
  };

  btnStoryNext.addEventListener('click', () => {
    audio.playUiClick();
    const chapter = i18n.getStoryChapter('prologue');
    if (!chapter) return;
    if (storyIndex + 1 < chapter.lines.length) {
      storyIndex += 1;
      renderStoryLine();
    } else {
      storyOverlay.classList.add('hidden');
      if (inGameplay && !isPaused) scene.setInputBlocked(false);
    }
  });

  btnStoryClose.addEventListener('click', () => {
    audio.playUiClick();
    storyOverlay.classList.add('hidden');
    if (inGameplay && !isPaused) scene.setInputBlocked(false);
  });

  // 10.5. Native OTA Update Prompt (Asks player before downloading new version from GitHub)
  let pendingUpdate: AvailableUpdate | null = null;
  let isUpdatingBundle = false;

  const renderUpdatePrompt = (update: AvailableUpdate) => {
    updateMessage.textContent = i18n.t('ui:update.promptMessage', {
      current: update.currentDisplayVersion,
      latest: update.displayVersion,
    });
    updateCurrentVer.textContent = update.currentDisplayVersion;
    updateLatestVer.textContent = update.displayVersion;

    const sizeLabel = formatByteSizeMB(update.sizeBytes);
    if (sizeLabel) {
      updateSizeChip.textContent = i18n.t('ui:update.sizeLabel', { size: sizeLabel });
      updateSizeChip.classList.remove('hidden');
    } else {
      updateSizeChip.classList.add('hidden');
    }

    if (update.notes) {
      updateNotes.textContent = update.notes;
      updateNotes.classList.remove('hidden');
    } else {
      updateNotes.classList.add('hidden');
    }
  };

  const openUpdatePrompt = (update: AvailableUpdate) => {
    pendingUpdate = update;
    isUpdatingBundle = false;
    renderUpdatePrompt(update);
    updateProgressWrap.classList.add('hidden');
    updateProgressFill.style.width = '0%';
    updateProgressText.textContent = '0%';
    updateError.classList.add('hidden');
    btnUpdateLater.disabled = false;
    btnUpdateDownload.disabled = false;
    updateOverlay.classList.remove('hidden');
  };

  btnUpdateLater.addEventListener('click', () => {
    if (isUpdatingBundle) return;
    audio.playUiClick();
    updateOverlay.classList.add('hidden');
  });

  btnUpdateDownload.addEventListener('click', async () => {
    if (!pendingUpdate || isUpdatingBundle) return;
    audio.playUiClick();
    isUpdatingBundle = true;
    btnUpdateLater.disabled = true;
    btnUpdateDownload.disabled = true;
    updateError.classList.add('hidden');
    updateProgressWrap.classList.remove('hidden');
    updateProgressFill.style.width = '0%';
    updateProgressText.textContent = i18n.t('ui:update.downloading', { percent: 0 });

    try {
      await appUpdater.downloadAndApply(pendingUpdate, (percent) => {
        updateProgressFill.style.width = `${percent}%`;
        updateProgressText.textContent =
          percent >= 100
            ? i18n.t('ui:update.applying')
            : i18n.t('ui:update.downloading', { percent });
      });
    } catch (err) {
      console.warn('[AppUpdater] Update download failed:', err);
      isUpdatingBundle = false;
      btnUpdateLater.disabled = false;
      btnUpdateDownload.disabled = false;
      const reason =
        err instanceof Error
          ? err.message
          : typeof err === 'object' && err !== null && 'message' in err
            ? String((err as { message: unknown }).message)
            : '';
      const shortReason = reason.trim().slice(0, 140);
      updateError.textContent = shortReason
        ? `${i18n.t('ui:update.failed')} (${shortReason})`
        : i18n.t('ui:update.failed');
      updateError.classList.remove('hidden');
    }
  });

  // Check GitHub for a newer OTA bundle on native app startup (non-blocking)
  void appUpdater.checkForUpdate().then((available) => {
    if (available && !inGameplay) {
      openUpdatePrompt(available);
    }
  });

  // 11. Live Language Switch Listener
  i18n.onChange(() => {
    document.title = i18n.t('ui:game.title');
    settingsLanguageSelect.value = i18n.getCurrentLanguage();
    renderAudioSettings();
    if (!upgradeOverlay.classList.contains('hidden')) {
      renderUpgradeModal();
    }
    if (!statsViewOverlay.classList.contains('hidden')) {
      renderStatsViewModal();
    }
    if (lastResult && !resultOverlay.classList.contains('hidden')) {
      renderResultCard(lastResult);
    }
    if (!storyOverlay.classList.contains('hidden')) {
      renderStoryLine();
    }
    if (pendingUpdate && !updateOverlay.classList.contains('hidden')) {
      renderUpdatePrompt(pendingUpdate);
    }
  });

  // 12. Touch Reload Button (Manual Reload anytime; Auto-Reload when magazine empties)
  btnReload.addEventListener('click', () => {
    if (isPaused || levelUpUpgradeActive) return;
    scene.triggerReload();
  });

  // 13. PC Keyboard Controls (WASD Move, R Manual Reload, Esc/P Pause)
  const keyToMove: Record<string, 'up' | 'down' | 'left' | 'right'> = {
    KeyW: 'up',
    ArrowUp: 'up',
    KeyS: 'down',
    ArrowDown: 'down',
    KeyA: 'left',
    ArrowLeft: 'left',
    KeyD: 'right',
    ArrowRight: 'right',
  };

  const isBlockingModalOpen = () =>
    !settingsOverlay.classList.contains('hidden') ||
    !aboutOverlay.classList.contains('hidden') ||
    !storyOverlay.classList.contains('hidden') ||
    !resultOverlay.classList.contains('hidden') ||
    !upgradeOverlay.classList.contains('hidden') ||
    !confirmUpgradeOverlay.classList.contains('hidden') ||
    !updateOverlay.classList.contains('hidden');

  window.addEventListener('keydown', (e) => {
    if (!inGameplay || isBlockingModalOpen()) return;

    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (e.repeat) return;
      if (!statsViewOverlay.classList.contains('hidden')) {
        statsViewOverlay.classList.add('hidden');
        return;
      }
      if (isPaused) {
        resumeGame();
      } else {
        pauseGame();
      }
      return;
    }

    if (isPaused || levelUpUpgradeActive) return;

    if (e.repeat && e.code === 'KeyR') {
      return;
    }

    const dir = keyToMove[e.code];
    if (dir) {
      scene.setMoveDirection(dir, true);
    } else if (e.code === 'KeyR') {
      scene.triggerReload();
    }
  });

  window.addEventListener('keyup', (e) => {
    const dir = keyToMove[e.code];
    if (dir) {
      scene.setMoveDirection(dir, false);
    }
  });

  scene.start();
}

void bootstrap();
