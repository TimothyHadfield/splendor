// How much room is there above today's Hard? Milliseconds a play-out and a decision, this machine.
//   node tools/look/speed.js [positions]
'use strict';
const E = require('../../js/engine.js'), B = require('../../js/bots.js'), Brain = require('../../js/brain.js');
const { mulberry } = require('../measure.js');
const want = Number(process.argv[2]) || 40;
B.SEARCH.maxMs = 0;
for (const [n, cities] of [[2, true], [3, false], [4, false], [3, true], [4, true]]) {
  const sims = Math.round(1200 / n), t = [];
  let plays = 0, cands = 0, turns = 0, games = 0;
  for (let g = 0; t.length < want; g++) {
    const rng = mulberry(900 + g);
    let s = E.setup(n, { cities }, rng, null);
    while (!s.over) {
      const v = E.view(s, s.turn);
      if (v.phase === 'main' && rng() < 0.2 && t.length < want) {
        const t0 = performance.now(), r = Brain.search(v, s.turn, { sims }, rng);
        t.push(performance.now() - t0); plays += r.sims; cands += r.list.length;
      }
      s = E.apply(s, s.turn, B.decide(v, s.turn, 'medium', rng));
    }
    turns += s.turns; games++;
  }
  t.sort((a, b) => a - b);
  const all = t.reduce((a, b) => a + b, 0);
  console.log(`${n}p${cities ? ' cities' : ''}: Hard ${(all / t.length).toFixed(0)} ms a decision (longest ${t[t.length - 1].toFixed(0)}), ${(all / plays * 1000).toFixed(0)} us a play-out, ${(cands / t.length).toFixed(1)} moves looked at, ${(turns / games).toFixed(0)} turns a game`);
}
