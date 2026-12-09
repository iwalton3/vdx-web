// Shared harness: no-server page over a tree, trusted CDP input.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const puppeteer = createRequire(new URL('../../../tests/e2e/package.json', import.meta.url))('puppeteer');
export const wait = ms => new Promise(r => setTimeout(r, ms));
const types = { '.js': 'text/javascript', '.css': 'text/css' };
export async function launch(treeArg, PAGE) {
  const tree = path.resolve(treeArg);
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await browser.newPage();
  const errors = [];
  await p.setRequestInterception(true);
  p.on('request', req => {
    const u = new URL(req.url());
    if (u.hostname !== 'vdx.test') return req.respond({ status: 204, body: '' });
    if (u.pathname === '/') return req.respond({ status: 200, contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><body><script type=module src="/page.js"></script>' });
    if (u.pathname === '/page.js') return req.respond({ status: 200, contentType: 'text/javascript', body: PAGE });
    const f = path.join(tree, u.pathname);
    if (!fs.existsSync(f)) return req.respond({ status: 404, body: '' });
    req.respond({ status: 200, contentType: types[path.extname(f)] || 'text/plain', body: fs.readFileSync(f) });
  });
  p.on('pageerror', e => errors.push('pageerror: ' + e.message + ' @ ' + String(e.stack).split('\n').slice(1, 4).map(s => s.trim().replace('http://vdx.test', '')).join(' < ')));
  p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('404')) errors.push(m.type() + ': ' + m.text().slice(0, 200)); });
  await p.goto('http://vdx.test/');
  try { await p.waitForFunction('window.ready', { timeout: 10000 }); } catch (e) { console.error('NOT READY; page errors: ' + JSON.stringify(errors)); throw e; }
  await wait(200);
  const cdp = await p.target().createCDPSession();
  const VK = { Enter: 13, Backspace: 8, Tab: 9, Escape: 27, ' ': 32, ArrowDown: 40, ArrowUp: 38 };
  const key = (k) => VK[k] !== undefined && k !== ' '
    ? [{ type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: VK[k], ...(k === 'Enter' ? { text: '\r' } : {}) }, { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: VK[k] }]
    : [{ type: 'keyDown', key: k, text: k }, { type: 'keyUp', key: k }];
  const slow = async (s, gap = 60) => { for (const c of (Array.isArray(s) ? s : [...s])) { for (const e of key(c)) await cdp.send('Input.dispatchKeyEvent', e); await wait(gap); } };
  const busy = (ms) => p.evaluate((ms) => { setTimeout(() => { const t = performance.now(); while (performance.now() - t < ms); }, 0); }, ms);
  // all keys land in one frame: block the main thread, queue the keys behind it
  const burst = async (keys) => { await busy(150); await wait(10); await Promise.all(keys.flatMap(key).map(e => cdp.send('Input.dispatchKeyEvent', e))); await wait(250); };
  return { browser, p, cdp, slow, burst, busy, errors, tree: path.basename(tree) };
}
