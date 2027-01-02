/* The measured player's moves on a fixed set of positions: the answer sheet for tests/expert.test.mjs and expert-ui.mjs,
   and a first comparison with our built program. Runs on GitHub, in expert-build.yml.
     node tests/expert-positions.mjs <splendor-puffer folder> <built folder> <looks.json> <out.json>
   "Measured player" = choose() of tests/puffer-bridge.mjs, as in the counted games: its Python, its C, 128 tries.
   Positions: whole games with odd moves, normal moves (Medium) and its own moves. */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { E, NOBLES, start, choose } from './puffer-bridge.mjs';
import { X, program, bare } from './expert-program.mjs';
const require = createRequire(import.meta.url), here = path.dirname(fileURLToPath(import.meta.url)), Bots = require('../js/bots.js');
const [, , root, dir, looks, out] = process.argv;
const rng = a => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

{ // the network alone
  const e = await bare(dir), list = JSON.parse(readFileSync(looks, 'utf8')), top = a => a.indexOf(Math.max(...a));
  let p = 0, v = 0, same = 0, ms = 0;
  for (const l of list) {
    new Float32Array(e.memory.buffer, e.obs_ptr(), 337).set(l.o);
    const t0 = performance.now(), value = e.look(); ms += performance.now() - t0;
    const mine = Array.from(new Float32Array(e.memory.buffer, e.p_ptr(), 76));
    v = Math.max(v, Math.abs(value - l.v)); mine.forEach((x, i) => { p = Math.max(p, Math.abs(x - l.p[i])); });
    if (top(mine) === top(l.p)) same++;
  }
  console.log(`network alone: ${same} of ${list.length} same best move; largest difference ${p.toExponential(1)} in a chance, ${v.toExponential(1)} in the value; ${(ms / list.length).toFixed(2)} ms a look`);
  if (p > 1e-3 || v > 1e-3) throw new Error('the network is not the same');
}

const px = await start(process.env.PYTHON || 'python', path.join(here, 'puffer-server.py'), root), ours = program(dir), rows = [];
const act = (s, r) => {
  if (s.phase === 'discard') { const g = [0, 0, 0, 0, 0, 0], h = s.players[s.turn].gems.slice(); while (E.tokens({ gems: h }) > 10) { const c = Math.floor(r() * 6); if (h[c]) { h[c]--; g[c]++; } } return { t: 'discard', g }; }
  const l = E.legal(s, s.turn); return l[Math.floor(r() * l.length)];
};
let made = 0, same = 0, slow = [0, 0], i = 0;
async function note(v, slots, seed) {
  const t0 = performance.now(), a = await choose(px, v, slots, 128, seed), t1 = performance.now();
  const b = await ours.choose(v, slots, { tries: 128, ms: 1e9, seed: [Math.floor(seed / 2 ** 32), seed % 2 ** 32] }); slow[0] += t1 - t0; slow[1] += performance.now() - t1;
  const w = Object.assign({}, v); delete w.log; delete w.last; delete w.result;
  rows.push({ v: w, slots, seed, a });
  if (JSON.stringify(a) === JSON.stringify(b)) same++; else console.log('differs', JSON.stringify(a), JSON.stringify(b), 'turn', v.turns, v.phase);
  return a;
}
for (let g = 0; g < 9; g++) {
  const r = rng(7300 + g); let s = E.setup(2, {}, r, null); const slots = s.nobles.slice();
  while (!s.over && s.turns < 190) {
    const v = E.view(s, s.turn), special = s.phase !== 'main' || v.players[1 - v.turn].reserved.some(x => x.blind) || v.players[v.turn].gems[5] > 1;
    let a = null;
    if (i++ % (special ? 3 : 4) === 0 && rows.length < 190) {
      a = await note(v, slots, 1000003 * (i + 1) + (g << 20));
      if (s.phase === 'main' && s.turns > 20 && s.nobles.length > 1 && made++ % 6 === 0) { // choosing between two nobles is rare: a made position
        const q = JSON.parse(JSON.stringify(v)), two = q.nobles.slice(0, 2), p = q.players[q.turn];
        p.bonus = p.bonus.map((n, c) => Math.max(n, ...two.map(t => NOBLES[t].req[c]))); q.phase = 'noble'; q.nobleChoice = two;
        await note(q, slots, 77 + i);
      }
    }
    if (g % 3 === 0) a = act(s, r); else if (g % 3 === 1 || !a) a = s.phase === 'main' && r() < 0.15 ? act(s, r) : Bots.decide(v, s.turn, 'medium', r);
    s = E.apply(s, s.turn, a);
  }
}
px.stop();
writeFileSync(out, '[\n' + rows.map(r => JSON.stringify(r)).join(',\n') + '\n]\n');
const n = f => rows.filter(f).length;
console.log(`${rows.length} positions: ${n(r => r.v.phase === 'discard')} gem returns, ${n(r => r.v.phase === 'noble')} noble choices, ${n(r => r.a.t === 'buy')} buys, ${n(r => r.v.players[1 - r.v.turn].reserved.some(x => x.blind))} with a hidden reserve`);
console.log(`our program chose the same move in ${same} of ${rows.length}; an action takes ${(slow[1] / rows.length).toFixed(0)} ms, the measured player ${(slow[0] / rows.length).toFixed(0)} ms`);
