#!/usr/bin/env node
/* sync-dependencies.js — fix-ups to installed packages, redone on every sync.
 *
 *   node scripts/sync-dependencies.js
 *
 * capacitor.config.js runs this before every `cap` command (sync, copy,
 * update, open, run), so whatever it changes is put back after every
 * `npm install`, which restores the packages' own files.
 *
 * Android Gradle Plugin 9 refuses getDefaultProguardFile('proguard-android.txt')
 * ("no longer supported"), and @capacitor-community/in-app-review 8.0.0 still
 * names it in its android/build.gradle, so the Android build fails. Its release
 * block has minifyEnabled false, so pointing it at proguard-android-optimize.txt
 * changes nothing but the build passing. Only on AGP 9 and later: older
 * versions accept the original line, and it is left alone there.
 * Same fix as Color Match & Merge's sync-dependencies.js. */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/* The Android Gradle Plugin's major version from android/build.gradle, or 0
   if it cannot be read (no android project, or an unexpected format). */
export function agpMajor(root = ROOT) {
  try {
    const gradle = fs.readFileSync(path.join(root, 'android/build.gradle'), 'utf8');
    const m = gradle.match(/com\.android\.tools\.build:gradle:(\d+)/);
    return m ? Number(m[1]) : 0;
  } catch {
    return 0;
  }
}

/* Returns true when the file was changed. */
export function patchInAppReviewGradle(root = ROOT) {
  const gradle = path.join(root, 'node_modules/@capacitor-community/in-app-review/android/build.gradle');
  if (!fs.existsSync(gradle) || agpMajor(root) < 9) return false;
  const before = fs.readFileSync(gradle, 'utf8');
  const after = before.replace(/getDefaultProguardFile\('proguard-android\.txt'\)/g,
    "getDefaultProguardFile('proguard-android-optimize.txt')");
  if (after === before) return false;
  fs.writeFileSync(gradle, after);
  console.log('sync-dependencies: patched in-app-review build.gradle for AGP 9 (proguard-android-optimize.txt)');
  return true;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  patchInAppReviewGradle();
}
