/* The Expert level (js/expert.js, js/expert-worker.js, js/expert/): node --test tests/expert.test.mjs
   The built program runs here only when EXPERT_RUN=1 (GitHub, expert-check.yml); the rest needs none of it. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { toAction } from './puffer-bridge.mjs';   // the measured player's own numbering
import { X, program } from './expert-program.mjs';
const require = createRequire(import.meta.url), at = f => new URL('../' + f, import.meta.url), read = f => readFileSync(at(f));
const E = require('../js/engine.js'), { CARDS, NOBLES } = require('../js/cards.js'), Bots = require('../js/bots.js');
const RUN = process.env.EXPERT_RUN === '1', rows = JSON.parse(read('tests/expert-positions.json'));
const rng = a => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// a program that knows the cards in another order, and answers what it is told to
const mixed = CARDS.map(c => c.id).reverse(), nmixed = NOBLES.map(n => n.id).reverse();
const table = [...mixed.flatMap(i => [CARDS[i].level, CARDS[i].bonus, CARDS[i].points, ...CARDS[i].cost]), ...nmixed.flatMap(i => [NOBLES[i].points, ...NOBLES[i].req])];
const ids = X.numbers(Int8Array.from(table));
const move = (s, r) => {
  if (s.phase === 'discard') { const g = [0, 0, 0, 0, 0, 0], h = s.players[s.turn].gems.slice(); while (E.tokens({ gems: h }) > 10) { const c = Math.floor(r() * 6); if (h[c]) { h[c]--; g[c]++; } } return { t: 'discard', g }; }
  const l = E.legal(s, s.turn), few = l.filter(a => a.t === 'buy' || (a.t === 'reserve' && a.deck)); return few.length && r() < 0.5 ? few[Math.floor(r() * few.length)] : l[Math.floor(r() * l.length)];
};
const games = function* (n, seed) { for (let g = 0; g < n; g++) { const r = rng(seed + g); let s = E.setup(2, {}, r, null); const slots = s.nobles.slice(); while (!s.over && s.turns < 150) { yield { s, slots, r }; s = E.apply(s, s.turn, move(s, r)); } } };

test('our cards and nobles are matched by what is printed on them', () => {
  CARDS.forEach(c => assert.equal(mixed[ids.card[c.id]], c.id)); NOBLES.forEach(n => assert.equal(nmixed[ids.noble[n.id]], n.id));
  const wrong = table.slice(); wrong[5]++;
  assert.throws(() => X.numbers(Int8Array.from(wrong)), /differ/);
});

test('hidden cards never reach it: another deck order and another unseen reserve give the same bytes', () => {
  let n = 0, blind = 0;
  for (const { s, slots, r } of games(12, 500)) {
    const t = JSON.parse(JSON.stringify(s)), me = s.turn;     // the same table with every hidden card dealt again
    const held = t.players[1 - me].reserved.filter(x => x.blind);
    for (let l = 0; l < 3; l++) {
      const mine = held.filter(x => CARDS[x.id].level === l + 1), pool = t.decks[l].concat(mine.map(x => x.id));
      for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
      mine.forEach(x => { x.id = pool.pop(); }); t.decks[l] = pool;
    }
    if (JSON.stringify(t) !== JSON.stringify(s)) n++; if (held.length) blind++;
    assert.deepEqual(X.toBytes(E.view(t, me), slots, ids), X.toBytes(E.view(s, me), slots, ids));
  }
  assert.ok(n > 300 && blind > 50, `${n} ${blind}`);
});

test('the table it gets is the one on the board', () => {
  for (const { s, slots } of games(4, 900)) {
    const b = Int8Array.from(X.toBytes(E.view(s, s.turn), slots, ids)), o = [s.start, 1 - s.start];
    assert.deepEqual([...b.slice(0, 6)], s.bank);
    slots.forEach((id, i) => assert.equal(b[6 + i], s.nobles.includes(id) ? ids.noble[id] : -1));
    s.decks.forEach((d, l) => assert.equal(b[9 + l], [40, 30, 20][l] - d.length));
    s.market.flat().forEach((id, i) => assert.equal(b[12 + i], id === null ? -1 : ids.card[id]));
    o.forEach((seat, k) => {
      const p = s.players[seat], q = b.slice(114 + 114 * k, 228 + 114 * k);
      assert.deepEqual([...q.slice(0, 13)], [...p.gems, ...p.bonus, p.points, p.cards.length]);
      assert.deepEqual([...q.slice(13, 13 + p.cards.length)], p.cards.map(c => ids.card[c]));
      assert.equal(q[103], p.reserved.length);
      p.reserved.forEach((x, i) => { assert.equal(q[107 + i], x.blind ? 1 : 0); if (seat === s.turn || !x.blind) assert.equal(q[104 + i], ids.card[x.id]); else assert.equal(CARDS[mixed[q[104 + i]]].level, CARDS[x.id].level); });
      assert.equal(q[110], p.nobles.length);
    });
    assert.equal(b[342], o.indexOf(s.turn)); assert.equal(b[343], { main: 0, discard: 1, noble: 2 }[s.phase]);
    assert.deepEqual([...b.slice(350)].map(x => x & 255), [0, s.turns, s.finalRound ? 1 : 0, 0]);
  }
});

test('every number it can answer becomes the right action, legal here; anything else is an error', async () => {
  let n = 0;
  for (const { s, slots } of games(6, 1300)) {
    if (s.phase !== 'main' || s.turns % 5) continue;
    const v = E.view(s, s.turn);
    for (let a = 0; a < 76; a++) {
      let first = true, act = null;
      try { act = await X.decide(v, slots, ids, async () => { if (first) { first = false; return a; } return 75; }); } catch (e) { assert.match(e.message, /unexpected|undefined|null/); continue; }
      const legal = E.legal(s, s.turn).some(l => JSON.stringify(Object.assign({}, l, { pay: 0 })) === JSON.stringify(Object.assign({}, act, { pay: 0 })));
      if (legal) { E.apply(s, s.turn, act); assert.equal(toAction(v, act), a); n++; }
    }
  }
  assert.ok(n > 1000, String(n));
  const s = E.setup(2, {}, rng(1), null);
  for (const a of [60, 67, 70, 75, 76, -1]) await assert.rejects(X.decide(E.view(s, s.turn), s.nobles, ids, async () => a), /unexpected/);
});

test('gems go back one at a time, and gold can replace coloured gems', async () => {
  const s = E.setup(2, {}, rng(3), null), p = s.players[s.turn];
  p.gems = [3, 3, 3, 2, 0, 1]; s.phase = 'discard';
  const ask = []; const a = await X.decide(E.view(s, s.turn), s.nobles, ids, async b => { ask.push(b[114 + 114 * (s.turn === s.start ? 0 : 1)]); return 60; });
  assert.deepEqual(a, { t: 'discard', g: [2, 0, 0, 0, 0, 0] }); assert.deepEqual(ask, [3, 2]);
  s.phase = 'main'; const id = s.market[0][0], c = CARDS[id].cost.findIndex(x => x); p.gems = [...CARDS[id].cost, 2]; let n = 0;
  const b = await X.decide(E.view(s, s.turn), s.nobles, ids, async q => (n++ === 0 ? 30 : n === 2 ? (assert.equal(q[343], 3), 70 + c) : 75));
  assert.equal(b.pay[c], CARDS[id].cost[c] - 1); assert.equal(b.pay[5], 1); E.apply(s, s.turn, b);
});

test('it knows two players, base game to 15 points, nothing else', () => {
  assert.ok(X.fits({ players: 2, cities: false, module: undefined, target: 15 }));
  for (const o of [{ players: 3 }, { players: 2, cities: true }, { players: 2, module: 'posts' }, { players: 2, target: 21 }]) assert.ok(!X.fits(o));
});

test('a failure is an error, and the next load starts afresh', async () => {
  let n = 0;
  const x = X.create(() => { n++; const w = { terminate() {}, postMessage(m) { setTimeout(() => w.onmessage({ data: m.load && n > 1 ? { id: m.id, table } : m.load ? { id: m.id, error: 'file 500' } : { id: m.id, a: 99 } }), 0); } }; return w; });
  await assert.rejects(x.load(), /500/); assert.equal(x.ready, false);
  await x.load(); assert.equal(x.ready, true);
  const s = E.setup(2, {}, rng(5), null);
  await assert.rejects(x.choose(E.view(s, s.turn), s.nobles), /unexpected answer 99/); assert.equal(x.ready, false);
});

test('loading: silence is an error, a slow download that goes on is not', async () => {
  await assert.rejects(X.create(() => ({ terminate() {}, postMessage() {} }), 60).load(), /no answer/);
  let w; const slow = X.create(() => { w = { terminate() {}, postMessage(m) { let n = 0; const t = setInterval(() => { if (n++ < 8) w.onmessage({ data: { id: m.id, more: true } }); else { clearInterval(t); w.onmessage({ data: { id: m.id, table } }); } }, 20); } }; return w; }, 90);
  await slow.load(); assert.equal(slow.ready, true);
});

test('one clock for a whole turn: every step gets what the steps before it left', async () => {
  const ms = []; const x = X.create(() => { const w = { terminate() {}, postMessage(m) { if (m.load) return setTimeout(() => w.onmessage({ data: { id: m.id, table } })); ms.push(m.ms); setTimeout(() => w.onmessage({ data: { id: m.id, a: 60, n: ms.length < 3 ? m.n : 4 } }), 40); } }; return w; });
  const s = E.setup(2, {}, rng(3), null); s.players[s.turn].gems = [4, 3, 3, 2, 1, 0]; s.phase = 'discard';
  await x.choose(E.view(s, s.turn), s.nobles, { ms: 100 });
  assert.equal(ms.length, 3); assert.equal(ms[0], 100); assert.ok(ms[1] <= 65 && ms[1] > 0 && ms[2] < ms[1], ms.join()); assert.deepEqual(x.count, { steps: 3, cut: 1 });
  await x.choose(E.view(s, s.turn), s.nobles, { ms: 100 }); assert.ok(ms[3] < 10, 'still the same turn');
  s.turns++; await x.choose(E.view(s, s.turn), s.nobles, { ms: 100 }); assert.equal(ms[6], 100, 'a new turn');
  const m = E.setup(2, {}, rng(4), null); await x.choose(E.view(m, m.turn), m.nobles, { ms: 100 }).catch(() => {}); const n = ms.length;
  await x.choose(E.view(m, m.turn), m.nobles, { ms: 100 }).catch(() => {}); assert.equal(ms[n], 100, 'the same turn again after an undo');
});

test('the files are the built ones, and the offline list does not find them', () => {
  const sums = read('js/expert/SHA256SUMS').toString().trim().split('\n').map(l => l.trim().split(/\s+/));
  assert.deepEqual(sums.map(s => s[1]).sort(), readdirSync(at('js/expert')).filter(f => f !== 'SHA256SUMS').sort());
  for (const [sum, f] of sums) assert.equal(createHash('sha256').update(read('js/expert/' + f)).digest('hex'), sum, f);
  const js = read('js/expert-worker.js').toString(), at2 = f => sums.find(s => s[1] === f)[0].slice(0, 8);
  assert.ok(js.includes(`'${at2('player.wasm')}-${at2('net.bin')}'`));
  assert.ok(!/player\.wasm|net\.bin/.test(js)); assert.ok(!/player\.wasm|net\.bin/.test(read('js/expert.js').toString() + read('js/app.js') + read('index.html')));
  for (const w of ['Oswin Frans', 'Emscripten authors', 'Rich Felker']) assert.ok(read('NOTICE').toString().includes(w), w);
});

test('the shipped program plays what the measured player played', { skip: !RUN }, async () => {
  const x = program(); let wrong = 0;
  for (const r of rows) { const a = await x.choose(r.v, r.slots, { tries: 128, ms: 1e9, seed: [Math.floor(r.seed / 2 ** 32), r.seed % 2 ** 32] }); if (JSON.stringify(a) !== JSON.stringify(r.a)) wrong++; }
  assert.equal(wrong, 0, `${wrong} of ${rows.length}`);
  assert.ok(rows.length > 150 && ['main', 'discard', 'noble'].every(p => rows.some(r => r.v.phase === p)));
});

test('the shipped program wins clearly against Medium and is only told bytes', { skip: !RUN }, async () => {
  const sent = [], x = program(undefined, sent); let wins = 0;
  for (let g = 0; g < 10; g++) {
    const r = rng(7000 + g); let s = E.setup(2, {}, r, null); const slots = s.nobles.slice();
    while (!s.over) s = E.apply(s, s.turn, s.turn === g % 2 ? await x.choose(E.view(s, s.turn), slots) : Bots.decide(E.view(s, s.turn), s.turn, 'medium', r));
    if (s.result.winners.join() === String(g % 2)) wins++;
  }
  assert.ok(wins >= 8, `${wins} of 10`);
  assert.ok(sent.filter(m => !m.load).every(m => Object.keys(m).sort().join() === 'b,id,ms,n,s' && m.b.length === 354 && m.n === X.TRIES));
});
