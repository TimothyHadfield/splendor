/* Bridge between our Splendor engine and splendor-puffer. Experiment only: see docs/puffer-plan.md.
   splendor-puffer runs beside us in tests/puffer-server.py, on GitHub Actions only; nothing of it is in this repo.

   It is only ever given `E.view(state, seat)`: where the view hides something (deck order, a rival's face-down reserve)
   its table is filled with the lowest-numbered cards that could be there, so the real ones can't reach it.
   Their player 0 is the one who started. Their turn is cut into small steps (gold payment, one returned gem at a time,
   choice of noble); ours is one action, so a few questions may make one answer. */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
const require = createRequire(import.meta.url);
export const E = require('../js/engine.js');
export const { CARDS, NOBLES } = require('../js/cards.js');

const TRIPLES = [], PAIRS = [], SIZE = [40, 30, 20];
for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) { PAIRS.push([a, b]); for (let c = b + 1; c < 5; c++) TRIPLES.push([a, b, c]); }
const at = (list, g) => list.findIndex(x => x.join() === g.slice().sort((p, q) => p - q).join());

export async function start(python, server, root) {
  const p = spawn(python, [server, root], { stdio: ['pipe', 'pipe', 'inherit'] });
  const wait = [];
  let dead = null;
  p.on('exit', c => { dead = new Error('the puffer process ended (' + c + ')'); while (wait.length) wait.shift().no(dead); });
  createInterface({ input: p.stdout }).on('line', l => { const w = wait.shift(), r = JSON.parse(l); if (r.error) w.no(new Error('puffer: ' + r.error)); else w.ok(r); });
  const ask = q => dead ? Promise.reject(dead) : new Promise((ok, no) => { wait.push({ ok, no }); p.stdin.write(JSON.stringify(q) + '\n'); });
  const hello = await ask({ op: 'hello' });
  // card and noble numbers, matched by what is printed on them
  const key = (l, b, pt, c) => [l, b, pt, ...c].join();
  const theirs = new Map(hello.cards.map(c => [key(c.tier + 1, c.color, c.points, c.cost), c.id]));
  const nob = new Map(hello.nobles.map(n => [n.points + ':' + n.req.join(), n.id]));
  const card = CARDS.map(c => theirs.get(key(c.level, c.bonus, c.points, c.cost))), noble = NOBLES.map(n => nob.get(n.points + ':' + n.req.join()));
  if (theirs.size !== 90 || new Set(card).size !== 90 || card.includes(undefined)) throw new Error('bridge: the card lists differ');
  if (nob.size !== 10 || new Set(noble).size !== 10 || noble.includes(undefined)) throw new Error('bridge: the nobles differ');
  return { ask, hello, card, noble, stop: () => p.stdin.end() };
}

/** What their table must hold for a view. `slots`: the three nobles in the order they lay at the start of the game. */
export function toPuffer(v, slots, { card, noble }, phase) {
  const order = [v.start, 1 - v.start], unseen = new Set(CARDS.map(c => c.id)), see = id => { if (id !== null) unseen.delete(id); };
  v.market.forEach(r => r.forEach(see));
  v.players.forEach(p => { p.cards.forEach(see); p.reserved.forEach(r => see(r.id)); });
  const draw = l => { for (const c of CARDS) if (c.level === l && unseen.has(c.id)) { unseen.delete(c.id); return c.id; } throw new Error('bridge: no card left for level ' + l); };
  const players = order.map(i => {
    const p = v.players[i], res = p.reserved.map(r => card[r.id === null ? draw(r.level) : r.id]);
    return { gems: p.gems, bonuses: p.bonus, points: p.points, purchased: p.cards.map(c => card[c]), reserved: res, num_reserved: res.length,
      reserved_blind: [0, 1, 2].map(k => (p.reserved[k] && p.reserved[k].blind ? 1 : 0)), nobles_claimed: p.nobles.map(n => noble[n]) };
  });
  const top = SIZE.map((n, l) => n - v.deckSizes[l]);
  const decks = [1, 2, 3].map((l, k) => { // places already dealt hold any card of the level; the rest the unseen ones in order
    const first = card[CARDS.find(c => c.level === l).id], d = new Array(top[k]).fill(first);
    while (d.length < SIZE[k]) d.push(card[draw(l)]);
    return d;
  });
  if (unseen.size) throw new Error('bridge: ' + unseen.size + ' cards unaccounted for');
  return Object.assign({
    bank: v.bank, board: v.market.map(r => r.map(c => (c === null ? -1 : card[c]))), decks, deck_top: top,
    nobles: slots.map(n => (v.nobles.includes(n) ? noble[n] : -1)), players, current_player: order.indexOf(v.turn), learner_seat: 0,
    phase: { main: 0, discard: 1, noble: 2 }[v.phase], pending_buy_action: -1, pending_pay: [0, 0, 0, 0, 0], pending_gold: 0,
    half_turns: Math.min(v.turns, 199), final_round: v.finalRound ? 1 : 0, done: v.over ? 1 : 0, learner_steps: 0,
  }, phase || {});
}

/** Cheapest payment of a card and how many coloured gems could still be replaced by gold. */
function payment(p, id) {
  const need = CARDS[id].cost.map((c, k) => Math.max(0, c - p.bonus[k])), pay = need.map((n, k) => Math.min(n, p.gems[k]));
  return { need, pay, gold: need.reduce((a, n, k) => a + n - pay[k], 0) };
}

/** Their number for one of our main actions. */
export function toAction(v, a) {
  const p = v.players[v.turn], face = id => { for (let l = 0; l < 3; l++) { const i = v.market[l].indexOf(id); if (i >= 0) return l * 4 + i; } return -1; };
  if (a.t === 'take') return a.g.length === 3 ? at(TRIPLES, a.g) : a.g.length === 2 ? 10 + at(PAIRS, a.g) : 20 + a.g[0];
  if (a.t === 'take2') return 25 + a.c;
  if (a.t === 'buy') { const r = p.reserved.findIndex(x => x.id === a.id); return r >= 0 ? 42 + r : 30 + face(a.id); }
  if (a.t === 'reserve') return a.deck ? 56 + a.deck : 45 + face(a.id);
  if (a.t === 'pass') return 66;
  throw new Error('bridge: unknown action ' + a.t);
}
/** One of our whole actions as their steps (for `check`). */
export function toSteps(v, a, slots) {
  if (a.t === 'noble') return [67 + slots.indexOf(a.id)];
  if (a.t === 'discard') return a.g.flatMap((n, c) => new Array(n).fill(60 + c));
  const first = toAction(v, a);
  if (a.t !== 'buy') return [first];
  const p = v.players[v.turn], m = payment(p, a.id), pay = a.pay || [...m.pay, m.gold], out = [first];
  let left = p.gems[5] - m.gold, sum = m.pay.reduce((x, y) => x + y, 0);
  if (Math.min(left, sum) <= 0) return out;
  for (let c = 0; c < 5; c++) for (let i = pay[c]; i < m.pay[c]; i++) { out.push(70 + c); left--; sum--; }
  if (Math.min(left, sum) > 0) out.push(75);
  return out;
}

/** splendor-puffer's move for a view: one of our actions. sims 0 = the net alone. */
export async function choose(px, v, slots, sims, seed) {
  const p = v.players[v.turn], ask = async phase => (await px.ask({ op: 'act', state: toPuffer(v, slots, px, phase), sims, seed: String(seed) })).a;
  const bad = a => new Error(`bridge: unexpected answer ${a} in phase ${v.phase}`);
  if (v.phase === 'noble') { const a = await ask(); if (!(a >= 67 && a <= 69)) throw bad(a); return { t: 'noble', id: slots[a - 67] }; }
  if (v.phase === 'discard') {
    const g = [0, 0, 0, 0, 0, 0], w = JSON.parse(JSON.stringify(v)), q = w.players[w.turn];
    while (E.tokens(q) > 10) {
      const a = (await px.ask({ op: 'act', state: toPuffer(w, slots, px), sims, seed: String(seed) })).a, c = a - 60;
      if (!(c >= 0 && c < 6 && q.gems[c] > 0)) throw bad(a);
      q.gems[c]--; w.bank[c]++; g[c]++;
    }
    return { t: 'discard', g };
  }
  const a = await ask();
  if (a < 10) return { t: 'take', g: TRIPLES[a] };
  if (a < 20) return { t: 'take', g: PAIRS[a - 10] };
  if (a < 25) return { t: 'take', g: [a - 20] };
  if (a < 30) return { t: 'take2', c: a - 25 };
  if (a < 45) {
    const id = a < 42 ? v.market[(a - 30) >> 2][(a - 30) & 3] : p.reserved[a - 42].id, m = payment(p, id);
    for (;;) { // pay with more gold than needed?
      if (Math.min(p.gems[5] - m.gold, m.pay.reduce((x, y) => x + y, 0)) <= 0) break;
      const b = await ask({ phase: 3, pending_buy_action: a, pending_pay: m.pay, pending_gold: m.gold });
      if (b === 75) break;
      if (!(b >= 70 && b < 75 && m.pay[b - 70] > 0)) throw bad(b);
      m.pay[b - 70]--; m.gold++;
    }
    return { t: 'buy', id, pay: [...m.pay, m.gold] };
  }
  if (a < 57) return { t: 'reserve', id: v.market[(a - 45) >> 2][(a - 45) & 3] };
  if (a < 60) return { t: 'reserve', deck: a - 56 };
  if (a === 66) return { t: 'pass' };
  throw bad(a);
}
