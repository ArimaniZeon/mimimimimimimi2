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

// 4. Configure true edge-to-edge immersive landscape fullscreen in styles.xml & MainActivity.java
const stylesPath = path.join(resDir, 'values/styles.xml');
if (fs.existsSync(stylesPath)) {
  let stylesXml = fs.readFileSync(stylesPath, 'utf8');
  if (!stylesXml.includes('android:windowFullscreen')) {
    stylesXml = stylesXml.replace(
      /(<style name="AppTheme\.NoActionBar"[^>]*>)/,
      `$1
        <item name="android:windowFullscreen">true</item>
        <item name="android:windowBackground">#0e1729</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>`,
    );
    fs.writeFileSync(stylesPath, stylesXml, 'utf8');
    console.log('[configure-android-project] Enabled immersive fullscreen theme attributes in values/styles.xml');
  }
}

const valuesV28Dir = path.join(resDir, 'values-v28');
fs.mkdirSync(valuesV28Dir, { recursive: true });
const stylesV28Path = path.join(valuesV28Dir, 'styles.xml');
const stylesV28Xml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:background">@null</item>
        <item name="android:windowFullscreen">true</item>
        <item name="android:windowBackground">#0e1729</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
        <item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>
    </style>
</resources>
`;
fs.writeFileSync(stylesV28Path, stylesV28Xml, 'utf8');
console.log('[configure-android-project] Wrote values-v28/styles.xml with display cutout shortEdges support.');

function findMainActivityJava(dir) {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findMainActivityJava(full);
      if (found) return found;
    } else if (entry.name === 'MainActivity.java') {
      return full;
    }
  }
  return null;
}

const mainActivityPath = findMainActivityJava(path.join(ANDROID_DIR, 'app/src/main/java'));
if (mainActivityPath) {
  const existing = fs.readFileSync(mainActivityPath, 'utf8');
  const pkgMatch = existing.match(/^package\s+([^;]+);/m);
  const javaPackage = pkgMatch ? pkgMatch[1].trim() : 'io.github.arimanizeon.mimimimi2';

  const patchedMainActivity = `package ${javaPackage};

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private int lastCutoutLeftDp = 0;
    private int lastCutoutRightDp = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        applyImmersiveFullscreen();

        ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content), (view, windowInsets) -> {
            Insets cutout = windowInsets.getInsets(WindowInsetsCompat.Type.displayCutout());
            float density = getResources().getDisplayMetrics().density;
            if (density <= 0f) density = 1f;
            lastCutoutLeftDp = Math.round(cutout.left / density);
            lastCutoutRightDp = Math.round(cutout.right / density);
            injectCutoutCssVars();
            return ViewCompat.onApplyWindowInsets(view, windowInsets);
        });
    }

    @Override
    public void onResume() {
        super.onResume();
        applyImmersiveFullscreen();
        getWindow().getDecorView().post(this::injectCutoutCssVars);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveFullscreen();
            injectCutoutCssVars();
        }
    }

    @SuppressWarnings("deprecation")
    private void applyImmersiveFullscreen() {
        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(lp);
        }

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
            controller.hide(WindowInsetsCompat.Type.systemBars());
        }
    }

    private void injectCutoutCssVars() {
        if (this.bridge == null) return;
        WebView webView = this.bridge.getWebView();
        if (webView == null) return;
        final String js =
            "document.documentElement.style.setProperty('--native-cutout-left','" + lastCutoutLeftDp + "px');" +
            "document.documentElement.style.setProperty('--native-cutout-right','" + lastCutoutRightDp + "px');";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }
}
`;
  fs.writeFileSync(mainActivityPath, patchedMainActivity, 'utf8');
  console.log(`[configure-android-project] Patched ${path.relative(ROOT, mainActivityPath)} for edge-to-edge immersive fullscreen & cutout insets.`);
}
