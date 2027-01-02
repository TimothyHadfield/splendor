/* Runs the Expert's program (js/expert/, see NOTICE) away from the page. js/expert.js sends {id, load} once, then
   {id, b, n, s}: the table as bytes, the tries and the random start; the answer is {id, a}: the number of its step.
   The addresses are put together here so that sw.js does not find them: the net is 4.6 MB and must not be fetched for
   people who never pick this level. FILES = the first letters of both checksums (js/expert/SHA256SUMS); change it with the files. */
const FILES = '6bdf5af2-0d31bb62';
const at = name => new URL('./expert/' + name + '?v=' + FILES, self.location.href).href;
const program = at('player' + '.wasm'), weights = at('net' + '.bin');
let x = null;
async function get(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('expert: file ' + r.status);
  return r.arrayBuffer();
}
async function load() {
  const [code, net] = await Promise.all([get(program), get(weights)]);
  const e = (await WebAssembly.instantiate(code, {})).instance.exports;
  if (e._initialize) e._initialize();
  if (net.byteLength !== e.weights_len() * 4) throw new Error('expert: the net has the wrong size');
  new Uint8Array(e.memory.buffer, e.weights_ptr(), net.byteLength).set(new Uint8Array(net));
  x = e;
}
self.onmessage = async m => {
  const q = m.data;
  try {
    if (q.load) {
      if (!x) await load();
      self.postMessage({ id: q.id, files: [self.location.href, program, weights], table: Array.from(new Int8Array(x.memory.buffer, x.table_ptr(), 780)) });
      return;
    }
    new Uint8Array(x.memory.buffer, x.state_ptr(), q.b.length).set(q.b);
    self.postMessage({ id: q.id, a: x.act(q.n, q.s[0], q.s[1]) });
  } catch (err) { self.postMessage({ id: q.id, error: String(err && err.message || err) }); }
};
