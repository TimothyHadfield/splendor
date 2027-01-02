# Splendor Lab — project rules

Static site (GitHub Pages, repo `TimothyHadfield/splendor`, live https://timothyhadfield.github.io/splendor/).
Splendor (base game + the Cities of Splendor "Cities" variant) vs measured computers, turns-to-afford on every card,
card-efficiency tables, hint + study mode, and online rooms through the shared module in `../_online/`.
Read `progress.md` first.

- **No build step.** Plain UMD scripts in `js/` shared by the browser and the node tests. Bump `?v=N` on the
  script tags in `index.html` when a JS file changes after a deploy.
- **Engine contract:** `SpEngine.setup(n, {cities}, rng, names)`, `apply(state, seat, action)` returns a new state
  and throws on an illegal move, `view(state, seat)` hides deck order and other players' blind reserves.
  State is plain JSON. Bots decide from views only. `js/online-game.js` adapts this to the shared online
  module's `game` interface; keep it that way.
- **`js/online.js` is a copy** of `../_online/online.js`. Never edit it here; recopy when the shared one changes.
- **Card data** (`js/cards.js`) matches two independent lists card for card; see `docs/rules-check.md` before
  touching a number. Art is our own SVG (`js/art.js`), wording is our own. No publisher art or rulebook text.
- Tests: `node tests/engine.test.js` (~25 s) and `node tests/online.test.mjs`. `node tools/mutants.js` proves the
  tests catch 9 deliberately broken rules and 18 faults in `js/expert.js`. Everything at once, on GitHub: push to the
  branch `expert-check`.
- **Expert** (2 players, base game, 15 points, never online): `js/expert.js` (the page's side), `js/expert-worker.js` and the
  built program in `js/expert/` (never edited; `docs/puffer-plan.md`, "On the site"). `node --test tests/expert.test.mjs`,
  `node tests/expert-ui.mjs`, `node tests/expert-time.mjs`.
- Strength numbers: `node tools/build-strength.js 100 --pairs hard:medium --keep-cards` (one pair, ~20 min; Hard
  searches since 2026-12-01) rewrites its pair in `js/strength-data.js`. Rerun after any change to `js/bots.js` or
  `js/brain.js`; the level "?" note in `js/app.js` reads the numbers from that file.
- Computer strength: `node tests/arena.mjs hard base:hard [--players 3] [--cities]` vs the frozen old Hard
  (`tests/baseline-ai.js`, never edit it); method and results in `docs/ai-strength.md`. Fair play: `node tests/fair.test.js`.
- Tim's global rules apply: $0, no permission prompts, explicit `git add` paths, nothing inside `.claude` folders.
