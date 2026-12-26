// Player rankings, notes and alliances, saved in this browser with localStorage.
(() => {
  // Each season has its own saved data.
  const KEY = `survivor${window.SEASON.number}`;
  // A list opened from a share link is view only: it is never saved here.
  const viewOnly = Boolean(window.SHARED);
  document.body.classList.toggle('view-only', viewOnly);
  const list = document.querySelector('#ranking');
  const panel = document.querySelector('#rankings');
  const general = document.querySelector('#general-notes');
  const status = document.querySelector('#save-status');
  const { Progress } = window;
  const live = document.querySelector('#rank-live');
  const allianceList = document.querySelector('#alliances');
  const undo = document.querySelector('#undo');
  // White text is readable on all of these, and none looks like a tribe color.
  const COLORS = ['#0f766e', '#c2410c', '#1d4ed8', '#be185d', '#4d7c0f', '#78350f', '#475569', '#111827'];

  // The cast cards are the only source of player data.
  const players = new Map([...document.querySelectorAll('.card')].map(card => {
    const img = card.querySelector('img');
    const id = card.dataset.player;
    const badge = document.createElement('span');
    badge.className = 'badge';
    img.after(badge);
    const name = card.querySelector('h3').textContent;
    const cardNote = document.createElement('textarea');
    cardNote.className = 'card-note';
    cardNote.rows = 1;
    cardNote.placeholder = 'Add a note';
    cardNote.setAttribute('aria-label', `Notes on ${name}`);
    cardNote.readOnly = viewOnly;
    cardNote.addEventListener('input', () => setNote(id, cardNote.value));
    const cardPast = document.createElement('div');
    const cardAllies = document.createElement('div');
    cardAllies.className = 'ally-chips';
    card.querySelector('.info').append(cardAllies, cardNote, cardPast);
    return [id, {
      badge,
      card,
      cardNote,
      cardPast,
      cardAllies,
      name,
      short: name.match(/“(.+?)”/)?.[1] ?? name.split(' ')[0],
      face: card.dataset.face,
      buff: card.style.getPropertyValue('--buff'),
    }];
  }));

  // Players who share a first name also show the rest of their name.
  const shorts = [...players.values()].map(p => p.short);
  players.forEach(p => { if (shorts.filter(s => s === p.short).length > 1) p.short = p.name; });

  function readSaved() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      return saved && typeof saved === 'object' ? saved : null;
    } catch { return null; /* unreadable: start fresh */ }
  }

  const readNotes = saved => Object.fromEntries(Object.entries(saved ?? {}).filter(([id, text]) => players.has(id) && typeof text === 'string'));
  // Rankings are predictions, so their order is final once the first episode has ended.
  const orderLocked = () => viewOnly || state.progress.episodes.length > 0;
  const isOut = id => Progress.isOut(state.progress, id);

  function load() {
    const saved = (viewOnly ? window.SHARED : readSaved()) ?? {};
    const kept = Array.isArray(saved.order) ? saved.order.filter(id => players.has(id)) : [];
    return {
      order: [...new Set([...kept, ...players.keys()])],
      notes: readNotes(saved.notes),
      general: typeof saved.general === 'string' ? saved.general : '',
      alliances: loadAlliances(saved.alliances),
      progress: Progress.read(saved.progress, players, readNotes, loadAlliances),
    };
  }

  function loadAlliances(saved) {
    if (!Array.isArray(saved)) return [];
    return saved.filter(a => a && typeof a === 'object').map(a => ({
      name: typeof a.name === 'string' ? a.name : '',
      color: Number.isInteger(a.color) && a.color >= 0 ? a.color % COLORS.length : 0,
      members: Array.isArray(a.members) ? [...new Set(a.members)].filter(id => players.has(id)) : [],
    }));
  }

  function save() {
    if (viewOnly) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      status.textContent = 'Saved in this browser';
      status.classList.remove('error');
    } catch {
      status.textContent = 'Not saved: this browser is blocking storage';
      status.classList.add('error');
    }
  }

  // Grows a card's note box to fit its text.
  function fit(box) {
    box.style.height = 'auto';
    box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`;
  }

  // Each note shows on a cast card and in the list; an edit in one updates the other.
  function setNote(id, text) {
    state.notes[id] = text;
    save();
    showNote(id);
  }

  // The newest note on a player. Players who are out have only locked notes.
  function noteOf(id) {
    const text = state.notes[id] ?? '';
    return text.trim() || !isOut(id) ? text : state.progress.episodes.findLast(e => e.notes[id]?.trim())?.notes[id] ?? '';
  }

  // Locked notes from earlier episodes, newest first.
  function history(id) {
    const past = state.progress.episodes.map((e, i) => [i + 1, e.notes[id]]).filter(([, text]) => text?.trim()).reverse();
    if (!past.length) return [];
    return [el('details', { className: 'history', open: isOut(id) },
      el('summary', { textContent: `${isOut(id) ? 'Locked' : 'Earlier'} notes (${past.length})` }),
      ...past.flatMap(([number, text]) => [el('strong', { textContent: `Episode ${number}` }), el('p', { textContent: text })]))];
  }

  function showNote(id) {
    const { cardNote, refreshRow } = players.get(id);
    const text = state.notes[id] ?? '';
    // Setting an unchanged value could move the cursor while typing.
    if (cardNote.value !== text) cardNote.value = text;
    cardNote.readOnly = viewOnly || isOut(id);
    cardNote.hidden = cardNote.readOnly && !text.trim();
    fit(cardNote);
    refreshRow();
  }

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  function row(id) {
    const { name, buff } = players.get(id);
    const thumb = photo(id);
    const handle = el('button', { type: 'button', className: 'handle', textContent: '⠿' });
    handle.setAttribute('aria-label', `Move ${name}. Use the up and down arrow keys.`);
    const toggle = el('button', { type: 'button', className: 'note-toggle' });
    const preview = el('span', { className: 'note-preview' });
    const allies = el('span', { className: 'ally-dots' });
    players.get(id).rowAllies = allies;
    const note = el('textarea', { hidden: true, rows: 4, value: state.notes[id] ?? '', placeholder: `Notes on ${name}` });
    note.setAttribute('aria-label', `Notes on ${name}`);
    note.readOnly = viewOnly || isOut(id);
    const past = el('div', { hidden: true }, ...history(id));
    let open = false;

    const refresh = () => {
      const text = state.notes[id] ?? '';
      const any = Boolean(text.trim()) || past.hasChildNodes();
      note.hidden = !open || (note.readOnly && !text.trim());
      past.hidden = !open;
      if (note.value !== text) note.value = text;
      preview.textContent = noteOf(id);
      preview.hidden = !preview.textContent.trim() || open;
      toggle.textContent = open ? 'Close' : note.readOnly ? 'View note' : text.trim() ? 'Edit note' : 'Add note';
      toggle.hidden = note.readOnly && !any;
      toggle.setAttribute('aria-label', `${toggle.textContent}: ${name}`);
      toggle.setAttribute('aria-expanded', String(open));
    };
    toggle.addEventListener('click', () => {
      open = !open;
      refresh();
      if (!note.hidden) note.focus();
    });
    note.addEventListener('input', () => setNote(id, note.value));
    players.get(id).refreshRow = refresh;
    refresh();

    const li = el('li', {},
      el('div', { className: 'rank-row' },
        el('span', { className: 'rank-num' }), handle, thumb,
        el('div', { className: 'rank-name' }, el('strong', { textContent: name }), allies, preview),
        toggle),
      note, past);
    li.dataset.id = id;
    li.style.setProperty('--buff', buff);
    return li;
  }

  function number() {
    [...list.children].forEach((li, i) => {
      const { badge } = players.get(li.dataset.id);
      li.querySelector('.rank-num').textContent = i + 1;
      badge.dataset.rank = i + 1;
      badge.replaceChildren(el('span', { className: 'sr', textContent: 'Rank ' }), String(i + 1));
    });
  }

  function commit() {
    number();
    state.order = [...list.children].map(li => li.dataset.id);
    save();
  }

  function render() {
    if (orderLocked()) drag = null;
    document.body.classList.toggle('order-locked', orderLocked());
    document.querySelector('#order-lock').hidden = viewOnly || !orderLocked();
    list.replaceChildren(...state.order.map(row));
    players.forEach(({ cardNote, cardPast }, id) => {
      cardNote.placeholder = state.progress.episodes.length ? `Add a note for episode ${state.progress.episodes.length + 1}` : 'Add a note';
      cardPast.replaceChildren(...history(id));
    });
    state.order.forEach(showNote);
    renderAlliances();
    general.value = state.general;
    general.readOnly = viewOnly;
    general.hidden = document.querySelector('.general').hidden = viewOnly && !state.general.trim();
    number();
    window.Rankings?.onRender?.();
  }

  function photo(id) {
    return el('img', { src: players.get(id).face, alt: '', draggable: false });
  }

  // A player who is out keeps the alliances of the episode they left in.
  function alliancesOf(id) {
    const from = state.progress.episodes.find(e => e.out.includes(id)) ?? state;
    return from.alliances.filter(a => a.members.includes(id));
  }

  // Marks each player's alliances on the cast cards and in the ranking list.
  function showAllies() {
    players.forEach(({ cardAllies, rowAllies }, id) => {
      const mine = alliancesOf(id);
      const mark = (className, a) => {
        const node = el('span', { className, title: a.name || 'Unnamed alliance' });
        node.style.setProperty('--ally', COLORS[a.color]);
        return node;
      };
      cardAllies.replaceChildren(...mine.map(a => {
        const chip = mark('ally-chip', a);
        chip.textContent = chip.title;
        return chip;
      }));
      rowAllies.replaceChildren(...mine.map(a => {
        const dot = mark('ally-dot', a);
        dot.append(el('span', { className: 'sr', textContent: dot.title }));
        return dot;
      }));
    });
  }

  function member(id) {
    const node = el('span', { className: isOut(id) ? 'member out' : 'member' }, photo(id), players.get(id).short + (isOut(id) ? ' (out)' : ''));
    node.dataset.player = id;
    return node;
  }

  function allianceItem(alliance) {
    const name = el('input', { className: 'alliance-name', value: alliance.name, placeholder: 'Alliance name', autocomplete: 'off' });
    name.setAttribute('aria-label', 'Alliance name');
    name.readOnly = viewOnly;
    const remove = el('button', { type: 'button', className: 'plain delete-alliance', textContent: 'Delete' });
    const members = el('div', { className: 'members' });
    const edit = el('button', { type: 'button', className: 'plain edit-members' });
    const picker = el('div', { className: 'picker', hidden: true });

    const refresh = () => {
      members.replaceChildren(...alliance.members.map(member));
      if (!alliance.members.length) members.textContent = 'No members yet';
      edit.textContent = picker.hidden ? 'Edit members' : 'Done';
      edit.setAttribute('aria-expanded', String(!picker.hidden));
      remove.setAttribute('aria-label', `Delete ${alliance.name || 'unnamed alliance'}`);
    };

    picker.append(...[...players].filter(([id]) => !isOut(id)).map(([id, player]) => {
      const pick = el('button', { type: 'button', title: player.name }, photo(id), player.short);
      pick.dataset.pick = id;
      pick.setAttribute('aria-pressed', String(alliance.members.includes(id)));
      pick.addEventListener('click', () => {
        const joined = !alliance.members.includes(id);
        alliance.members = joined ? [...alliance.members, id] : alliance.members.filter(m => m !== id);
        pick.setAttribute('aria-pressed', String(joined));
        save();
        refresh();
        showAllies();
      });
      return pick;
    }));
    edit.addEventListener('click', () => {
      picker.hidden = !picker.hidden;
      refresh();
    });
    name.addEventListener('input', () => {
      alliance.name = name.value;
      save();
      refresh();
      showAllies();
    });
    remove.addEventListener('click', () => {
      const index = state.alliances.indexOf(alliance);
      state.alliances.splice(index, 1);
      save();
      renderAlliances();
      const restore = el('button', { type: 'button', id: 'undo-delete', className: 'plain', textContent: 'Undo' });
      restore.addEventListener('click', () => {
        state.alliances.splice(index, 0, alliance);
        save();
        renderAlliances();
      });
      undo.replaceChildren(`Deleted ${alliance.name || 'unnamed alliance'}. `, restore);
      restore.focus();
    });
    refresh();

    const li = el('li', { className: 'alliance' }, el('div', { className: 'alliance-top' }, name, remove), members, edit, picker);
    li.style.setProperty('--ally', COLORS[alliance.color]);
    return li;
  }

  function renderAlliances() {
    undo.replaceChildren();
    allianceList.replaceChildren(...state.alliances.map(allianceItem));
    showAllies();
  }

  document.querySelector('#new-alliance').addEventListener('click', () => {
    if (viewOnly) return;
    // Use the color that the fewest alliances have.
    const uses = COLORS.map((_, i) => state.alliances.filter(a => a.color === i).length);
    state.alliances.push({ name: `Alliance ${state.alliances.length + 1}`, color: uses.indexOf(Math.min(...uses)), members: [] });
    save();
    renderAlliances();
    const added = allianceList.lastElementChild;
    added.querySelector('.edit-members').click();
    added.querySelector('.alliance-name').select();
  });

  // The right panel shows either the rankings or the alliances.
  document.querySelectorAll('[data-view]').forEach(control => control.addEventListener('click', () => {
    for (const view of document.querySelectorAll('.view')) view.hidden = view.id !== control.dataset.view;
    for (const tab of document.querySelectorAll('.views button')) tab.setAttribute('aria-pressed', String(tab.dataset.view === control.dataset.view));
  }));

  // Dragging uses pointer events, so it works with a mouse, pen or finger.
  let drag = null;

  function place() {
    const next = [...list.children].find(li => {
      if (li === drag.li) return false;
      const box = li.getBoundingClientRect();
      return drag.y < box.top + box.height / 2;
    }) ?? null;
    if (next !== drag.li.nextElementSibling) {
      list.insertBefore(drag.li, next);
      number();
    }
  }

  function autoscroll() {
    if (!drag) return;
    const inPanel = panel.scrollHeight > panel.clientHeight + 1;
    const box = panel.getBoundingClientRect();
    const top = inPanel ? Math.max(0, box.top) : 0;
    const bottom = inPanel ? Math.min(innerHeight, box.bottom) : innerHeight;
    const edge = 60;
    const step = drag.y < top + edge ? -10 : drag.y > bottom - edge ? 10 : 0;
    if (step && drag.moved) {
      const before = panel.scrollTop;
      if (inPanel) panel.scrollBy({ top: step, behavior: 'instant' });
      // Once the panel is fully scrolled, scroll the page if the panel runs off screen.
      const offScreen = step > 0 ? box.bottom > innerHeight : box.top < 0;
      if (panel.scrollTop === before && offScreen) scrollBy({ top: step, behavior: 'instant' });
      place();
    }
    requestAnimationFrame(autoscroll);
  }

  list.addEventListener('pointerdown', event => {
    const handle = event.target.closest('.handle');
    const bar = event.target.closest('.rank-row');
    if (orderLocked() || drag || !bar || event.button !== 0 || event.target.closest('.note-toggle')) return;
    // A finger on the row scrolls the page; only the handle starts a drag.
    if (event.pointerType === 'touch' && !handle) return;
    drag = { li: bar.parentElement, id: event.pointerId, y: event.clientY, start: event.clientY, moved: false };
    list.setPointerCapture(event.pointerId);
    requestAnimationFrame(autoscroll);
  });

  list.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    drag.y = event.clientY;
    if (!drag.moved && Math.abs(drag.y - drag.start) < 4) return;
    drag.moved = true;
    drag.li.classList.add('dragging');
    place();
  });

  function drop(event) {
    if (event.pointerId !== drag?.id) return;
    const { li, moved } = drag;
    drag = null;
    li.classList.remove('dragging');
    if (moved) commit();
  }
  list.addEventListener('pointerup', drop);
  list.addEventListener('pointercancel', drop);

  list.addEventListener('keydown', event => {
    if (orderLocked() || !event.target.matches('.handle') || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const li = event.target.closest('li');
    if (event.key === 'ArrowUp') li.previousElementSibling?.before(li);
    else li.nextElementSibling?.after(li);
    commit();
    event.target.focus();
    live.textContent = `${players.get(li.dataset.id).name}, number ${state.order.indexOf(li.dataset.id) + 1}`;
  });

  general.addEventListener('input', () => {
    state.general = general.value;
    save();
  });

  addEventListener('resize', () => players.forEach(({ cardNote }) => fit(cardNote)));

  // Keep a second open tab in step, so it does not overwrite newer changes.
  addEventListener('storage', event => {
    if (viewOnly || (event.key !== KEY && event.key !== null)) return;
    state = load();
    render();
  });

  let state = load();
  render();
  if (viewOnly) status.textContent = 'View only';

  // Used by episodes.js, share.js and export.js.
  window.Rankings = { key: KEY, colors: COLORS, current: () => state, saved: readSaved, viewOnly, players, el, photo, member, save, render, noteOf, alliancesOf, onRender: null };
})();
