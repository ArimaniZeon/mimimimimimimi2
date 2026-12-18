# Changelog — Mimimimimimimi! II

Version format: **`Ver.X-Y-Z`** (`X` = Major update, `Y` = Minor feature update, `Z` = Patch / bugfix)

---

## Ver.2-5-0 (2026-12-18) — Minor Update (3 Hoshino Forms, Boss Cascade Reinforcements & 5s Weak1 Cadence)
- **Added 3 Takanashi Hoshino Forms from `Characters.md`**: Bundled and wired `Hoshino.glb` (`Elite2`), `Hoshino (Battle).glb` (`Elite3`, prefixed `01_`/`02_` clip resolution), and `Hoshino (Terror).glb` (`Boss2`) into `public/assets/models/characters/` and `manifest.json`.
- **Combined Single-Clip Attack Support (`Normal_Attack_Start_Ing_End`)**: Parsed `Hoshino (Terror)`'s combined attack animation and exact fire timestamps (`1.923s, 2.72s, 3.02s, 3.43s, 4.43s`) directly from `Characters.md` so all 5 shots fire frame-accurately inside a single attack cycle, and updated enemy ammo accounting to consume 1 round per attack burst (so 3-round burst weapons fire all 4–5 shots per attack).
- **Boss Reinforcement Cascade & Slower 5s Weak1 Cadence**: Extended the cascade spawner so every 4 `Weak3` summons 1 random `Elite` and every 4 `Elite` summons 1 random `Boss` (pooled across `Boss1..Boss3`, concurrent cap 1), while slowing the base `Weak1` spawn interval from `3.0s` to `5.0s`.

## Ver.2-4-3 (2026-12-18) — Slower Weak1 Spawn Cadence & Temporarily Hide Sensei NPC
- **Slowed Weak1 Enemy Spawn Interval**: Adjusted `CASCADE_SPAWN_CONFIG.weak1IntervalSec` from `2.0s` to `3.0s` so enemy waves pace more comfortably.
- **Temporarily Hid Sensei NPC From Battlefield**: Added `ENABLE_SENSEI_IN_BATTLE = false` in `ShooterScene` to keep the `SenseiNpc` module preserved while not deploying Sensei onto the battlefield for now.

## Ver.2-4-2 (2026-12-18) — Android OTA Update Download Fix
- **Fixed Android In-App OTA Download Failure (`Checksum required`)**: `@capgo/capacitor-updater` v7.54+ strictly requires a lowercase SHA-256 hex `checksum` when downloading single-ZIP OTA bundles and rejects requests before making any network call if omitted. Updated `scripts/generate-update-manifest.mjs` to compute and publish the SHA-256 `checksum` of `web-bundle.zip` inside `update-manifest.json`, and updated `src/core/AppUpdater.ts` to validate and pass `checksum` to `CapacitorUpdater.download(...)`.
- **Disabled PWA Service Worker Inside Native Android WebView & Improved Update Error Diagnostics**: Prevented `sw.js` from registering (and cleaned up any legacy SW) inside Capacitor Android so OTA bundle reloads never hit stale SW caches, and surfaced concise native error messages when an update fails.

## Ver.2-4-1 (2026-12-18) — Fullscreen Landscape UI, Obstacle LOS Firing & Sensei NPC
- **True Fullscreen Landscape UI (Removed Top/Bottom Pink Bars)**: Replaced the pink `#f9a3c1` theme color with `#0e1729`, switched PWA manifest display mode to `fullscreen` with Web Fullscreen API fallback on mobile gestures, disabled Capacitor Android 15 edge-to-edge margin shrinking (`adjustMarginsForEdgeToEdge: 'disable'`), and configured native Android immersive fullscreen + `displayCutout` (`shortEdges`/`always`) with dynamic left/right safe cutout offsets so the 3D viewport fills the entire screen while keeping left/right buttons clear of the front camera.
- **Cleaned Up Stat Description (`每發射擊彈數`)**: Removed internal animation clip name `Normal_Attack_Ing` from `shotsPerAttack` descriptions across all 5 languages.
- **Smoothed Enemy Spawn Pacing**: Adjusted `Weak1` spawn interval from `1.0s` to `2.0s` in `CASCADE_SPAWN_CONFIG` so enemy crowds are less overwhelming.
- **Line-of-Sight Obstacle Check for Shooting**: Added dual-height obstacle ray checks (muzzle & low-cover height) so neither the player nor enemies fire when walls, covers, or street obstacles block line of sight — preventing wasted ammo and prompting blocked enemies to flank around obstacles.
- **Added "Sensei" (老師) Wandering NPC**: Created `SenseiNpc` with zero attack/defense stats, a simple cylinder body + spherical head with a taped paper sheet displaying the Sensei portrait illustration (`public/assets/textures/sensei-portrait.png`), slowly wandering around the shopping district while avoiding obstacles.

## Ver.2-4-0 (2026-12-17) — Minor Update (7 New Mob Enemies, Cascade Spawner & Pause Stats Layer Fix)
- **7 New Mob Enemies Added from `Characters.md`**: Bundled and wired `JTF Mob.glb` (`Weak1`), `Genbu Store Mob (AR).glb` / `Genbu Store Mob (MG).glb` / `Genryumon Mob (HG).glb` / `Genryumon Mob (AR).glb` (`Weak2`), and `Genbu Store Mob (SG).glb` / `Genryumon Mob (MG).glb` (`Weak3`) with body-based height normalization, while cleanly ignoring the new `### 角色特性 ###` subsection for now.
- **Cascade Enemy Spawn Cadence**: Switched endless spawning to a 1-second cascade: 1 random `Weak1` every 1s → every 4 `Weak1` spawns +1 random `Weak2` → every 4 `Weak2` spawns +1 random `Weak3` → every 4 `Weak3` spawns +1 random `Elite` (pooled across `Elite1..3`, excluding the active playable Student).
- **Pause "View Stats" Layer Fix**: Fixed CSS cascade ordering so `.overlay.stats-view-overlay` (`z-index: 60`) renders cleanly on top of `.pause-overlay` (`z-index: 45`) instead of being hidden behind the pause menu.
- **GitHub Actions Android APK Build & Interactive Web OTA Hot-Update**: Added `.github/workflows/build-android.yml` generating version-stamped Android APK artifacts (`Mimimimi2-Ver.X-Y-Z.apk`, `versionName`/`versionCode` synced from `package.json`) without creating GitHub Releases, hosted `web-bundle.zip` + `update-manifest.json` via GitHub Pages, and integrated `@capgo/capacitor-updater` manual-mode startup update checks that ask the player before downloading and applying updates with a live progress bar.

## Ver.2-3-0 (2026-12-17) — Minor Update (Unified Characters.md Roster, Multi-Shot & Manual Reload)
- **Unified Character Roster (`BlueArchiveModels/Characters.md`)**: Parsed `BlueArchiveModels/Characters.md` live via `CharacterRoster.ts` as the single source of truth for playable `[Student]` characters and `[Weak1..3]` / `[Elite1..3]` / `[Boss1..3]` enemies (including localized names, `.glb` paths, and stats). Automatically excludes any enemy matching the currently selected Student's name (so `Sakurai Miyo` in `Elite1` does not spawn as an enemy while playing Miyo).
- **Updated Combat Math & Multi-Shot (`shotsPerAttack`)**: Updated critical hit damage formula to `Base Attack + Attack × Crit Damage%` (`100%` = 2×, `200%` = 3×, `500%` = 6×) and added `shotsPerAttack` (`每發射擊彈數`) controlling how many dense bullets fire inside `Normal_Attack_Ing` before `Normal_Attack_End` (Miyo: `1` locked; Shiroko: `3`-round rapid burst!).
- **Level-Up Panel Redesign (Heal Option + Split Sections)**: Removed automatic HP restore on level-up; added a top **「回復血量」** option (costs 1 SP to restore full HP), split upgrades clearly into **「角色能力」** and **「武器能力」**, and displayed non-upgradeable stats (`每發射擊彈數: 1發 / 1發 / -`) as locked items.
- **Manual Reload Only**: Removed automatic reloading when the magazine empties so players tactically duck behind street obstacles or into narrow alleys before manually tapping Reload (`R`).

## Ver.2-2-2 (2026-12-17) — Difficulty Balance
- **Gentle 5-Level Enemy HP Scaling**: Rebalanced base enemy HP across all 9 tiers closer to original character values (`Weak1~3`: `10/15/20`, `Elite1~3`: `40/60/80`, `Boss1~3`: `100/150/200`) and switched endless level scaling to a gentle **5-level bracket**: first 5 levels (`LV 0–4`) stay at `1.0x` base settings, and every 5 levels thereafter increases HP (and matching EXP/Score) by only `+0.1x` (`LV 5–9: 1.1x`, `LV 10–14: 1.2x`, ...).

## Ver.2-2-1 (2026-12-17) — Map Size Tuning
- **Resized 「十字商店街」 (Crossroad Shopping District) to `200 × 200`**: Compacted the reusable shopping district map from `500 × 500` to `200 × 200` units (`-100..+100`, playable bounds `-96..+96`) with 4×4 shop blocks & traversable narrow alleys per quadrant, Torii gates at `±62`, and tightened enemy proximity recycling (`64` units) for tighter combat pacing and even higher mobile performance.

## Ver.2-2-0 (2026-12-17) — Minor Update (9-Tier Endless Level-Driven Survival)
- **Level-Up Rebalance (+1 SP & Full HP Restore)**: Reduced Skill Points per level-up from `5` to `1`, and leveling up now restores Miyo's HP to 100% (including any Max HP newly added in the level-up upgrade modal).
- **9-Tier Enemy Strength Table**: Subdivided enemies into `Weak1 (10)`, `Weak2 (20)`, `Weak3 (30)`, `Elite1 (60)`, `Elite2 (80)`, `Elite3 (100)`, `Boss1 (300)`, `Boss2 (400)`, and `Boss3 (500)` with matching EXP & Score rewards, escalating HP/combat power, and distinct ground rank rings.
- **Endless Level-Driven Spawner (No Waves, 20/5/1 Caps)**: Removed wave banners and wave limits. Starting from `LV. 0` (`Weak1` only), `LV. 1` spawns `1 Weak2` per `2 Weak1`, `LV. 2` spawns `1 Weak3` per `4 Weak1 + 2 Weak2`, `LV. 3` adds `Elite1`, and difficulty scales endlessly upward (with simultaneous caps strictly limited to **20 Weak**, **5 Elite**, and **1 Boss** for smooth mobile performance).

## Ver.2-1-0 (2026-12-17) — Minor Update (Crossroad Shopping District & Level/EXP System)
- **New 500×500 Reusable Map Asset — 「十字商店街」 (`crossroad_shopping_district`)**: Built an expansive 500×500-unit urban shopping district centered on a four-way zebra crosswalk intersection with straight N/S/E/W avenues, rows of Japanese shops/awnings/lanterns/signs (`THREE.InstancedMesh`), traversable narrow alleys weaving through all four city quadrants, and an O(1) `SpatialObstacleGrid` registered in `MapRegistry.ts` for reuse across future modes.
- **Level & EXP System (Score Removed)**: Removed Score completely; top-right HUD now displays Miyo's **Level & EXP progress bar**. Weak enemies (`Trinity Mob`, `20 XP`) yield low EXP while strong bosses (`Sunaookami Shiroko`, `120 XP`) yield high EXP via an extensible `EnemyTier` profile system.
- **Automatic Level-Up Upgrade Panel (+5 SP)**: Every level-up automatically pauses combat, awards `+5` Skill Points, and pops up the Character Upgrade modal; confirming saves & immediately resumes battle. Result screen no longer shows an Upgrade button and only appears when the single continuous Survivor run ends.
- **Pause Screen "View Stats" (`查看能力`)**: Inserted a 4th fluorescent-green button (`查看能力`) between `回到遊戲` and `重新開局`, opening a read-only stats modal displaying Miyo's current Level/EXP, unspent Skill Points, and all 9 stats (upgrades occur only on level-up).
- **Single-Map Survivor Flow & Crowd Performance**: Abolished multi-stage select & branching screens in favor of one continuous 5-wave escalating Survivor run across the 500×500 Crossroad Shopping District, with enemy blob shadows and distance Animation LOD for smooth mobile framerates.

## Ver.2-0-1 (2026-12-17) — Bugfix
- **Fixed Auto-Fire Blocked During Movement**: Previously holding the left joystick to walk/dodge cancelled `attack_start`/`attack_delay` and skipped auto-fire until the player completely stopped (often behind an obstacle). Now Miyo automatically engages any reinforcement enemy in `maxRange` even while moving/kiting, firing reliably in the open or point-blank while letting the player run with `Move_Ing` during `attack_delay` cooldown.
- **Continuous 360° Right Camera Joystick**: Converted the bottom-right camera circle from a finite swipe pad to a continuous analog joystick — holding left or right keeps rotating the camera smoothly 360° until released.

## Ver.2-0-0 (2026-12-17) — Major Update (Survivor-Like Mode)
- **Genre Shift to 3D Survivor-Like Action Shooter**: Removed cover/crouch/kneel mechanics and the left-side blue Cover button; kept only 3 spaced street obstacles for open kiting (approaching them never triggers crouching).
- **Auto-Aim & Auto-Fire Combat**: Miyo automatically locks onto the closest alive enemy within `maxRange` (with a glowing mint-green ground lock ring) and fires automatically using the full original animation chain (`Normal_Attack_Start → Normal_Attack_Ing → Normal_Attack_Delay → Normal_Attack_End`). Moving with the joystick responsively interrupts to dodge bullets.
- **Auto & Manual Reload**: Automatically triggers `Normal_Reload` when the magazine runs dry; the green circular Reload button (and `R` key) remains available for early manual reloads.
- **Camera-Only Right Orb**: Converted the bottom-right circle strictly to camera orbit/view control and removed the manual red shooting crosshair.

## Ver.1-2-1 (2026-12-16) — Bugfix
- **Fixed Trinity Mob Hitbox Desync Bug**: `ModelLoader.normalizeModel` previously centered X/Z on the raw mesh bounding box, which shifted `Trinity_Mob.glb` by `-0.564m` off-center (outside its `0.44m` hitbox!) due to baked off-axis phone/bag props in `NP0024_Body`. Now centers strictly on the character's pelvis bone (`Bip001`), aligning the visual body 1:1 with the hitbox (`0, y, 0`).
- **Fixed Cover Invincibility & Camera Ray Reach**: Removed unconditional `shieldedByCover` invincibility so flanking/headshots register accurately via physical cover raycast, and added camera-offset slack to `raycaster.far` before exact muzzle-to-target `maxRange` checking.
- **Improved Stage 1 Wave 2 Reinforcement Pacing**: Wave 2 Trinity Mobs now appear sequentially (`1.2s` / `2.9s`) from whichever street end is **farther from the player** and visibly sprint down the street (with automatic cover sidestepping), giving players clear time to observe and prepare.

## Ver.1-2-0 (2026-12-16) — Minor Update
- **New Enemy & Stage 1 Three-Wave System**: Imported `Trinity Mob.glb` (HP 10, ATK 20, Crit 5%/50%, Speed 1x, Evasion 10%, Defense 5%, Ammo 30, Range 20) with `SkeletonUtils.clone` multi-instance support. Stage 1 (Japanese Street) now features 3 waves of Trinity Mobs (Wave 1: 1 across street; Wave 2: 2 sequential reinforcements at Wave 1 spawn; Wave 3: 3 simultaneous reinforcements from both ends of the street, 2+1).
- **Stage Select & Extensible Progression**: Added Stage Select screen ordered newest-to-oldest (unlocking Stage 2 vs Sunaookami Shiroko only after clearing Stage 1), with built-in architecture for future branching and hidden/secret stages. Continue goes directly to Stage Select once a stage is cleared.
- **Skill Points Persistence & Confirmation Flow**: New Game resets all progression from scratch; completing a stage auto-saves immediately; unused Skill Points carry over; Upgrade screen now asks for explicit save confirmation before committing, re-saving, and advancing to the Stage Select page.

## Ver.1-1-1 (2026-12-16) — Patch Fix
- **Result Screen CSS Cascade & Camera Framing Fix**: Fixed `.overlay` overriding `.result-overlay` so the result card is strictly pushed to the right half without blurring the left side, and parallel-trucked the result showcase camera so Miyo's 3D model stands clearly in the open left space on all aspect ratios.
- **In-Game HUD Update**: Removed enemy name and HP bar completely; top-left now displays Miyo's name and HP bar (clickable to pause), and top-right displays Score.

## Ver.1-1-0 (2026-12-16) — Minor Update
- **In-Game HUD & Pause System**: Removed the full-width top bar; moved HP & Score to a clickable top-left cluster that pauses the game with a 50% gray mask and 3 centered fluorescent-green buttons (`Resume Game`, `Restart Stage`, `Return to Title`). Added forced auto-pause when locking mobile screen or switching PC/mobile apps.
- **Result Screen Split Layout & 50% Victory Rule**: Great Victory now triggers at `> 50%` remaining HP (Mediocre `<= 50%`, Defeat when HP reaches 0); framed Miyo cleanly on the left (`Victory_End` / `Vital_Panic` / `Vital_Dying_ing`) with combat metrics on the right.
- **Character Upgrade Gating**: Removed Upgrade button from the Title Screen; now appears only after clearing a stage.
- **Credits & About Cleanup**: Updated Character Models credits & GitHub links to credit both `lihaohong6` and `kotonbu`; removed inline changelog and active model notice from the About modal while keeping the `Ver.X-Y-Z` footer.

## Ver.1-0-1 (2026-12-16) — Patch Fix
- **App Icon Halo Fix**: Replaced the placeholder floral halo in the PWA App Icon with Sakurai Miyo's exact authentic halo silhouette extracted cleanly from `Miyo.glb` (`CH0317_Halo`), rendered as seamless glowing fluorescent-green vector contours behind the 45°-angled Italian Vetterli rifle on a pink background.
- **GitHub Pages Auto-Deploy**: Added automated GitHub Pages deployment workflow and PWA visibility update checks.

## Ver.1-0-0 (2026-12-16) — Major Update
- **Character Upgrade System**: Added persistent progression for Sakurai Miyo with Skill Points awarded per stage result (`Defeat: 0`, `Mediocre: 1`, `Great Victory: 2`). Added 9 upgradeable stats (HP, Attack, Crit Rate, Crit Damage, Speed, Evasion, Defense, Max Ammo [5–9], Max Range [30–70]).
- **AI Enemy Combatant (Sunaookami Shiroko)**: Replaced firing-range targets with AI-controlled `Shiroko.glb` using the exact same GLB action/cover/reload state machine and full combat stats (HP 100, ATK 20, Crit 20%/200%, Evasion 40%, Defense 20%, Ammo 30, Range 20).
- **Forced Mobile Landscape & Ergonomic UI**: Enforced landscape layout on mobile with safe-area notch/camera cutout protection; added blue circular Cover toggle above the left joystick (grayed out when away from cover), bottom-right Hold-to-Aim / Quick-Tap-to-Fire orb, and green circular Reload button with bullet icon & ammo counter above it.
- **PWA Home Screen Install & Custom Icon**: Added `manifest.webmanifest`, Service Worker, and custom sakura-pink App Icon featuring Miyo's glowing fluorescent-green floral petal halo and 45°-angled Italian Vetterli rifle.
- **Version Tracking & Update Log**: Added `Ver.X-Y-Z` footer and changelog history inside the About modal.

## Ver.0-3-0 (2026-12-15) — Minor Update
- Locked character rendering strictly to pure **Unlit** (`MeshBasicMaterial`) and removed Toon Shader toggles.
- Implemented full `Miyo.glb` animation state machine (`Victory_Start`, `Victory_End`, `Vital_Dying_ing`, `Vital_Panic`, `Exs_Cutin_01..03`, `Exs`, `Normal_Attack_*`, `Kneel_Attack_*`, `Normal_Reload`, `Kneel_Reload`, `Move_Ing`, `Move_End_Normal`, `Move_End_Kneel`, `Vital_Death`).
- Added circular analog orb joystick (`VirtualJoystick`), direct red-crosshair aiming without a separate shooting mode, and Web Audio sound/settings management.

## Ver.0-2-0 (2026-12-15) — Minor Update
- Built 3D Japanese street arena (`JapaneseStreetMap`) with townhouses, shop signs, lanterns, vending machines, torii gate, and tactical street covers.
- Added `localStorage` save/continue persistence (`SaveManager`).

## Ver.0-1-0 (2026-12-15) — Initial Foundation
- Initialized Vite + TypeScript + Three.js + Capacitor project scaffold.
- Implemented 5-language external JSON localization (`en`, `zh-TW`, `zh-CN`, `ja`, `ko`), locale validator, dual-license docs, and GLB model loader pipeline.
