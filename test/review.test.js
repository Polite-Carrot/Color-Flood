/* review.test.js — the "Do you like Color Flood?" prompt: when it may appear,
 * where Yes leads, and the feedback document No sends. */
import { afterEach, describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { REVIEW } from '../js/review-config.js';
import {
    answered, checkFeedback, copy, deviceInfo, eligible, feedbackWrite, levelReached, newId, openStore,
    playUrls, readReviewState, sendFeedback, shown, storeLinks,
} from '../js/review.js';

const DAY = 24 * 60 * 60 * 1000;
const T0 = 1_800_000_000_000;
/* Configured as if live on both stores, unless a test says otherwise. */
const cfg = { ...REVIEW, IOS_APP_ID: '1234567890', ANDROID_PUBLISHED: true };
const ready = { launches: 2, nextAt: 0, done: false };
const ctx = (o = {}) => ({ levelReached: 5, dailies: 0, platform: 'ios', adJustShown: false, ...o });

afterEach(() => { delete globalThis.window; vi.restoreAllMocks(); });

describe('when it may appear', () => {
    it('after level 5 is finished, not level 4', () => {
        expect(eligible(ready, ctx({ levelReached: 4 }), T0, cfg)).toBe(false);
        expect(eligible(ready, ctx({ levelReached: 5 }), T0, cfg)).toBe(true);
    });
    it('or after the 3rd daily puzzle, for players who never touch the campaign', () => {
        expect(eligible(ready, ctx({ levelReached: 0, dailies: 2 }), T0, cfg)).toBe(false);
        expect(eligible(ready, ctx({ levelReached: 0, dailies: 3 }), T0, cfg)).toBe(true);
    });
    it('never in the first launch', () => {
        expect(eligible({ ...ready, launches: 1 }, ctx(), T0, cfg)).toBe(false);
    });
    it('never straight after an ad', () => {
        expect(eligible(ready, ctx({ adJustShown: true }), T0, cfg)).toBe(false);
    });
    it('at most once every 30 days', () => {
        const after = shown(ready, T0, cfg);
        expect(eligible(after, ctx(), T0 + 29 * DAY, cfg)).toBe(false);
        expect(eligible(after, ctx(), T0 + 30 * DAY, cfg)).toBe(true);
    });
    it('"Not now" brings it back after 7 days', () => {
        const later = answered(shown(ready, T0, cfg), 'later', T0, cfg);
        expect(eligible(later, ctx(), T0 + 6 * DAY, cfg)).toBe(false);
        expect(eligible(later, ctx(), T0 + 7 * DAY, cfg)).toBe(true);
    });
    it('No with the feedback cancelled waits the full 30 days', () => {
        const no = answered(shown(ready, T0, cfg), 'no', T0, cfg);
        expect(eligible(no, ctx(), T0 + 29 * DAY, cfg)).toBe(false);
        expect(eligible(no, ctx(), T0 + 30 * DAY, cfg)).toBe(true);
    });
    it('never again after Yes, or after feedback is sent', () => {
        for (const a of ['yes', 'sent']) {
            const done = answered(ready, a, T0, cfg);
            expect(done.done).toBe(true);
            expect(eligible(done, ctx(), T0 + 400 * DAY, cfg)).toBe(false);
        }
    });
    it('not on iOS until the App Store ID is filled in', () => {
        expect(eligible(ready, ctx(), T0, { ...cfg, IOS_APP_ID: '' })).toBe(false);
    });
    it('not on the web unless a store version is live', () => {
        const none = { ...cfg, IOS_APP_ID: '', ANDROID_PUBLISHED: false };
        expect(eligible(ready, ctx({ platform: 'web' }), T0, none)).toBe(false);
        expect(eligible(ready, ctx({ platform: 'web' }), T0, cfg)).toBe(true);
    });
    it('uses the numbers that were asked for', () => {
        expect([REVIEW.MIN_LEVEL, REVIEW.MIN_DAILIES, REVIEW.MIN_LAUNCHES, REVIEW.COOLDOWN_DAYS, REVIEW.SNOOZE_DAYS, REVIEW.MESSAGE_MAX])
            .toEqual([5, 3, 2, 30, 7, 1000]);
        expect(REVIEW.DEBUG, 'the debug trigger is off in what ships').toBe(false);
    });
});

describe('the saved state', () => {
    it('reads back defensively', () => {
        expect(readReviewState(undefined)).toEqual({ launches: 0, nextAt: 0, done: false });
        expect(readReviewState({ launches: 3, nextAt: T0, done: true })).toEqual({ launches: 3, nextAt: T0, done: true });
        expect(readReviewState({ launches: 'x', nextAt: -1, done: 'yes' })).toEqual({ launches: 0, nextAt: 0, done: false });
    });
    it('level reached is the furthest campaign level in either mode', () => {
        const run = (n) => ({ best: Array.from({ length: 20 }, (_, i) => (i < n ? 7 : 0)) });
        expect(levelReached({ flood: run(4), merge: run(9) })).toBe(9);
        expect(levelReached({ flood: run(0), merge: run(0) })).toBe(0);
    });
});

describe('where Yes leads', () => {
    it('iOS: the App Store review page', () => {
        expect(storeLinks('ios', cfg)).toEqual([{ store: 'ios', url: 'https://apps.apple.com/app/id1234567890?action=write-review' }]);
    });
    it('Android: market://, with the https page as the fallback', () => {
        expect(storeLinks('android', cfg)[0].url).toBe('market://details?id=com.politecarrot.colorflood');
        expect(playUrls(cfg).web).toBe('https://play.google.com/store/apps/details?id=com.politecarrot.colorflood');
    });
    it('the web: both live stores, as https links', () => {
        expect(storeLinks('web', cfg).map((l) => l.url)).toEqual([
            'https://apps.apple.com/app/id1234567890?action=write-review',
            'https://play.google.com/store/apps/details?id=com.politecarrot.colorflood',
        ]);
    });
    it('Android falls back to the https page when nothing opens market://', () => {
        vi.useFakeTimers();
        const win = { location: { href: '' }, document: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }, setTimeout };
        openStore('android', cfg, win);
        expect(win.location.href).toBe('market://details?id=com.politecarrot.colorflood');
        vi.advanceTimersByTime(1500);
        expect(win.location.href).toBe('https://play.google.com/store/apps/details?id=com.politecarrot.colorflood');
        vi.useRealTimers();
    });
    it('…and stays put when the Play Store did open', () => {
        vi.useFakeTimers();
        let away;
        const win = { location: { href: '' }, document: { visibilityState: 'visible', addEventListener: (_, f) => { away = f; }, removeEventListener() {} }, setTimeout };
        openStore('android', cfg, win);
        win.document.visibilityState = 'hidden';
        away();
        vi.advanceTimersByTime(1500);
        expect(win.location.href).toBe('market://details?id=com.politecarrot.colorflood');
        vi.useRealTimers();
    });
});

describe('the feedback No sends', () => {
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

describe('the wording and the rules', () => {
    it('fills in the game name', () => {
        expect(copy(REVIEW.COPY.askTitle)).toBe('Do you like Color Flood?');
    });
    it('the rules allow creating feedback and nothing else', () => {
        const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
        expect(rules).toMatch(/match \/feedback\/\{id\} \{\s*allow create: if isValidFeedback\(request\.resource\.data\);\s*allow read, update, delete: if false;/);
        expect(rules).toContain('isString(d.message, 1, 1000)');
        expect(rules).toContain('d.createdAt == request.time');
        expect(rules).toMatch(/match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
    });
});
