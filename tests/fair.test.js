// Fair play: the Hard computer's choice must not change when something hidden from its seat changes
// (the order of the decks, which cards sit in the other players' blind reserves). Base game and Cities, 2-4 players.
// node tests/fair.test.js   (about 1 minute)
// Self-check: a deliberately peeking computer (looks at the top of a deck) must be caught by the same test,
// so the test can't pass vacuously.
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const B = require(process.env.BOTS ? require('path').resolve(process.env.BOTS) : '../js/bots.js');
const { CARDS } = require('../js/cards.js');
const { mulberry } = require('../tools/measure.js');

if (B.SEARCH) B.SEARCH.maxMs = 0; // fixed work only, so the clock can't change a decision
let pass = 0, fail = 0;
function t(label, fn) { try { fn(); pass++; console.log('  PASS  ' + label); } catch (e) { fail++; console.log('  FAIL  ' + label + ' :: ' + e.message.split('\n')[0]); } }
const clone = x => JSON.parse(JSON.stringify(x));

// Same seat, same view, different hidden facts: reshuffle every deck and swap each rival blind reserve with an
// unseen deck card of the same level.
function scramble(s, seat, rng) {
  const x = clone(s);
  for (const d of x.decks) for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  x.players.forEach((p, i) => {
    if (i === seat) return;
    p.reserved.forEach(r => {
      if (!r.blind) return;
      const lvl = CARDS[r.id].level - 1, d = x.decks[lvl];
      if (!d.length) return;
      const j = Math.floor(rng() * d.length);
      [r.id, d[j]] = [d[j], r.id];
    });
  });
  return x;
}

// positions where the Hard seat is to move and a rival holds at least one blind reserve
function positions(n, cities, count, seed) {
  const out = [];
  for (let g = 0; out.length < count && g < 40; g++) {
    const rng = mulberry(seed + g * 101);
    let s = E.setup(n, { cities }, rng, null);
    while (!s.over && out.length < count) {
      const seat = s.turn;
      if (seat === 0 && s.phase === 'main' && s.players.some((p, i) => i !== 0 && p.reserved.some(r => r.blind)) && rng() < 0.35) out.push(clone(s));
      let a;
      if (seat !== 0 && s.phase === 'main' && s.players[seat].reserved.length < 3 && rng() < 0.25) {
        const l = [3, 2, 1].find(k => s.decks[k - 1].length);
        a = l ? { t: 'reserve', deck: l } : null;
      }
      if (!a) a = B.decide(E.view(s, seat), seat, seat === 0 ? 'medium' : 'medium', rng);
      s = E.apply(s, seat, a);
    }
  }
  return out;
}

function sameUnderHidden(decide, list) {
  let differ = 0;
  list.forEach((s, i) => {
    const seat = s.turn, x = scramble(s, seat, mulberry(77 + i));
    assert.deepEqual(E.view(x, seat), E.view(s, seat), 'the scramble changed something the seat can see');
    const a = JSON.stringify(decide(s, seat, mulberry(9000 + i)));
    const b = JSON.stringify(decide(x, seat, mulberry(9000 + i)));
    if (a !== b) differ++;
  });
  return differ;
}

const hard = (s, seat, rng) => B.decide(E.view(s, seat), seat, 'hard', rng);
// a cheat that peeks at the top card of the level-1 deck (only used to prove the test can catch peeking)
const peeker = (s, seat, rng) => { const top = s.decks[0][0]; const a = hard(s, seat, rng); return top % 2 ? a : { t: 'peek', top }; };

const sets = [[2, false, 'base 2 players'], [3, false, 'base 3 players'], [4, false, 'base 4 players'], [2, true, 'Cities 2 players'], [3, true, 'Cities 3 players']];
const all = [];
for (const [n, cities, label] of sets) {
  const list = positions(n, cities, 6, 500 + n * 10 + (cities ? 5 : 0));
  all.push(...list);
  t('Hard ignores hidden cards: ' + label + ' (' + list.length + ' positions with a rival blind reserve)', () => {
    assert.ok(list.length >= 4, 'only ' + list.length + ' positions found');
    const d = sameUnderHidden(hard, list);
    assert.equal(d, 0, d + ' decisions changed with the hidden cards');
  });
}
t('self-check: a computer that peeks at the deck is caught', () => {
  assert.ok(sameUnderHidden(peeker, all.slice(0, 12)) > 0, 'peeking went unnoticed');
});
console.log(pass + ' passed' + (fail ? ', ' + fail + ' FAILED' : ''));
if (fail) process.exit(1);
