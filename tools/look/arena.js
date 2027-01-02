// The match hall: whole games by the site's own engine. A player is player(view, seat, rng) -> action and gets the
// seat's view as fresh text, never the state. Each seat has its own random numbers, unrelated to the deal.
'use strict';
const E = require('../../js/engine.js'), B = require('../../js/bots.js'), Brain = require('../../js/brain.js');
const { mulberry } = require('../measure.js');

const site = (level, style) => (v, seat, rng) => { B.SEARCH.maxMs = 0; return B.decide(v, seat, level, rng, style); };
const hard = site('hard'), medium = site('medium');
// Hard with a shaky hand: one move in five it plays its second or third choice instead of its first
const shaky = (p) => (v, seat, rng) => {
  if (v.phase !== 'main' || rng() >= p) return hard(v, seat, rng);
  const r = Brain.search(v, seat, { sims: Math.round(1200 / v.n), W: Brain.W0 }, rng);
  const l = r.list.slice().sort((x, y) => y.n - x.n || y.win - x.win);
  return l[Math.min(l.length - 1, rng() < 0.5 ? 1 : 2)].action;
};

// one game; clock (optional) gets the milliseconds of each decision per seat
function game(players, seed, opts, clock) {
  const n = players.length;
  let s = E.setup(n, opts || {}, mulberry(seed * 7919 + 13), null);
  const rngs = players.map((p, i) => mulberry(Math.imul(seed + 1, 104729) ^ ((i + 1) * 15485863)));
  let guard = 0;
  while (!s.over) {
    const seat = s.turn, v = JSON.parse(JSON.stringify(E.view(s, seat))), t = performance.now();
    const a = players[seat](v, seat, rngs[seat]);
    if (clock) clock[seat].push(performance.now() - t);
    s = E.apply(s, seat, a);
    if (++guard > 3000) throw new Error('runaway game, seed ' + seed);
  }
  const w = s.result.winners;
  return { share: players.map((p, i) => (w.includes(i) ? 1 / w.length : 0)), points: s.players.map((p) => p.points), turns: s.turns };
}

// "the one" sits once in each seat among copies of the field, on the same deal: one block a seed
function block(one, field, n, seed, opts, clock) {
  let share = 0, margin = 0;
  for (let i = 0; i < n; i++) {
    const c = Array.from({ length: n }, () => []);
    const r = game(Array.from({ length: n }, (x, q) => (q === i ? one : field)), seed, opts, c);
    share += r.share[i] / n;
    margin += (r.points[i] - (r.points.reduce((x, y) => x + y, 0) - r.points[i]) / (n - 1)) / n;
    if (clock) c[i].forEach((ms) => { clock.n++; clock.ms += ms; if (ms > clock.max) clock.max = ms; });
  }
  return { seed, share, margin };
}
function stats(rows) {
  const m = rows.length, mean = (k) => rows.reduce((x, r) => x + r[k], 0) / m;
  const a = mean('share'), sd = Math.sqrt(rows.reduce((x, r) => x + (r.share - a) ** 2, 0) / Math.max(1, m - 1)), h = 1.96 * sd / Math.sqrt(m);
  return { seeds: m, win: a, lo: a - h, hi: a + h, margin: mean('margin') };
}

module.exports = { E, B, site, hard, medium, shaky, game, block, stats, mulberry };
