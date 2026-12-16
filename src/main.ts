import './styles/main.css';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { OrientationManager } from './core/OrientationManager';
import { SaveManager } from './core/SaveManager';
import { SettingsManager } from './core/SettingsManager';
import { AudioManager } from './core/AudioManager';
import {
  computeMiyoStats,
  computeStatValue,
  createDefaultUpgradeLevels,
  formatStatValue,
  MIYO_UPGRADE_SPECS,
  UPGRADE_SPEC_BY_KEY,
  type MiyoUpgradeLevels,
  type UpgradeStatKey,
} from './core/CombatStats';
import { GAME_VERSION } from './core/VersionInfo';
import { I18nManager } from './i18n/I18nManager';
import { ModelLoader, type LoadedCharacter } from './game/ModelLoader';
import {
  ShooterScene,
  type CombatFeedbackEvent,
  type StageResultSummary,
} from './game/ShooterScene';
import { VirtualJoystick } from './ui/VirtualJoystick';
import { AimFirePad } from './ui/AimFirePad';

function registerPwaServiceWorker(): void {
  if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('./sw.js')
        .then((reg) => {
          // Check for new deployments whenever the user reopens the installed Home Screen PWA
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
}

async function bootstrap(): Promise<void> {
  registerPwaServiceWorker();

  const viewport = document.getElementById('game-viewport')!;
  const damageVignette = document.getElementById('damage-vignette')!;

  // Title Screen Elements (Upgrade button intentionally hidden from Title Screen)
  const titleScreen = document.getElementById('title-screen')!;
  const btnTitleStart = document.getElementById('btn-title-start') as HTMLButtonElement;
  const btnTitleContinue = document.getElementById('btn-title-continue') as HTMLButtonElement;
  const btnTitleSettings = document.getElementById('btn-title-settings') as HTMLButtonElement;
  const btnTitleAbout = document.getElementById('btn-title-about') as HTMLButtonElement;

  // Gameplay Minimal Floating HUD & Controls
  const crosshair = document.getElementById('crosshair')!;
  const combatFeedbackEl = document.getElementById('combat-feedback')!;
  const hudStatusTrigger = document.getElementById('hud-status-trigger') as HTMLButtonElement;
  const enemyHud = document.getElementById('enemy-hud')!;
  const controlsLayer = document.getElementById('controls-layer')!;
  const controlsHint = document.getElementById('controls-hint')!;
  const statHp = document.getElementById('stat-hp')!;
  const statHpPill = statHp.closest('.stat-hp')!;
  const statScore = document.getElementById('stat-score')!;
  const enemyHpText = document.getElementById('enemy-hp-text')!;
  const enemyHpFill = document.getElementById('enemy-hp-fill') as HTMLElement;
  const joystickEl = document.getElementById('virtual-joystick')!;
  const btnCoverToggle = document.getElementById('btn-cover-toggle') as HTMLButtonElement;
  const aimFirePadEl = document.getElementById('aim-fire-pad')!;
  const btnReload = document.getElementById('btn-reload') as HTMLButtonElement;
  const statAmmo = document.getElementById('stat-ammo')!;
  const toastEl = document.getElementById('system-toast')!;

  // Pause Overlay Elements
  const pauseOverlay = document.getElementById('pause-overlay')!;
  const btnPauseResume = document.getElementById('btn-pause-resume') as HTMLButtonElement;
  const btnPauseRestart = document.getElementById('btn-pause-restart') as HTMLButtonElement;
  const btnPauseTitle = document.getElementById('btn-pause-title') as HTMLButtonElement;

  // Result Overlay Elements
  const resultOverlay = document.getElementById('result-overlay')!;
  const resultTitle = document.getElementById('result-title')!;
  const resultScore = document.getElementById('result-score')!;
  const resultHp = document.getElementById('result-hp')!;
  const resultSpEarned = document.getElementById('result-sp-earned')!;
  const resultSpTotal = document.getElementById('result-sp-total')!;
  const btnResultUpgrade = document.getElementById('btn-result-upgrade') as HTMLButtonElement;
  const btnResultRetry = document.getElementById('btn-result-retry')!;
  const btnResultTitle = document.getElementById('btn-result-title')!;

  // Upgrade Modal Elements (shown only after clearing a stage)
  const upgradeOverlay = document.getElementById('upgrade-overlay')!;
  const upgradeSpCount = document.getElementById('upgrade-sp-count')!;
  const upgradeList = document.getElementById('upgrade-list')!;
  const btnUpgradeClose = document.getElementById('btn-upgrade-close')!;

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

  // Persistent Player Progression State (Skill Points + 9 Upgrade Levels)
  const initialSave = saveManager.load();
  let skillPoints = initialSave?.skillPoints ?? 0;
  let upgrades: MiyoUpgradeLevels = initialSave?.upgrades ?? createDefaultUpgradeLevels();
  let stageWins = initialSave?.stageWins ?? 0;

  let toastTimer = 0;
  const showToast = (message: string, durationMs = 2000) => {
    toastEl.textContent = message;
    toastEl.classList.remove('hidden');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.classList.add('hidden');
    }, durationMs);
  };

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

  // 3. Save UI Helper
  const refreshSaveUI = () => {
    const hasSave = saveManager.hasSaveData();
    btnTitleContinue.disabled = !hasSave;
    btnTitleContinue.setAttribute('aria-disabled', String(!hasSave));
    btnTitleContinue.classList.toggle('is-disabled', !hasSave);
    btnClearSave.classList.toggle('hidden', !hasSave);
  };

  // 4. Initialize 3D Street Shooter Scene (Miyo vs AI Shiroko, Pure Unlit)
  const MIYO_CHARACTER_ID = 'miyo';
  const SHIROKO_CHARACTER_ID = 'shiroko';
  let inGameplay = false;
  let isPaused = false;
  let currentCover = false;
  let canUseCover = false;
  let lastResult: StageResultSummary | null = null;

  const syncCoverButton = () => {
    const available = currentCover || canUseCover;
    btnCoverToggle.disabled = !available;
    btnCoverToggle.setAttribute('aria-disabled', String(!available));
    btnCoverToggle.classList.toggle('is-unavailable', !available);
    btnCoverToggle.classList.toggle('is-cover-active', currentCover);
    btnCoverToggle.setAttribute(
      'aria-label',
      i18n.t(currentCover ? 'ui:buttons.standUp' : 'ui:buttons.cover'),
    );
  };

  const renderResultCard = (summary: StageResultSummary) => {
    const titleKey =
      summary.rank === 'victory'
        ? 'ui:result.victoryTitle'
        : summary.rank === 'defeat'
          ? 'ui:result.defeatTitle'
          : 'ui:result.mediocreTitle';
    resultTitle.textContent = i18n.t(titleKey);
    resultTitle.classList.toggle('rank-mediocre', summary.rank === 'mediocre');
    resultTitle.classList.toggle('rank-defeat', summary.rank === 'defeat');
    resultScore.textContent = String(summary.score);
    resultHp.textContent = `${summary.hp} / ${summary.maxHp}`;
    resultSpEarned.textContent = `+${summary.earnedSkillPoints} SP`;
    resultSpTotal.textContent = `${skillPoints} SP`;

    // Character Upgrade appears ONLY after the player clears a stage (hidden on Defeat)
    btnResultUpgrade.classList.toggle('hidden', summary.rank === 'defeat');
  };

  const persistProgress = () => {
    const snap = scene.getStateSnapshot();
    saveManager.save({
      score: snap.score,
      hits: snap.hits,
      ammo: snap.ammo,
      characterId: MIYO_CHARACTER_ID,
      skillPoints,
      upgrades,
      stageWins,
    });
    refreshSaveUI();
  };

  const scene = new ShooterScene(viewport, {
    onAmmoChange: (ammo, _maxAmmo, reloading, coolingDown) => {
      statAmmo.textContent = reloading ? '...' : String(ammo);
      btnReload.classList.toggle('is-empty', ammo === 0);
      btnReload.classList.toggle('is-reloading', reloading);
      crosshair.classList.toggle('is-cd', reloading || coolingDown);
      aimFirePadEl.classList.toggle('is-cd', reloading || coolingDown);
    },
    onHpChange: (hp, maxHp) => {
      statHp.textContent = `${hp} / ${maxHp}`;
      statHpPill.classList.toggle('is-low', hp <= maxHp * 0.35);
    },
    onEnemyHudChange: (enemy) => {
      const pct = Math.max(0, Math.min(100, (enemy.hp / Math.max(1, enemy.maxHp)) * 100));
      enemyHpFill.style.width = `${pct.toFixed(1)}%`;
      enemyHpText.textContent = `${enemy.hp} / ${enemy.maxHp}`;
    },
    onScoreChange: (score) => {
      statScore.textContent = String(score);
    },
    onCoverChange: (inCover) => {
      currentCover = inCover;
      syncCoverButton();
    },
    onCoverProximityChange: (nearCover) => {
      canUseCover = nearCover;
      syncCoverButton();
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
    onReloadStart: () => {
      audio.playReload();
      showToast(i18n.t('system:status.reloading'), 1500);
    },
    onReloadComplete: (ammo, maxAmmo) => {
      showToast(i18n.t('system:status.reloaded', { ammo, maxAmmo }), 1300);
      if (inGameplay) persistProgress();
    },
    onStageFinished: (summary) => {
      inGameplay = false;
      isPaused = false;
      skillPoints += summary.earnedSkillPoints;
      if (summary.rank !== 'defeat') {
        stageWins += 1;
      }
      lastResult = summary;
      persistProgress();

      document.body.classList.remove('is-playing');
      scene.setPaused(false);
      scene.setInputBlocked(true);
      joystick.reset();
      aimFirePad.reset();
      pauseOverlay.classList.add('hidden');
      crosshair.classList.add('hidden');
      combatFeedbackEl.classList.add('hidden');
      hudStatusTrigger.classList.add('hidden');
      enemyHud.classList.add('hidden');
      controlsLayer.classList.add('hidden');
      controlsHint.classList.add('hidden');
      renderResultCard(summary);
      resultOverlay.classList.remove('hidden');
    },
  });

  scene.setPlayerStats(computeMiyoStats(upgrades));

  // Bottom-left Circular Orb Joystick
  const joystick = new VirtualJoystick(joystickEl, (x, y) => {
    scene.setJoystickVector(x, y);
  });

  // Bottom-right Circular Aim/Fire Pad (Hold/Drag = Aim, Quick Tap & Release = Fire)
  const aimFirePad = new AimFirePad(aimFirePadEl, {
    onAimDelta: (dx, dy) => scene.applyLookDelta(dx, dy, true),
    onQuickTapFire: () => scene.triggerFire(),
  });

  scene.updateViewport(orientation.getMetrics());
  orientation.onChange((metrics) => {
    scene.updateViewport(metrics);
  });

  // 5. Pause & Resume System (Top-Left Click + Auto-Pause on Screen Off / App Switch)
  const pauseGame = () => {
    if (!inGameplay || isPaused) return;
    isPaused = true;
    document.body.classList.remove('is-playing');
    joystick.reset();
    aimFirePad.reset();
    scene.setPaused(true);
    scene.setInputBlocked(true);
    pauseOverlay.classList.remove('hidden');
  };

  const resumeGame = () => {
    if (!inGameplay || !isPaused) return;
    isPaused = false;
    pauseOverlay.classList.add('hidden');
    document.body.classList.add('is-playing');
    scene.setPaused(false);
    scene.setInputBlocked(false);
    scene.requestDesktopPointerLock();
  };

  // Auto-pause whenever phone screen locks or PC switches apps / tabs
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && inGameplay && !isPaused) {
      pauseGame();
    }
  });
  window.addEventListener('blur', () => {
    if (inGameplay && !isPaused) {
      pauseGame();
    }
  });
  window.addEventListener('pagehide', () => {
    if (inGameplay && !isPaused) {
      pauseGame();
    }
  });
  if (Capacitor.isNativePlatform()) {
    CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive && inGameplay && !isPaused) {
        pauseGame();
      }
    }).catch(() => {});
  }

  // 6. Screen Transition Helpers (Title <-> Gameplay <-> Result)
  const enterGameplay = () => {
    orientation.tryLockWebLandscape();
    inGameplay = true;
    isPaused = false;
    lastResult = null;
    document.body.classList.add('is-playing');
    titleScreen.classList.add('hidden');
    pauseOverlay.classList.add('hidden');
    resultOverlay.classList.add('hidden');
    upgradeOverlay.classList.add('hidden');
    crosshair.classList.remove('hidden');
    hudStatusTrigger.classList.remove('hidden');
    enemyHud.classList.remove('hidden');
    controlsLayer.classList.remove('hidden');
    controlsHint.classList.remove('hidden');
    scene.setSceneMode('playing');
    scene.setPaused(false);
    scene.setInputBlocked(false);
    scene.requestDesktopPointerLock();
    syncCoverButton();
  };

  const returnToTitle = () => {
    if (inGameplay) persistProgress();
    inGameplay = false;
    isPaused = false;
    lastResult = null;
    document.body.classList.remove('is-playing');
    scene.setPaused(false);
    scene.setInputBlocked(false);
    joystick.reset();
    aimFirePad.reset();
    pauseOverlay.classList.add('hidden');
    storyOverlay.classList.add('hidden');
    resultOverlay.classList.add('hidden');
    upgradeOverlay.classList.add('hidden');
    crosshair.classList.add('hidden');
    combatFeedbackEl.classList.add('hidden');
    hudStatusTrigger.classList.add('hidden');
    enemyHud.classList.add('hidden');
    controlsLayer.classList.add('hidden');
    controlsHint.classList.add('hidden');
    titleScreen.classList.remove('hidden');
    scene.setSceneMode('title');
    refreshSaveUI();
  };

  // 7. Upgrade Modal Renderer (Accessible after clearing a stage)
  const renderUpgradeModal = () => {
    upgradeSpCount.textContent = String(skillPoints);
    upgradeList.innerHTML = '';
    const unitLabel = i18n.t('ui:upgrade.unitDistance');

    for (const spec of MIYO_UPGRADE_SPECS) {
      const level = upgrades[spec.key];
      const isMax = level >= spec.maxLevel;
      const curVal = computeStatValue(spec, level);
      const nextVal = isMax ? curVal : computeStatValue(spec, level + 1);
      const pct = Math.round((level / spec.maxLevel) * 100);

      const card = document.createElement('div');
      card.className = 'upgrade-item';

      const curText = formatStatValue(spec, curVal, unitLabel);
      const nextText = isMax ? i18n.t('ui:upgrade.maxBadge') : `→ ${formatStatValue(spec, nextVal, unitLabel)}`;

      card.innerHTML = `
        <div class="upgrade-item-top">
          <span class="upgrade-item-name">${i18n.t(`ui:upgrade.stats.${spec.key}.name`)}</span>
          <span class="upgrade-item-lv">Lv.${level} / ${spec.maxLevel}</span>
        </div>
        <p class="upgrade-item-desc">${i18n.t(`ui:upgrade.stats.${spec.key}.desc`)}</p>
        <div class="upgrade-bar"><div class="upgrade-bar-fill" style="width:${pct}%"></div></div>
        <div class="upgrade-item-bottom">
          <span class="upgrade-item-val">${curText} <span class="upgrade-item-next">${nextText}</span></span>
          <button class="btn-upgrade-plus" type="button" data-stat="${spec.key}" ${
            isMax || skillPoints <= 0 ? 'disabled' : ''
          }>${isMax ? i18n.t('ui:upgrade.maxBadge') : '+1'}</button>
        </div>
      `;

      const plusBtn = card.querySelector<HTMLButtonElement>('.btn-upgrade-plus');
      plusBtn?.addEventListener('click', () => {
        const key = spec.key as UpgradeStatKey;
        const statSpec = UPGRADE_SPEC_BY_KEY[key];
        if (skillPoints <= 0 || upgrades[key] >= statSpec.maxLevel) return;
        audio.playUiClick();
        skillPoints -= 1;
        upgrades = { ...upgrades, [key]: upgrades[key] + 1 };
        scene.setPlayerStats(computeMiyoStats(upgrades));
        persistProgress();
        renderUpgradeModal();
        if (lastResult && !resultOverlay.classList.contains('hidden')) {
          renderResultCard(lastResult);
        }
      });

      upgradeList.appendChild(card);
    }
  };

  // 8. Populate Settings Controls (Language, Volume, Mute)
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
    skillPoints = 0;
    upgrades = createDefaultUpgradeLevels();
    stageWins = 0;
    scene.setPlayerStats(computeMiyoStats(upgrades));
    refreshSaveUI();
    showToast(i18n.t('system:status.saveCleared'), 1800);
  });

  // 9. Load Miyo.glb & Shiroko.glb Character Models (Pure Unlit)
  const modelLoader = new ModelLoader();
  const manifest = await modelLoader.loadManifest();
  const miyoConfig =
    manifest.characters.find((c) => c.id === MIYO_CHARACTER_ID) ?? manifest.characters[0];
  const shirokoConfig = manifest.characters.find((c) => c.id === SHIROKO_CHARACTER_ID);

  const [loadedMiyo, loadedShiroko]: [LoadedCharacter | null, LoadedCharacter | null] =
    await Promise.all([
      miyoConfig ? modelLoader.loadCharacter(miyoConfig) : Promise.resolve(null),
      shirokoConfig ? modelLoader.loadCharacter(shirokoConfig) : Promise.resolve(null),
    ]);

  if (loadedMiyo) {
    scene.setCharacter(loadedMiyo);
  }
  if (loadedShiroko) {
    scene.setEnemyCharacter(loadedShiroko);
  }

  // 10. Title Screen, Pause Menu, Result Screen & Modal Button Actions
  refreshSaveUI();

  btnTitleStart.addEventListener('click', () => {
    audio.playUiClick();
    scene.setPlayerStats(computeMiyoStats(upgrades));
    scene.resetProgress();
    enterGameplay();
    persistProgress();
    showToast(i18n.t('system:status.newGameStarted'), 1800);
  });

  btnTitleContinue.addEventListener('click', () => {
    if (btnTitleContinue.disabled || !saveManager.hasSaveData()) {
      return;
    }
    const saved = saveManager.load();
    if (!saved) {
      refreshSaveUI();
      return;
    }
    audio.playUiClick();
    skillPoints = saved.skillPoints;
    upgrades = saved.upgrades;
    stageWins = saved.stageWins;
    scene.setPlayerStats(computeMiyoStats(upgrades));
    scene.resetProgress({
      score: saved.score,
      hits: saved.hits,
      ammo: saved.ammo,
    });
    enterGameplay();
    showToast(i18n.t('system:status.gameResumed', { score: saved.score }), 2000);
  });

  // Top-Left HP & Score cluster pauses the game when clicked/tapped
  hudStatusTrigger.addEventListener('click', (e) => {
    e.stopPropagation();
    audio.playUiClick();
    pauseGame();
  });

  // 3 Centered Fluorescent Green Pause Buttons
  btnPauseResume.addEventListener('click', () => {
    audio.playUiClick();
    resumeGame();
  });

  btnPauseRestart.addEventListener('click', () => {
    audio.playUiClick();
    scene.setPlayerStats(computeMiyoStats(upgrades));
    scene.resetProgress();
    enterGameplay();
    persistProgress();
  });

  btnPauseTitle.addEventListener('click', () => {
    audio.playUiClick();
    returnToTitle();
  });

  btnResultUpgrade.addEventListener('click', () => {
    audio.playUiClick();
    renderUpgradeModal();
    upgradeOverlay.classList.remove('hidden');
  });

  btnUpgradeClose.addEventListener('click', () => {
    audio.playUiClick();
    upgradeOverlay.classList.add('hidden');
  });

  btnResultRetry.addEventListener('click', () => {
    audio.playUiClick();
    scene.setPlayerStats(computeMiyoStats(upgrades));
    scene.resetProgress();
    enterGameplay();
    persistProgress();
  });

  btnResultTitle.addEventListener('click', () => {
    audio.playUiClick();
    returnToTitle();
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

  // 11. Story Dialogue Overlay (kept available for future chapter triggers)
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

  // 12. Live Language Switch Listener
  i18n.onChange(() => {
    document.title = i18n.t('ui:game.title');
    settingsLanguageSelect.value = i18n.getCurrentLanguage();
    renderAudioSettings();
    syncCoverButton();
    if (!upgradeOverlay.classList.contains('hidden')) {
      renderUpgradeModal();
    }
    if (lastResult && !resultOverlay.classList.contains('hidden')) {
      renderResultCard(lastResult);
    }
    if (!storyOverlay.classList.contains('hidden')) {
      renderStoryLine();
    }
  });

  // 13. Touch Action Sub-Buttons (Blue Cover Circle & Green Reload Circle)
  btnCoverToggle.addEventListener('click', () => {
    if (btnCoverToggle.disabled || isPaused) return;
    audio.playUiClick();
    scene.toggleCover();
  });

  btnReload.addEventListener('click', () => {
    if (isPaused) return;
    scene.triggerReload();
  });

  // 14. PC Keyboard Controls (including Escape / P for Pause toggle)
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

  const isModalOpen = () =>
    !settingsOverlay.classList.contains('hidden') ||
    !aboutOverlay.classList.contains('hidden') ||
    !storyOverlay.classList.contains('hidden') ||
    !resultOverlay.classList.contains('hidden') ||
    !upgradeOverlay.classList.contains('hidden');

  window.addEventListener('keydown', (e) => {
    if (!inGameplay || isModalOpen()) return;

    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (e.repeat) return;
      if (isPaused) {
        resumeGame();
      } else {
        pauseGame();
      }
      return;
    }

    if (isPaused) return;

    if (e.repeat && (e.code === 'KeyC' || e.code === 'KeyE' || e.code === 'KeyR')) {
      return;
    }

    const dir = keyToMove[e.code];
    if (dir) {
      scene.setMoveDirection(dir, true);
    } else if (e.code === 'KeyC' || e.code === 'KeyE') {
      scene.toggleCover();
    } else if (e.code === 'Space') {
      e.preventDefault();
      scene.triggerFire();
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
