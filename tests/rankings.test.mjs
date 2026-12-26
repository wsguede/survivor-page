// Drives the real page in a headless Chromium browser. Run: node --test
// Set BROWSER to use a browser other than Brave.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const BROWSER = process.env.BROWSER ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
// Set SITE_DIR to test another copy of the site, such as the built one in dist.
const SITE = process.env.SITE_DIR ? pathToFileURL(resolve(process.env.SITE_DIR) + '/') : new URL('../', import.meta.url);
const PAGE = new URL('index.html', SITE).href;
let proc, ws, profile, seq = 0;
const pending = new Map(), waiters = [];

const send = (method, params = {}) => new Promise((resolve, reject) => {
  pending.set(++seq, { resolve, reject });
  ws.send(JSON.stringify({ id: seq, method, params }));
});
const loaded = () => new Promise(r => waiters.push(r));
async function open(url = PAGE) { const l = loaded(); await send('Page.navigate', { url }); await l; }
async function reload() { const l = loaded(); await send('Page.reload'); await l; }
async function js(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
// Opens a season and waits for its page to be built.
const openSeason = number => open(`${PAGE}?season=${number}`);
const size = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
const order = () => js(`[...document.querySelectorAll('#ranking > li')].map(e => e.dataset.id)`);
const mouse = (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
const point = id => js(`(() => { const r = document.querySelector('#ranking > li[data-id="${id}"] .rank-name').getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2 } })()`);
async function type(selector, text) {
  await js(`document.querySelector(${JSON.stringify(selector)}).focus()`);
  await send('Input.insertText', { text });
}

// Saves the given rankings, exports them through the page, and returns the PNG file.
async function exportPng(saved, withNotes, season = 51, { alliances = false, qr = false } = {}) {
  await js(`localStorage.setItem('survivor${season}', ${JSON.stringify(JSON.stringify(saved))})`);
  await reload();
  const file = join(profile, `survivor-${season}-rankings.png`);
  rmSync(file, { force: true });
  await js(`(() => {
    document.querySelector('#share').click();
    for (const [id, on] of [['share-notes', ${withNotes}], ['share-alliances', ${alliances}], ['export-qr', ${qr}]]) {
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

before(async () => {
  profile = mkdtempSync(join(tmpdir(), 'survivor-test-'));
  proc = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', ...(process.env.BROWSER_ARGS ?? '').split(' ').filter(Boolean), 'about:blank']);
  const port = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('browser did not start')), 20000);
    proc.on('error', reject);
    proc.stderr.on('data', d => { const m = /127\.0\.0\.1:(\d+)/.exec(d); if (m) { clearTimeout(t); resolve(m[1]); } });
  });
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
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

const opts = { timeout: 15000 };

test('lists all 21 players in one list on the right', opts, async () => {
  assert.equal(new Set(await order()).size, 21);
  assert.ok(await js(`document.querySelector('#rankings').getBoundingClientRect().left >= document.querySelector('main').getBoundingClientRect().right - 1`));
});

test('dragging a player across tribes reorders and survives refresh', opts, async () => {
  await js(`localStorage.setItem('survivor51', JSON.stringify({ order: ['aaliyah-puglia', 'alexis-levine', 'ana-sani', 'brady-booker'] }))`);
  await reload();
  const a = await point('aaliyah-puglia'), b = await point('ana-sani');
  await mouse('mousePressed', a.x, a.y);
  for (let i = 1; i <= 8; i++) await mouse('mouseMoved', a.x, a.y + (b.y + 8 - a.y) * i / 8);
  await mouse('mouseReleased', a.x, b.y + 8);
  const expected = ['alexis-levine', 'ana-sani', 'aaliyah-puglia', 'brady-booker'];
  assert.deepEqual((await order()).slice(0, 4), expected);
  await reload();
  assert.deepEqual((await order()).slice(0, 4), expected);
  assert.equal(await js(`document.querySelector('[data-id="aaliyah-puglia"] .rank-num').textContent`), '3');
});

test('dragging to the bottom edge scrolls the list to reach last place', opts, async () => {
  await size(1440, 600);
  await js(`scrollTo({ top: 150, behavior: 'instant' })`);
  const [first] = await order(), a = await point(first);
  assert.ok(a.y < 560, 'the first row must be on screen');
  await mouse('mousePressed', a.x, a.y);
  await mouse('mouseMoved', a.x, 300);
  await mouse('mouseMoved', a.x, 595);
  await js(`new Promise(r => { const t0 = Date.now(); (function f() { document.querySelector('#ranking').lastElementChild.dataset.id === '${first}' || Date.now() - t0 > 6000 ? r() : setTimeout(f, 50) })() })`);
  await mouse('mouseReleased', a.x, 595);
  assert.equal((await order()).at(-1), first);
});

test('arrow keys on the handle move a player', opts, async () => {
  const [first, second] = await order();
  await js(`document.querySelector('[data-id="${first}"] .handle').focus()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
  assert.deepEqual((await order()).slice(0, 2), [second, first]);
  assert.equal(await js(`document.activeElement.closest('li').dataset.id`), first);
  await reload();
  assert.deepEqual((await order()).slice(0, 2), [second, first]);
});

test('player notes and general notes survive refresh as plain text', opts, async () => {
  await js(`document.querySelector('[data-id="devin-way"] .note-toggle').click()`);
  await type('[data-id="devin-way"] textarea', 'Good actor <b>watch</b>');
  await type('#general-notes', 'Line one\nLine two');
  await reload();
  assert.equal(await js(`document.querySelector('[data-id="devin-way"] textarea').value`), 'Good actor <b>watch</b>');
  assert.equal(await js(`document.querySelector('[data-id="devin-way"] .note-preview').textContent`), 'Good actor <b>watch</b>');
  assert.equal(await js(`document.querySelector('#general-notes').value`), 'Line one\nLine two');
});

test('damaged or outdated saved data still shows every player once', opts, async () => {
  for (const bad of ['{oops', 'null', '{"order":["devin-way","devin-way","nobody"],"notes":null}']) {
    await js(`localStorage.setItem('survivor51', ${JSON.stringify(bad)})`);
    await reload();
    const ids = await order();
    assert.equal(ids.length, 21); assert.equal(new Set(ids).size, 21);
  }
  assert.equal((await order())[0], 'devin-way');
});

test('a long note does not push anything off the side', opts, async () => {
  await js(`localStorage.setItem('survivor51', JSON.stringify({ notes: { 'devin-way': 'long note '.repeat(40) } }))`);
  for (const [width, height] of [[1440, 1000], [390, 844]]) {
    await size(width, height);
    await reload();
    assert.ok(await js('document.documentElement.scrollWidth <= innerWidth'), `page at ${width}`);
    assert.ok(await js(`(p => p.scrollWidth <= p.clientWidth)(document.querySelector('#rankings'))`), `panel at ${width}`);
  }
});

test('exports the current ranking as a PNG', opts, async () => {
  const a = await exportPng({ order: ['devin-way', 'ana-sani'] }, false);
  const b = await exportPng({ order: ['ana-sani', 'devin-way'] }, false);
  assert.ok(a.width >= 1000 && a.height > a.width);
  assert.ok(!a.png.equals(b.png), 'a new order must change the picture');
});

test('notes are exported only when chosen', opts, async () => {
  const notes = { notes: { 'devin-way': 'Private note' }, general: 'Private general note' };
  const plain = await exportPng({}, false);
  const left = await exportPng(notes, false);
  const included = await exportPng(notes, true);
  assert.ok(plain.png.equals(left.png), 'notes must not appear when the box is clear');
  assert.ok(included.height > plain.height);
});

test('PNG export is in the share window', opts, async () => {
  assert.equal(await js(`document.querySelector('#export-png').checkVisibility()`), false);
  await click('#share');
  assert.ok(await js(`document.querySelector('#share-dialog #export-png').checkVisibility()`));
  assert.equal(await js(`document.querySelectorAll('#export-notes').length`), 0, 'one set of choices for the link and the PNG');
});

test('alliances are exported only when chosen', opts, async () => {
  const list = { alliances: [{ name: 'Allies '.repeat(30), color: 2, members: ['devin-way', 'ana-sani'] }, { name: '', color: 1, members: ['devin-way'] }] };
  const plain = await exportPng({}, false);
  const left = await exportPng(list, false);
  const included = await exportPng(list, false, 51, { alliances: true });
  assert.ok(plain.png.equals(left.png), 'alliances must not appear when the box is clear');
  assert.ok(included.height > plain.height);
  const colors = await js(`(async () => {
    const img = new Image(); img.src = 'data:image/png;base64,${included.png.toString('base64')}'; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, img.width, img.height).data, counts = [0, 0];
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] === 0x1d && d[i + 1] === 0x4e && d[i + 2] === 0xd8) counts[0]++;
      if (d[i] === 0xc2 && d[i + 1] === 0x41 && d[i + 2] === 0x0c) counts[1]++;
    }
    return counts;
  })()`);
  assert.ok(colors.every(count => count > 500), `alliance colors in the PNG: ${colors}`);
});

test('the PNG holds the same QR code as the share window, when chosen', opts, async () => {
  await js(`localStorage.setItem('survivor-share-address', 'https://example.com/survivor/')`);
  const list = { notes: { 'devin-way': 'Private note' } };
  const plain = await exportPng(list, false);
  const { png, height } = await exportPng(list, false, 51, { qr: true });
  assert.ok(height > plain.height);
  if (process.env.SHOTS) {
    writeFileSync(join(process.env.SHOTS, 'export-qr.png'), png);
    writeFileSync(join(process.env.SHOTS, 'export-qr.txt'), await js(`document.querySelector('#share-link').value`));
  }
  const wrong = await js(`(async () => {
    const img = new Image(); img.src = 'data:image/png;base64,${png.toString('base64')}'; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    // The code is the last white square, centered. Its edge is found from the quiet border.
    const middle = Math.floor(img.width / 2), white = (px, py) => { const p = x.getImageData(px, py, 1, 1).data; return p[0] === 255 && p[1] === 255 && p[2] === 255; };
    let bottom = img.height - 1; while (bottom > 0 && !white(middle, bottom)) bottom--;
    let left = middle; while (white(left - 1, bottom)) left--;
    let right = middle; while (white(right + 1, bottom)) right++;
    const side = right - left + 1, top = bottom - side + 1;
    const qr = document.querySelector('#qr'), q = qr.getContext('2d'), cells = qr.width / 6;
    if (side % cells) return 'uneven squares: ' + side + ' / ' + cells;
    let bad = 0;
    for (let r = 0; r < cells; r++) for (let k = 0; k < cells; k++) {
      const a = q.getImageData(k * 6 + 3, r * 6 + 3, 1, 1).data[0], b = x.getImageData(left + (k + .5) * side / cells, top + (r + .5) * side / cells, 1, 1).data[0];
      if (a !== b) bad++;
    }
    return bad;
  })()`);
  assert.equal(wrong, 0);
});

test('the QR code choice is off limits when there is no QR code', opts, async () => {
  await click('#share');
  await until(`document.querySelector('#share-link').value`, 'no share link');
  assert.equal(await js(`document.querySelector('#export-qr').disabled`), true);
  await type('#share-address', 'https://example.com/survivor/');
  await until(`!document.querySelector('#export-qr').disabled`, 'the choice stays off');
  assert.equal(await js(`document.querySelector('#export-qr').checked`), false);
});

test('very long notes still export', opts, async () => {
  const { height } = await exportPng({ notes: { 'devin-way': 'x'.repeat(3000) }, general: 'word '.repeat(12000) }, true);
  assert.ok(height > 5000 && height <= 16000);
});

test('every player has an export photo', opts, async () => {
  await exportPng({}, false);
  assert.deepEqual(await js(`[...document.querySelectorAll('#ranking > li')].map(e => e.dataset.id).filter(id => !window.THUMBS?.[id])`), []);
});

test('a line marks the top 6, after sixth place only', opts, async () => {
  const marked = `[...document.querySelectorAll('#ranking > li')].flatMap((li, i) => getComputedStyle(li, '::after').content.includes('Top 6') ? [i + 1] : [])`;
  assert.deepEqual(await js(marked), [6]);
  const { png } = await exportPng({}, false);
  const lineRows = await js(`(async () => {
    const img = new Image(); img.src = 'data:image/png;base64,${png.toString('base64')}'; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(img.width - 100, 0, 1, img.height).data, rows = [];
    for (let y = 0; y < img.height; y++) if (d[y * 4] === 184 && d[y * 4 + 1] === 50 && d[y * 4 + 2] === 31) rows.push(y / 2);
    return rows;
  })()`);
  assert.ok(lineRows.length > 0, 'the PNG must show the line');
  assert.ok(lineRows.every(y => y > 128 + 24 + 6 * 68 - 8 && y < 128 + 24 + 7 * 68), `line at ${lineRows}`);
});

test('cast photos show the current rank in the top left', opts, async () => {
  const badges = `Object.fromEntries([...document.querySelectorAll('.card')].map(c => [c.dataset.player, c.querySelector('.badge')?.dataset.rank]))`;
  const check = async () => assert.deepEqual(await js(badges), Object.fromEntries((await order()).map((id, i) => [id, String(i + 1)]).sort((a, b) => a[0] < b[0] ? -1 : 1)));
  await check();
  const [first] = await order();
  await js(`document.querySelector('[data-id="${first}"] .handle').focus()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
  await check();
  await reload();
  await check();
  assert.ok(await js(`[...document.querySelectorAll('.card')].every(c => { const i = c.querySelector('img').getBoundingClientRect(), b = c.querySelector('.badge').getBoundingClientRect(); return b.left >= i.left && b.top >= i.top && b.right < i.left + i.width / 2 && b.bottom < i.top + i.height / 2 })`));
});

test('notes can be viewed and edited on the cast cards, in step with the list', opts, async () => {
  const card = '.card[data-player="devin-way"] textarea', row = '[data-id="devin-way"] textarea';
  const value = selector => js(`document.querySelector('${selector}').value`);
  assert.equal(await js(`document.querySelectorAll('.card textarea').length`), 21);
  await type(card, 'From card');
  assert.equal(await value(row), 'From card');
  assert.equal(await js(`document.querySelector('[data-id="devin-way"] .note-preview').textContent`), 'From card');
  assert.equal(await js(`document.querySelector('[data-id="devin-way"] .note-toggle').textContent`), 'Edit note');
  await js(`document.querySelector('[data-id="devin-way"] .note-toggle').click()`);
  await type(row, ' and list');
  const both = await value(row);
  assert.ok(both.includes('From card') && both.includes(' and list'));
  assert.equal(await value(card), both);
  await reload();
  assert.equal(await value(card), both);
  assert.equal(await value(row), both);
});

test('a card shows the whole note without scrolling inside it', opts, async () => {
  await js(`localStorage.setItem('survivor51', JSON.stringify({ notes: { 'devin-way': 'long note '.repeat(40) } }))`);
  await reload();
  for (const [width, height] of [[1440, 1000], [390, 844]]) {
    await size(width, height);
    await js('new Promise(r => setTimeout(r, 200))');
    assert.ok(await js(`(t => t.scrollHeight <= t.clientHeight + 1)(document.querySelector('.card[data-player="devin-way"] textarea'))`), `at ${width}`);
  }
});

const click = selector => js(`document.querySelector(${JSON.stringify(selector)}).click()`);
const openAlliances = () => click('.views [data-view="alliance-view"]');
const chips = id => js(`[...document.querySelector('.card[data-player="${id}"]').querySelectorAll('.ally-chip')].map(e => e.textContent)`);
const alliances = () => js(`[...document.querySelectorAll('.alliance')].map(a => ({ name: a.querySelector('.alliance-name').value, members: [...a.querySelectorAll('.member')].map(m => m.dataset.player) }))`);

test('alliances can be created, named and filled, and survive refresh', opts, async () => {
  await openAlliances();
  await click('#new-alliance');
  await js(`document.querySelector('.alliance-name').select()`);
  await type('.alliance-name', 'Helicopter');
  await click('.alliance [data-pick="devin-way"]');
  await click('.alliance [data-pick="ori-jean-charles"]');
  const expected = [{ name: 'Helicopter', members: ['devin-way', 'ori-jean-charles'] }];
  assert.deepEqual(await alliances(), expected);
  await reload();
  assert.deepEqual(await alliances(), expected);
  assert.deepEqual(await chips('devin-way'), ['Helicopter']);
  assert.deepEqual(await chips('ana-sani'), []);
  assert.equal(await js(`document.querySelectorAll('[data-id="devin-way"] .ally-dot').length`), 1);
});

const two = { alliances: [{ id: 'a', name: 'One', color: 0, members: ['devin-way'] }, { id: 'b', name: 'Two', color: 1, members: ['devin-way', 'ana-sani'] }] };
const seed = async data => { await js(`localStorage.setItem('survivor51', ${JSON.stringify(JSON.stringify(data))})`); await reload(); };

test('a player can be in several alliances and leave one', opts, async () => {
  await seed(two);
  assert.deepEqual(await chips('devin-way'), ['One', 'Two']);
  await openAlliances();
  await click('.alliance .edit-members');
  await click('.alliance [data-pick="devin-way"]');
  assert.deepEqual(await chips('devin-way'), ['Two']);
  await reload();
  assert.deepEqual(await chips('devin-way'), ['Two']);
});

test('a deleted alliance can be restored', opts, async () => {
  await seed(two);
  await openAlliances();
  const original = await alliances();
  await click('.alliance .delete-alliance');
  assert.deepEqual((await alliances()).map(a => a.name), ['Two']);
  await click('#undo-delete');
  assert.deepEqual(await alliances(), original);
  await reload();
  assert.deepEqual(await alliances(), original);
});

test('damaged alliance data is ignored and notes are kept', opts, async () => {
  for (const bad of ['text', {}, [null, 5, { name: 7, members: 'x', color: 'red' }, { id: 'a', name: 'Ok', color: 99, members: ['nobody', 'devin-way', 'devin-way'] }]]) {
    await seed({ alliances: bad, general: 'keep me' });
    assert.equal((await order()).length, 21);
    assert.equal(await js(`document.querySelector('#general-notes').value`), 'keep me');
  }
  assert.deepEqual((await alliances()).at(-1), { name: 'Ok', members: ['devin-way'] });
});

test('alliances with long names and every player fit the panel', opts, async () => {
  const ids = await order();
  for (const [width, height] of [[1440, 1000], [390, 844]]) {
    await size(width, height);
    await seed({ alliances: [{ id: 'a', name: 'Longname'.repeat(20), color: 0, members: ids }] });
    await openAlliances();
    await click('.alliance .edit-members');
    assert.ok(await js('document.documentElement.scrollWidth <= innerWidth'), `page at ${width}`);
    assert.ok(await js(`(p => p.scrollWidth <= p.clientWidth)(document.querySelector('#rankings'))`), `panel at ${width}`);
  }
});

const ROOT = new URL('seasons/', SITE);
function readData(file) {
  const window = {};
  vm.runInNewContext(readFileSync(new URL(file, ROOT), 'utf8'), { window });
  return JSON.parse(JSON.stringify(window));
}

test('every season file is complete and gives nothing away', () => {
  const { SEASONS } = readData('index.js');
  assert.deepEqual(SEASONS.map(s => s.number), SEASONS.map((_, i) => i + 1));
  for (const { number, title, premiere, players } of SEASONS) {
    const { SEASON } = readData(`${number}/cast.js`);
    const cast = SEASON.tribes.flatMap(t => t.players);
    assert.equal(cast.length, players, title);
    assert.equal(new Set(cast.map(p => p.id)).size, cast.length, `${title}: ids`);
    assert.match(premiere ?? '', /^\d{4}-\d\d-\d\d$/, title);
    if (!players) continue;
    const { THUMBS } = readData(`${number}/thumbs.js`);
    for (const p of cast) {
      assert.ok(p.name && p.home && p.age > 15 && (p.job || p.returning), `${title}: ${p.name}`);
      assert.ok(existsSync(new URL(`${number}/images/${p.id}.jpg`, ROOT)) && existsSync(new URL(`${number}/faces/${p.id}.jpg`, ROOT)) && THUMBS[p.id], `${title}: photo of ${p.name}`);
      assert.deepEqual(Object.keys(p).filter(k => !['id', 'name', 'age', 'job', 'home', 'returning', 'note', 'position'].includes(k)), []);
    }
    for (const t of SEASON.tribes) assert.deepEqual(t.players.map(p => p.name), t.players.map(p => p.name).sort((a, b) => a.localeCompare(b)), `${title}: ${t.name} must be A to Z`);
  }
});

test('every season page builds, with all photos', { timeout: 60000 }, async () => {
  for (const { number, title, players } of readData('index.js').SEASONS) {
    await openSeason(number);
    assert.equal(await js(`document.querySelector('h1').textContent`), title);
    assert.equal(await js('document.title'), `${title} cast`);
    assert.equal((await order()).length, players, title);
    assert.equal(await js(`Promise.all([...document.querySelectorAll('.card img, #ranking img')].map(i => { i.loading = 'eager'; return i.decode().then(() => 0, () => 1) })).then(r => r.reduce((a, b) => a + b, 0))`), 0, title);
    assert.ok(await js('document.documentElement.scrollWidth <= innerWidth'), title);
  }
});

test('each season keeps its own rankings and notes', opts, async () => {
  await type('.card[data-player="devin-way"] textarea', 'Season 51 note');
  await openSeason(1);
  const [first, second] = await order();
  await js(`document.querySelector('[data-id="${first}"] .handle').focus()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
  await type('#general-notes', 'Borneo note');
  await openSeason(51);
  assert.equal(await js(`document.querySelector('#general-notes').value`), '');
  assert.equal(await js(`document.querySelector('.card[data-player="devin-way"] textarea').value`), 'Season 51 note');
  await openSeason(1);
  assert.deepEqual((await order()).slice(0, 2), [second, first]);
  assert.equal(await js(`document.querySelector('#general-notes').value`), 'Borneo note');
});

test('seasons are grouped as upcoming, current and past by date', opts, async () => {
  const group = date => js(`JSON.stringify(Object.fromEntries(Object.entries(groupSeasons(SEASONS, '${date}')).map(([k, v]) => [k, v.map(s => s.number)])))`).then(JSON.parse);
  const today = await group('2026-12-25');
  assert.deepEqual(today.Upcoming, [52]);
  assert.deepEqual(today.Current, [51]);
  assert.equal(today.Past.length, 50);
  assert.equal(today.Past[0], 50);
  assert.deepEqual((await group('2027-02-24')).Current, [52]);
});

test('every season in the picker reads as number, then name', opts, async () => {
  const labels = await js(`Object.fromEntries([...document.querySelectorAll('#season option')].map(o => [o.value, o.textContent]))`);
  for (const [number, label] of Object.entries(labels)) assert.match(label, new RegExp(`^${number}: \\S`));
  assert.equal(labels[20], '20: Heroes vs. Villains');
  assert.equal(labels[41], '41: Survivor 41', 'a season without its own name uses its title');
  assert.equal(labels[50], '50: In the Hands of the Fans');
});

test('the season picker opens another season', opts, async () => {
  assert.equal(await js(`document.querySelector('#season').value`), '51');
  assert.equal(await js(`document.querySelectorAll('#season option').length`), readData('index.js').SEASONS.length);
  const l = loaded();
  await js(`(s => { s.value = '20'; s.dispatchEvent(new Event('change')) })(document.querySelector('#season'))`);
  await l;
  assert.equal(await js(`document.querySelector('h1').textContent`), 'Survivor: Heroes vs. Villains');
  await open(`${PAGE}?season=999`);
  assert.equal((await order()).length > 0, true, 'an unknown season falls back to a real one');
});

test('a season without a cast says so', opts, async () => {
  const empty = readData('index.js').SEASONS.find(s => !s.players);
  if (!empty) return;
  await openSeason(empty.number);
  assert.match(await js(`document.querySelector('main').innerText`), /cast has not been announced/i);
  assert.equal(await js(`document.querySelector('#rankings').offsetParent`), null);
});

test('other seasons export too', opts, async () => {
  await openSeason(35);
  const { height } = await exportPng({}, false, 35);
  assert.ok(height > 2000);
  if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, 'export-35.png'), readFileSync(join(profile, 'survivor-35-rankings.png')));
});

test('players who share a first name can be told apart', opts, async () => {
  await openSeason(8);
  await openAlliances();
  await click('#new-alliance');
  const names = await js(`[...document.querySelectorAll('.alliance [data-pick]')].map(e => e.textContent)`);
  assert.equal(new Set(names).size, 18);
});

const mine = { order: ['devin-way', 'ana-sani'], notes: { 'devin-way': 'Tricky <b>\u00e9 \ud83d\udd25</b>\nline two' }, general: 'General text', alliances: [{ name: 'Allies', color: 2, members: ['devin-way', 'ana-sani'] }] };
const saved = () => js(`localStorage.getItem('survivor51')`);
const ready = async () => { for (let i = 0; i < 100 && !(await js(`document.body.dataset.ready === 'yes'`)); i++) await new Promise(r => setTimeout(r, 30)); };
const until = async (expression, what) => { for (let i = 0; i < 100; i++) { if (await js(expression)) return; await new Promise(r => setTimeout(r, 30)); } assert.fail(what); };

// Opens the share window and returns the link it offers.
async function shareLink(setup = '') {
  await click('#share');
  await js(setup || '0');
  await until(`document.querySelector('#share-link').value.includes('#share=')`, 'no share link');
  await new Promise(r => setTimeout(r, 100));
  return js(`document.querySelector('#share-link').value`);
}
// Goes through a blank page, as a link opened in a new tab would.
async function openShared(link) { await open('about:blank'); await open(link); await ready(); }

test('a shared link opens as view only and leaves my own list alone', opts, async () => {
  await seed(mine);
  const link = await shareLink();
  const own = { order: ['rob-antonson'], notes: { 'ana-sani': 'my own' }, general: 'mine', alliances: [] };
  await seed(own);
  const before = await saved();
  await openShared(link);
  assert.deepEqual((await order()).slice(0, 2), ['devin-way', 'ana-sani']);
  assert.equal(await js(`document.querySelector('.card[data-player="devin-way"] textarea').value`), mine.notes['devin-way']);
  assert.equal(await js(`document.querySelector('#general-notes').value`), 'General text');
  assert.deepEqual(await alliances(), [{ name: 'Allies', members: ['devin-way', 'ana-sani'] }]);
  assert.deepEqual(await chips('ana-sani'), ['Allies']);

  // Try every way of editing.
  assert.ok(await js(`[...document.querySelectorAll('textarea, .alliance-name')].every(t => t.readOnly)`));
  assert.ok(await js(`['#new-alliance', '.delete-alliance', '.edit-members', '#share', '.handle'].every(s => !document.querySelector(s)?.checkVisibility())`));
  const [first] = await order(), a = await point(first);
  await mouse('mousePressed', a.x, a.y);
  await mouse('mouseMoved', a.x, a.y + 150);
  await mouse('mouseReleased', a.x, a.y + 150);
  await js(`document.querySelector('[data-id="${first}"] .handle').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))`);
  await js(`document.querySelector('.card textarea').dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#new-alliance').click()`);
  assert.equal((await order())[0], first);
  assert.equal(await saved(), before);

  // In-page links must not drop the shared data from the address.
  await click('nav a.to-tribe');
  assert.ok((await js('location.hash')).startsWith('#share='));
  await openSeason(51);
  assert.equal((await order())[0], 'rob-antonson');
});

test('import asks before replacing my list, then saves the shared one', opts, async () => {
  await seed(mine);
  const link = await shareLink();
  await seed({ order: ['rob-antonson'], general: 'mine' });
  const before = await saved();
  await openShared(link);
  await click('#import');
  assert.equal(await saved(), before, 'the first click only asks');
  await click('#import-cancel');
  assert.equal(await saved(), before);
  await click('#import');
  const l = loaded();
  await click('#import-confirm');
  await l; await ready();
  assert.equal(await js('location.hash'), '');
  assert.deepEqual((await order()).slice(0, 2), ['devin-way', 'ana-sani']);
  assert.equal(await js(`document.querySelector('#general-notes').value`), 'General text');
  assert.equal(await js(`document.querySelector('.card textarea').readOnly`), false);
  await reload(); await ready();
  assert.deepEqual(await alliances(), [{ name: 'Allies', members: ['devin-way', 'ana-sani'] }]);
});

test('import saves at once when I have no list yet', opts, async () => {
  await seed(mine);
  const link = await shareLink();
  await js('localStorage.clear()');
  await openShared(link);
  const l = loaded();
  await click('#import');
  await l; await ready();
  assert.equal((await order())[0], 'devin-way');
  assert.ok(await saved());
});

test('parts left out of a share are not shown, and not replaced by import', opts, async () => {
  await seed(mine);
  const link = await shareLink(`for (const id of ['share-notes', 'share-alliances']) document.querySelector('#' + id).click()`);
  await seed({ order: ['rob-antonson'], notes: { 'ana-sani': 'my own' }, general: 'mine', alliances: [{ name: 'Old', color: 0, members: ['ana-sani'] }] });
  await openShared(link);
  assert.equal(await js(`[...document.querySelectorAll('textarea')].map(t => t.value).join('')`), '');
  assert.deepEqual(await alliances(), []);
  await click('#import');
  const l = loaded();
  await click('#import-confirm');
  await l; await ready();
  assert.equal((await order())[0], 'devin-way');
  assert.equal(await js(`document.querySelector('#general-notes').value`), 'mine');
  assert.deepEqual((await alliances()).map(a => a.name), ['Old']);
});

test('a damaged share link says so and changes nothing', opts, async () => {
  await seed(mine);
  const link = await shareLink(), before = await saved();
  for (const bad of [link.slice(0, -12), link.replace('season=51', 'season=50'), link.replace(/#share=.*/, '#share=%%%')]) {
    await openShared(bad);
    assert.match(await js(`document.querySelector('#shared-banner').innerText`), /damaged|incomplete/i);
    assert.ok(!(await js(`document.querySelector('#import')?.checkVisibility() ?? false`)));
    assert.notEqual((await order())[0], undefined);
    assert.equal(await js(`document.querySelector('#general-notes').value`), '');
  }
  assert.equal(await saved(), before);
});

test('pasting a share link into an open season page opens it', opts, async () => {
  await seed(mine);
  const link = await shareLink();
  await seed({ order: ['rob-antonson'] });
  const l = loaded();
  await js(`location.hash = ${JSON.stringify(new URL(link).hash)}`);
  await l; await ready();
  assert.equal((await order())[0], 'devin-way');
  assert.ok(await js(`document.querySelector('#shared-banner').checkVisibility()`));
});

test('a page opened from a file asks for a web address before making a QR code', opts, async () => {
  await seed(mine);
  const local = await shareLink();
  assert.ok(local.startsWith('file:'));
  assert.equal(await js(`document.querySelector('#qr').checkVisibility()`), false);
  await type('#share-address', 'https://example.com/survivor/');
  await until(`document.querySelector('#share-link').value.startsWith('https://example.com/survivor/?season=51#share=')`, 'address not used');
  assert.equal(await js(`document.querySelector('#qr').checkVisibility()`), true);
  await reload();
  assert.ok((await shareLink()).startsWith('https://example.com/survivor/'), 'the address is remembered');
});

test('a very long share still has a link, but no QR code', opts, async () => {
  // Varied text, so that it does not compress away.
  let n = 7; const text = Array.from({ length: 6000 }, () => String.fromCharCode(97 + (n = (n * 1103515245 + 12345) % 2147483648) % 26)).join('');
  await seed({ general: text });
  await js(`localStorage.setItem('survivor-share-address', 'https://example.com/')`);
  const link = await shareLink();
  assert.equal(await js(`document.querySelector('#qr').checkVisibility()`), false);
  assert.match(await js(`document.querySelector('#qr-message').innerText`), /too (much|long)/i);
  await openShared(link.replace('https://example.com/', PAGE));
  assert.equal(await js(`document.querySelector('#general-notes').value`), text);
});

test('sharing works from a website, where the QR code holds the same link', opts, async () => {
  const server = createServer((request, response) => {
    const path = new URL(request.url, 'http://x').pathname.replace(/^\/$/, '/index.html');
    try {
      const body = readFileSync(new URL('.' + path, SITE));
      response.setHeader('content-type', path.endsWith('.js') ? 'text/javascript' : path.endsWith('.html') ? 'text/html; charset=utf-8' : 'image/jpeg');
      response.end(body);
    } catch { response.statusCode = 404; response.end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try {
    const site = `http://127.0.0.1:${server.address().port}/`;
    await open(`${site}?season=51`); await ready();
    await seed(mine); await ready();
    const link = await shareLink();
    assert.ok(link.startsWith(`${site}?season=51#share=`));
    assert.equal(await js(`document.querySelector('#share-address').checkVisibility()`), false);
    await until(`document.querySelector('#qr').checkVisibility()`, 'no QR code');
    const picture = await js(`document.querySelector('#qr').toDataURL()`);
    if (process.env.SHOTS) {
      writeFileSync(join(process.env.SHOTS, 'qr.png'), Buffer.from(picture.split(',')[1], 'base64'));
      writeFileSync(join(process.env.SHOTS, 'qr.txt'), link);
    }
    await js('localStorage.clear()');
    await openShared(link);
    assert.equal((await order())[0], 'devin-way');
    assert.equal(await saved(), null);
  } finally { server.closeAllConnections(); server.close(); }
});

test('search engines and AI crawlers are told to stay away', () => {
  const page = readFileSync(new URL('index.html', SITE), 'utf8');
  const head = page.slice(0, page.indexOf('</head>'));
  const rules = head.match(/<meta name="robots" content="([^"]+)">/)?.[1].split(/,\s*/) ?? [];
  for (const rule of ['noindex', 'nofollow', 'noarchive', 'nosnippet', 'noimageindex', 'noai', 'noimageai']) assert.ok(rules.includes(rule), rule);
  const robots = readFileSync(new URL('robots.txt', SITE), 'utf8').replace(/^#.*\n/gm, '');
  const groups = robots.trim().split(/\n\s*\n/);
  for (const group of groups) assert.match(group, /^(User-agent: \S+\n)+Disallow: \/$/);
  for (const agent of ['*', 'GPTBot', 'ClaudeBot', 'Google-Extended', 'CCBot', 'PerplexityBot']) assert.ok(robots.includes(`User-agent: ${agent}\n`), agent);
});

if (process.env.SHOTS) test('screenshots', { timeout: 40000 }, async () => {
  await js(`localStorage.setItem('survivor51', JSON.stringify({ order: ['devin-way','alexis-levine'], notes: { 'devin-way': 'Sample note: plays quietly, watch his alliances' }, general: '' }))`);
  await reload();
  await js(`document.querySelector('[data-id="alexis-levine"] .note-toggle').click()`);
  const sample = { order: ['sharonda-cox', 'devin-way', 'alexis-levine'], notes: { 'devin-way': 'Sample note: plays quietly, watch his alliances. '.repeat(3), 'ana-sani': 'First line\nSecond line' }, general: 'Sample general note.\n\nAnother paragraph.' };
  writeFileSync(join(process.env.SHOTS, 'export-plain.png'), (await exportPng(sample, false)).png);
  writeFileSync(join(process.env.SHOTS, 'export-notes.png'), (await exportPng(sample, true)).png);
  for (const [n, w, h, y] of [['desktop', 1440, 1000, 0], ['scrolled', 1440, 1000, 700], ['phone', 390, 844, 0], ['phone-rank', 390, 844, -1]]) {
    await size(w, h);
    await js(y < 0 ? `document.querySelector('#rankings').scrollIntoView({behavior:'instant'})` : `scrollTo({top:${y},behavior:'instant'})`);
    await js('new Promise(r => setTimeout(r, 400))');
    writeFileSync(join(process.env.SHOTS, n + '.png'), Buffer.from((await send('Page.captureScreenshot')).data, 'base64'));
  }
  await seed({ alliances: [{ id: 'a', name: 'Sample alliance', color: 0, members: ['devin-way', 'angelica-loblack', 'aaliyah-puglia'] }, { id: 'b', name: 'Second sample', color: 1, members: ['devin-way', 'ana-sani'] }] });
  for (const [n, w, h] of [['ally-desktop', 1440, 1000], ['ally-phone', 390, 844]]) {
    await size(w, h);
    await reload();
    await openAlliances();
    await click('.alliance .edit-members');
    await js(w < 500 ? `document.querySelector('#rankings').scrollIntoView({behavior:'instant'})` : `scrollTo({top:300,behavior:'instant'})`);
    await js('new Promise(r => setTimeout(r, 400))');
    writeFileSync(join(process.env.SHOTS, n + '.png'), Buffer.from((await send('Page.captureScreenshot')).data, 'base64'));
  }
  await click('.views [data-view="ranking-view"]');
  await size(1440, 1000);
  writeFileSync(join(process.env.SHOTS, 'ally-ranks.png'), Buffer.from((await send('Page.captureScreenshot')).data, 'base64'));
  for (const [n, season, w, h] of [['s1', 1, 1440, 1000], ['s8', 8, 1440, 1000], ['s35-phone', 35, 390, 844], ['s52', 52, 1440, 1000]]) {
    await size(w, h);
    await openSeason(season);
    await js('new Promise(r => setTimeout(r, 400))');
    writeFileSync(join(process.env.SHOTS, n + '.png'), Buffer.from((await send('Page.captureScreenshot')).data, 'base64'));
  }
  await openSeason(51);
  await seed(mine);
  await js(`localStorage.setItem('survivor-share-address', 'https://example.com/survivor/')`);
  const link = (await shareLink()).replace('https://example.com/survivor/', PAGE);
  await exportPng({ ...mine, order: ['devin-way', 'ana-sani'] }, true, 51, { alliances: true, qr: true });
  writeFileSync(join(process.env.SHOTS, 'export-all.png'), readFileSync(join(profile, 'survivor-51-rankings.png')));
  const shot = async n => writeFileSync(join(process.env.SHOTS, n + '.png'), Buffer.from((await send('Page.captureScreenshot')).data, 'base64'));
  for (const [n, w, h] of [['share-desktop', 1440, 1000], ['share-phone', 390, 844]]) { await size(w, h); await shot(n); }
  await openShared(link);
  await click('#import');
  for (const [n, w, h] of [['view-phone', 390, 844], ['view-desktop', 1440, 1000]]) { await size(w, h); await js('new Promise(r => setTimeout(r, 300))'); await shot(n); }
});
