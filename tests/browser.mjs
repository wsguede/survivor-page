// Drives the real page in a headless Chromium browser, for the test files that need one.
// Set BROWSER to use a browser other than Brave.
import { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const BROWSER = process.env.BROWSER ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
// Set SITE_DIR to test another copy of the site, such as the built one in dist.
export const SITE = process.env.SITE_DIR ? pathToFileURL(resolve(process.env.SITE_DIR) + '/') : new URL('../', import.meta.url);
export const PAGE = new URL('index.html', SITE).href;
let proc, ws, seq = 0;
export let profile;
const pending = new Map(), waiters = [];

export const send = (method, params = {}) => new Promise((resolve, reject) => {
  pending.set(++seq, { resolve, reject });
  ws.send(JSON.stringify({ id: seq, method, params }));
});
export const loaded = () => new Promise(r => waiters.push(r));
export async function open(url = PAGE) { const l = loaded(); await send('Page.navigate', { url }); await l; }
export async function reload() { const l = loaded(); await send('Page.reload'); await l; }
export async function js(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
// Opens a season and waits for its page to be built.
export const openSeason = number => open(`${PAGE}?season=${number}`);
export const size = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
export const order = () => js(`[...document.querySelectorAll('#ranking > li')].map(e => e.dataset.id)`);
export const mouse = (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
export const point = id => js(`(() => { const r = document.querySelector('#ranking > li[data-id="${id}"] .rank-name').getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2 } })()`);
export async function type(selector, text) {
  await js(`document.querySelector(${JSON.stringify(selector)}).focus()`);
  await send('Input.insertText', { text });
}

// Saves the given rankings, exports them through the page, and returns the PNG file.
export async function exportPng(saved, withNotes, season = 51, { alliances = false, episodes = false, qr = false } = {}) {
  await js(`localStorage.setItem('survivor${season}', ${JSON.stringify(JSON.stringify(saved))})`);
  await reload();
  const file = join(profile, `survivor-${season}-rankings.png`);
  rmSync(file, { force: true });
  await js(`(() => {
    document.querySelector('#share').click();
    for (const [id, on] of [['share-notes', ${withNotes}], ['share-alliances', ${alliances}], ['share-episodes', ${episodes}], ['export-qr', ${qr}]]) {
      const box = document.getElementById(id);
      if (box.checked !== on) box.click();
    }
    document.querySelector('#export-png').click();
  })()`);
  for (let i = 0; i < 100 && !existsSync(file); i++) await new Promise(r => setTimeout(r, 50));
  assert.ok(existsSync(file), 'no PNG downloaded: ' + await js(`document.querySelector('#export-status').textContent`));
  const png = readFileSync(file);
  assert.equal(png.toString('latin1', 1, 4), 'PNG');
  return { png, width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

export const opts = { timeout: 15000 };
export const click = selector => js(`document.querySelector(${JSON.stringify(selector)}).click()`);
export const openAlliances = () => click('.views [data-view="alliance-view"]');
export const chips = id => js(`[...document.querySelector('.card[data-player="${id}"]').querySelectorAll('.ally-chip')].map(e => e.textContent)`);
export const alliances = () => js(`[...document.querySelectorAll('.alliance')].map(a => ({ name: a.querySelector('.alliance-name').value, members: [...a.querySelectorAll('.member')].map(m => m.dataset.player) }))`);
export const seed = async data => { await js(`localStorage.setItem('survivor51', ${JSON.stringify(JSON.stringify(data))})`); await reload(); };
export const saved = () => js(`localStorage.getItem('survivor51')`);
export const ready = async () => { for (let i = 0; i < 100 && !(await js(`document.body.dataset.ready === 'yes'`)); i++) await new Promise(r => setTimeout(r, 30)); };
export const until = async (expression, what) => { for (let i = 0; i < 100; i++) { if (await js(expression)) return; await new Promise(r => setTimeout(r, 30)); } assert.fail(what); };

// Opens the share window and returns the link it offers.
export async function shareLink(setup = '') {
  await click('#share');
  await js(setup || '0');
  await until(`document.querySelector('#share-link').value.includes('#share=')`, 'no share link');
  await new Promise(r => setTimeout(r, 100));
  return js(`document.querySelector('#share-link').value`);
}
// Goes through a blank page, as a link opened in a new tab would.
export async function openShared(link) { await open('about:blank'); await open(link); await ready(); }

// Starts one browser for a test file, and opens an empty season 51 before each test.
export function useBrowser() {
  before(async () => {
    profile = mkdtempSync(join(tmpdir(), 'survivor-test-'));
    proc = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', ...(process.env.BROWSER_ARGS ?? '').split(' ').filter(Boolean), 'about:blank']);
    const port = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('browser did not start')), 20000);
      proc.on('error', reject);
      proc.stderr.on('data', d => { const m = /127\.0\.0\.1:(\d+)/.exec(d); if (m) { clearTimeout(t); resolve(m[1]); } });
    });
    // The browser answers before its first tab is ready.
    let tab;
    for (let i = 0; i < 100 && !tab; i++) {
      tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page');
      if (!tab) await new Promise(r => setTimeout(r, 100));
    }
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise(r => ws.addEventListener('open', r));
    ws.addEventListener('message', ({ data }) => {
      const m = JSON.parse(data);
      if (m.id) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
      else if (m.method === 'Page.loadEventFired') waiters.splice(0).forEach(r => r());
    });
    await send('Page.enable');
    await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: profile });
  }, { timeout: 30000 });

  after(async () => {
    ws?.close();
    if (proc?.exitCode === null) { const gone = new Promise(r => proc.on('exit', r)); proc.kill(); await gone; }
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  beforeEach(async () => {
    await size(1440, 1000);
    await openSeason(51);
    await js('localStorage.clear()');
    await reload();
  });
}
