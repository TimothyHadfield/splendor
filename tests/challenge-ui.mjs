// Challenge games + game log, headless: node tests/challenge-ui.mjs <url> [shotDir]
import { check } from '../../_profile/tools/challenge-check.mjs';
await check({
  game: 'splendor', url: process.argv[2], out: process.argv[3],
  init: () => { try { if (!localStorage.getItem('splendor.v1')) localStorage.setItem('splendor.v1', JSON.stringify({ settings: { botSpeed: 'fast' } })); } catch (e) {} },
  ready: async (p) => { await p.waitForTimeout(700); const no = p.getByText('No thanks', { exact: true }); if (await no.isVisible().catch(() => false)) await no.click(); },
  setup: (p) => p.click('[data-set="level"] [data-v="easy"]'),
  start: (p) => p.click('#deal'),
  off: (p) => p.evaluate(() => !document.querySelector('#hint, #undo')),
  move: async (p) => { await p.waitForFunction(() => __sp.state().turn === 0); await p.evaluate(() => __sp.act(SpEngine.legal(__sp.state(), 0)[0])); await p.waitForTimeout(700); }, resume: () => {},
  leave: async (p) => { await p.locator('[data-menu]').first().click(); await p.waitForTimeout(250); await p.click('[data-m="quit"]'); },
  lost: () => { const s = JSON.parse(localStorage['splendor.v1']); s.game = null; localStorage['splendor.v1'] = JSON.stringify(s); },
  finish: async (p) => { for (let i = 0; i < 1500; i++) { if (await p.evaluate(() => { const s = __sp.state(); if (!s || s.over) return 1; if (s.turn === 0 && s.phase === 'discard') { const h = s.players[0].gems, g = h.map(() => 0); for (let n = h.reduce((a, b) => a + b, 0) - 10, c = 0; n > 0; c++) { g[c] = Math.min(n, h[c]); n -= g[c]; } __sp.act({ t: 'discard', g }); } else if (s.turn === 0) { const l = SpEngine.legal(s, 0); __sp.act(l.find((a) => a.t === 'buy') || l[Math.floor(Math.random() * l.length)]); } return 0; })) return; await p.waitForTimeout(60); } },
  finishMs: 5000, need: ['n', 'f', 'k', 'l', 'v', 'o', 'sc', 'os'], x: ['cards', 'nob', 'res', 'big', 'ppt', 'same'],
});
