/* How fast is splendor-puffer's network in a real web page? Experiment only, for GitHub Actions: see docs/puffer-plan.md.
     node tests/puffer-page.mjs <folder of tests/puffer-export.py> <folder with playwright and onnxruntime-web installed>
   Chromium at full speed and with its processor slowed 4 times (Chrome's own setting), and WebKit (Safari's engine) at
   full speed. One thread, one position at a time, as a search asks for them. Answers are compared with PyTorch's. */
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';

const [, , dir, tools] = process.argv;
const pw = createRequire(path.resolve(tools, 'x.js'))('playwright'), ort = path.join(tools, 'node_modules/onnxruntime-web/dist');
const TYPE = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' };
const sent = new Map(); // what the page really downloads
const server = createServer((q, s) => {
  const name = path.basename(q.url.split('?')[0]);
  if (!name) return s.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>t</title><script src="/ort.wasm.min.js"></script>');
  const f = [path.join(dir, name), path.join(ort, name)].find(existsSync);
  if (!f) return s.writeHead(404).end();
  const b = readFileSync(f);
  sent.set(name, b);
  s.writeHead(200, { 'content-type': TYPE[path.extname(name)] || 'application/octet-stream' }).end(b);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
for (const [kind, slow] of [['chromium', 1], ['chromium', 4], ['webkit', 1]]) {
  const b = await pw[kind].launch(), page = await b.newPage();
  await page.goto(url);
  if (slow > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slow });
  const r = await page.evaluate(async () => {
    const ort = window.ort, d = await (await fetch('/positions.json')).json();
    ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = '/';
    const t0 = performance.now(), net = await ort.InferenceSession.create('/net.onnx', { executionProviders: ['wasm'] }), load = performance.now() - t0;
    const look = o => net.run({ obs: new ort.Tensor('float32', Float32Array.from(o), [1, o.length]) }), top = a => a.indexOf(Math.max(...a));
    for (const o of d.obs.slice(0, 20)) await look(o);
    const ms = []; let worst = 0, same = 0;
    for (let i = 0; i < d.obs.length; i++) {
      const t = performance.now(), x = await look(d.obs[i]); ms.push(performance.now() - t);
      const p = Array.from(x.p.data);
      p.forEach((y, k) => { worst = Math.max(worst, Math.abs(y - d.p[i][k])); }); worst = Math.max(worst, Math.abs(x.v.data[0] - d.v[i]));
      if (top(p) === top(d.p[i])) same++;
    }
    return { load, ms, worst, same };
  });
  await b.close();
  const s = r.ms.slice().sort((x, y) => x - y), mean = s.reduce((x, y) => x + y, 0) / s.length;
  console.log(`${kind}${slow > 1 ? ', processor slowed ' + slow + ' times' : ''}: start ${r.load.toFixed(0)} ms; ${mean.toFixed(2)} ms a look (95% under ${s[Math.floor(0.95 * s.length)].toFixed(2)}); ${Math.floor(1000 / mean)} looks a second; same best move as PyTorch on ${r.same} of ${s.length}, largest difference ${r.worst.toExponential(1)}`);
  if (r.same < 0.99 * s.length || r.worst > 0.01) { console.log('FAIL answers differ'); process.exitCode = 1; }
}
let all = 0;
for (const [n, b] of sent) if (n !== 'positions.json') { const z = gzipSync(b, { level: 9 }).length; all += z; console.log(`download ${n}: ${b.length} bytes, gzip ${z}`); }
console.log(`download together, gzip: ${all}`);
server.close();
