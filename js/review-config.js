/* review-config.js — everything about the "Do you like Color Flood?" prompt
 * that you might want to change, in one place: the wording, when it appears,
 * the store links, and where feedback is sent. js/review.js holds the logic
 * and app.js the screens; neither has a number or a sentence of its own.
 *
 * ⚠ PLACEHOLDERS — search this file for "FILL IN" before release. */
export const REVIEW = {
    /* The game's name as players see it, and the id written with each piece
       of feedback so one Firestore collection can serve several games. */
    GAME_NAME: 'Color Flood',
    GAME_ID: 'color-flood',
    /* ── When it may appear ───────────────────────────────────────────────
       After the player has finished campaign level MIN_LEVEL in either mode,
       or MIN_DAILIES daily puzzles, whichever comes first. Only at the seam
       after a win card, never during a board, never in the first launch, and
       never straight after an interstitial ad. */
    MIN_LEVEL: 5,
    MIN_DAILIES: 3,
    /* 2 = not during the first launch of the app; from the second on. */
    MIN_LAUNCHES: 2,
    /* At most once every COOLDOWN_DAYS. "Not now" brings it back after
       SNOOZE_DAYS instead. Never again after Yes, or after feedback is sent. */
    COOLDOWN_DAYS: 30,
    SNOOZE_DAYS: 7,
    MESSAGE_MAX: 1000,
    /* ── Stores ──────────────────────────────────────────────────────────── */
    /* FILL IN: the numeric Apple ID from App Store Connect → your app → App
       Information → "Apple ID" (e.g. '6745123456'). While this is empty the
       prompt is never shown on iOS, because Yes would lead nowhere. */
    IOS_APP_ID: '',
    ANDROID_PACKAGE: 'com.politecarrot.colorflood',
    /* The web build offers the prompt only if it can link to a live store
       page: the App Store once IOS_APP_ID is filled in, Google Play once this
       is true. FILL IN: set to true when the app is live on Google Play. */
    ANDROID_PUBLISHED: false,
    /* ── Where feedback goes ─────────────────────────────────────────────── */
    /* Firestore, through its REST API: one HTTPS request, no SDK. These are
       the standard PUBLIC Firebase client values, the same ones already
       committed in GoogleService-Info.plist and google-services.json — not
       secrets. What protects the data is firestore.rules (create-only). */
    FIREBASE: {
        PROJECT_ID: 'color-flood-730d7',
        COLLECTION: 'feedback',
        API_KEY: {
            ios: 'AIzaSyDwp3WSP7wqeG7C5pcE_Afw2HxjabMepN4',
            android: 'AIzaSyD_0ioGGadgKnTffZEjfNgZlSH9WiYMAyI',
            /* FILL IN (optional): a web app's apiKey, if you register one in
               the Firebase console. Empty means the web build uses the
               Android key. */
            web: '',
        },
    },
    /* ── Wording ─────────────────────────────────────────────────────────── */
    COPY: {
        askTitle: 'Do you like {game}?',
        askLine: 'It helps a lot to know.',
        yes: 'Yes!',
        no: 'Not really',
        later: 'Not now',
        /* Shown on the web after Yes, above the store links. */
        webStoresTitle: 'Thank you!',
        webStoresLine: 'A rating on the store helps other players find {game}.',
        appStore: 'Rate on the App Store',
        googlePlay: 'Rate on Google Play',
        close: 'Close',
        feedbackTitle: 'Sorry to hear that',
        feedbackLine: 'What would make {game} better? We read every message.',
        messageLabel: 'Your message',
        messagePlaceholder: 'Tell us what you think…',
        emailLabel: 'Email (optional, if you would like a reply)',
        emailPlaceholder: 'you@example.com',
        submit: 'Send',
        sending: 'Sending…',
        cancel: 'Cancel',
        needMessage: 'Please write a message first.',
        badEmail: 'That email address does not look right. Leave it empty if you prefer.',
        failed: 'That did not send. Check your connection and try again: your message is still here.',
        thanksTitle: 'Thanks!',
        thanksLine: 'Your feedback has been sent.',
    },
    /* ── Testing ─────────────────────────────────────────────────────────────
       Opening the page with ?review=force shows the prompt a moment after it
       loads (web, or a Capacitor live-reload build). With DEBUG true, tapping
       the "Settings" title five times shows it in the app too. A forced prompt
       records nothing, so testing never uses up the real one.
       Keep DEBUG false in release builds. */
    DEBUG: false,
};
