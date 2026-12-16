# Localization Guide (多語系外部文字檔指南)

All UI labels, system messages, and story dialogue text are stored outside the source code under `public/locales/`.

## File Structure

```text
public/locales/
├── languages.json       # Registry of all available languages & defaultLanguage ("en")
├── en/                  # Canonical default language (English)
│   ├── ui.json          # Menus, HUD, buttons, character names
│   ├── system.json      # System notifications, model loader hints, legal notices
│   └── story.json       # Chapter & dialogue scripts
├── zh-TW/               # Traditional Chinese
├── zh-CN/               # Simplified Chinese
├── ja/                  # Japanese
└── ko/                  # Korean
```

## Editing Existing Text
1. Open the target JSON file (for example, `public/locales/zh-TW/story.json`).
2. Edit the text directly — keep placeholders like `{{ammo}}`, `{{points}}`, or `{{name}}` intact.
3. Validate your changes:
   ```bash
   corepack pnpm validate:locales
   ```

## Adding a Brand-New Language (No Code Changes Required)
1. Copy the entire `public/locales/en/` folder to `public/locales/<bcp47-code>/` (for example, `public/locales/es/` or `public/locales/th/`).
2. Translate `ui.json`, `system.json`, and `story.json`.
   - Any untranslated key will safely fall back to English (`en`) at runtime.
3. Register the language in `public/locales/languages.json`:
   ```json
   {
     "code": "es",
     "name": "Español",
     "englishName": "Spanish",
     "direction": "ltr"
   }
   ```
4. Run `corepack pnpm validate:locales` to verify JSON syntax and key parity.
5. Add yourself to `CREDITS.md`!
