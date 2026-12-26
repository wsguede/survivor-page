// Picks the season from the address, loads its data and builds the cast page.
// Seasons come from seasons/index.js, which tools/import-season.mjs writes.

// Groups seasons by date. The newest one that has premiered is the current one.
function groupSeasons(seasons, today) {
  const newestFirst = [...seasons].sort((a, b) => b.number - a.number);
  const upcoming = newestFirst.filter(s => !s.premiere || s.premiere > today);
  const [current, ...past] = newestFirst.filter(s => !upcoming.includes(s));
  return { Upcoming: upcoming, Current: current ? [current] : [], Past: past };
}

(() => {
  const now = new Date();
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  const groups = groupSeasons(window.SEASONS, today);
  const asked = Number(new URLSearchParams(location.search).get('season'));
  const chosen = window.SEASONS.find(s => s.number === asked)
    ?? [...groups.Current, ...groups.Past].find(s => s.players) ?? window.SEASONS[0];
  const folder = `seasons/${chosen.number}`;
  const isShare = () => location.hash.startsWith('#share=');
  // A share link pasted into this page changes only the hash, which does not reload it.
  addEventListener('hashchange', () => { if (isShare()) location.reload(); });

  // Reads the list held in a share link. The page is then view only.
  async function readShare() {
    if (!isShare()) return null;
    try {
      const list = await window.ShareCode.decode(location.hash.slice('#share='.length));
      if (list.season !== chosen.number) throw new Error('made for another season');
      return list;
    } catch {
      return { error: true, order: [] };
    }
  }

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  const day = date => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const shortTitle = title => title.replace(/^Survivor: /, '');

  // Black or white text, whichever reads better on a tribe's color.
  function textOn(color) {
    const hex = color.length === 4 ? color.replace(/[^#]/g, '$&$&') : color;
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#1b1600' : '#fff';
  }

  function paint(node, tribe) {
    node.style.setProperty('--buff', tribe.color);
    node.style.setProperty('--on', textOn(tribe.color));
    return node;
  }

  function buildPicker() {
    const select = document.querySelector('#season');
    for (const [label, seasons] of Object.entries(groups)) {
      if (!seasons.length) continue;
      select.append(el('optgroup', { label }, ...seasons.map(s =>
        el('option', { value: s.number, textContent: s.number <= 40 ? `${s.number}: ${shortTitle(s.title)}` : s.title }))));
    }
    select.value = chosen.number;
    select.addEventListener('change', () => { location.href = `?season=${select.value}`; });
    for (const [step, text] of [[-1, 'Previous'], [1, 'Next']]) {
      const other = window.SEASONS.find(s => s.number === chosen.number + step);
      if (other) select.parentElement.append(el('a', { href: `?season=${other.number}`, textContent: text, title: other.title }));
    }
  }

  function card(player, tribe) {
    const img = el('img', { src: `${folder}/images/${player.id}.jpg`, alt: player.name, loading: 'lazy' });
    if (player.position !== undefined) img.style.objectPosition = `${player.position}% 12%`;
    const info = el('div', { className: 'info' }, el('h3', { textContent: player.name }));
    const line = (className, textContent) => textContent && info.append(el('p', { className, textContent }));
    line('job', player.job);
    line('meta', [player.age, player.home].filter(Boolean).join(' · '));
    const earlier = (player.returning ?? []).map(n => shortTitle(window.SEASONS.find(s => s.number === n)?.title ?? `Season ${n}`));
    line('note', earlier.length ? `Played before: ${earlier.join(', ')}` : '');
    line('note', player.note);
    const li = paint(el('li', { className: 'card' }, img, info), tribe);
    li.dataset.player = player.id;
    li.dataset.face = `${folder}/faces/${player.id}.jpg`;
    return li;
  }

  function buildCast(season) {
    const total = season.tribes.reduce((sum, t) => sum + t.players.length, 0);
    const main = document.querySelector('main'), nav = document.querySelector('nav');
    document.title = `${season.title} cast`;
    document.querySelector('h1').textContent = season.title;
    document.querySelector('#summary').textContent = [
      season.number <= 40 && `Season ${season.number}`,
      total && `${total} castaways, shown by starting tribe`,
    ].filter(Boolean).join(' · ');
    const dates = !season.premiere ? '' : season.premiere > today ? `Premieres ${day(season.premiere)}`
      : season.finale ? `${day(season.premiere)} to ${day(season.finale)}` : `Premiered ${day(season.premiere)}`;
    document.querySelector('#details').textContent = [season.location, dates].filter(Boolean).join(' · ');

    if (!total) {
      document.querySelector('#rankings').hidden = true;
      main.append(el('div', { className: 'empty' }, el('h2', { textContent: 'No cast yet' }),
        el('p', { textContent: 'The cast has not been announced, or has not been added to this page. Rankings, notes and alliances will open here once it is.' })));
      return;
    }
    document.querySelector('#credit').textContent = season.credit;
    for (const [view, text] of [['ranking-view', 'My rankings'], ['alliance-view', 'Alliances'], ['tribe-view', 'Tribes'], ['episode-view', 'Episodes']]) {
      const link = el('a', { className: 'jump', href: '#rankings', textContent: text });
      link.dataset.view = view;
      nav.append(link);
    }
    showGroups(season.tribes.map(t => ({ id: `tribe-${t.id}`, name: t.name, color: t.color, note: `${t.players.length} castaways`, cards: t.players.map(p => card(p, t)) })));
  }

  // Shows the cards in titled sections, with a link to each. Also used by episodes.js, when tribes change.
  function showGroups(shown) {
    document.querySelectorAll('nav .to-tribe').forEach(link => link.remove());
    document.querySelector('nav').prepend(...shown.map(g => paint(el('a', { className: 'to-tribe', href: `#${g.id}`, textContent: g.name }), g)));
    document.querySelector('main').replaceChildren(...shown.map(g => {
      const section = paint(el('section', { id: g.id },
        el('header', { className: 'tribe' }, el('h2', { textContent: g.name }), el('p', { textContent: g.note })),
        el('ul', { className: 'grid' }, ...g.cards)), g);
      section.setAttribute('aria-label', g.name);
      return section;
    }));
  }

  window.Cast = { paint, showGroups };
  buildPicker();
  document.querySelector('#version').textContent = `Version: ${document.querySelector('meta[name="version"]').content}`;
  // The page's load event waits for these scripts.
  const data = el('script', { src: `${folder}/cast.js` });
  data.onerror = () => {
    document.querySelector('h1').textContent = chosen.title;
    document.querySelector('main').append(el('p', { className: 'empty', textContent: `Could not load ${folder}/cast.js.` }));
    document.querySelector('#rankings').hidden = true;
  };
  data.onload = async () => {
    buildCast(window.SEASON);
    if (chosen.players) {
      window.SHARED = await readShare();
      const scripts = ['progress.js', 'rankings.js', 'episodes.js', 'export.js', 'qrcode.js', 'share.js'].map(src => el('script', { src, async: false }));
      const done = Promise.all(scripts.map(s => new Promise(resolve => { s.onload = s.onerror = resolve; })));
      document.body.append(...scripts);
      await done;
    }
    document.body.dataset.ready = 'yes';
  };
  document.body.append(data);
})();
