/* review.js — the "Do you like Color Flood?" prompt: when it may appear,
 * where Yes leads, and how No's feedback reaches Firestore.
 *
 * No DOM here: app.js draws the dialogs and calls in. Every number and every
 * sentence lives in review-config.js.
 *
 * Feedback is written with Firestore's REST API — one HTTPS request, no
 * Firebase SDK — because js/ is plain ES modules with no bundler, and the
 * same request then works unchanged on iOS, Android and the web. On a phone it
 * goes through Capacitor's built-in native HTTP (CapacitorHttp), so the web
 * view's CORS rules never come into it; on the web it is a plain fetch.
 * firestore.rules allows exactly this document to be created and nothing else. */
import { REVIEW } from "./review-config.js";
const DAY = 24 * 60 * 60 * 1000;
/* ------------------------------------------------------------------ state */
/* Kept in the save as saved.review. A setting, not progress: Reset progress
   leaves it alone, so nobody is asked again just for starting over.
     launches  times the game has been opened (first launch = 1)
     nextAt    the earliest time it may appear again (ms), 0 = no limit yet
     done      true after Yes or after feedback was sent: never again */
export function readReviewState(got) {
    const from = (got && typeof got === 'object' ? got : {});
    const num = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
    return { launches: num(from.launches), nextAt: num(from.nextAt), done: from.done === true };
}
/* The highest campaign level finished in either mode. */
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
/* Whether the prompt may appear now. Pure.
     state   readReviewState()
     ctx     { levelReached, dailies, platform, adJustShown }
     now     ms */
export function eligible(state, ctx, now, cfg = REVIEW) {
    if (state.done)
        return false;
    if (state.launches < cfg.MIN_LAUNCHES)
        return false;
    if (ctx.adJustShown)
        return false;
    if (!(ctx.levelReached >= cfg.MIN_LEVEL || ctx.dailies >= cfg.MIN_DAILIES))
        return false;
    if (state.nextAt && now < state.nextAt)
        return false;
    return storeLinks(ctx.platform, cfg).length > 0;
}
/* What answering does to the state. 'yes' and 'sent' end it for good;
   'later' (Not now, or closing it) brings it back after SNOOZE_DAYS; 'no'
   (feedback cancelled) after COOLDOWN_DAYS. */
export function answered(state, answer, now, cfg = REVIEW) {
    if (answer === 'yes' || answer === 'sent')
        return { ...state, done: true };
    const days = answer === 'later' ? cfg.SNOOZE_DAYS : cfg.COOLDOWN_DAYS;
    return { ...state, nextAt: now + days * DAY };
}
/* Shown at all is the 30-day mark, whatever the answer turns out to be — so
   an app closed with the dialog open still waits its month. */
export function shown(state, now, cfg = REVIEW) {
    return { ...state, nextAt: now + cfg.COOLDOWN_DAYS * DAY };
}
/* ------------------------------------------------------------------ stores */
export function iosUrl(cfg = REVIEW) {
    return cfg.IOS_APP_ID ? 'https://apps.apple.com/app/id' + cfg.IOS_APP_ID + '?action=write-review' : '';
}
export function playUrls(cfg = REVIEW) {
    return {
        market: 'market://details?id=' + cfg.ANDROID_PACKAGE,
        web: 'https://play.google.com/store/apps/details?id=' + cfg.ANDROID_PACKAGE,
    };
}
/* The store pages Yes can lead to on this platform. A phone only ever offers
   its own store; the web build offers whichever are live. */
export function storeLinks(platform, cfg = REVIEW) {
    if (platform === 'ios')
        return cfg.IOS_APP_ID ? [{ store: 'ios', url: iosUrl(cfg) }] : [];
    if (platform === 'android')
        return [{ store: 'android', url: playUrls(cfg).market }];
    const out = [];
    if (cfg.IOS_APP_ID)
        out.push({ store: 'ios', url: iosUrl(cfg) });
    if (cfg.ANDROID_PUBLISHED)
        out.push({ store: 'android', url: playUrls(cfg).web });
    return out;
}
/* Open the review page. Capacitor hands any navigation outside the app to the
   system, so on a phone this opens the App Store or the Play Store app.
   market:// needs the Play Store app; if the page is still on screen a moment
   later, nothing caught it, and the https page is opened instead. */
export function openStore(platform, cfg = REVIEW, win = window) {
    if (platform === 'ios') {
        win.location.href = iosUrl(cfg);
        return;
    }
    if (platform === 'android') {
        const { market, web } = playUrls(cfg);
        let left = false;
        const away = () => { if (win.document.visibilityState === 'hidden')
            left = true; };
        win.document.addEventListener('visibilitychange', away);
        win.location.href = market;
        win.setTimeout(() => {
            win.document.removeEventListener('visibilitychange', away);
            if (!left)
                win.location.href = web;
        }, 1500);
    }
}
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
        headers['X-Ios-Bundle-Identifier'] = 'com.politecarrot.colorflood';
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
/* Fill the wording's {game}. */
export function copy(text, cfg = REVIEW) {
    return String(text).replace(/\{game\}/g, cfg.GAME_NAME);
}
