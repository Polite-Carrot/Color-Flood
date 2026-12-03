/* review.test.js — the store review sheet's rules, and the feedback form's
 * trip to Firestore. */
import { afterEach, describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { REVIEW } from '../js/review-config.js';
import {
    checkFeedback, deviceInfo, eligible, feedbackWrite, levelReached, newId, readReviewState, requestReview, sendFeedback,
} from '../js/review.js';

const DAY = 24 * 60 * 60 * 1000;
const T0 = 1_800_000_000_000;
const cfg = REVIEW;
const never = { lastAskedAt: 0 };
const ctx = (o = {}) => ({ platform: 'ios', levelReached: 25, lastAdAt: 0, ...o });

afterEach(() => { delete globalThis.window; vi.restoreAllMocks(); });

describe('when the review sheet is asked for', () => {
    it('once level 25 is finished, not level 24', () => {
        expect(eligible(never, ctx({ levelReached: 24 }), T0)).toBe(false);
        expect(eligible(never, ctx({ levelReached: 25 }), T0)).toBe(true);
        expect(eligible(never, ctx({ levelReached: 300 }), T0)).toBe(true);
    });
    it('never within 90 seconds of an ad', () => {
        expect(eligible(never, ctx({ lastAdAt: T0 - 89_999 }), T0)).toBe(false);
        expect(eligible(never, ctx({ lastAdAt: T0 - 90_000 }), T0)).toBe(true);
    });
    it('at most once a month', () => {
        const asked = { lastAskedAt: T0 };
        expect(eligible(asked, ctx(), T0 + 29 * DAY)).toBe(false);
        expect(eligible(asked, ctx(), T0 + 30 * DAY)).toBe(true);
    });
    it('on iOS and Android only: the web has no store sheet', () => {
        expect(eligible(never, ctx({ platform: 'android' }), T0)).toBe(true);
        expect(eligible(never, ctx({ platform: 'web' }), T0)).toBe(false);
    });
    it('uses the numbers that were asked for', () => {
        expect([REVIEW.MIN_LEVEL, REVIEW.AD_GAP_SECONDS, REVIEW.COOLDOWN_DAYS, REVIEW.MESSAGE_MAX]).toEqual([25, 90, 30, 1000]);
        expect(REVIEW.DEBUG, 'the debug trigger is off in what ships').toBe(false);
    });
    it('asks the native AppReview plugin', async () => {
        const asked = [];
        globalThis.window = { Capacitor: { isNativePlatform: () => true, registerPlugin: (n) => ({ requestReview: async () => { asked.push(n); } }) } };
        await expect(requestReview()).resolves.toBe(true);
        expect(asked).toEqual(['AppReview']);
    });
    it('does nothing on the web, and never throws', async () => {
        globalThis.window = { Capacitor: { isNativePlatform: () => false } };
        await expect(requestReview()).resolves.toBe(false);
        globalThis.window = { Capacitor: { isNativePlatform: () => true, registerPlugin: () => ({ requestReview: async () => { throw new Error('no Play'); } }) } };
        await expect(requestReview()).resolves.toBe(false);
    });
});

describe('the saved state', () => {
    it('reads back defensively', () => {
        expect(readReviewState(undefined)).toEqual({ lastAskedAt: 0 });
        expect(readReviewState({ lastAskedAt: T0 })).toEqual({ lastAskedAt: T0 });
        expect(readReviewState({ lastAskedAt: 'x' })).toEqual({ lastAskedAt: 0 });
        /* A save from the build with the custom prompt starts afresh. */
        expect(readReviewState({ launches: 3, nextAt: T0, done: true })).toEqual({ lastAskedAt: 0 });
    });
    it('level reached is the furthest campaign level in either mode', () => {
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
