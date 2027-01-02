# Plan: a stronger Splendor computer for 3 and 4 players, and 2 players with Cities (2027-01-02)

## Tim's words
- "virtually as good as you can reasonably get them, and being nearly impossible to have a winning record against in the long run, no matter the human"
- "you need to make sure the AI aren't cheating at all"
- "It seems like you're often testing things quite a lot" (so: small tests, only where the result changes what we do)

## WHERE IT STANDS (keep this current)
Branch `look-ahead`, worktree `C:/Users/timha/AppData/Local/Temp/claude/wt/splendor-more`. Nothing on main or live.

| Step | State |
|---|---|
| Plan, search, match hall, honesty tests | written |
| Tests and speed (run 53321072993, 0.15 job-hours) | done: all 10 tests pass. 2,000 / 2,800 / 3,600 made-up games a decision fit with 4 / 3 / 2 players (Cities), 6 to 7 times what Hard uses; about the same time in all four forms |
| dev (which form, not counted) | playing, branch `look-run/dev` |
| screen (counted) | not started |

Start a GitHub step: put its name in `.github/look-run.json`, commit, `git push origin look-ahead:refs/heads/look-run/<name>`. Sizes and seeds: `tools/look/job.js`. Limit: 6 jobs at once, **6 job-hours in total**.

## What is different from Carcassonne and 7 Wonders
**Today's Hard already is a look-ahead of that kind** (`js/brain.js`, 2026-12-01): made-up deals that fit what its seat sees, halving among the best moves, everybody on a quick planner to the end, 600 / 400 / 300 games a decision with 2 / 3 / 4 players. It beat the Hard before it 90 to 100%. So the easy gain those two games had is already in our Hard. What is left without training:
1. **More made-up games**: Hard runs on the page itself and must be quick; a worker may take 2 s.
2. **A better picture of the rest of the game**: Hard assumes that it will itself play like the quick planner from its next move on. The new one chooses its next moves too, by what worked so far in the made-up games (a tree), so it can plan "take these gems, then reserve, then buy".
3. Rivals imagined less predictable, or choosing for themselves.

## Method (`tools/look/search.js`)
The same halving at the first move and the same made-up deal for every move compared. After it, one of four forms:
`flat` (as Hard, only more games), `me` (tree for its own next moves), `all` (rivals choose by the tree too), `me` with shaky rivals (the planner's numbers moved by up to a quarter at random). Score of a made-up game: 90% winning, 10% points margin, as Hard.

## What it may know
| May use | May not use |
|---|---|
| The table, gems, cards bought, points, nobles or cities | The order of the decks, the next card turned up |
| Cards a rival reserved from the table (everybody saw them) | Which card a rival took face down; only its level |
| Its own reserved cards | The deal's seed, the rivals' random numbers |

- A player gets `E.view(state, seat)` as fresh text and nothing else. Every made-up game deals the unseen cards again, face-down ones included, each fitting deal equally likely.
- Tests (`node tests/look.test.js`): with the hidden cards swapped, question and answer must stay the same to the letter (80 positions where a rival holds a face-down card). Planted peeks (next card, deck order, a rival's face-down card) must be caught. Made-up deals must be possible ones.
- Fast rules: the ones of `js/brain.js`, compared with the site's engine on 6,000 positions, everything on the table.

## Steps and bars, fixed BEFORE any counted game
**Budget:** as many made-up games as fit in 2 s in a page held to a quarter of the processor, for nine decisions in ten (the page would have a clock for the rest).

**dev** (not counted, seeds 700000+, about 1.5 job-hours): the four forms, each at 4 players, 3 players and 2 players with Cities, 36 deals a table. Taken: the form with the best average of wins divided by the fair share, over the three tables, time counted. If no form is above the fair share by a fifth at any table: stop and report, no screen.

**screen** (counted, read once, seeds 800000+). One of it; its seat goes round; the interval is over deals.

| | Match | Players | Games | Bar |
|---|---|---|---|---|
| 1 | among Hards | 4 | 400 | **lower 95% bound above 37.5%** (1.5 x 25) |
| 2 | among Hards | 3 | 300 | **above 50%** (1.5 x 33.3) |
| 3 | against Hard, Cities | 2 | 300 | **above 60%** |
| 4-6 | the same three against shaky Hards (one move in five is their second or third choice) | 4, 3, 2 | as above | same bars |
| 7-8 | among Medium, and Hard in the same seats on the same deals | 4 | 200 each | not worse than Hard: the difference's lower bound above -5 points |
| 9 | wrong model: it imagines rivals that hunt nobles and never block, against Hards | 4 | 400 | above 31% (1.25 x 25) |

A table opens only if its own rows pass. A missed bar is a result: no second seeds, no second form. Each job stops at its time limit whatever the scores are.

**Stop rules:** any honesty, rules or legality test fails: nothing counts. 6 job-hours used: stop.
After the screen: report; an auditor looks before any page work.

## What could mislead us
- Shaky Hard and Medium come from the same planner family. No person's games were used.
- GitHub's and a laptop's speed, not an iPhone's.
