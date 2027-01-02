/* The "Expert" level: splendor-puffer (see NOTICE), a trained net with a small search. Two players, base game to 15 points
   only. Nothing of it is loaded until the level is picked. It runs in js/expert-worker.js.

   It is only ever told what its own seat may see: every question is filled from E.view(state, seat). Where the view hides
   something (the order of the decks, your card reserved unseen) its table gets the lowest-numbered cards that could be
   there, so the real ones cannot reach it; its search then deals the unseen cards at random for every try.
   Its turn is cut into small steps (gold payment, one returned gem at a time, which noble); ours is one action, so a few
   questions may make one answer. It never falls back to another level: a failure is an error the page shows. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./cards.js'), require('./engine.js'));
  else root.SpExpert = factory(root.SpCards, root.SpEngine);
})(typeof self !== 'undefined' ? self : this, function (Cards, E) {
  'use strict';
  const { CARDS, NOBLES } = Cards;
  const TRIES = 128;                                // the measured number of tries a step (docs/puffer-plan.md)
  const MEASURED = { score: 81.3, games: 800 };     // against Hard (the same file)
  const TURN_MS = 1800;                             // thinking time for a whole turn, all its steps together
  const STEP_MS = 20000;                            // no answer after this long = broken
  const QUIET_MS = 20000;                           // loading: not a byte for this long = broken (a slow download may take its time)
  const WORKER = 'js/expert-worker.js?v=1';
  const BYTES = 354, SIZE = [40, 30, 20], TRIPLES = [], PAIRS = [];
  for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) { PAIRS.push([a, b]); for (let c = b + 1; c < 5; c++) TRIPLES.push([a, b, c]); }

  /** The only games it knows. */
  const fits = o => o.players === 2 && !o.cities && !o.module && (o.target || 15) === 15;

  /** Its numbers for our cards and nobles, matched by what is printed on them. `t`: the program's own lists. */
  function numbers(t) {
    const list = (from, n, w) => Array.from({ length: n }, (_, i) => Array.from(t.slice(from + i * w, from + (i + 1) * w)).join());
    const cards = list(0, 90, 8), nobles = list(720, 10, 6);
    const card = CARDS.map(c => cards.indexOf([c.level, c.bonus, c.points, ...c.cost].join())), noble = NOBLES.map(n => nobles.indexOf([n.points, ...n.req].join()));
    if (new Set(card).size !== 90 || card.includes(-1) || new Set(noble).size !== 10 || noble.includes(-1)) throw new Error('expert: the card lists differ');
    return { card, noble };
  }

  /** What its table must hold for a view, as bytes in the order set_table() in tools/expert-player.c reads them.
      `slots`: the three nobles as they lay at the start of the game. `step`: { buy, pay, gold } while it chooses a payment. */
  function toBytes(v, slots, ids, step) {
    const { card, noble } = ids, order = [v.start, 1 - v.start], unseen = new Set(CARDS.map(c => c.id)), see = id => { if (id !== null) unseen.delete(id); };
    v.market.forEach(r => r.forEach(see));
    v.players.forEach(p => { p.cards.forEach(see); p.reserved.forEach(r => see(r.id)); });
    const draw = l => { for (const c of CARDS) if (c.level === l && unseen.has(c.id)) { unseen.delete(c.id); return c.id; } throw new Error('expert: no card left for level ' + l); };
    const pad = (a, n, x) => { a = a.slice(0, n); while (a.length < n) a.push(x); return a; };
    const players = order.map(i => {
      const p = v.players[i], res = p.reserved.map(r => card[r.id === null ? draw(r.level) : r.id]);
      return [...p.gems, ...p.bonus, p.points, p.cards.length, ...pad(p.cards.map(c => card[c]), 90, 0), res.length, ...pad(res, 3, -1),
        ...pad(p.reserved.map(r => (r.blind ? 1 : 0)), 3, 0), p.nobles.length, ...pad(p.nobles.map(n => noble[n]), 3, -1)];
    });
    const top = SIZE.map((n, l) => n - v.deckSizes[l]);
    const decks = [1, 2, 3].map((l, k) => {         // places already dealt hold any card of the level; the rest the unseen ones in order
      const d = new Array(top[k]).fill(card[CARDS.find(c => c.level === l).id]);
      while (d.length < SIZE[k]) d.push(card[draw(l)]);
      return d;
    });
    if (unseen.size) throw new Error('expert: ' + unseen.size + ' cards unaccounted for');
    const out = [...v.bank, ...slots.map(n => (v.nobles.includes(n) ? noble[n] : -1)), ...top, ...v.market.flatMap(r => pad(r.map(c => (c === null ? -1 : card[c])), 4, -1)),
      ...decks.flat(), ...players.flat(), order.indexOf(v.turn), step ? 3 : { main: 0, discard: 1, noble: 2 }[v.phase], step ? step.buy : -1,
      ...(step ? step.pay : [0, 0, 0, 0, 0]), step ? step.gold : 0, Math.min(v.turns, 199), v.finalRound ? 1 : 0, v.over ? 1 : 0];
    if (out.length !== BYTES || out.some(x => !Number.isInteger(x))) throw new Error('expert: a broken table');
    return Uint8Array.from(out, x => x & 255);
  }

  /** Cheapest payment of a card, and how much gold that takes. */
  function payment(p, id) {
    const need = CARDS[id].cost.map((c, k) => Math.max(0, c - p.bonus[k])), pay = need.map((n, k) => Math.min(n, p.gems[k]));
    return { pay, gold: need.reduce((a, n, k) => a + n - pay[k], 0) };
  }

  /** One of our actions for the seat to move. ask(bytes) gives the number of its next step. */
  async function decide(v, slots, ids, ask) {
    const p = v.players[v.turn], bad = a => new Error('expert: unexpected answer ' + a + ' in phase ' + v.phase);
    if (v.phase === 'noble') { const a = await ask(toBytes(v, slots, ids)); if (!(a >= 67 && a <= 69)) throw bad(a); return { t: 'noble', id: slots[a - 67] }; }
    if (v.phase === 'discard') {
      const g = [0, 0, 0, 0, 0, 0], w = JSON.parse(JSON.stringify(v)), q = w.players[w.turn];
      while (E.tokens(q) > 10) {
        const a = await ask(toBytes(w, slots, ids)), c = a - 60;
        if (!(c >= 0 && c < 6 && q.gems[c] > 0)) throw bad(a);
        q.gems[c]--; w.bank[c]++; g[c]++;
      }
      return { t: 'discard', g };
    }
    if (v.phase !== 'main') throw new Error('expert: not its game');
    const a = await ask(toBytes(v, slots, ids));
    if (a >= 0 && a < 10) return { t: 'take', g: TRIPLES[a] };
    if (a >= 10 && a < 20) return { t: 'take', g: PAIRS[a - 10] };
    if (a >= 20 && a < 25) return { t: 'take', g: [a - 20] };
    if (a >= 25 && a < 30) return { t: 'take2', c: a - 25 };
    if (a >= 30 && a < 45) {
      const id = a < 42 ? v.market[(a - 30) >> 2][(a - 30) & 3] : (p.reserved[a - 42] || {}).id;
      if (!CARDS[id]) throw bad(a);
      const m = payment(p, id);
      while (Math.min(p.gems[5] - m.gold, m.pay.reduce((x, y) => x + y, 0)) > 0) { // pay with more gold than needed?
        const b = await ask(toBytes(v, slots, ids, { buy: a, pay: m.pay, gold: m.gold }));
        if (b === 75) break;
        if (!(b >= 70 && b < 75 && m.pay[b - 70] > 0)) throw bad(b);
        m.pay[b - 70]--; m.gold++;
      }
      return { t: 'buy', id, pay: [...m.pay, m.gold] };
    }
    if (a >= 45 && a < 57) return { t: 'reserve', id: v.market[(a - 45) >> 2][(a - 45) & 3] };
    if (a >= 57 && a < 60) return { t: 'reserve', deck: a - 56 };
    if (a === 66) return { t: 'pass' };
    throw bad(a);
  }

  const dice = () => { const r = new Uint32Array(2); crypto.getRandomValues(r); return Array.from(r); };

  /** start() makes the worker (tests hand in a pretend one). */
  function create(start, quiet) {
    let w = null, loading = null, ids = null, seq = 0, turn = '', spent = 0;
    const count = { steps: 0, cut: 0 };             // decisions, and how many the clock cut short
    const waiting = new Map();
    function fail(err) {                            // everything waiting fails; the next load() starts afresh
      const all = [...waiting.values()];
      if (w) w.terminate();
      w = null; loading = null; ids = null; waiting.clear();
      all.forEach(x => { clearTimeout(x.timer); x.rej(err); });
    }
    function ask(msg, ms) {
      return new Promise((res, rej) => {
        if (!w) { rej(new Error('expert: not loaded')); return; }
        const id = ++seq;
        const x = { res, rej, arm() { clearTimeout(x.timer); x.timer = setTimeout(() => fail(new Error('expert: no answer')), ms); } };
        x.arm(); waiting.set(id, x);
        w.postMessage(Object.assign({ id }, msg));
      });
    }
    function load() {
      if (loading) return loading;
      try {
        w = start();
        w.onmessage = e => {
          const d = e.data || {}, x = waiting.get(d.id);
          if (d.error) return fail(new Error(d.error));
          if (d.more) { if (x) x.arm(); return; }                // still loading
          if (x) { waiting.delete(d.id); clearTimeout(x.timer); x.res(d); }
        };
        w.onerror = e => { if (e && e.preventDefault) e.preventDefault(); fail(new Error('expert: ' + (e && e.message || 'worker'))); };
      } catch (e) { w = null; return Promise.reject(e); }
      loading = ask({ load: true }, quiet || QUIET_MS).then(d => { try { ids = numbers(d.table); } catch (e) { fail(e); throw e; } return d; });
      return loading;
    }
    /** v: E.view(state, seat) of the seat to move. o (tests): { tries, seed, ms = time for the whole turn } */
    function choose(v, slots, o) {
      o = o || {};
      const key = v.turns + '|' + v.turn, n = o.tries || TRIES, all = o.ms || TURN_MS;
      // returning gems or picking a noble belongs to the turn before it; a main move starts afresh, also after an undo
      if (key !== turn || v.phase === 'main') { turn = key; spent = 0; }
      const step = b => {
        const t0 = performance.now();
        return ask({ b, n, s: o.seed || dice(), ms: Math.max(0, all - spent) }, STEP_MS).then(a => { spent += performance.now() - t0; count.steps++; if (a.n < n) count.cut++; return a.a; });
      };
      return load().then(() => decide(v, slots, ids, step))
        .catch(e => { fail(e); throw e; });
    }
    return { load, choose, count, get ready() { return !!ids; } };
  }

  const page = typeof window !== 'undefined' && typeof Worker !== 'undefined' ? create(() => new Worker(WORKER)) : null;
  /** Load it, and ask the offline worker (sw.js) to keep its files, so the level also works without internet. */
  function load() {
    return page.load().then(d => {
      try { if (d.files && navigator.serviceWorker) navigator.serviceWorker.ready.then(r => { if (r.active) r.active.postMessage({ type: 'pwa:cache', urls: d.files }); }); } catch (e) { /* online play goes on */ }
      d.files = null;
    });
  }
  return { TRIES, MEASURED, fits, numbers, toBytes, decide, create, load, choose: (...a) => page.choose(...a), ready: () => !!page && page.ready };
});
