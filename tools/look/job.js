// What each GitHub step runs, all sizes and seeds in one place (docs/look-ahead-plan.md).
//   node tools/look/job.js plan          the jobs of the step named in .github/look-run.json (for the workflow)
//   node tools/look/job.js run <part>    one job: 4 processes, results in out/
//   node tools/look/job.js merge <dir>   joins all results and prints the table
//   SMALL=1 RUN_STEP=dev PROCS=1 node tools/look/job.js run 0    a tiny rehearsal on other seeds
'use strict';
const fs = require('fs'), path = require('path'), { fork } = require('child_process');
const A = require('./arena.js'), S = require('./search.js'), W0 = require('../../js/brain.js').W0;
const PROCS = +process.env.PROCS || 4, SMALL = !!process.env.SMALL;
const look = (o) => S.make(o), jit = (x, w) => Object.assign({}, W0, w || {}, { jit: x });

// A match: [name, the one, the field, players, seeds, game options]. Every seed is n games: "the one" sits once in each
// seat among copies of the field, on the same deal. A fair share is 1/n.
const C = { cities: true };
const tables = (name, p, field, k) => [[name, p, field, 4, k], [name, p, field, 3, k], [name + ', Cities', p, field, 2, k, C]];
const STEPS = {
  speed: { parts: 0 },
  // which form? not counted
  dev: { parts: 4, seed: 700000, minutes: 25, matches: [
    ...tables('as Hard, more games (flat)', look({ sims: 2400, deep: 'flat' }), A.hard, 48),
    ...tables('its own next moves (me)', look({ sims: 2400, deep: 'me' }), A.hard, 48),
    ...tables('rivals choose too (all)', look({ sims: 2400, deep: 'all' }), A.hard, 48),
    ...tables('me, shaky rivals', look({ sims: 2400, deep: 'me', oppW: jit(0.5) }), A.hard, 48),
  ] },
};
const step = () => process.env.RUN_STEP || JSON.parse(fs.readFileSync(path.join(__dirname, '../../.github/look-run.json'), 'utf8')).step;
const label = (m) => `${m[0]} (${m[3]} players)`;

// one process: its share of the seeds; it stops at the time limit, whatever the scores are
function child(name, slot, slots) {
  const o = STEPS[name], t0 = Date.now(), rows = {}, clock = {};
  const M = o.matches.map((m) => (SMALL ? [...m.slice(0, 4), slots, m[5]] : m));
  for (const m of M) { rows[label(m)] = []; clock[label(m)] = { ms: 0, n: 0, max: 0 }; }
  for (let i = slot; i < Math.max(...M.map((m) => m[4])); i += slots) for (const m of M) {
    if (i >= m[4] || Date.now() - t0 > o.minutes * 60000) continue;
    rows[label(m)].push(A.block(m[1], m[2], m[3], (SMALL ? 50000000 : 0) + o.seed + i, m[5], clock[label(m)]));
  }
  fs.mkdirSync('out', { recursive: true });
  fs.writeFileSync(`out/${name}-${slot}.json`, JSON.stringify({ rows, clock, want: M.map((m) => [label(m), m[3], m[4]]), minutes: (Date.now() - t0) / 60000 }));
}
function merge(dir) {
  const all = {}; let want = [], min = 0, files = 0;
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const f = path.join(d, e.name);
    if (e.isDirectory()) return walk(f);
    if (!/-\d+\.json$/.test(e.name)) return;
    const j = JSON.parse(fs.readFileSync(f, 'utf8')); want = j.want; min += j.minutes; files++;
    for (const k in j.rows) { const x = all[k] = all[k] || { rows: [], ms: 0, n: 0, max: 0 }; x.rows.push(...j.rows[k]); x.ms += j.clock[k].ms; x.n += j.clock[k].n; x.max = Math.max(x.max, j.clock[k].max); }
  });
  walk(dir);
  const pc = (x) => (100 * x).toFixed(1);
  console.log('| match | games (wanted) | wins % (fair) | 95% | points over the others | ms a decision (slowest) |\n|---|---|---|---|---|---|');
  for (const [k, n, seeds] of want) {
    const x = all[k]; if (!x.rows.length) { console.log(`| ${k} | 0 |`); continue; }
    const s = A.stats(x.rows);
    console.log(`| ${k} | ${s.seeds * n} (${seeds * n}) | **${pc(s.win)}** (${pc(1 / n)}) | ${pc(s.lo)} to ${pc(s.hi)} | ${s.margin.toFixed(1)} | ${(x.ms / x.n).toFixed(0)} (${x.max.toFixed(0)}) |`);
  }
  for (const [a, b] of STEPS[step()].pairs || []) {
    const B = new Map(all[b].rows.map((r) => [r.seed, r.share])), d = all[a].rows.filter((r) => B.has(r.seed)).map((r) => ({ share: r.share - B.get(r.seed), margin: 0 })), s = A.stats(d);
    console.log(`\nsame seeds, ${a} minus ${b}: **${pc(s.win)}** points of wins, 95% ${pc(s.lo)} to ${pc(s.hi)} (${s.seeds} seeds)`);
  }
  console.log(`\n${files} processes, ${(min / 60 / 4).toFixed(2)} job-hours`);
}
module.exports = { STEPS, label };
if (require.main === module) {
  const [, , what, a, b, c] = process.argv;
  if (what === 'plan') { const s = step(); if (!STEPS[s]) throw new Error('unknown step ' + s); console.log('parts=' + JSON.stringify(Array.from({ length: STEPS[s].parts }, (x, i) => i))); console.log('step=' + s); }
  else if (what === 'run') { const s = step(), n = SMALL ? PROCS : STEPS[s].parts * PROCS; for (let j = 0; j < PROCS; j++) fork(__filename, ['child', s, +a * PROCS + j, n]).on('exit', (x) => { if (x) { process.exitCode = 1; console.log('a process failed'); } }); }
  else if (what === 'child') child(a, +b, +c);
  else if (what === 'merge') merge(a);
}
