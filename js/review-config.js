/* review-config.js — the store review pop-up and the feedback form, in one
 * place: when the review pop-up may be asked for (the `review` block), the
 * feedback form's wording, and where feedback is sent. js/review.js holds the logic and app.js the
 * screens; neither has a number or a sentence of its own. */
export const REVIEW = {
    /* The game's name as players see it, and the id written with each piece
       of feedback so one Firestore collection can serve several games. */
    GAME_NAME: 'Color Flood',
    GAME_ID: 'color-flood',
    /* ── "Enjoying the game?" (the capacitor-game-services skill) ───────────────
       Asked once per install, app only, after leaving a win card. Yes opens
       the store's own review sheet (@capacitor-community/in-app-review);
       Not really opens the private feedback form. Never stars, never the
       store page: Apple 5.6.1 and Google's In-App Review rules forbid it. */
    review: {
        /* Finished daily puzzles before it may ask. */
        afterDailies: 7,
        /* Wait after the win card's button has navigated, then ask only if
           nothing else is open. */
        delayMs: 600,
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
        askTitle: 'Enjoying the game?',
        askLine: 'Seven daily puzzles down. How is it going?',
        askYes: 'Yes',
        askNo: 'Not really',
        betterTitle: 'What could we do better?',
        betterLine: 'This goes straight to us, not to the app store.',
        betterPlaceholder: 'Tell us what to change…',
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
