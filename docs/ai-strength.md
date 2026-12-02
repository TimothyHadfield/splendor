# Computer strength (Hard) — how it works, how strong, what next

Tim, 2026-12-01: "could you also deploy a bunch of agents to work on making the computers a lot better at the board
and card games? I eventually want to make them all basically perfect, but let's just start with very very good for now".

## 1. What "perfect" means here, and is it reachable on a phone
Splendor is a 2-4 player game with hidden information (deck order, rivals' blind reserves) and chance (which card is
dealt next). "Perfect" = the move that maximises your chance of winning, averaged over everything you can't see,
against best-replying opponents. It is **not solved** and nothing close to exact is computable: the state space is
astronomically large (90 cards, 4 seats, gem piles), the branching factor is 30-60 moves a turn, and with 3-4
players there isn't even a single "correct" answer (it depends on how the rivals play). No published program claims
perfect play. The strongest published approaches are search-based (Monte Carlo tree search with determinization)
and, more recently, MCTS guided by a trained neural network (AlphaZero style). On a phone in a browser, the
practical ceiling is "search as deep as about a second allows, with a strong play-out policy"; a trained network
(< 1 MB) is the next real step toward perfect.

## 2. Method chosen (and why)
`js/brain.js`: **flat Monte Carlo search with determinization and sequential halving.**
- From the seat's VIEW only (`Engine.view`), it builds a small fast copy of the rules in one `Int16Array`.
- Every unseen card (deck or a rival's blind reserve) is equally likely to be anywhere it could be; each play-out
  deals the hidden cards fresh (determinization). The same hidden deal is used for every candidate move in
  play-out j (common random numbers), so comparisons between moves are fair and low-noise.
- Candidate moves: all buys, the planner's 6 best gem takes, reserving our 2 best unaffordable targets, reserving the
  2 cards rivals most want next, and the old planner's own move. Over-10 discards: every legal return set.
- Each candidate is played to the end of the game by every seat following the old Hard planner (fast, tuned,
  bonus/noble/blocking aware). Score = win share (90%) + point margin (10%, a tie-breaker that steadies the
  estimate). Sequential halving drops the weaker half each round, so play-outs go to the close calls.
- Budget: 600 play-outs a decision in 2-player games, 400 in 3, 300 in 4 (fixed work, repeatable), with a 0.9 s
  wall-clock safety cap in the page.
- Why this and not full MCTS / a network: the old planner is already a decent policy, so play-outs with it are
  far more informative than random ones; flat search over a pruned move list gets most of the gain of a tree at
  phone speed, and it needs no training data or download. Modules (Trading posts, Strongholds) keep the planner.

## 3. Sources
- Bravi, Perez-Liebana, Lucas, Liu — "Rinascimento: Optimising Statistical Forward Planning Agents for Playing
  Splendor" (2019): MCTS and RHEA agents on a Splendor forward model; tuning the agent's parameters makes or breaks
  it. https://arxiv.org/abs/1904.01883
- Bravi et al. — "Rinascimento: using event-value functions for playing Splendor" (2020): heuristic play-out
  values beat plain win/loss signals. https://arxiv.org/abs/2006.05894
- TU Wien diploma thesis (2026): Transformer state encoder + MCTS with policy/value network, root determinization
  for hidden information, MaxN backups for 3-4 players. https://repositum.tuwien.at/handle/20.500.12708/231274
- Trace Studio Splendor write-up: self-play PPO agent, 72% vs a heuristic baseline in 2-player games.
  https://trace-studio.github.io/games/splendor
- alpha-zero-general fork with Splendor (2-4 players, MCTS + network; no strength numbers published).
  https://github.com/kuboyoo/alpha-zero-general
- "Dynamic Resource Allocation for Ensemble Determinization MCTS": Splendor's hidden information is mostly the
  deck order, so determinization loses little. https://arxiv.org/abs/2607.13007

## 4. Measured results (2026-12-01, `tests/arena.mjs`, new Hard vs the frozen Hard of 12-01 `tests/baseline-ai.js`)
Arena check first: old vs old, 400 two-player games = 49.8% (44.8-54.7), so the arena is even.

| Game | Games | New Hard wins | 95% interval | Even would be | Avg rounds | Points new / old |
|---|---|---|---|---|---|---|
| Base, 2 players | 120 | **99.2%** | 97.5-100 | 50% | 28.1 | 17.0 / 7.4 |
| Cities, 2 players | 80 | **100%** | 100-100 | 50% | 29.2 | 15.6 / 7.4 |
| Base, 3 players (1 new vs 2 old) | 60 | **95.0%** | 89.4-100 | 33.3% | 26.7 | 16.6 / 9.3 |
| Base, 4 players (1 new vs 3 old) | 48 | **89.6%** | 80.8-98.3 | 25% | 25.6 | 16.4 / 10.3 |
| Cities, 3 players | 48 | **93.8%** | 86.8-100 | 33.3% | 28.4 | 15.6 / 10.4 |

Average rounds to finish barely moves (old vs old 28.1): the new Hard reaches 15+ at the same pace but the old one
gets about half as many points by then (the new one buys the cards the other needs and keeps gems scarce).

Thinking time (CPU time of one decision on this laptop, `node tools/brain-time.js`, laptop at 100% load from other
jobs): median 141 ms (2p), 141 ms (3p), 157 ms (4p), 172 ms (Cities 2p); 90th percentile 266-328 ms; the very first
decision of a run ~0.8 s (JIT warm-up). iPhone ~3x slower: ~0.4-0.5 s typical, the 0.9 s cap stops the rare long one.

Fair play: `node tests/fair.test.js` — 30 positions (base 2/3/4p, Cities 2/3p) where a rival holds a blind reserve;
reshuffling the decks and swapping the blind reserves never changes Hard's move; a deliberately peeking computer
is caught by the same check. Hard only ever receives `Engine.view(state, seat)`.

## 5. Next step toward perfect
1. **A small value/policy network** (AlphaZero style, trained offline by self-play of this brain, < 1 MB, run with
   plain JS matrix maths) to replace the planner in play-outs and to cut play-outs short with a value estimate.
   That is the route the strongest published Splendor agents take.
2. **Tree search instead of flat search** (information-set MCTS) so the opponents' replies are searched, not just
   simulated by a fixed planner — matters most in 3-4 player games, where the gain was smallest (89.6% in 4p).
3. **Run it in a Web Worker** with ~2-3 s per move: more play-outs without freezing the page.
4. **Opponent modelling:** play-outs assume every rival plays like the old Hard; modelling Easy/Medium/humans
   better would sharpen choices against weaker players.
5. Bring the brain to the Trading posts / Strongholds modules (they still use the planner).
