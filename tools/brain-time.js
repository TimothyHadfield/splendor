// Thinking time of the Hard computer's look-ahead, per decision (CPU time of this process, not wall clock, so a busy
// machine doesn't inflate it). node tools/brain-time.js [games 6] [players 2] [--cities]
// Prints median / 90th percentile / longest, split by phase, and the slowest decisions with their candidate counts.
const E = require('../js/engine.js');
const Brain = require('../js/brain.js');
const B = require('../js/bots.js');
const args = process.argv.slice(2);
const games = Number(args[0] || 6), n = Number(args[1] || 2), cities = args.includes('--cities');
function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const opts = { sims: Math.round(B.SEARCH.sims * 2 / n), maxMs: 0, W: Brain.W0 }; // same budget as decide()
const rows = [];
for (let g = 0; g < games; g++) {
  const rng = mulberry(g * 7919 + 13);
  let s = E.setup(n, { cities }, rng, null);
  while (!s.over) {
    const seat = s.turn, v = E.view(s, seat);
    const c0 = process.cpuUsage();
    const r = Brain.search(v, seat, opts, rng);
    const c = process.cpuUsage(c0);
    if (r) rows.push({ ms: (c.user + c.system) / 1000, phase: v.phase, cands: r.list.length, sims: r.sims });
    s = E.apply(s, seat, r ? r.action : B.decide(v, seat, 'hard', rng));
  }
}
const q = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
for (const ph of ['main', 'discard']) {
  const a = rows.filter(r => r.phase === ph).map(r => r.ms).sort((x, y) => x - y);
  if (a.length) console.log(`${ph}: ${a.length} decisions, median ${q(a, 0.5).toFixed(0)} ms, 90% ${q(a, 0.9).toFixed(0)} ms, longest ${a[a.length - 1].toFixed(0)} ms`);
}
rows.sort((x, y) => y.ms - x.ms);
console.log('slowest:', rows.slice(0, 5).map(r => `${r.ms.toFixed(0)}ms ${r.phase} ${r.cands} cands ${r.sims} sims`).join(' | '));
