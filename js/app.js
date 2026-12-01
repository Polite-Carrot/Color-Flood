/* app.ts — the browser build.
 *
 * The only file in src/ that knows a DOM exists. Everything it needs to decide
 * what a board is, what a move does, or which puzzle today's is comes from
 * the four modules above it, all of which are pure and none of which import
 * anything — so a React Native build can take the same four and write its own
 * version of this one file.
 *
 * No framework, no bundler, no build step beyond `tsc`. */
import { bestMove, generate } from "./generator.js";
import { colour, ink, MAX_PALETTE } from "./palette.js";
import { blobOf, blobColour, canPlay, movesLeft, play, restart, start, undo, won } from "./play.js";
import { MODES, bestStreakOf, dailySeed, dailySetting, dayKey, firstDailyDate, isPlayableDay, modeLabel, optionsFor, settingFor, settingsFor, streakOf, } from "./levels.js";
import { CAMPAIGN_LENGTH, campaignLevel, campaignSetting, starsFor } from "./campaign.js";
import { Sound } from "./sound.js";
import { Haptics } from "./haptics.js";
import { Ads } from "./ads.js";
import { Track } from "./track.js";
import { shareText } from "./share.js";
import { persist, readLocal, restore } from "./store.js";
import { Reminders, hourLabel, readReminder } from "./reminders.js";
import { Purchases } from "./purchases.js";
import { REVIEW } from "./review-config.js";
import { answered, checkFeedback, copy, deviceInfo, eligible, levelReached, openStore, readReviewState, sendFeedback, shown as reviewShown, storeLinks } from "./review.js";
/* ------------------------------------------------------------------ scaffolding */
const $ = (id) => {
    const el = document.getElementById(id);
    if (!el)
        throw new Error('no element #' + id);
    return el;
};
function show(screen) {
    for (const s of document.querySelectorAll('.screen'))
        s.classList.remove('is-active');
    $(screen).classList.add('is-active');
    if (screen === 'screen-home')
        paintHome();
}
function openOverlay(id) { $(id).hidden = false; }
function closeOverlay(id) { $(id).hidden = true; }
const blankRun = () => new Array(CAMPAIGN_LENGTH).fill(0);
const blankProgress = () => ({ best: blankRun(), par: blankRun() });
const DEFAULTS = {
    sound: true, marks: false, buzz: true, days: [], difficulty: 'easy', mode: 'flood',
    progress: { flood: blankProgress(), merge: blankProgress() },
    ads: null, stats: null,
    /* The daily reminder's on/off, hour, and whether it has been offered. A
       setting, not progress: Reset progress leaves it alone. */
    reminder: readReminder(null),
    /* The "Do you like Color Flood?" prompt: launches, when it may next
       appear, and whether it is finished with (review.js). A setting, like the
       reminder: Reset progress leaves it alone. */
    review: readReviewState(null),
    /* Random boards won. The campaigns and the calendar already record
       themselves; this is the one kind of finished puzzle nothing else counts,
       and the reminder offer after ten finished puzzles needs all of them. */
    randomWins: 0,
};
/* Read a saved campaign back defensively. A run that is the wrong length —
   an older save, or a newer one from a longer campaign — is padded or cut
   rather than thrown away, because losing somebody's progress is a worse
   outcome than carrying a stale entry. */
function readRun(got) {
    const out = blankRun();
    if (!Array.isArray(got))
        return out;
    for (let i = 0; i < out.length && i < got.length; i++) {
        const n = Number(got[i]);
        out[i] = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    }
    return out;
}
function readProgress(got) {
    const from = (got ?? {});
    return { best: readRun(from.best), par: readRun(from.par) };
}
/* Where the save is kept, and why natively on a phone, is store.ts. This is
   only the reading of it. */
function parse(raw) {
    try {
        if (!raw)
            return { ...DEFAULTS };
        const got = JSON.parse(raw);
        return {
            sound: typeof got.sound === 'boolean' ? got.sound : DEFAULTS.sound,
            marks: typeof got.marks === 'boolean' ? got.marks : DEFAULTS.marks,
            buzz: typeof got.buzz === 'boolean' ? got.buzz : DEFAULTS.buzz,
            /* A save from before the calendar kept only the last day played. It is
               one day rather than none, so it is carried over rather than dropped —
               somebody's streak of one is still their streak. */
            days: Array.isArray(got.days)
                ? got.days.filter((d) => typeof d === 'string')
                : (typeof got.lastDay === 'string' && got.lastDay
                    ? [got.lastDay]
                    : []),
            difficulty: typeof got.difficulty === 'string' ? got.difficulty : DEFAULTS.difficulty,
            mode: got.mode === 'merge' ? 'merge' : DEFAULTS.mode,
            progress: {
                flood: readProgress(got.progress?.flood),
                merge: readProgress(got.progress?.merge),
            },
            /* Anything that is not a boolean — missing, or a save from before this
               existed — is "not asked", which is what makes a returning player see
               the sheet once rather than never. */
            ads: typeof got.ads === 'boolean' ? got.ads : null,
            stats: typeof got.stats === 'boolean' ? got.stats : null,
            reminder: readReminder(got.reminder),
            review: readReviewState(got.review),
            randomWins: Number.isInteger(got.randomWins) && got.randomWins > 0 ? got.randomWins : 0,
        };
    }
    catch {
        /* A save that will not parse. The game is perfectly playable without
           one, so it carries on rather than announcing a problem nobody can act
           on. */
        return { ...DEFAULTS };
    }
}
function save() {
    persist(JSON.stringify(saved));
}
/* Read synchronously from the local copy so that nothing below can meet an
   unset save; boot() then replaces it with the native copy, on a phone,
   before anything is painted from it. */
const saved = parse(readLocal());
/* ------------------------------------------------------------------ the session */
/* Two hints a puzzle, on every difficulty.
 *
 * Per PUZZLE and not per attempt, which is the only reading of a cap that
 * means anything — hints that came back on restart would be unlimited hints
 * with an extra click in front of them. So undo and restart stay free and do
 * not touch this; only dealing a new board does. */
const HINTS = 2;
let session = null;
let cells = [];
/* ------------------------------------------------------------------ the board */
/* Build the grid once per puzzle. Every move after that only repaints the
   cells, because rebuilding 225 elements a move throws away the animation and
   the browser's own layout work along with it. */
function buildBoard(level) {
    /* Only the keys that do something. On a two-colour teaching board, telling
       somebody about keys 1 to 6 is telling them about four keys that do
       nothing. */
    $('keys-colors').textContent = level.palette > 1 ? '1–' + level.palette : '1';
    const board = $('board');
    board.replaceChildren();
    board.style.gridTemplateColumns = 'repeat(' + level.width + ', 1fr)';
    board.classList.toggle('no-marks', !saved.marks);
    $('picker').classList.toggle('no-marks', !saved.marks);
    cells = [];
    for (let r = 0; r < level.height; r++) {
        for (let c = 0; c < level.width; c++) {
            const cell = document.createElement('button');
            cell.type = 'button';
            cell.className = 'cell';
            /* The board is one control, not w×h of them: a screen reader walking
               two hundred buttons individually would learn nothing, and every cell
               plays the same move as the swatch of its colour. */
            cell.tabIndex = -1;
            cell.setAttribute('aria-hidden', 'true');
            if (level.origins.some(([orr, orc]) => orr === r && orc === c))
                cell.classList.add('origin');
            const mark = document.createElement('span');
            cell.append(mark);
            /* Tapping a cell plays its colour — the fastest way to play on a phone
               is to point at the band you want, not to hunt for it in the row. */
            cell.addEventListener('click', () => {
                if (session)
                    tryPlay(session.game.grid[r][c]);
            });
            board.append(cell);
            cells.push(cell);
        }
    }
    sizeBoard();
}
/* The largest square that fits the room left over, in whole pixels per cell.
   Whole pixels because a fractional cell size leaves hairline seams between
   cells at some zoom levels, and a flood board is nothing but seams. */
function sizeBoard() {
    if (!session)
        return;
    const level = session.game.level;
    const wrap = $('board').parentElement;
    const room = Math.min(wrap.clientWidth, wrap.clientHeight);
    if (room <= 0)
        return;
    /* Two pixels of slack, not eight. The board is quantised — a whole pixel
       per cell means it grows in steps of one cell-count, 14px at a time on a
       14-wide board — so anything held back here is likely to cost a whole step
       rather than the pixels themselves. */
    const per = Math.max(12, Math.floor((room - 2) / Math.max(level.width, level.height)));
    const board = $('board');
    board.style.width = per * level.width + 'px';
    board.style.height = per * level.height + 'px';
    board.style.fontSize = Math.max(9, Math.round(per * 0.44)) + 'px';
}
function paint(gained = []) {
    if (!session)
        return;
    const { game } = session;
    const { width: w, height: h } = game.level;
    const blob = blobOf(game);
    const isNew = new Set(gained.map(([r, c]) => r * w + c));
    for (let r = 0; r < h; r++) {
        for (let c = 0; c < w; c++) {
            const cell = cells[r * w + c];
            const index = game.grid[r][c];
            const paintWith = colour(index);
            cell.style.background = paintWith.hex;
            cell.style.color = ink(index) === 'dark' ? '#2b2142' : '#ffffff';
            cell.firstElementChild.textContent = paintWith.mark;
            /* The blob's outline, drawn as inset shadows on its edge cells rather
               than as borders — a border changes the cell's size and would shuffle
               the whole grid every move. */
            if (blob[r][c]) {
                const lines = [];
                if (r === 0 || !blob[r - 1][c])
                    lines.push('inset 0 3px 0 #2b2142');
                if (r === h - 1 || !blob[r + 1][c])
                    lines.push('inset 0 -3px 0 #2b2142');
                if (c === 0 || !blob[r][c - 1])
                    lines.push('inset 3px 0 0 #2b2142');
                if (c === w - 1 || !blob[r][c + 1])
                    lines.push('inset -3px 0 0 #2b2142');
                cell.style.boxShadow = lines.join(', ');
            }
            else {
                cell.style.boxShadow = '';
            }
            /* Restart the animation by taking the class off and putting it back —
               a class that is already there does not replay. */
            cell.classList.remove('is-new');
            if (isNew.has(r * w + c)) {
                void cell.offsetWidth;
                cell.classList.add('is-new');
            }
        }
    }
    paintPicker();
    paintStats();
}
function paintPicker() {
    if (!session)
        return;
    const { game } = session;
    const picker = $('picker');
    const current = blobColour(game);
    const over = movesLeft(game) <= 0 || won(game);
    if (picker.childElementCount !== game.level.palette) {
        picker.replaceChildren();
        for (let i = 0; i < game.level.palette; i++) {
            const swatch = document.createElement('button');
            swatch.type = 'button';
            swatch.className = 'swatch';
            swatch.dataset.colour = String(i);
            const mark = document.createElement('span');
            swatch.append(mark);
            swatch.addEventListener('click', () => tryPlay(i));
            picker.append(swatch);
        }
    }
    for (let i = 0; i < game.level.palette; i++) {
        const swatch = picker.children[i];
        const c = colour(i);
        swatch.style.background = c.hex;
        swatch.style.color = ink(i) === 'dark' ? '#2b2142' : '#ffffff';
        swatch.firstElementChild.textContent = c.mark;
        swatch.disabled = over || i === current;
        swatch.classList.toggle('is-hinted', i === session.hinted && !swatch.disabled);
        swatch.setAttribute('aria-label', c.name +
            (i === current ? ', the color you are now' : '') +
            (i === session.hinted ? ', hinted' : ''));
    }
}
function paintStats() {
    if (!session)
        return;
    const { game } = session;
    /* A campaign level has a next level, not a next deal. Offering "New puzzle"
       there is offering to leave the campaign, which is not what the button
       beside Undo and Restart looks like it does. */
    $('again').hidden = session.campaign !== null;
    const used = game.played.length;
    const left = game.level.moveLimit - used;
    $('stat-moves').textContent = String(used);
    $('stat-left').textContent = String(left);
    $('stat-left').parentElement.classList.toggle('is-out', left <= 0);
    $('undo').disabled = used === 0;
    $('restart').disabled = used === 0;
    const hint = $('hint');
    hint.textContent = session.hintsLeft > 0 ? 'Hint (' + session.hintsLeft + ')' : 'Hint';
    hint.disabled = session.hintsLeft === 0 || won(game) || left <= 0;
}
function say(text, tone = '') {
    const status = $('status');
    status.textContent = text || ' ';
    status.className = 'status' + (tone ? ' ' + tone : '');
}
/* ------------------------------------------------------------------ playing */
function tryPlay(index) {
    if (!session)
        return;
    const { game } = session;
    if (won(game))
        return;
    if (movesLeft(game) <= 0) {
        Sound.nope();
        Haptics.nope();
        say('Out of moves — undo a move, or restart and try a different line.', 'is-warn');
        return;
    }
    if (!canPlay(game, index))
        return;
    const gained = play(game, index);
    session.hinted = -1;
    paint(gained);
    if (won(game))
        return finish();
    /* Pitch rises with how much of the board you hold, so a game climbs as it
       goes. Counted off the blob rather than the moves used, because a move
       that takes forty cells should not sound like one that takes two. */
    const held = blobOf(game).reduce((n, row) => n + row.filter(Boolean).length, 0);
    const share = held / (game.level.width * game.level.height);
    if (gained.length) {
        Sound.flood(share);
        Haptics.flood(share);
    }
    if (!gained.length) {
        Sound.nope();
        Haptics.nope();
        say('That color was not touching the blob, so nothing moved — but the move is spent.', 'is-warn');
    }
    else if (movesLeft(game) === 0) {
        /* The one that is worth having. A level that runs people out of moves far
           more often than its neighbours is not hard, it is wrong, and this is
           the only way to tell those apart without watching somebody play it. */
        Track.event('out_of_moves', { ...where(), moves: game.played.length });
        say('Out of moves, and the board is not one color yet. Undo, or restart.', 'is-warn');
    }
    else if (movesLeft(game) === 1) {
        say('One move left.', 'is-warn');
    }
    else {
        say('');
    }
}
function askHint() {
    if (!session)
        return;
    const { game } = session;
    if (session.hintsLeft <= 0 || won(game) || movesLeft(game) <= 0)
        return;
    /* The search blocks the thread. On the small boards it is a millisecond and
       nobody sees this; on a 16×16 it is a tenth of a second warm and closer to
       half a second on the very first call, before anything is compiled — long
       enough that a button which simply does not respond reads as broken. So
       say what is happening first.
       
       rAF alone is not enough: it runs BEFORE the paint, so the search would
       still start on the same frame as the label change and the label would
       never be seen. rAF then a timeout puts the work after the paint. */
    const button = $('hint');
    button.disabled = true;
    button.textContent = 'Thinking…';
    requestAnimationFrame(() => window.setTimeout(runHint, 0));
}
function runHint() {
    if (!session)
        return;
    const { game } = session;
    if (session.hintsLeft <= 0 || won(game) || movesLeft(game) <= 0)
        return paintStats();
    /* Solve from where the player actually is, not from the board as dealt —
       three moves in, on a line the generator never considered, is exactly when
       a hint is worth asking for. */
    const from = { ...game.level, grid: game.grid.map((row) => row.slice()) };
    const best = bestMove(from);
    if (!best) {
        /* Only reachable if the search hit its cap, which boards from this
           generator do not. Say so, put the button back, and do not charge for
           the hint that was not given. */
        say('Could not work this one out. Hint not used.', 'is-warn');
        paintStats();
        return;
    }
    session.hintsLeft -= 1;
    session.hinted = best.colour;
    Track.event('hint_used', {
        ...where(), moves: game.played.length, hint: HINTS - session.hintsLeft,
    });
    paint();
    const name = colour(best.colour).name;
    const left = movesLeft(game);
    /* "a best line", not "the best line": there is usually more than one
       optimal move and this names one of them. A hint that contradicted a line
       the player had already found would be worse than no hint. */
    /* Careful with the word "left" here: the stat beside the board already
       uses it for moves remaining in the limit, and a hint that also said
       "left" for the length of the best line would put two different meanings
       of it on screen at once. */
    if (best.moves > left) {
        say('Play ' + name + ' — but the best line from here still needs ' + best.moves +
            ' and you have ' + left + '. Undo, or restart.', 'is-warn');
    }
    else {
        say('Play ' + name + '. A best line from here finishes in ' + best.moves + '.' +
            (session.hintsLeft ? '' : ' No hints left.'));
    }
}
function finish() {
    if (!session)
        return;
    const { game, kind, setting, day, campaign, hintsLeft } = session;
    const used = game.played.length;
    if (kind === 'daily') {
        recordDaily(day);
        /* Today's reminder goes once today is done, and the streak in
           tomorrow's wording moves on by one. */
        void Reminders.sync();
    }
    if (kind === 'random') {
        saved.randomWins += 1;
        save();
    }
    if (campaign) {
        const run = saved.progress[campaign.mode];
        /* Keep the best, so replaying a level worse than before does not undo the
           gold tile. */
        if (run.best[campaign.n - 1] === 0 || used < run.best[campaign.n - 1]) {
            run.best[campaign.n - 1] = used;
        }
        run.par[campaign.n - 1] = game.level.par;
        save();
    }
    const par = game.level.par;
    const stars = starsFor(used, par);
    paintStars($('win-stars'), stars);
    $('win-stars').setAttribute('aria-label', stars + (stars === 1 ? ' star' : ' stars') + ' of 3');
    $('win-swatch').style.background = colour(blobColour(game)).hex;
    $('win-title').textContent = used === par ? 'Par!' : 'Flooded!';
    $('win-line').textContent = used === par
        ? used + (used === 1 ? ' move' : ' moves') + ' — nothing finishes this board faster.'
        : used + ' moves, against a par of ' + par + '. ' +
            (used - par === 1 ? 'One move off the best line.' : (used - par) + ' moves off the best line.');
    const solved = new Set(saved.days);
    const streak = streakOf(solved, new Date());
    $('win-note').textContent = kind === 'daily'
        ? 'Daily streak: ' + streak +
            (streak > 1 && streak === bestStreakOf(solved) ? ' — your best yet.' : '')
        : campaign ? modeLabel(campaign.mode) + ' level ' + campaign.n
            : setting.label + ' · seed ' + game.level.seed;
    /* Three kinds of puzzle, three different things to do next — and the way
       back is named for where it actually goes, since "Home" on a daily meant
       the home screen when what anybody wants is the calendar they came from. */
    const next = $('win-next');
    const again = $('win-again');
    const home = $('win-home');
    const share = $('win-share');
    /* Only the daily. A campaign level is the same board for everybody whenever
       they reach it, so there is no "today" to have done better at; a random
       board is nobody else's. The daily is the only one where the squares mean
       something to the person reading them. */
    share.hidden = kind !== 'daily';
    share.textContent = 'Share';
    share.disabled = false;
    if (kind === 'daily') {
        share.onclick = () => void offerShare(share, shareText({
            day, game: modeLabel(setting.mode), setting: setting.label,
            par, moves: game.played.slice(), hints: HINTS - hintsLeft,
        }));
    }
    if (campaign) {
        next.hidden = campaign.n >= CAMPAIGN_LENGTH;
        again.hidden = true;
        home.textContent = 'Menu';
        if (campaign.n >= CAMPAIGN_LENGTH) {
            $('win-note').textContent =
                'That is the last of them. ' + modeLabel(campaign.mode) + ' finished.';
        }
    }
    else if (kind === 'daily') {
        next.hidden = true;
        again.hidden = true;
        home.textContent = 'Calendar';
    }
    else {
        next.hidden = true;
        again.hidden = false;
        again.textContent = 'New puzzle';
        home.textContent = 'Menu';
    }
    Track.event('puzzle_done', { ...where(), moves: used, over_par: used - game.level.par });
    Sound.win();
    Haptics.win();
    /* One finished board towards the ad cadence. Counted here, at the win
       itself, rather than at the button that leaves it: a player who closes the
       card with Escape has still finished the puzzle. */
    Ads.noteWin();
    openOverlay('overlay-win');
    say('Flooded in ' + used + '.', 'is-good');
}
/* A daily counts once. Playing it again — later the same day, or a month
   later off the calendar — is welcome and changes nothing, because the record
   is a set of days and the day is already in it. */
function recordDaily(day) {
    if (saved.days.includes(day))
        return;
    saved.days.push(day);
    save();
}
function paintStars(into, count) {
    into.replaceChildren(...[0, 1, 2].map((i) => {
        const star = document.createElement('span');
        star.className = i < count ? 'star is-on' : 'star';
        star.textContent = '★';
        star.setAttribute('aria-hidden', 'true');
        return star;
    }));
}
/* ------------------------------------------------------------------ dealing */
function begin(kind, setting, seed, day) {
    let level;
    try {
        level = generate(optionsFor(setting, seed));
    }
    catch (err) {
        /* Only reachable if a setting is asking for something the board cannot
           hold, which is a mistake in levels.ts rather than anything the player
           did — so it says so plainly instead of showing an empty board. */
        say('Could not deal that puzzle: ' + err.message, 'is-warn');
        show('screen-home');
        return;
    }
    session = {
        game: start(level), kind, setting, day, campaign: null, hintsLeft: HINTS, hinted: -1,
    };
    $('level-name').textContent = kind === 'daily' ? 'Daily Puzzle' : modeLabel(setting.mode);
    /* Par belongs here rather than in the stats row: it does not change while
       you play, and the row beside it is for the two numbers that do. */
    $('level-sub').textContent =
        (kind === 'daily' ? day + ' · ' + modeLabel(setting.mode) + ' · ' + setting.label : setting.label) +
            ' · ' + level.width + '×' + level.height + ' · par ' + level.par;
    /* Show the screen BEFORE building the board. A hidden screen has no
       layout, so the board would measure the room available as zero and fall
       back to sizing itself to its own letters — a 7×7 board about a fifth of
       the width it should be. */
    show('screen-game');
    Track.event('puzzle_start', where());
    $('brief').textContent = '';
    buildBoard(level);
    paint();
    /* Size it once more now the picker exists. buildBoard measures the room
       left over, and until paint() has put the colour swatches in there is more
       of it than there will be — so a first measurement on its own comes out
       one row of swatches too tall and the board runs over them. */
    sizeBoard();
    say('');
}
/* Dealing runs the solver, and on the biggest boards that is a few hundred
   milliseconds — a Merge Expert board can touch a second, because two fronts
   make par much dearer to find. Long enough that a button which just sits
   there reads as broken, so it says so and yields until after a paint, the
   same way the hint does. */
function dealing(button, work) {
    const was = button.textContent;
    button.disabled = true;
    button.textContent = 'Dealing…';
    requestAnimationFrame(() => window.setTimeout(() => {
        try {
            work();
        }
        finally {
            button.disabled = false;
            button.textContent = was;
        }
    }, 0));
}
/* A campaign level is unlocked once the one before it has been finished.
   Level 1 always is. */
function unlocked(mode, n) {
    return n === 1 || saved.progress[mode].best[n - 2] > 0;
}
function playCampaign(mode, n, button) {
    /* So Continue comes back to the campaign you were actually in. The Random
       screen reads the same field, which is the behaviour you want there too. */
    if (saved.mode !== mode) {
        saved.mode = mode;
        save();
    }
    dealing(button, () => {
        let entry;
        try {
            entry = campaignLevel(mode, n);
        }
        catch (err) {
            say('Could not deal level ' + n + ': ' + err.message, 'is-warn');
            return;
        }
        const setting = campaignSetting(mode, n);
        show('screen-game');
        session = {
            game: start(entry.level),
            kind: 'campaign',
            setting,
            day: '',
            campaign: { mode, n },
            hintsLeft: HINTS,
            hinted: -1,
        };
        $('level-name').textContent = modeLabel(mode) + ' ' + n;
        $('level-sub').textContent = entry.name + ' · ' + entry.level.width + '×' +
            entry.level.height + ' · par ' + entry.level.par;
        $('brief').textContent = entry.brief;
        Track.event('puzzle_start', where());
        buildBoard(entry.level);
        paint();
        sizeBoard();
        say('');
    });
}
function dealRandom(button) {
    const setting = settingFor(saved.mode, saved.difficulty);
    /* A seed nobody has to type: the clock, in base 36. It goes on the win
       screen so a board worth sharing can be dealt again. */
    dealing(button, () => begin('random', setting, Date.now().toString(36), ''));
}
function playDaily(date, button) {
    dealing(button, () => begin('daily', dailySetting(date), dailySeed(date), dayKey(date)));
}
/* ------------------------------------------------------------------ screens */
function paintRandomScreen() {
    const list = settingsFor(saved.mode);
    /* A difficulty key that exists in one mode exists in the other, but read it
       back through settingFor rather than assuming — a mode that dropped a
       setting would otherwise deal whatever happened to be at that index. */
    const index = Math.max(0, list.findIndex((s) => s.key === saved.difficulty));
    const setting = list[index];
    saved.difficulty = setting.key;
    const modes = $('mode-pick');
    if (modes.childElementCount !== MODES.length) {
        modes.replaceChildren();
        for (const mode of MODES) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'diff';
            button.setAttribute('role', 'radio');
            button.textContent = modeLabel(mode);
            button.addEventListener('click', () => {
                saved.mode = mode;
                save();
                paintRandomScreen();
            });
            modes.append(button);
        }
    }
    for (let i = 0; i < MODES.length; i++) {
        const button = modes.children[i];
        button.classList.toggle('is-on', MODES[i] === saved.mode);
        button.setAttribute('aria-checked', String(MODES[i] === saved.mode));
    }
    $('difficulty').max = String(list.length - 1);
    $('difficulty').value = String(index);
    $('difficulty').setAttribute('aria-valuetext', setting.label);
    $('difficulty-name').textContent = setting.label;
    $('difficulty-blurb').textContent = setting.blurb;
    $('difficulty-shape').textContent =
        setting.width + '×' + setting.height + ' · ' + setting.palette + ' colors · ' +
            (setting.mode === 'merge' ? 'two corners · ' : '') +
            (setting.slack === 0
                ? 'par exactly'
                : setting.slack + (setting.slack === 1 ? ' move' : ' moves') + ' over par');
    const ticks = $('difficulty-ticks');
    ticks.replaceChildren();
    for (const s of list) {
        const span = document.createElement('span');
        span.textContent = s.label;
        ticks.append(span);
    }
    for (let i = 0; i < list.length; i++) {
        ticks.children[i].classList.toggle('is-on', i === index);
    }
}
/* A hundred tiles a page.
   
   All thousand at once took 806ms to build and made a 12,458px scroll — a
   pause on the way in, and then a lot of flicking to reach level 640. A
   hundred is two screens of grid, which is a scroll rather than a journey,
   and it paints in a tenth of the time. */
const CHAPTER = 100;
const chapters = Math.ceil(CAMPAIGN_LENGTH / CHAPTER);
/* Which page each campaign is showing. Kept per mode so backing out of a
   Merge level and into Flood does not land on Merge's page, and reset to
   wherever the player has got to whenever the screen is opened fresh. */
const chapterOf = { flood: 0, merge: 0 };
function showLevels(mode, page) {
    const run = saved.progress[mode];
    const done = run.best.filter((m) => m > 0).length;
    const earned = run.best.reduce((sum, m, i) => sum + starsFor(m, run.par[i]), 0);
    /* Opened without a page: the one holding the furthest level reached, so a
       player at 340 does not start at 1 every time. */
    if (page === undefined) {
        const reached = run.best.reduce((last, m, i) => (m > 0 ? i + 1 : last), 0);
        chapterOf[mode] = Math.min(chapters - 1, Math.floor(reached / CHAPTER));
    }
    else {
        chapterOf[mode] = Math.min(chapters - 1, Math.max(0, page));
    }
    const at = chapterOf[mode];
    const from = at * CHAPTER + 1;
    const to = Math.min(CAMPAIGN_LENGTH, from + CHAPTER - 1);
    $('levels-heading').textContent = modeLabel(mode);
    $('levels-note').textContent =
        done + ' of ' + CAMPAIGN_LENGTH + ' done' + (earned ? ' · ' + earned + ' ★' : '');
    $('chapter-name').textContent = from + ' – ' + to;
    $('chapter-prev').disabled = at === 0;
    $('chapter-next').disabled = at === chapters - 1;
    $('chapter-prev').onclick = () => showLevels(mode, at - 1);
    $('chapter-next').onclick = () => showLevels(mode, at + 1);
    const grid = $('level-grid');
    grid.replaceChildren();
    grid.scrollTop = 0;
    for (let n = from; n <= to; n++) {
        const item = document.createElement('li');
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'tile';
        tile.disabled = !unlocked(mode, n);
        const number = document.createElement('span');
        number.textContent = String(n);
        const mark = document.createElement('span');
        mark.className = 'tile__mark stars';
        tile.append(number, mark);
        const best = run.best[n - 1];
        const par = run.par[n - 1];
        const stars = starsFor(best, par);
        paintStars(mark, stars);
        if (best > 0) {
            tile.classList.add(stars === 3 ? 'is-par' : 'is-done');
            tile.setAttribute('aria-label', 'Level ' + n + ', ' + stars + (stars === 1 ? ' star' : ' stars') + ', done in ' + best + ' moves' +
                (par > 0 ? ', par ' + par : ''));
        }
        else if (tile.disabled) {
            tile.setAttribute('aria-label', 'Level ' + n + ', locked');
        }
        else {
            tile.setAttribute('aria-label', 'Level ' + n);
        }
        tile.addEventListener('click', () => playCampaign(mode, n, tile));
        item.append(tile);
        grid.append(item);
    }
    show('screen-levels');
}
/* Which month the calendar is showing. Today's, until somebody pages back. */
let shownMonth = new Date();
function paintDailyScreen() {
    const today = new Date();
    const solved = new Set(saved.days);
    const first = firstDailyDate();
    const year = shownMonth.getFullYear();
    const month = shownMonth.getMonth();
    $('cal-month').textContent =
        shownMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    /* Paging stops where the puzzles do, in both directions. */
    $('cal-prev').disabled =
        year === first.getFullYear() && month === first.getMonth();
    $('cal-next').disabled =
        year === today.getFullYear() && month === today.getMonth();
    const grid = $('cal-grid');
    grid.replaceChildren();
    /* Monday-first, to match the column headings. getDay is Sunday-first, so
       Sunday's 0 becomes 6 and everything else shifts down one. */
    const lead = (new Date(year, month, 1).getDay() + 6) % 7;
    for (let i = 0; i < lead; i++) {
        const blank = document.createElement('li');
        blank.className = 'cal--blank';
        blank.setAttribute('aria-hidden', 'true');
        grid.append(blank);
    }
    const days = new Date(year, month + 1, 0).getDate();
    for (let d = 1; d <= days; d++) {
        const date = new Date(year, month, d);
        const key = dayKey(date);
        const setting = dailySetting(date);
        const playable = isPlayableDay(date, today);
        const item = document.createElement('li');
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'cal__day';
        cell.disabled = !playable;
        if (key === dayKey(today))
            cell.classList.add('is-today');
        if (solved.has(key))
            cell.classList.add('is-done');
        const number = document.createElement('span');
        number.textContent = String(d);
        const dot = document.createElement('i');
        dot.className = 'cal__dot cal__dot--' + setting.mode;
        cell.append(number, dot);
        cell.setAttribute('aria-label', date.toLocaleDateString(undefined, { day: 'numeric', month: 'long' }) +
            ' · ' + modeLabel(setting.mode) + ' · ' + setting.label +
            (solved.has(key) ? ' · done' : playable ? '' : ' · not playable'));
        if (playable)
            cell.addEventListener('click', () => playDaily(date, cell));
        item.append(cell);
        grid.append(item);
    }
    const streak = streakOf(solved, today);
    $('streak-now').textContent = String(streak);
    $('streak-best').textContent = String(bestStreakOf(solved));
    $('streak-total').textContent = String(solved.size);
    const todaySetting = dailySetting(today);
    $('daily-note').textContent = solved.has(dayKey(today))
        ? "Today's is done — " + modeLabel(todaySetting.mode) + ' · ' + todaySetting.label
        : "Today: " + modeLabel(todaySetting.mode) + ' · ' + todaySetting.label;
}
/* ------------------------------------------------------------------ wiring */
function wire() {
    $('go-flood').addEventListener('click', () => showLevels('flood'));
    $('go-merge').addEventListener('click', () => showLevels('merge'));
    $('go-random').addEventListener('click', () => { paintRandomScreen(); show('screen-random'); });
    $('go-daily').addEventListener('click', () => {
        shownMonth = new Date();
        paintDailyScreen();
        show('screen-daily');
    });
    $('cal-prev').addEventListener('click', () => {
        shownMonth = new Date(shownMonth.getFullYear(), shownMonth.getMonth() - 1, 1);
        paintDailyScreen();
    });
    $('cal-next').addEventListener('click', () => {
        shownMonth = new Date(shownMonth.getFullYear(), shownMonth.getMonth() + 1, 1);
        paintDailyScreen();
    });
    for (const btn of document.querySelectorAll('[data-home]')) {
        btn.addEventListener('click', () => show('screen-home'));
    }
    /* Back out of a campaign level to its grid rather than to the home screen —
       the next thing wanted after level 12 is almost always level 13. */
    $('back').addEventListener('click', leaveBoard);
    $('difficulty').addEventListener('input', (e) => {
        const list = settingsFor(saved.mode);
        saved.difficulty = list[Number(e.target.value)].key;
        save();
        paintRandomScreen();
    });
    $('deal').addEventListener('click', () => dealRandom($('deal')));
    $('undo').addEventListener('click', () => {
        if (session && undo(session.game)) {
            session.hinted = -1;
            paint();
            say('');
        }
    });
    $('hint').addEventListener('click', askHint);
    $('restart').addEventListener('click', () => {
        if (session) {
            restart(session.game);
            session.hinted = -1;
            paint();
            say('');
        }
    });
    $('again').addEventListener('click', () => dealRandom($('again')));
    /* The four ways off a finished board, and the only places an ad is
       allowed to appear: the card is closed, the ad is offered the seam, and
       whatever comes next happens after it. Nothing here interrupts a board
       being played, and the awaits are no-ops on the web build. */
    /* After the ad seam and before the next board: the review prompt, which
       the next board then waits for, so it never sits on top of one. Not at a
       seam where an ad has just played. When it appears, the reminder offer
       waits for another seam rather than stack a second dialog on it. */
    $('win-again').addEventListener('click', async () => {
        closeOverlay('overlay-win');
        const was = session?.kind;
        const asked = await maybeAskReview(await Ads.maybeShow());
        dealRandom($('again'));
        if (!asked)
            void maybeOfferReminder(was);
    });
    $('win-next').addEventListener('click', async () => {
        closeOverlay('overlay-win');
        const at = session?.campaign;
        const asked = await maybeAskReview(await Ads.maybeShow());
        if (at)
            playCampaign(at.mode, at.n + 1, $('win-next'));
        if (!asked)
            void maybeOfferReminder('campaign');
    });
    $('win-retry').addEventListener('click', async () => {
        closeOverlay('overlay-win');
        const asked = await maybeAskReview(await Ads.maybeShow());
        if (!session)
            return;
        restart(session.game);
        session.hintsLeft = HINTS;
        session.hinted = -1;
        Track.event('puzzle_start', where());
        paint();
        say('');
        if (!asked)
            void maybeOfferReminder(session.kind);
    });
    $('win-home').addEventListener('click', async () => {
        closeOverlay('overlay-win');
        const was = session;
        const asked = await maybeAskReview(await Ads.maybeShow());
        if (was?.kind === 'daily') {
            paintDailyScreen();
            show('screen-daily');
        }
        else
            show('screen-home');
        if (!asked)
            void maybeOfferReminder(was?.kind);
    });
    wireReview();
    /* The offer. Permission is asked here, after "Remind me", and nowhere
       before it. */
    $('reminder-yes').addEventListener('click', async () => {
        closeOverlay('overlay-reminder');
        const result = await Reminders.enable();
        if (result === 'on')
            Track.event('daily_reminder', { on: true, hour: saved.reminder.hour, from: 'offer' });
    });
    $('reminder-no').addEventListener('click', () => closeOverlay('overlay-reminder'));
    $('set-remind').addEventListener('click', toggleReminder);
    $('set-remove-ads').addEventListener('click', () => void buyRemoveAds());
    $('home-remove-ads').addEventListener('click', () => void buyFromHome());
    $('set-restore').addEventListener('click', () => void restorePurchases());
    for (const id of ['privacy-stats']) {
        $(id).addEventListener('click', () => {
            /* The button carries the answer until Save is pressed, not the save —
               nothing is decided by tapping a switch and then backing out. */
            const now = $(id).getAttribute('aria-pressed') === 'true';
            $(id).textContent = now ? 'Off' : 'On';
            $(id).setAttribute('aria-pressed', String(!now));
            Sound.tap();
        });
    }
    $('privacy-save').addEventListener('click', () => {
        const first = saved.stats === null;
        saved.stats = $('privacy-stats').getAttribute('aria-pressed') === 'true';
        save();
        applyConsent();
        closeOverlay('overlay-privacy');
        /* The first Save is what releases the ad stack: the card closes, and then
           iOS's tracking prompt comes up after the question rather than in front
           of it. Reopening the
           sheet later from Settings changes the answers, and applyConsent above
           has already carried them — there is nothing left to start. */
        if (first)
            void Ads.start().then(askForNotifications);
    });
    $('set-privacy').addEventListener('click', () => {
        closeOverlay('overlay-settings');
        paintPrivacy();
        openOverlay('overlay-privacy');
    });
    $('how-to').addEventListener('click', () => openOverlay('overlay-howto'));
    /* Settings is reachable from the board as well as from home. Colour Blind
       Assist is the reason: the moment somebody wants it is the moment they are
       looking at a board they cannot read, and making them back out to the home
       screen to find it is making them do it blind. */
    for (const id of ['settings', 'game-settings']) {
        $(id).addEventListener('click', () => {
            paintSettings();
            openOverlay('overlay-settings');
            void checkReminderPermission();
        });
    }
    for (const btn of document.querySelectorAll('[data-close]')) {
        btn.addEventListener('click', () => closeOverlay(btn.dataset.close));
    }
    $('set-sound').addEventListener('click', () => {
        saved.sound = !saved.sound;
        Sound.on = saved.sound;
        save();
        paintSettings();
        /* Turning it on says so — the switch is the one control whose effect is
           otherwise not there to hear. Turning it off hands the device back at
           once rather than after the idle timeout. */
        if (saved.sound)
            Sound.tap();
        else
            Sound.hush();
    });
    $('set-buzz').addEventListener('click', () => {
        saved.buzz = !saved.buzz;
        Haptics.on = saved.buzz;
        save();
        paintSettings();
        /* Same reasoning as the sound: switching it on demonstrates itself, which
           is the only way to know what you have just agreed to. */
        if (saved.buzz)
            Haptics.flood(1);
    });
    $('set-marks').addEventListener('click', () => {
        saved.marks = !saved.marks;
        save();
        paintSettings();
        $('board').classList.toggle('no-marks', !saved.marks);
        $('picker').classList.toggle('no-marks', !saved.marks);
    });
    /* Erasing takes two presses. Two hundred levels of progress is a real thing
       to lose to a mis-tap, and the ellipsis on the button is a promise that
       something comes next — so something does. Any other press, or closing the
       panel, forgets that it was ever asked. */
    let armed = false;
    const disarm = () => {
        armed = false;
        $('set-wipe').textContent = 'Erase…';
        $('set-wipe').classList.remove('btn--primary');
    };
    $('set-wipe').addEventListener('click', () => {
        if (!armed) {
            armed = true;
            $('set-wipe').textContent = 'Sure?';
            $('set-wipe').classList.add('btn--primary');
            $('settings-note').textContent =
                'This erases both campaigns and every daily. It cannot be undone.';
            return;
        }
        saved.progress = { flood: blankProgress(), merge: blankProgress() };
        saved.days = [];
        saved.randomWins = 0;
        save();
        /* The reminder is a setting, not progress, so it stays as it was; only
           its wording changes, now there is no streak to keep. */
        void Reminders.sync();
        disarm();
        $('settings-note').textContent = 'Progress erased.';
    });
    $('set-marks').addEventListener('click', disarm);
    for (const id of ['settings', 'game-settings']) {
        $(id).addEventListener('click', () => {
            disarm();
            $('settings-note').textContent = '';
        });
    }
    /* Every button clicks, in one place rather than thirty. The board and the
       picker are left out because they have their own voices — a move already
       sounds, and a tap on top of it would double up. */
    document.addEventListener('click', (e) => {
        const el = e.target?.closest('button');
        if (!el)
            return;
        if (el.closest('#board') || el.closest('#picker'))
            return;
        /* No `disabled` check here, and that is deliberate twice over. A disabled
           button never dispatches a click in the first place, so it would be dead
           code — and worse than dead, because this runs on the way back up: Deal
           and Undo both disable themselves in their own handlers, so by the time
           the event arrived here they looked disabled and went silent. */
        Sound.tap();
    });
    window.addEventListener('keydown', (e) => {
        if (!$('overlay-win').hidden || !$('overlay-howto').hidden || !$('overlay-settings').hidden
            || !$('overlay-privacy').hidden || !$('overlay-reminder').hidden
            || !$('overlay-review').hidden || !$('overlay-feedback').hidden) {
            if (e.key === 'Escape')
                goBack();
            return;
        }
        if (!$('screen-game').classList.contains('is-active')) {
            if (e.key === 'Escape')
                goBack();
            return;
        }
        if (e.key === 'Escape')
            return void goBack();
        if (e.key === 'u' || e.key === 'U')
            return void $('undo').click();
        if (e.key === 'h' || e.key === 'H')
            return void $('hint').click();
        if (e.key === 'r' || e.key === 'R')
            return void $('restart').click();
        const n = Number(e.key);
        if (Number.isInteger(n) && n >= 1 && n <= MAX_PALETTE)
            tryPlay(n - 1);
    });
    /* Publish the visual viewport height, and resize the board with it. The
       visual viewport is the one the browser's toolbars actually leave behind,
       which on iOS is not what 100dvh resolves to. */
    const measure = () => {
        const vv = window.visualViewport;
        document.documentElement.style.setProperty('--vvh', (vv ? vv.height : window.innerHeight) + 'px');
        sizeBoard();
    };
    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);
    measure();
}
/* ------------------------------------------------------------------ sharing */
/* The share sheet where there is one, the clipboard where there is not.
   
   navigator.share is the right thing on iOS — it is the sheet every other app
   uses — and it does not exist in an Android web view at all, which is why
   this is a chain rather than a choice. Cancelling the sheet throws
   AbortError, and that is somebody saying no rather than something failing,
   so it must not fall through to quietly copying instead. */
async function offerShare(button, text) {
    const nav = navigator;
    if (nav.share) {
        try {
            await nav.share({ text });
            return;
        }
        catch (err) {
            if (err?.name === 'AbortError')
                return;
            /* Anything else — no permission, an unsupported payload — falls through
               to the clipboard, which is better than nothing happening. */
        }
    }
    try {
        await navigator.clipboard.writeText(text);
        said(button, 'Copied');
    }
    catch {
        said(button, 'Could not copy');
    }
}
/* Says so on the button itself for a moment. A status line at the bottom of
   the screen is the wrong place for the answer to a button at the top of a
   modal. */
function said(button, what) {
    const was = button.textContent;
    button.textContent = what;
    button.disabled = true;
    setTimeout(() => { button.textContent = was; button.disabled = false; }, 1400);
}
/* ------------------------------------------------------------------ continue */
/* The first level of a campaign nobody has finished yet, or 0 when the whole
   thousand is done. */
function nextUnplayed(mode) {
    const best = saved.progress[mode].best;
    for (let n = 1; n <= CAMPAIGN_LENGTH; n++)
        if (!(best[n - 1] > 0))
            return n;
    return 0;
}
/* Where "Continue" goes: the mode last played, unless it is finished, in
   which case the other one. Null when neither campaign has been started — a
   Continue button on a save with nothing in it is a button that lies. */
function resumeAt() {
    const started = (m) => saved.progress[m].best.some((b) => b > 0);
    const order = saved.mode === 'merge' ? ['merge', 'flood'] : ['flood', 'merge'];
    for (const mode of order) {
        if (!started(mode))
            continue;
        const n = nextUnplayed(mode);
        if (n)
            return { mode, n };
    }
    return null;
}
/* The tagline is for somebody who has never played. Once they have, the one
   thing worth putting in that slot is the way back to where they got to — so
   it takes the line's place rather than being squeezed in beside it, and the
   menu underneath does not move either way. */
function paintHome() {
    /* The cards carry the same numbers the screens behind them do. They were
       written into the HTML as "100 levels" and went stale the moment the
       campaigns grew — the ids were there to be filled and never were. */
    for (const mode of MODES) {
        const best = saved.progress[mode].best;
        const done = best.filter((m) => m > 0).length;
        $('home-' + mode + '-sub').textContent = done
            ? done + ' of ' + CAMPAIGN_LENGTH + ' done'
            : CAMPAIGN_LENGTH + ' levels, ' +
                (mode === 'merge' ? 'from two corners at once' : 'from one corner');
    }
    const solved = new Set(saved.days);
    const streak = streakOf(solved, new Date());
    $('home-daily-sub').textContent = solved.has(dayKey(new Date()))
        ? 'Done today' + (streak > 1 ? ' · ' + streak + ' day streak' : '')
        : streak > 0
            ? 'Not done today · ' + streak + ' day streak to keep'
            : 'The same board for everybody, every day';
    const at = resumeAt();
    const button = $('go-continue');
    button.hidden = !at;
    const tag = document.querySelector('.masthead__tag');
    if (tag instanceof HTMLElement)
        tag.hidden = !!at;
    if (!at)
        return;
    button.textContent = 'Continue · ' + modeLabel(at.mode) + ' ' + at.n;
    button.onclick = () => playCampaign(at.mode, at.n, button);
}
/* ------------------------------------------------------------------ going back */
function leaveBoard() {
    if (session?.campaign)
        showLevels(session.campaign.mode);
    else if (session?.kind === 'daily') {
        paintDailyScreen();
        show('screen-daily');
    }
    else
        show('screen-home');
}
/* One step back, wherever that is from here. Escape calls it, the Menu button
   calls its board half, and on Android the hardware back button calls it —
   which is the whole reason it is a function rather than three handlers.
   
   Returns false when there is nowhere left to go, which is the home screen
   with nothing open. That is the only place Android is allowed to close the
   app, and without a listener it is the ONLY thing the button does: Capacitor
   has no back handling of its own, so the Activity's default applies and back
   quits from any screen, mid-puzzle included. */
function goBack() {
    /* Back on the review prompt is "Not now"; on the feedback form, Cancel. */
    if (!$('overlay-feedback').hidden) {
        closeFeedback(false);
        return true;
    }
    if (!$('overlay-review').hidden) {
        finishReview('later');
        return true;
    }
    /* The privacy sheet is deliberately not in this list. Dismissing it with
       neither answer recorded means asking again next launch, which teaches
       people to dismiss it faster. */
    for (const id of ['overlay-reminder', 'overlay-win', 'overlay-howto', 'overlay-settings']) {
        if (!$(id).hidden) {
            closeOverlay(id);
            return true;
        }
    }
    if (!$('overlay-privacy').hidden)
        return true; /* swallowed, not closed */
    if ($('screen-game').classList.contains('is-active')) {
        leaveBoard();
        return true;
    }
    if ($('screen-home').classList.contains('is-active'))
        return false;
    show('screen-home');
    return true;
}
/* ------------------------------------------------------------------ events */
/* What every event says about the board it happened on. One shape for all of
   them, so a campaign level and a daily can be compared in the same report
   without anybody remembering which name each screen used. */
function where() {
    if (!session)
        return {};
    const { setting, campaign, kind, game } = session;
    return {
        game: setting.mode,
        screen: kind,
        level: campaign ? String(campaign.n) : kind === 'daily' ? session.day : setting.key,
        size: game.level.width + 'x' + game.level.height,
        palette: game.level.palette,
        par: game.level.par,
    };
}
/* ------------------------------------------------------------------ consent */
/* The two answers in one place, applied to everything that reads them. Called
   on boot, when the sheet is saved, and when the tracking prompt comes back,
   so there is no path where one of them is decided and something else is
   still working off the old answer.
   
   They come from different places on purpose. Usage data is the app's own
   question, asked in the sheet. Personalised ads is APPLE'S question — the
   tracking prompt is exactly that question, and asking it twice, once in our
   own words and once in the system's, is two chances to disagree with
   ourselves. So saved.ads is not something the sheet writes; it is what the
   prompt answered. Null until it has, and null is a no: nothing is
   personalised until the prompt has actually said Allow. */
function applyConsent() {
    const ads = saved.ads === true;
    Ads.setPersonalised(ads);
    if (saved.stats === true)
        void Track.start(ads);
    else
        void Track.stop();
}
/* What the tracking prompt came back with — or, on Android, where there is
   no prompt, always no. */
Ads.settle = (authorised) => {
    if (saved.ads === authorised)
        return;
    saved.ads = authorised;
    save();
    applyConsent();
};
function paintPrivacy() {
    /* OFF unless somebody has actually switched it on. `!== false` would have
       made an unanswered sheet read as a yes, which is the one thing a consent
       default must not do. */
    const on = saved.stats === true;
    $('privacy-stats').textContent = on ? 'On' : 'Off';
    $('privacy-stats').setAttribute('aria-pressed', String(on));
    /* "Continue" the first time, because that is what the button does: it is
       the way into the game, and the system prompts follow it. "Save" when the
       sheet is reopened from Settings, because then it is the way back out and
       nothing follows. */
    $('privacy-save').textContent = saved.stats === null ? 'Continue' : 'Save';
}
/* Asked once, before the first puzzle. Not asked at all where there is
   nothing to ask about: the web build with no measurement id set has no
   analytics to consent to and no ads either, and a consent sheet for neither
   is just a door in front of the game. */
/* Returns whether the answers are already in — which is to say, whether the
   caller may get on with the things that need them. */
function askConsent() {
    if (saved.stats !== null)
        return true;
    /* Nothing to consent to: the web build with no measurement id has no
       analytics and no ads either, and a consent sheet for neither is a door in
       front of the game. */
    if (!Track.configured() && !Ads.native())
        return true;
    paintPrivacy();
    openOverlay('overlay-privacy');
    return false;
}
function paintSettings() {
    for (const [id, on] of [['set-sound', saved.sound], ['set-buzz', saved.buzz], ['set-marks', saved.marks]]) {
        $(id).textContent = on ? 'On' : 'Off';
        $(id).setAttribute('aria-pressed', String(on));
    }
    paintReminder();
    paintPurchase();
}
/* ------------------------------------------------------------------ remove ads */
/* Ported from Color Match & Merge (the capacitor-game-services skill): one
   purchase, two places to make it — the Settings row and the home footer —
   and Restore beside it, which Apple requires. Everything is hidden on the
   web, where there is no store. */
const REMOVE_ADS_NOTE = 'Pay once, no more ads. Stays removed if you reinstall or change phone.';
const PENDING_NOTE = 'Waiting for the payment to be approved. Ads switch off by themselves when it goes through.';
function paintPurchase(message) {
    const show = Purchases.available();
    $('set-remove-ads-row').hidden = !show;
    $('set-restore-row').hidden = !show;
    paintHomeRemoveAds();
    if (!show)
        return;
    const st = Purchases.status();
    const btn = $('set-remove-ads');
    const note = $('set-remove-ads-note');
    if (st.owned) {
        btn.textContent = 'Removed';
        btn.disabled = true;
        note.textContent = message || 'Thank you! Ads are gone for good.';
    }
    else if (st.pending) {
        btn.textContent = 'Pending';
        btn.disabled = true;
        note.textContent = message || PENDING_NOTE;
    }
    else {
        /* The price comes from the store, in the player's currency; "Remove"
           until it has answered. */
        btn.textContent = st.busy ? '\u2026' : (st.price || 'Remove');
        btn.disabled = st.busy;
        note.textContent = message || REMOVE_ADS_NOTE;
    }
    $('set-restore').disabled = st.busy || st.owned;
}
/* The home footer button: the same purchase, one tap from the menu. Gone once
   bought, after a moment's thanks; while a payment is pending it stays,
   disabled, so the player can see it is in hand. */
let homeThanksUntil = 0;
function paintHomeRemoveAds() {
    const btn = $('home-remove-ads');
    if (!Purchases.available()) {
        btn.hidden = true;
        return;
    }
    const st = Purchases.status();
    if (st.owned) {
        const left = homeThanksUntil - Date.now();
        btn.hidden = left <= 0;
        btn.textContent = 'Thank you!';
        btn.disabled = true;
        if (left > 0)
            setTimeout(paintHomeRemoveAds, left + 20);
        return;
    }
    btn.hidden = false;
    btn.disabled = st.busy || st.pending;
    btn.textContent = '';
    if (st.pending) {
        btn.textContent = 'Pending';
        return;
    }
    /* Two labels, and CSS shows the short one where the footer is tight. The
       price is the store's text, so it goes in as text, never as markup. */
    const long = document.createElement('span');
    long.className = 'ra-long';
    long.textContent = 'Remove ads';
    const short = document.createElement('span');
    short.className = 'ra-short';
    short.textContent = 'No ads';
    btn.append(long, short, document.createTextNode(st.busy ? '\u2026' : st.price ? ' \u00b7 ' + st.price : ''));
}
async function buyFromHome() {
    const result = await Purchases.buy();
    Track.event('remove_ads', { result, from: 'home' });
    if (result === 'owned')
        homeThanksUntil = Date.now() + 2500;
    paintPurchase();
    /* No room on the menu for an explanation: Settings has one, with Restore
       beside it. */
    if (result === 'failed' || result === 'pending') {
        paintSettings();
        paintPurchase(result === 'failed'
            ? 'The purchase did not go through. Check your connection and try again. Bought it before? Tap Restore.'
            : PENDING_NOTE);
        openOverlay('overlay-settings');
    }
}
async function buyRemoveAds() {
    const result = await Purchases.buy();
    Track.event('remove_ads', { result, from: 'settings' });
    const message = {
        owned: 'Thank you! Ads are gone for good.',
        pending: PENDING_NOTE,
        cancelled: undefined,
        failed: 'The purchase did not go through. Check your connection and try again.',
    }[result];
    paintPurchase(message);
}
async function restorePurchases() {
    const owned = await Purchases.restore();
    Track.event('remove_ads_restore', { found: owned });
    const ios = window.Capacitor?.getPlatform?.() === 'ios';
    paintPurchase(owned
        ? 'Restored. Ads are gone for good.'
        : 'No Remove Ads purchase found for this ' + (ios ? 'Apple ID.' : 'Google account.'));
}
/* ------------------------------------------------------------------ "do you like it?" */
/* The review prompt and its feedback form. When it may appear, and what each
   answer does to that, is review.js; every number and every word is
   review-config.js. This is only the screens.

   The flow is one promise: maybeAskReview() resolves when the player is
   finished with it — rated, sent feedback, cancelled or put it off — and the
   win card's button waits for that before dealing the next board. */
const reviewPlatform = () => (window.Capacitor?.isNativePlatform?.() ? window.Capacitor.getPlatform() : 'web');
let reviewEnd = null;
let reviewForced = false;
let feedbackSent = false;
async function maybeAskReview(adJustShown, force = false) {
    if (reviewEnd)
        return false;
    if (!force) {
        const ctx = { levelReached: levelReached(saved.progress), dailies: saved.days.length, platform: reviewPlatform(), adJustShown };
        if (!eligible(saved.review, ctx, Date.now()))
            return false;
        for (const id of ['overlay-win', 'overlay-settings', 'overlay-privacy', 'overlay-howto', 'overlay-reminder']) {
            if (!$(id).hidden)
                return false;
        }
        /* Seen counts as asked, whatever happens next: an app closed with the
           dialog open still waits its month. */
        saved.review = reviewShown(saved.review, Date.now());
        save();
    }
    reviewForced = force;
    $('review-ask').hidden = false;
    $('review-stores').hidden = true;
    openOverlay('overlay-review');
    $('review-yes').focus();
    Track.event('review_prompt', { forced: force });
    return new Promise((resolve) => { reviewEnd = () => resolve(true); });
}
function recordReview(answer) {
    if (!reviewForced) {
        saved.review = answered(saved.review, answer, Date.now());
        save();
    }
}
function endReview() {
    const end = reviewEnd;
    reviewEnd = null;
    if (end)
        end();
}
/* "Not now", Escape, or the back button: ask again after SNOOZE_DAYS. */
function finishReview(answer) {
    closeOverlay('overlay-review');
    recordReview(answer);
    Track.event('review_answer', { answer });
    endReview();
}
function reviewYes() {
    const platform = reviewPlatform();
    const links = storeLinks(platform);
    recordReview('yes');
    Track.event('review_answer', { answer: 'yes' });
    if (platform === 'web') {
        /* The web cannot know which store the player uses, so it shows the
           live ones and lets them choose. */
        const ios = links.find((l) => l.store === 'ios');
        const play = links.find((l) => l.store === 'android');
        $('review-appstore').hidden = !ios;
        $('review-play').hidden = !play;
        if (ios)
            $('review-appstore').href = ios.url;
        if (play)
            $('review-play').href = play.url;
        $('review-ask').hidden = true;
        $('review-stores').hidden = false;
        $('review-stores-close').focus();
        return;
    }
    closeOverlay('overlay-review');
    if (links.length)
        openStore(platform);
    endReview();
}
function openFeedback() {
    closeOverlay('overlay-review');
    feedbackSent = false;
    $('feedback-form').hidden = false;
    $('feedback-thanks').hidden = true;
    $('feedback-error').textContent = '';
    $('feedback-send').disabled = false;
    $('feedback-send').textContent = REVIEW.COPY.submit;
    paintFeedbackCount();
    openOverlay('overlay-feedback');
    $('feedback-message').focus();
}
/* Cancel or back: the answer was No, so it waits COOLDOWN_DAYS. After a
   successful send the state is already final. */
function closeFeedback(sent) {
    closeOverlay('overlay-feedback');
    if (!sent && !feedbackSent) {
        recordReview('no');
        Track.event('review_answer', { answer: 'no' });
    }
    endReview();
}
function paintFeedbackCount() {
    $('feedback-count').textContent = $('feedback-message').value.length + ' / ' + REVIEW.MESSAGE_MAX;
}
async function submitFeedback() {
    const checked = checkFeedback($('feedback-message').value, $('feedback-email').value);
    if (checked.error) {
        $('feedback-error').textContent = checked.error === 'message' ? REVIEW.COPY.needMessage : REVIEW.COPY.badEmail;
        $(checked.error === 'message' ? 'feedback-message' : 'feedback-email').focus();
        return;
    }
    const btn = $('feedback-send');
    btn.disabled = true;
    btn.textContent = REVIEW.COPY.sending;
    $('feedback-error').textContent = '';
    const platform = reviewPlatform();
    const info = await deviceInfo(platform);
    const ok = await sendFeedback({ ...info, platform, message: checked.message, email: checked.email, levelReached: levelReached(saved.progress) });
    btn.disabled = false;
    btn.textContent = REVIEW.COPY.submit;
    if (!ok) {
        /* Their words stay in the box, so trying again costs nothing. */
        $('feedback-error').textContent = REVIEW.COPY.failed;
        return;
    }
    feedbackSent = true;
    recordReview('sent');
    Track.event('review_answer', { answer: 'feedback' });
    $('feedback-message').value = '';
    $('feedback-email').value = '';
    $('feedback-form').hidden = true;
    $('feedback-thanks').hidden = false;
    $('feedback-close').focus();
}
function wireReview() {
    const c = REVIEW.COPY;
    const set = (id, text) => { $(id).textContent = copy(text); };
    set('review-title', c.askTitle);
    set('review-line', c.askLine);
    set('review-yes', c.yes);
    set('review-no', c.no);
    set('review-later', c.later);
    set('review-stores-title', c.webStoresTitle);
    set('review-stores-line', c.webStoresLine);
    set('review-appstore', c.appStore);
    set('review-play', c.googlePlay);
    set('review-stores-close', c.close);
    set('feedback-title', c.feedbackTitle);
    set('feedback-line', c.feedbackLine);
    set('feedback-message-label', c.messageLabel);
    set('feedback-email-label', c.emailLabel);
    set('feedback-cancel', c.cancel);
    set('feedback-thanks-title', c.thanksTitle);
    set('feedback-thanks-line', c.thanksLine);
    set('feedback-close', c.close);
    $('feedback-message').placeholder = c.messagePlaceholder;
    $('feedback-message').maxLength = REVIEW.MESSAGE_MAX;
    $('feedback-email').placeholder = c.emailPlaceholder;
    $('review-yes').addEventListener('click', reviewYes);
    $('review-no').addEventListener('click', openFeedback);
    $('review-later').addEventListener('click', () => finishReview('later'));
    $('review-stores-close').addEventListener('click', () => {
        closeOverlay('overlay-review');
        endReview();
    });
    for (const id of ['review-appstore', 'review-play']) {
        $(id).addEventListener('click', () => {
            closeOverlay('overlay-review');
            endReview();
        });
    }
    $('feedback-message').addEventListener('input', paintFeedbackCount);
    $('feedback-form').addEventListener('submit', (e) => {
        e.preventDefault();
        void submitFeedback();
    });
    $('feedback-cancel').addEventListener('click', () => closeFeedback(false));
    $('feedback-close').addEventListener('click', () => closeFeedback(true));
    /* Testing. ?review=force in the address shows it shortly after loading;
       with REVIEW.DEBUG on, five taps on the Settings title show it in the app.
       A forced prompt records nothing. */
    if (new URLSearchParams(window.location.search).get('review') === 'force') {
        setTimeout(() => void maybeAskReview(false, true), 900);
    }
    if (REVIEW.DEBUG) {
        let taps = [];
        $('settings-title').addEventListener('click', () => {
            const now = Date.now();
            taps = taps.filter((t) => now - t < 3000).concat(now);
            if (taps.length < 5)
                return;
            taps = [];
            closeOverlay('overlay-settings');
            void maybeAskReview(false, true);
        });
        window.colorFloodReview = () => maybeAskReview(false, true);
    }
}
/* ------------------------------------------------------------------ the daily reminder */
/* As in Color Match & Merge (the capacitor-game-services skill): one switch,
   Notifications, and the reminder always at 6pm. Hidden on the web, where
   there is nothing to notify with. */
function paintReminder() {
    const show = Reminders.available();
    $('set-remind-row').hidden = !show;
    if (!show) {
        $('set-remind-note-row').hidden = true;
        return;
    }
    const on = saved.reminder.on;
    $('set-remind').textContent = on ? 'On' : 'Off';
    $('set-remind').setAttribute('aria-pressed', String(on));
}
const REMIND_BLOCKED = "Notifications are turned off for this game. Allow them in your phone's Settings app, then switch this on.";
function showReminderBlocked(blocked) {
    $('set-remind-note').textContent = blocked ? REMIND_BLOCKED : '';
    $('set-remind-note-row').hidden = !blocked;
}
/* The system switch can change while the game is closed. If notifications
   were turned off there, say so under the switch rather than show On for
   reminders that cannot arrive. */
async function checkReminderPermission() {
    if (!Reminders.available())
        return;
    showReminderBlocked((await Reminders.permission()) === 'denied');
}
/* First run only, straight after the tracking prompt: the system remembers
   the answer, and the Settings switch handles a change of mind. Players who
   answered the privacy sheet in an earlier version never pass through here;
   the one-time offer below is theirs. */
async function askForNotifications() {
    if (!Reminders.available() || saved.reminder.asked)
        return;
    const result = await Reminders.enable();
    if (result === 'on')
        Track.event('daily_reminder', { on: true, hour: saved.reminder.hour, from: 'first_run' });
    paintReminder();
}
/* Set while the phone's Settings is open from the switch, so coming back with
   notifications allowed finishes switching them on. */
let reminderFromSettings = false;
async function finishReminderFromSettings() {
    reminderFromSettings = false;
    if ((await Reminders.permission()) !== 'granted')
        return;
    const result = await Reminders.enable();
    showReminderBlocked(result !== 'on');
    if (result === 'on')
        Track.event('daily_reminder', { on: true, hour: saved.reminder.hour, from: 'settings' });
    paintReminder();
}
async function toggleReminder() {
    const btn = $('set-remind');
    btn.disabled = true;
    try {
        if (saved.reminder.on) {
            await Reminders.disable();
            Track.event('daily_reminder', { on: false });
        }
        else {
            const result = await Reminders.enable();
            /* Refused before, so no prompt can appear: the phone's own settings
               are the only way left, and coming back finishes the job. */
            if (result === 'blocked') {
                reminderFromSettings = true;
                Reminders.openSettings();
            }
            showReminderBlocked(result === 'denied' || result === 'blocked');
            if (result === 'on')
                Track.event('daily_reminder', { on: true, hour: saved.reminder.hour, from: 'settings' });
        }
    }
    finally {
        btn.disabled = false;
        paintReminder();
    }
}
/* Every puzzle finished: campaign levels done, dailies done, random wins. */
const OFFER_AFTER = 10;
function puzzlesFinished() {
    let n = saved.days.length + saved.randomWins;
    for (const mode of ['flood', 'merge'])
        n += saved.progress[mode].best.filter((b) => b > 0).length;
    return n;
}
/* For players who answered the privacy sheet before reminders existed, so
   never met the first-run question. Offered once per install, at whichever
   comes first: the first daily done
   (the reminder is about the daily, so that is when it means most), or ten
   puzzles finished anywhere (somebody who has stuck around but not found the
   daily yet). Called once the win card has closed and any ad has gone, so it
   is never on top of either — and never at launch. */
async function maybeOfferReminder(kind) {
    const daily = kind === 'daily';
    if (!daily && puzzlesFinished() < OFFER_AFTER)
        return false;
    if (!(await Reminders.shouldOffer()))
        return false;
    for (const id of ['overlay-win', 'overlay-settings', 'overlay-privacy', 'overlay-howto']) {
        if (!$(id).hidden)
            return false;
    }
    Reminders.markOffered();
    const lead = $('reminder-lead');
    lead.hidden = daily;
    lead.textContent = daily ? ''
        : puzzlesFinished() + ' puzzles solved, nice work! There is also a new Daily Puzzle every day.';
    $('reminder-time').textContent = hourLabel(saved.reminder.hour);
    openOverlay('overlay-reminder');
    $('reminder-yes').focus();
    Track.event('reminder_offer', { from: daily ? 'daily' : 'levels' });
    return true;
}
/* Everything waits for the native copy of the save first — the buttons
   included, so nothing can be tapped against a save about to be replaced. On
   the web restore() hands back the local copy at once; on a phone it is a
   few milliseconds, and never longer than RESTORE_TIMEOUT_MS. */
async function boot() {
    Object.assign(saved, parse(await restore()));
    /* One more launch, for the review prompt's "never in the first one". */
    saved.review = { ...saved.review, launches: saved.review.launches + 1 };
    save();
    Sound.on = saved.sound;
    Haptics.on = saved.buzz;
    /* The reminder keeps its choice in the save, under saved.reminder, and
       reads the streak from the same days the calendar does. */
    Reminders.use({
        read: () => saved.reminder,
        write: (r) => { saved.reminder = r; save(); paintReminder(); },
        solved: () => new Set(saved.days),
    });
    wire();
    /* Before the ad SDK can start: the store's answer (or the cached one,
       offline) is what decides whether it starts at all. */
    Purchases.onChange(() => paintPurchase());
    await Purchases.start();
    paintPurchase();
    /* A tapped reminder opens the daily calendar — unless a puzzle is being
       played, which is left alone rather than thrown away. */
    Reminders.onOpen(() => {
        if ($('screen-game').classList.contains('is-active'))
            return;
        for (const id of ['overlay-reminder', 'overlay-howto', 'overlay-settings'])
            closeOverlay(id);
        shownMonth = new Date();
        paintDailyScreen();
        show('screen-daily');
    });
    /* Launch and every return to the foreground: a new day may have started
       while the game sat in the background. */
    void Reminders.sync();
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible')
            return;
        void Reminders.sync();
        if (reminderFromSettings)
            void finishReminderFromSettings();
    });
    paintRandomScreen();
    paintHome();
    /* Carries the saved answers into analytics and the ad flags before
       anything else can ask for either. */
    applyConsent();
    /* Order matters, and it is the whole point of this pair.
  
       Ads.start() is what puts iOS's tracking prompt on screen. Starting it at
       boot raced the sheet below: both went up at once and the system prompt
       landed ON TOP of the question that was meant to explain it. So nothing
       starts until there is an answer — the sheet first, then Continue, then
       the system prompt, which is also the order Apple asks for a pre-prompt to
       come in. It is also why Ads.start() is the only thing that can start the
       ad SDK.
  
       A returning player has answered already, so for them this is the boot it
       always was. */
    if (askConsent())
        Ads.start();
}
void boot();
/* Android's hardware back button. Without a listener Capacitor leaves the
   Activity's default in place, which finishes it — so back quit the game from
   any screen, mid-puzzle included, with no warning and no way to say no. This
   makes it mean what it means everywhere else: close what is open, leave the
   board, go home, and only then close the app.
   
   Reached through the bridge rather than by importing @capacitor/app, for the
   same reason ads.ts and track.ts do it: nothing here is bundled. js/ is plain
   ES modules served off disk, and a bare specifier is not something a browser
   or a web view can resolve — the import would throw on the phone and the
   button would quietly go on quitting. The npm package still has to be
   installed, because that is what puts the native half in the app. */
(() => {
    const cap = window.Capacitor;
    if (!cap?.isNativePlatform?.() || !cap.registerPlugin)
        return;
    const App = cap.registerPlugin('App');
    App.addListener('backButton', () => { if (!goBack())
        void App.exitApp(); });
})();
