/* review.js — the stores' own review pop-up (when it may be asked for), and
 * the feedback form's trip to Firestore.
 *
 * No DOM here: app.js says when a game is finished, when a level starts, when
 * another card came up and whether the screen is calm, and draws the
 * feedback form. Every number lives in review-config.js (the `review` block).
 *
 * The pop-up is Apple's StoreKit sheet and Google Play's in-app review card,
 * through @capacitor-community/in-app-review, and nothing else: no question
 * of ours before it, no stars, never the store page. It is asked for once the
 * player is back on a calm screen after leaving a win card, when:
 *   - the game just finished was at least the minGamesFinished-th (25), all
 *     kinds together;
 *   - the app has been opened at least minLaunches times (never on the first);
 *   - no other card (the interstitial, the reminder offer) came up on the way
 *     from that win card, and no level was started: then it waits for the
 *     next finished game;
 *   - no interstitial closed in the last minSecondsAfterAd (90) seconds;
 *   - it has not asked in the last minDaysBetween (30) days.
 * Never mid-level, never over the win card or any other dialog, never on the
 * website. Neither store says whether the pop-up showed or what was rated, so
 * there is no "answered" state: only when it last asked.
 *
 * Adapted from Color Match & Merge's js/review.js (window.Review).
 *
 * Feedback is written with Firestore's REST API — one HTTPS request, no
 * Firebase SDK — because js/ is plain ES modules with no bundler, and the
 * same request then works unchanged on iOS, Android and the web. On a phone it
 * goes through Capacitor's built-in native HTTP (CapacitorHttp), so the web
 * view's CORS rules never come into it; on the web it is a plain fetch.
 * firestore.rules allows exactly this document to be created and nothing else. */
import { REVIEW } from "./review-config.js";
const DAY = 24 * 60 * 60 * 1000;
/* ------------------------------------------------------------------ the review pop-up */
const isCount = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0;
/* Kept in the save as saved.review: { launches, finished, lastAskedAt }.
   A setting, not progress: Reset progress leaves it alone. Anything missing,
   mangled or impossible (a negative count, a time in the future) is read as
   "never", so broken storage can delay the pop-up but never block it for
   good. */
export function readReviewState(got, now = Date.now()) {
    const out = { launches: 0, finished: 0, lastAskedAt: 0 };
    if (!got || typeof got !== 'object' || Array.isArray(got))
        return out;
    if (isCount(got.launches))
        out.launches = Math.floor(got.launches);
    if (isCount(got.finished))
        out.finished = Math.floor(got.finished);
    if (isCount(got.lastAskedAt) && got.lastAskedAt <= now + DAY)
        out.lastAskedAt = Math.floor(got.lastAskedAt);
    return out;
}
/* The highest campaign level finished in either mode (sent with feedback). */
export function levelReached(progress) {
    let top = 0;
    for (const mode of ['flood', 'merge']) {
        const best = progress?.[mode]?.best || [];
        for (let i = best.length - 1; i >= 0; i--) {
            if (best[i] > 0) {
                top = Math.max(top, i + 1);
                break;
            }
        }
    }
    return top;
}
/* Why it would not ask right now, or '' when it would. Pure. Whether the
   screen is calm is app.js's call, checked separately.
     state   readReviewState()
     ctx     { platform, lastAdAt, forced }   lastAdAt: ms, 0 = none
     now     ms */
export function blockedBy(state, ctx, now, cfg = REVIEW.review) {
    if (ctx.platform !== 'ios' && ctx.platform !== 'android')
        return 'web';
    if (ctx.forced)
        return '';
    if (state.launches < cfg.minLaunches)
        return 'first-launch';
    if (state.finished < cfg.minGamesFinished)
        return 'too-few-games';
    if (ctx.lastAdAt && now - ctx.lastAdAt < cfg.minSecondsAfterAd * 1000)
        return 'ad';
    if (state.lastAskedAt && now - state.lastAskedAt < cfg.minDaysBetween * DAY)
        return 'waiting';
    return '';
}
function capacitor() {
    return typeof window === 'undefined' ? null : window.Capacitor;
}
function platformNow() {
    try {
        const cap = capacitor();
        if (cap?.isNativePlatform?.()) {
            const p = cap.getPlatform();
            if (p === 'ios' || p === 'android')
                return p;
        }
    }
    catch { /* web */ }
    return 'web';
}
let inAppReview = null;
function pluginNow() {
    if (inAppReview)
        return inAppReview;
    const cap = capacitor();
    if (platformNow() === 'web' || !cap?.registerPlugin)
        return null;
    try {
        inAppReview = cap.registerPlugin('InAppReview');
    }
    catch {
        inAppReview = null;
    }
    return inAppReview;
}
/* The scheduler. One per app (Review, below); tests make their own with
   their own clock, timers, storage and plugin. */
export function makeReview(cfg = REVIEW.review) {
    const h = {
        read: () => null,
        write: (_state) => { },
        isCalm: () => false,
        lastAdAt: () => 0,
        track: (_name, _params) => { },
        platform: platformNow,
        plugin: pluginNow,
        now: () => Date.now(),
        later: (fn, ms) => setTimeout(fn, ms),
        cancel: (id) => clearTimeout(id),
        every: (fn, ms) => setInterval(fn, ms),
        stop: (id) => clearInterval(id),
    };
    /* A finished game that may lead to the pop-up, until the player starts
       another level or another card comes up first. */
    let pending = false;
    /* app.js is still deciding what follows a win card (the ad, the reminder
       offer). */
    let held = false;
    let timer = null;
    let forcedOnce = false;
    const stored = () => readReviewState(h.read(), h.now());
    const forcing = () => cfg.debugForce && !forcedOnce;
    function why(now = h.now()) {
        if (h.platform() === 'web')
            return 'web';
        if (!pending)
            return 'no-finished-game';
        return blockedBy(stored(), { platform: h.platform(), lastAdAt: h.lastAdAt() || 0, forced: forcing() }, now, cfg);
    }
    function clear() {
        if (timer !== null)
            h.cancel(timer);
        timer = null;
    }
    /* The moment has passed: wait for the next finished game. */
    function cancel() {
        pending = false;
        clear();
    }
    async function request() {
        const plugin = h.plugin();
        if (!plugin?.requestReview)
            return false;
        pending = false;
        if (cfg.debugForce)
            forcedOnce = true;
        /* Recorded before the call: if it throws, asking again at the next calm
           moment would be worse than having asked once fewer. */
        const s = stored();
        s.lastAskedAt = h.now();
        h.write(s);
        h.track('review_prompt', { action: 'requested' });
        try {
            await plugin.requestReview();
            return true;
        }
        catch {
            return false;
        }
    }
    function atCalm() {
        clear();
        if (!pending || held || h.platform() === 'web')
            return;
        timer = h.later(() => {
            timer = null;
            if (held || !h.isCalm())
                return;
            const reason = why();
            if (reason) {
                /* Inside the 30 days (or on the first launch) every later game
                   this launch would be refused too. */
                if (reason === 'waiting' || reason === 'first-launch')
                    pending = false;
                return;
            }
            void request();
        }, cfg.calmDelayMs);
    }
    return {
        /* hooks: { read, write, isCalm, lastAdAt, track } and, in tests,
           { platform, plugin, now, later, cancel, every, stop } */
        use(hooks) { Object.assign(h, hooks); },
        /* Once per launch, after the save is restored. */
        noteLaunch() {
            const s = stored();
            s.launches += 1;
            h.write(s);
            if (!cfg.debugForce || h.platform() === 'web')
                return;
            /* debugForce asks at the first calm moment, and the first one is the
               menu at launch, reached without any screen change: look for it once
               a second until the privacy sheet and first-run questions are gone. */
            pending = true;
            let tries = 0;
            const poll = h.every(() => {
                if (forcedOnce || ++tries > 120)
                    return void h.stop(poll);
                if (!held && h.isCalm()) {
                    h.stop(poll);
                    atCalm();
                }
            }, 1000);
        },
        /* A game was just finished. atLeast: the finished puzzles the save
           records, so a player from before this counter existed starts from
           what they have actually done. */
        noteGameFinished(atLeast = 0) {
            const s = stored();
            s.finished = Math.max(s.finished + 1, Math.floor(Number(atLeast)) || 0);
            h.write(s);
            pending = forcing() || s.finished >= cfg.minGamesFinished;
        },
        noteLevelStart: cancel,
        noteOtherCard: cancel,
        hold(on) {
            held = !!on;
            if (held)
                clear();
        },
        /* app.js calls this whenever the player may have reached a calm screen. */
        atCalm,
        /* Debug, from Safari Web Inspector or chrome://inspect on a debug build:
             Review.state()       why it would or would not ask now
             Review.debugShow()   ask now, whatever the rules say
             Review.debugReset()  forget when it last asked */
        state() {
            return { stored: stored(), pending, held, calm: h.isCalm(), now: why() || 'would ask', platform: h.platform() };
        },
        debugShow() {
            pending = true;
            return request();
        },
        debugReset() {
            const s = stored();
            s.lastAskedAt = 0;
            h.write(s);
            return s;
        },
    };
}
export const Review = makeReview();
/* ------------------------------------------------------------------ feedback */
export function validEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}
/* Check what the player typed. Returns the cleaned values, or the reason it
   cannot be sent ('message' or 'email'). */
export function checkFeedback(message, email, cfg = REVIEW) {
    const m = String(message || '').trim();
    const e = String(email || '').trim();
    if (!m)
        return { error: 'message' };
    if (e && !validEmail(e))
        return { error: 'email' };
    return { message: m.slice(0, cfg.MESSAGE_MAX), email: e || null };
}
/* The phone, as far as the feedback needs it. The Device and App plugins on a
   phone; the browser's own description of itself on the web. */
export async function deviceInfo(platform, nav = typeof navigator === 'undefined' ? {} : navigator) {
    const info = { platform, osVersion: 'unknown', deviceModel: 'unknown', appVersion: 'web', locale: nav.language || 'unknown' };
    const cap = typeof window === 'undefined' ? null : window.Capacitor;
    if (platform !== 'web' && cap?.registerPlugin) {
        try {
            const d = await cap.registerPlugin('Device').getInfo();
            info.osVersion = String(d.osVersion || 'unknown');
            info.deviceModel = String(d.model || 'unknown');
        }
        catch { /* keep unknown */ }
        try {
            const a = await cap.registerPlugin('App').getInfo();
            info.appVersion = a.build ? a.version + ' (' + a.build + ')' : String(a.version);
        }
        catch {
            info.appVersion = 'unknown';
        }
        try {
            const l = await cap.registerPlugin('Device').getLanguageTag();
            if (l?.value)
                info.locale = l.value;
        }
        catch { /* navigator.language stands */ }
    }
    else {
        const ua = String(nav.userAgent || '');
        const os = ua.match(/(iPhone OS|CPU OS|Android|Mac OS X|Windows NT) ([\d._]+)/);
        if (os)
            info.osVersion = os[1].replace(/^CPU /, '') + ' ' + os[2].replace(/_/g, '.');
        info.deviceModel = /iPad/.test(ua) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : 'browser';
    }
    return info;
}
/* Trimmed to the same limits firestore.rules enforces, so an unusually long
   device name can never get a whole message refused. */
const str = (v, max) => ({ stringValue: (String(v || '').slice(0, max) || 'unknown') });
/* The Firestore REST "commit" body that creates one feedback document.
   createdAt is set by the server (REQUEST_TIME), which is what the rules
   check it against; currentDocument.exists=false makes it a create, never an
   overwrite. */
export function feedbackWrite(fb, id, cfg = REVIEW) {
    const name = 'projects/' + cfg.FIREBASE.PROJECT_ID + '/databases/(default)/documents/' + cfg.FIREBASE.COLLECTION + '/' + id;
    return {
        writes: [{
                update: {
                    name,
                    fields: {
                        message: { stringValue: String(fb.message).slice(0, cfg.MESSAGE_MAX) },
                        email: fb.email ? { stringValue: String(fb.email).slice(0, 254) } : { nullValue: null },
                        gameId: str(cfg.GAME_ID, 64),
                        appVersion: str(fb.appVersion, 64),
                        platform: { stringValue: fb.platform },
                        osVersion: str(fb.osVersion, 64),
                        deviceModel: str(fb.deviceModel, 128),
                        locale: str(fb.locale, 35),
                        levelReached: { integerValue: String(Math.max(0, Math.floor(fb.levelReached || 0))) },
                    },
                },
                updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
                currentDocument: { exists: false },
            }],
    };
}
/* A Firestore-style random id, made on the device so no extra request is
   needed to create the document. */
export function newId(rand = Math.random) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let id = '';
    for (let i = 0; i < 20; i++)
        id += chars[Math.floor(rand() * chars.length)];
    return id;
}
/* Send it. Resolves true when Firestore has it; false on any failure (no
   network, rules refused it, database missing), so the dialog can keep the
   player's text and let them try again. */
export async function sendFeedback(fb, cfg = REVIEW) {
    const platform = fb.platform;
    const key = cfg.FIREBASE.API_KEY[platform] || cfg.FIREBASE.API_KEY.android;
    const url = 'https://firestore.googleapis.com/v1/projects/' + cfg.FIREBASE.PROJECT_ID +
        '/databases/(default)/documents:commit?key=' + encodeURIComponent(key);
    const body = feedbackWrite(fb, newId(), cfg);
    const headers = { 'Content-Type': 'application/json' };
    /* Harmless if the key has no app restriction; needed if it has one. */
    if (platform === 'ios')
        headers['X-Ios-Bundle-Identifier'] = cfg.IOS_BUNDLE_ID;
    if (platform === 'android')
        headers['X-Android-Package'] = cfg.ANDROID_PACKAGE;
    try {
        const cap = typeof window === 'undefined' ? null : window.Capacitor;
        if (platform !== 'web' && cap?.registerPlugin) {
            const res = await cap.registerPlugin('CapacitorHttp').request({ url, method: 'POST', headers, data: body });
            return res && res.status >= 200 && res.status < 300;
        }
        const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
        return res.ok;
    }
    catch {
        return false;
    }
}
