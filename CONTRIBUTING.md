# Contributing Guide

Thank you for contributing to this open-source fan project!

## Licensing Agreement for Contributions
- **Code contributions** (`src/`, `scripts/`, config files) are accepted under the **MIT License** ([`LICENSE-CODE`](./LICENSE-CODE)).
- **Creative contributions** (translations in `public/locales/`, story scripts, original art/models, documentation) are accepted under **CC BY-NC-SA 4.0** ([`LICENSE-CONTENT`](./LICENSE-CONTENT)).

## How to Contribute

### 1. Editing Text or Adding a New Language
See [`docs/LOCALIZATION.md`](./docs/LOCALIZATION.md).
Before opening a Pull Request, run:
```bash
corepack pnpm validate:locales
```

### 2. Contributing Code
1. Install dependencies with `corepack pnpm install`.
2. Test both **Portrait** and **Landscape** viewports in browser DevTools (or on an Android device).
3. Ensure type-checking and build pass:
   ```bash
   corepack pnpm validate:locales
   corepack pnpm build
   ```

### 3. Third-Party `.glb` Models
Please **do not commit** copyrighted third-party `.glb` binaries directly to the repository unless you have explicit permission / compatible CC licensing. Instead, add configuration entries to `public/assets/models/manifest.json` and document source attribution in [`CREDITS.md`](./CREDITS.md).
