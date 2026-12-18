#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const PAGES_BASE_URL = 'https://arimanizeon.github.io/mimimimimimimi2';
const ROOT = process.cwd();

function getArg(prefix) {
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
}

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = String(pkg.version || '').trim();
const match = version.match(/^(\d+)\.(\d+)\.(\d+)$/);
if (!match) {
  console.error(`[generate-update-manifest] Invalid package.json version: "${version}"`);
  process.exit(1);
}

const major = Number(match[1]);
const minor = Number(match[2]);
const patch = Number(match[3]);
const displayVersion = `Ver.${major}-${minor}-${patch}`;
const versionCode = major * 10000 + minor * 100 + patch;

// Guardrail: ensure VersionInfo.ts matches package.json version
const versionInfoPath = path.join(ROOT, 'src/core/VersionInfo.ts');
const versionInfoSrc = fs.readFileSync(versionInfoPath, 'utf8');
if (!versionInfoSrc.includes(`APP_SEMVER = '${version}'`)) {
  console.error(
    `[generate-update-manifest] Version mismatch: package.json is "${version}", but src/core/VersionInfo.ts APP_SEMVER does not match!`,
  );
  process.exit(1);
}

// Extract localized changelog summary for this version (prefer zh-TW, fallback to en)
const changelogKey = `v${major}_${minor}_${patch}`;
let notes = '';
for (const locale of ['zh-TW', 'en']) {
  const uiPath = path.join(ROOT, 'public/locales', locale, 'ui.json');
  if (fs.existsSync(uiPath)) {
    const uiJson = JSON.parse(fs.readFileSync(uiPath, 'utf8'));
    if (uiJson?.changelog?.[changelogKey]) {
      notes = String(uiJson.changelog[changelogKey]).trim();
      break;
    }
  }
}

const bundleZipPath = getArg('--bundle-zip=');
let sizeBytes = null;
let checksum = '';
if (bundleZipPath) {
  if (!fs.existsSync(bundleZipPath)) {
    console.error(`[generate-update-manifest] Bundle zip not found: "${bundleZipPath}"`);
    process.exit(1);
  }
  const bundleBuffer = fs.readFileSync(bundleZipPath);
  sizeBytes = bundleBuffer.length;
  // @capgo/capacitor-updater v7.54+ strictly requires a lowercase 64-char SHA-256 hex checksum
  // for single-ZIP OTA downloads and compares with case-sensitive equals().
  checksum = crypto.createHash('sha256').update(bundleBuffer).digest('hex').toLowerCase();
}

const manifest = {
  version,
  displayVersion,
  versionCode,
  bundleUrl: `${PAGES_BASE_URL}/web-bundle.zip?v=${encodeURIComponent(version)}`,
  checksum,
  sizeBytes,
  notes,
  publishedAt: new Date().toISOString(),
};

const outPath = getArg('--out=') || path.join(ROOT, 'dist/update-manifest.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

console.log(
  `[generate-update-manifest] Wrote ${outPath} (${displayVersion}, versionCode=${versionCode}, sizeBytes=${sizeBytes ?? 'n/a'}, sha256=${checksum ? `${checksum.slice(0, 12)}...` : 'none'})`,
);
