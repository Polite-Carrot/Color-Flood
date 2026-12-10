/* review.test.js — when "Enjoying the game?" is asked, the AGP 9 fix for the
 * in-app-review Android build, and the feedback form's trip to Firestore. */
import { afterEach, describe, it, expect, vi } from 'vitest';
import fs, { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REVIEW } from '../js/review-config.js';
import {
    checkFeedback, deviceInfo, feedbackWrite, levelReached, mayAskReview, newId, requestStoreReview, sendFeedback,
} from '../js/review.js';
import { agpMajor, patchInAppReviewGradle } from '../scripts/sync-dependencies.js';

const cfg = REVIEW;

afterEach(() => { delete globalThis.window; vi.restoreAllMocks(); });

describe('"Enjoying the game?"', () => {
    const ask = (o) => mayAskReview({ platform: 'ios', asked: false, dailies: 7, ...o });
    it('after the 7th daily, not the 6th', () => {
        expect(ask({ dailies: 6 })).toBe(false);
        expect(ask({ dailies: 7 })).toBe(true);
        expect(ask({ dailies: 40 })).toBe(true);
    });
    it('once per install', () => {
        expect(ask({ asked: true })).toBe(false);
    });
    it('on iOS and Android only: the web has no store sheet', () => {
        expect(ask({ platform: 'android' })).toBe(true);
        expect(ask({ platform: 'web' })).toBe(false);
    });
    it('has the numbers that were asked for', () => {
        expect(REVIEW.review).toEqual({ afterDailies: 7, delayMs: 600 });
    });
    it('Yes asks for the store\'s own sheet, and a refusal never throws', async () => {
        const calls = [];
        globalThis.window = { Capacitor: { registerPlugin: (n) => ({ requestReview: async () => { calls.push(n); } }) } };
        await expect(requestStoreReview()).resolves.toBe(true);
        expect(calls).toEqual(['InAppReview']);
        globalThis.window = { Capacitor: { registerPlugin: () => ({ requestReview: async () => { throw new Error('no Play'); } }) } };
        await expect(requestStoreReview()).resolves.toBe(false);
    });
    it('the plugin is @capacitor-community/in-app-review 8.0.0, pinned', () => {
        const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
        expect(pkg.dependencies['@capacitor-community/in-app-review']).toBe('8.0.0');
    });
});

describe('the in-app-review Android build fix (scripts/sync-dependencies.js)', () => {
    const ORIGINAL = "release {\n    minifyEnabled false\n    proguardFiles getDefaultProguardFile('proguard-android.txt'), 'proguard-rules.pro'\n}\n";
    function project(agp) {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-agp-'));
        fs.mkdirSync(path.join(root, 'android'));
        fs.writeFileSync(path.join(root, 'android/build.gradle'), `classpath 'com.android.tools.build:gradle:${agp}'\n`);
        const dir = path.join(root, 'node_modules/@capacitor-community/in-app-review/android');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'build.gradle'), ORIGINAL);
        return { root, gradle: () => fs.readFileSync(path.join(dir, 'build.gradle'), 'utf8') };
    }
    it('patches proguard-android.txt on AGP 9, once', () => {
        const p = project('9.3.2');
        expect(agpMajor(p.root)).toBe(9);
        expect(patchInAppReviewGradle(p.root)).toBe(true);
        expect(p.gradle()).toContain("getDefaultProguardFile('proguard-android-optimize.txt')");
        expect(p.gradle()).not.toContain("'proguard-android.txt'");
        expect(patchInAppReviewGradle(p.root), 'nothing left to change').toBe(false);
    });
    it('leaves it alone before AGP 9, or with no Android project', () => {
        const p = project('8.7.3');
        expect(patchInAppReviewGradle(p.root)).toBe(false);
        expect(p.gradle()).toBe(ORIGINAL);
        expect(agpMajor(fs.mkdtempSync(path.join(os.tmpdir(), 'cf-none-')))).toBe(0);
    });
    it('this project is on AGP 9, and the sync step runs the fix', () => {
        expect(agpMajor()).toBeGreaterThanOrEqual(9);
        expect(readFileSync(new URL('../capacitor.config.js', import.meta.url), 'utf8')).toContain("'scripts/sync-dependencies.js'");
    });
});

describe('level reached (sent with feedback)', () => {
    it('is the furthest campaign level in either mode', () => {
        const run = (n) => ({ best: Array.from({ length: 40 }, (_, i) => (i < n ? 7 : 0)) });
        expect(levelReached({ flood: run(24), merge: run(9) })).toBe(24);
        expect(levelReached({ flood: run(0), merge: run(26) })).toBe(26);
    });
});

describe('the feedback form (Settings → Send feedback)', () => {
    it('needs a message, and the email is optional but has to look like one', () => {
        expect(checkFeedback('   ', '')).toEqual({ error: 'message' });
        expect(checkFeedback('Too hard', 'not-an-email')).toEqual({ error: 'email' });
        expect(checkFeedback(' Too hard ', '')).toEqual({ message: 'Too hard', email: null });
        expect(checkFeedback('Too hard', ' kai@example.com ')).toEqual({ message: 'Too hard', email: 'kai@example.com' });
        expect(checkFeedback('x'.repeat(1500), '').message).toHaveLength(1000);
    });
    const fb = { message: 'Love it but level 40 is hard', email: null, platform: 'ios', osVersion: '18.1', deviceModel: 'iPhone16,2', locale: 'en-GB', appVersion: '1.0 (3)', levelReached: 41 };
    it('is one Firestore create, with the fields asked for and a server timestamp', () => {
        const w = feedbackWrite(fb, 'abc', cfg).writes[0];
        expect(w.update.name).toBe('projects/color-flood-730d7/databases/(default)/documents/feedback/abc');
        expect(Object.keys(w.update.fields).sort()).toEqual(
            ['appVersion', 'deviceModel', 'email', 'gameId', 'levelReached', 'locale', 'message', 'osVersion', 'platform']);
        expect(w.update.fields.email).toEqual({ nullValue: null });
        expect(w.update.fields.levelReached).toEqual({ integerValue: '41' });
        expect(w.update.fields.gameId).toEqual({ stringValue: 'color-flood' });
        expect(w.updateTransforms).toEqual([{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }]);
        expect(w.currentDocument).toEqual({ exists: false });
    });
    it('trims every field to the limits the rules allow', () => {
        const f = feedbackWrite({ ...fb, deviceModel: 'M'.repeat(300), locale: 'x'.repeat(80) }, 'a', cfg).writes[0].update.fields;
        expect(f.deviceModel.stringValue).toHaveLength(128);
        expect(f.locale.stringValue).toHaveLength(35);
    });
    it('makes 20-character ids', () => {
        expect(newId()).toMatch(/^[A-Za-z0-9]{20}$/);
    });
    it('on a phone, goes through native HTTP with the iOS key', async () => {
        const sent = [];
        globalThis.window = { Capacitor: { registerPlugin: (n) => (n === 'CapacitorHttp' ? { request: async (o) => { sent.push(o); return { status: 200 }; } } : null) } };
        await expect(sendFeedback(fb, cfg)).resolves.toBe(true);
        expect(sent[0].url).toContain('/projects/color-flood-730d7/databases/(default)/documents:commit?key=' + encodeURIComponent(cfg.FIREBASE.API_KEY.ios));
        expect(sent[0].method).toBe('POST');
        expect(sent[0].data.writes[0].update.fields.message.stringValue).toBe(fb.message);
    });
    it('reports a refusal or a lost connection as a failure, so the text can be kept', async () => {
        globalThis.window = { Capacitor: { registerPlugin: () => ({ request: async () => ({ status: 403 }) }) } };
        await expect(sendFeedback(fb, cfg)).resolves.toBe(false);
        globalThis.window = { Capacitor: { registerPlugin: () => ({ request: async () => { throw new Error('offline'); } }) } };
        await expect(sendFeedback(fb, cfg)).resolves.toBe(false);
    });
    it('on the web, a plain fetch (the Android key unless a web key is set)', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true });
        await expect(sendFeedback({ ...fb, platform: 'web' }, cfg)).resolves.toBe(true);
        expect(fetchSpy.mock.calls[0][0]).toContain('key=' + encodeURIComponent(cfg.FIREBASE.API_KEY.android));
    });
    it('describes the phone from the Device and App plugins', async () => {
        globalThis.window = { Capacitor: { registerPlugin: (n) => ({
            Device: { getInfo: async () => ({ osVersion: '18.1', model: 'iPhone16,2' }), getLanguageTag: async () => ({ value: 'en-GB' }) },
            App: { getInfo: async () => ({ version: '1.0', build: '3' }) },
        })[n] } };
        expect(await deviceInfo('ios', { language: 'en' })).toEqual({ platform: 'ios', osVersion: '18.1', deviceModel: 'iPhone16,2', appVersion: '1.0 (3)', locale: 'en-GB' });
    });
    it('and a browser from its user agent', async () => {
        const nav = { language: 'en-US', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)' };
        const info = await deviceInfo('web', nav);
        expect(info).toMatchObject({ osVersion: 'iPhone OS 17.4', deviceModel: 'iPhone', appVersion: 'web', locale: 'en-US' });
    });
});

describe('the Firestore rules', () => {    it('the rules allow creating feedback and nothing else', () => {
        const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
        expect(rules).toMatch(/match \/feedback\/\{id\} \{\s*allow create: if isValidFeedback\(request\.resource\.data\);\s*allow read, update, delete: if false;/);
        expect(rules).toContain('isString(d.message, 1, 1000)');
        expect(rules).toContain('d.createdAt == request.time');
        expect(rules).toMatch(/match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
    });
});
