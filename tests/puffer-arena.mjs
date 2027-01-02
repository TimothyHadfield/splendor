/* splendor-puffer against our Hard, base game, 2 players. Experiment only: see docs/puffer-plan.md.
     node tests/puffer-arena.mjs check <puffer folder>                         rules and bridge, and that planted mistakes are caught
     node tests/puffer-arena.mjs play <puffer folder|self> <sims> <deals> <seed> <shard> <shards> <out.json>
     node tests/puffer-arena.mjs sum <label> <z> <shard files...>
   sims 0 = the net alone. Hard = js/bots.js as on the site, with its full 600 tries a move and no clock.
   Every deal (cards, nobles, who starts) is played twice with the seats swapped. Both sides get only E.view(state, seat).
   Scores are splendor-puffer's: 1 win, 0.5 shared win, 0 loss; intervals over deals. `self` = Hard on both sides. */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { E, start, toPuffer, toSteps, toAction, choose } from './puffer-bridge.mjs';
const require = createRequire(import.meta.url), here = path.dirname(fileURLToPath(import.meta.url));
const Bots = require('../js/bots.js');
Bots.SEARCH.maxMs = 0; // a fixed amount of work, so a busy machine changes nothing

function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const deal = (seed, d) => E.setup(2, {}, mulberry((seed * 1000003 + d * 7919) | 0), null);
const open = root => start(process.env.PYTHON || 'python', path.join(here, 'puffer-server.py'), root);

/** Any legal action, for odd positions (legal() leaves the gems to give back open). */
function anyMove(s, r) {
  if (s.phase === 'discard') { const g = [0, 0, 0, 0, 0, 0], h = s.players[s.turn].gems.slice(); while (E.tokens({ gems: h }) > 10) { const c = Math.floor(r() * 6); if (h[c]) { h[c]--; g[c]++; } } return { t: 'discard', g }; }
  const l = E.legal(s, s.turn), buy = l.filter(a => a.t === 'buy'), m = buy.length && r() < 0.6 ? buy : l, a = m[Math.floor(r() * m.length)];
  if (a.t === 'buy' && r() < 0.5) { // sometimes pay with more gold than needed
    const p = s.players[s.turn], pay = E.autoPay(p, a.id);
    for (let c = 0; c < 5; c++) if (pay[c] > 0 && pay[5] < p.gems[5]) { pay[c]--; pay[5]++; }
    return { t: 'buy', id: a.id, pay };
  }
  return a;
}

async function check(root) {
  const px = await open(root);
  let bad = 0;
  const fail = m => { console.log('FAIL ' + m); bad++; };
  console.log(`splendor-puffer: ${px.hello.params} weights, checksum ${px.hello.sha.slice(0, 16)}, torch ${px.hello.torch}; all 90 cards and 10 nobles match`);
  const n = { turns: 0, games: 0, hidden: 0, searched: 0, few: 0, noble: 0, discard: 0, gold: 0, blind: 0, own: 0 };
  // Every game is followed on their table with the real decks; after each move both tables must agree.
  // The table made from the VIEW must give the net the same input, and a search the same answer, as the real one.
  for (let g = 0; g < 24 && bad < 5; g++) {
    const r = mulberry(4000 + g), mode = g % 3; // 0 random, 1 Medium, 2 the net itself
    let s = deal(55, g);
    const slots = s.nobles.slice(), all = toPuffer(Object.assign(E.view(s, s.start)), slots, px);
    all.decks = s.decks.map((d, l) => s.market[l].concat(d).map(c => px.card[c])); // real order, their first four places = the table
    await px.ask({ op: 'truth', state: all });
    while (bad < 5 && s.turns < 190) { // their games stop at 200 turns; real ones take about 55
      const v =E.view(s, s.turn), sims = n.turns % 9 === 0 ? 24 : 0;
      const c = await px.ask({ op: 'compare', state: toPuffer(v, slots, px), sims });
      const where = ` (game ${g}, turn ${s.turns}, ${s.phase})`;
      n.turns++; if (c.hidden_differs) n.hidden++;
      if (c.bad.length) fail('tables differ: ' + c.bad.join(', ') + where);
      if (!!c.done !== s.over) fail('end of the game differs' + where);
      if (s.over) {
        const o = [s.start, 1 - s.start], x = o.map((i, k) => [c.points[k], -c.cards[k], i]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
        const win = x.filter(y => y[0] === x[0][0] && y[1] === x[0][1]).map(y => y[2]).sort();
        if (win.join() !== s.result.winners.slice().sort().join()) fail('winner differs' + where);
        break;
      }
      if (!c.same_input) fail('the net would see something else than on the real table' + where);
      if (sims) { n.searched++; if (!c.same_answer) fail('the search answers differently on the real table' + where); }
      if (s.phase === 'main') {
        const ours = E.legal(s, s.turn).map(a => toAction(v, a)).sort((a, b) => a - b).join();
        if (ours !== c.legal.join()) fail(`legal moves differ: ours ${ours} theirs ${c.legal.join()}` + where);
        if (s.bank.slice(0, 5).filter(x => x > 0).length < 3) n.few++;
      } else n[s.phase]++;
      if (v.players[1 - v.turn].reserved.some(x => x.blind)) n.blind++;
      const net = await choose(px, v, slots, 0, 1); // legal in our rules in every position, whoever plays on
      try { E.apply(s, s.turn, net); n.own++; } catch (e) { fail('its move is illegal here: ' + e.message + where); }
      const a = mode === 2 ? net : mode === 1 && r() < 0.9 ? Bots.decide(v, s.turn, 'medium', r) : anyMove(s, r);
      const steps = toSteps(v, a, slots);
      if (steps.some(x => x >= 70 && x < 75)) n.gold++;
      await px.ask({ op: 'step', actions: steps }).catch(e => fail(e.message + where));
      s = E.apply(s, s.turn, a);
    }
    n.games++;
  }
  console.log(`${n.games} whole games, ${n.turns} positions: same table, same legal moves, same input to the net, its move legal on ${n.own}`);
  console.log(`  of these: ${n.few} with fewer than 3 colours left, ${n.discard} gem returns, ${n.noble} noble choices, ${n.gold} payments with extra gold, ${n.blind} with a hidden reserve of the rival`);
  console.log(`  hidden cards really were different on the two tables in ${n.hidden} positions; the search still gave the same answer in ${n.searched} of ${n.searched}`);
  for (const k of ['few', 'discard', 'gold', 'blind', 'hidden']) if (!n[k]) fail('never tested: ' + k);
  // planted mistakes in the table we hand over: the comparison must notice each
  const plants = {
    bank: t => { t.bank = t.bank.slice(); t.bank[0]++; }, seat: t => { t.players.reverse(); }, 'who moves': t => { t.current_player = 1 - t.current_player; },
    'table row': t => { t.board.reverse(); }, nobles: t => { t.nobles.reverse(); }, 'deck size': t => { t.deck_top = t.deck_top.map(x => x - 1); },
  };
  let s = deal(55, 99);
  const slots = s.nobles.slice(), r = mulberry(1), all = toPuffer(E.view(s, s.start), slots, px);
  all.decks = s.decks.map((d, l) => s.market[l].concat(d).map(c => px.card[c]));
  await px.ask({ op: 'truth', state: all });
  for (let i = 0; i < 15; i++) { const v = E.view(s, s.turn), a = anyMove(s, r); await px.ask({ op: 'step', actions: toSteps(v, a, slots) }); s = E.apply(s, s.turn, a); }
  for (const k of Object.keys(plants)) {
    const t = toPuffer(E.view(s, s.turn), slots, px); plants[k](t);
    const c = await px.ask({ op: 'compare', state: t }), hit = c.bad.length > 0;
    console.log(`planted wrong ${k}: ${hit ? 'caught (' + c.bad[0] + ')' : 'NOT caught'}`);
    if (!hit) fail('planted mistake not caught: ' + k);
  }
  px.stop();
  console.log(bad ? 'BRIDGE NOT OK' : 'BRIDGE OK');
  process.exitCode = bad ? 1 : 0;
}

async function play(root, sims, deals, seed, shard, shards, out) {
  const px = root === 'self' ? null : await open(root), rows = [], tm = { puffer: [0, 0, 0], hard: [0, 0, 0] };
  for (let d = shard; d < deals; d += shards) {
    const row = [d];
    for (const mine of [0, 1]) { // the seat splendor-puffer has
      let s = deal(seed, d), n = 0;
      const slots = s.nobles.slice(), rs = [0, 1].map(i => mulberry((seed * 1000003 + d * 7919) * 31 + 7 + i * 101));
      while (!s.over) {
        const seat = s.turn, v = E.view(s, seat), t0 = performance.now(), his = seat === mine;
        const a = his && px ? await choose(px, v, slots, sims, seed * 1000003 + d * 4099 + n) : Bots.decide(v, seat, 'hard', rs[seat]);
        const ms = performance.now() - t0, c = his ? tm.puffer : tm.hard;
        c[0] += ms; c[1]++; c[2] = Math.max(c[2], ms);
        s = E.apply(s, seat, a); // throws on anything illegal
        n++;
      }
      const w = s.result.winners;
      row.push({ score: w.includes(mine) ? 1 / w.length : 0, first: s.start === mine, rounds: s.turns / 2, pts: [s.players[mine].points, s.players[1 - mine].points] });
    }
    rows.push(row);
    writeFileSync(out, JSON.stringify({ deals, seed, sims, shard, shards, rows, tm }));
  }
  if (px) px.stop();
}

function sum(label, z, files) {
  const parts = files.map(f => JSON.parse(readFileSync(f, 'utf8'))), rows = parts.flatMap(p => p.rows), want = parts[0].deals;
  if (rows.length !== want || new Set(rows.map(r => r[0])).size !== want || parts.some(p => p.seed !== parts[0].seed || p.deals !== want || p.sims !== parts[0].sims)) throw new Error(`have ${rows.length} deals of ${want}`);
  const xs = rows.map(r => (r[1].score + r[2].score) / 2), m = xs.reduce((a, b) => a + b, 0) / want;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (want - 1)), se = sd / Math.sqrt(want), pc = x => (100 * x).toFixed(1) + '%';
  const games = rows.flatMap(r => [r[1], r[2]]), n = f => games.filter(f).length, avg = f => games.reduce((a, g) => a + f(g), 0) / games.length, first = games.filter(g => g.first);
  const ms = k => `${(parts.reduce((a, p) => a + p.tm[k][0], 0) / parts.reduce((a, p) => a + p.tm[k][1], 0)).toFixed(1)} ms (longest ${Math.max(...parts.map(p => p.tm[k][2])).toFixed(0)})`;
  console.log(`== ${label}: ${games.length} games, ${want} deals, seed ${parts[0].seed}, ${parts[0].sims} tries a move`);
  console.log(`  wins ${n(g => g.score === 1)}, shared ${n(g => g.score === 0.5)}, losses ${n(g => g.score === 0)} = ${pc(m)} (95% ${pc(m - 1.96 * se)} to ${pc(m + 1.96 * se)}; bar range ${pc(m - z * se)} to ${pc(m + z * se)})`);
  console.log(`  deal spread ${sd.toFixed(3)}; when moving first ${pc(first.reduce((a, g) => a + g.score, 0) / first.length)}; points ${avg(g => g.pts[0]).toFixed(1)} against ${avg(g => g.pts[1]).toFixed(1)}; ${avg(g => g.rounds).toFixed(1)} rounds`);
  console.log(`  time an action: ${ms('puffer')} against Hard ${ms('hard')}`);
  console.log(`  bar (lower end above 50%, z ${z}): ${m - z * se > 0.5 ? 'PASS' : 'NOT PASSED'}`);
}

const [, , cmd, ...a] = process.argv;
if (cmd === 'check') await check(a[0]);
else if (cmd === 'play') await play(a[0], +a[1], +a[2], +a[3], +a[4], +a[5], a[6]);
else if (cmd === 'sum') sum(a[0], +a[1], a.slice(2));
else { console.log('see the top of the file'); process.exitCode = 1; }
