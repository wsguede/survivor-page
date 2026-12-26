import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextTag, releaseNotes, versionName } from '../tools/release.mjs';

test('tags are the UTC date plus a counter for that day', () => {
  const day = new Date('2027-01-05T23:30:00Z');
  assert.equal(nextTag([], day), 'v2027.01.05.1');
  assert.equal(nextTag(['v2027.01.04.7', 'v2027.01.05.1', 'other'], day), 'v2027.01.05.2');
  // Compared as numbers: 10 comes after 9.
  assert.equal(nextTag(['v2027.01.05.9', 'v2027.01.05.10'], day), 'v2027.01.05.11');
});

test('notes group commits by type and keep the ones that do not fit', () => {
  const notes = releaseNotes([
    { sha: 'aaaaaaa1', subject: 'feat(site): add share button (#12)' },
    { sha: 'bbbbbbb2', subject: 'fix(data): correct a name' },
    { sha: 'ccccccc3', subject: 'chore(ci)!: drop old host' },
    { sha: 'ddddddd4', subject: 'Something else' },
  ], { repo: 'me/site', from: 'v1', to: 'v2' });
  assert.equal(notes, [
    '## Breaking changes', '', '- **ci:** drop old host (ccccccc)', '',
    '## New', '', '- **site:** add share button (#12) (aaaaaaa)', '',
    '## Fixed', '', '- **data:** correct a name (bbbbbbb)', '',
    '## Other', '', '- Something else (ddddddd)', '',
    '[All changes](https://github.com/me/site/compare/v1...v2)', ''].join('\n'));
  assert.match(releaseNotes([{ sha: 'a', subject: 'feat: x' }], { repo: 'me/site', to: 'v1' }), /commits\/v1/);
});

test('a build of main is named after its release, and any other build after its commit', () => {
  const now = new Date('2027-01-05T12:00:00Z'), sha = 'abcdef1234567890', tags = ['v2027.01.05.1'];
  assert.equal(versionName({ ref: 'refs/heads/main', sha, tags, tagsHere: [], now }), 'v2027.01.05.2');
  assert.equal(versionName({ ref: 'refs/heads/main', sha, tags, tagsHere: ['v2027.01.05.1'], now }), 'v2027.01.05.1', 'running a release again keeps its name');
  assert.equal(versionName({ ref: 'refs/pull/7/merge', sha, pr: '7', tags, tagsHere: [], now }), 'preview of #7 (abcdef1)');
  assert.equal(versionName({ ref: 'refs/heads/other', sha, tags, tagsHere: [], now }), 'preview (abcdef1)');
});
