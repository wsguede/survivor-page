// Draws the ranking list on a canvas and downloads it as a PNG.
(() => {
  const FONT = '"Avenir Next", Avenir, "Segoe UI", system-ui, sans-serif';
  const WIDTH = 720, PAD = 32, HEADER = 128, ROW = 60, GAP = 8, LINE = 22;
  const TOP = 6, TOP_SPACE = 24;
  const TEXT_X = PAD + 124, TEXT_WIDTH = WIDTH - PAD - 20 - TEXT_X;
  const button = document.querySelector('#export-png');
  const withNotes = document.querySelector('#export-notes');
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

  async function draw(includeNotes) {
    await loadThumbs();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const noteFont = `400 16px ${FONT}`;
    ctx.font = noteFont;

    const rows = await Promise.all([...document.querySelectorAll('#ranking > li')].map(async li => {
      const note = includeNotes ? li.querySelector('textarea').value : '';
      const lines = note.trim() ? wrap(ctx, note, TEXT_WIDTH) : [];
      return {
        name: li.querySelector('strong').textContent,
        buff: getComputedStyle(li).getPropertyValue('--buff').trim(),
        img: await photo(li.dataset.id),
        lines,
        height: ROW + (lines.length ? lines.length * LINE + 8 : 0),
      };
    }));
    const text = includeNotes ? document.querySelector('#general-notes').value : '';
    const general = text.trim() ? wrap(ctx, text, WIDTH - PAD * 2) : [];
    const height = HEADER + 24 + rows.reduce((sum, row) => sum + row.height + GAP, 0) + TOP_SPACE
      + (general.length ? 56 + general.length * LINE : 0) + 24;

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

      write(row.name, TEXT_X, y + 37, `700 20px ${FONT}`, color('--ink'));
      row.lines.forEach((line, n) => write(line, TEXT_X, y + ROW + 12 + n * LINE, noteFont, color('--soft')));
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
    }
    return canvas;
  }

  button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = '';
    try {
      const canvas = await draw(withNotes.checked);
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
