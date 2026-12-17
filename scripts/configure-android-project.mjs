#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const ANDROID_DIR = path.join(ROOT, 'android');

if (!fs.existsSync(ANDROID_DIR)) {
  console.error('[configure-android-project] android/ directory not found. Run `npx cap add android` first.');
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = String(pkg.version || '').trim();
const match = version.match(/^(\d+)\.(\d+)\.(\d+)$/);
if (!match) {
  console.error(`[configure-android-project] Invalid package.json version: "${version}"`);
  process.exit(1);
}

const major = Number(match[1]);
const minor = Number(match[2]);
const patch = Number(match[3]);
const displayVersion = `Ver.${major}-${minor}-${patch}`;
const versionCode = major * 10000 + minor * 100 + patch;

// 1. Patch android/app/build.gradle with versionCode, versionName, and optional release signing
const buildGradlePath = path.join(ANDROID_DIR, 'app/build.gradle');
let gradle = fs.readFileSync(buildGradlePath, 'utf8');

gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${displayVersion}"`);

const keystorePath = process.env.ANDROID_KEYSTORE_PATH || '';
const keystorePassword = process.env.ANDROID_KEYSTORE_PASSWORD || '';
const keyAlias = process.env.ANDROID_KEY_ALIAS || '';
const keyPassword = process.env.ANDROID_KEY_PASSWORD || '';

if (keystorePath && keystorePassword && keyAlias && keyPassword && !gradle.includes('signingConfigs {')) {
  const buildTypesReleaseRe = /(buildTypes\s*\{\s*release\s*\{)/;
  if (buildTypesReleaseRe.test(gradle)) {
    gradle = gradle.replace(
      buildTypesReleaseRe,
      `signingConfigs {
        release {
            storeFile file(System.getenv("ANDROID_KEYSTORE_PATH"))
            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
            keyAlias System.getenv("ANDROID_KEY_ALIAS")
            keyPassword System.getenv("ANDROID_KEY_PASSWORD")
        }
    }
    $1
            signingConfig signingConfigs.release`,
    );
    console.log('[configure-android-project] Configured release signingConfig from environment variables.');
  } else {
    console.warn('[configure-android-project] Warning: Could not locate buildTypes.release block for signingConfig.');
  }
}

fs.writeFileSync(buildGradlePath, gradle, 'utf8');
console.log(
  `[configure-android-project] Updated build.gradle -> versionCode=${versionCode}, versionName="${displayVersion}"`,
);

// 2. Patch AndroidManifest.xml to lock landscape orientation
const manifestPath = path.join(ANDROID_DIR, 'app/src/main/AndroidManifest.xml');
let manifestXml = fs.readFileSync(manifestPath, 'utf8');
if (!manifestXml.includes('android:screenOrientation')) {
  manifestXml = manifestXml.replace(
    /<activity\b/,
    '<activity\n            android:screenOrientation="sensorLandscape"',
  );
  fs.writeFileSync(manifestPath, manifestXml, 'utf8');
  console.log('[configure-android-project] Set android:screenOrientation="sensorLandscape" in AndroidManifest.xml');
}

// 3. Apply custom Miyo app icon PNGs to Android launcher mipmaps
const icon512 = path.join(ROOT, 'public/icons/icon-512.png');
const icon192 = path.join(ROOT, 'public/icons/icon-192.png');
const resDir = path.join(ANDROID_DIR, 'app/src/main/res');

if (fs.existsSync(icon512) && fs.existsSync(resDir)) {
  // Remove adaptive XML icons so our custom full-bleed PNG icon renders cleanly on all Android versions
  const anydpiDir = path.join(resDir, 'mipmap-anydpi-v26');
  if (fs.existsSync(anydpiDir)) {
    fs.rmSync(anydpiDir, { recursive: true, force: true });
  }

  for (const entry of fs.readdirSync(resDir)) {
    if (!entry.startsWith('mipmap-')) continue;
    const mipDir = path.join(resDir, entry);
    if (!fs.statSync(mipDir).isDirectory()) continue;
    const srcIcon = entry.includes('mdpi') || entry.includes('hdpi') ? (fs.existsSync(icon192) ? icon192 : icon512) : icon512;
    for (const targetName of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
      const dest = path.join(mipDir, targetName);
      if (fs.existsSync(dest)) {
        fs.copyFileSync(srcIcon, dest);
      }
    }
  }
  console.log('[configure-android-project] Applied Miyo custom icons across Android mipmap directories.');
}
