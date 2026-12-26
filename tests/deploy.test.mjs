import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('one Worker serves the live site and its previews', () => {
  const config = JSON.parse(read('wrangler.jsonc').replace(/^\s*\/\/.*$/gm, ''));
  assert.deepEqual(config.routes, [{ pattern: 'survivor.wsguede.com', custom_domain: true }]);
  assert.equal(config.workers_dev, false, 'the live site has one address');
  assert.equal(config.preview_urls, true);
  assert.ok(config.previews, 'wrangler preview needs this block');
});

test('the workflow creates and deletes the same preview', () => {
  const workflow = read('.github/workflows/deploy.yml');
  const names = [...workflow.matchAll(/wrangler@\S+ preview (?:delete )?--name (\S+)/g)].map(m => m[1]);
  assert.deepEqual(names, ['dev', 'dev']);
  // Cloudflare picks the address, so the pull request shows the one it reports.
  assert.match(workflow, /url: \$\{\{ steps\.preview\.outputs\.url \}\}/);
  const addresses = new Set(workflow.match(/https:\/\/[a-z-]+\.wsguede\.workers\.dev/g));
  assert.deepEqual([...addresses], ['https://dev-survivor-page.wsguede.workers.dev']);
});
