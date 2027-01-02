// Proves the tests are not vacuous: copies the game into a temp folder, breaks one rule at a time,
// runs the test suites and expects them to FAIL. Run: node tools/mutants.js
const fs = require('fs'), path = require('path'), os = require('os');
const { spawnSync } = require('child_process');
const root = path.join(__dirname, '..');
const MUTANTS = [
  ['2 players get 5 gems, not 4', 'js/cards.js', 'GEMS_BY_PLAYERS = { 2: 4', 'GEMS_BY_PLAYERS = { 2: 5'],
  ['take 2 allowed with only 3 in the bank', 'js/engine.js', 'if (s.bank[k] < 4) throw', 'if (s.bank[k] < 3) throw'],
  ['4 reserved cards allowed', 'js/engine.js', 'if (p.reserved.length >= MAX_RESERVED) throw', 'if (p.reserved.length > MAX_RESERVED) throw'],
  ['11 gems allowed', 'js/engine.js', 'if (tokens(p) > MAX_TOKENS) { s.phase', 'if (tokens(p) > MAX_TOKENS + 1) { s.phase'],
  ['game ends at once, no final round', 'js/engine.js', 'if (s.finalRound && next === s.start)', 'if (s.finalRound)'],
  ['tie-break: more cards wins', 'js/engine.js', 'b.points - a.points || a.cards - b.cards', 'b.points - a.points || b.cards - a.cards'],
  ['blind reserves visible to others', 'js/engine.js', "(r.blind && i !== seat && !s.over) ?", '(false) ?'],
  ['Cities "other colour" may reuse a named colour', 'js/engine.js', 'c.req[k] === 0 && x >= c.other', 'x >= c.other'],
  ['turns-to-afford ignores the 10-gem cap', 'js/engine.js', '(shortTotal - gold) > MAX_TOKENS) return Infinity', '(shortTotal - gold) > 99) return Infinity'],
];
// The Expert: js/expert.js, with its own tests only (SP_EXPERT = the broken copy)
const EXPERT = [
  ['nothing broken', '', ''],
  ['seats swapped', '[v.start, 1 - v.start]', '[1 - v.start, v.start]'],
  ['hidden reserve keeps view order', 'for (const c of CARDS) if (c.level === l && unseen.has(c.id))', 'for (const c of CARDS.slice().sort(() => Math.random() - 0.5)) if (c.level === l && unseen.has(c.id))'],
  ['nobles not by slot', 'slots.map(n => (v.nobles.includes(n) ? noble[n] : -1))', 'pad(v.nobles.map(n => noble[n]), 3, -1)'],
  ['deck size wrong', 'n - v.deckSizes[l]', 'n - v.deckSizes[l] - 1'],
  ['blind mark lost', 'r.blind ? 1 : 0', '0'],
  ['final round lost', 'v.finalRound ? 1 : 0', '0'],
  ['gold step not told', 'step ? 3 :', 'step ? 0 :'],
  ['extra gold dropped', 'm.pay[b - 70]--; m.gold++;', 'break;'],
  ['cards not checked', "throw new Error('expert: the card lists differ')", ''],
  ['after a failed load it never tries again', 'w = null; loading = null; ids = null;', 'w = null; ids = null;'],
  ['offered for any target', '(o.target || 15) === 15', 'true'],
  ['an unknown answer passes', "if (a === 66) return { t: 'pass' };", "return { t: 'pass' };"],
  ['take pair off by one', 'PAIRS[a - 10]', 'PAIRS[(a - 9) % 10]'],
  ['a stalled download waits for ever', "fail(new Error('expert: no answer')), ms)", '{}, ms)'],
  ['a slow download counts as stalled', 'if (x) x.arm(); return;', 'return;'],
  ['every step gets a whole new clock', 'spent += performance.now() - t0;', ''],
  ['the clock is never set back', 'turn = key; spent = 0;', 'turn = key;'],
  ['after an undo the clock has already run', " || v.phase === 'main'", ''],
];
let caught = 0;
for (const [label, file, from, to] of MUTANTS) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-mut-'));
  for (const d of ['js', 'tests', 'tools']) fs.cpSync(path.join(root, d), path.join(dir, d), { recursive: true });
  const f = path.join(dir, file), src = fs.readFileSync(f, 'utf8');
  if (!src.includes(from)) { console.log('  MISSING  ' + label + ' (pattern not found)'); process.exitCode = 1; continue; }
  fs.writeFileSync(f, src.replace(from, to));
  const a = spawnSync(process.execPath, [path.join(dir, 'tests/engine.test.js')], { encoding: 'utf8', timeout: 300000 });
  const b = a.status === 0 ? spawnSync(process.execPath, [path.join(dir, 'tests/online.test.mjs')], { encoding: 'utf8', timeout: 300000 }) : { status: 1 };
  const failed = a.status !== 0 || b.status !== 0;
  const which = (a.stdout + (a.stderr || '')).match(/AssertionError[^\n]*|Error: [^\n]*/);
  console.log((failed ? '  CAUGHT   ' : '  MISSED   ') + label + (which ? '  <- ' + which[0].slice(0, 90) : ''));
  if (failed) caught++; else process.exitCode = 1;
  fs.rmSync(dir, { recursive: true, force: true });
}
const xdir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-mutx-'));
fs.cpSync(path.join(root, 'js'), path.join(xdir, 'js'), { recursive: true });
const xsrc = fs.readFileSync(path.join(root, 'js/expert.js'), 'utf8').replace(/\r\n/g, '\n'), copy = path.join(xdir, 'js/expert.js');
for (const [label, from, to] of EXPERT) {
  if (from && xsrc.split(from).length !== 2) { console.log('  MISSING  Expert: ' + label + ' (pattern not found once)'); process.exitCode = 1; continue; }
  fs.writeFileSync(copy, from ? xsrc.replace(from, () => to) : xsrc);
  const r = spawnSync(process.execPath, ['--test', '--test-timeout=60000', path.join(root, 'tests/expert.test.mjs')], { encoding: 'utf8', timeout: 150000, env: { ...process.env, SP_EXPERT: copy } });
  if (!from) { if (r.status) { console.log('the Expert tests fail with nothing broken'); process.exit(1); } continue; }
  console.log((r.status ? '  CAUGHT   ' : '  MISSED   ') + 'Expert: ' + label);
  if (r.status) caught++; else process.exitCode = 1;
}
fs.rmSync(xdir, { recursive: true, force: true });
console.log(caught + ' of ' + (MUTANTS.length + EXPERT.length - 1) + ' broken engines caught by the tests');
