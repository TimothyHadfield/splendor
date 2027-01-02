# splendor-puffer as our top 2-player Splendor computer: measure first

## NEXT STEP (2027-01-02)
**State:** **the counted run (53283808376, commit `342d710`) is finished and read once: search passes**, see "Result". Never
push to `puffer-run/counted` again. Next question: how strong is it with only as many tries as fit in about 1 second?

1. Speed run: a push to `puffer-run/speed` times the network in real pages, also with the processor slowed 4 times. No
   games. Read its `report`.
2. From that, set the numbers of tries in `tests/puffer-fast.json`, commit, push once to `puffer-run/fast`, read once.
3. Nothing goes on the site or to main from this plan. A new level and its name are Tim's.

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
