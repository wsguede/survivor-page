// Tests the season data rules without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const window = {};
vm.runInNewContext(readFileSync(new URL('../progress.js', import.meta.url), 'utf8'), { window, structuredClone });
const P = window.Progress;
const plain = value => JSON.parse(JSON.stringify(value));
const season = { tribes: [{ id: 'red', name: 'Red', color: '#f00', players: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }, { id: 'blue', name: 'Blue', color: '#0000ff', players: [{ id: 'd' }, { id: 'e' }] }] };
const ids = new Set('abcde');
const read = saved => P.read(saved, ids, notes => notes ?? {}, alliances => alliances ?? []);
const list = () => ({
  notes: { a: 'on a', b: 'on b', c: ' ' },
  alliances: [{ name: 'Pair', members: ['a', 'b'] }, { name: 'Trio', members: ['a', 'c', 'd'] }, { name: 'Empty', members: [] }],
  progress: read(),
});

test('places count down in the order players left', () => {
  const mine = list();
  P.endEpisode(mine, ['c', 'a']);
  P.endEpisode(mine, []);
  P.endEpisode(mine, ['e']);
  assert.deepEqual(['c', 'a', 'e'].map(id => plain(P.exit(mine.progress, id, 5))),
    [{ episode: 1, place: 5 }, { episode: 1, place: 4 }, { episode: 3, place: 3 }]);
  assert.equal(P.exit(mine.progress, 'b', 5), null);
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22].map(P.ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd']);
});

test('ending an episode locks notes and ends alliances with one player left', () => {
  const mine = list();
  P.endEpisode(mine, ['a']);
  assert.deepEqual(plain(mine.notes), {});
  assert.deepEqual(plain(mine.progress.episodes[0].notes), { a: 'on a', b: 'on b' });
  assert.deepEqual(plain(mine.alliances.map(a => a.name)), ['Trio', 'Empty']);
  mine.alliances[0].members.pop();
  assert.deepEqual(plain(mine.progress.episodes[0].alliances), list().alliances, 'later changes do not reach the locked copy');
});

test('reopening an episode restores it and keeps newer notes', () => {
  const mine = list();
  P.endEpisode(mine, ['a']);
  mine.notes.b = 'newer';
  P.reopenEpisode(mine);
  assert.deepEqual(plain(mine.notes), { a: 'on a', b: 'on b\nnewer' });
  assert.deepEqual(plain(mine.alliances.map(a => a.name)).sort(), ['Empty', 'Pair', 'Trio']);
  assert.ok(P.isEmpty(mine.progress));
});

test('damaged or hostile data is left out', () => {
  for (const bad of [null, 5, 'x', [], { episodes: 'x', tribes: 5, merge: 'x', tribeWins: [] }]) assert.ok(P.isEmpty(read(bad)));
  const p = read({
    episodes: [null, { out: ['a', 'a', 'nobody', 'b'] }, { out: ['a', 'c', 'd', 'e'] }],
    tribes: [
      { id: '"><b>', name: 'Bad' }, { id: ['red'], name: 'Bad' },
      { id: 'red', name: 7, color: 'url(https://example.com)', members: ['a', 'a', 'x'] }, { id: 'red' },
      { id: 'two', name: 'Two', color: '#abc', members: ['a', 'b'] },
    ],
    merge: { name: 'M', color: 'red;}' },
    tribeWins: { red: 2, two: -1, x: 'y' },
    playerWins: { a: 1.5 },
    idols: { a: 2, b: 0, c: 'x' },
  });
  assert.deepEqual(plain(P.outOrder(p)), ['a', 'b', 'c', 'd'], 'one player always stays in');
  assert.deepEqual(plain(p.tribes), [{ id: 'red', name: '', color: P.NO_TRIBE, members: ['a'] }, { id: 'two', name: 'Two', color: '#aabbcc', members: ['b'] }]);
  assert.equal(p.merge.color, P.NO_TRIBE);
  assert.deepEqual(plain(p.tribeWins), { red: 2 });
  assert.deepEqual(plain(p.playerWins), {});
  assert.deepEqual(plain(p.idols), { a: 2 });
  assert.equal(P.isEmpty(read({ idols: { a: 1 } })), false, 'idols alone are worth sharing');
  assert.equal(P.count(p.tribeWins, 'constructor'), 0);
});

test('tribes follow the cast file until they are changed', () => {
  const p = read();
  assert.deepEqual(plain(P.tribes(p, season))[1], { id: 'blue', name: 'Blue', color: '#0000ff', members: ['d', 'e'] });
  assert.equal(p.tribes, null);
  P.addTribe(p, season);
  P.move(p, season, 'a', 'new-1');
  P.move(p, season, 'd', null);
  assert.deepEqual(plain(p.tribes.map(t => t.members)), [['b', 'c'], ['e'], ['a']]);
  p.tribeWins['new-1'] = 1;
  p.tribes.pop();
  P.addTribe(p, season);
  assert.equal(p.tribes.at(-1).id, 'new-2', 'a new tribe does not get the wins of a deleted one');
});
