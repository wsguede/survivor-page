// Sharing: makes a link and QR code for this list, and imports a list that someone shared.
(() => {
  const { SEASON, SHARED, Rankings, Progress } = window;
  const $ = selector => document.querySelector(selector);
  const ADDRESS_KEY = 'survivor-share-address';
  // Longer links make a QR code too fine for most phone cameras.
  const QR_LIMIT = 1500;

  function store(key, value) {
    try { localStorage.setItem(key, value); return true; } catch { return false; }
  }

  // ---- Viewing a shared list ----

  if (SHARED) {
    const banner = $('#shared-banner');
    banner.hidden = false;
    $('#own-list').href = `?season=${SEASON.number}`;
    if (SHARED.error) {
      $('#shared-title').textContent = 'This share link is damaged or incomplete';
      $('#shared-text').textContent = 'Ask for the link again. Your own list has not changed.';
      $('#import').hidden = true;
      return;
    }
    const parts = ['order', SHARED.notes && 'notes', SHARED.alliances && 'alliances', SHARED.progress && 'episode results'].filter(Boolean);
    const named = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
    $('#shared-title').textContent = 'Shared list, view only';
    $('#shared-text').textContent = `This link includes: ${named}. Your own list has not changed.`;
    $('#import').textContent = `Import to my ${SEASON.title} list`;
    $('#import-question').textContent = `You already have a list for this season. Replace your ${named}? You cannot undo this.`;

    // Locked notes and alliances that the link leaves out are kept, episode by episode.
    const own = Progress.read(Rankings.saved()?.progress, Rankings.players, notes => notes ?? {}, alliances => alliances ?? []).episodes;
    const shared = Rankings.current().progress;
    if (SHARED.progress && own.length > shared.episodes.length) {
      $('#import-question').textContent += ` Your locked notes and alliances from after episode ${shared.episodes.length} would be deleted.`;
    }
    const mergeProgress = () => ({
      ...shared,
      episodes: shared.episodes.map((e, i) => ({
        out: e.out,
        dnf: e.dnf,
        notes: SHARED.notes ? e.notes : own[i]?.notes ?? {},
        alliances: SHARED.alliances ? e.alliances : own[i]?.alliances ?? [],
      })),
    });

    const ask = asking => {
      $('#import-ask').hidden = !asking;
      $('#import').hidden = asking;
    };
    const importList = () => {
      const { order, notes, general, alliances } = Rankings.current();
      const list = { ...Rankings.saved(), order, ...SHARED.notes && { notes, general }, ...SHARED.alliances && { alliances }, ...SHARED.progress && { progress: mergeProgress() } };
      if (store(Rankings.key, JSON.stringify(list))) location.href = `?season=${SEASON.number}`;
      else $('#shared-text').textContent = 'Not imported: this browser is blocking storage.';
    };
    $('#import').addEventListener('click', () => {
      if (!Rankings.saved()) return importList();
      ask(true);
      $('#import-cancel').focus();
    });
    $('#import-confirm').addEventListener('click', importList);
    $('#import-cancel').addEventListener('click', () => { ask(false); $('#import').focus(); });

    // Following an in-page link would replace the shared list in the address.
    document.addEventListener('click', event => {
      const link = event.target.closest('a[href^="#"]');
      if (!link) return;
      event.preventDefault();
      document.getElementById(link.getAttribute('href').slice(1))?.scrollIntoView();
    });
    return;
  }

  // ---- Sharing my list ----

  const dialog = $('#share-dialog'), linkBox = $('#share-link'), address = $('#share-address'), qr = $('#qr');
  const fromFile = location.protocol === 'file:';
  let latest = 0, updating;

  function pageAddress() {
    if (!fromFile) return { url: new URL(location.pathname, location.href), online: true };
    try {
      const url = new URL(address.value.trim());
      if (/^https?:$/.test(url.protocol)) return { url, online: true };
    } catch { /* empty or half typed */ }
    return { url: new URL(location.pathname, location.href), online: false };
  }

  function drawQr(text) {
    const code = window.qrcode(0, text.length > 700 ? 'L' : 'M');
    code.addData(text, 'Byte');
    code.make();
    const cells = code.getModuleCount(), margin = 4, scale = 6;
    qr.width = qr.height = (cells + margin * 2) * scale;
    qr.cellSize = scale;
    const ctx = qr.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, qr.width, qr.height);
    ctx.fillStyle = '#000';
    for (let row = 0; row < cells; row++) {
      for (let column = 0; column < cells; column++) {
        if (code.isDark(row, column)) ctx.fillRect((column + margin) * scale, (row + margin) * scale, scale, scale);
      }
    }
  }

  // Export waits for this, so the picture never holds a QR code for earlier choices.
  window.currentQr = async () => { await updating; return qr.hidden ? null : qr; };
  const update = () => (updating = refresh());

  async function refresh() {
    const turn = ++latest;
    const { order, notes, general, alliances, progress } = Rankings.current();
    const list = { season: SEASON.number, order };
    if ($('#share-notes').checked) {
      list.notes = Object.fromEntries(Object.entries(notes).filter(([, text]) => text.trim()));
      list.general = general;
    }
    if ($('#share-alliances').checked) list.alliances = alliances;
    if ($('#share-episodes').checked && !Progress.isEmpty(progress)) {
      list.progress = {
        ...progress,
        // Picks are not results until the episode ends.
        open: { out: progress.open.out, dnf: Object.fromEntries(progress.open.out.map(id => [id, progress.open.dnf[id]])) },
        episodes: progress.episodes.map(e => ({ out: e.out, dnf: e.dnf, ...list.notes && { notes: e.notes }, ...list.alliances && { alliances: e.alliances } })),
      };
    }
    const code = await window.ShareCode.encode(list);
    if (turn !== latest) return;

    const { url, online } = pageAddress();
    url.search = `?season=${SEASON.number}`;
    url.hash = `share=${code}`;
    linkBox.value = url.href;
    $('#copy-status').textContent = '';
    const fits = url.href.length <= QR_LIMIT;
    qr.hidden = !online || !fits;
    if (!qr.hidden) drawQr(url.href);
    $('#export-qr').disabled = qr.hidden;
    $('#qr-message').textContent = !online ? 'Enter a web address above to get a QR code. Phones cannot open a file on this computer.'
      : fits ? 'Scan with a phone camera to open this list.'
        : 'There is too much text for a QR code. Use the link, or leave out your notes.';
  }

  $('#share').addEventListener('click', () => {
    try { address.value ||= localStorage.getItem(ADDRESS_KEY) ?? ''; } catch { /* storage blocked */ }
    $('#share-file').hidden = !fromFile;
    linkBox.value = '';
    $('#export-status').textContent = '';
    dialog.showModal();
    update();
  });
  $('#share-close').addEventListener('click', () => dialog.close());
  for (const id of ['#share-notes', '#share-alliances', '#share-episodes']) $(id).addEventListener('change', update);
  address.addEventListener('input', () => { store(ADDRESS_KEY, address.value.trim()); update(); });
  linkBox.addEventListener('focus', () => linkBox.select());
  $('#copy-link').addEventListener('click', async () => {
    let copied = true;
    try { await navigator.clipboard.writeText(linkBox.value); } catch {
      // Browsers offer the clipboard only on secure pages; this older way works elsewhere.
      linkBox.select();
      copied = document.execCommand('copy');
    }
    $('#copy-status').textContent = copied ? 'Link copied' : 'Not copied. Select the link and copy it yourself.';
  });
})();
