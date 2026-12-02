# Splendor Lab — progress

## START HERE
Read order: this file → CLAUDE.md → docs/rules-check.md → docs/ideas.md → chat.md.
Last updated: 2026-12-01 (stronger Hard: look-ahead search `js/brain.js`, see docs/ai-strength.md; before that 2026-11-27 fit pass: bigger numbers on cards/nobles/counts, held cards bigger, `tests/fit-ui.mjs`; before that 2026-10-28 wave 3: Trading posts + Strongholds modules, computer speed, Rules videos; before that 2026-10-27 improvement pass vs the official app: ladder fix, points-to-win, Hard styles, Undo, Daily, 24 challenges, My stats, guided game + Rules, install/offline, table fill, richer art, key moments; before that 2026-10-21 visibility pass; before that 2026-10-20: first build + phase 2: online, rules check, ideas, QA, QA fixes, visual design pass; sound & effects; table look @ 4cb5682; edge pass — weird scenarios + 3 table-look gaps).
Live: https://timothyhadfield.github.io/splendor/ · Repo: https://github.com/TimothyHadfield/splendor

## Goal right now
Splendor (base + Cities variant) vs 1–3 computers or online friends, with turns-to-afford on every card, a card
efficiency table, hints and a Study screen. Built; waiting on Tim's feedback.

## Status
| Part | State |
|---|---|
| Engine: exact 90 cards, 10 nobles, 4/5/7 gems + 5 gold, reserve (max 3, gold), 10-gem limit, nobles, 15-point final round, tie-breaks | Done. 25 engine tests; 9/9 deliberately broken rules caught (`tools/mutants.js`). |
| Cities of Splendor "Cities" variant (3 of 7 double-sided tiles, no nobles) | Done, Settings switch on the setup screen. 4 tests. |
| **Hard looks ahead (2026-12-01)** | `js/brain.js`: from the seat's view only, each sensible move is played to the end 600 times (2p; 400 in 3p, 300 in 4p) in a fast copy of the rules, hidden cards dealt fresh each play-out, every seat following the old Hard planner; sequential halving; 0.9 s wall cap in the page. Base + Cities only (modules keep the planner); styles = the brain with that style's planner weights. Hints/Study still use the planner (`explain`). **vs the frozen old Hard** (`node tests/arena.mjs hard base:hard [--players N] [--cities]`): 2p 99.2% (120 games, 97.5-100), Cities 2p 100% (80), 3p 95.0% (60, even 33%), 4p 89.6% (48, even 25%), Cities 3p 93.8% (48); rounds to finish unchanged (28.1). vs Medium 98% / Easy 99% (100 games each + 50 Cities: 98 / 98). CPU per move here: median 141-172 ms, 90% 266-328 ms (`node tools/brain-time.js`). Fair: `node tests/fair.test.js` 6/6. Elo Hard 1600 -> 2050. |
| Computers Easy / Medium / Hard (before 12-01) | Done, measured (10-27), 1,000 two-player games per pair: Hard beats Easy 92.6%, Medium 67.6%; Medium beats Easy 78.8%. Cities: 92.8 / 79.5 / 69.4%. Every level reserves and takes 2 (`tests/ladder.test.js`); no level replays a game identically (60/60 identical replays before, 0/60 after; `tools/ladder.js`). |
| Improvement pass (10-27) | Points to win 10/15/18/21 (Settings, 15 default, computers play to it); Hard styles (balanced / mixed: noble hunter, big buyer, reserver; each ≥42% vs Hard, ≥58% vs Medium); Undo vs computers (unrated); Daily deal vs Hard (no Undo); 24 challenges with stars from Hard's own runs (`tools/challenges.js` -> `js/challenge-pars.js`); My stats + 11 awards (`_profile`); guided first game + Rules sheet (`_coach`, tabs wrap); install + offline (`_pwa` 1.2.0, `tools/pwa-check.mjs` 18/18, failed 10 on the old build); phone: spare height goes to your area + faint card spots; laptop: Race panel above the log; two original scenes per card level + richer nobles; big noble/city/final-round moments; Play again; your-turn line shows the last move. |
| Wave 3 (10-28): Cities of Splendor modules | Trading posts and Strongholds, Settings > "Cities of Splendor modules" (Off default, one at a time; Cities variant wins; Daily/challenges/guided game stay base; Play again + online rooms carry it). Engine `s.mod`, phases `gem` / `fort` / `conquer`, `s.pend` order gem → fort → refill → conquest. `tests/modules.test.js` 21 tests (18 failed on the old engine). Ladder per module, 200 games/pair: posts Hard>Med 71.5, Hard>Easy 89.0, Med>Easy 74.5; forts 68.0 / 95.5 / 87.5; base unchanged 71.7 / 94.0 / 76.3; base + Cities bot moves identical to before on 120 games. UI: posts tile beside nobles (tap = sheet), towers on cards, supply in your corner, tap to place / knock off / move, conquest Buy/Skip. Click-tested in WebKit (place, remove, free gem, posts sheet, conquest, settings → deal). Also: Computer speed (Slow/Normal/Fast), Rules tabs Posts / Strongholds / Videos (5 oEmbed-checked YouTube links). |
| Turns-to-afford badges, Hint ("what Hard would do and why") | Done. Turns-to-afford matches brute force on 300 cases. |
| Cards tab: 90 cards sorted by points per gem / cheapest / win rate; nobles; 14 cities; measured notes | Done. First player wins 44.7% of Hard-vs-Hard games; 28.2 rounds average. |
| Study tab: % matched Hard, points lost, points race, per-move table | Done. Online games now feed the points race too. |
| Online rooms (shared `_online` module, Firebase `th-board-games`, gameId `splendor`) | Done. 6 online tests + a two-browser Chromium room on real Firebase (3 seats incl. a computer, 60 taps, both reloads, blind reserve hidden, 0 errors). |
| QA fixes (10-20) | Held gems no longer overlap at 320/375/393 (any gem tappable when returning); 4-player chips 2×2 with names at ≤430 px; Deal visible at 320×568; corrupt/old saves are dropped instead of blanking (try/catch render + deep save check); JSON-array save fixed; Back closes a sheet first; hash nav; 4th colour tap explains; "Pick N more" count right; pass-the-phone cover between friends. Checked by `scratchpad/sp-fix.mjs` 36/36. |
| Visual design pass (10-20) | Laptop board = nobles column, market, bank column, centred (cards ~20% bigger); fixed a reserved card collapsing your gem panel (phone + laptop); card cost shade + header sheen; patterned card backs; turns badge inside the corner (✓ solid green, out of reach = small ring); gem/card picks ring instead of lifting; dark sort dropdown; Study dashes when no moves; results sheet only on Play. Before/after shots of 11 states x 2 widths in the manager scratchpad `design/splendor/`. |
| Sound & effects (10-20) | Shared `js/fx.js` (byte copy of `../_fx/fx.js`) + game-local `js/sfx.js` (pure: before/after view -> events, so local, computer and online moves all sound the same). Settings tab has a "Sound & effects" panel (8 rows, styled like the page's own switches). `node tests/fx.test.js` 13 tests (12 real games; failed before sfx.js existed). Headless Chromium e2e (`scratchpad/sp-fx-e2e.mjs`): full game through taps, Sound off = 0 played, Animations off = 0 flyers / 0 running animations, 0 console errors. |
| Table look (10-20, 4cb5682) | Play screen = dark wood table (`_table` kit copies `css/table.css`, `js/table.js`). Far edge: opponents as wooden name plates with card columns, chip stacks, hand backs. Middle: nobles row (above level 3 on laptop too), 3 rows with level-coloured deck stacks at the left, 6 chip-stack bank piles. Near edge: your colour card columns + chip stacks, reserved cards held as a fan. Cards ±1° off-square. Motion: dealt from the deck with a 3-D flip, bought/reserved cards fly to your columns/hand, chips glide. Flights redraw the card solid (fixed stray cost digits in WebKit; `flyshot.mjs` failed before, passes after). Laptop side panel = log only. Phone landscape = two columns. Shots: manager scratchpad `table/splendor/before|after|sizes`. |
| Edge pass (10-20) | 48 weird scenarios (list + before/after in the manager scratchpad `edge/splendor/scenarios.md`): 23 failed before, all pass now. Engine: an empty market spot can't be reserved (was a phantom card online), odd deck numbers give a message, names trimmed / never half an emoji / blank -> "Player N". App: two tabs of one game stay in step (storage event; computers only move in the visible tab), Back with a sheet on the first screen closes it instead of leaving the site, no flying cards over other tabs, one toast at a time, "Three nobles" wording, messages for empty-colour returns and a 4th reserve. Layout: hand fan inside your area at every size, bank clear of your hand on 768–800 px laptops, iPhone SE landscape, setup at 320×568. Look gaps fixed: your and opponents' bought cards are real overlapping cards in colour columns (newest in front, count on the front card); phone landscape puts opponents along the top; laptop opponents hold reserved cards as backs (tap the seat for the known ones). 10 new engine tests (failed first where it was a bug). |
| Visibility pass (10-21) | Card cost dots bigger in the art (numbers 13.5 -> 19 of 140), noble/city requirement numbers bigger (cities fit up to 5 squares). Phone: thinner bands, market cards 59x83 -> 64x89 (4p) / 68x95 (2p), cost digits 8 -> 12 px; opponents show gem colours on a 2nd line (2-3 opponents), card counts 11 px. SE portrait: bank is a column beside the cards (cards 38x52 -> 49x68). Phone landscape: market runs full height, opponents above the right column (cards 62x87 -> 69x96). Laptop: nobles column left of the cards (1280 cards 84x117 -> 103x143, 1440 108x150 -> 126x176); opponent columns 15 -> 22-30 px; 3 opponents hold cards on the name plate. Shots + measurements: manager scratchpad `vis/splendor/before|after`, check `vis/splendor/check.mjs` (160 fails before, 0 after, WebKit + Chromium). |
| Fit pass 2026-11-27 (Tim: "cards really small and the numbers are hard to see") | Done. `node tests/fit-ui.mjs [--shots dir]` (WebKit; 4p + 2p late games from `tests/fit-state.js`; 393x659, 320x568, 659x393, 1280x800, 1440x900): every number >= 12 px, no bare wood beside/under the market, gem counts uncovered, no scroll, 0 errors. 45 fails on the old build, 0 now. Before -> after at 393 4p: cost digits 11.9 -> 14.7 px, noble needs 9.2 -> 12.4, held-card costs 7.8 -> 12.9, bank counts 11.5 -> 13, your bonus counts 10.5 -> 12.5, opponents' counts 11/11/8.5 -> 12/12.5/12; 320: costs 9 -> 12.2 (cards 47x66 -> 51x71); 659x393 held cards 7.8 -> 12.2 and your chips no longer under the bonus counts. Round 2 (taller phones): 393x852 cards 71x99 -> 88x122, 390x844 71x99 -> 87x121, 430x932 79x110 -> 97x135 (empty band 73-146 px -> 0-5), nobles 46 -> 58; decks move to a row above the cards there (`.dtop`). |
| Screens at 393 px (WebKit + Chromium) and 1440 px | Done: every tab, a full game with a reload mid-game, Cities 3-player game; no console errors, no overflow, no page scroll. |

## Standing instructions (Tim's words)
- "add risk, clue, battleship, connect four, stratego, clue, checkers, pandemic, splendor, king of tokyo, 7 wonders, and evolution to the list of games."
- "build regular play online with a computer or other online players for all the games and their common varients that match exactly the play of the in-person game."
- "Really work on the webdesign of the games, aswell as art, fitting it with an iphone and computer"
- "make sure that everything works properlly without errors or whatnot... Make sure to get everything right like rules and artwork and specific numbers of cards"
- "add opptional sounds you can add to the games that reflect what's happening in the game accurately as well as win celebrations, and other fun annimations to go along with everything. Just make sure everything is customizable in the settings so the user can play as preffered." (2026-10-20)
- "could you also make sure that each of the games also have a look to them so that the game (either board or card layout) looks almost identical to how the board or card layout looks like in real life ... Make the decks look like actual decks. Make the board have the same design as it does in real life with the same layouts. It should look kind of like you're looking through a camera that is connected to a user's glasses that is playing in real life" (2026-10-20)
- "I've noticed the games often have good user interfaces but could be improved especially when a scenario happens that the game might've not really thought about or whatnot. Could you focus on making each game perfect especially in scenarios that the game doesn't expect or are a little weird." (2026-10-20)
- "for a lot of the games the cards or board layout is too small to easily see what's going on. Some games just need small design imporvements like filling the screen with the board view and fitting the cards and other things in the empty space ... Fix this so the view of what's happening and where everything is is very clear. Consider parts of the board that are dense in what's happening and if the user can reasonably see it." (2026-10-21)
- Common brief: $0, no copyrighted art or rulebook text, no page scroll on main screens, bottom tabs on phone, "?" explains why, choices in Settings.

## Traps
- 12-01 Hard = search: tests that only need legal moves set `Bots.SEARCH.sims` to 30 (`SIMS=600` for the real budget; engine test then takes ~30 min); `tests/ladder.test.js` uses 60 and takes ~40 min under load (`SIMS=20` for a quick look); `tests/fx.test.js` and `tests/fit-state.js` play their fixture games with `tests/baseline-ai.js` (the old Hard, never edited) so the fixtures don't change. Arena: at most 2 processes, use `--part i/2 --out f.json` then `--combine`. `tools/build-strength.js 100 --pairs hard:medium --keep-cards` (~20 min a pair); card stats/first player/rounds on the Cards tab are still from the old Hard (10-27). `tools/challenges.js` pars were NOT rerun (they'd use the new Hard; old pars kept).
- 11-27: art ?v=7, app ?v=17, pwa data-version 18. Tall phone portrait: `fitMarket()` picks decks-left or `.market.dtop` (decks in a row on top, `--dh` = half a card) by whichever gives the bigger card, then gives leftover height to your area from the market's height before any grow (`H0`), so it never feeds back. The fit test picks a free port (FIT_PORT to force one); `FIT_ONLY=p393,l659` limits sizes.
- **Kits re-copied 2026-10-28 (wave 3 sweep):** game-coach 1.2.0 (first-visit offer `place:'auto'` + `avoid: ['#deal']`) and game-pwa 1.4.0; pwa data-version 15. Copies stay byte-identical to `../_coach` / `../_pwa`.
- **online.js cache stamp (2026-10-27):** every import of `js/online.js` uses `?v=a3d0418b`, the `_online` content stamp. After a re-copy: put the new stamp from `node ../_online/tools/stamp.mjs` there, bump the importing file's `?v=` (and pwa.js `data-version`), then `node ../_online/tools/stamp.mjs --check .` must say OK.
- Kit copies (never edit here, `-text` in .gitattributes): `js/profile.js` + `css/profile.css` (`_profile`), `js/coach.js` + `css/coach.css` (`_coach`), `js/pwa.js` + `sw.js` (`_pwa` 1.2.0). Game-side glue: `js/spprofile.js`, `js/spcoach.js`, `js/challenges.js`. The coach rules tabs wrap via an override in index.html (`.coach-rules .coach-rules-nav`).
- Bump pwa.js `data-version` with the other `?v=` tags. `tests/pwa-check.json` drives `window.__sp` (test hook at the end of app.js).
- What counts in My stats: only whole games where every other seat is a computer; Hint/Undo = "with help" (unrated); quitting after your first move = a loss; guided game and challenges never count; no Undo in the Daily or a challenge.
- After changing bots.js: rerun `node tests/ladder.test.js`, `node tools/build-strength.js 1000` and `node tools/challenges.js` (pars), and update the ratings in `js/spprofile.js`.
- Phone portrait: `fitMarket()` adds class `grow` + `--mex` to `#game` (spare height to your area) only when the cards are width-limited.
- `js/online.js` is a COPY of `../_online/online.js`. Never edit it here. Same for `js/fx.js` (copy of `../_fx/fx.js`) and `js/table.js` / `css/table.css` (copies of `../_table/`). Working copies show CRLF (autocrlf); the committed blobs are byte-identical.
- The click handler treats `[data-new]` as "New game": newly dealt market cards are marked `data-dealt`, never `data-new`.
- Never clone a card's innerHTML for a flight (badges and digits ride along); `fly()` redraws it with `Art.card`.
- Play CSS: the phone-only media blocks (one/three opponents, landscape) sit at the END of the style block on purpose, after the base rules they override.
- fx.js's injected switch/seg styles beat the page's (same specificity, injected later): `#fx-panel` rules in index.html restyle them.
- python http.server sometimes refuses a file under Chrome load; the e2e script reloads once.
- Headless **WebKit on Windows is ~50x slower than Chromium** (no JIT): a full game through UI taps times out. Use
  Chromium with mobile emulation (393×659, touch) for long e2e runs; keep WebKit (phone-view) for screenshots.
  phone-view `click:` steps can time out under load; `--eval "document.querySelector(...).click()"` works.
- createLocal runs computers on a timer: tests must wait for `snap.myTurn` before acting.
- CSS class clashes found once: the SVG gem chip is `.gchip` (not `.chip`), log rows are `.mine` (not `.me`).
- `fitMarket()` sets `--ch` (card height) from the row height AND the width; without it cards overflow late-game. On the laptop the market column is `auto`, so fitMarket measures the room from `#game` minus side panel and bank (nobles are now a row above it).
- Card SVGs inside `.slot` are `position:absolute`: an SVG's intrinsic 300px width otherwise inflates the slot and squeezes the gem panel when you hold a reserved card.
- No build step: bump `?v=` in index.html when a JS file changes.
- Local test server used port 8473. python http.server drops connections under Playwright load; the edge pass used a tiny node static server (manager scratchpad `edge/splendor/serve.mjs`) on a random port. Other builders hold ports like 8593.
- Bought-card columns use CSS container units (`container-type: size` on `.ccol`, `cqw/cqh`): the offset between cards closes up so the front card's band always shows. Change `--cwmax` / the `.ccol` height per layout, not the formula.
- Sheets and confirm boxes push a history step (`markOverlay`); closing one by its button steps back (`dropOverlay` + `ui.skipPop`). Open new overlays through `sheet()` / `confirmBox()` so Back keeps working.
- `scheduleBot` doesn't run while the tab is hidden (visibilitychange resumes it); the `storage` listener adopts another tab's newer save.
- `tests/engine.test.js` now reports every failure and exits 1 (it used to stop at the first).
- Layout by size (10-21): phone portrait rules in the `max-width: 899px` block before the one-opponent block; SE portrait (`max-height: 620px`, portrait) puts the bank in a column; landscape puts status in the right column except `max-height: 360px` (SE landscape) where it spans again; laptop nobles are a column and `fitMarket()` subtracts their width. The old edge check `look-landscape` (opponents above the market) now fails on purpose.

## Event -> sound map (js/sfx.js; others' moves at 0.8 volume)
| Event | Sound | Effect |
|---|---|---|
| Take 3 / take 2 | `chip` per gem, 70 ms apart, rising pitch | each gem glides bank -> you / their chip |
| Reserve (table / blind deck) | `cardSlide` / `cardDeal`; `coin` if gold taken | card flies to you |
| Buy | `cardSlide`; `chips` if you paid gems | card flies to you, paid gems glide back to the bank |
| New card dealt into the gap | `cardFlip` | existing deal-in animation |
| Gems returned over 10 | `chips` | gems glide back to the bank |
| Points gained | - | score counts up, "+N" floats |
| Noble visit / city taken | `celebrate big` (ding + star sparkles) | holder's box pops |
| Final round starts (15 pts) | `alarm` | "Final round" label pulses |
| Turn comes back to you | `turn` | your area flashes blue |
| Illegal tap (not your turn, gold, empty colour, 4th gem) | `error` | tapped thing shakes |
| Deal / online game starts | `shuffle` | - |
| Game over | `celebrate win` (seat colours) / `lose` | own result per player online; hot-seat: any human winning = win |
| Any button | `tap` (fx.js auto) | - |

## Decisions
- Card list = bouk/splendimax + mcandocia/splendor_ai (agree exactly); filipmlynarski rejected (2 cards differ).
- "Take fewer than 3 colours" only when fewer than 3 colours are left (rulebook silent). See rules-check.md.
- Full tie (points and cards) = shared win. Cities tie among holders = fewest cards, then shared.
- First player random (rulebook: youngest).
- Hard does not reserve to grab gold (measured worse: 58% vs baseline in tuning).
- Strength is measured in 2-player games only.
- Table look: dark wood; empty piles/columns are bare wood (no ghost chips, no "0"); counts, turns badges, Hint and "?" kept as helpers.
- Study's points race also records online games (from snapshots); move-by-move review stays local-only.
- Pass-the-phone: a plain cover ("Pass the phone to X") before each friend's turn when 2+ humans share a device.
- Short screens (height ≤620) hide the 3 demo cards on setup so Deal stays above the tab bar.
- Edge pass: phone your-area 86 -> 100 px to fit real card columns; opponents' hands are card backs everywhere (known ones visible in the seat sheet); the count pill shows on a column from 2 cards.
- Computers don't move while the page is in the background; they continue when you return.
- 10-27: Medium = level-3-only reserving + small jitter (blocking made Hard vs Medium too close, 62%); Hard jitter 0.03; styles apply to Hard only; Elo ratings Easy 1200 / Medium 1430 / Hard 1600.
- 10-27: Undo built because the improvement brief ordered it (it was parked as "not in the real game"); it takes back your whole last move and the computers' replies.
- 10-28 modules: one at a time; the free-gem step and the stronghold step are required when possible; conquest is optional; all posts met are placed in one turn; computers get per-module weights (`MOD_W` in bots.js).
- 11-25 (Catan lessons): the end waits 4.5 s (2.5 s on Fast computers) on the table with the winner's seat glowing gold before the results sheet; the results sheet shows each player's still-held reserved cards face up (blind ones too; the engine view reveals them only once it's over). Already fine: random first player, no page scroll, 750 ms computer moves. Verified: full 3-player game vs Hard in headless WebKit at 393x659 and 1280x720, 0 errors.
- 11-27 fit pass: bigger digits in the art (card costs 24/140 in r14 circles, noble needs and points 27/100) rather than a new layout: at 393 the market is height-bound and every other band is needed, so the cards stay ~62x86 and the numbers grow. Held cards: `--hh` on `.me` sets their height; each covers the right 40% (50% in landscape) of the one before so the cost column shows.
- 10-27: challenge stars: 2 = Hard's 80th-percentile turns, 3 = Hard's best quarter and ≥2 turns quicker; a Hint caps at 1 star.

## NOT verified
- 12-01 Hard search: thinking time on a real iPhone (estimated 3x laptop CPU: ~0.4-0.5 s, capped 0.9 s); Hint/Study still describe the old planner's move ("what Hard would do" is now the planner's choice, not the search's); Cards-tab card win rates, first-player % and game length are from old-Hard games; challenge star pars from old Hard; 4p measured on 48 games only.
- Real iPhone (only Safari's engine at iPhone size). Sounds never heard by a person (headless only; Web Audio ran in Chromium).
- fx in an online room with two browsers (online sounds come from the same view diff, tested in node only).
- Table look: not seen on a real iPhone (WebKit headless only).
- Edge pass: online-only oddities (host leaving, AFK, Firestore offline, two people in one seat) not re-run on real Firebase; they live in the shared online.js. Two tabs both visible side by side could still race a computer move (only the hidden-tab case is guarded).
- Which two city sides share one physical tile: one data source only.
- Online room across two real devices (two headless browsers only).
- Visibility pass: SE (320 px) still below the 12 px floor (cost digits 9.3 px, gem piles 34x33 tap size); SE landscape still cramped (opponents' gem colours hidden there); 5-colour cities 7.6 px numbers on phones; your own bought-card bands stay small (counts on the front card carry the info). Not seen on a real iPhone.
- 10-27 pass: install to home screen and offline only in headless WebKit (pwa-check), not on a real iPhone; challenge pars from 80 Hard runs each (c15 only just passes at 20%); Daily streak across real days; reviewer's remaining asks (set-position puzzles, per-seat style choice, an Expert level, opponents' bonus counts on phones) not built.
- Modules (10-28): not played online on real Firebase (options pass-through tested by code reading + node only); moving a stronghold while you still have some in supply is engine-only (the UI places from supply; moving is offered once your supply is empty); turns badges still show on cards another player holds; no real iPhone.
- Fit pass (11-27): not on a real iPhone; market cards at 393x659 did not get bigger (62x86, height-bound), only their numbers (tall phones fixed in round 2); SE landscape (568x320) and cities/posts tile numbers not in the fit test.
- City tile numbers: match the rulebook's 3 printed examples + 3 data sets (lecodex, hexanome JSON, CSV); not checked against a physical tile.

## Rejected / parked
- ~~The Orient module~~ parked: needs 30 extra cards with special powers; Trading posts and Strongholds were built 10-28 (wave 3 brief).
- (Undo was parked as "not in the real game"; built 10-27 vs computers only, per the improvement brief.)
