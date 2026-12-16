# 3D Character Models (`.glb`) Guide

This project loads 3D character models dynamically from external **glTF Binary (`.glb`)** files defined in [`manifest.json`](./manifest.json).

## Sourcing Community Models

Reference source for community-shared models:
- <https://bluearchive.wiki/wiki/Models>

> **Important (GitHub & Copyright Hygiene):**
> By default, `.gitignore` excludes `public/assets/models/characters/*.glb` so third-party / community models are not accidentally redistributed in your GitHub repository without verifying redistribution permissions. Always record model authors and original links in [`CREDITS.md`](../../../CREDITS.md).

## How to Add a `.glb` Character

1. Download a `.glb` model file and copy it into:
   ```
   public/assets/models/characters/<character_id>.glb
   ```
   *(Quick test: save any character `.glb` as `public/assets/models/characters/sample_student.glb` and select "Sample Student" in the top HUD!)*

2. Register the character in `public/assets/models/manifest.json`:
   ```json
   {
     "id": "shiroko",
     "nameKey": "ui:characters.shiroko",
     "modelPath": "./assets/models/characters/shiroko.glb",
     "targetHeight": 1.55,
     "rotationY": 3.14159265,
     "animations": {
       "idle": "Idle",
       "aim": "Aim",
       "shoot": "Shoot",
       "run": "Run"
     },
     "sourceUrl": "https://bluearchive.wiki/wiki/Models",
     "credits": "Author / Rip / Community Contributor Name"
   }
   ```

3. Add the display name key (`characters.shiroko`) to each language file under `public/locales/<lang>/ui.json` (or just `en/ui.json` first — other languages automatically fall back to English).

4. Run `pnpm validate:locales` to verify your localization files.

## Auto-Normalization

`src/game/ModelLoader.ts` automatically computes the bounding box of every loaded `.glb`, scales it cleanly to `targetHeight` (default `1.55m`), and snaps its base to ground level (`y = 0`). If a model faces the camera instead of forward downrange, adjust `rotationY` (`0` or `3.14159265`) in `manifest.json`.
