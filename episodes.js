// The Tribes view (tribes and challenge wins) and the Episodes view (who is out, and idols). Also shows these on the cast cards.
(() => {
  const { Rankings, Progress, Cast, SEASON, SHARED } = window;
  const { viewOnly, players, el, photo, member, save } = Rankings;
  const boxes = document.querySelector('#episode-boxes');
  const tribeView = document.querySelector('#tribe-boxes');
  const statuses = document.querySelectorAll('#episode-status, #tribe-status');
  const [tribeStatus, episodeStatus] = statuses;
  const total = players.size;
  let refreshIdolBox = () => {};
  const idolLive = document.querySelector('#idol-live');
  const summary = document.querySelector('#summary'), startingSummary = summary.textContent;

  const progress = () => Rankings.current().progress;
  const tribes = () => Progress.tribes(progress(), SEASON);
  const active = () => [...players.keys()].filter(id => !Progress.isOut(progress(), id));
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const nameOf = group => group.name.trim() || 'Unnamed tribe';

  function button(textContent, action, props = {}) {
    const node = el('button', { type: 'button', className: 'plain', textContent, ...props });
    node.addEventListener('click', action);
    return node;
  }

  function say(status, ...message) {
    status.replaceChildren(...message);
  }

  // ---- The cast cards and the ranking list ----

  function idolIcon(tag, kind, props = {}) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#idol-shape');
    svg.setAttribute('aria-hidden', 'true');
    svg.append(use);
    return el(tag, { className: `idol ${kind}`, ...props }, svg);
  }

  function setIdols(id, count) {
    const { idols } = progress(), { card, name } = players.get(id);
    if (count) idols[id] = Math.min(count, Progress.MAX_IDOLS); else delete idols[id];
    save();
    // Only this card changes, so the page does not move.
    showPlayer(id);
    showSummary();
    refreshIdolBox();
    idolLive.textContent = `${name} has ${plural(Progress.count(idols, id), 'idol')}`;
    return card;
  }

  // Idols at the bottom of the photo. The empty one adds an idol, and a filled one takes it away.
  function showIdols(id, isOut, mark) {
    const { card, name } = players.get(id), count = Progress.count(progress().idols, id);
    const fixed = viewOnly || isOut;
    if (count) {
      const inList = mark('span', 'rank-idols', '');
      inList.append(...Array.from({ length: count }, () => idolIcon('span', 'filled')), el('span', { className: 'sr', textContent: plural(count, 'idol') }));
      document.querySelector(`#ranking > li[data-id="${id}"] strong`).after(inList);
    }
    if (fixed && !count) return;
    const icons = Array.from({ length: count }, () => {
      if (fixed) return idolIcon('span', 'filled');
      const take = idolIcon('button', 'filled', { type: 'button', title: 'Take this idol away' });
      take.setAttribute('aria-label', `Take an idol away from ${name}`);
      take.addEventListener('click', () => setIdols(id, count - 1).querySelector('.idol').focus({ preventScroll: true }));
      return take;
    });
    if (fixed) icons.push(el('span', { className: 'sr', textContent: plural(count, 'idol') }));
    else {
      const add = idolIcon('button', 'empty', { type: 'button', title: 'Add an idol', disabled: count >= Progress.MAX_IDOLS });
      add.setAttribute('aria-label', `Give an idol to ${name}`);
      add.addEventListener('click', () => setIdols(id, count + 1).querySelector('.idol.empty').focus({ preventScroll: true }));
      icons.push(add);
    }
    const strip = mark('div', 'idols', '');
    strip.append(el('div', {}, ...icons));
    card.querySelector('.info').before(strip);
  }

  // Asks what happened, on the card itself. Also used to change the comment later.
  function openDnfForm(id) {
    const { card, name } = players.get(id), { open } = progress(), marked = open.out.includes(id);
    card.querySelector('.dnf-form')?.remove();
    const comment = el('textarea', { rows: 3, maxLength: 500, value: open.dnf[id] ?? '', placeholder: 'What happened?' });
    comment.setAttribute('aria-label', `What happened to ${name}`);
    const form = el('div', { className: 'dnf-form' }, comment, el('div', { className: 'dnf-buttons' },
      button(marked ? 'Save' : 'Mark DNF', () => {
        Progress.markDnf(progress(), id, comment.value);
        form.remove();
        rebuild();
        // The card moves to the players who are out, so follow it.
        const undo = card.querySelector('.dnf-undo');
        undo.focus({ preventScroll: true });
        undo.scrollIntoView({ block: 'center', behavior: 'instant' });
      }, { className: 'main-button' }),
      button('Cancel', () => {
        form.remove();
        card.querySelector('.dnf-button, .dnf-edit')?.focus();
      }, { className: 'plain dnf-cancel' })));
    card.querySelector('h3').after(form);
    comment.focus();
  }

  function showPlayer(id) {
    const p = progress(), { card, name } = players.get(id);
    const left = Progress.exit(p, id, total), winner = !left && active().length === 1;
    const row = document.querySelector(`#ranking > li[data-id="${id}"]`);
    const tribe = tribes().find(t => t.members.includes(id));
    // Players who are out keep the color of their last tribe.
    const color = (left ? tribe : p.merge ?? tribe)?.color ?? Progress.NO_TRIBE;
    Cast.paint(card, { color });
    row.style.setProperty('--buff', color);
    for (const node of [card, row]) node.classList.toggle('out', Boolean(left));
    document.querySelectorAll(`[data-status="${id}"]`).forEach(node => node.remove());
    const mark = (tag, className, textContent) => {
      const node = el(tag, { className, textContent });
      node.dataset.status = id;
      return node;
    };
    const place = left && Progress.result(left);
    if (left || winner) {
      card.querySelector('.badge').after(mark('span', winner ? 'out-flag winner' : 'out-flag', winner ? 'Winner' : place));
      row.querySelector('strong').after(mark('span', 'rank-out', winner ? 'Winner' : place));
    }
    if (!left && !winner && !viewOnly) {
      const ask = mark('button', 'dnf-button', 'DNF');
      ask.type = 'button';
      ask.title = 'Did not finish, for example because of an injury';
      ask.setAttribute('aria-label', `Mark ${name} as DNF, did not finish`);
      ask.addEventListener('click', () => openDnfForm(id));
      card.querySelector('.badge').after(ask);
    }
    // Only a DNF in the open episode can be changed here. Ended episodes are locked.
    const editable = p.open.out.includes(id) && !viewOnly;
    if (winner || (left && !editable)) card.querySelector('.dnf-form')?.remove();
    const title = [...card.querySelectorAll('h3')].find(h => h.textContent === name);
    const wins = p.merge ? Progress.count(p.playerWins, id) : 0;
    if (wins) title.after(mark('p', 'win-line', plural(wins, 'individual win')));
    showIdols(id, Boolean(left), mark);
    if (editable) {
      const buttons = mark('div', 'dnf-buttons', '');
      const edit = button('Edit comment', () => openDnfForm(id), { className: 'plain dnf-edit' });
      const undo = button('Undo DNF', () => {
        Progress.undoDnf(progress(), id);
        card.querySelector('.dnf-form')?.remove();
        rebuild();
        const again = card.querySelector('.dnf-button');
        again.focus({ preventScroll: true });
        again.scrollIntoView({ block: 'center', behavior: 'instant' });
      }, { className: 'plain dnf-undo' });
      buttons.append(edit, undo);
      title.after(buttons);
    }
    if (left?.dnf?.trim()) title.after(mark('p', 'dnf-line', left.dnf));
    if (left) title.after(mark('p', 'out-line', `${left.place ? 'Out' : 'Did not finish: left'} in episode ${left.episode}${tribe ? `, last tribe: ${nameOf(tribe)}` : ''}`));
  }

  function showCast() {
    const p = progress(), left = active(), cards = ids => ids.map(id => players.get(id).card);
    players.forEach((_, id) => showPlayer(id));
    const groups = p.merge
      ? [{ id: 'merged', name: nameOf(p.merge), color: p.merge.color, note: plural(left.length, 'castaway'), cards: cards(left) }]
      : tribes().map(t => {
        const ids = t.members.filter(id => left.includes(id)), wins = Progress.count(p.tribeWins, t.id);
        return { id: `tribe-${t.id}`, name: nameOf(t), color: t.color, note: [plural(ids.length, 'castaway'), wins && plural(wins, 'challenge win')].filter(Boolean).join(' · '), cards: cards(sorted(ids)) };
      });
    const loose = p.merge ? [] : left.filter(id => !tribes().some(t => t.members.includes(id)));
    if (loose.length) groups.push({ id: 'no-tribe', name: 'No tribe', color: Progress.NO_TRIBE, note: plural(loose.length, 'castaway'), cards: cards(loose) });
    const out = Progress.outOrder(p).reverse();
    if (out.length) groups.push({ id: 'out', name: 'Out of the game', color: '#3b4544', note: plural(out.length, 'castaway'), cards: cards(out) });
    Cast.showGroups(groups);
    showSummary();
  }

  function showSummary() {
    const p = progress(), left = active();
    summary.textContent = Progress.isEmpty(p) ? startingSummary : [
      SEASON.number <= 40 && `Season ${SEASON.number}`, `${left.length} of ${total} castaways left`, left.length > 1 && `Episode ${p.episodes.length + 1}`,
    ].filter(Boolean).join(' · ');
  }

  const sorted = ids => [...ids].sort((a, b) => players.get(a).name.localeCompare(players.get(b).name));

  // Saves a change that needs no new controls, so the visitor keeps their place.
  function changed() {
    save();
    showCast();
  }

  // Saves a change to the whole view.
  function rebuild() {
    save();
    Rankings.render();
  }

  // ---- The Tribes and Episodes views ----

  function pickerButton(id, pressed, action) {
    const pick = el('button', { type: 'button', title: players.get(id).name }, photo(id), players.get(id).short);
    pick.setAttribute('aria-pressed', String(pressed));
    pick.addEventListener('click', () => action(pick));
    return pick;
  }

  function reopenButton() {
    const number = progress().episodes.length;
    return button(`Open episode ${number} again`, () => {
      Progress.reopenEpisode(Rankings.current());
      rebuild();
      say(episodeStatus, `Episode ${number} is open again. Its notes and alliances are back.`);
    }, { id: 'reopen-episode' });
  }

  // A picked player, with a way to say that they did not finish and what happened.
  function leavingItem(id, place) {
    const { name } = players.get(id), { dnf } = progress().open;
    const result = el('span', { className: 'out-result' });
    const box = el('input', { type: 'checkbox', checked: Object.hasOwn(dnf, id), autocomplete: 'off' });
    box.setAttribute('aria-label', `${name} did not finish`);
    const comment = el('textarea', { rows: 2, maxLength: 500, value: dnf[id] ?? '', placeholder: 'What happened? This shows on the card.' });
    comment.setAttribute('aria-label', `What happened to ${name}`);
    const refresh = () => {
      result.textContent = `${name}: ${box.checked ? 'no place' : `${Progress.ordinal(place)} place`}`;
      comment.hidden = !box.checked;
    };
    box.addEventListener('change', () => {
      if (box.checked) dnf[id] = comment.value; else delete dnf[id];
      save();
      refresh();
      if (box.checked) comment.focus();
    });
    comment.addEventListener('input', () => { dnf[id] = comment.value; save(); });
    refresh();
    const li = el('li', {}, el('div', { className: 'out-top' }, result, el('label', {}, box, 'DNF')), comment);
    li.dataset.player = id;
    return li;
  }

  function episodeBox() {
    const p = progress(), number = p.episodes.length + 1, left = active();
    const again = p.episodes.length && !viewOnly ? [el('div', { className: 'box-buttons' }, reopenButton())] : [];
    if (left.length === 1) return el('div', { className: 'box' }, el('h3', { textContent: `${players.get(left[0]).name} is the winner` }), ...again);
    if (viewOnly) return el('div', { className: 'box' }, el('h3', { textContent: `Episode ${number}` }), el('p', { className: 'hint', textContent: `${left.length} castaways left` }));

    const chosen = el('ol', { className: 'out-order', id: 'out-order' });
    const picker = el('div', { className: 'picker', id: 'out-picker' });
    const show = () => {
      chosen.replaceChildren(...p.open.picked.map((id, i) => leavingItem(id, left.length - i)));
      for (const pick of picker.children) {
        const picked = p.open.picked.includes(pick.dataset.out);
        pick.setAttribute('aria-pressed', String(picked));
        // Somebody has to win, so the last player cannot be picked.
        pick.disabled = !picked && p.open.picked.length === left.length - 1;
      }
    };
    picker.append(...left.map(id => {
      const pick = pickerButton(id, false, () => {
        const { open } = p;
        if (open.picked.includes(id)) delete open.dnf[id];
        open.picked = open.picked.includes(id) ? open.picked.filter(other => other !== id) : [...open.picked, id];
        save();
        show();
      });
      pick.dataset.out = id;
      return pick;
    }));
    show();
    const end = button(`End episode ${number}`, () => {
      Progress.endEpisode(Rankings.current(), p.open.picked);
      rebuild();
      say(episodeStatus, `Episode ${number} has ended. Its notes are locked.`);
      document.querySelector('#reopen-episode').focus();
    }, { id: 'end-episode', className: 'main-button' });
    return el('div', { className: 'box' },
      el('h3', { textContent: `Episode ${number}: who is out?` }),
      el('p', { className: 'hint', textContent: 'Pick players in the order they left. Pick nobody if everyone stayed. Ending the episode locks its notes and starts new ones. Mark a player who left without a vote, such as with an injury, as DNF.' }),
      ...p.open.out.map(id => el('p', { className: 'gone', textContent: outLine(id) })),
      picker, chosen, el('div', { className: 'box-buttons' }, end), ...again);
  }

  // A count with buttons to change it.
  function counter(wins, id, label, about, thing = 'win', max = 999, after = () => {}) {
    const number = el('span', { className: 'win-count', textContent: Progress.count(wins, id) });
    const step = by => () => {
      const next = Math.min(max, Math.max(0, Progress.count(wins, id) + by));
      if (next) wins[id] = next; else delete wins[id];
      number.textContent = next;
      changed();
      after(next);
    };
    const less = button('−', step(-1)), more = button('+', step(1));
    less.classList.add('less');
    more.classList.add('more');
    less.setAttribute('aria-label', `One ${thing} less for ${about}`);
    more.setAttribute('aria-label', `One ${thing} more for ${about}`);
    number.setAttribute('aria-live', 'polite');
    return [el('span', { className: 'label' }, ...label), ...viewOnly ? [number] : [less, number, more]];
  }

  // Name and color boxes. "find" gives the tribe to change, and is called only on a change.
  function tribeTop(group, box, find) {
    const name = el('input', { className: 'tribe-name', value: group.name, placeholder: 'Tribe name', maxLength: 40, autocomplete: 'off', readOnly: viewOnly });
    name.setAttribute('aria-label', 'Tribe name');
    const color = el('input', { type: 'color', className: 'tribe-color', value: group.color, disabled: viewOnly });
    color.setAttribute('aria-label', `Color of ${nameOf(group)}`);
    name.addEventListener('input', () => { find().name = name.value; changed(); });
    color.addEventListener('input', () => { find().color = color.value; Cast.paint(box, { color: color.value }); changed(); });
    Cast.paint(box, group);
    return el('div', { className: 'tribe-top' }, name, color);
  }

  function tribeBox(tribe, refreshers) {
    const box = el('div', { className: 'box tribe-edit' });
    box.dataset.tribe = tribe.id;
    const find = () => Progress.ownTribes(progress(), SEASON).find(t => t.id === tribe.id);
    const top = tribeTop(tribe, box, find);
    const wins = el('div', { className: 'wins' }, ...counter(progress().tribeWins, tribe.id, ['Challenge wins'], nameOf(tribe)));
    const members = el('div', { className: 'members' });
    const picker = el('div', { className: 'picker', hidden: true });
    const edit = button('Edit players', () => { picker.hidden = !picker.hidden; refresh(); }, { className: 'plain edit-tribe' });
    const refresh = () => {
      const now = tribes().find(t => t.id === tribe.id).members, left = active();
      members.replaceChildren(...sorted(now.filter(id => left.includes(id))).map(member));
      if (!members.children.length) members.textContent = 'No players';
      for (const pick of picker.children) pick.setAttribute('aria-pressed', String(now.includes(pick.dataset.pick)));
      edit.textContent = picker.hidden ? 'Edit players' : 'Done';
      edit.setAttribute('aria-expanded', String(!picker.hidden));
    };
    picker.append(...active().map(id => {
      const pick = pickerButton(id, false, () => {
        const here = tribes().find(t => t.id === tribe.id).members.includes(id);
        Progress.move(progress(), SEASON, id, here ? null : tribe.id);
        // The player may have left another tribe.
        refreshers.forEach(update => update());
        changed();
      });
      pick.dataset.pick = id;
      return pick;
    }));
    refreshers.push(refresh);
    refresh();
    if (!viewOnly) top.append(button('Delete', () => {
      const own = Progress.ownTribes(progress(), SEASON), index = own.findIndex(t => t.id === tribe.id), [deleted] = own.splice(index, 1);
      rebuild();
      const undo = button('Undo', () => {
        const now = Progress.ownTribes(progress(), SEASON);
        // Players who joined another tribe since then stay there.
        deleted.members = deleted.members.filter(id => !now.some(t => t.members.includes(id)));
        now.splice(index, 0, deleted);
        rebuild();
        say(tribeStatus);
      }, { id: 'undo-tribe' });
      say(tribeStatus, `Deleted ${nameOf(deleted)}. `, undo);
      undo.focus();
    }, { className: 'plain delete-tribe' }));
    box.append(top, wins, members, ...viewOnly ? [] : [edit, picker]);
    return box;
  }

  function tribeBoxes() {
    const p = progress(), refreshers = [];
    if (!p.merge) {
      const buttons = el('div', { className: 'box-buttons' },
        button('Add tribe', () => { Progress.addTribe(p, SEASON); rebuild(); [...tribeView.querySelectorAll('.tribe-name')].at(-1).select(); }, { id: 'add-tribe' }),
        button('Merge tribes', () => { p.merge = { ...Progress.MERGED }; rebuild(); say(tribeStatus, 'The tribes have merged. You can now count individual wins.'); }, { id: 'merge-tribes' }));
      return [...tribes().map(t => tribeBox(t, refreshers)), ...viewOnly ? [] : [buttons]];
    }
    const merged = el('div', { className: 'box tribe-edit merge-edit' });
    const earlier = tribes().map(t => `${nameOf(t)}: ${plural(Progress.count(p.tribeWins, t.id), 'win')}`).join(' · ');
    merged.append(tribeTop(p.merge, merged, () => p.merge), el('p', { className: 'hint', textContent: `Before the merge: ${earlier}` }));
    if (!viewOnly) merged.append(el('div', { className: 'box-buttons' }, button('Undo merge', () => { p.merge = null; rebuild(); say(tribeStatus, 'The tribes are back. Individual wins are kept for the next merge.'); }, { id: 'undo-merge' })));

    const left = active(), gone = Progress.outOrder(p).reverse().filter(id => Progress.count(p.playerWins, id));
    const wins = el('ul', { id: 'player-wins', className: 'counters' }, ...[...left, ...gone].map(id => {
      const { name } = players.get(id);
      const li = el('li', { className: 'wins' }, ...counter(p.playerWins, id, [photo(id), left.includes(id) ? name : `${name} (out)`], name));
      li.dataset.player = id;
      return li;
    }));
    return [merged, el('div', { className: 'box' }, el('h3', { textContent: 'Individual challenge wins' }), wins)];
  }

  function idolBox() {
    const { idols } = progress(), left = active();
    const holders = el('ul', { id: 'idol-holders', className: 'counters' });
    const picker = el('div', { className: 'picker', id: 'idol-picker', hidden: true });
    const add = button('Add idol', () => {
      picker.hidden = !picker.hidden;
      add.textContent = picker.hidden ? 'Add idol' : 'Done';
      add.setAttribute('aria-expanded', String(!picker.hidden));
    }, { id: 'add-idol' });
    add.setAttribute('aria-expanded', 'false');
    const refresh = () => {
      const holding = left.filter(id => Progress.count(idols, id));
      holders.replaceChildren(...holding.map(id => {
        const { name } = players.get(id);
        // The row goes away with the last idol, so the focus moves to a button that stays.
        const li = el('li', { className: 'wins' }, ...counter(idols, id, [photo(id), name], name, 'idol', Progress.MAX_IDOLS, now => { if (!now) { refresh(); add.focus(); } }));
        li.dataset.player = id;
        return li;
      }));
      if (!holding.length) holders.append(el('li', { className: 'hint', textContent: 'Nobody has an idol' }));
    };
    picker.append(...left.map(id => {
      const pick = el('button', { type: 'button', title: `Give an idol to ${players.get(id).name}` }, photo(id), players.get(id).short);
      pick.dataset.idol = id;
      pick.addEventListener('click', () => {
        setIdols(id, Progress.count(idols, id) + 1);
      });
      return pick;
    }));
    refresh();
    refreshIdolBox = refresh;
    return el('div', { className: 'box' }, el('h3', { textContent: 'Idols' }),
      ...viewOnly ? [] : [el('p', { className: 'hint', textContent: 'Take an idol away when it is played or lost.' })],
      holders, ...viewOnly ? [] : [add, picker]);
  }

  // One player who is out, in words.
  function outLine(id) {
    const { place, dnf: why } = Progress.exit(progress(), id, total);
    return `${players.get(id).name}: ${place ? `${Progress.ordinal(place)} place` : `did not finish. ${why}`.trim()}`;
  }

  function pastBox() {
    const { episodes } = progress(), gone = new Set();
    const items = episodes.map((episode, index) => {
      const lines = [];
      const add = (title, texts) => { if (texts.length) lines.push(el('h4', { textContent: title }), ...texts.map(textContent => el('p', { textContent }))); };
      add('Out', episode.out.length ? episode.out.map(outLine) : ['Nobody']);
      add('Alliances', episode.alliances.map(a => {
        const names = a.members.filter(id => !gone.has(id)).map(id => players.get(id).short);
        return `${a.name.trim() || 'Unnamed alliance'}: ${names.join(', ') || 'no members'}`;
      }));
      add('Notes', sorted(Object.keys(episode.notes)).map(id => `${players.get(id).name}: ${episode.notes[id]}`));
      episode.out.forEach(id => gone.add(id));
      return el('details', {}, el('summary', { textContent: `Episode ${index + 1}` }), ...lines);
    });
    return el('div', { className: 'box', id: 'past-episodes' }, el('h3', { textContent: 'Past episodes' }), ...items.reverse());
  }

  function show() {
    statuses.forEach(status => say(status));
    tribeView.replaceChildren(...tribeBoxes());
    boxes.replaceChildren(episodeBox(), idolBox(), ...progress().episodes.length ? [pastBox()] : []);
    showCast();
  }

  // A link without episode results has nothing to show here.
  if (viewOnly && !SHARED.progress) document.querySelectorAll('[data-view="episode-view"], [data-view="tribe-view"]').forEach(control => { control.hidden = true; });
  Rankings.onRender = show;
  show();
})();
