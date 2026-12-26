import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const config = path => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
const domains = c => c.routes.map(r => r.pattern);

test('previews and the live site never share a Worker or an address', () => {
  const live = config('wrangler.jsonc'), preview = config('deploy/preview.jsonc');
  assert.deepEqual(domains(live), ['survivor.wsguede.com']);
  assert.deepEqual(domains(preview), ['survivor-dev.wsguede.com']);
  assert.notEqual(live.name, preview.name);
  for (const c of [live, preview]) assert.equal(c.workers_dev, false);
});

test('closing the preview replaces it with a page that serves nothing', async () => {
  const preview = config('deploy/preview.jsonc'), closed = config('deploy/preview-closed.jsonc');
  assert.equal(closed.name, preview.name);
  assert.deepEqual(closed.routes, preview.routes);
  assert.equal(closed.assets, undefined, 'no site files may be left behind');
  const { default: worker } = await import(new URL(`../deploy/${closed.main}`, import.meta.url));
  for (const path of ['', '?season=51', 'index.html', 'seasons/51/cast.js']) {
    const response = await worker.fetch(new Request(`https://survivor-dev.wsguede.com/${path}`));
    assert.equal(response.status, 404);
    assert.match(response.headers.get('x-robots-tag'), /noindex/);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});
