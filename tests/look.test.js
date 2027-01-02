// The deeper look-ahead (tools/look): its fast rules equal the site's engine, it knows only what its seat sees,
// its made-up deals are possible ones, and planted peeks are caught.   node tests/look.test.js   (under a minute)
'use strict';
const assert = require('node:assert/strict');
const A = require('../tools/look/arena.js'), S = require('../tools/look/search.js');
const Brain = require('../js/brain.js'), { CARDS } = require('../js/cards.js');
const { E, B, mulberry } = A, K = Brain.core;
const WANT = Number(process.env.POSITIONS) || 6000;
let pass = 0, fail = 0;
const t = (label, fn) => { try { const x = fn(); pass++; console.log('  PASS  ' + label + (x ? ': ' + x : '')); } catch (e) { fail++; console.log('  FAIL  ' + label + ' :: ' + e.message.split('\n').slice(0, 3).join(' ')); } };
const clone = (x) => JSON.parse(JSON.stringify(x));
const TABLES = [[2, true], [3, false], [4, false], [3, true], [4, true], [2, false]];

// -------------------------------------------------------------------------------- 1. the rules
// Everything in the fast state that the rules can see, decks as sets. `mine` = the fast state, full knowledge.
function full(s) {
  const v = E.view(s, 0);
  v.players.forEach((p, i) => { p.reserved = s.players[i].reserved.map((r) => ({ id: r.id, blind: false, level: CARDS[r.id].level })); });
  return K.fromView(v, 0);
}
function look(a) {
  const n = a[K.NP], o = { bank: [...a.slice(0, 6)], market: [...a.slice(K.MKT, K.MKT + 12)], final: a[K.FINAL], over: a[K.OVER], nobles: [...a.slice(25, 25 + a[24])], cities: [...a.slice(31, 31 + a[30])] };
  if (!a[K.OVER]) o.turn = a[K.TURN];
  o.decks = [0, 1, 2].map((l) => [...a.slice(a[K.DPOS + l], a[K.DEND + l])].sort((x, y) => x - y));
  o.players = Array.from({ length: n }, (x, i) => { const p = K.P0 + i * K.PS; return [...a.slice(p, p + 14), ...a.slice(p + 14, p + 14 + a[p + K.NRES]), a[p + 17], a[p + 18]]; });
  return o;
}
function code(act) {
  if (act.t === 'buy') return act.id;
  if (act.t === 'take') return K.TAKE + act.g.reduce((m, k) => m | (1 << k), 0);
  if (act.t === 'take2') return K.TAKE2 + act.c;
  if (act.t === 'reserve') return act.deck ? K.RESDECK + act.deck - 1 : K.RESERVE + act.id;
  return K.PASS;
}
function rulesCheck(want, spoil) {
  let n = 0, buys = 0, res = 0, disc = 0, nob = 0, ends = 0;
  for (let g = 0; n < want; g++) {
    const [np, cities] = TABLES[g % TABLES.length], rng = mulberry(4000 + g);
    let s = E.setup(np, { cities }, rng, null);
    while (!s.over && n < want) {
      const seat = s.turn, legal = E.legal(s, seat);
      const good = legal.filter((x) => x.t === 'buy'), pick = (l) => l[Math.floor(rng() * l.length)];
      const r = rng(), act = r < 0.45 && good.length ? pick(good) : r < 0.6 ? pick(legal) : B.decide(E.view(s, seat), seat, 'medium', rng);
      const a = full(s), before = Int16Array.from(a);
      K.seed(1 + Math.floor(rng() * 1e9));
      K.applyAct(a, seat, code(act), Brain.W0, true);
      if (spoil) spoil(a, act, seat);
      // the fast rules drew a card at random: put that same card on top of the real deck
      for (let l = 0; l < 3; l++) if (a[K.DPOS + l] > before[K.DPOS + l]) {
        const left = new Set(a.slice(a[K.DPOS + l], a[K.DEND + l])), got = s.decks[l].findIndex((id) => !left.has(id));
        s.decks[l].unshift(s.decks[l].splice(got, 1)[0]);
      }
      let x = E.apply(s, seat, act);
      if (x.phase === 'discard') {   // the same gems back as the fast rules chose
        const p = K.P0 + seat * K.PS; disc++;
        x = E.apply(x, seat, { t: 'discard', g: x.players[seat].gems.map((c, k) => c - a[p + k]) });
      }
      if (x.phase === 'noble' || x.phase === 'city') { x = E.apply(x, seat, { t: x.phase, id: x.nobleChoice[0] }); nob++; }
      assert.deepEqual(look(a), look(full(x)), `seed ${g}, ${JSON.stringify(act)}`);
      if (x.over) { ends++; const w = x.result.winners; for (let i = 0; i < np; i++) assert.equal(K.share(a, i), w.includes(i) ? 1 / w.length : 0, 'winner, seed ' + g); }
      n++; if (act.t === 'buy') buys++; if (act.t === 'reserve') res++;
      s = x;
    }
  }
  return `${n} positions (${buys} buys, ${res} reserves, ${disc} returns, ${nob} choices of noble or city, ${ends} ends)`;
}
t('fast rules equal the site\'s engine', () => rulesCheck(WANT));
t('self-check: a rule broken on purpose is seen', () => {
  assert.throws(() => rulesCheck(400, (a, act, seat) => { if (act.t === 'reserve') a[K.P0 + seat * K.PS + 5]++; }));
  assert.throws(() => rulesCheck(400, (a, act, seat) => { if (act.t === 'buy') a[K.P0 + seat * K.PS + K.PT]++; }));
});

// -------------------------------------------------------------------------------- 2. what it may know
// another world that looks the same from this seat: decks shuffled, face-down reserves swapped with the deck
function scramble(s, seat, rng) {
  const x = clone(s);
  for (const d of x.decks) for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  x.players.forEach((p, i) => { if (i !== seat) p.reserved.forEach((r) => {
    const d = x.decks[CARDS[r.id].level - 1];
    if (r.blind && d.length) { const j = Math.floor(rng() * d.length); [r.id, d[j]] = [d[j], r.id]; }
  }); });
  return x;
}
// positions where a rival holds a card taken face down
function positions(np, cities, count) {
  const out = [];
  for (let g = 0; out.length < count; g++) {
    const rng = mulberry(8100 + g * 101 + np * 7 + (cities ? 3 : 0));
    let s = E.setup(np, { cities }, rng, null);
    while (!s.over && out.length < count) {
      const seat = s.turn;
      if ((s.phase === 'main' || s.phase === 'discard') && s.players.some((p, i) => i !== seat && p.reserved.some((r) => r.blind)) && rng() < 0.15) out.push(clone(s));
      const l = [3, 2, 1].find((k) => s.decks[k - 1].length);
      const a = s.phase === 'main' && s.players[seat].reserved.length < 3 && l && rng() < 0.2 ? { t: 'reserve', deck: l } : B.decide(E.view(s, seat), seat, 'medium', rng);
      s = E.apply(s, seat, a);
    }
  }
  return out;
}
const all = TABLES.slice(0, 5).flatMap(([n, c]) => positions(n, c, 16));
// how many answers change, or whose question differs, when only hidden cards change
function changed(ask, answer) {
  let d = 0;
  all.forEach((s, i) => {
    const seat = s.turn, x = scramble(s, seat, mulberry(77 + i)), q = JSON.stringify(ask(s, seat)), r = JSON.stringify(ask(x, seat));
    if (q !== r || JSON.stringify(answer(JSON.parse(q), seat, mulberry(9000 + i))) !== JSON.stringify(answer(JSON.parse(r), seat, mulberry(9000 + i)))) d++;
  });
  return d;
}
const view = (s, seat) => E.view(s, seat), me = S.make({ sims: 200 });
for (const deep of ['flat', 'me', 'all']) t(`hidden cards never change its move (${deep})`, () => { assert.equal(changed(view, S.make({ sims: 200, deep })), 0); return `0 of ${all.length}`; });
// planted peeks: a hall that forgets to hide, and a computer that uses it
const leak = {
  'the next card of a deck': (s, seat) => Object.assign(view(s, seat), { next: s.decks.map((d) => d[0]) }),
  'the order of the decks': (s, seat) => Object.assign(view(s, seat), { decks: s.decks }),
  'a rival\'s face-down card': (s, seat) => { const v = view(s, seat); v.players.forEach((p, i) => p.reserved.forEach((r, j) => { r.id = s.players[i].reserved[j].id; })); return v; },
};
for (const k of Object.keys(leak)) t('planted peek is caught: ' + k, () => { const d = changed(leak[k], me); assert.ok(d > all.length / 2, d + ' of ' + all.length); return d + ' of ' + all.length; });
t('planted peek is caught by its moves alone: a rival\'s face-down card', () => {
  let d = 0;
  all.forEach((s, i) => { const seat = s.turn, x = scramble(s, seat, mulberry(77 + i)), f = leak['a rival\'s face-down card']; if (JSON.stringify(me(f(s, seat), seat, mulberry(9000 + i))) !== JSON.stringify(me(f(x, seat), seat, mulberry(9000 + i)))) d++; });
  assert.ok(d > 0); return d + ' of ' + all.length + ' moves changed';
});
t('made-up deals are possible and differ', () => {
  let same = 0, n = 0;
  all.forEach((s, i) => {
    const seat = s.turn, a = K.fromView(E.view(s, seat), seat), pool = [0, 1, 2].map((l) => new Set(s.decks[l]));
    s.players.forEach((p, q) => { if (q !== seat) p.reserved.forEach((r) => { if (r.blind) pool[CARDS[r.id].level - 1].add(r.id); }); });
    for (let w = 0; w < 20; w++) {
      const b = Int16Array.from(a); K.seed(500 + i * 40 + w); K.dealBlind(b);
      const made = [new Set(), new Set(), new Set()]; let hit = true;
      for (let l = 0; l < 3; l++) { const d = b.slice(b[K.DPOS + l], b[K.DEND + l]); assert.equal(d.length, s.decks[l].length, 'deck size'); d.forEach((id) => made[l].add(id)); }
      s.players.forEach((p, q) => p.reserved.forEach((r, j) => {
        const id = b[K.P0 + q * K.PS + K.RES + j];
        assert.equal(CARDS[id].level, CARDS[r.id].level, 'level');
        if (q === seat || !r.blind) assert.equal(id, r.id, 'a known card'); else { assert.ok(!made[r.id >= 0 ? CARDS[id].level - 1 : 0].has(id), 'twice'); made[CARDS[id].level - 1].add(id); if (id !== r.id) hit = false; }
      }));
      for (let l = 0; l < 3; l++) assert.deepEqual([...made[l]].sort((x, y) => x - y), [...pool[l]].sort((x, y) => x - y), 'cards nobody has seen');
      n++; if (hit) same++;
    }
  });
  assert.ok(same < n * 0.3, 'it guesses the real face-down cards too often: ' + same + ' of ' + n);
  return `${n} deals, the real face-down cards guessed in ${same}`;
});
console.log(pass + ' passed' + (fail ? ', ' + fail + ' FAILED' : ''));
if (fail) process.exit(1);
