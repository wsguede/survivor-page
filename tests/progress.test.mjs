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

test('a player who did not finish has no place, and nobody else moves', () => {
  const mine = list();
  P.endEpisode(mine, ['c']);
  P.endEpisode(mine, ['a', 'e'], { a: 'Hurt a knee', b: 'still playing' });
  const exits = ids => ids.map(id => plain(P.exit(mine.progress, id, 5)));
  assert.deepEqual(exits(['c', 'a', 'e']), [{ episode: 1, place: 5 }, { episode: 2, place: null, dnf: 'Hurt a knee' }, { episode: 2, place: 3 }], 'the last two still take 2nd and 1st');
  assert.deepEqual(['c', 'a'].map(id => P.result(P.exit(mine.progress, id, 5))), ['Out · 5th', 'DNF']);
  assert.deepEqual(plain(mine.progress.episodes[1].dnf), { a: 'Hurt a knee' });
  const p = read({ episodes: [{ out: ['a', 'b', 'c'], dnf: { a: 5, b: '', c: 'x'.repeat(999), d: 'not out' } }, { out: ['d'], dnf: 'x' }] });
  assert.deepEqual(plain(p.episodes.map(e => Object.keys(e.dnf))), [['b', 'c'], []]);
  assert.equal(p.episodes[0].dnf.c.length, 500);
});

test('a player can be marked DNF while the episode is still open', () => {
  const mine = list(), p = mine.progress, exits = ids => ids.map(id => plain(P.exit(p, id, 5)));
  P.endEpisode(mine, ['c']);
  p.open.picked = ['e', 'a'];
  P.markDnf(p, 'a', 'Hurt a knee');
  assert.deepEqual(plain(p.open), { out: ['a'], dnf: { a: 'Hurt a knee' }, picked: ['e'] });
  assert.ok(P.isOut(p, 'a'));
  assert.deepEqual(exits(['a', 'e']), [{ episode: 2, place: null, dnf: 'Hurt a knee' }, null]);
  P.markDnf(p, 'a', 'Hurt an ankle');
  assert.deepEqual(plain(p.open.out), ['a'], 'marking again only changes the comment');
  P.endEpisode(mine, p.open.picked, p.open.dnf);
  assert.deepEqual(exits(['c', 'a', 'e']), [{ episode: 1, place: 5 }, { episode: 2, place: null, dnf: 'Hurt an ankle' }, { episode: 2, place: 3 }]);
  assert.deepEqual(plain(p.open), { out: [], dnf: {}, picked: [] });
  // Opening it again keeps the order: DNF players who left first are still out, and the rest are picked.
  P.markDnf(p, 'b', 'Newer');
  P.reopenEpisode(mine);
  assert.deepEqual(plain(p.open), { out: ['a'], dnf: { a: 'Hurt an ankle', b: 'Newer' }, picked: ['e', 'b'] });
  P.undoDnf(p, 'a');
  assert.equal(P.isOut(p, 'a'), false);
  assert.deepEqual(plain(p.open.dnf), { b: 'Newer' });
});

test('damaged data about the open episode is left out', () => {
  for (const bad of [undefined, 'x', { out: 5, picked: {}, dnf: [] }]) assert.deepEqual(plain(read({ open: bad }).open), { out: [], dnf: {}, picked: [] });
  const p = read({ episodes: [{ out: ['a'] }], open: { out: ['a', 'b', 'b', 'x'], picked: ['b', 'c', 'c', 'd', 'e'], dnf: { c: 'why', e: 5, a: 'x' } } });
  assert.deepEqual(plain(p.open), { out: ['b'], dnf: { c: 'why', b: '' }, picked: ['c', 'd'] }, 'one player always stays in');
  assert.equal(P.isEmpty(read({ open: { picked: ['a'] } })), true, 'a pick is not a result yet');
  assert.equal(P.isEmpty(read({ open: { out: ['a'] } })), false);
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
    idols: { a: 2, b: 0, c: 'x', d: 500 },
  });
  assert.deepEqual(plain(P.outOrder(p)), ['a', 'b', 'c', 'd'], 'one player always stays in');
  assert.deepEqual(plain(p.tribes), [{ id: 'red', name: '', color: P.NO_TRIBE, members: ['a'] }, { id: 'two', name: 'Two', color: '#aabbcc', members: ['b'] }]);
  assert.equal(p.merge.color, P.NO_TRIBE);
  assert.deepEqual(plain(p.tribeWins), { red: 2 });
  assert.deepEqual(plain(p.playerWins), {});
  assert.deepEqual(plain(p.idols), { a: 2, d: 9 });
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
