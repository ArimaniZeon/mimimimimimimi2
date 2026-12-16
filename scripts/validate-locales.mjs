#!/usr/bin/env node
import { readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';

const LOCALES_DIR = resolve(process.cwd(), 'public/locales');
const REGISTRY_PATH = join(LOCALES_DIR, 'languages.json');

function flattenKeys(obj, prefix = '') {
  const keys = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenKeys(v, next));
    } else {
      keys.push(next);
    }
  }
  return keys;
}

function loadJson(filePath) {
  const raw = readFileSync(filePath, 'utf8');
  return JSON.parse(raw);
}

let hasError = false;

if (!existsSync(REGISTRY_PATH)) {
  console.error(`Missing language registry: ${REGISTRY_PATH}`);
  process.exit(1);
}

const registry = loadJson(REGISTRY_PATH);
const defaultLang = registry.defaultLanguage || 'en';
const namespaces = registry.namespaces || ['ui', 'system', 'story'];
const languages = registry.languages || [];

console.log(
  `Validating ${languages.length} languages (${languages.map((l) => l.code).join(', ')}) against default "${defaultLang}"...`,
);

const referenceKeys = {};
const referenceStoryCounts = {};

for (const ns of namespaces) {
  const refPath = join(LOCALES_DIR, defaultLang, `${ns}.json`);
  if (!existsSync(refPath)) {
    console.error(`[ERROR] Missing default locale file: ${refPath}`);
    process.exit(1);
  }
  const refData = loadJson(refPath);
  if (ns === 'story') {
    for (const [chapterId, chapter] of Object.entries(refData.chapters || {})) {
      referenceStoryCounts[chapterId] = Array.isArray(chapter.lines) ? chapter.lines.length : 0;
    }
  } else {
    referenceKeys[ns] = new Set(flattenKeys(refData));
  }
}

for (const lang of languages) {
  for (const ns of namespaces) {
    const filePath = join(LOCALES_DIR, lang.code, `${ns}.json`);
    if (!existsSync(filePath)) {
      console.error(`[ERROR] Missing file: ${filePath}`);
      hasError = true;
      continue;
    }

    let data;
    try {
      data = loadJson(filePath);
    } catch (err) {
      console.error(`[ERROR] Invalid JSON in ${filePath}: ${err.message}`);
      hasError = true;
      continue;
    }

    if (ns === 'story') {
      const chapters = data.chapters || {};
      for (const [chapterId, expectedCount] of Object.entries(referenceStoryCounts)) {
        const chapter = chapters[chapterId];
        if (!chapter || !Array.isArray(chapter.lines)) {
          console.error(`[ERROR] ${lang.code}/story.json is missing chapter "${chapterId}"`);
          hasError = true;
        } else if (chapter.lines.length !== expectedCount) {
          console.error(
            `[ERROR] ${lang.code}/story.json chapter "${chapterId}" has ${chapter.lines.length} lines (expected ${expectedCount})`,
          );
          hasError = true;
        }
      }
    } else {
      const currentKeys = new Set(flattenKeys(data));
      for (const key of referenceKeys[ns]) {
        if (!currentKeys.has(key)) {
          console.error(`[ERROR] ${lang.code}/${ns}.json is missing key: ${key}`);
          hasError = true;
        }
      }
      for (const key of currentKeys) {
        if (!referenceKeys[ns].has(key)) {
          console.warn(`[WARN] ${lang.code}/${ns}.json has extra key not in ${defaultLang}: ${key}`);
        }
      }
    }
  }
}

if (hasError) {
  console.error('\nLocale validation FAILED.');
  process.exit(1);
}

console.log('\nAll locale files are valid and synchronized!');
