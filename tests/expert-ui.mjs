/* The Expert level in a real page, iPhone size in Safari's engine and laptop size in Chrome:
     node tests/expert-ui.mjs [shots folder]        (ONLY=phone or ONLY=laptop)
   1. nothing of the program is fetched until the level is picked, not even by the offline worker
   2. it is offered for one person against one computer in the base game to 15 points, and nowhere else
   3. when it can't load, the page says so, no other level plays for it, "Try again" and "another level" work
   4. a game: it is asked only on its own turn, with bytes that don't change when the hidden cards do
   5. the program in the page plays what the measured player played (tests/expert-positions.json)
   6. it also plays after a reload without internet */
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
const pw = createRequire(join(homedir(), '.claude/tools/package.json'))('playwright');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), shots = process.argv[2];
const sheet = JSON.parse(readFileSync(join(ROOT, 'tests/expert-positions.json'), 'utf8'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' };
let down = false, noProgram = false, late = 0, got = [];
const mine = p => /js\/expert\/(player|net)/.test(p);
const server = createServer(async (q, r) => {
  if (down) return q.socket.destroy();
  let p = decodeURIComponent(q.url.split('?')[0]).replace(/^\/game/, ''); if (p.endsWith('/')) p += 'index.html';
  got.push(p);
  if (noProgram && mine(p)) { r.writeHead(500); return r.end(); }
  if (late && mine(p)) await new Promise(f => setTimeout(f, late));
  try { const d = await readFile(join(ROOT, p)); r.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' }); r.end(d); } catch (e) { r.writeHead(404); r.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const URL_ = `http://localhost:${server.address().port}/game/`;
let bad = 0;
const ok = (n, good, info) => { if (!good) bad++; console.log((good ? 'ok   ' : 'FAIL ') + n + (info === undefined ? '' : '  ' + JSON.stringify(info))); };
setTimeout(() => { console.log('FAIL out of time'); process.exit(3); }, 400000).unref();

// every message to the Expert's worker, with what its table should be made from
const spy = () => {
  const Real = window.Worker; window.__asked = [];
  window.Worker = class extends Real { postMessage(m, t) { const s = window.__sp && window.__sp.state(); window.__asked.push({ load: !!m.load, keys: Object.keys(m).sort().join(), n: m.n, bytes: m.b && m.b.length, turn: s && s.turn }); return super.postMessage(m, t); } };
};
// one move for me: buy if I can, else anything
const step = p => p.evaluate(() => {
  const s = window.__sp.state(); if (!s) return 'none'; if (s.over) return 'over'; if (s.turn !== 0) return 'wait';
  if (s.phase === 'discard') { const g = [0, 0, 0, 0, 0, 0], h = s.players[0].gems.slice(); let n = h.reduce((a, b) => a + b, 0) - 10; for (let c = 0; c < 6 && n > 0; c++) { const k = Math.min(n, h[c]); g[c] = k; n -= k; } window.__sp.act({ t: 'discard', g }); return 'discard'; }
  const l = SpEngine.legal(s, 0); window.__sp.act(l.find(a => a.t === 'buy') || l[Math.floor(Math.random() * l.length)]); return 'move';
});
const moves = p => p.evaluate(() => { const s = window.__sp.state(); return s ? s.turns : -1; });
async function play(p, turns, ms) { const end = Date.now() + ms, from = await moves(p); while (Date.now() < end) { if (await step(p) === 'over' || await moves(p) >= from + turns) return true; await p.waitForTimeout(60); } return false; }
const files = () => got.filter(mine);

for (const [name, engine, width, height] of [['phone', 'webkit', 393, 659], ['laptop', 'chromium', 1440, 900]]) {
  if (process.env.ONLY && process.env.ONLY !== name) continue;
  down = noProgram = false; got = [];
  const b = await pw[engine].launch(), c = await b.newContext({ viewport: { width, height } }), p = await c.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(20000);
  const shot = async n => { if (shots) await p.screenshot({ path: join(shots, `sp-${n}-${name}.png`) }); };
  const levels = () => p.$$eval('[data-set="level"] button', l => l.map(x => x.dataset.v + (x.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(' '));
  const fits = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('[data-set] button')].every(x => x.scrollWidth <= x.clientWidth + 1));
  const title = () => p.textContent('#sheet h3').catch(() => null);
  await c.addInitScript(spy);
  await c.addInitScript(() => { if (!localStorage.getItem('splendor.v1')) localStorage.setItem('splendor.v1', JSON.stringify({ settings: { botSpeed: 'fast' } })); });
  await p.goto(URL_); await p.waitForSelector('#deal');
  await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(2500);
  const no = p.getByText('No thanks', { exact: true }); if (await no.isVisible().catch(() => false)) await no.click();
  ok(`${name}: nothing of the program is fetched before the level is picked`, !files().length, files());
  // 2. where it is offered
  noProgram = true;
  ok(`${name}: offered beside the others`, await levels() === 'easy medium hard* expert', await levels());
  await p.click('[data-set="level"] [data-v="expert"]'); await p.waitForTimeout(400); await shot('setup');
  ok(`${name}: the level row fits`, await fits());
  const top = await p.evaluate(() => document.querySelector('#deal').getBoundingClientRect().bottom <= innerHeight);
  ok(`${name}: Deal is on the screen`, top);
  if (name === 'phone') { await p.setViewportSize({ width: 320, height: 568 }); await p.waitForTimeout(200); ok('the level row fits on a phone 320 wide', await fits()); await shot('setup-320'); await p.setViewportSize({ width, height }); await p.waitForTimeout(200); }
  const seat = (i, v) => p.click(`[data-seat-kind="${i}"] [data-v="${v}"]`), seen = {};
  await seat(1, 'computer'); seen.two = await levels(); await shot('not-offered'); await seat(1, 'off');
  await seat(0, 'human'); seen.friend = await levels(); await seat(0, 'computer');
  await p.click('.switch:has([data-setup-sw="cities"])'); seen.cities = await levels(); await p.click('.switch:has([data-setup-sw="cities"])');
  const set = async (k, v) => { await p.click('[data-tab="settings"]'); await p.click(`[data-set-opt="${k}"] [data-v="${v}"]`); await p.click('[data-tab="play"]'); };
  await set('target', 21); seen.target = await levels(); await set('target', 15);
  await set('module', 'posts'); seen.module = await levels(); await set('module', 'none');
  ok(`${name}: not offered with two computers, a friend, Cities, 21 points or a module; Hard is picked there`, Object.values(seen).every(x => x === 'easy medium hard*'), seen);
  ok(`${name}: back in its own setup it is picked again`, await levels() === 'easy medium hard expert*', await levels());
  // 3. it can't load
  await p.click('#deal'); await p.waitForSelector('[data-ex=again]'); await p.waitForTimeout(300); await shot('failed');
  ok(`${name}: a failed load says so and no game starts`, await title() === 'Expert could not load' && !(await p.evaluate(() => window.__sp.state())));
  await p.click('.btn[data-ex=other]'); await p.waitForTimeout(300); ok(`${name}: "another level" goes back to the levels`, await p.isVisible('[data-set="level"]') && !(await p.$('#sheet')));
  noProgram = false; late = 1500;
  await p.click('#deal'); await p.waitForTimeout(500); await shot('loading');
  ok(`${name}: while it loads, the page says so and no game starts`, await title() === 'Loading Expert' && !(await p.evaluate(() => window.__sp.state())));
  await p.waitForFunction(() => window.__sp.state(), null, { timeout: 60000 }); late = 0;
  ok(`${name}: the program was fetched once it was picked`, new Set(files()).size === 2, [...new Set(files())]);
  ok(`${name}: the sheet is gone`, !(await p.$('#sheet')));
  // 4. a game
  ok(`${name}: sixteen turns against it`, await play(p, 16, 60000)); await p.waitForTimeout(600); await shot('game');
  ok(`${name}: it is named Expert and recorded as that`, await p.evaluate(() => { const s = window.__sp.state(), g = window.__sp.game(); return s.players[1].name === 'Expert' && g.level === 'expert' && g.slots.length === 3; }));
  const asked = (await p.evaluate(() => window.__asked)).filter(x => !x.load);
  ok(`${name}: asked only on its own turn, and only with its table, the tries, a random start and the time left`, asked.length >= 6 && asked.every(x => x.turn === 1 && x.keys === 'b,id,ms,n,s' && x.bytes === 354 && x.n === asked[0].n), { asked: asked.length, tries: asked[0] && asked[0].n });
  // 5. the answer sheet, and the time an action takes there and back
  const r = await p.evaluate(async rows => { let wrong = 0; const ms = []; for (const r of rows) { const t = performance.now(), a = await window.SpExpert.choose(r.v, r.slots, { tries: 128, ms: 1e9, seed: [Math.floor(r.seed / 2 ** 32), r.seed % 2 ** 32] }); ms.push(performance.now() - t); if (JSON.stringify(a) !== JSON.stringify(r.a)) wrong++; } return { wrong, mean: Math.round(ms.reduce((a, b) => a + b, 0) / ms.length), worst: Math.round(Math.max(...ms)) }; }, sheet);
  ok(`${name}: same move as the measured player in ${sheet.length} positions (128 tries; ms an action)`, r.wrong === 0, r);
  // 6. no internet
  await p.waitForTimeout(1500); down = true;
  await p.reload(); await p.waitForFunction(() => window.__sp && window.__sp.state());
  ok(`${name}: six more turns after a reload without internet`, await play(p, 6, 40000) && await p.evaluate(() => window.SpExpert.ready() || window.__sp.state().over));
  // 3 again, in the middle of a game: the saved copy is gone too
  await p.evaluate(async () => { for (const k of await caches.keys()) { const x = await caches.open(k); for (const r of await x.keys()) if (/js\/expert\//.test(r.url)) await x.delete(r); } });
  down = false; noProgram = true; late = 300;
  await p.evaluate(() => { const s = window.__sp.state(); if (!s || s.over) window.__sp.startGame({ kinds: ['human', 'computer'], level: 'expert', firstSeat: 0 }); });
  await p.reload(); await p.waitForFunction(() => window.__sp && window.__sp.state());
  for (let i = 0; i < 300 && !(await p.$('[data-ex=again]')); i++) { await step(p); await p.waitForTimeout(60); }
  const before = await moves(p); await p.waitForTimeout(1500); await shot('failed-game');
  ok(`${name}: it fails in a game: the page says so and nobody plays for it`, await title() === 'Expert could not load' && await moves(p) === before && await p.evaluate(() => window.__sp.state().turn === 1));
  await p.click('#sheet [data-close]'); await p.waitForTimeout(300); await shot('failed-put-away');
  ok(`${name}: put away, the message stays on the table`, /Expert could not load. Tap to try again/.test(await p.textContent('.say')));
  await p.click('.say'); await p.waitForSelector('[data-ex=again]'); noProgram = false; late = 0; await p.click('[data-ex=again]');
  ok(`${name}: trying again goes on with the same game`, await play(p, 2, 40000));
  // a challenge game the Expert can't go on with is not the player's loss
  await p.click('[data-menu]'); await p.waitForTimeout(300); await p.click('[data-m="quit"]'); await p.waitForTimeout(400);
  const yes = await p.$('.confirm-back [data-c=yes]'); if (yes) await yes.click();
  await p.waitForSelector('#deal'); await p.evaluate(() => window.Profile.setChallenge(true)); await p.click('#deal');
  await p.waitForFunction(() => window.__sp.state() && window.Profile.isChallenge('g')); const had = await p.evaluate(() => window.Profile.stats().losses);
  await p.evaluate(async () => { for (const k of await caches.keys()) { const x = await caches.open(k); for (const r of await x.keys()) if (/js\/expert\//.test(r.url)) await x.delete(r); } });
  noProgram = true; await p.reload(); await p.waitForFunction(() => window.__sp && window.__sp.state());
  for (let i = 0; i < 300 && !(await p.$('.btn[data-ex=other]')); i++) { await step(p); await p.waitForTimeout(60); }
  const chal = await p.evaluate(() => window.Profile.isChallenge('g')); await p.click('.btn[data-ex=other]'); await p.waitForTimeout(700);
  const now = await p.evaluate(() => ({ losses: window.Profile.stats().losses, open: !!window.Profile.openGame('g'), game: !!window.__sp.state(), asked: !!document.querySelector('.pf-dlg, .confirm-back') }));
  ok(`${name}: in a challenge game "another level" is free: no question, no loss`, chal && now.losses === had && !now.open && !now.game && !now.asked, { chal, had, ...now });
  // the message put away, or the page loaded again, and then the menu: still not a loss
  for (const [kind, item] of [['challenge', 'new'], ['normal', 'quit']]) {
    noProgram = false; await p.evaluate(on => window.Profile.setChallenge(on), kind === 'challenge'); await p.click('#deal'); await p.waitForFunction(() => window.__sp.state());
    const played = await play(p, 4, 40000), open = await p.evaluate(() => !!window.Profile.openGame('g')), lost = () => p.evaluate(() => window.Profile.stats().losses), was = await lost();
    await p.evaluate(async () => { for (const k of await caches.keys()) { const x = await caches.open(k); for (const r of await x.keys()) if (/js\/expert\//.test(r.url)) await x.delete(r); } });
    noProgram = true;
    for (let again = 0; again < 2; again++) {
      await p.reload(); await p.waitForFunction(() => window.__sp && window.__sp.state());
      for (let i = 0; i < 300 && !(await p.$('.btn[data-ex=other]')); i++) { await step(p); await p.waitForTimeout(60); }
    }
    await p.click('#sheet [data-close]'); await p.waitForTimeout(300); await p.click('[data-menu]'); await p.waitForTimeout(300); await p.click(`[data-m="${item}"]`); await p.waitForTimeout(500);
    const asks = await p.evaluate(() => { const b = document.querySelector('.pf-dlg, .confirm-back'); return b ? b.textContent : ''; });
    await p.click(await p.$('.pf-dlg') ? '.pf-dlg [data-a="1"]' : '.confirm-back [data-c=yes]'); await p.waitForSelector('#deal'); await p.waitForTimeout(300);
    const end = { played, open, asks, was, lost: await lost(), left: await p.evaluate(() => !!window.Profile.openGame('g')) };
    ok(`${name}: stuck, reloaded, put away, then the menu (${kind} game, ${item}): no loss`, played && open && !/loss/i.test(asks) && end.lost === was && !end.left, end);
  }
  ok(`${name}: no sideways scroll, no page errors`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && !errs.length, errs);
  await b.close();
}
server.closeAllConnections(); server.close();
console.log(bad ? `FAILED ${bad}` : 'PASS'); process.exitCode = bad ? 1 : 0;
