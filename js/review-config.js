/* review-config.js — the store review pop-up and the feedback form, in one
 * place: when the review pop-up may be asked for (the `review` block), the
 * feedback form's wording, and where feedback is sent. js/review.js holds the logic and app.js the
 * screens; neither has a number or a sentence of its own. */
export const REVIEW = {
    /* The game's name as players see it, and the id written with each piece
       of feedback so one Firestore collection can serve several games. */
    GAME_NAME: 'Color Flood',
    GAME_ID: 'color-flood',
    /* ── The store review pop-up ─────────────────────────────────────────────
       The stores' own pop-up and nothing else (@capacitor-community/in-app-
       review): Apple's StoreKit sheet, Google Play's in-app review card. No
       question of ours comes before it, no stars, and it never opens the
       store page: Apple guideline 5.6.1 and Google's In-App Review rules
       forbid all three. Asked for once the player is back on a calm screen
       (menu, level list, Random, calendar, nothing open over it) after
       leaving a win card. App only; the website never asks. Every number
       for it is here. */
    review: {
        /* Games finished, all kinds together (both campaigns, the daily,
           random boards, replays too). 25 = it may ask after the 25th, and
           after any later one. */
        minGamesFinished: 25,
        /* Launches of the app, this one included. 2 = never on the first. */
        minLaunches: 2,
        /* At most once in this many days. Apple adds its own limit (3 times
           in 365 days) and Google an unpublished quota; neither says whether
           the pop-up showed or what was rated, so all the game remembers is
           when it last asked. */
        minDaysBetween: 30,
        /* Never within this many seconds of an interstitial ad closing. */
        minSecondsAfterAd: 90,
        /* Once the player is back on a calm screen, wait this long and check
           it is still calm before asking. */
        calmDelayMs: 800,
        /* Testing only: ask at the first calm moment of every launch,
           ignoring the numbers above, so a build run from Xcode or Android
           Studio shows the sheet. Never ship with this true. */
        debugForce: false,
    },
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
};
