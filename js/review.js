/* review.js — "Enjoying the game?" (the capacitor-game-services skill), and
 * the feedback form's trip to Firestore.
 *
 * No DOM here: app.js draws the question and the form. After the
 * afterDailies-th (7) finished daily, once per install, on a phone, from a win
 * card's button with nothing else open: Yes asks for the store's own review
 * sheet (@capacitor-community/in-app-review); Not really opens the private
 * feedback form. No stars and never the store page: Apple 5.6.1 and Google's
 * In-App Review rules forbid gating ratings.
 *
 * Feedback is written with Firestore's REST API — one HTTPS request, no
 * Firebase SDK — because js/ is plain ES modules with no bundler, and the
 * same request then works unchanged on iOS, Android and the web. On a phone it
 * goes through Capacitor's built-in native HTTP (CapacitorHttp), so the web
 * view's CORS rules never come into it; on the web it is a plain fetch.
 * firestore.rules allows exactly this document to be created and nothing else. */
import { REVIEW } from "./review-config.js";
/* ------------------------------------------------------------------ "Enjoying the game?" */
/* Whether the question may come up now: on a phone, never asked before on
   this install, and enough dailies done. Whether the screen is free is
   app.js's call. */
export function mayAskReview({ platform, asked, dailies }, cfg = REVIEW.review) {
    return (platform === 'ios' || platform === 'android') && !asked && dailies >= cfg.afterDailies;
}
/* The store's own sheet. The OS decides whether it actually appears and
   never says what was rated. */
export async function requestStoreReview() {
    const cap = typeof window === 'undefined' ? null : window.Capacitor;
    try {
        await cap.registerPlugin('InAppReview').requestReview();
        return true;
    }
    catch {
        return false;
    }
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
