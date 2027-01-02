/* How long the Expert takes in Safari's engine and in Chrome: loading, and whole turns as the page asks for them.
     node tests/expert-time.mjs [chromium|webkit]
   Chrome's own slow-down does not reach workers, so GitHub runs this twice: as it is, and with the whole browser held to
   a quarter of one processor (expert-check.yml). "loop" is a fixed piece of work in a worker: it shows how slow it was. */
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
const pw = createRequire(join(homedir(), '.claude/tools/package.json'))('playwright'), ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
const server = createServer(async (q, r) => { let p = q.url.split('?')[0]; if (p === '/') p = '/index.html'; try { const d = await readFile(join(ROOT, p)); r.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream' }); r.end(d); } catch (e) { r.writeHead(404); r.end(); } });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const GAMES = 6;   // whole games against Medium: a turn can take several decisions (gold, gems to give back, a noble)
for (const engine of process.argv[2] ? [process.argv[2]] : ['webkit', 'chromium']) {
  const b = await pw[engine].launch({ timeout: 120000 }), c = await b.newContext({ viewport: { width: 393, height: 659 }, serviceWorkers: 'block' }), p = await c.newPage();
  p.setDefaultTimeout(120000); await p.goto(`http://localhost:${server.address().port}/`, { timeout: 120000 }); await p.waitForFunction(() => window.SpExpert); await p.waitForTimeout(3000);
  const t = await p.evaluate(async games => {
    const loop = await new Promise(ok => { const w = new Worker(URL.createObjectURL(new Blob(['const t=performance.now();let x=1;for(let i=0;i<3e8;i++)x=(Math.imul(x,31)+i)|0;postMessage([performance.now()-t,x])']))); w.onmessage = e => ok(Math.round(e.data[0])); });
    const x = SpExpert.create(() => new Worker('js/expert-worker.js?v=1')), t0 = performance.now(); await x.load(); const load = Math.round(performance.now() - t0), E = SpEngine, steps = [], turns = [];
    const rng = a => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    for (let g = 0; g < games; g++) {
      const r = rng(8800 + g); let s = E.setup(2, {}, r, null), many = 0, sum = 0; const slots = s.nobles.slice();
      while (!s.over) {
        const seat = s.turn, v = E.view(s, seat), n = s.turns;
        if (seat !== g % 2) { s = E.apply(s, seat, SpBots.decide(v, seat, 'medium', r)); continue; }
        const t = performance.now(), before = x.count.steps, a = await x.choose(v, slots), d = performance.now() - t;
        sum += d; many += x.count.steps - before; steps.push(d / (x.count.steps - before)); s = E.apply(s, seat, a);
        if (s.turns !== n || s.over) { turns.push([sum, many]); sum = many = 0; }
      }
    }
    const top = a => Math.round(Math.max(...a)), ms = turns.map(t => t[0]);
    return { loop, load, tries: SpExpert.TRIES, turns: turns.length, several: turns.filter(t => t[1] > 1).length, most: top(turns.map(t => t[1])), mean: Math.round(ms.reduce((a, b) => a + b, 0) / ms.length), worst: top(ms), decision: top(steps), decisions: x.count.steps, cut: x.count.cut };
  }, GAMES);
  const good = t.worst < 2000; console.log((good ? 'ok   ' : 'FAIL ') + engine + ': ms, longest turn under 2 s  ' + JSON.stringify(t)); if (!good) process.exitCode = 1;
  await b.close();
}
server.closeAllConnections(); server.close();
