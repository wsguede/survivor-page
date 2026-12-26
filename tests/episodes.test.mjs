// Tests episodes, eliminations, tribes and challenge wins in a real browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { alliances, chips, click, exportPng, js, loaded, mouse, openAlliances, openShared, opts, order, point, ready, reload, saved, seed, send, shareLink, size, type, useBrowser } from './browser.mjs';

useBrowser();

const openEpisodes = () => click('.views [data-view="episode-view"]');
const openTribes = () => click('.views [data-view="tribe-view"]');
const text = selector => js(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? null`);
const visible = selector => js(`document.querySelector(${JSON.stringify(selector)})?.checkVisibility() ?? false`);
const card = id => `.card[data-player="${id}"]`;
const tribe = id => `.tribe-edit[data-tribe="${id}"]`;
const section = id => js(`document.querySelector('${card(id)}').closest('section').getAttribute('aria-label')`);
async function endEpisode(...out) {
  await openEpisodes();
  for (const id of out) await click(`#out-picker [data-out="${id}"]`);
  await click('#end-episode');
}
// Sets a text or color box the way a visitor would.
const fill = (selector, value) => js(`(b => { b.value = ${JSON.stringify(value)}; b.dispatchEvent(new Event('input', { bubbles: true })); })(document.querySelector(${JSON.stringify(selector)}))`);
const list = {
  order: ['devin-way', 'ana-sani', 'brady-booker'],
  notes: { 'devin-way': 'Devin <b>one</b>', 'ana-sani': 'Ana one' },
  alliances: [{ name: 'Pair', color: 0, members: ['devin-way', 'ana-sani'] }, { name: 'Trio', color: 1, members: ['devin-way', 'ana-sani', 'brady-booker'] }],
};

test('several players can go out in one episode, and the order sets their place', opts, async () => {
  await endEpisode('brady-booker', 'devin-way');
  await endEpisode();
  await endEpisode('ana-sani');
  const check = async () => {
    assert.match(await text(`${card('brady-booker')} .out-flag`), /Out · 21st/);
    assert.match(await text(`${card('devin-way')} .out-flag`), /Out · 20th/);
    assert.match(await text(`${card('ana-sani')} .out-flag`), /Out · 19th/);
    assert.match(await text(`${card('ana-sani')} .out-line`), /episode 3/i);
    assert.equal(await js(`document.querySelectorAll('.out-flag').length`), 3);
    assert.equal(await section('ana-sani'), 'Out of the game');
    assert.match(await text('[data-id="ana-sani"] .rank-out'), /Out · 19th/);
    assert.match(await text('#summary'), /18 of 21 castaways left · Episode 4/);
  };
  await check();
  await reload();
  await check();
  assert.equal((await order()).length, 21, 'the ranking keeps everyone');
});

test('a player can be taken off the list before the episode ends', opts, async () => {
  await openEpisodes();
  for (const id of ['ana-sani', 'devin-way', 'ana-sani']) await click(`#out-picker [data-out="${id}"]`);
  assert.match(await text('#out-order'), /Devin.*21st/s);
  assert.equal(await js(`document.querySelectorAll('#out-order li').length`), 1);
  assert.equal(await js(`document.querySelectorAll('.card.out').length`), 0, 'nothing changes until the episode ends');
  await click('#end-episode');
  assert.equal(await js(`document.querySelectorAll('.card.out').length`), 1);
});

test('ending an episode locks notes and starts new ones', opts, async () => {
  await seed(list);
  await endEpisode('devin-way');
  const now = `${card('ana-sani')} .card-note`, past = `${card('ana-sani')} .history`;
  assert.equal(await js(`document.querySelector('${now}').value`), '');
  assert.equal(await js(`document.querySelector('${past} p').textContent`), 'Ana one');
  await type(now, 'Ana two');
  assert.equal(await js(`document.querySelector('${past} p').textContent`), 'Ana one', 'old notes do not change');
  // The player who is out has no box for new notes, but the old ones show at once.
  assert.equal(await visible(`${card('devin-way')} .card-note`), false);
  assert.ok(await visible(`${card('devin-way')} .history p`));
  assert.equal(await js(`document.querySelector('${card('devin-way')} .history p').textContent`), 'Devin <b>one</b>');
  await endEpisode();
  await reload();
  assert.deepEqual(await js(`[...document.querySelectorAll('${past} p')].map(p => p.textContent)`), ['Ana two', 'Ana one'], 'newest first');
  // The ranking list offers the same history.
  await click('.views [data-view="ranking-view"]');
  await click('[data-id="devin-way"] .note-toggle');
  assert.ok(await visible('[data-id="devin-way"] .history'));
  assert.equal(await visible('[data-id="devin-way"] textarea'), false);
});

test('alliances of a player who is out are locked, and alliances of one are removed', opts, async () => {
  await seed(list);
  await endEpisode('devin-way');
  assert.deepEqual((await alliances()).map(a => a.name), ['Trio']);
  assert.deepEqual(await chips('ana-sani'), ['Trio']);
  assert.deepEqual(await chips('devin-way'), ['Pair', 'Trio']);
  await openAlliances();
  await fill('.alliance-name', 'Renamed');
  assert.equal(await js(`document.querySelectorAll('.alliance [data-pick="devin-way"]').length`), 0, 'only active players can join');
  assert.ok(await visible('.alliance .member.out'));
  await reload();
  assert.deepEqual(await chips('devin-way'), ['Pair', 'Trio'], 'later changes do not reach the locked copy');
  assert.deepEqual(await chips('ana-sani'), ['Renamed']);
  await openEpisodes();
  await js(`document.querySelector('#past-episodes details').open = true`);
  assert.match(await text('#past-episodes'), /Episode 1.*Devin.*21st.*Pair.*Ana one/s);
});

test('the last episode can be opened again', opts, async () => {
  await seed(list);
  await endEpisode('devin-way');
  await type(`${card('ana-sani')} .card-note`, 'later');
  await click('#reopen-episode');
  assert.equal(await section('devin-way'), 'Toka', 'back in the tribe at once');
  assert.match(await text('#summary'), /shown by starting tribe/);
  await reload();
  assert.equal(await js(`document.querySelectorAll('.card.out').length`), 0);
  assert.equal(await js(`document.querySelector('${card('ana-sani')} .card-note').value`), 'Ana one\nlater');
  assert.deepEqual((await alliances()).map(a => a.name).sort(), ['Pair', 'Trio']);
});

test('challenge wins are counted for each tribe', opts, async () => {
  await openTribes();
  await click(`${tribe('toka')} .less`);
  for (let i = 0; i < 3; i++) await click(`${tribe('toka')} .more`);
  await click(`${tribe('toka')} .less`);
  await reload();
  assert.equal(await text('#tribe-toka .tribe p'), '11 castaways · 2 challenge wins');
  assert.equal(await js(`document.querySelector('${tribe('toka')} .win-count').textContent`), '2');
});

test('individual wins open only after the merge', opts, async () => {
  await openTribes();
  assert.equal(await visible('#player-wins'), false);
  await click('#merge-tribes');
  assert.equal(await js(`document.querySelectorAll('main section').length`), 1);
  assert.equal(await js(`document.querySelectorAll('.tribe-edit .wins').length`), 0, 'no tribe wins without tribes');
  await click('#player-wins [data-player="ana-sani"] .more');
  await fill('.merge-edit .tribe-name', 'Final <i>tribe</i>');
  await reload();
  assert.equal(await text(`${card('ana-sani')} .win-line`), '1 individual win');
  assert.equal(await section('ana-sani'), 'Final <i>tribe</i>');
  await openTribes();
  await click('#undo-merge');
  assert.equal(await text(`${card('ana-sani')} .win-line`), null);
  assert.ok(await visible(tribe('toka')), 'the tribes come back');
});

test('tribes have their own view, apart from ending an episode', opts, async () => {
  await openTribes();
  assert.ok(await visible(tribe('toka')));
  assert.ok(await visible('#add-tribe') && await visible('#merge-tribes'));
  assert.equal(await visible('#end-episode'), false);
  await openEpisodes();
  await click('#out-picker [data-out="ana-sani"]');
  assert.equal(await visible('.tribe-edit'), false);
  // A swap at the start of an episode ends nothing, and keeps the players picked as out.
  await openTribes();
  await click('#add-tribe');
  await click(`${tribe('new-1')} .edit-tribe`);
  await click(`${tribe('new-1')} [data-pick="devin-way"]`);
  assert.equal(await section('devin-way'), 'New tribe 1');
  assert.equal(await js(`document.querySelectorAll('.card.out').length`), 0);
  await click(`${tribe('new-1')} .delete-tribe`);
  assert.ok(await visible('#undo-tribe'), 'the message shows in the same view');
  await openEpisodes();
  assert.match(await text('#out-order'), /Ana Sani/);
});

test('the ranking order is locked once the first episode ends', opts, async () => {
  await seed(list);
  const before = await order(), first = before[0];
  const tryToMove = async () => {
    await click('.views [data-view="ranking-view"]');
    await js(`document.querySelector('[data-id="${first}"] .handle').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))`);
    const moved = (await order())[0] !== first;
    await js(`scrollTo({ top: 300, behavior: 'instant' })`);
    const [top] = await order(), a = await point(top);
    await mouse('mousePressed', a.x, a.y);
    for (const by of [20, 60, 110]) await mouse('mouseMoved', a.x, a.y + by);
    await mouse('mouseReleased', a.x, a.y + 110);
    return [moved, (await order())[0] !== top];
  };
  assert.deepEqual(await tryToMove(), [true, true], 'free before the first episode ends');
  await seed(list);
  assert.equal(await visible('#order-lock'), false);
  await endEpisode('ana-sani');
  assert.deepEqual(await order(), before, 'ending an episode moves nobody');
  assert.deepEqual(await tryToMove(), [false, false]);
  await reload();
  assert.deepEqual(await order(), before);
  assert.ok(await visible('#order-lock'));
  assert.equal(await visible('.handle'), false);
  await openEpisodes();
  await click('#reopen-episode');
  await click('.views [data-view="ranking-view"]');
  assert.ok(await visible('.handle'), 'free again after episode 1 is opened again');
});

const idolsOn = id => js(`document.querySelectorAll('${card(id)} .idols .idol.filled').length`);
const idolsInList = id => js(`document.querySelectorAll('[data-id="${id}"] .rank-idols .idol.filled').length`);

test('idols are added and taken away on the photo', opts, async () => {
  const add = `${card('ana-sani')} .idol.empty`, take = `${card('ana-sani')} .idol.filled`;
  // The empty idol is in the bottom right corner of the photo.
  const inCorner = () => js(`(() => { const i = document.querySelector('${card('ana-sani')} img').getBoundingClientRect(), b = document.querySelector('${add}').getBoundingClientRect(); return i.right - b.right >= 0 && i.right - b.right < 16 && i.bottom - b.bottom >= 0 && i.bottom - b.bottom < 24; })()`);
  assert.ok(await inCorner());
  assert.equal(await idolsOn('ana-sani'), 0);
  await js(`document.querySelector('${add}').scrollIntoView({ block: 'center', behavior: 'instant' })`);
  const before = await js('scrollY');
  await js(`document.querySelector('${add}').focus()`);
  await click(add);
  await click(add);
  assert.equal(await js('scrollY'), before, 'the page stays in place');
  assert.ok(await js(`document.activeElement.matches('${add}')`), 'keyboard users keep their place');
  assert.equal(await idolsOn('ana-sani'), 2);
  assert.equal(await idolsInList('ana-sani'), 2);
  assert.ok(await inCorner());
  assert.ok(await js(`(l => l.length === 2 && l.every(e => e.getBoundingClientRect().right <= document.querySelector('${add}').getBoundingClientRect().left))([...document.querySelectorAll('${take}')])`), 'filled idols are to the left');
  assert.match(await js(`document.querySelector('${add}').getAttribute('aria-label')`), /Ana Sani/);
  assert.doesNotMatch(await text(card('ana-sani')), /idol/i, 'no text about idols');
  await reload();
  assert.equal(await idolsOn('ana-sani'), 2);
  await click(take);
  assert.equal(await idolsOn('ana-sani'), 1);
  assert.equal(await idolsInList('ana-sani'), 1);
  await click(take);
  await reload();
  assert.equal(await idolsOn('ana-sani'), 0);
  for (let i = 0; i < 9; i++) await click(add);
  assert.equal(await js(`document.querySelector('${add}').disabled`), true, 'nine at most');
  await size(390, 844);
  assert.ok(await inCorner());
  assert.ok(await js(`(i => [...document.querySelectorAll('${card('ana-sani')} .idol')].every(e => { const b = e.getBoundingClientRect(); return b.left >= i.left && b.top >= i.top; }))(document.querySelector('${card('ana-sani')} img').getBoundingClientRect())`), 'all fit the photo on a phone');
});

test('the Idols list and the cards stay in step', opts, async () => {
  await openEpisodes();
  const holders = () => js(`[...document.querySelectorAll('#idol-holders [data-player]')].map(e => e.dataset.player)`);
  await click(`${card('ana-sani')} .idol.empty`);
  assert.deepEqual(await holders(), ['ana-sani']);
  await click('#add-idol');
  await click('#idol-picker [data-idol="devin-way"]');
  assert.equal(await idolsOn('devin-way'), 1);
  await click('#idol-holders [data-player="ana-sani"] .less');
  assert.deepEqual(await holders(), ['devin-way']);
  assert.equal(await idolsOn('ana-sani'), 0);
  assert.ok(await js(`document.activeElement.matches('#add-idol')`));
  // An idol leaves the game with its holder.
  await endEpisode('devin-way');
  assert.equal(await idolsOn('devin-way'), 1);
  assert.equal(await js(`document.querySelectorAll('${card('devin-way')} .idols button').length`), 0);
  assert.deepEqual(await holders(), []);
  await click('#reopen-episode');
  assert.deepEqual(await holders(), ['devin-way']);
});

test('a shared link shows idols, view only', opts, async () => {
  await seed({ progress: { idols: { 'ana-sani': 1 } } });
  await openShared(await shareLink());
  assert.equal(await idolsOn('ana-sani'), 1);
  assert.equal(await idolsInList('ana-sani'), 1);
  assert.equal(await js(`document.querySelectorAll('.idols button, .idol.empty').length`), 0);
  await openEpisodes();
  assert.ok(await visible('#idol-holders [data-player="ana-sani"]'));
  assert.ok(await js(`['#add-idol', '#idol-holders .more', '#idol-holders .less'].every(s => !document.querySelector(s))`));
});

test('tribes and their players can be changed, added and removed', opts, async () => {
  await openTribes();
  await click('#add-tribe');
  assert.ok(await js(`document.activeElement.matches('${tribe('new-1')} .tribe-name')`), 'the new name is ready to type');
  await fill(`${tribe('new-1')} .tribe-name`, 'Fresh');
  await fill(`${tribe('new-1')} .tribe-color`, '#123456');
  await click(`${tribe('new-1')} .edit-tribe`);
  await click(`${tribe('new-1')} [data-pick="devin-way"]`);
  assert.equal(await section('devin-way'), 'Fresh');
  assert.equal(await js(`document.querySelector('${card('devin-way')}').style.getPropertyValue('--buff')`), '#123456');
  assert.equal(await js(`document.querySelector('[data-id="devin-way"]').style.getPropertyValue('--buff')`), '#123456');
  assert.ok(!(await js(`[...document.querySelectorAll('${tribe('toka')} .member')].map(m => m.dataset.player)`)).includes('devin-way'));
  await click(`${tribe('new-1')} [data-pick="devin-way"]`);
  assert.equal(await section('devin-way'), 'No tribe');
  await click(`${tribe('new-1')} [data-pick="devin-way"]`);
  await reload();
  assert.equal(await section('devin-way'), 'Fresh');
  assert.ok((await js(`[...document.querySelectorAll('nav .to-tribe')].map(a => a.textContent)`)).includes('Fresh'));
  await openTribes();
  await click(`${tribe('new-1')} .delete-tribe`);
  assert.equal(await section('devin-way'), 'No tribe');
  await click('#undo-tribe');
  assert.equal(await section('devin-way'), 'Fresh');
  assert.equal(await js(`document.querySelectorAll('.card').length`), 21);
});

// Picks a player as out, marks them as did not finish, and says why.
async function pickDnf(id, why) {
  await click(`#out-picker [data-out="${id}"]`);
  await click(`#out-order [data-player="${id}"] [type="checkbox"]`);
  await fill(`#out-order [data-player="${id}"] textarea`, why);
}

test('an injured player did not finish: no place, and a comment on the card', opts, async () => {
  await endEpisode('brady-booker');
  await openEpisodes();
  assert.equal(await visible('#out-order textarea'), false);
  await pickDnf('devin-way', 'Hurt a <b>knee</b>');
  await click('#out-picker [data-out="ana-sani"]');
  assert.match(await text('#out-order'), /Devin Way: no place.*Ana Sani: 19th/s);
  assert.equal(await js(`document.querySelector('#out-order textarea').value`), 'Hurt a <b>knee</b>', 'picking another player keeps the comment');
  await click('#end-episode');
  await reload();
  assert.equal(await text(`${card('brady-booker')} .out-flag`), 'Out · 21st', 'earlier players keep their place');
  assert.equal(await text(`${card('devin-way')} .out-flag`), 'DNF');
  assert.equal(await text(`${card('devin-way')} .dnf-line`), 'Hurt a <b>knee</b>');
  assert.match(await text(`${card('devin-way')} .out-line`), /did not finish.*episode 2/i);
  assert.equal(await text(`${card('ana-sani')} .out-flag`), 'Out · 19th');
  assert.equal(await text('[data-id="devin-way"] .rank-out'), 'DNF');
  assert.equal(await js(`document.querySelectorAll('.dnf-line').length`), 1);
  await openEpisodes();
  await js(`document.querySelector('#past-episodes details').open = true`);
  assert.match(await text('#past-episodes'), /Devin Way: did not finish. Hurt a <b>knee/);
});

test('opening an episode again keeps the picks and comments, so they can be corrected', opts, async () => {
  await openEpisodes();
  await click('#out-picker [data-out="ana-sani"]');
  await pickDnf('devin-way', 'Wrong text');
  await click('#end-episode');
  await click('#reopen-episode');
  assert.equal(await js(`document.querySelector('#out-order [data-player="devin-way"] textarea').value`), 'Wrong text');
  await fill('#out-order [data-player="devin-way"] textarea', 'Right text');
  await click('#end-episode');
  assert.equal(await text(`${card('ana-sani')} .out-flag`), 'Out · 21st');
  assert.equal(await text(`${card('devin-way')} .dnf-line`), 'Right text');
  await click('#reopen-episode');
  await click('#out-order [data-player="devin-way"] [type="checkbox"]');
  await click('#end-episode');
  assert.equal(await text(`${card('devin-way')} .out-flag`), 'Out · 20th');
  assert.equal(await text(`${card('devin-way')} .dnf-line`), null);
});

test('a DNF at the start of an episode can be corrected on the card when it is opened again', opts, async () => {
  await cardDnf('devin-way', 'Hurt a knee');
  await endEpisode('ana-sani');
  await click('#reopen-episode');
  assert.equal(await text(`${card('devin-way')} .dnf-line`), 'Hurt a knee');
  assert.match(await text('#out-order'), /Ana Sani: 20th/);
  await click(`${card('devin-way')} .dnf-undo`);
  assert.match(await text('#out-order'), /Ana Sani: 21st/);
});

test('a shared link and its import keep DNF', opts, async () => {
  await openEpisodes();
  await pickDnf('devin-way', 'Hurt a knee');
  await click('#end-episode');
  const link = await shareLink();
  await js('localStorage.clear()');
  await openShared(link);
  assert.equal(await text(`${card('devin-way')} .dnf-line`), 'Hurt a knee');
  const l = loaded();
  await click('#import');
  await l; await ready();
  assert.equal(await text(`${card('devin-way')} .out-flag`), 'DNF');
  assert.equal(await text(`${card('devin-way')} .dnf-line`), 'Hurt a knee');
});

// Marks a player as DNF from the button on their card.
async function cardDnf(id, why) {
  await click(`${card(id)} .dnf-button`);
  await fill(`${card(id)} .dnf-form textarea`, why);
  await click(`${card(id)} .dnf-form .main-button`);
}

test('a player can be marked DNF on their card at any time', opts, async () => {
  await seed(list);
  await click(`${card('devin-way')} .dnf-button`);
  assert.ok(await js(`document.activeElement.matches('${card('devin-way')} .dnf-form textarea')`));
  await click(`${card('devin-way')} .dnf-cancel`);
  assert.equal(await visible(`${card('devin-way')} .dnf-form`), false);
  assert.equal(await js(`document.querySelectorAll('.card.out').length`), 0, 'one click alone marks nobody');
  await cardDnf('devin-way', 'Hurt a <b>knee</b>');
  const check = async () => {
    assert.equal(await text(`${card('devin-way')} .out-flag`), 'DNF');
    assert.equal(await text(`${card('devin-way')} .dnf-line`), 'Hurt a <b>knee</b>');
    assert.equal(await section('devin-way'), 'Out of the game');
    assert.match(await text('#summary'), /20 of 21 castaways left · Episode 1/, 'the episode goes on');
  };
  await check();
  await reload();
  await check();
  assert.equal(await js(`document.querySelector('${card('devin-way')} .card-note').readOnly`), true);
  assert.equal(await visible(`${card('devin-way')} .dnf-button`), false);
  assert.ok(await visible(`${card('ana-sani')} .card-note`));
  await openEpisodes();
  assert.match(await text('#episode-boxes'), /Devin Way: did not finish. Hurt a <b>knee/);
  assert.equal(await js(`document.querySelectorAll('#out-picker [data-out="devin-way"]').length`), 0);
  await click('#out-picker [data-out="brady-booker"]');
  assert.match(await text('#out-order'), /20th place/);
  await click('#end-episode');
  assert.equal(await text(`${card('devin-way')} .out-flag`), 'DNF');
  assert.equal(await text(`${card('brady-booker')} .out-flag`), 'Out · 20th');
  assert.equal(await visible(`${card('devin-way')} .dnf-undo`), false, 'an ended episode is locked');
});

test('a DNF comment can be changed, and DNF undone, until the episode ends', opts, async () => {
  await seed(list);
  await cardDnf('devin-way', 'Wrong');
  assert.ok(await js(`(r => r.top >= 0 && r.bottom <= innerHeight)(document.querySelector('${card('devin-way')} .dnf-undo').getBoundingClientRect())`), 'the moved card is on screen');
  await click(`${card('devin-way')} .dnf-edit`);
  assert.equal(await js(`document.querySelector('${card('devin-way')} .dnf-form textarea').value`), 'Wrong');
  await fill(`${card('devin-way')} .dnf-form textarea`, 'Right');
  await click(`${card('devin-way')} .dnf-form .main-button`);
  assert.equal(await text(`${card('devin-way')} .dnf-line`), 'Right');
  await click(`${card('devin-way')} .dnf-undo`);
  assert.equal(await section('devin-way'), 'Toka');
  assert.equal(await js(`document.querySelector('${card('devin-way')} .card-note').value`), 'Devin <b>one</b>');
  assert.equal(await js(`document.querySelector('${card('devin-way')} .card-note').readOnly`), false);
});

test('picks and their comments survive refresh, but are not shared', opts, async () => {
  await openEpisodes();
  await pickDnf('devin-way', 'Not final');
  await reload();
  assert.equal(await js(`document.querySelector('#out-order textarea').value`), 'Not final');
  await cardDnf('ana-sani', 'Final');
  const link = await shareLink();
  await openShared(link);
  assert.ok(!(await js(`ShareCode.decode(location.hash.slice(7)).then(JSON.stringify)`)).includes('Not final'));
  assert.equal(await text(`${card('ana-sani')} .dnf-line`), 'Final');
  assert.equal(await js(`document.querySelectorAll('.dnf-button, .dnf-edit, .dnf-undo').length`), 0);
});

test('the last player left is the winner', opts, async () => {
  const all = await order();
  await seed({ progress: { episodes: [{ out: all.slice(1) }] } });
  assert.match(await text(`${card(all[0])} .out-flag`), /Winner/);
  assert.equal(await js(`document.querySelectorAll('.card.out').length`), 20);
  await openEpisodes();
  assert.equal(await visible('#end-episode'), false);
  assert.ok(await visible('#reopen-episode'));
});

test('a shared link can carry the season, view only', opts, async () => {
  await seed(list);
  await endEpisode('devin-way');
  const link = await shareLink();
  await seed({ general: 'mine' });
  const before = await saved();
  await openShared(link);
  assert.match(await text(`${card('devin-way')} .out-flag`), /21st/);
  assert.deepEqual(await chips('devin-way'), ['Pair', 'Trio']);
  await openEpisodes();
  assert.ok(await js(`['#end-episode', '#reopen-episode', '#add-tribe', '#merge-tribes', '.delete-tribe', '.edit-tribe', '.more', '.less'].every(s => !document.querySelector(s)?.checkVisibility())`));
  assert.ok(await js(`[...document.querySelectorAll('.tribe-name')].every(b => b.readOnly) && [...document.querySelectorAll('.tribe-color')].every(b => b.disabled)`));
  assert.equal(await saved(), before);
  await click('#import');
  const l = loaded();
  await click('#import-confirm');
  await l; await ready();
  assert.match(await text(`${card('devin-way')} .out-flag`), /21st/);
});

test('episode results can be left out of a link, and my own are then kept', opts, async () => {
  await seed(list);
  await endEpisode('devin-way');
  const link = await shareLink(`document.querySelector('#share-episodes').click()`);
  await seed({ progress: { episodes: [{ out: ['ana-sani'] }] } });
  await openShared(link);
  assert.equal(await js(`document.querySelectorAll('.card.out').length`), 0);
  assert.equal(await visible('[data-view="episode-view"]'), false);
  await click('#import');
  const l = loaded();
  await click('#import-confirm');
  await l; await ready();
  assert.deepEqual(await js(`[...document.querySelectorAll('.card.out')].map(c => c.dataset.player)`), ['ana-sani']);
});

test('importing results without notes keeps my locked notes and alliances', opts, async () => {
  await seed(list);
  await endEpisode('devin-way');
  const link = await shareLink(`for (const id of ['share-notes', 'share-alliances']) document.querySelector('#' + id).click()`);
  await seed({ progress: { episodes: [{ out: ['brady-booker'], notes: { 'ana-sani': 'my own' }, alliances: [{ name: 'Mine', color: 0, members: ['ana-sani', 'devin-way'] }] }, { out: [], notes: { 'ana-sani': 'episode two' } }] } });
  await openShared(link);
  assert.equal(await js(`document.querySelectorAll('.history').length`), 0, 'private notes are not in the link');
  assert.deepEqual(await chips('devin-way'), []);
  await click('#import');
  assert.match(await text('#import-question'), /after episode 1/i, 'says which locked notes would go');
  const l = loaded();
  await click('#import-confirm');
  await l; await ready();
  assert.equal(await js(`document.querySelector('${card('ana-sani')} .history p').textContent`), 'my own');
  assert.deepEqual(await chips('devin-way'), ['Mine']);
});

test('the picture shows who is out only when results are included', opts, async () => {
  const progress = { episodes: [{ out: ['devin-way'] }] };
  const plain = await exportPng({}, false);
  const left = await exportPng({ progress }, false);
  const included = await exportPng({ progress }, false, 51, { episodes: true });
  assert.ok(plain.png.equals(left.png));
  assert.ok(!plain.png.equals(included.png));
});

const busy = {
  ...list, notes: { 'ana-sani': 'New note for this episode' },
  progress: {
    episodes: [{ out: ['brady-booker'], notes: { 'ana-sani': 'Played well. '.repeat(12), 'brady-booker': 'Too loud' }, alliances: list.alliances }, { out: ['devin-way', 'mike-pinsky'], dnf: { 'mike-pinsky': 'Hurt a knee in the water challenge, and the doctor took him out of the game.' }, notes: { 'devin-way': 'Trusted the wrong people' }, alliances: list.alliances }],
    tribeWins: { toka: 2 }, playerWins: { 'ana-sani': 2 }, idols: { 'ana-sani': 1, 'angelica-loblack': 2, 'devin-way': 1 },
  },
};

test('the episodes view fits desktop and phone', { timeout: 30000 }, async () => {
  for (const [name, width, height] of [['desktop', 1440, 1000], ['phone', 390, 844]]) {
    for (const merge of [null, { name: 'Longname'.repeat(5), color: '#0f766e' }]) {
      await size(width, height);
      await seed({ ...busy, progress: { ...busy.progress, merge } });
      await openEpisodes();
      await js(`document.querySelectorAll('#past-episodes details').forEach(d => { d.open = true; }); document.querySelector('.edit-tribe')?.click(); document.querySelector('#out-picker button').click(); document.querySelector('#add-idol').click(); document.querySelector('#out-order [type=checkbox]').click()`);
      assert.deepEqual(await js(`document.documentElement.scrollWidth <= innerWidth ? [] : [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > ${width} + 1).map(e => e.tagName + '.' + e.className + '#' + e.id).slice(0, 8)`), [], `page at ${width}`);
      assert.ok(await js(`(p => p.scrollWidth <= p.clientWidth)(document.querySelector('#rankings'))`), `panel at ${width}`);
      await openTribes();
      assert.ok(await js(`(p => p.scrollWidth <= p.clientWidth && document.documentElement.scrollWidth <= innerWidth)(document.querySelector('#rankings'))`), `tribes at ${width}`);
      assert.ok(await js(`[...document.querySelectorAll('.views button')].every(b => b.scrollWidth <= b.clientWidth)`), `view names at ${width}`);
      await openEpisodes();
      if (!process.env.SHOTS) continue;
      const shot = async part => {
        await js('new Promise(r => setTimeout(r, 300))');
        writeFileSync(join(process.env.SHOTS, `episodes-${name}${merge ? '-merged' : ''}-${part}.png`), Buffer.from((await send('Page.captureScreenshot', { captureBeyondViewport: part.endsWith('panel'), ...part.endsWith('panel') && { clip: await js(`(p => { p.style.maxHeight = 'none'; const b = p.getBoundingClientRect(); return { x: b.x + scrollX, y: b.y + scrollY, width: b.width, height: Math.min(b.height, 3500), scale: 1 } })(document.querySelector('#rankings'))`) } })).data, 'base64'));
      };
      await click('.card .dnf-button');
      await shot('top');
      await js(`document.querySelector('#out').scrollIntoView({ behavior: 'instant' })`);
      await shot('out');
      await shot('panel');
      await openTribes();
      await shot('tribes-panel');
      await click('.views [data-view="ranking-view"]');
      await shot('ranks-panel');
    }
  }
});
