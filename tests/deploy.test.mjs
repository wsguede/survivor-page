import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('one Worker serves the live site and its previews', () => {
  const config = JSON.parse(read('wrangler.jsonc').replace(/^\s*\/\/.*$/gm, ''));
  assert.deepEqual(config.routes, [
    { pattern: 'survivor.wsguede.com', custom_domain: true },
    { pattern: 'wsguede.com', custom_domain: true, enabled: false, previews_enabled: true },
  ], 'wsguede.com carries previews only, never the live site');
  assert.equal(config.workers_dev, false, 'the live site has one address');
  assert.equal(config.preview_urls, false, 'previews have one address');
  assert.ok(config.previews, 'wrangler preview needs this block');
});

test('the workflow creates and deletes the same preview', () => {
  const workflow = read('.github/workflows/deploy.yml');
  const names = [...workflow.matchAll(/wrangler@\S+ preview (?:delete )?--name (\S+)/g)].map(m => m[1]);
  assert.deepEqual(names, ['survivor-dev', 'survivor-dev']);
  const addresses = new Set(workflow.match(/https:\/\/[a-z.-]+\.(?:wsguede\.com|workers\.dev)/g));
  assert.deepEqual([...addresses].sort(), ['https://survivor-dev.wsguede.com', 'https://survivor.wsguede.com']);
});

test('the version on the page is the version that is released', () => {
  const workflow = read('.github/workflows/deploy.yml');
  assert.match(workflow, /SITE_VERSION: \$\{\{ steps\.version\.outputs\.name \}\}/, 'the build gets the version');
  assert.match(workflow, /RELEASE_TAG: \$\{\{ needs\.test\.outputs\.version \}\}/, 'the release reuses it');
  assert.match(workflow, /^concurrency:\n {2}.*\n {2}group: .*'main'/m, 'two builds of main cannot pick the same version');
});
