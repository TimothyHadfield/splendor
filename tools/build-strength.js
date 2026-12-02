// Measure the computers and card win rates; writes js/strength-data.js.
// node tools/build-strength.js [gamesPerPair] [--pairs hard:easy,hard:medium,medium:easy] [--keep-cards]
//   --pairs       measure only these pairs; the others keep their numbers from the current file
//   --keep-cards  skip the Hard-vs-Hard card statistics (first player, rounds, per-card win rates) and keep the
//                 current file's. Since 2026-12-01 Hard looks ahead (about 0.1 s a move here), so 2,000 Hard-vs-Hard
//                 games take hours; the duels at 100-200 games a pair take about 10 minutes per pair.
const fs = require('fs');
const path = require('path');
const E = require('../js/engine.js');
const B = require('../js/bots.js');
const { mulberry } = require('./measure.js');

const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf('--' + name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const flag = name => { const i = args.indexOf('--' + name); if (i < 0) return false; args.splice(i, 1); return true; };
const pairs = (opt('pairs') || 'hard:easy,hard:medium,medium:easy').split(',');
const keepCards = flag('keep-cards');
const N = Number(args[0]) || 1000;
if (B.SEARCH) B.SEARCH.maxMs = 0; // fixed work per move: repeatable
const file = path.join(__dirname, '../js/strength-data.js');
function current() { try { const self = {}; new Function('self', fs.readFileSync(file, 'utf8'))(self); return self.SpStrength || {}; } catch (e) { return {}; } }

function play(levels, seed, opts) {
  const rng = mulberry(seed);
  let s = E.setup(levels.length, opts || {}, rng, levels);
  while (!s.over) { const seat = s.turn; s = E.apply(s, seat, B.decide(E.view(s, seat), seat, levels[seat], rng)); }
  return s;
}
function duel(a, b, games, opts, seed0) {
  let wa = 0, rounds = 0;
  for (let g = 0; g < games; g++) {
    const flip = g % 2 === 1;
    const s = play(flip ? [b, a] : [a, b], seed0 + g * 7919, opts);
    const iA = flip ? 1 : 0;
    const w = s.result.winners;
    wa += w.length > 1 ? (w.includes(iA) ? 0.5 : 0) : (w[0] === iA ? 1 : 0);
    rounds += s.turns / 2;
  }
  return { pct: Math.round(1000 * wa / games) / 10, rounds: rounds / games };
}
const t0 = Date.now();
const duels = {}, cities = {};
for (const pr of pairs) {
  const [a, b] = pr.split(':');
  duels[pr] = duel(a, b, N, {}, 1).pct;
  cities[pr] = duel(a, b, Math.round(N / 2), { cities: true }, 5).pct;
  console.log(pr, duels[pr] + '%', 'cities', cities[pr] + '%', ((Date.now() - t0) / 1000).toFixed(0) + 's');
}
let cardPart;
if (keepCards) {
  const c = current();
  cardPart = { cardGames: c.cardGames, firstPlayer: c.firstPlayer, avgRounds: c.avgRounds, byCard: c.byCard, cardsMeasured: c.cardsMeasured || c.measured };
} else {
  // Hard vs Hard: first-player edge, game length, and how often the buyer of each card won
  const byCard = {};
  let firstWins = 0, rounds = 0;
  const H = N * 2;
  for (let g = 0; g < H; g++) {
    const s = play(['hard', 'hard'], 100000 + g * 31);
    const w = s.result.winners;
    if (w.length === 1 && w[0] === s.start) firstWins++;
    else if (w.length > 1) firstWins += 0.5;
    rounds += s.turns / 2;
    s.players.forEach((p, i) => p.cards.forEach(id => {
      const r = byCard[id] || (byCard[id] = [0, 0]);
      r[0]++; if (w.length === 1 && w[0] === i) r[1]++;
    }));
  }
  cardPart = { cardGames: H, firstPlayer: Math.round(1000 * firstWins / H) / 10, avgRounds: Math.round(10 * rounds / H) / 10, byCard, cardsMeasured: new Date().toISOString().slice(0, 10) };
}
// re-read just before writing so two runs on different pairs can't undo each other
const old = current();
const allDuels = Object.assign({}, old.duels || {}, duels), allCities = Object.assign({}, old.cities || {}, cities);
const gamesBy = Object.assign({}, old.gamesBy || {});
for (const pr of pairs) gamesBy[pr] = N;
const minGames = Math.min.apply(null, Object.keys(allDuels).map(k => gamesBy[k] || old.games || N));
const out = Object.assign({ games: minGames, gamesBy, duels: allDuels, cities: allCities }, cardPart, { measured: new Date().toISOString().slice(0, 10) });
fs.writeFileSync(file, '/* Measured by tools/build-strength.js — do not edit by hand. */\nself.SpStrength = ' + JSON.stringify(out) + ';\n');
console.log('first player', out.firstPlayer + '%', 'rounds', out.avgRounds, 'total', ((Date.now() - t0) / 1000).toFixed(0) + 's');
