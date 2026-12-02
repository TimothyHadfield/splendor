// Arena: complete games between any two computers on the real engine, seeded and repeatable.
//
//   node tests/arena.mjs <A> <B> [--games 200] [--players 2] [--cities] [--module posts|forts] [--target 15]
//                               [--seed 1] [--part 1/2] [--out file.json] [--quiet]
//   node tests/arena.mjs --combine a.json b.json ...        (adds up runs made with --out)
//
// A and B are "<file>:<level>[@style]":
//   new:hard        js/bots.js, level hard (file "new" is the default, so plain "hard" works)
//   base:hard       tests/baseline-ai.js = the frozen computer of 2026-12-01 (never edited)
//   path/x.js:hard  any other copy of the bots file
// Fairness: every deal is played once per seat A can sit in (2 players: both seats; 3-4 players: A in each seat
// against B in all the others), with the same deal seed, so cards, nobles and who starts are the same for both.
// The computers get their own random stream (never the deal's), and only ever see Engine.view(state, seat).
// Score per game for A: 1 = sole win, 1/k = win shared by k, 0 = loss. Even play = 1 / players.
// Prints A's win rate with a 95% interval, average rounds to finish, points, and thinking time per move.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const E = require('../js/engine.js');

function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const args = process.argv.slice(2);
const flag = (name, def) => { const i = args.indexOf('--' + name); if (i < 0) return def; const v = args[i + 1]; args.splice(i, 2); return v; };
const bool = name => { const i = args.indexOf('--' + name); if (i < 0) return false; args.splice(i, 1); return true; };

function stats(r) {
  const n = r.n, mean = r.sum / n;
  const sd = n > 1 ? Math.sqrt(Math.max(0, (r.sumsq - n * mean * mean) / (n - 1))) : 0;
  const half = 1.96 * sd / Math.sqrt(n);
  return { mean, lo: Math.max(0, mean - half), hi: Math.min(1, mean + half) };
}
const pc = x => (100 * x).toFixed(1) + '%';
function report(r) {
  const st = stats(r);
  const even = 1 / r.players;
  console.log(`${r.a} vs ${r.b} · ${r.players} players${r.cities ? ' · Cities' : ''}${r.module ? ' · ' + r.module : ''}${r.target !== 15 ? ' · to ' + r.target : ''} · ${r.n} games (${r.deals} deals x ${r.players} seats)`);
  console.log(`  ${r.a} wins ${pc(st.mean)}  (95% interval ${pc(st.lo)} to ${pc(st.hi)}; even = ${pc(even)})  sole wins ${r.wins}, shared ${r.shared}, losses ${r.n - r.wins - r.shared}`);
  console.log(`  average rounds to finish ${(r.rounds / r.n).toFixed(1)}  ·  rounds when ${r.a} wins ${(r.wins ? r.roundsWon / r.wins : 0).toFixed(1)}  ·  average points: ${r.a} ${(r.ptsA / r.n).toFixed(1)}, ${r.b} ${(r.ptsB / r.nB).toFixed(1)}`);
  console.log(`  thinking per move: ${r.a} ${(r.msA / Math.max(1, r.movesA)).toFixed(2)} ms (longest ${r.maxA.toFixed(0)} ms), ${r.b} ${(r.msB / Math.max(1, r.movesB)).toFixed(2)} ms (longest ${r.maxB.toFixed(0)} ms)`);
  return st;
}

if (bool('combine')) {
  const runs = args.map(f => JSON.parse(fs.readFileSync(f, 'utf8')));
  const t = runs[0];
  for (const r of runs.slice(1)) {
    if (r.a !== t.a || r.b !== t.b || r.players !== t.players || r.cities !== t.cities || r.module !== t.module || r.target !== t.target) throw new Error('runs differ in setup');
    for (const k of ['n', 'deals', 'sum', 'sumsq', 'wins', 'shared', 'rounds', 'roundsWon', 'ptsA', 'ptsB', 'nB', 'msA', 'msB', 'movesA', 'movesB']) t[k] += r[k];
    t.maxA = Math.max(t.maxA, r.maxA); t.maxB = Math.max(t.maxB, r.maxB);
  }
  report(t);
  process.exit(0);
}

const games = Number(flag('games', 200));
const players = Math.max(2, Math.min(4, Number(flag('players', 2))));
const seed0 = Number(flag('seed', 1));
const target = Number(flag('target', 15));
const module_ = flag('module', null);
const part = flag('part', '1/1').split('/').map(Number);
const outFile = flag('out', null);
const cities = bool('cities');
const quiet = bool('quiet');
if (args.length !== 2) { console.log('usage: node tests/arena.mjs <A> <B> [--games N] [--players 2|3|4] [--cities] [--seed N] [--part i/k] [--out f.json]'); process.exit(2); }

function load(spec) {
  const i = spec.lastIndexOf(':');
  const file = i < 0 ? 'new' : spec.slice(0, i);
  const [level, style] = (i < 0 ? spec : spec.slice(i + 1)).split('@');
  const p = file === 'new' ? path.join(here, '../js/bots.js') : file === 'base' ? path.join(here, 'baseline-ai.js') : path.resolve(file);
  const bots = require(p);
  if (bots.SEARCH) { bots.SEARCH.maxMs = 0; if (process.env.SIMS) bots.SEARCH.sims = Number(process.env.SIMS); } // fixed work only: repeatable
  return { spec, bots, level, style: style || null };
}
const A = load(args[0]), B = load(args[1]);

function play(seatOfA, dealSeed) {
  let s = E.setup(players, { cities, module: module_ || undefined, target }, mulberry(dealSeed), null);
  const rngs = [];
  for (let i = 0; i < players; i++) rngs.push(mulberry((dealSeed * 31 + 7 + (i === seatOfA ? 1000003 : i * 101)) | 0));
  const time = { a: 0, b: 0, na: 0, nb: 0, maxa: 0, maxb: 0 };
  let guard = 0;
  while (!s.over) {
    const seat = s.turn, who = seat === seatOfA ? A : B;
    const v = E.view(s, seat);
    const t0 = performance.now();
    const act = who.bots.decide(v, seat, who.level, rngs[seat], who.style);
    const dt = performance.now() - t0;
    if (seat === seatOfA) { time.a += dt; time.na++; if (dt > time.maxa) time.maxa = dt; } else { time.b += dt; time.nb++; if (dt > time.maxb) time.maxb = dt; }
    s = E.apply(s, seat, act);
    if (++guard > 5000) throw new Error('runaway game, deal ' + dealSeed);
  }
  return { s, time };
}

const r = { a: A.spec, b: B.spec, players, cities, module: module_, target, n: 0, deals: 0, sum: 0, sumsq: 0, wins: 0, shared: 0, rounds: 0, roundsWon: 0,
  ptsA: 0, ptsB: 0, nB: 0, msA: 0, msB: 0, movesA: 0, movesB: 0, maxA: 0, maxB: 0 };
const deals = Math.ceil(games / players);
const t0 = Date.now();
for (let d = 0; d < deals; d++) {
  if (d % part[1] !== part[0] - 1) continue;
  r.deals++;
  const dealSeed = seed0 * 1000003 + d * 7919;
  for (let seatA = 0; seatA < players; seatA++) {
    const { s, time } = play(seatA, dealSeed);
    const w = s.result.winners;
    const x = w.includes(seatA) ? 1 / w.length : 0;
    r.n++; r.sum += x; r.sumsq += x * x;
    if (x === 1) { r.wins++; r.roundsWon += s.turns / players; } else if (x > 0) r.shared++;
    r.rounds += s.turns / players;
    s.players.forEach((p, i) => { if (i === seatA) r.ptsA += p.points; else { r.ptsB += p.points; r.nB++; } });
    r.msA += time.a; r.msB += time.b; r.movesA += time.na; r.movesB += time.nb;
    r.maxA = Math.max(r.maxA, time.maxa); r.maxB = Math.max(r.maxB, time.maxb);
  }
  if (!quiet && r.deals % 10 === 0) console.log(`  ... ${r.n} games, ${A.spec} ${pc(r.sum / r.n)}, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
report(r);
console.log(`  (${((Date.now() - t0) / 1000).toFixed(0)} s, seed ${seed0}${part[1] > 1 ? ', part ' + part.join('/') : ''})`);
if (outFile) fs.writeFileSync(outFile, JSON.stringify(r));
