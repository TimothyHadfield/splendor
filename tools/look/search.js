/* A deeper look-ahead than today's Hard, built on the same fast rules (js/brain.js, `core`).
   Hard plays each of its moves on to the end with everybody, itself included, on the quick planner. This one also
   chooses its own NEXT moves by what worked in the made-up games so far (a tree), and can do the same for the rivals.

   make(opts) -> player(view, seat, rng) -> action. It gets a seat's view and nothing else.
     sims    made-up games a decision             deep   'flat' (as Hard) | 'me' (its own next moves) | 'all' (rivals too)
     c       how curious the tree is              maxMs  clock, 0 = none (fixed work)
     W       planner numbers of its own seat      oppW   the rivals' planner numbers as it imagines them
     takes, resMine, resDeny, resDeck             which moves it looks at, as in js/brain.js
     margin  share of the score that is the points margin, the rest is winning */
'use strict';
const Brain = require('../../js/brain.js'), Bots = require('../../js/bots.js');
const K = Brain.core, { P0, PS, PT, NRES, BANK, TURN, OVER, NP, TAKE, RESERVE } = K;

// what fits in 2 s at a quarter of the processor for nine decisions in ten (run 53321072993); Hard has 600 / 400 / 300
const FIT = { 2: 3600, 3: 2800, 4: 2000 };
const DEF = { sims: FIT, deep: 'me', c: 0.5, wide: 1.5, grow: 0.4, takes: 8, resMine: 3, resDeny: 2, resDeck: 1, margin: 0.1,
  innerTakes: 4, innerRes: 2, W: Brain.W0, oppW: null, maxMs: 0 };

// moves worth a look deeper in the tree, best first by the planner. Cheap: one plan, no look at what rivals want.
const LIST = new Int16Array(64), BUY = [], TK = [], RS = [];
function moves(a, seat, W, o) {
  const pb = P0 + seat * PS, first = K.choose(a, seat, W);
  K.plan(a, seat, W);
  const nC = K.nC();
  let n = 0;
  LIST[n++] = first;
  BUY.length = TK.length = RS.length = 0;
  for (let i = 0; i < nC; i++) {
    if (K.CT[i] === 0) BUY.push([K.CV[i], K.CA[i]]);
    else if (!K.CR[i]) RS.push([K.CS[i] > 0 ? K.CS[i] : K.CV[i] * 0.01, K.CA[i]]);
  }
  K.takeOptions(a, seat, W);
  for (let i = 0, m = K.nTO(); i < m; i++) TK.push([K.TS[i], K.TO[i]]);
  const down = (x, y) => y[0] - x[0];
  BUY.sort(down); TK.sort(down); RS.sort(down);
  if (a[pb + NRES] >= 3) RS.length = 0;
  // one of each kind at a time, so that a narrow node still holds a buy, a take and a reserve
  for (let r = 0; r < 12; r++) {
    if (r < BUY.length && BUY[r][1] !== first) LIST[n++] = BUY[r][1];
    if (r < TK.length && r < o.innerTakes && TK[r][1] !== first) LIST[n++] = TK[r][1];
    if (r < RS.length && r < o.innerRes && RESERVE + RS[r][1] !== first) LIST[n++] = RESERVE + RS[r][1];
  }
  return n;
}

const now = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now();

function make(opts) {
  const o = Object.assign({}, DEF, opts || {});
  const scratch = new Int16Array(K.SIZE), REW = new Float64Array(4);
  let root = null, me = 0, n = 0, Ws = [];

  // everybody's score at the end of a made-up game: winning, and a little for the margin
  function rewards() {
    for (let i = 0; i < n; i++) {
      let other = 0;
      for (let q = 0; q < n; q++) if (q !== i && scratch[P0 + q * PS + PT] > other) other = scratch[P0 + q * PS + PT];
      let m = (scratch[P0 + i * PS + PT] - other) / 20 + 0.5;
      m = m < 0 ? 0 : m > 1 ? 1 : m;
      REW[i] = (1 - o.margin) * K.share(scratch, i) + o.margin * m;
    }
  }
  const node = () => ({ n: 0, kids: new Map() });   // kid: { n, sum, avail, next }
  const path = [], who = [];
  // from the state after the root move: choose by the tree while it knows the place, then the planner to the end
  function descend(nd) {
    path.length = who.length = 0;
    while (!scratch[OVER]) {
      const seat = scratch[TURN], W = Ws[seat];
      if (seat !== me && o.deep !== 'all') { K.applyAct(scratch, seat, K.choose(scratch, seat, W), W, true); continue; }
      const cnt = moves(scratch, seat, W, o);
      let lim = 1 + Math.floor(o.wide * Math.pow(nd.n, o.grow));
      if (lim > cnt) lim = cnt;
      let best = null, code = 0, bs = -1, fresh = false;
      for (let i = 0; i < lim; i++) {
        const k = nd.kids.get(LIST[i]);
        if (!k) { code = LIST[i]; best = { n: 0, sum: 0, avail: 1, next: null }; nd.kids.set(code, best); fresh = true; break; }
        k.avail++;
        const u = k.sum / k.n + o.c * Math.sqrt(Math.log(k.avail) / k.n);
        if (u > bs) { bs = u; best = k; code = LIST[i]; }
      }
      nd.n++; path.push(best); who.push(seat);
      K.applyAct(scratch, seat, code, W, true);
      if (fresh) break;
      if (!best.next) best.next = node();
      nd = best.next;
    }
    K.playOut(scratch, Ws);
    rewards();
    for (let i = 0; i < path.length; i++) { path[i].n++; path[i].sum += REW[who[i]]; }
  }

  function player(v, seat, rng) {
    if (v.phase !== 'main' && v.phase !== 'discard') return Bots.decide(v, seat, 'hard', rng);   // which noble or city
    root = K.fromView(v, seat); me = seat; n = root[NP];
    Ws = []; for (let i = 0; i < n; i++) Ws.push(i === seat ? o.W : (o.oppW || o.W));
    const base = (rng() * 4294967296) | 0, discard = v.phase === 'discard', pb = P0 + seat * PS;
    let cands;
    if (discard) cands = K.discardSets(root, seat);
    else { scratch.set(root); K.seed(base ^ 0x5bd1e995); K.dealBlind(scratch); cands = Array.from(new Set(K.candidates(scratch, seat, o.W, o))); }
    const N = cands.length, sum = new Float64Array(N), cnt = new Int32Array(N), trees = cands.map(node);
    const t0 = o.maxMs ? now() : 0;
    let alive = cands.map((c, i) => i), out = false, sims = 0;
    const rounds = Math.max(1, Math.ceil(Math.log2(N)));
    for (let r = 0; r < rounds && alive.length > 1 && !out; r++) {
      const per = Math.max(1, Math.floor((o.sims[n] || o.sims) / (rounds * alive.length)));
      for (let q = 0; q < per && !out; q++) {
        for (const ci of alive) {
          const j = cnt[ci];
          scratch.set(root);
          K.seed(Math.imul(base + j * 2 + 1, 0x9e3779b1) ^ (j << 7));   // the same made-up deal for every move
          K.dealBlind(scratch);
          if (discard) {
            const g = cands[ci];
            for (let k = 0; k < 6; k++) { scratch[pb + k] -= g[k]; scratch[BANK + k] += g[k]; }
            K.endTurn(scratch, seat, false);
          } else K.applyAct(scratch, seat, cands[ci], o.W, true);
          if (o.deep === 'flat') { K.playOut(scratch, Ws); rewards(); } else descend(trees[ci]);
          sum[ci] += REW[seat]; cnt[ci]++; sims++;
        }
        if (o.maxMs && now() - t0 > o.maxMs) out = true;
      }
      alive.sort((x, y) => sum[y] / cnt[y] - sum[x] / cnt[x]);
      alive = alive.slice(0, Math.ceil(alive.length / 2));
    }
    player.last = { sims, moves: N, win: cnt[alive[0]] ? sum[alive[0]] / cnt[alive[0]] : null };
    return discard ? { t: 'discard', g: cands[alive[0]] } : K.toAction(cands[alive[0]]);
  }
  player.opts = o;
  return player;
}

module.exports = { make, DEF, moves, LIST };
