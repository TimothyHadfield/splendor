# splendor-puffer as our top 2-player Splendor computer: measure first

## FOR THE SITE VERSION: use 128 tries
**128 tries for each decision, with a clock that ends the whole turn's search at 1.8 s** and plays the best move so far.

| tries | score against our Hard, 800 games each (95%) | one decision, browser at a quarter of the processor |
|---|---|---|
| 64 | 77.3% (74.4 to 80.1) | 0.24 s |
| **128** | **81.3%** (78.5 to 84.0) | **0.47 s** |
| 256 | 83.1% (80.5 to 85.8) | 0.94 s |

- **Why not 64:** clearly weaker. On the same 400 deals 256 scored 5.9 points more than 64 (95% 2.5 to 9.2).
- **Why not 256:** not shown better than 128 (1.8 points, well inside the noise; different deals), at twice the time.
- **Longest move, reasoned, NOT measured:** most turns are one decision. A turn with 3 gems to give back is four, about 1.9 s
  slowed; slower looks (the 95% mark is 6.0 ms, not 3.7) or several gold choices would pass 2 s. Hence the clock.
  The site builder must measure the longest whole turn in the finished page. The clock itself was not in the games.
- Scores are measured; the times are measured time a look x tries. A real iPhone was not measured.
- 2 players, base game, 15 points only. Everything else keeps our Hard.
- This choice rule (longest move under 2 s at a quarter of the processor, fewest tries not clearly weaker) came from the
  lead after the games were started; the comparison of 64 with 256 was made for it after the result was read.

## NEXT STEP (2027-01-02)
**State:** **the counted run (53283808376, commit `342d710`) is finished and read once: search passes**, see "Result". Never
push to `puffer-run/counted` again. The measuring is finished; the site version is another builder's job.

1. The speed run (53286028583) is read, see "What the site would need".
2. The second counted run (53286321382, commit `3cf44c9`, seed 5219, 1.9 job-hours) is finished and read once. Both pass:
   256 tries 663 wins, 4 shared, 133 losses = 83.1% (bar range 80.1 to 86.2); 64 tries 616 wins, 4 shared, 180 losses =
   77.3% (bar range 73.9 to 80.6). Never push to `puffer-run/fast` again.
3. Nothing goes on the site or to main from this plan. A new level and its name are Tim's.

## What the site would need (2027-01-02, nothing built)
- **Only 2 players, base game.** The network knows nothing else. With 3 or 4 players, Cities, trading posts, strongholds,
  or another number of points to win, our Hard would have to keep playing.
- **Download (measured): 7.3 MB gzipped** = network 4.3 MB + the general library that runs it (onnxruntime-web 1.20.1, MIT)
  3.0 MB. Fetch it only when that level is picked, and not in everybody's offline list (`sw.js`). Smaller, not tried: our
  own small runner in place of the library (about 4.3 MB in all); half-precision numbers would halve the network again
  (reasoned), and would have to be shown to play the same.
- **Time a look of the network, one thread (measured, run 53286028583):**

| | ms a look | 64 tries | 128 tries | 256 tries | fits in 1 s |
|---|---|---|---|---|---|
| Chromium | 1.08 | 0.07 s | 0.14 s | 0.28 s | 923 |
| Chromium, processor slowed 4 times | 3.68 | 0.24 s | 0.47 s | 0.94 s | 271 |
| WebKit (Safari's engine) | 0.83 | 0.05 s | 0.11 s | 0.21 s | 1204 |

  The seconds are looks x time (reasoned). The rest of a try cost 0.02 ms in Python and C, so it hardly counts. A move with
  a gem return or a gold choice needs one search for each step. **A real iPhone was NOT measured.**
- The page gave the same best move as PyTorch on 200 of 200 positions in all three.
- **Still to write:** the search (now C) in JavaScript or as WebAssembly, the 337 input numbers, a Web Worker, the MIT notice.
- **Strength inside 1 second:** 128 tries take about half a second even slowed 4 times, so the 81.3% below already fits.
  The second counted run measures 256 (the most that fits slowed) and 64 (for a phone slower still).

**Bar for the second counted run (written before its first game; `tests/puffer-fast.json`):** seed 5219, 400 deals (800
games) for each number of tries, the same deals for both. A match passes when the lower end of its range (z = 2.24, two
matches) is above 50%. Played once, read once. The two and the 128-try run are not compared as a contest of their own.
Expected cost (reasoned): 4 jobs of 30 to 45 minutes.

## Result (counted run 53283808376, measured 2027-01-02, seed 4127, 0.9 job-hours)
splendor-puffer with 128 tries a move against our Hard, 800 games (400 deals): **648 wins, 4 shared, 148 losses = 81.3%**
(95% 78.5 to 84.0; bar range 78.1 to 84.4): **PASS**. Points 15.5 against 11.5. Time an action 422 ms (longest 1692) in
Python, against Hard's 71 ms: it used about 6 times Hard's time.

**Limits:** at most 4 jobs at once, 6 job-hours in total with the rehearsal, 38 unfinished jobs over all our repos.

## Tim's words (2027-01-02)
"if there's already near-perfect AI's on certain platforms for some of these games, can't we just use them for our cite?"

## What it is
- <https://github.com/Oswfrans/splendor-puffer>, pinned to commit `1a03a24a8ef6c0658b6d6c8acf843657cae17539` (2026-12-08).
  Base game, 2 players only. A network of about 1.15 million numbers (4.6 MB file) trained by playing itself, plus a
  search. Rules and search in C, network in Python (PyTorch).
- Claimed by its author: with 128 tries a move 88.7% of 128 games against plain tree search with 1024 tries; the net alone
  78.1%. Only its own bots were opponents.

## Licence (file read 2027-01-02)
`LICENSE`: MIT, "Copyright (c) 2026 Oswin Frans". The network file is in the same repo, and the README describes it as
included with it; no other terms seen. Using it means showing the MIT notice.

## Safety
Its code and network are downloaded and run only on GitHub Actions, with a read-only token, never on the laptop, never in
this repo. The network file is opened in PyTorch's data-only mode (its own loader does that). PufferLib itself is not
installed: one C header is taken from the published package (by checksum) and `tests/puffer-shim/` is our small stand-in.

## Rules, ours against theirs (source read)
| | Ours | splendor-puffer |
|---|---|---|
| Cards, nobles, tokens | 90 cards, 10 nobles, 4 of each colour, 5 gold | the bridge matches every card and noble by content |
| 3 different, or 2 alike from a pile of 4 or more | yes | same |
| Only 2 colours left | take both | **differs:** may also take just 1. Changed to ours by one line in the workflow |
| Reserve, face up or from a deck; gold if any; at most 3 | yes | same |
| More gold than needed in a payment | allowed | same, asked as extra steps |
| More than 10 tokens | return to exactly 10, any kind | same, one at a time |
| Nobles | one a turn, your choice if several | same |
| End | 15 points finishes the round; then points, then fewer cards, then shared | same |
| Very long games | stops at 600 turns | stops at 200 turns; real games take about 55 to 65 |

## No hidden cards
- Our engine hands it only `E.view(state, seat)`, the same as our own computers get. The view has no deck order and no
  identity for a rival's face-down reserve, only its level. The bridge fills those places with the lowest-numbered cards
  that could be there.
- Its own search also deals the unseen cards at random for each try (source read).
- `check` proves it: a second table holds the real hidden cards; the net must get exactly the same input from both, and
  the search must give the same answer.

## The games (`tests/puffer-arena.mjs`)
- Our side: Hard as on the site (`js/bots.js`, 600 tries a move). The site also stops Hard after 0.9 s; here it has no
  clock, so it can only be as strong or stronger.
- Every deal (cards, nobles, who starts) is played twice with the seats swapped. Ranges are counted over deals.
- Two matches against Hard: **net** (the network alone, one look a move) and **search** (128 tries, its author's setting).
- This is not an equal-time match; the time of both sides is reported.

## Bars (written before any game)
- **Small screen**, in the rehearsal: 40 deals (80 games) for each match, seed 900, never counted. **Stop rule:** if the 95%
  range of **search** reaches down to 50% or lower, our Hard is holding even: stop and report. Otherwise play the counted
  run. If only net fails this, the counted run has search alone.
- **Counted run:** a match passes when the lower end of its range is above 50%. With two matches the range is wider than
  95% (z = 2.24), so both together hold at 95%; the plain 95% range is reported beside it. Played once, read once.
- **Sizes and seed (final, set before any counted game; `tests/puffer-run.json`):** seed 4127, **search alone**, 400 deals
  (800 games), as planned before the screen. The wider range (z = 2.24) stays although one match is left: that is only
  stricter. Expected cost (reasoned): 4 jobs of about 20 to 25 minutes.

## Rehearsal (run 53282648461, measured 2027-01-02, one 9-minute job; not counted)
- **Bridge OK:** 24 whole games, 1551 positions with the same table, legal moves and input to the net; its move was legal
  on all 1527 where it was asked. All 6 planted mistakes caught. Only 1 choice between nobles came up.
- **No hidden cards used:** the hidden cards differed between the two tables in all 1551 positions; the net's input was
  the same every time and the search gave the same answer in 170 of 170.
- Hard against itself: exactly 50.0% (16 games).
- **Screen, 80 games each:** search 67 wins, 1 shared, 12 losses = 84.4% (95% 77.2 to 91.5); net alone 47 wins, 33 losses
  = 58.8% (95% 47.7 to 69.8). **Stop rule: search goes on. Net reaches below 50%, so it is not in the counted run.** That
  is "not shown stronger", not "shown even": 80 games are few.
- **Time an action** on a GitHub computer, in Python: search 568 ms (longest 1767), net 5 ms, our Hard 88 ms. So search
  used about 6 times Hard's time. Nothing is known yet about its speed in a web page or on an iPhone.
