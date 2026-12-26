// The season so far, as this visitor recorded it: episodes, who is out, tribes, wins and idols.
// This file only works on data. episodes.js shows it on the page.
window.Progress = (() => {
  // More icons than this do not fit on a photo.
  const MAX_IDOLS = 9;
  const NO_TRIBE = '#5a6665';
  const MERGED = { name: 'Merged tribe', color: '#0f766e' };
  const object = value => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
  const array = value => (Array.isArray(value) ? value : []);
  const title = value => (typeof value === 'string' ? value.slice(0, 40) : '');

  // Colors go into the page's styles, so only plain hex colors are let through.
  function hex(value) {
    if (typeof value !== 'string' || !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)) return NO_TRIBE;
    return value.length === 4 ? value.replace(/[^#]/g, '$&$&') : value;
  }

  const counts = saved => Object.fromEntries(Object.entries(object(saved)).filter(([, n]) => Number.isInteger(n) && n > 0 && n < 1000));
  const count = (wins, id) => (Object.hasOwn(wins, id) ? wins[id] : 0);

  // Players who did not finish, for example because of an injury, with what happened.
  const comments = (saved, out) => Object.fromEntries(Object.entries(object(saved))
    .filter(([id, text]) => out.includes(id) && typeof text === 'string').map(([id, text]) => [id, text.slice(0, 500)]));

  // Makes saved or shared data safe to use. Anything damaged is left out.
  function read(saved, ids, readNotes, readAlliances) {
    const from = object(saved), gone = new Set(), placed = new Set(), used = new Set();
    // Somebody has to win, so the last player cannot be out.
    const leave = id => ids.has(id) && !gone.has(id) && gone.size < ids.size - 1 && Boolean(gone.add(id));
    const episodes = array(from.episodes).map(object).map(e => {
        const out = array(e.out).filter(leave);
        return { out, dnf: comments(e.dnf, out), notes: readNotes(e.notes), alliances: readAlliances(e.alliances) };
      });
    // The episode that has not ended: who already left as DNF, and who is picked as out so far.
    const now = object(from.open), out = array(now.out).filter(leave);
    const picked = [...new Set(array(now.picked))].filter(id => ids.has(id) && !gone.has(id)).slice(0, Math.max(0, ids.size - gone.size - 1));
    const dnf = comments(now.dnf, [...out, ...picked]);
    for (const id of out) dnf[id] ??= '';
    return {
      episodes,
      open: { out, dnf, picked },
      // Null until the visitor changes a tribe, so corrections to the cast file still show.
      tribes: !Array.isArray(from.tribes) ? null : from.tribes.map(object)
        .filter(t => typeof t.id === 'string' && /^[a-z0-9-]{1,40}$/.test(t.id) && !used.has(t.id) && used.add(t.id))
        .map(t => ({
          id: t.id,
          name: title(t.name),
          color: hex(t.color),
          members: array(t.members).filter(id => ids.has(id) && !placed.has(id) && placed.add(id)),
        })),
      merge: from.merge && typeof from.merge === 'object' ? { name: title(from.merge.name), color: hex(from.merge.color) } : null,
      tribeWins: counts(from.tribeWins),
      playerWins: counts(from.playerWins),
      // Idols each player holds now.
      idols: Object.fromEntries(Object.entries(counts(from.idols)).map(([id, n]) => [id, Math.min(n, MAX_IDOLS)])),
    };
  }

  const isEmpty = p => !p.episodes.length && !p.open.out.length && !p.tribes && !p.merge && [p.tribeWins, p.playerWins, p.idols].every(c => !Object.keys(c).length);
  const everyEpisode = p => [...p.episodes, p.open];
  const outOrder = p => everyEpisode(p).flatMap(e => e.out);
  const isOut = (p, id) => everyEpisode(p).some(e => e.out.includes(id));

  // The first player out of 18 is in 18th place. A player who did not finish has no place.
  // The place they would have had stays empty, so everyone else has the right place.
  function exit(p, id, total) {
    const episode = everyEpisode(p).findIndex(e => e.out.includes(id));
    if (episode < 0) return null;
    const { dnf } = everyEpisode(p)[episode];
    if (Object.hasOwn(dnf, id)) return { episode: episode + 1, place: null, dnf: dnf[id] };
    return { episode: episode + 1, place: total - outOrder(p).indexOf(id) };
  }

  const result = left => (left.place ? `Out · ${ordinal(left.place)}` : 'DNF');

  function ordinal(n) {
    const ending = n % 100 > 10 && n % 100 < 14 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th';
    return `${n}${ending}`;
  }

  // An alliance ends when it has one player left in the game, or none.
  // One that never had members is still being set up, so it stays.
  const ended = (p, alliance) => alliance.members.length > 0 && alliance.members.filter(id => !isOut(p, id)).length < 2;

  // Locks the notes and alliances of this episode, then starts the next one.
  function endEpisode(list, out, dnf = {}) {
    const p = list.progress;
    const all = [...p.open.out, ...out];
    const reasons = comments({ ...p.open.dnf, ...dnf }, all);
    p.open = { out: [], dnf: {}, picked: [] };
    p.episodes.push({
      out: all,
      dnf: reasons,
      notes: Object.fromEntries(Object.entries(list.notes).filter(([, text]) => text.trim())),
      alliances: structuredClone(list.alliances),
    });
    list.notes = {};
    list.alliances = list.alliances.filter(a => !ended(p, a));
  }

  // Marks a player as out at once, without a vote. Marking again changes the comment.
  function markDnf(p, id, text) {
    p.open.picked = p.open.picked.filter(other => other !== id);
    if (!p.open.out.includes(id)) p.open.out.push(id);
    p.open.dnf[id] = text.slice(0, 500);
  }

  function undoDnf(p, id) {
    p.open.out = p.open.out.filter(other => other !== id);
    delete p.open.dnf[id];
  }

  // Undoes endEpisode. Its players are picked again, so a mistake can be corrected. Anything written since then is kept, after the older text.
  function reopenEpisode(list) {
    const p = list.progress, last = p.episodes.at(-1);
    const returning = last.alliances.filter(a => ended(p, a));
    p.episodes.pop();
    // DNF players who left before any vote stay out. The rest are picks, which keeps the order.
    const all = [...last.out, ...p.open.out, ...p.open.picked], dnf = { ...last.dnf, ...p.open.dnf };
    const votes = last.out.findIndex(id => !Object.hasOwn(dnf, id));
    const first = votes < 0 ? last.out.length : votes;
    p.open = { out: all.slice(0, first), dnf, picked: all.slice(first) };
    for (const [id, text] of Object.entries(last.notes)) list.notes[id] = [text, list.notes[id]].filter(t => t?.trim()).join('\n');
    list.alliances.push(...structuredClone(returning));
  }

  const startingTribes = season => season.tribes.map(t => ({ id: t.id, name: t.name, color: hex(t.color), members: t.players.map(m => m.id) }));
  const tribes = (p, season) => p.tribes ?? startingTribes(season);

  // Call before changing a tribe: from then on this list has its own tribes.
  const ownTribes = (p, season) => (p.tribes ??= startingTribes(season));

  function addTribe(p, season) {
    const own = ownTribes(p, season);
    const colors = ['#2563eb', '#dc2626', '#16a34a', '#f5c518', '#9333ea', '#ea580c'];
    let n = 1;
    // Wins of a deleted tribe must not pass to a new one.
    while (own.some(t => t.id === `new-${n}`) || Object.hasOwn(p.tribeWins, `new-${n}`)) n++;
    const color = colors.find(c => !own.some(t => t.color.toLowerCase() === c)) ?? NO_TRIBE;
    own.push({ id: `new-${n}`, name: `New tribe ${n}`, color, members: [] });
  }

  // Moves a player into a tribe, or out of every tribe when there is no tribe id.
  function move(p, season, id, tribeId) {
    for (const t of ownTribes(p, season)) {
      t.members = t.members.filter(m => m !== id);
      if (t.id === tribeId) t.members.push(id);
    }
  }

  return { MAX_IDOLS, NO_TRIBE, MERGED, read, isEmpty, count, outOrder, isOut, exit, result, ordinal, endEpisode, reopenEpisode, markDnf, undoDnf, tribes, ownTribes, addTribe, move };
})();
