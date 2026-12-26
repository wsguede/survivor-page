import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test('the build holds the whole site and nothing else', () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const out = join(mkdtempSync(join(tmpdir(), 'survivor-build-')), 'dist');
  try {
    execFileSync(process.execPath, [join(root, 'tools/build.mjs'), out], { env: { ...process.env, SITE_VERSION: 'v2027.01.05.1 "<b>&' } });
    assert.ok(readFileSync(join(out, 'index.html'), 'utf8').includes('<meta name="version" content="v2027.01.05.1 &quot;&lt;b>&amp;">'));
    assert.deepEqual(readdirSync(out).sort(), ['_headers', 'episodes.js', 'export.js', 'index.html', 'progress.js', 'qrcode.js', 'rankings.js', 'robots.txt', 'season.js', 'seasons', 'share-code.js', 'share.js']);
    const files = dir => readdirSync(dir, { recursive: true }).filter(f => !f.endsWith('.DS_Store')).sort();
    assert.deepEqual(files(join(out, 'seasons')), files(join(root, 'seasons')));
    // Covers the photos too, which cannot hold a robots tag.
    assert.match(readFileSync(join(out, '_headers'), 'utf8'), /^\/\*\n {2}X-Robots-Tag: noindex, .*noai/m);
    assert.ok(!existsSync(join(out, 'tests')));
  } finally { rmSync(join(out, '..'), { recursive: true, force: true }); }
});
