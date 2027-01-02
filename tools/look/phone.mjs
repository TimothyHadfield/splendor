// Milliseconds a decision in a headless Chrome page held to a quarter of the processor.
//   node tools/look/phone.mjs [rate=4] [sims=2400] [forms=flat,me,all] [positions=40]
// On the page's main thread, because Chrome's brake does not reach workers; the site itself would use a worker.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
const pw = createRequire(join(homedir(), '.claude', 'tools', 'package.json'))('playwright');
const [rate = 4, sims = 2400, forms = 'flat,me,all', count = 40] = process.argv.slice(2);
const root = new URL('../../', import.meta.url), mods = {};
for (const f of ['js/cards.js', 'js/engine.js', 'js/brain.js', 'js/bots.js', 'tools/measure.js', 'tools/look/search.js', 'tools/look/arena.js']) mods[f.split('/').pop()] = readFileSync(new URL(f, root), 'utf8');
const b = await pw.chromium.launch(), page = await b.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.evaluate((src) => { const done = {}; window.req = (p) => { const k = p.split('/').pop(); if (!done[k]) { const m = { exports: {} }; done[k] = m; const r = (x) => window.req(x); r.main = null; new Function('module', 'exports', 'require', 'process', src[k])(m, m.exports, r, { argv: [] }); } return done[k].exports; }; window.req('arena.js'); }, mods);
const cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: +rate });
for (const form of forms.split(',')) for (const [n, cities] of [[4, false], [3, false], [2, true]]) {
  const r = await page.evaluate(([n, cities, form, sims, count]) => {
    const A = window.req('arena.js'), p = window.req('search.js').make({ sims, deep: form }), ms = [];
    for (let g = 0; ms.length < count; g++) {
      const rng = A.mulberry(300 + g);
      let s = A.E.setup(n, { cities }, rng, null);
      while (!s.over && ms.length < count) {
        const v = A.E.view(s, s.turn);
        if ((v.phase === 'main' || v.phase === 'discard') && rng() < 0.12) { const t = performance.now(); p(v, s.turn, rng); ms.push(performance.now() - t); }
        s = A.E.apply(s, s.turn, A.medium(v, s.turn, rng));
      }
    }
    ms.sort((a, b) => a - b); return { mean: ms.reduce((a, b) => a + b, 0) / ms.length, p90: ms[Math.floor(ms.length * 0.9)], max: ms[ms.length - 1] };
  }, [n, cities, form, +sims, +count]);
  console.log(`${n} players${cities ? ', Cities' : ''}, ${form}, ${sims} games, 1/${rate} speed: ${r.mean.toFixed(0)} ms a decision, nine in ten under ${r.p90.toFixed(0)}, longest ${r.max.toFixed(0)}`);
}
if (errors.length) console.log('page errors', errors);
await b.close();
