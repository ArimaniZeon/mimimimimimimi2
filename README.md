# Mimimimimimimi! II (咪咪咪咪咪咪咪！ II / ミミミミミミミ！ II / 미미미미미미미ㄲ II)

An open-source, non-commercial fan-made **3D Character Shooter** built with **Three.js + TypeScript + Vite + Capacitor (Android)**.

## Key Features
- **Android Ready (Portrait & Landscape / 橫屏＋豎屏支援)**: Responsive HUD, touch controls, safe-area insets, and dynamic 3D camera framing/FOV adaptation when rotating between portrait and landscape.
- **External Standalone Localization (外部獨立多語系文字檔)**:
  - Default language: **English (`en`)**
  - Built-in languages: **繁體中文 (`zh-TW`)**, **简体中文 (`zh-CN`)**, **日本語 (`ja`)**, **한국어 (`ko`)**
  - All UI, system messages, and story dialogues live in standalone JSON files under [`public/locales/`](./public/locales/) — edit text or add new languages without touching engine code.
- **Community `.glb` 3D Model Pipeline**:
  - Load `.glb` character models (e.g., from <https://bluearchive.wiki/wiki/Models>) via [`public/assets/models/manifest.json`](./public/assets/models/manifest.json).
  - Automatic height normalization, ground alignment, animation playback, and built-in placeholder fallback.
- **GitHub & Fan-Work Friendly Dual License**:
  - **Source Code**: MIT License ([`LICENSE-CODE`](./LICENSE-CODE))
  - **Story / UI Text / Original Creative Assets**: CC BY-NC-SA 4.0 ([`LICENSE-CONTENT`](./LICENSE-CONTENT))

---

## Quick Start

> This project uses `pnpm` (pinned via `corepack`). You can run `corepack pnpm ...` directly with Node.js 22+.

```bash
# 1. Install dependencies
corepack pnpm install

# 2. Validate all external localization JSON files
corepack pnpm validate:locales

# 3. Start local dev server (open on desktop or mobile browser on the same LAN)
corepack pnpm dev

# 4. Build production bundle
corepack pnpm build
```

## Project Layout

```text
.
├── public/
│   ├── locales/                  # External standalone text files (zero-code editing)
│   │   ├── languages.json        # Language registry & default language ("en")
│   │   ├── en/                   # English (default): ui.json, system.json, story.json
│   │   ├── zh-TW/                # Traditional Chinese
│   │   ├── zh-CN/                # Simplified Chinese
│   │   ├── ja/                   # Japanese
│   │   └── ko/                   # Korean
│   └── assets/models/
│       ├── manifest.json         # Character .glb model registry
│       ├── README.md             # Guide for adding .glb models
│       ├── characters/           # Drop community .glb character files here
│       ├── weapons/              # Optional weapon .glb files
│       └── stages/               # Optional stage .glb files
├── src/
│   ├── core/OrientationManager.ts # Portrait & Landscape detection + Capacitor orientation unlock
│   ├── i18n/I18nManager.ts        # Dynamic external JSON loader & fallback engine
│   ├── game/ModelLoader.ts        # Three.js GLTFLoader + auto-normalization + placeholder rig
│   ├── game/ShooterScene.ts       # 3D firing range, aiming, movement, shooting & haptics
│   ├── styles/main.css            # Portrait & Landscape responsive mobile UI
│   └── main.ts                    # App entry point
├── scripts/
│   └── validate-locales.mjs       # CI validator ensuring all language files stay in sync
├── docs/
│   ├── ANDROID_BUILD.md           # Capacitor Android APK/AAB build guide
│   └── LOCALIZATION.md            # Editing text & adding new languages
├── LICENSE                        # Dual license overview
├── LICENSE-CODE                   # MIT License
├── LICENSE-CONTENT                # CC BY-NC-SA 4.0
└── CREDITS.md                     # Attribution & fan-work disclaimer
```

## Documentation
- [Adding `.glb` Character Models](./public/assets/models/README.md)
- [Editing & Adding Languages](./docs/LOCALIZATION.md)
- [Building the Android App (Capacitor)](./docs/ANDROID_BUILD.md)
- [Contributing Guide](./CONTRIBUTING.md)
- [Credits & Attribution](./CREDITS.md)
