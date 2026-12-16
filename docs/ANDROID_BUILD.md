# Android Build Guide (Capacitor — Portrait & Landscape)

This project uses **Capacitor** to package the Three.js + Vite web application into a native Android App (`.apk` / `.aab`).

## Prerequisites
- **Node.js 22+** (with `corepack pnpm`)
- **JDK 17 or JDK 21**
- **Android Studio** + **Android SDK** (`ANDROID_HOME` configured)

## 1. Initialize the Android Project (First Time Only)
```bash
corepack pnpm build
corepack pnpm android:init
```
This creates the `android/` native project folder.

## 2. Enable Seamless Portrait & Landscape Rotation
Open `android/app/src/main/AndroidManifest.xml` and verify that the main `<activity>` supports both portrait and landscape without restarting the WebGL context on rotation:

```xml
<activity
    android:name=".MainActivity"
    android:screenOrientation="fullUser"
    android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode"
    android:exported="true">
```

`src/core/OrientationManager.ts` also unlocks orientation via `@capacitor/screen-orientation` at runtime and automatically updates the 3D camera FOV/offset and responsive HUD layout whenever the user rotates their phone.

## 3. Sync Web Assets & Locales to Android
Whenever you edit TypeScript code, external JSON files in `public/locales/`, or add local `.glb` models into `public/assets/models/characters/`:
```bash
corepack pnpm android:sync
```

## 4. Run or Build APK / AAB
- Open in Android Studio:
  ```bash
  corepack pnpm android:open
  ```
- Or build via Gradle CLI from the `android/` directory:
  ```bash
  cd android
  ./gradlew assembleDebug
  # Output: android/app/build/outputs/apk/debug/app-debug.apk
  ```
