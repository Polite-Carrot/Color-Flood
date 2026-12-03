/* review.test.js — when the stores' review pop-up is asked for (every
 * scheduling rule), the AGP 9 fix for its Android build, and the feedback
 * form's trip to Firestore. */
import { afterEach, describe, it, expect, vi } from 'vitest';
import fs, { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REVIEW } from '../js/review-config.js';
import {
    blockedBy, checkFeedback, deviceInfo, feedbackWrite, levelReached, makeReview, newId, readReviewState, sendFeedback,
} from '../js/review.js';
import { agpMajor, patchInAppReviewGradle } from '../scripts/sync-dependencies.js';

const DAY = 24 * 60 * 60 * 1000;
const T0 = 1_800_000_000_000;
const cfg = REVIEW;

afterEach(() => { delete globalThis.window; vi.restoreAllMocks(); });

/* A scheduler with its own clock, timers, save and plugin. `launches` is how
   many launches came BEFORE this one (noteLaunch adds this one). */
function setup({ stored, launches = 1, platform = 'ios', calm = true, lastAdAt = 0, fail = false, config = {} } = {}) {
    const c = { ...REVIEW.review, ...config };
    let saved = stored !== undefined ? stored : { launches };
    let clock = T0;
    let adAt = lastAdAt;
    const asked = [], events = [], timers = [], polls = [];
    const state = { calm };
    const R = makeReview(c);
    R.use({
        read: () => saved,
        write: (r) => { saved = JSON.parse(JSON.stringify(r)); },
        isCalm: () => state.calm,
        lastAdAt: () => adAt,
        track: (n, p) => events.push([n, p]),
        platform: () => platform,
        plugin: () => (platform === 'web' ? null : { requestReview: async () => { asked.push('InAppReview.requestReview'); if (fail) throw new Error('no Play'); } }),
        now: () => clock,
        later: (fn) => timers.push(fn),
        cancel: (id) => { timers[id - 1] = null; },
        every: (fn) => polls.push(fn),
        stop: (id) => { polls[id - 1] = null; },
    });
    R.noteLaunch();
    const settle = async () => { timers.splice(0).forEach((f) => f && f()); await new Promise((r) => setImmediate(r)); };
    return {
        R, asked, events, state, settle,
        saved: () => saved,
        tick: (ms) => { clock += ms; },
        now: () => clock,
        setAd: (t) => { adAt = t; },
        poll: async () => { polls.forEach((f) => f && f()); await settle(); },
        /* Finish a game (solved = finished puzzles the save records), leave
           the win card for a calm screen. */
        finishAndLeave: async (solved) => { R.noteGameFinished(solved); R.atCalm(); await settle(); },
    };
}

describe('when the store review pop-up is asked for', () => {
    it('after the 25th game, not the 24th, and the event says so', async () => {
        const f = setup();
        await f.finishAndLeave(24);
        expect(f.asked).toEqual([]);
        await f.finishAndLeave(25);
        expect(f.asked).toEqual(['InAppReview.requestReview']);
        expect(f.events).toEqual([['review_prompt', { action: 'requested' }]]);
        expect(f.saved().lastAskedAt).toBe(f.now());
    });
    it('counts every finished game, replays too, from what the save already records', async () => {
        const f = setup();
        for (let i = 0; i < 24; i++) await f.finishAndLeave(1);   /* the same puzzle, over and over */
        expect(f.saved().finished).toBe(24);
        expect(f.asked).toEqual([]);
        await f.finishAndLeave(1);
        expect(f.asked).toHaveLength(1);
        const g = setup({ stored: { launches: 4 } });
        g.R.noteGameFinished(40);   /* a player from before the counter, 40 puzzles in */
        expect(g.saved().finished).toBe(40);
    });
    it('never on the first launch', async () => {
        const f = setup({ stored: null });
        expect(f.saved().launches).toBe(1);
        await f.finishAndLeave(40);
        expect(f.asked).toEqual([]);
        const g = setup({ launches: 1 });
        expect(g.saved().launches).toBe(2);
        await g.finishAndLeave(40);
        expect(g.asked, 'the second launch is fine').toHaveLength(1);
    });
    it('at most once every 30 days', async () => {
        const f = setup();
        await f.finishAndLeave(25);
        await f.finishAndLeave(26);
        f.tick(29 * DAY);
        await f.finishAndLeave(50);
        expect(f.asked, 'not inside 30 days').toHaveLength(1);
        f.tick(DAY + 1000);
        await f.finishAndLeave(51);
        expect(f.asked, 'again after 30 days').toHaveLength(2);
    });
    it('never within 90 seconds of an interstitial closing', async () => {
        const f = setup();
        f.setAd(f.now() - 89_000);
        await f.finishAndLeave(30);
        expect(f.asked).toEqual([]);
        f.setAd(f.now() - 91_000);
        await f.finishAndLeave(31);
        expect(f.asked).toHaveLength(1);
    });
    it('only on a calm screen, and never while app.js holds it', async () => {
        const f = setup({ calm: false });
        await f.finishAndLeave(30);
        expect(f.asked, 'not on the board, the win card or under a dialog').toEqual([]);
        f.state.calm = true;
        f.R.hold(true);
        f.R.atCalm();
        await f.settle();
        expect(f.asked, 'held while the ad and the reminder offer are decided').toEqual([]);
        f.R.hold(false);
        f.R.atCalm();
        await f.settle();
        expect(f.asked, 'still pending once released').toHaveLength(1);
    });
    it('another card, or starting a level, waits for the next finished game', async () => {
        const f = setup();
        f.R.noteGameFinished(30); f.R.noteOtherCard(); f.R.atCalm(); await f.settle();
        expect(f.asked, 'the ad or the reminder offer came first').toEqual([]);
        f.R.noteGameFinished(31); f.R.noteLevelStart(); f.R.atCalm(); await f.settle();
        expect(f.asked, 'went straight into the next level').toEqual([]);
        f.R.atCalm(); await f.settle();
        expect(f.asked, 'and stays dropped back on the menu').toEqual([]);
        await f.finishAndLeave(32);
        expect(f.asked, 'next game, straight to a calm screen').toHaveLength(1);
    });
    it('a card arriving during the calm delay still stops it', async () => {
        const f = setup();
        f.R.noteGameFinished(30); f.R.atCalm(); f.R.noteOtherCard(); await f.settle();
        expect(f.asked).toEqual([]);
    });
    it('broken or missing storage never blocks it for good', async () => {
        for (const bad of ['not json', [], null, 7, { launches: 'two', lastAskedAt: 'yesterday' },
            { launches: -5, finished: -1, lastAskedAt: -1 }, { launches: 3, lastAskedAt: 1e20 }, { launches: NaN, finished: Infinity }]) {
            const s = readReviewState(bad, T0);
            expect(s.lastAskedAt, JSON.stringify(bad)).toBe(0);
            expect(s.launches).toBeGreaterThanOrEqual(0);
            expect(Number.isFinite(s.finished)).toBe(true);
        }
        const f = setup({ stored: { launches: 3, lastAskedAt: 1e20 } });
        await f.finishAndLeave(30);
        expect(f.asked, 'a last-asked time in the future reads as never').toHaveLength(1);
        expect(readReviewState({ launches: 3, finished: 30, lastAskedAt: T0 }, T0)).toEqual({ launches: 3, finished: 30, lastAskedAt: T0 });
    });
    it('a refused request is still recorded, and never retried this month', async () => {
        const f = setup({ fail: true });
        await f.finishAndLeave(30);
        expect(f.asked).toHaveLength(1);
        expect(f.saved().lastAskedAt).toBe(f.now());
        await f.finishAndLeave(31);
        expect(f.asked).toHaveLength(1);
    });
    it('never on the web: there is no store', async () => {
        const f = setup({ platform: 'web' });
        await f.finishAndLeave(40);
        expect(f.asked).toEqual([]);
        expect(f.R.state().now).toBe('web');
        expect(blockedBy({ launches: 9, finished: 99, lastAskedAt: 0 }, { platform: 'web', forced: true }, T0)).toBe('web');
    });
    it('Android follows the same rules', async () => {
        const f = setup({ platform: 'android' });
        await f.finishAndLeave(24);
        await f.finishAndLeave(25);
        expect(f.asked).toHaveLength(1);
    });
    it('debugForce asks at the first calm moment of each launch, once, ignoring the rules', async () => {
        const f = setup({ stored: null, config: { debugForce: true }, calm: false });
        await f.poll();
        expect(f.asked, 'not until the screen is calm').toEqual([]);
        f.state.calm = true;
        await f.poll();
        expect(f.asked, 'first launch, no games, still asks').toHaveLength(1);
        await f.finishAndLeave(1);
        await f.poll();
        expect(f.asked, 'once a launch').toHaveLength(1);
        const web = setup({ platform: 'web', config: { debugForce: true } });
        await web.poll();
        expect(web.asked, 'and never on the web').toEqual([]);
    });
    it('has the numbers that were asked for, in one block, with debugForce off', () => {
        expect(REVIEW.review).toEqual({
            minGamesFinished: 25, minLaunches: 2, minDaysBetween: 30, minSecondsAfterAd: 90, calmDelayMs: 800, debugForce: false,
        });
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
