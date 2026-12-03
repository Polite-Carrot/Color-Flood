/* review-config.js — the store review prompt and the feedback form, in one
 * place: when the review sheet may appear, the feedback form's wording, and
 * where feedback is sent. js/review.js holds the logic and app.js the
 * screens; neither has a number or a sentence of its own. */
export const REVIEW = {
    /* The game's name as players see it, and the id written with each piece
       of feedback so one Firestore collection can serve several games. */
    GAME_NAME: 'Color Flood',
    GAME_ID: 'color-flood',
    /* ── The store review sheet ─────────────────────────────────────────────
       Apple's and Google's own "Enjoying this app?" sheets, through
       @capawesome/capacitor-app-review. Asked for at the seam after a win
       card, once the player has finished campaign level MIN_LEVEL in either
       mode; never within AD_GAP_SECONDS of an interstitial closing; and at
       most once every COOLDOWN_DAYS. iOS and Android also apply their own
       limits on top (Apple: at most 3 times a year), and decide for
       themselves whether the sheet actually shows. Phones only: the web build
       has no store sheet. */
    MIN_LEVEL: 25,
    AD_GAP_SECONDS: 90,
    COOLDOWN_DAYS: 30,
    /* ── Feedback (Settings → Send feedback) ───────────────────────────────── */
    MESSAGE_MAX: 1000,
    ANDROID_PACKAGE: 'com.politecarrot.colorflood',
    IOS_BUNDLE_ID: 'com.politecarrot.colorflood',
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
        settingsRow: 'Send feedback',
        settingsButton: 'Write…',
        feedbackTitle: 'Send feedback',
        feedbackLine: 'Ideas, problems, a level that felt unfair? We read every message.',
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
        close: 'Close',
    },
    /* ── Testing ─────────────────────────────────────────────────────────────
       With DEBUG true, tapping the "Settings" title five times asks for the
       review sheet straight away, ignoring the rules above (and recording
       nothing). Apple shows it every time in a build run from Xcode, never in
       TestFlight; Google shows it only in a build installed from Play (an
       internal test track or internal app sharing). Keep DEBUG false in
       release builds. */
    DEBUG: false,
};
