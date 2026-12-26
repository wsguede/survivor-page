// Draws the ranking list on a canvas and downloads it as a PNG.
(() => {
  const FONT = '"Avenir Next", Avenir, "Segoe UI", system-ui, sans-serif';
  const WIDTH = 720, PAD = 32, HEADER = 128, ROW = 60, GAP = 8, LINE = 22;
  const TOP = 6, TOP_SPACE = 24;
  const CHIP = 24, CHIP_LINE = 30, CHIP_FONT = `700 14px ${FONT}`;
  const QR_SIZE = 360, QR_SPACE = QR_SIZE + 56;
  const TEXT_X = PAD + 124, TEXT_WIDTH = WIDTH - PAD - 20 - TEXT_X;
  const button = document.querySelector('#export-png');
  // The link and the picture share one set of choices.
  const withNotes = document.querySelector('#share-notes');
  const withAlliances = document.querySelector('#share-alliances');
  const withEpisodes = document.querySelector('#share-episodes');
  const withQr = document.querySelector('#export-qr');
  const status = document.querySelector('#export-status');
  const css = getComputedStyle(document.documentElement);
  const color = name => css.getPropertyValue(name).trim();

  // Splits text into lines that fit, keeping the writer's own line breaks.
  function wrap(ctx, text, width) {
    const lines = [];
    for (const paragraph of text.trim().split('\n')) {
      let line = '';
      for (const word of paragraph.split(/\s+/)) {
        const joined = line ? `${line} ${word}` : word;
        if (ctx.measureText(joined).width <= width) { line = joined; continue; }
        if (line) lines.push(line);
        line = '';
        for (const char of word) {
          if (line && ctx.measureText(line + char).width > width) { lines.push(line); line = ''; }
          line += char;
        }
      }
      lines.push(line);
    }
    return lines;
  }

  // Places a player's alliance names in lines that fit, and shortens long names.
  function placeChips(ctx, alliances) {
    ctx.font = CHIP_FONT;
    let x = 0, line = 0;
    return alliances.map(({ name, color: index }) => {
      let text = name.trim() || 'Unnamed alliance';
      if (ctx.measureText(text).width > TEXT_WIDTH - 18) {
        const chars = [...text];
        while (ctx.measureText(`${chars.join('')}…`).width > TEXT_WIDTH - 18) chars.pop();
        text = `${chars.join('')}…`;
      }
      const width = ctx.measureText(text).width + 18;
      if (x && x + width > TEXT_WIDTH) { x = 0; line++; }
      const chip = { text, width, x, line, fill: window.Rankings.colors[index] };
      x += width + 6;
      return chip;
    });
  }

  // The photo copies are large, so they load only when needed.
  function loadThumbs() {
    if (window.THUMBS) return null;
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = `seasons/${window.SEASON.number}/thumbs.js`;
      script.onload = resolve;
      script.onerror = () => reject(new Error('the photos did not load'));
      document.body.append(script);
    });
  }

  async function photo(id) {
    const img = new Image();
    img.src = window.THUMBS[id];
    await img.decode();
    return img;
  }

  async function draw({ includeNotes, includeAlliances, includeEpisodes, qr }) {
    await loadThumbs();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const noteFont = `400 16px ${FONT}`;
    const { Rankings, Progress } = window;
    const { progress, notes, alliances } = Rankings.current();

    const rows = await Promise.all([...document.querySelectorAll('#ranking > li')].map(async li => {
      const note = includeNotes ? (includeEpisodes ? Rankings.noteOf(li.dataset.id) : notes[li.dataset.id] ?? '') : '';
      const left = includeEpisodes && Progress.exit(progress, li.dataset.id, Rankings.players.size);
      const chips = placeChips(ctx, !includeAlliances ? [] : includeEpisodes ? Rankings.alliancesOf(li.dataset.id) : alliances.filter(a => a.members.includes(li.dataset.id)));
      const chipSpace = chips.length ? (chips.at(-1).line + 1) * CHIP_LINE : 0;
      ctx.font = noteFont;
      const lines = note.trim() ? wrap(ctx, note, TEXT_WIDTH) : [];
      return {
        name: li.querySelector('strong').textContent,
        out: left ? `Out · ${Progress.ordinal(left.place)}` : '',
        buff: getComputedStyle(li).getPropertyValue('--buff').trim(),
        img: await photo(li.dataset.id),
        chips,
        chipSpace,
        lines,
        height: ROW + chipSpace + (chips.length && !lines.length ? 4 : 0) + (lines.length ? lines.length * LINE + 8 : 0),
      };
    }));
    const text = includeNotes ? document.querySelector('#general-notes').value : '';
    ctx.font = noteFont;
    const general = text.trim() ? wrap(ctx, text, WIDTH - PAD * 2) : [];
    const height = HEADER + 24 + rows.reduce((sum, row) => sum + row.height + GAP, 0) + TOP_SPACE
      + (general.length ? 56 + general.length * LINE : 0) + (qr ? QR_SPACE : 0) + 24;

    // Double size for sharp text, reduced if the picture would pass browser canvas limits.
    const scale = Math.min(2, 16000 / height, Math.sqrt(16e6 / (WIDTH * height)));
    canvas.width = Math.floor(WIDTH * scale);
    canvas.height = Math.floor(height * scale);
    ctx.scale(scale, scale);

    const write = (value, x, y, font, fill) => {
      ctx.font = font;
      ctx.fillStyle = fill;
      ctx.fillText(value, x, y);
    };
    ctx.fillStyle = color('--bg');
    ctx.fillRect(0, 0, WIDTH, height);
    ctx.fillStyle = '#12383a';
    ctx.fillRect(0, 0, WIDTH, HEADER);
    let titleSize = 46;
    do ctx.font = `800 ${titleSize}px ${FONT}`; while (ctx.measureText(window.SEASON.title).width > WIDTH - PAD * 2 && --titleSize > 20);
    write(window.SEASON.title, PAD, 68, ctx.font, '#fbf5e6');
    write('My rankings', PAD, 100, `500 20px ${FONT}`, '#cfdcd6');

    let y = HEADER + 24;
    rows.forEach((row, i) => {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(PAD, y, WIDTH - PAD * 2, row.height, 6);
      ctx.clip();
      ctx.fillStyle = color('--card');
      ctx.fillRect(PAD, y, WIDTH - PAD * 2, row.height);
      ctx.fillStyle = row.buff;
      ctx.fillRect(PAD, y, 8, row.height);
      ctx.restore();

      ctx.textAlign = 'right';
      write(String(i + 1), PAD + 48, y + 38, `800 21px ${FONT}`, color('--ink'));
      ctx.textAlign = 'left';

      const size = 46, left = PAD + 62, top = y + 7;
      ctx.save();
      ctx.beginPath();
      ctx.arc(left + size / 2, top + size / 2, size / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(row.img, left, top, size, size);
      ctx.restore();

      write(row.name, TEXT_X, y + 37, `700 20px ${FONT}`, color(row.out ? '--soft' : '--ink'));
      if (row.out) {
        ctx.textAlign = 'right';
        write(row.out, WIDTH - PAD - 14, y + 37, `800 16px ${FONT}`, color('--line'));
        ctx.textAlign = 'left';
      }
      for (const chip of row.chips) {
        const chipTop = y + ROW - 4 + chip.line * CHIP_LINE;
        ctx.fillStyle = chip.fill;
        ctx.beginPath();
        ctx.roundRect(TEXT_X + chip.x, chipTop, chip.width, CHIP, 5);
        ctx.fill();
        write(chip.text, TEXT_X + chip.x + 9, chipTop + 17, CHIP_FONT, '#fff');
      }
      row.lines.forEach((line, n) => write(line, TEXT_X, y + ROW + row.chipSpace + 12 + n * LINE, noteFont, color('--soft')));
      y += row.height + GAP;

      if (i + 1 === TOP) {
        write(`Top ${TOP}`, PAD, y + 14, `800 16px ${FONT}`, color('--line'));
        ctx.fillRect(PAD + 60, y + 7, WIDTH - PAD * 2 - 60, 3);
        y += TOP_SPACE;
      }
    });

    if (general.length) {
      write('General notes', PAD, y + 32, `800 20px ${FONT}`, color('--ink'));
      general.forEach((line, n) => write(line, PAD, y + 62 + n * LINE, noteFont, color('--ink')));
      y += 56 + general.length * LINE;
    }

    if (qr) {
      ctx.textAlign = 'center';
      write('Scan to open this list', WIDTH / 2, y + 32, `800 18px ${FONT}`, color('--ink'));
      // Whole pixels for each square keep the code sharp enough to scan.
      const cells = qr.width / qr.cellSize;
      const side = Math.max(1, Math.floor(QR_SIZE * scale / cells)) * cells;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(qr, Math.round((canvas.width - side) / 2), Math.round((y + 48) * scale), side, side);
    }
    return canvas;
  }

  button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = '';
    try {
      const canvas = await draw({
        includeNotes: withNotes.checked,
        includeAlliances: withAlliances.checked,
        includeEpisodes: withEpisodes.checked,
        qr: withQr.checked ? await window.currentQr() : null,
      });
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('the picture is too large');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `survivor-${window.SEASON.number}-rankings.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      status.textContent = 'PNG exported';
    } catch (error) {
      status.textContent = `Export failed: ${error.message}`;
    } finally {
      button.disabled = false;
    }
  });
})();
