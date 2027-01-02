/* The look-ahead brain behind the Hard computer (base game and the Cities variant).
   It never sees anything a player in that seat could not: it is built from a seat's VIEW only (Engine.view),
   so the deck order and other players' blind reserves are unknown to it. Every unseen card is treated as
   equally likely to be anywhere it could be (deck or a rival's blind reserve), drawn fresh for each play-out.

   How it decides: for each sensible move it plays the rest of the game many times in a small fast copy of the
   rules (typed arrays, no JSON), every seat following a quick planner, and keeps the move that wins most often
   (sequential halving: weak moves are dropped early so the play-outs go to the close calls).

   search(view, seat, opts) -> { action, list: [{ action, n, win }], sims } | null (phase it doesn't handle)
   policyAction(view, seat, W, rng) -> action of the quick planner alone (no look-ahead)
   Plain UMD: SpBrain in the browser (and in a worker), module.exports in node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./cards.js'));
  else root.SpBrain = factory(root.SpCards);
})(typeof self !== 'undefined' ? self : this, function (Cards) {
  'use strict';
  const { CARDS, NOBLES, CITIES, GEMS_BY_PLAYERS, GOLD } = Cards;
  const NC = CARDS.length;
  const COST = new Int8Array(NC * 5), PTS = new Int8Array(NC), BON = new Int8Array(NC), LVL = new Int8Array(NC);
  const CW = new Float64Array(NC); // how much a card adds to "this colour is useful" (bigger for higher levels and points)
  for (const c of CARDS) {
    for (let k = 0; k < 5; k++) COST[c.id * 5 + k] = c.cost[k];
    PTS[c.id] = c.points; BON[c.id] = c.bonus; LVL[c.id] = c.level - 1;
    CW[c.id] = (c.level === 1 ? 0.5 : c.level === 2 ? 0.8 : 1) * (0.4 + c.points * 0.25);
  }
  const NREQ = new Int8Array(NOBLES.length * 5);
  for (const n of NOBLES) for (let k = 0; k < 5; k++) NREQ[n.id * 5 + k] = n.req[k];
  const CREQ = new Int8Array(CITIES.length * 5), CPT = new Int8Array(CITIES.length), CSAME = new Int8Array(CITIES.length), COTH = new Int8Array(CITIES.length);
  for (const c of CITIES) { for (let k = 0; k < 5; k++) CREQ[c.id * 5 + k] = c.req[k]; CPT[c.id] = c.pts; CSAME[c.id] = c.same; COTH[c.id] = c.other; }

  // ---------------------------------------------------------------- the fast state: one Int16Array
  const BANK = 0, MKT = 6, DPOS = 18, DEND = 21, NNOB = 24, NOB = 25, NCIT = 30, CIT = 31,
    TURN = 34, START = 35, FINAL = 36, OVER = 37, NP = 38, TARGET = 39, MODE = 40, PLIES = 41, PASSES = 42;
  const P0 = 48, PS = 20, PT = 11, NCARD = 12, NRES = 13, RES = 14, NNOBLE = 17, CITY = 18; // gems 0..5, bonus 6..10
  const D0 = P0 + 4 * PS, DOFF = [0, 40, 70], SIZE = D0 + 90;
  const BLIND = -2; // a rival's blind reserve of level l is stored as BLIND - l until a play-out deals it a card
  const PLY_CAP = 400;
  // action codes
  const TAKE = 100, TAKE2 = 200, RESERVE = 300, RESDECK = 400, PASS = 500;

  // ---------------------------------------------------------------- random numbers (xorshift32; seeded per play-out)
  let rs = 2463534242;
  function rnd() { rs ^= rs << 13; rs ^= rs >>> 17; rs ^= rs << 5; return (rs >>> 0) / 4294967296; }
  function rint(n) { return (rnd() * n) | 0; }
  function seed(x) { rs = (x | 0) || 88675123; rnd(); rnd(); }

  // ---------------------------------------------------------------- turns of gem-taking before a card is affordable
  // Same rule as Engine.turnsToAfford: per turn 1 each of up to 3 colours, or 2 of one colour when its pile has 4+.
  // Table over (shortfall per colour 0..7, which colours allow "take 2"), filled on demand.
  const TF = new Int8Array(32768 * 32).fill(-1);
  function turnsFor(key, mask) {
    if (key === 0) return 0;
    const idx = key * 32 + mask;
    const got = TF[idx];
    if (got >= 0) return got;
    const pos = [];
    for (let k = 0; k < 5; k++) if ((key >> (3 * k)) & 7) pos.push(k);
    let best = 99;
    const m = pos.length < 3 ? pos.length : 3;
    if (m === pos.length) {
      let e = key; for (const k of pos) e -= 1 << (3 * k);
      best = 1 + turnsFor(e, mask);
    } else {
      for (let x = 0; x < pos.length; x++) for (let y = x + 1; y < pos.length; y++) for (let z = y + 1; z < pos.length; z++) {
        const t = 1 + turnsFor(key - (1 << (3 * pos[x])) - (1 << (3 * pos[y])) - (1 << (3 * pos[z])), mask);
        if (t < best) best = t;
      }
    }
    for (const k of pos) if ((mask >> k) & 1 && ((key >> (3 * k)) & 7) >= 2) { const t = 1 + turnsFor(key - (2 << (3 * k)), mask); if (t < best) best = t; }
    TF[idx] = best;
    return best;
  }
  const D = new Int8Array(5);
  // 0 = affordable now, 99 = out of reach (bank can't cover it, or it needs more than 10 gems in hand)
  function turnsTo(a, pb, id) {
    const c = id * 5;
    let tot = 0, held = 0;
    for (let k = 0; k < 5; k++) {
      const need = COST[c + k] - a[pb + 6 + k];
      let x = need - a[pb + k];
      if (x < 0) x = 0;
      D[k] = x; tot += x;
      if (need > 0) held += a[pb + k] < need ? a[pb + k] : need;
    }
    let gold = a[pb + 5];
    if (tot <= gold) return 0;
    if (held + tot > 10) return 99;
    // gold goes where the bank can't cover the gap, then on the biggest gap
    while (gold > 0) {
      let bk = -1, bv = 0;
      for (let k = 0; k < 5; k++) {
        if (D[k] > a[BANK + k]) { bk = k; break; }
        if (D[k] > bv) { bv = D[k]; bk = k; }
      }
      if (bk < 0) break;
      D[bk]--; gold--;
    }
    let key = 0, mask = 0;
    for (let k = 0; k < 5; k++) {
      if (D[k] > a[BANK + k]) return 99;
      key |= D[k] << (3 * k);
      if (a[BANK + k] >= 4) mask |= 1 << k;
    }
    return turnsFor(key, mask);
  }
  function affordable(a, pb, id) {
    const c = id * 5;
    let tot = 0;
    for (let k = 0; k < 5; k++) { const x = COST[c + k] - a[pb + 6 + k] - a[pb + k]; if (x > 0) tot += x; }
    return tot <= a[pb + 5];
  }

  // ---------------------------------------------------------------- rules (same as engine.js for base + Cities)
  function refill(a, i) {
    const l = i >> 2, pos = a[DPOS + l], end = a[DEND + l];
    if (pos >= end) { a[MKT + i] = -1; return; }
    const j = pos + rint(end - pos);
    const id = a[j]; a[j] = a[pos]; a[pos] = id;
    a[MKT + i] = id; a[DPOS + l] = pos + 1;
  }
  function drawDeck(a, l) {
    const pos = a[DPOS + l], end = a[DEND + l];
    const j = pos + rint(end - pos);
    const id = a[j]; a[j] = a[pos]; a[pos] = id;
    a[DPOS + l] = pos + 1;
    return id;
  }
  function cityOk(a, pb, cid, pts, extra) {
    if (pts < CPT[cid]) return false;
    const r = cid * 5;
    let same = false, other = false;
    for (let k = 0; k < 5; k++) {
      const b = a[pb + 6 + k] + (k === extra ? 1 : 0);
      if (b < CREQ[r + k]) return false;
      if (b >= CSAME[cid]) same = true;
      if (CREQ[r + k] === 0 && b >= COTH[cid]) other = true;
    }
    if (CSAME[cid] && !same) return false;
    if (COTH[cid] && !other) return false;
    return true;
  }
  function cityAfter(a, pb, id) {
    if (a[pb + CITY]) return false;
    const pts = a[pb + PT] + PTS[id], nc = a[NCIT];
    for (let i = 0; i < nc; i++) if (cityOk(a, pb, a[CIT + i], pts, BON[id])) return true;
    return false;
  }
  function nobleGain(a, pb, id) {
    const nn = a[NNOB], b = BON[id];
    for (let i = 0; i < nn; i++) {
      const r = a[NOB + i] * 5;
      let miss = 0;
      for (let k = 0; k < 5; k++) { const x = NREQ[r + k] - a[pb + 6 + k]; if (x > 0) { miss += x; if (k !== b) miss += 9; } }
      if (miss === 1) return 3;
    }
    return 0;
  }
  function doBuy(a, seat, id) {
    const pb = P0 + seat * PS, c = id * 5;
    for (let k = 0; k < 5; k++) {
      const need = COST[c + k] - a[pb + 6 + k];
      if (need > 0) {
        const use = a[pb + k] < need ? a[pb + k] : need;
        a[pb + k] -= use; a[BANK + k] += use;
        const g = need - use;
        if (g) { a[pb + 5] -= g; a[BANK + 5] += g; }
      }
    }
    const nr = a[pb + NRES];
    let ri = -1;
    for (let j = 0; j < nr; j++) if (a[pb + RES + j] === id) { ri = j; break; }
    if (ri >= 0) { for (let j = ri; j < nr - 1; j++) a[pb + RES + j] = a[pb + RES + j + 1]; a[pb + NRES] = nr - 1; }
    else for (let i = 0; i < 12; i++) if (a[MKT + i] === id) { refill(a, i); break; }
    a[pb + 6 + BON[id]]++; a[pb + PT] += PTS[id]; a[pb + NCARD]++;
  }
  function doReserve(a, seat, id) {
    const pb = P0 + seat * PS;
    for (let i = 0; i < 12; i++) if (a[MKT + i] === id) { refill(a, i); break; }
    a[pb + RES + a[pb + NRES]] = id; a[pb + NRES]++;
    if (a[BANK + 5] > 0) { a[BANK + 5]--; a[pb + 5]++; }
  }
  function doReserveDeck(a, seat, l) {
    const pb = P0 + seat * PS;
    a[pb + RES + a[pb + NRES]] = drawDeck(a, l); a[pb + NRES]++;
    if (a[BANK + 5] > 0) { a[BANK + 5]--; a[pb + 5]++; }
  }
  // nobles / city, the end-of-game trigger, next seat
  function endTurn(a, seat, passed) {
    const pb = P0 + seat * PS;
    if (a[MODE]) {
      if (!a[pb + CITY]) {
        const nc = a[NCIT];
        for (let i = 0; i < nc; i++) if (cityOk(a, pb, a[CIT + i], a[pb + PT], -1)) {
          for (let j = i; j < nc - 1; j++) a[CIT + j] = a[CIT + j + 1];
          a[NCIT] = nc - 1; a[pb + CITY] = 1; break;
        }
      }
      if (a[pb + CITY]) a[FINAL] = 1;
    } else {
      const nn = a[NNOB];
      for (let i = 0; i < nn; i++) {
        const r = a[NOB + i] * 5;
        if (a[pb + 6] >= NREQ[r] && a[pb + 7] >= NREQ[r + 1] && a[pb + 8] >= NREQ[r + 2] && a[pb + 9] >= NREQ[r + 3] && a[pb + 10] >= NREQ[r + 4]) {
          for (let j = i; j < nn - 1; j++) a[NOB + j] = a[NOB + j + 1];
          a[NNOB] = nn - 1; a[pb + PT] += 3; a[pb + NNOBLE]++; break;
        }
      }
      if (a[pb + PT] >= a[TARGET]) a[FINAL] = 1;
    }
    const n = a[NP], next = seat + 1 === n ? 0 : seat + 1;
    if (a[FINAL] && next === a[START]) { a[OVER] = 1; return; }
    if (++a[PLIES] >= PLY_CAP) { a[OVER] = 1; return; }
    if (passed) { if (++a[PASSES] >= n) { a[OVER] = 1; return; } } else a[PASSES] = 0;
    a[TURN] = next;
  }
  // share of the win for seat `me` (1 = sole winner, 1/k shared), same tie-breaks as engine.finish
  function share(a, me) {
    const n = a[NP];
    let any = false;
    if (a[MODE]) for (let i = 0; i < n; i++) if (a[P0 + i * PS + CITY]) any = true;
    let bp = -1, bc = 999, cnt = 0, mine = false;
    for (let i = 0; i < n; i++) {
      const pb = P0 + i * PS;
      if (any && !a[pb + CITY]) continue;
      const p = a[pb + PT], c = a[pb + NCARD];
      if (p > bp || (p === bp && c < bc)) { bp = p; bc = c; cnt = 1; mine = i === me; }
      else if (p === bp && c === bc) { cnt++; if (i === me) mine = true; }
    }
    return mine ? 1 / cnt : 0;
  }

  // ---------------------------------------------------------------- the quick planner (every seat in a play-out)
  // Default weights = the planner that was the Hard computer before the look-ahead (bonus worth, nobles, blocking).
  const W0 = { bonus: 0.9, noble: 0.55, block: 1, reserve: 0, resLvl: 2, resVal: 3, resTok: 8, den: 1.15, pow: 1, buyRatio: 0.8,
    late: 5, latePts: 1.4, lateRest: 0.4, nobleHit: 3, cityHit: 6, tv: 0.15, w1: 0.45, w2: 0.2, over: 0.35, gemBw: 0.02, resBuy: 0.35, jit: 0 };
  const BW = new Float64Array(5), NB1 = new Uint8Array(5);
  const CA = new Int16Array(16), CT = new Int8Array(16), CR = new Uint8Array(16), CV = new Float64Array(16), CS = new Float64Array(16);
  const TOP = new Int8Array(3), WT = new Float64Array(3);
  let nC = 0, nT = 0, best0 = -1, best1 = -1;
  // take options of the last takeOptions() call
  const TO = new Int16Array(16), TS = new Float64Array(16);
  let nTO = 0;
  const TRI = []; // the 10 ways to pick 3 of 5 colours
  for (let x = 0; x < 5; x++) for (let y = x + 1; y < 5; y++) for (let z = y + 1; z < 5; z++) TRI.push([x, y, z, (1 << x) | (1 << y) | (1 << z)]);

  function bonusWorth(a, pb, W) {
    let n = 0;
    BW[0] = BW[1] = BW[2] = BW[3] = BW[4] = 0;
    for (let i = 0; i < 12; i++) {
      const id = a[MKT + i];
      if (id < 0) continue;
      n++;
      const c = id * 5, w = CW[id];
      for (let k = 0; k < 5; k++) if (COST[c + k] > a[pb + 6 + k]) BW[k] += w;
    }
    const nr = a[pb + NRES];
    for (let j = 0; j < nr; j++) {
      const id = a[pb + RES + j];
      if (id < 0) continue;
      n++;
      const c = id * 5, w = CW[id];
      for (let k = 0; k < 5; k++) if (COST[c + k] > a[pb + 6 + k]) BW[k] += w;
    }
    const sc = 3.2 / (n || 1);
    for (let k = 0; k < 5; k++) BW[k] *= sc;
    NB1[0] = NB1[1] = NB1[2] = NB1[3] = NB1[4] = 0;
    if (!W.noble) return;
    if (a[MODE]) {
      const nc = a[NCIT];
      for (let i = 0; i < nc; i++) {
        const cid = a[CIT + i], r = cid * 5;
        for (let k = 0; k < 5; k++) { const x = CREQ[r + k] - a[pb + 6 + k]; if (x > 0) BW[k] += W.noble * 2 / x; }
        const need = CSAME[cid] || COTH[cid];
        if (need) {
          let top = -1, tb = -1;
          for (let k = 0; k < 5; k++) if ((COTH[cid] ? CREQ[r + k] === 0 : true) && a[pb + 6 + k] > tb) { tb = a[pb + 6 + k]; top = k; }
          if (top >= 0 && tb < need) BW[top] += W.noble * 1.5;
        }
      }
      return;
    }
    const nn = a[NNOB];
    for (let i = 0; i < nn; i++) {
      const r = a[NOB + i] * 5;
      let miss = 0, last = -1;
      for (let k = 0; k < 5; k++) { const x = NREQ[r + k] - a[pb + 6 + k]; if (x > 0) { miss += x; last = k; } }
      if (miss === 0) continue;
      if (miss === 1) NB1[last] = 1;
      const add = W.noble * 3 / miss;
      for (let k = 0; k < 5; k++) if (NREQ[r + k] > a[pb + 6 + k]) BW[k] += add;
    }
  }
  function plan(a, seat, W) {
    const pb = P0 + seat * PS, n = a[NP];
    bonusWorth(a, pb, W);
    let lead = 0;
    for (let i = 0; i < n; i++) if (a[P0 + i * PS + PT] > lead) lead = a[P0 + i * PS + PT];
    const late = lead >= a[TARGET] - W.late, cities = a[MODE] === 1, jit = W.jit;
    nC = 0;
    const nr = a[pb + NRES];
    for (let i = 0; i < 12 + nr; i++) {
      const id = i < 12 ? a[MKT + i] : a[pb + RES + i - 12];
      if (id < 0) continue;
      const t = turnsTo(a, pb, id), p = PTS[id];
      let v = p + W.bonus * BW[BON[id]];
      if (W.noble) { if (cities) { if (cityAfter(a, pb, id)) v += W.cityHit; } else if (NB1[BON[id]]) v += W.nobleHit; }
      if (late) v = p * W.latePts + (v - p) * W.lateRest;
      CA[nC] = id; CT[nC] = t; CR[nC] = i >= 12 ? 1 : 0; CV[nC] = v;
      let s = t >= 99 ? -1 : v / (W.pow === 1 ? t + W.den : Math.pow(t + W.den, W.pow));
      if (jit && s > 0) s *= 1 + jit * (rnd() - 0.5);
      CS[nC++] = s;
    }
    // the two best overall (for discards) and the three best reachable (for gem takes)
    best0 = best1 = -1; nT = 0;
    TOP[0] = TOP[1] = TOP[2] = -1;
    for (let i = 0; i < nC; i++) {
      if (best0 < 0 || CS[i] > CS[best0]) { best1 = best0; best0 = i; } else if (best1 < 0 || CS[i] > CS[best1]) best1 = i;
      if (CT[i] >= 99) continue;
      if (TOP[0] < 0 || CS[i] > CS[TOP[0]]) { TOP[2] = TOP[1]; TOP[1] = TOP[0]; TOP[0] = i; }
      else if (TOP[1] < 0 || CS[i] > CS[TOP[1]]) { TOP[2] = TOP[1]; TOP[1] = i; }
      else if (TOP[2] < 0 || CS[i] > CS[TOP[2]]) TOP[2] = i;
    }
    nT = TOP[2] >= 0 ? 3 : TOP[1] >= 0 ? 2 : TOP[0] >= 0 ? 1 : 0;
    WT[0] = 1; WT[1] = W.w1; WT[2] = W.w2;
  }
  function takeScore(a, pb, W, tok, cnt) {
    let s = 0;
    for (let j = 0; j < nT; j++) {
      const i = TOP[j], before = CT[i];
      if (before === 0) continue;
      const after = turnsTo(a, pb, CA[i]);
      if (after < before) s += WT[j] * (before - after) * (1 + CV[i] * W.tv);
    }
    const over = tok + cnt - 10;
    if (over > 0) s -= over * W.over;
    return s + cnt * 0.01;
  }
  // every legal gem take with the planner's score (needs plan() first); fills TO / TS
  function takeOptions(a, seat, W) {
    const pb = P0 + seat * PS;
    let tok = 0, av = 0, avMask = 0;
    for (let k = 0; k < 6; k++) tok += a[pb + k];
    for (let k = 0; k < 5; k++) if (a[BANK + k] > 0) { av++; avMask |= 1 << k; }
    nTO = 0;
    const jit = W.jit;
    if (av >= 3) {
      for (let q = 0; q < 10; q++) {
        const t = TRI[q];
        if ((t[3] & avMask) !== t[3]) continue;
        const x = t[0], y = t[1], z = t[2];
        a[pb + x]++; a[pb + y]++; a[pb + z]++; a[BANK + x]--; a[BANK + y]--; a[BANK + z]--;
        let s = takeScore(a, pb, W, tok, 3) + W.gemBw * (BW[x] + BW[y] + BW[z]);
        a[pb + x]--; a[pb + y]--; a[pb + z]--; a[BANK + x]++; a[BANK + y]++; a[BANK + z]++;
        if (jit) s *= 1 + jit * (rnd() - 0.5);
        TO[nTO] = TAKE + t[3]; TS[nTO++] = s;
      }
    } else if (av > 0) {
      let cnt = 0, bw = 0;
      for (let k = 0; k < 5; k++) if (avMask & (1 << k)) { a[pb + k]++; a[BANK + k]--; cnt++; bw += BW[k]; }
      const s = takeScore(a, pb, W, tok, cnt) + W.gemBw * bw;
      for (let k = 0; k < 5; k++) if (avMask & (1 << k)) { a[pb + k]--; a[BANK + k]++; }
      TO[nTO] = TAKE + avMask; TS[nTO++] = s;
    }
    for (let k = 0; k < 5; k++) if (a[BANK + k] >= 4) {
      a[pb + k] += 2; a[BANK + k] -= 2;
      let s = takeScore(a, pb, W, tok, 2) + W.gemBw * 2 * BW[k];
      a[pb + k] -= 2; a[BANK + k] += 2;
      if (jit) s *= 1 + jit * (rnd() - 0.5);
      TO[nTO] = TAKE2 + k; TS[nTO++] = s;
    }
    return tok;
  }
  // a face-up card the next player could buy next turn to end the game in their favour
  function blockTarget(a, seat) {
    const n = a[NP], nxt = seat + 1 === n ? 0 : seat + 1, qb = P0 + nxt * PS, cities = a[MODE] === 1;
    if (cities ? a[qb + CITY] : a[qb + PT] < a[TARGET] - 8) return -1;
    let best = -1, bs = 0;
    for (let i = 0; i < 12; i++) {
      const id = a[MKT + i];
      if (id < 0) continue;
      if (cities) {
        if (PTS[id] + 1 > bs && cityAfter(a, qb, id) && affordable(a, qb, id)) { bs = PTS[id] + 1; best = id; }
      } else {
        const gain = PTS[id] + nobleGain(a, qb, id);
        if (gain > bs && a[qb + PT] + gain >= a[TARGET] && affordable(a, qb, id)) { bs = gain; best = id; }
      }
    }
    return best;
  }
  // the planner's move for the seat to act (an action code); leaves plan() scratch filled
  function choose(a, seat, W) {
    const pb = P0 + seat * PS, n = a[NP], cities = a[MODE] === 1;
    plan(a, seat, W);
    let maxOther = 0;
    for (let i = 0; i < n; i++) if (i !== seat && a[P0 + i * PS + PT] > maxOther) maxOther = a[P0 + i * PS + PT];
    // 1. a purchase that ends the game in our favour
    let win = -1, winPts = -1;
    for (let i = 0; i < nC; i++) {
      if (CT[i] !== 0) continue;
      const id = CA[i];
      if (cities) {
        if (a[pb + CITY]) continue;
        const after = a[pb + PT] + PTS[id];
        if (after > winPts && (after >= maxOther || !W.block) && cityAfter(a, pb, id)) { win = id; winPts = after; }
      } else {
        const after = a[pb + PT] + PTS[id] + (NB1[BON[id]] ? 3 : 0);
        if (after >= a[TARGET] && after > maxOther && after > winPts) { win = id; winPts = after; }
      }
    }
    if (win >= 0) return win;
    // 2. block the next player's winning card
    if (W.block && a[pb + NRES] < 3) {
      const th = blockTarget(a, seat);
      if (th >= 0) return affordable(a, pb, th) ? th : RESERVE + th;
    }
    // 3. the best card we can buy now, if it is (nearly) as good as saving for the top target
    let bb = -1, bbs = -1e9;
    for (let i = 0; i < nC; i++) if (CT[i] === 0) { const s = CV[i] + (CR[i] ? W.resBuy : 0); if (s > bbs) { bbs = s; bb = CA[i]; } }
    let tok = 0, anyTake = false;
    for (let k = 0; k < 6; k++) tok += a[pb + k];
    for (let k = 0; k < 5; k++) if (a[BANK + k] > 0) { anyTake = true; break; }
    const topScore = best0 >= 0 ? CS[best0] : 0;
    if (bb >= 0 && (bbs / (W.pow === 1 ? W.den : Math.pow(W.den, W.pow)) >= topScore * W.buyRatio || !anyTake || tok >= 9)) return bb;
    // 4. reserve the top target when the gold gets it a turn sooner
    if (W.reserve && best0 >= 0 && !CR[best0] && a[pb + NRES] < 2 && a[BANK + 5] > 0 && LVL[CA[best0]] + 1 >= W.resLvl && CT[best0] >= 1 && CT[best0] < 99 && CV[best0] >= W.resVal && tok <= W.resTok) {
      a[pb + 5]++;
      const t2 = turnsTo(a, pb, CA[best0]);
      a[pb + 5]--;
      if (t2 < CT[best0]) return RESERVE + CA[best0];
    }
    // 5. gems toward the top targets
    if (anyTake) {
      takeOptions(a, seat, W);
      let bi = 0;
      for (let i = 1; i < nTO; i++) if (TS[i] > TS[bi]) bi = i;
      return TO[bi];
    }
    if (bb >= 0) return bb;
    if (a[pb + NRES] < 3) {
      for (let i = 0; i < 12; i++) if (a[MKT + i] >= 0) return RESERVE + a[MKT + i];
      for (let l = 0; l < 3; l++) if (a[DEND + l] > a[DPOS + l]) return RESDECK + l;
    }
    return PASS;
  }
  // over 10 gems: give back the colours the two best targets need least (gold last)
  const NEED = new Float64Array(5);
  function discardDown(a, seat, W, replan) {
    const pb = P0 + seat * PS;
    let tok = 0;
    for (let k = 0; k < 6; k++) tok += a[pb + k];
    if (tok <= 10) return;
    if (replan) plan(a, seat, W);
    NEED[0] = NEED[1] = NEED[2] = NEED[3] = NEED[4] = 0;
    if (best0 >= 0) { const c = CA[best0] * 5; for (let k = 0; k < 5; k++) { const x = COST[c + k] - a[pb + 6 + k]; if (x > 0) NEED[k] += 2 * x; } }
    if (best1 >= 0) { const c = CA[best1] * 5; for (let k = 0; k < 5; k++) { const x = COST[c + k] - a[pb + 6 + k]; if (x > 0) NEED[k] += x; } }
    while (tok > 10) {
      let pick = 5, ps = -1e9;
      for (let k = 0; k < 5; k++) if (a[pb + k] > 0) { const sc = a[pb + k] - NEED[k] / 2; if (sc > ps) { ps = sc; pick = k; } }
      a[pb + pick]--; a[BANK + pick]++; tok--;
    }
  }
  function applyAct(a, seat, act, W, replan) {
    const pb = P0 + seat * PS;
    if (act < TAKE) doBuy(a, seat, act);
    else if (act < TAKE2) {
      const m = act - TAKE;
      for (let k = 0; k < 5; k++) if (m & (1 << k)) { a[pb + k]++; a[BANK + k]--; }
      discardDown(a, seat, W, replan);
    } else if (act < RESERVE) { const k = act - TAKE2; a[pb + k] += 2; a[BANK + k] -= 2; discardDown(a, seat, W, replan); }
    else if (act < RESDECK) { doReserve(a, seat, act - RESERVE); discardDown(a, seat, W, replan); }
    else if (act < PASS) { doReserveDeck(a, seat, act - RESDECK); discardDown(a, seat, W, replan); }
    endTurn(a, seat, act === PASS);
  }
  // play the game out from `a`, each seat by its planner weights
  function playOut(a, Ws) {
    while (!a[OVER]) {
      const seat = a[TURN], W = Ws[seat];
      applyAct(a, seat, choose(a, seat, W), W, false);
    }
  }

  // ---------------------------------------------------------------- from a seat's view to the fast state
  function fromView(v, me) {
    const a = new Int16Array(SIZE);
    for (let k = 0; k < 6; k++) a[BANK + k] = v.bank[k];
    const seen = new Uint8Array(NC);
    for (let l = 0; l < 3; l++) for (let i = 0; i < 4; i++) {
      const id = v.market[l][i];
      a[MKT + l * 4 + i] = id === null || id === undefined ? -1 : id;
      if (id !== null && id !== undefined) seen[id] = 1;
    }
    a[NNOB] = v.nobles.length; v.nobles.forEach((id, i) => { a[NOB + i] = id; });
    const cities = v.mode === 'cities';
    a[NCIT] = cities ? v.cities.length : 0;
    if (cities) v.cities.forEach((id, i) => { a[CIT + i] = id; });
    a[TURN] = v.turn; a[START] = v.start; a[FINAL] = v.finalRound ? 1 : 0; a[OVER] = v.over ? 1 : 0;
    a[NP] = v.n; a[TARGET] = v.target || 15; a[MODE] = cities ? 1 : 0;
    v.players.forEach((p, i) => {
      const pb = P0 + i * PS;
      for (let k = 0; k < 6; k++) a[pb + k] = p.gems[k];
      for (let k = 0; k < 5; k++) a[pb + 6 + k] = p.bonus[k];
      a[pb + PT] = p.points; a[pb + NCARD] = p.cards.length; a[pb + NRES] = p.reserved.length;
      a[pb + NNOBLE] = p.nobles.length; a[pb + CITY] = p.cities && p.cities.length ? 1 : 0;
      p.cards.forEach(id => { seen[id] = 1; });
      p.reserved.forEach((r, j) => {
        if (r.id !== null && r.id !== undefined) { a[pb + RES + j] = r.id; seen[r.id] = 1; }
        else a[pb + RES + j] = BLIND - (r.level - 1); // a card we can't see: only its level is known
      });
    });
    // everything not seen is either in a deck or in a rival's blind reserve: one pool per level
    for (let l = 0; l < 3; l++) {
      let pos = D0 + DOFF[l];
      a[DPOS + l] = pos;
      for (let id = 0; id < NC; id++) if (LVL[id] === l && !seen[id]) a[pos++] = id;
      a[DEND + l] = pos;
    }
    return a;
  }
  // deal a random unseen card to every blind reserve we can't see (fresh for each play-out)
  function dealBlind(a) {
    const n = a[NP];
    for (let i = 0; i < n; i++) {
      const pb = P0 + i * PS, nr = a[pb + NRES];
      for (let j = 0; j < nr; j++) {
        const x = a[pb + RES + j];
        if (x <= BLIND) {
          const l = BLIND - x;
          a[pb + RES + j] = a[DEND + l] > a[DPOS + l] ? drawDeck(a, l) : -1;
        }
      }
      // a slot that could not be filled (should not happen) is dropped
      let w = 0;
      for (let j = 0; j < nr; j++) if (a[pb + RES + j] >= 0) a[pb + RES + w++] = a[pb + RES + j];
      a[pb + NRES] = w;
    }
  }
  function toAction(code) {
    if (code < TAKE) return { t: 'buy', id: code };
    if (code < TAKE2) { const g = []; for (let k = 0; k < 5; k++) if ((code - TAKE) & (1 << k)) g.push(k); return { t: 'take', g }; }
    if (code < RESERVE) return { t: 'take2', c: code - TAKE2 };
    if (code < RESDECK) return { t: 'reserve', id: code - RESERVE };
    if (code < PASS) return { t: 'reserve', deck: code - RESDECK + 1 };
    return { t: 'pass' };
  }

  // ---------------------------------------------------------------- candidate moves at the root
  // all buys, the planner's best gem takes, a few reserves (our best targets and the rivals' best next buys)
  function candidates(a, seat, W, o) {
    const pb = P0 + seat * PS, n = a[NP];
    const out = [];
    const pol = choose(a, seat, W);
    plan(a, seat, W);
    for (let i = 0; i < nC; i++) if (CT[i] === 0) out.push(CA[i]);
    let anyTake = false;
    for (let k = 0; k < 5; k++) if (a[BANK + k] > 0) anyTake = true;
    if (anyTake) {
      takeOptions(a, seat, W);
      const idx = [];
      for (let i = 0; i < nTO; i++) idx.push(i);
      idx.sort((x, y) => TS[y] - TS[x]);
      for (let i = 0; i < idx.length && i < o.takes; i++) out.push(TO[idx[i]]);
    }
    if (a[pb + NRES] < 3) {
      const res = [];
      // our own best targets we can't buy yet
      const mine = [];
      for (let i = 0; i < nC; i++) if (!CR[i] && CT[i] > 0) mine.push([CS[i] > 0 ? CS[i] : CV[i] * 0.01, CA[i]]);
      mine.sort((x, y) => y[0] - x[0]);
      for (let i = 0; i < mine.length && i < o.resMine; i++) res.push(mine[i][1]);
      // what each rival would most like to buy soon
      const theirs = [];
      for (let q = 0; q < n; q++) {
        if (q === seat) continue;
        plan(a, q, W);
        for (let i = 0; i < nC; i++) if (!CR[i] && CT[i] <= 1) theirs.push([CV[i] * (CT[i] === 0 ? 1.5 : 1), CA[i]]);
      }
      theirs.sort((x, y) => y[0] - x[0]);
      for (let i = 0, k = 0; i < theirs.length && k < o.resDeny; i++) if (res.indexOf(theirs[i][1]) < 0) { res.push(theirs[i][1]); k++; }
      for (const id of res) out.push(RESERVE + id);
      if (o.resDeck) for (let l = 2; l >= 0; l--) if (a[DEND + l] - a[DPOS + l] > 0) { out.push(RESDECK + l); break; }
    }
    if (out.indexOf(pol) < 0) out.push(pol);
    return out;
  }
  // every way to give back `extra` gems (coloured ones; gold only when there is nothing else)
  function discardSets(a, seat) {
    const pb = P0 + seat * PS;
    let tok = 0;
    for (let k = 0; k < 6; k++) tok += a[pb + k];
    const extra = tok - 10, out = [];
    let col = 0;
    for (let k = 0; k < 5; k++) col += a[pb + k];
    const g = [0, 0, 0, 0, 0, 0];
    (function rec(k, left) {
      if (k === 5) { if (left <= a[pb + 5] && (left === 0 || col < extra)) { g[5] = left; out.push(g.slice()); } return; }
      for (let x = 0; x <= left && x <= a[pb + k]; x++) { g[k] = x; rec(k + 1, left - x); }
      g[k] = 0;
    })(0, extra);
    return out;
  }

  const DEF = { sims: 600, takes: 6, resMine: 2, resDeny: 2, resDeck: 0, margin: 0.1, W: W0, oppW: null, maxMs: 0 };
  const now = typeof performance !== 'undefined' && performance.now ? () => performance.now() : () => Date.now();

  function search(v, seat, opts, rng) {
    if (v.mod || v.over || v.turn !== seat) return null;
    if (v.phase !== 'main' && v.phase !== 'discard') return null;
    const o = Object.assign({}, DEF, opts || {});
    const root = fromView(v, seat), n = root[NP];
    const Ws = [];
    for (let i = 0; i < n; i++) Ws.push(i === seat ? o.W : (o.oppW || o.W));
    const base = ((rng ? rng() : Math.random()) * 4294967296) | 0;
    const scratch = new Int16Array(SIZE);
    const pbMe = P0 + seat * PS;
    let cands;
    const discard = v.phase === 'discard';
    if (discard) cands = discardSets(root, seat);
    else {
      // candidate list from one fixed deal of the hidden cards (the list itself uses nothing hidden)
      scratch.set(root); seed(base ^ 0x5bd1e995); dealBlind(scratch);
      cands = candidates(scratch, seat, o.W, o);
    }
    if (!cands.length) return null;
    const N = cands.length, sum = new Float64Array(N), cnt = new Int32Array(N);
    const t0 = o.maxMs ? now() : 0;
    let alive = cands.map((c, i) => i), sims = 0, out = false;
    const rounds = Math.max(1, Math.ceil(Math.log2(N)));
    function run(ci) {
      const j = cnt[ci];
      scratch.set(root);
      seed(Math.imul(base + j * 2 + 1, 0x9e3779b1) ^ (j << 7)); // play-out j uses the same hidden deal for every candidate
      dealBlind(scratch);
      if (discard) {
        const g = cands[ci];
        for (let k = 0; k < 6; k++) { scratch[pbMe + k] -= g[k]; scratch[BANK + k] += g[k]; }
        endTurn(scratch, seat, false);
      } else applyAct(scratch, seat, cands[ci], o.W, true);
      playOut(scratch, Ws);
      let r = share(scratch, seat);
      if (o.margin) {
        let other = 0;
        for (let i = 0; i < n; i++) if (i !== seat && scratch[P0 + i * PS + PT] > other) other = scratch[P0 + i * PS + PT];
        let m = (scratch[pbMe + PT] - other) / 20 + 0.5;
        m = m < 0 ? 0 : m > 1 ? 1 : m;
        r = (1 - o.margin) * r + o.margin * m;
      }
      sum[ci] += r; cnt[ci]++; sims++;
    }
    if (N > 1) {
      for (let r = 0; r < rounds && alive.length > 1 && !out; r++) {
        const per = Math.max(1, Math.floor(o.sims / (rounds * alive.length)));
        for (let k = 0; k < per && !out; k++) {
          for (const ci of alive) run(ci);
          if (o.maxMs && now() - t0 > o.maxMs) out = true;
        }
        alive.sort((x, y) => sum[y] / cnt[y] - sum[x] / cnt[x]);
        alive = alive.slice(0, Math.ceil(alive.length / 2));
      }
    }
    const bestI = alive[0];
    const list = cands.map((c, i) => ({ action: discard ? { t: 'discard', g: c } : toAction(c), n: cnt[i], win: cnt[i] ? sum[i] / cnt[i] : 0 }));
    return { action: list[bestI].action, win: list[bestI].win, list, sims };
  }

  // the quick planner's own move from a view (no look-ahead)
  function policyAction(v, seat, W, rng) {
    if (v.mod || v.over || v.turn !== seat) return null;
    if (v.phase !== 'main' && v.phase !== 'discard') return null;
    const a = fromView(v, seat);
    seed(((rng ? rng() : Math.random()) * 4294967296) | 0);
    dealBlind(a);
    W = W || W0;
    if (v.phase === 'discard') {
      const pb = P0 + seat * PS, before = [];
      for (let k = 0; k < 6; k++) before.push(a[pb + k]);
      discardDown(a, seat, W, true);
      return { t: 'discard', g: before.map((x, k) => x - a[pb + k]) };
    }
    return toAction(choose(a, seat, W));
  }

  // ---------------------------------------------------------------- whole games in the fast rules (tuning tools only)
  function newGame(a, n, cities, target) {
    a.fill(0);
    const g = GEMS_BY_PLAYERS[n];
    for (let k = 0; k < 5; k++) a[BANK + k] = g;
    a[BANK + 5] = GOLD;
    for (let l = 0; l < 3; l++) {
      let pos = D0 + DOFF[l];
      a[DPOS + l] = pos;
      for (let id = 0; id < NC; id++) if (LVL[id] === l) a[pos++] = id;
      a[DEND + l] = pos;
    }
    for (let i = 0; i < 12; i++) refill(a, i);
    if (cities) {
      const tiles = [1, 2, 3, 4, 5, 6, 7];
      for (let i = 6; i > 0; i--) { const j = rint(i + 1); const t = tiles[i]; tiles[i] = tiles[j]; tiles[j] = t; }
      for (let i = 0; i < 3; i++) a[CIT + i] = (tiles[i] - 1) * 2 + rint(2);
      a[NCIT] = 3;
    } else {
      const ids = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
      for (let i = 9; i > 0; i--) { const j = rint(i + 1); const t = ids[i]; ids[i] = ids[j]; ids[j] = t; }
      for (let i = 0; i < n + 1; i++) a[NOB + i] = ids[i];
      a[NNOB] = n + 1;
    }
    a[NP] = n; a[TARGET] = target || 15; a[MODE] = cities ? 1 : 0;
    a[START] = a[TURN] = rint(n);
  }
  // one fast game between planners; returns each seat's share of the win
  function fastGame(Ws, cities, target, sd) {
    const a = new Int16Array(SIZE), n = Ws.length;
    seed(sd);
    newGame(a, n, cities, target);
    playOut(a, Ws);
    const out = [];
    for (let i = 0; i < n; i++) out.push(share(a, i));
    return { share: out, plies: a[PLIES], points: Ws.map((w, i) => a[P0 + i * PS + PT]) };
  }

  // the fast rules and the planner for a deeper search built on top (tools/look/search.js); nothing above uses this
  const core = { SIZE, P0, PS, PT, NRES, RES, BANK, MKT, DPOS, DEND, TURN, OVER, NP, FINAL, TAKE, TAKE2, RESERVE, RESDECK, PASS,
    CA, CT, CR, CV, CS, TO, TS, nC: () => nC, nTO: () => nTO, seed, rnd, fromView, dealBlind, toAction, candidates, discardSets,
    plan, choose, takeOptions, applyAct, endTurn, playOut, share, affordable };

  return { search, policyAction, fastGame, W0, DEF, core };
});
