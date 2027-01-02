/* js/expert-worker.js as it is, without a browser: its own code runs here on files of a folder. For the node tests. */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
export const X = createRequire(import.meta.url)(process.env.SP_EXPERT || '../js/expert.js');   // SP_EXPERT: a broken copy the tests must catch
/** A pretend Worker; `sent` collects every message it gets. */
export function worker(dir = path.join(here, '../js/expert'), sent = []) {
  const w = { terminate() {} }, self = { location: { href: 'http://x/js/expert-worker.js' }, postMessage: d => setTimeout(() => w.onmessage && w.onmessage({ data: d }), 0) };
  const fetch = async u => { const b = readFileSync(path.join(dir, path.basename(new URL(u).pathname))); return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
  vm.runInNewContext(readFileSync(path.join(here, '../js/expert-worker.js'), 'utf8'), { self, fetch, URL, WebAssembly, Uint8Array, Int8Array, Error, Promise, Array, String });
  w.postMessage = m => { sent.push(m); self.onmessage({ data: m }); };
  return w;
}
export const program = (dir, sent) => X.create(() => worker(dir, sent));
/** The bare program of a folder. */
export async function bare(dir) {
  const e = (await WebAssembly.instantiate(readFileSync(path.join(dir, 'player.wasm')), {})).instance.exports, net = readFileSync(path.join(dir, 'net.bin'));
  if (e._initialize) e._initialize();
  new Uint8Array(e.memory.buffer, e.weights_ptr(), net.length).set(net);
  return e;
}
