# Color Flood

A puzzle about flooding a board with one color, in as few moves as you are
given.

The board is a grid, and the bottom-left corner is the **blob** — the run of
touching cells that share its color. Pick a color and the blob becomes it,
swallowing whatever it now matches along its edge. Win by turning the whole
board one color, inside the moves you are given.

Every level knows its own **par** — the fewest moves that will finish it,
found by search, not estimated. The easier settings give you par and a little
room; the hardest give you par exactly.

**Play it:** https://polite-carrot.github.io/Color-Flood/

Two games. **Flood** starts in one corner. **Merge** starts in two opposite
corners and one color steers both at once — they become one blob the moment
they touch.

A hundred levels of each in order, a daily puzzle that is the same board for
everybody, and random ones at five sizes. Every level is generated in the
page: nothing is fetched, nothing is stored on a server, and the whole site is
a few files of plain ES modules.

## Where the levels come from

The obvious way to make one of these is to fill a grid with random colors and
then work out how long it takes to solve. That is a bad idea twice over. Par
comes out wherever it lands, so you cannot ask for a three-move puzzle; and
finding par means a search, which is fine when a board can be solved and
expensive when it cannot — proving no five-move solution exists means
exhausting every five-move line there is.

So the board is built **backwards**, from an answer known before a single cell
is colored.

1. Layer 1 is one cell: the corner the blob starts in.
2. Layer 2 is a band around it. Layer 3 is a band around those two. And so on.
3. Adjacent layers never share a color, so the solution is simply: recolor to
   layer 2's color, then layer 3's, then layer 4's.

`targetMoves` layers out is `targetMoves` moves in, and it is exactly that
rather than at most that:

- A move only takes cells touching the blob, and the only layer touching the
  blob is the next one out — so no move can skip a layer.
- Touching layers differ in color — so no move can take two layers at once.

Every layer therefore costs exactly one move. The intended line is not merely
*a* solution, it is *the* shortest one, and the search only ever confirms what
the construction already settled. Colors are still reused between layers that
do not touch, which is what lets a nine-move board run on four colors.

### Why the layers are ragged

Bands alone give a board that steps evenly out from the corner and reads as a
target rather than a puzzle. They also come out lopsided: the first layers are
a few cells and the last one is most of the board.

So each layer takes the band it must have and then grows a random blob past
it, sized so the layers still to come get a fair share of what is left. That
is the whole difference between a board you look at and a board you look into.

### Why one color per layer was not a game

The construction above is elegant and it produced, for a while, a game with no
decisions in it at all.

Look again at the invariant: layer *n* touches only layers *n−1*, *n* and
*n+1*. The blob is always exactly layers 1..*n*. So the only layer on the
blob's edge is *n+1* — and if a layer is one color, that is **one legal move,
every turn, on every board**. Measured across the five difficulties, the
number of colors touching the blob averaged 1.00, 1.00, 1.04, 1.08 and 1.11,
and a strategy that never looks past the current move finished 100% of boards
of every difficulty inside par.

The exactness and the emptiness were the same property. A layer that is one
color is a layer that costs exactly one move, and a layer that costs exactly
one move is a layer you cannot get wrong. No amount of tuning reaches that;
the layer had to stop being one color.

So each layer is now cut into a few connected **patches**, and the patches are
colored so no two that touch match. The blob's edge carries two, three, four
colors. Taking one patch does not take its neighbours. And the order matters,
because a patch of layer *n+1* becomes reachable the moment the layer-*n*
patch beside it is absorbed — so the layers interleave rather than falling
like dominoes.

| | Colors on the blob's edge | Turns with no choice | Greedy wins |
|---|---|---|---|
| One color per layer | 1.00 – 1.11 | 90 – 100% | 100% |
| Cut into patches | 1.83 – 2.79 | 16 – 40% | 3 – 99% |

What it costs is the exact par. A layer is no longer one move, so the answer
is whatever `solve` says — and `solve` had to be rewritten, because breadth-
first search was only ever adequate when there was nothing to search.

### Merge: two fronts, one steering wheel

The sort game's merge mode mixes colors — red and yellow make orange. That
does not port: flooding never brings two colors together as materials, so
there is nothing to mix. What does port is the *shape* of a second mode.

Merge deals two origins, in opposite corners, and a move recolors **both**.
That single rule is the whole mode, and it is the interesting one because
every choice is a compromise: the color that opens up the bottom-left front is
often the wrong one top-right. It also means the fronts always wear the same
color as each other, so they merge on contact — there is no merging step in
the code, no merged flag, no moment to get wrong. They are one region when
they touch, by the same rule that made them two.

Almost everything generalised rather than forking. `origins` is a list, of one
or two; the layer growth takes several seeds; the blob is whatever is
connected to *an* origin; the heuristic became multi-source. There is no
second code path for the two-front case, which matters because the bugs that
survive are the ones in the rarely-taken branch.

Three things did have to change, and each was found by a board refusing to
generate rather than by thinking about it:

- **Layers stopped being one region.** A front's own ring already arrives in
  pieces — the two cells beside a corner origin touch it but not each other —
  which is why the joining step exists. Joining *across* fronts would thread a
  path the width of the board, so it is off for Merge and the invariant
  relaxes to "every piece hangs off the layer below it".
- **Patches had to be cut per piece**, not per layer. Growing patch seeds
  across a layer that arrives in pieces leaves whole pieces unreached, and
  those used to be swept into one patch. A patch in nineteen pieces is not a
  patch.
- **Pocket absorption had to keep one region per front.** It kept only the
  largest, which is right with one front and catastrophic with two: once the
  fronts meet, the remaining board is genuinely in two parts and the smaller
  one was being swallowed whole into a single layer. 170 boards in 200 died
  that way.

**Merge boards are smaller than Flood's at the same difficulty name**, and
that is a cost rather than a choice. par has to be searched for, and two
fronts make the search far more expensive — see below. Measured, a two-front
13×13 took ten seconds to deal and a 15×15 over a minute. Eleven across is
where it stays under a second, so eleven across is where it stops.

### The greedy gate

`greedy` plays the most obvious possible strategy: take whichever color on the
edge swallows the most board, never look further than one move. It exists to
be beaten. **Any board it finishes in par is discarded and another dealt**, so
"this puzzle has something to think about" is a generator invariant enforced
on every level, not a hope.

That check is the one that would have caught the original problem on day one.
Nothing else did — every board was solvable, every test was green, and the
game was still a matter of clicking the only lit-up button.

### The solver

`solve` is A*, over board positions, ordered by moves-so-far plus a lower
bound on moves-still-needed, memoised on the position itself.

The bound comes from seeing the board as **regions** rather than cells — a
16×16 board of 256 cells is usually forty or fifty blocks of one color, and a
move absorbs whole regions. Walk that graph out from the blob and take the
furthest region: each move pulls the blob one step along it at best, so a
region five steps out needs at least five more moves. Being a lower bound and
never an overestimate is what keeps the answer exactly optimal rather than
merely good, and it is what makes the search finish at all — plain breadth-
first went from settling a board in a few hundred states to not settling it.

Two fronts broke that bound's usefulness without breaking its correctness. A
region counts as near if *either* front is close to it, so the
furthest-region number collapses towards half what one front would give —
while the real difficulty goes *up*, because one color has to serve both
fronts at once. A* had almost nothing to steer by. Dealing a two-front 11×11
took twenty seconds.

Two fixes, both cheap, together about twenty times faster:

- **A second bound, from the colors.** To swallow a region of color *c* the
  blob has to *be* color *c* at the time, so every color still outside has to
  be played at least once. That count is a floor too, and the larger of two
  floors is a floor, so taking the max keeps the answer exact.
- **Break ties towards depth.** These boards have great slabs of positions
  that all look equally promising, and a tie broken the other way spreads
  across the whole slab before going anywhere. The goal only ever sits at the
  deep end.

The second one sped up ordinary one-front boards too — the test suite went
from 24 seconds to 4.

### Why nine moves does not fit on a 9×9 board

The natural guess for how many layers a board holds is one per diagonal, or
`w + h - 1`. It is wrong, and the reason is worth knowing before anyone tries
to raise the limit.

Cells the same distance from the corner form an anti-diagonal, and cells on an
anti-diagonal touch only at their corners — which is not touching. So a band
at a fixed distance is not one region, and a layer has to be thicker than one
to be one region. What *is* connected is the **L-shaped band**: one arm across
and one arm up, meeting at the corner. Nested L-bands fill a board in
`max(w, h)` of them.

So the ceiling is `max(w, h) - 1` moves — fourteen on a 15×9 board, not
twenty-two. Asking for more throws, with the number it will accept in the
message. A lucky board occasionally squeezes out one extra layer; it is not
offered, because a generator dealing a campaign has to be predictable about
what it takes, and "sometimes" is worse than one fewer.

Start the blob somewhere other than a corner and the ceiling drops, because
the furthest cell is nearer. `bandRadius(width, height, origin)` is the number.

### Stranded islands

`strandChance` drops a small island of an earlier layer's color into the
middle of a later one. The player floods past it, finishes the board around
it, and has to spend a move going back. It is the one setting that makes the
real par differ from the layer count.

The color is copied out of the earlier layer rather than cut out of it.
Removing cells from a layer can break it in two, or strand its neighbours, and
repairing that is worth more than the difficulty is — so the island is a lie
told to the grid, not to the layers, which stay exactly as they were built.

Because it breaks the exactness, any board with an island has its move limit
set by the search rather than by the construction, and a board whose real par
wandered outside `targetMoves..targetMoves+2` is thrown back and another
dealt.

### Why the outer bands look striped

Nested bands filling a fixed board get thinner the more of them there are —
a band's thickness is roughly its area divided by its length, and the bands
near the edge are long. At its ceiling a board has no freedom at all: every
layer has to be exactly one band wider than the last, the ragged growth is
suppressed, and what comes out is stripes.

So the settings all leave the board three bands of slack, and the growth
spends that slack in a few places rather than evenly — each layer bulges into
two to five lobes and stays thin between them, and the next layer has to wrap
those lobes, so the shape compounds outwards instead of being smoothed away.
The middle of a board comes out genuinely blobby; the last band or two,
against the far edge, is thin whatever anyone does. That one is geometry, not
a setting.

## The campaigns

A hundred levels each, in order, unlocking one at a time. **The first five of
each are drawn by hand** and teach one rule apiece; everything after is a
seeded deal on a board that widens as you go.

The whole campaign is a *function*, not a file. Level 87 is worked out from
the number 87, so there is no megabyte of pre-generated boards to ship, and it
deals the same board on every device and will still deal it next year. All 200
levels generate in about six seconds, which is cheap enough that **a test
deals every one of them on every push** — a level that cannot be generated is
a wall a player hits with no way past and no message worth reading.

### The five that are drawn

| Flood | Teaches |
|---|---|
| 1. Your corner | The blob is your corner plus everything touching it that matches |
| 2. One band at a time | You can only take what you are touching |
| 3. Only what touches | A color that touches nothing wastes the move |
| 4. The big one is not always right | Greedy costs you a move here — par 3, greedy 4 |
| 5. Par exactly | From here on, no moves spare |

| Merge | Teaches |
|---|---|
| 1. Two corners | You hold two corners; one color moves both |
| 2. Both at once | Every move recolors both, helpful or not |
| 3. They join when they touch | They are always the same color, so nothing is needed to merge them |
| 4. Suits one, not the other | Every move is a compromise between the ends |
| 5. Par exactly | The real game, from both corners |

Two things about these are worth knowing, because both are the kind of mistake
that would ship quietly.

**Par is not written next to the board.** It is searched for, from the board,
every time. A par typed by hand can be wrong, and it would be wrong *silently*
— the level would still play, it would just be impossible or a gift. The
boards are a few dozen cells and settle in well under a millisecond, so there
is nothing to save by trusting a number. A test then pins the expected par of
each, so an edit to a grid that changes its lesson fails rather than sliding
through.

**Flood 4 has to actually lose.** Its whole claim is that taking the biggest
patch costs a move, so a test asserts `greedy` needs 4 where par is 3. The
first version of that board did not: greedy matched par, and it was teaching
nothing while looking exactly as if it were.

The drawn boards also have to use a run of colors from the start of the
palette with no gaps — the picker shows one swatch per color in the palette,
so a hole means offering a color that appears nowhere on the board, on the
levels whose entire job is teaching what a move does. `campaign.js` throws if
a board leaves one, and a test checks all ten.

### A thousand levels, and where the ramp stops

`CAMPAIGN_LENGTH` is 1000 per mode. Nothing is authored and nothing is
stored: level 640 is the string `flood/campaign/640` handed to the generator,
and it does not exist until somebody taps it.

**The ramp tops out at `RAMP_END = 200`, not at 1000.** Spreading the climb
across the whole campaign was the obvious thing and the wrong one — `t` would
move by a thousandth a level, so 400 and 420 would deal the same size board
with the same palette at the same depth, and the campaign would be ten times
longer with less variety than the hundred had.

**Past the ramp the settings cycle** rather than sitting still, because eight
hundred levels of exactly 16×16, six colours, depth ten is not a campaign
either. A triangle wave over 60 levels takes the board down by up to four
(two in Merge, where 11×11 is already the ceiling the par search can afford)
and brings it back, with the palette dropping a colour only at the bottom of
the swing so the small boards are not also the busiest. Deterministic, like
everything else: level 640 is the same board today and in a year.

The slack keeps breathing up there too — the first four of every ten carry a
spare move, the other six do not. Eight hundred boards at exact par is an
endurance test rather than a campaign.

Dealing costs, sampled across the whole thousand: **Flood 10.7ms mean, 32ms
worst; Merge 49.8ms mean, 358ms worst**. Merge is the expensive one because
its par search carries two fronts, and the `dealing()` spinner is there for
its bad days.

### The ramp

Everything after level five interpolates: the board widens, the palette fills,
the construction deepens, and the moves you get over par run out — three
spare at the start, none by the end, sawing rather than sliding so the
campaign breathes. No table, because a hundred rows is a hundred chances to
fumble one and no way to see the shape.

Merge tops out at 11×11 where Flood reaches 16×16, for the same reason it does
on the Random screen: two fronts make par dear to find.

Progress is the fewest moves each level has been finished in, and the par it
was finished against, in the save (see **Where the save lives**). Both are
stored because "done" and
"done at par" are worth telling apart — and par is stored rather than
recomputed, since working it out means *dealing* every level, which is several
seconds of work to color a grid of numbers.

## On a phone

The site is wrapped for iOS and Android with **Capacitor**, the same way the
sort game is. `android/` and `ios/` are checked in.

```
npx cap sync          # rebuild js/, vendor the ad client, gather www/, copy into both projects
npx cap open android  # then Build > Generate Signed Bundle / APK
npx cap open ios      # then Product > Archive
```

`capacitor.config.js` runs `scripts/check-firebase.js` and
`scripts/sync-www.js` every time the CLI loads it — the same arrangement as
color-sorting — so a plain `npx cap sync` (or `npm run sync`) always rebuilds
before it copies: running `cap sync` against a stale `www/` ships whatever the
last build left behind, silently, and only on the phone.

Capacitor 8. iOS uses **Swift Package Manager** (no CocoaPods, no Podfile);
Android uses the same Gradle setup as color-sorting (AGP 9, Gradle 9.5,
Aliyun mirrors ahead of `google()`).

**There is no IPA or APK in the repository, and there cannot be.** An `.ipa`
needs Xcode and a macOS machine plus an Apple Developer signing identity; an
`.apk` or `.aab` needs the Android SDK and a keystore. Both are signing steps
tied to accounts, which is exactly the sort of thing that should not live in a
git repository. The projects here are ready to open; the button is yours to
press.

`www/` is generated and gitignored. It exists because Capacitor copies its
`webDir` wholesale into the bundle, and this repository's web root is the
repository — pointing it there would ship the scripts, the tests and every
dependency inside the app.

### Icons

`assets/app-icon.svg` is the mark — the flood rising into a corner. The native
icons are generated from it rather than drawn again:

```
npx @capacitor/assets generate --iconBackgroundColor '#a5e2fa' \
    --splashBackgroundColor '#a5e2fa'
```

with `assets/icon.png` (1024, square and opaque — iOS applies its own mask and
rejects transparency, so the SVG's rounded corner is dropped for this one) and
`assets/splash.png` (2732) as the sources.

**Android's adaptive layers are then overwritten**, and that is not optional.
A launcher masks the icon to a circle, a squircle or a rounded square as it
likes, and shows only the middle 72 of the 108-unit frame, of which a 66-unit
circle is all that is guaranteed. An icon generated full-bleed — which is what
one square source gets you — had the corners cut off its own outline under a
round mask, and a broken outline reads as a broken icon. So the mark is drawn
at 46.7/67 scale: the largest square whose diagonal fits that 66-unit circle.

The legacy `ic_launcher.png` still comes from the full-bleed source, because
pre-adaptive Android draws it unmasked. Handing the tool `icon-foreground.png`
and `icon-background.png` instead of a plain icon looked like the tidy way to
do this and quietly produced **blank** legacy icons — a sky-blue square with
no mark on it. Hence the order: generate everything from the square source,
then replace the five adaptive foregrounds and backgrounds.

### Which way up

Portrait on a phone, free on a tablet.

The board is square and limited by the width, so a sideways phone spends its
long axis on nothing: measured at 844×390, a 14×14 came out **168px — 12px a
cell** — against 364px upright. A tablet has height to spare either way, and
its landscape layouts are fine: 448px and 32px a cell on a 1024×768 iPad, no
screen overflowing, calendar included.

Two different mechanisms, because neither platform says it the same way:

| | How |
|---|---|
| iOS | `UISupportedInterfaceOrientations` is portrait; `~ipad` keeps all four |
| Android | `android:screenOrientation` is one value for every device, so the split comes from a resource: `R.bool.lock_portrait`, true in `values/` and false in `values-sw600dp/` — Android's own line between a phone and a tablet — read in `MainActivity.onCreate` |

### The Android back button

Capacitor has no back handling of its own, so without a listener the
Activity's default applies and the button **finishes the app** — from any
screen, mid-puzzle included, with no warning and nothing to say no to.

`goBack()` makes it mean what it means everywhere else, and it is the same
function Escape and the Menu button use, so there is only one idea of where
"back" goes:

```
overlay open      → close it
privacy sheet     → swallowed; Save is the only way out of that one
on a board        → its levels grid, or the calendar, or home
anywhere else     → home
home, nothing open → false, and only then App.exitApp()
```

Reached through `Capacitor.registerPlugin('App')` rather than by importing
`@capacitor/app`, for the same reason `ads.js` and `track.js` do it: nothing
here is bundled, `js/` is plain ES modules served off disk, and a bare
specifier is not something a web view can resolve. The import would have
thrown on the phone and the button would have gone on quitting. The npm
package is still a dependency, because that is what puts the native half in
the app.

### Ads

One format, through **Unity Ads**: an **interstitial** on the same cadence as
the sort game. There is no banner and no rewarded ad.

#### The plugin

The studio's shared package, **`@politecarrot/capacitor-unity-ads`**
(github: Polite-Carrot/polite-carrot-unity-ads, pinned to a commit in
`package.json`) — the same one color-sorting and border-hopper use. It owns the
SDK lifecycle, consent flags, ATT and playback; `js/ads.js` owns only the IDs
and the cadence. `.npmrc` sets `allow-git=root` so npm will fetch it.

The package's JavaScript is a plain script defining `window.PoliteCarrotAds`.
`scripts/sync-www.js` copies it out of `node_modules` to `vendor/unity-ads.js`
(committed, because Pages serves the root) and `index.html` loads it before
`js/app.js`. `cap sync` wires the native halves in like any other plugin.

### Analytics

Off until somebody says yes, and it is a real question rather than a banner
that assumes one. The first launch shows **Your choices**, and Settings
reopens it. Escape does not dismiss it: closing it unanswered would mean
asking again on the next launch, which teaches people to dismiss it faster.

**One question, and it is off by default.** `saved.stats` starts null and the
switch reads `=== true`, not `!== false` — the second would have made an
unanswered sheet read as a yes, which is the one thing a consent default must
not do.

**Personalised ads is not on that sheet, on purpose.** Apple's tracking prompt
*is* that question. Asking it twice, once in our words and once in the
system's, is two chances to disagree with ourselves — so `saved.ads` is not
something the sheet writes, it is what the prompt answered, and it stays null
until it has — and until it has, ads are not personalised. **Allow turns
personalised ads on**; denied, restricted and a prompt that somehow returns
undetermined are all no. This is how Color Sort does it, through the shared
Polite Carrot ad package.

Because tracking can be switched off later in iOS Settings without the game
being asked, the status is read again (never prompted) before every ad is
loaded, and a change reaches Unity before the request does.

On Android there is no prompt, so nothing has been answered, and ads there are
not personalised — also matching Color Sort, where they stay off on Android
unless the player turns them on.

**It comes first, and nothing else starts until it is answered.** The order on
a first launch is:

```
1  Your choices          send usage data? — off by default
2  Continue
3  iOS tracking prompt   allow tracking for personalised ads?
4  the privacy flags, then Unity initialises
5  the first interstitial warming
```

The button says **Continue** the first time, because that is what it does —
it is the way into the game and the system prompts follow it. Reopened from
Settings it says **Save**, because then it is the way back out and nothing
follows.

`Ads.start()` is what puts 3 on screen, so it is held back until that first
Continue — and it is the only thing that can start the ad SDK; a screen change
before it only records where the player is.
Called at boot it raced the sheet: both went up at once and the system prompt
landed on top of the question that was meant to explain it. This is also the
order Apple asks a pre-prompt to come in. A returning player has answered, so
for them the stack starts at boot as it always did.

Step 3 runs before `initialize`, because its answer is what decides whether
the first ad request is personalised.

**Until the Game IDs are filled in, none of 3–5 happens** — a phone build
with an empty `GAME_ID` behaves like the web one: no tracking prompt, no ad
requests. There is nothing to ask permission to track for.

**Unity has no consent form.** The package sends one `granted` flag, before
`initialize` and again whenever the answer changes: true only when the app's
saved answer is yes **and** (on iOS) tracking is authorised.

Apple's prompt is not, strictly, a GDPR consent
question, so treating Allow as consent in the EEA and the UK is a judgement
both games share rather than something the prompt guarantees. A consent
management platform (a TCF-registered CMP) is the fuller answer there, for
both games at once.

The answers live in the save as `ads` and `stats`, and **null is a third
state**: "off because they said no" and "off because nobody has asked" want
completely different things to happen next, and a boolean with a default would
have quietly made the second look like the first.

Two backends behind one call:

| Platform | Route | Configured by |
|----------|-------|---------------|
| Web | GA4 web stream, `gtag.js` | `MEASUREMENT_ID` in `track.js` — **empty**, so the web build is inert |
| iOS, Android | Firebase, `@capacitor-firebase/analytics` | `GoogleService-Info.plist`, `google-services.json` |

Five events, named to match the sort game's so a funnel reads across both:

```
puzzle_start   game, screen, level, size, palette, par
puzzle_done    + moves, over_par
hint_used      + moves, hint
out_of_moves   + moves
```

`out_of_moves` is the one worth having. A level that runs people out of moves
far more often than its neighbours is not hard, it is **wrong** — and since
every campaign level is dealt from a seed rather than drawn by hand, that is
the only way to find out short of watching somebody play all hundred.

**Nothing starts collecting before the answer.** Firebase begins the moment
its SDK loads, which is before any sheet appears, so the Android manifest and
the iOS plist ship it with `firebase_analytics_collection_enabled` /
`FIREBASE_ANALYTICS_COLLECTION_ENABLED` **false** — never the `_DEACTIVATED`
flag, which is permanent and makes every later `setEnabled` a silent no-op —
and `track.js` turns it on through the plugin afterwards. That is two flips,
not one: the enabled switch, and the Consent Mode v2 grants (one
`setConsent({ type, status })` call per type) that Analytics reads on every
event. Setting one without the other looks like it
worked and sends nothing. Saying no to personalised ads denies the three
ad-related grants while analytics stays granted — one no does not have to mean
two.

Every call is safe at any time: before consent, with no id, with no plugin, or
with the script blocked by an ad blocker, `event()` does nothing and throws
nothing, and the native call is never awaited by anything the player is
waiting on. Analytics failing must not cost somebody their game.

**The two config files are committed**, as in color-sorting — Firebase project
`color-flood-730d7`, app `com.politecarrot.colorflood` on both platforms:

```
android/app/google-services.json
ios/App/App/GoogleService-Info.plist   (also registered in project.pbxproj)
```

`cap sync` **refuses to run without them**, which is deliberate rather
than fussy: the iOS plugin calls `FirebaseApp.configure()` from its `load()`,
`load()` runs at bridge startup, and an app bundled without its plist does not
fail to build and does not fail to report — it CRASHES on launch. Use
`ALLOW_NO_FIREBASE=1 npx cap sync` to go ahead without them on purpose.

#### The interstitial

One fires when **both** of these have happened since the last one:

- at least **two minutes** of wall-clock time, **and**
- at least **three puzzles finished**.

Whichever comes last, not whichever comes first. Three levels inside ninety
seconds does not fire; two minutes spent reading the level grid does not fire.
Only both together do.

The clock starts when the page loads rather than at zero, so the first ad
cannot land inside the opening two minutes of a fresh install. Campaign,
daily and random all count towards it, and the count is taken at the win
itself rather than at the button that leaves it — a player who dismisses the
card with Escape still finished the puzzle.

An ad only ever appears at a **seam**: the three buttons on the win card, once
the card is closed and before the next thing starts. Nothing interrupts a
board being played, and there is no ad on launch, on a loss, or on the way
into a level.

```
Gate.note()        one puzzle finished
Gate.warming()     one short of the threshold — start loading, so the
                   win that fires it does not wait on the network
Gate.due(now)      both conditions met
Gate.shown(now)    an ad was shown; both counters restart
```

The gate is deliberately separable from the plugin: it is arithmetic over two
numbers, it is the part that was actually specified, and it is the part with a
test. `test/ads.test.js` checks both halves of the "and" — fast wins do not
fire, a long idle with no wins does not fire — and that showing one restarts
both counters so a second cannot follow it immediately. The threshold itself
is asserted, so changing the cadence is a deliberate edit rather than a
drift. It is one number for iOS and Android alike.

**Nothing about an ad can hold up the game**, all in `maybeShow` and tested
against the real package over a stand-in native bridge on a fake clock:

| If… | Then |
|-----|------|
| no ad is loaded yet when one is due | it is **skipped at once** — the next puzzle opens without waiting, and a load starts for the next seam |
| the ad never reports being closed | the game carries on after **2 minutes** (`CLOSE_TIMEOUT_MS`) — a backstop against a lost callback; the package's own `showing` flag still stops a second ad stacking |
| loading or showing fails outright | nothing is shown, the count is not reset, and the game carries on |

**Unity has no test IDs.** Test mode is a flag sent alongside the real Game
ID, and while it is on Unity serves its own test creatives: nothing is earned,
and nothing a developer taps counts against the account. `TEST_MODE` in
`js/ads.js` is **false**: every build serves **live ads**. To test safely,
register your devices as test devices in the Unity dashboard (or force test
mode per platform there) — never tap your own live ads.

Setting it up, in `js/ads.js`:

| Constant | What goes in it |
|----------|-----------------|
| `GAME_ID` | the **Game IDs** from the Unity dashboard — iOS `800385205`, Android `800386041`; empty means inert |
| `PLACEMENT` | the interstitial's **Placement ID** for each platform — `BP_Interstitial_iOS`, `BP_Interstitial_Android` |
| `TEST_MODE` | `false` — live ads in every build |

And for the web build only, `MEASUREMENT_ID` in `js/track.js` — the GA4
**web** stream id. There are no ad IDs in the Android manifest or the iOS
plist any more: Unity reads everything from `initialize`.

Every call in the ad path is wrapped: a prompt or an SDK that fails is not a
reason a puzzle game cannot open. An `initialize` that fails (offline at
launch, most likely) is tried again the next time an ad is wanted.

None of this runs on the web. `github.io` serves the same `js/ads.js`, finds
no `window.Capacitor`, and never asks for an ad — which is also what lets the
gate be tested in Node.

## Fitting the screen

Nothing scrolls that should not, and nothing is ever cut off.

### Text the device cannot inflate

Every size here is px, vh, or em off a px root, and the board is measured in
JavaScript against the room it actually has. A platform that scales the TEXT
without telling the layout breaks that arithmetic — the swatch letters and the
button labels grow, the boxes holding them do not, and they end up on top of
each other. Two switches, because there is no one place to say it:

| Where | Switch |
|-------|--------|
| Web, iOS | `text-size-adjust: 100%` on `html, body` in `styles.css` |
| Android | `setTextZoom(100)` in `MainActivity.java` — a WebView setting with no CSS equivalent |

`100%` rather than `none`, so pinch-zoom and the browser's own page zoom still
scale everything together. What is refused is text being scaled on its own.

Forced past both — Chromium with `minimumFontSize=24`, a floor CSS cannot
override — the design bends rather than breaks: the labels grow, the board
gives up 28px to make room for them (364 → 336 on a 393px phone), and no
screen overflows. The in-game heading truncates to its ellipsis, which is what
that ellipsis is for.

The home screen fills the page rather than stacking at the top of it. Sized to
their contents, the four menu cards left **188px of nothing** under the buttons
on a 393×852 phone and 264px on a 430×932 one, with the whole menu bunched
into the top two thirds. The rows now take a share of the height — 11.3vh
each, capped at 66px and 110px so that a share of a landscape phone is still
tappable and a share of a tablet is not a billboard — and the block is centred
in whatever is left.

The numbers came off a screenshot of the sort game's own home screen, measured
border to border: **96px cards on a 112px pitch**, which is what Color Flood
now renders at the same size. Letting the leftover fall into the gaps instead
(`space-evenly`) gave 52px between cards, more than three times the sort
game's, and read as four separate things rather than one menu.

One thing was, for a while: the board's left and right sides had no outline
on a phone, while its top and bottom did. `overflow-y: auto` on the screen —
there so that a window shorter than any measured phone scrolls rather than
hiding the buttons — quietly makes `overflow-x: auto` as well, because CSS
will not let one axis scroll while the other overflows visibly. That turns
the screen into a box that CLIPS at its padding edge, and `.board-wrap`
deliberately reaches 8px past that edge to buy the board width. Measured on
a 393px phone: board at 12.5–380.5, clip at 16–377, so the 3px of border on
each side was cut away entirely. The fix widens the clip box by the same 8px
and pulls it back with a negative margin, which moves the clip and nothing
else.

Those are different problems and the second is worse. A screen that scrolls at
least tells you there is more; a screen that clips just quietly has no Play
button on it. Measured across seven window sizes from a 320×568 phone to a
1280×800 desktop, the home screen was losing 216px, the calendar 46px and, in
landscape, three screens between them were hiding up to 272px of themselves.

So the lockup, the cards and the calendar are sized against the **shorter** of
the two axes — `min(9vw, 7.4vh)` rather than `9vw`, all the way down — which
is what stops a title that is fine on a tall phone from filling the screen on
the same phone turned sideways.

The masthead's stroke and drop shadow are in **em**, though, not viewport
units, and that is a separate lesson. They started out sized off the viewport
like everything else — the stroke off `min(1vw, .9vh)`, the drop off `.9vh`
alone — while the type was sized off `min(9vw, 7.4vh)`. Three rulers for one
piece of lettering, and on a tall narrow phone they came apart: at 390px wide
the title landed at 35px with a 7px drop under it, a fifth of the font. It
stopped reading as a shadow and started filling the counters of the o's. In em
there is only one ruler, so the stroke is 11% of the type and the drop 8.5% of
it at every window size from a 320px phone to a desktop. Every screen now fits exactly at every size
tested, portrait and landscape, with one exception: a phone held sideways
(844×390) still runs about 20px over on the calendar. That one scrolls rather
than clips.

Text selection is off everywhere. None of it is text anybody wants to copy,
and a long-press selecting the word under a finger — or a drag across the
board painting half the cells — is only ever an accident.

## The parts

The repository root **is** the website. Pages serves this branch's root
directly, so `index.html` and everything it loads sit where they are served
from, and `git push` is the deploy.

| Path | What it is |
|------|------------|
| `index.html`, `styles.css`, `fonts.css`, `assets/` | The page. Hand-written, and served as they are. `assets/icon.png` and `assets/splash.png` are the sources every native icon is generated from. |
| `js/` | The game, in plain JavaScript ES modules. This is the source — edit it directly. |
| `js/generator.js` | The generator and the solver. No imports, no DOM, no `Math.random`. |
| `js/play.js` | The rules: what the blob is, what a move does, undo. |
| `js/levels.js` | The five settings per game, and which puzzle today's is. |
| `js/campaign.js` | The hand-drawn levels, the ramp behind them, and the star rating. |
| `android/`, `ios/` | Capacitor projects, ready to open in Android Studio and Xcode. |
| `js/palette.js` | What a color index looks like. The generator never sees it. |
| `js/app.js` | The browser build. |
| `js/sound.js` | The blips. With `app.js`, the only files in `js/` that know a DOM exists. |
| `js/share.js` | A finished daily, as three lines you can paste. Pure, so it has a test. |
| `js/reminders.js` | The daily reminder: local notifications for the next seven days, rebuilt on launch, resume and every finished daily. The plan is pure, so it has a test. |
| `js/purchases.js` | Remove Ads: the one in-app purchase, Restore, and the cache of who owns it. |
| `js/review.js` | When the store review pop-up is asked for, and the feedback sent to Firestore. |
| `js/review-config.js` | The review pop-up's numbers (one `review` block) and the feedback form's settings and wording. |
| `firestore.rules` | Firestore security rules: create-only feedback, everything else refused. |
| `js/haptics.js` | The taps you feel. The same three moments the sound marks, native only. |
| `js/ads.js` | When an interstitial is allowed to appear, and the Unity calls that show it. A no-op off a phone. |
| `vendor/unity-ads.js` | The shared `@politecarrot/capacitor-unity-ads` client, copied from `node_modules` by `scripts/sync-www.js`. |
| `capacitor.config.js` | App id/name, and the hook that regathers `www/` before every `cap` command. |
| `js/track.js` | Consented analytics: GA4 on the web, Firebase on a phone. Inert until somebody says yes. |
| `test/` | The tests (Vitest), importing straight from `js/`. |
| `scripts/gen.js` | Deals a board and prints it to a terminal. |

The levels grid pages by the hundred. All thousand tiles at once took 806ms
to build and made a 12,458px scroll — a pause on the way in, then a lot of
flicking to reach 640. A hundred paints in a fraction of that over 1,245px,
and the screen opens on whichever page holds the furthest level reached.

`generator.js`, `play.js`, `levels.js`, `campaign.js` and `palette.js` are all
pure — no DOM, no storage, no clock — which is the point: a React Native build
takes those five as they are and rewrites only `app.js` and `sound.js`. `generator.js` in particular imports nothing at all,
and a test enforces it — the check strips the comments first, because the
comments discuss `Math.random` at some length and a check that reads them
finds exactly what it was written to forbid.

The generator deals in color *indices*; what index 2 looks like is
`palette.js`'s business, and the palette is the sort game's, hex for hex.

```js
generate(opts: GenOptions): Level
solve(level: Level, cap?: number): number | null
bandRadius(width, height, origin): number
```

`solve` returns `null` rather than a number if it hits its state cap, which
defaults to 200,000. Boards out of `generate` settle in a few hundred states;
the cap is there for a board handed in from somewhere else.

### Haptics

The same three moments the sound marks, in the other sense: a move that takes
ground, a move that takes none, and the win. **Not** the buttons — a phone
that buzzes on every tap is a phone somebody switches the feature off on, and
then it is not there for the moments that matter.

How hard it lands follows how much the move took, the way the sound's pitch
does: a move taking under 12% of the board is a `LIGHT` impact, more than that
a `MEDIUM` one. That threshold is the one real decision in the file, so it is
the one thing with a test — one cell of a 14×14 must not feel like a third of
the board.

It has **its own switch**, not the sound's. They are different senses:
somebody playing muted in bed may well want the taps, and somebody who hates
them wants them gone without losing the blips. Switching it on gives one
straight away, which is the only way to know what you have just agreed to.

Native only. There is a vibration API on the web, but iOS Safari does not
support it, most desktop browsers ignore it, and on Android it is a blunt buzz
rather than the tuned click the native engine gives. Reached through the
bridge for the same reason everything else here is — nothing is bundled — and
after one rejection it stops asking for the rest of the session, because a
phone with the engine switched off system-wide will refuse every call.

## Coming back, and telling people

**Continue** takes the tagline's place on the home screen. The line under the
title is for somebody who has never played; once they have, the one thing
worth putting in that slot is the way back to where they got to — so it
replaces the line rather than being squeezed in beside it, and the menu below
does not move either way. It goes to the first unfinished level of the
campaign last played, or the other one if that campaign is finished, and it is
not there at all on a save with nothing in it.

The home cards carry the same numbers as the screens behind them: how many of
the thousand are done, and whether today's daily is. They were written into
the HTML as "100 levels" and went stale the moment the campaigns grew — the
ids were there to be filled and never were.

**Share** is on the win card, and only on a daily. A campaign level is the
same board for everybody whenever they reach it, so there is no "today" to
have done better at, and a random board is nobody else's.

```
Color Flood · 2026-09-19
Merge · Extra Hard · 12 moves · par! · 1 hint
🟩🟦🟨🟥🟪🟧🟨🟧🟥🟪🟦🟩
```

The squares are the moves played, in order, and they are the whole point:
they say how the board fell without giving away anything about the board, so
whoever reads it has the same puzzle ahead of them. A test holds that line —
one square per move and nothing else.

There is no fourth line pointing anywhere. There was, and it pointed at the
GitHub Pages build, which is where the game is developed rather than where
anybody should be sent. When there is a store listing to name it goes back as
one more entry in the array, and a test asserts that nothing URL-shaped is in
there in the meantime.

`navigator.share` where it exists, which on iOS is the sheet every other app
uses; the clipboard where it does not, which is every Android web view.
Cancelling the sheet throws `AbortError`, and that is somebody saying no
rather than something failing, so it does not fall through to quietly copying
instead.

### The daily reminder

One notification a day, when the daily puzzle is ready. Ported from Color
Match & Merge, and built the same way: **local notifications**
(`@capacitor/local-notifications`), so there is no push server, no Firebase
Cloud Messaging, no APNs key and no store setup. The phone deals the daily
from the date, so the phone can schedule its own reminder.

It is not one repeating alarm, because a repeating alarm cannot skip a day.
The next seven days are scheduled one by one, and every launch, every return
to the foreground and every finished daily cancels them all and schedules
them again. So today's reminder goes as soon as today's daily is done, and
somebody who stops playing hears from the game for a week and then never.

What it says, at the time the player picked (6pm unless changed):

```
Daily puzzle
Your daily puzzle is ready. Keep your 5-day streak alive! 🔥
```

The streak line appears only on the **next** reminder to fire, and only for a
streak of two or more; every other day says `A new daily puzzle is ready.` By
the reminder after next the player may have missed a day, and a notification
promising a streak that has already gone is worse than one that does not
mention it. The number comes from `streakOf()`, the same arithmetic as the
calendar.

This follows the studio's `capacitor-game-services` skill (in color-sorting,
`.github/skills/`), as Color Match & Merge ships it.

**Asking.** A new player is asked once, on first run, straight after Apple's
tracking prompt: the privacy sheet, Continue, the tracking prompt, then the
notification prompt. iOS shows one system prompt at a time, which is why
`Ads.start()` resolves when the tracking answer is in and the notification
question waits for it. On Android there is no tracking prompt, so the
notification prompt (Android 13+) follows Continue directly.

Players who answered the privacy sheet before reminders existed never pass
through first run, so they get a one-time **"Daily reminder?"** offer
instead, at whichever comes first: the first daily done, or ten puzzles
finished anywhere (campaign levels, dailies and random wins —
`saved.randomWins` exists for this). It waits until the win card and any ad
have gone, and is not shown if the system has already said no.

**Settings** has one switch, **Notifications**, and the reminder is always
at 6pm. iOS shows the permission prompt once per install and Android at most
twice, so after a refusal `enable()` returns `'blocked'` and the switch opens
the phone's own settings instead: `app-settings:` on iOS, and on Android the
app's notification page through `NotificationSettingsPlugin.java`, registered
in `MainActivity` before the bridge starts. Coming back with notifications
allowed finishes switching them on. When they are turned off in the phone's
settings, a quiet line under the switch says so. All of it is hidden on the
web. The choice lives in the save as `saved.reminder` (`on`, `asked`,
`hour`), and **Reset progress leaves it alone**: it is a setting, not
progress.

**Tapping** a reminder opens the daily calendar, unless a puzzle is being
played, which is left alone.

**Android:** the alarms are inexact (`isExactNotification: false`), and the
manifest removes the `SCHEDULE_EXACT_ALARM` permission the plugin declares.
That permission is off by default on Android 14+, and Google Play asks apps
that keep it to justify it. Notifications go to a "Daily puzzle" channel with
a white status-bar icon, `res/drawable/ic_stat_daily.xml`: a board with the
flood stepping out from its corner.

`test/reminders.test.js` covers the plan, the wording, the one-time offer,
the permission paths (including blocked) and the web.

### Remove Ads

One non-consumable in-app purchase, `remove_ads`, through
`@capgo/native-purchases` (StoreKit 2 on iOS, Google Play Billing on
Android), ported from the same skill. No server and no account: each store
keeps the record, and the phone asks it.

- **Where:** a "Remove ads" row in Settings showing the store's own price, a
  "Bought it already?" **Restore** row (Apple requires one), and a
  "Remove ads · £1.99" button in the home footer, which becomes "No ads" on
  short phones so the footer stays on one row. All hidden on the web.
- **What it does:** `Ads` checks `Purchases.adsRemoved()` on every call. A
  player who owns it never has Unity started; a purchase takes effect from the
  next win, and a refund brings ads back, with no restart either way. The
  tracking prompt still happens on first run, because analytics reads it.
- **Who decides:** the store, asked at launch, on every return to the
  foreground and, on iOS, on every `transactionUpdated` (Ask to Buy, another
  device, refunds). `color-flood/removeAds.v1` is only a cache so an offline
  launch shows no ad to somebody who paid. It is kept in both localStorage and
  native storage, and under **its own key**, so Reset progress can never take
  a purchase away. A failed query keeps the cache; only a successful one
  without the product clears it.
- **States:** price → bought ("Removed", "Thank you! Ads are gone for
  good."), pending ("Waiting for the payment to be approved…"), cancelled
  (nothing), failed ("The purchase did not go through…"). From the home
  button, a failure or pending payment opens Settings with the explanation,
  beside Restore.

**Store setup** (nothing works until these are done):

1. **App Store Connect:** create an In-App Purchase, type **Non-Consumable**,
   product ID `remove_ads`, with a price, display name, description and a
   review screenshot. **Attach it to the app version** when submitting: a
   first IAP is reviewed with a version. Sign the **Paid Apps Agreement** and
   fill in banking and tax, or the store returns no products. Test from
   TestFlight with a sandbox account.
2. **Play Console:** upload a build with this plugin to a testing track first
   (Play only allows in-app products after that), then Monetize → Products →
   In-app products → `remove_ads`, set **Active**. Set up a payments profile.
   Test from an internal testing build with your account as a **license
   tester**.

If the price appears on the button and a test purchase removes ads, the setup
works. `test/purchases.test.js` covers fresh install, buying, the separate
key, the native cache, refunds, a failed query, cancel, pending, Android
acknowledging, "already owned", Restore, a stale query, Ask to Buy and the
web; `test/ads.test.js` covers Unity never starting and a refund.

### The review pop-up, and feedback

**The review pop-up is Apple's and Google's own**: the StoreKit sheet on iOS
and Play's in-app review card on Android, through
`@capacitor-community/in-app-review` **8.0.0** (pinned). It's the stores' pop-up
and nothing else: no "Do you like…?" question in front of it, no stars, never
the store page (Apple guideline 5.6.1, Google's In-App Review guidelines).

It is asked for once the player is back on a **calm screen** (the menu, a
level list, Random, the calendar, with nothing open over it) after leaving a
win card, when all of these hold. Every number is in the `review` block of
**`js/review-config.js`**:

- the game just finished was at least the **25th**, every kind counted,
  replays too (`minGamesFinished`);
- the app has been opened at least **twice**, so never on the first launch
  (`minLaunches`);
- neither the interstitial nor the reminder offer came up on the way from
  that win card, and the player didn't go straight into another level. If one
  did, it waits for the next finished game;
- no interstitial closed in the last **90 seconds** (`minSecondsAfterAd`);
- it hasn't asked in the last **30 days** (`minDaysBetween`);
- the screen is still calm **800 ms** later (`calmDelayMs`).

Never mid-level, never over the win card or any dialog, never on the web. The
system decides whether the pop-up actually appears (Apple at most 3 times in
365 days, Google by an unpublished quota) and never says whether it did or
what was rated, so the game only remembers when it last asked:
`saved.review` = `{ launches, finished, lastAskedAt }`, which Reset progress
leaves alone. Anything broken there reads as "never asked". With analytics on,
each ask logs `review_prompt {action: 'requested'}`. `leaveWin`, `isCalm` and
the `Review.note…` calls in `js/app.js` are the wiring, adapted from Color
Match & Merge.

**Android build fix.** In-app-review 8.0.0's `android/build.gradle` names
`proguard-android.txt`, which Android Gradle Plugin 9 refuses.
`scripts/sync-dependencies.js` rewrites it to `proguard-android-optimize.txt`
(only on AGP 9+). `capacitor.config.js` runs it before every `cap` command, so
it survives every `npm install`; after an `npm install`, run `npx cap sync`
before building.

**Feedback lives in Settings** — "Send feedback" opens a short form: a
message (required, up to 1000 characters) and an optional email. A failed
send keeps the text and says so; success says "Thanks!". It is written with
**Firestore's REST API** — one HTTPS request, no Firebase SDK, the same on
iOS, Android and the web — to `feedback` in project `color-flood-730d7`, with
`message`, `email` (or null), `gameId`, `appVersion`, `platform`,
`osVersion`, `deviceModel` (from `@capacitor/device`), `locale`,
`levelReached` and a server-set `createdAt`. **`firestore.rules`** allows
creating exactly that document and nothing else. Deploy them with
`firebase deploy --only firestore:rules`. View feedback at
https://console.firebase.google.com/project/color-flood-730d7/firestore/data/~2Ffeedback

**Testing.** Set `debugForce: true` in the `review` block. The pop-up is then
asked for at the first calm moment of every launch, ignoring the rules. Never
ship it on; a test fails if it is. Apple shows the sheet every time in a build
run from Xcode, but it can't be submitted there, and never in TestFlight.
Google shows the card only in a build installed from Play (the internal
testing track or internal app sharing). From Safari Web Inspector or
chrome://inspect: `Review.state()` says why it would or wouldn't ask now,
`Review.debugShow()` asks now, and `Review.debugReset()` forgets the last ask.
`test/review.test.js` covers every rule, the build fix and the feedback
document.

## Seeds

Every random draw comes from the seed, which is a string. The same seed deals
the same board on every machine, this year and next — which is the whole
requirement for a daily puzzle, where the seed is the date and two people on
opposite sides of the world have to be playing the same thing.

There is no `Math.random` anywhere in `generator.js`, and a test enforces it by
breaking `Math.random` and dealing a board anyway.

## Running it

```
npm install
npm test
npm run gen -- --w 9 --h 7 --moves 3 --seed 2026-09-07   # a board in the terminal
npm run serve                                             # the game, on :8080
```

There is no bundler, no framework and no build step. `js/` is plain ES
modules; `index.html` loads `js/app.js` as a module and the browser follows
the imports from there, and the tests and `scripts/gen.js` import the very
same files. The whole site is about 390 KB,
and 244 KB of that is the two fonts, inlined as data URIs so the page fetches
nothing at all.

## Deploying

`git push` to `main`. That is the whole of it — Pages serves this branch's
root, so pushing the root publishes it. `.github/workflows/pages.yml` runs the
tests and then checks the URL is serving the game.

`.nojekyll` at the root turns off Jekyll. Without it Pages runs the tree
through Jekyll on its way out, which among other things drops anything whose
name begins with an underscore — a silent 404 rather than an error.

## The game

The corner cell is yours, along with every cell touching it that shares its
color — the blob, drawn with a heavy outline so there is never a question
about what you hold. Pick a color and the whole blob becomes it. Win by
turning the board one color before the moves run out.

The difficulty is not really the board size. It is how much room you are given
over par, and the numbers behind that are measured rather than guessed:

| Flood | Board | Colors | Given | Greedy wins |
|---|---|---|---|---|
| Easy | 7×7 | 4 | par + 2 | ~99% |
| Normal | 10×10 | 5 | par + 1 | ~79% |
| Hard | 12×12 | 6 | par + 1 | ~48% |
| Extra Hard | 14×14 | 6 | par exactly | ~4% |
| Expert | 16×16 | 6 | par exactly | ~3% |

| Merge | Board | Colors | Given |
|---|---|---|---|
| Easy | 7×7 | 4 | par + 2 |
| Normal | 9×9 | 5 | par + 1 |
| Hard | 10×10 | 6 | par + 1 |
| Extra Hard | 11×11 | 6 | par exactly |
| Expert | 11×11 | 6 | par exactly |

"Greedy wins" is the share of boards you can finish by always taking whichever
color swallows the most, never thinking further ahead. Easy is meant to be
won that way — it teaches the mechanic. By Extra Hard the obvious move is
usually the wrong one, and the puzzle is finding the move that opens two
regions at once instead of the one that eats the most now.

Undo and restart are free and unlimited, which is what makes par-exact fair
rather than cruel.

**Two hints a puzzle**, on every setting. A hint names a color that is on a
best line *from wherever you have got to* — not from the board as dealt, which
is the only version worth having: three moves in, on a line the generator
never had in mind, is exactly when you want one. It costs no move, and it says
how long the best line still is, so it doubles as a way of finding out how
badly the last few moves went.

Hints are counted per puzzle, not per attempt. Undo and restart do not give
them back — hints that came back on restart would be unlimited hints with an
extra click in front of them. Dealing a new board is what resets them.

The search runs on the page, and on a 16×16 board it takes about a tenth of a
second warm and closer to half on the very first call, before anything is
compiled. Long enough that a button which simply did not respond would read as
broken, so it says *Thinking…* first — after a paint, not merely after a
`requestAnimationFrame`, which runs before one.

### The daily

A calendar, not a button. Every day since the first has its own puzzle, and
you can go back and play any of them — the board comes from the date, so a day
from last month deals exactly what it dealt then.

The week ramps: Monday is the gentlest, Sunday the hardest, and the two games
alternate the whole way down so no two days running are the same shape. All
but one, and it cannot be helped — seven is odd, so any two-game cycle over a
week has to repeat somewhere. The repeat sits at the Sunday-to-Monday seam,
between the hardest puzzle of one week and the gentlest of the next, where it
reads least like one.

**Streaks are worked out from the days actually solved, not counted up as they
happen.** A stored counter has to be nudged at exactly the right moments —
once a day, not twice, not on a replay, and not when the clock crosses
midnight mid-puzzle — and every one of those is a chance to be wrong in a way
nobody can check. Derived, it is simply what the record says. A run ending
*yesterday* still counts, because a streak is not broken until a day passes
unplayed, and telling somebody at breakfast that their streak is zero would be
both wrong and unkind.

The record lives in the save with everything else: per-browser on the web,
where clearing site data clears it, and in native storage on a phone.

### Where the save lives

On a phone the save is kept in **native storage** through
`@capacitor/preferences` — UserDefaults on iOS, SharedPreferences on Android.
The web view's `localStorage` is not a safe home for a thousand-level
campaign: iOS may clear web view storage when the device is short of space.

`localStorage` is still written on every save, as a second copy. It is what
the web build uses, it lets the game read its settings synchronously while
the native copy loads, and it is where a save from before this change is
found: on the first launch after updating, it is carried into native storage
automatically. At boot the native copy wins whenever there is one; if the
native read fails, or takes more than three seconds, the game starts from the
local copy rather than wait. Nothing can be tapped until the save is in.
`test/store.test.js` covers every way the two copies can disagree.

Tapping a **cell** plays that cell's color, which on a phone is much the
fastest way in — you point at the region you want rather than hunting for it
in the row of swatches.

The board takes whatever height the chrome above and below it leaves, so every
row of chrome that wraps comes straight out of the board. On a 390px phone an
Extra Hard 14×14 was down to **17px a cell**: the six colors had wrapped onto
three rows, and the setting-and-par line had wrapped inside a title column
only 88px wide, orphaning a line that read "· par 12". Moving that line out of
the topbar and making the colors share one row put it back to 22px, and the
sizing below took it to **26px** — half again as big as it was.

### Why the board is the size it is

It is **square**, so on a phone it is limited by the width and nothing else,
and that single fact runs both ways.

On a **tall** screen there is height the board cannot use — 121px spare at
390×844 even with the board at its widest — so the only thing to decide is
where the surplus goes. Bottom-aligning the board was tried and pooled the
whole lot into one band under the heading, which looked worse than the two it
replaced. It stays centred and the gaps around the controls grow instead,
until what is left reads as spacing rather than a hole.

On a **short** screen there is none to spare and the board is what starves: a
7×7 came out 21px a cell on a 320×568 phone while the width could have
afforded 43. There, every pixel taken off the chrome goes into the squares.

So the spacing is gated on a height threshold rather than scaled smoothly.
Growing the gaps continuously with `vh` was tried first and cost a 700px-tall
window a whole step of cell size — the board quantises to whole pixels per
cell, so on a 14-wide board it moves 14px at a time and there is no such thing
as a small loss. Below the threshold every pixel goes to the board; above it,
to the spacing.

| Window | Easy 7×7 | Extra Hard 14×14 |
|---|---|---|
| 320×568 | 36px a cell | 18px |
| 390×700 | 53px | 26px |
| 430×932 | 58px | 29px |
| 768×1024 | 92px | 46px |

The board also reaches past the app's side padding, because on a phone that
padding was the only width left to give it.

### Sound

Four blips, ported from the sort game with the frequencies and durations
unchanged, so the two sound like each other:

| | | |
|---|---|---|
| Any button | 540 Hz triangle, 60ms | a tap |
| A move | 320–580 Hz sine, 110ms | pitch rises with how much of the board you now hold |
| A wasted or impossible move | 150 Hz sawtooth, 130ms | |
| A win | 523 · 659 · 784 · 1047, 95ms apart | |

There is not an audio file in the repository. Every sound is an oscillator and
a gain envelope, which is also why the download does not grow.

Two things in there are less obvious than they look. **The audio context is
suspended when nothing has sounded for a second and a half**, and never opened
at all while sound is off — an open output device hums audibly on a lot of
hardware with nothing playing, so a switch that only stopped the blips would
not actually be silence. And **the board and the picker are left out of the
button sound**, because a move already has a voice; the tap would double up on
top of it.

The button sound is one delegated listener rather than thirty, and it
deliberately does *not* check whether the button is disabled. A disabled
button never dispatches a click, so the check would be dead code — and worse
than dead: it runs on the way back up, and Deal and Undo both disable
themselves in their own handlers, so they looked disabled by the time the
event arrived and went silent. That was a real bug, found by counting
oscillators in a browser rather than by listening.

### Color Blind Assist

Every cell and every swatch carries its color's initial. It is on by default,
and it is not decoration.

Simulating this palette against the three common color vision deficiencies
(Viénot–Brettel–Mollon, compared in CIE Lab) says why:

| | Closest pair | ΔE |
|---|---|---|
| Normal vision | blue / purple | 36.8 |
| Protanopia | **blue / purple** | **7.5** |
| Deuteranopia | **blue / purple** | **9.2** |
| Deuteranopia | yellow / orange | 14.4 |
| Tritanopia | blue / green | 18.4 |

Below about 20 a pair is hard to tell apart; below 10 it is the same color.
Blue and purple are in play from Normal upward and in every Merge setting past
Easy, so for a red–green color blind player — around one man in twelve — those
boards are unreadable without the letters. That is the whole argument for the
default, and for drawing them to be read rather than to be tasteful: they used
to sit at half opacity, which is legible only if you already know what it
says.

The palette itself is left alone, hex for hex, because it is the sort game's
and the two are meant to look like they came from the same place. A
color-blind-safe palette is possible — the best six-color set I could find
that keeps the cartoon look scores ΔE 23.5 at worst against 7.5 — but it would
break that tie, so it is an option rather than a change.

Settings is reachable from the board as well as from the home screen, because
the moment somebody wants this switch is the moment they are looking at a
board they cannot read.

## What the tests are actually for

None of the three failures they catch look like failures. The game plays
perfectly happily on a broken board, right up until somebody cannot finish it.

- **Determinism.** A daily puzzle that deals differently on two phones. A
  hundred seeds must give a hundred distinct boards, a seed must give the same
  board however many others were dealt in between, and `Math.random` must never
  be reached for.
- **The layer invariants**, over 500 boards of assorted sizes: every layer one
  connected region, and no cell touching a layer two away. A cell touching a
  layer two away means a move could jump a layer, and par is not par.
- **Every board is worth playing.** No level is ever returned that `greedy`
  finishes in par. This is the test that matters most, because its absence is
  what let a game with exactly one legal move per turn get all the way to a
  deployed site with everything green behind it.
- **More than one color on the blob's edge**, averaged over real play. The
  direct measurement of the same thing, and the one that would have shown 1.00
  in the old build.
- **Agreement between `solve` and the level's own par.** A level advertising a
  par its own solver disagrees with is either promising more difficulty than
  it has or asking for something impossible.
- **Hints are real.** Not "it names a color that grows the blob" but the
  actual property: playing what the hint says must leave a board that needs
  exactly one move fewer than before. A merely plausible hint is worse than
  none, because it spends one of the two you get and can talk you off the best
  line. Following hints from the first move to the last also has to finish in
  par exactly.
- **The construction still holds where it is claimed.** With patches switched
  off a layer is one color again and the layer count *is* the answer, so the
  test walks that line one move at a time through the same code the buttons
  call and checks it wins on the last one.
- **Nothing writes back into the level it was dealt.** Restart goes back to
  the level's own grid, so a move that reached into it would leave a board
  that could not be restarted — and the bug would only show on somebody's
  second attempt at a puzzle.

## Spelling

Anything a player reads says **color**. Anything only a developer reads may say
either, and a fair amount of it says *colour*, which is the same arrangement
the sort game settled on and for the same reason: the rule is the boundary, not
the file.

## Where the colors come from

The palette is the sort game's, hex for hex. The two are meant to look like
they came from the same place, and somebody who has played one should recognise
the colors in the other. Each carries a unique initial as well as a hex, so a
board stays readable printed in a terminal that cannot do color, or read by
somebody who cannot easily tell two of them apart.
