// Builds seasons/<number>/ from the Survivor Wiki, then rebuilds seasons/index.js.
//
//   node tools/import-season.mjs 52          one season
//   node tools/import-season.mjs 1-50        a range
//   node tools/import-season.mjs 52 --force  replace a season that already has a cast
//   node tools/import-season.mjs 51 --faces  only remake the small headshots, after changing a photo
//
// Needs macOS with the Xcode command line tools, for the "sips" and "swiftc" commands.
// It never copies results such as placement or winner, so pages stay spoiler-free.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import vm from 'node:vm';

const run = promisify(execFile);
const ROOT = fileURLToPath(new URL('../seasons/', import.meta.url));
const API = 'https://survivor.fandom.com/api.php';
const NAMED = ['Borneo', 'The Australian Outback', 'Africa', 'Marquesas', 'Thailand', 'The Amazon', 'Pearl Islands', 'All-Stars',
  'Vanuatu', 'Palau', 'Guatemala', 'Panama', 'Cook Islands', 'Fiji', 'China', 'Micronesia', 'Gabon', 'Tocantins', 'Samoa',
  'Heroes vs. Villains', 'Nicaragua', 'Redemption Island', 'South Pacific', 'One World', 'Philippines', 'Caramoan',
  'Blood vs. Water', 'Cagayan', 'San Juan del Sur', 'Worlds Apart', 'Cambodia', 'Kaôh Rōng', 'Millennials vs. Gen X',
  'Game Changers', 'Heroes vs. Healers vs. Hustlers', 'Ghost Island', 'David vs. Goliath', 'Edge of Extinction',
  'Island of the Idols', 'Winners at War'];

async function api(params) {
  const body = new URLSearchParams({ format: 'json', formatversion: '2', ...params });
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(API, { method: 'POST', body, signal: AbortSignal.timeout(30000) });
      if (!response.ok) {
        const error = new Error(response.status === 429 ? 'too many requests, try again in a few minutes' : `HTTP ${response.status}`);
        error.wait = response.status === 429 ? Math.min(Number(response.headers.get('retry-after')) || 15, 60) * 1000 : 0;
        throw error;
      }
      return await response.json();
    } catch (error) {
      if (attempt === 3) throw new Error(`Survivor Wiki request failed: ${error.message}`);
      await new Promise(r => setTimeout(r, error.wait || attempt * 1500));
    }
  }
}

// Returns a map from each requested title to its page, following redirects.
async function pages(titles, params) {
  const found = new Map();
  for (let i = 0; i < titles.length; i += 40) {
    const batch = titles.slice(i, i + 40);
    const { query } = await api({ action: 'query', redirects: '1', titles: batch.join('|'), ...params });
    const moved = new Map([...query.normalized ?? [], ...query.redirects ?? []].map(m => [m.from, m.to]));
    const byTitle = new Map(query.pages.map(p => [p.title, p]));
    for (const title of batch) {
      let target = title;
      for (let hop = 0; hop < 3 && moved.has(target); hop++) target = moved.get(target);
      found.set(title, byTitle.get(target));
    }
  }
  return found;
}
const TEXT = { prop: 'revisions', rvprop: 'content', rvslots: 'main' };
const textOf = page => page?.revisions?.[0].slots.main.content ?? '';

const clean = text => text
  .replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[\s\S]*?(?:<\/ref>|\/>)/g, '')
  .replace(/\{\{(?:wp|dab|nowrap)\|([^{}|]*)[^{}]*\}\}/gi, '$1').replace(/\{\{[^{}]*\}\}/g, '')
  .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/<[^>]*>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/''+/g, '').replace(/\s+/g, ' ').replace(/ ,/g, ',').trim();
const slug = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const field = (text, name) => clean(text.match(new RegExp(`^\\|\\s*${name}\\s*=(.*)$`, 'm'))?.[1] ?? '');
const isoDate = text => {
  const time = Date.parse(`${text?.trim()} UTC`);
  return Number.isNaN(time) ? null : new Date(time).toISOString().slice(0, 10);
};

function readCast(text) {
  const table = text.match(/==\s*Castaways\s*==([\s\S]*?)\n==[^=]/)?.[1] ?? '';
  const cast = [];
  let mentors = 0;
  for (const row of table.split(/\n\|-.*/).slice(1)) {
    const name = row.match(/'''\s*\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/);
    if (!name) continue;
    // Season 39 lists two mentors who did not compete, sharing one table cell.
    const mentor = row.match(/(?:rowspan="(\d+)"\s*)?\|\s*Mentor\b/);
    if (mentor) mentors = Number(mentor[1] ?? 1);
    if (mentors-- > 0) continue;
    const details = row.replace(/<!--[\s\S]*?-->/g, '').match(/<small>([\s\S]*?)<\/small>/)?.[1] ?? '';
    const [place, job = ''] = details.split(/<br\s*\/?>/i).map(clean);
    const [, age, home] = place.match(/^(\d+)\s*,\s*(.*)$/) ?? [null, null, place];
    cast.push({
      page: name[1].trim(),
      name: clean(name[2] ?? name[1]).replace(/ \(.*\)$/, ''),
      age: age ? Number(age) : null, home, job,
      tribe: row.match(/\{\{tribebox\|([^}|]+)/i)?.[1].trim().toLowerCase() ?? 'none',
      table: row.match(/\[\[(?:file|image):([^|\]]+)/i)?.[1].trim(),
      returning: [...row.matchAll(/\{\{logosmall\|US\|(\d+)/gi)].map(m => Number(m[1])),
    });
  }
  return cast;
}

async function readTribes(keys) {
  const known = keys.filter(k => k !== 'none');
  const { expandtemplates } = await api({ action: 'expandtemplates', prop: 'wikitext', text: known.map(k => `{{tribecolor|${k}}}~{{tribename|${k}}}`).join('~~') });
  const parts = expandtemplates.wikitext.split('~~');
  return new Map(known.map((key, i) => {
    const [style, name] = parts[i].split('~');
    return [key, { name: clean(name), color: style.match(/background(?:-color)?:\s*(#[0-9a-f]{3,6})/i)?.[1] ?? '#6b7280' }];
  }));
}

async function savePhoto(url, file, temp) {
  const response = await fetch(url, { signal: AbortSignal.timeout(40000) });
  if (!response.ok) throw new Error(`photo HTTP ${response.status}: ${url}`);
  const raw = join(temp, `${Math.random()}`);
  writeFileSync(raw, Buffer.from(await response.arrayBuffer()));
  await run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '75', raw, '--out', file]);
}

async function inParallel(items, limit, work) {
  const queue = [...items];
  await Promise.all(Array.from({ length: limit }, async () => { while (queue.length) await work(queue.shift()); }));
}

// Crops headshots for the ranking list, then copies them as text: browsers block PNG
// export of image files when a page is opened from disk, so the export uses the text.
let cropper;
async function writeFaces(dir, ids) {
  if (!cropper) {
    // Compiled once per run, because starting Swift is the slow part.
    const folder = mkdtempSync(join(tmpdir(), 'survivor-crop-'));
    process.on('exit', () => rmSync(folder, { recursive: true, force: true }));
    cropper = join(folder, 'crop-faces');
    await run('swiftc', ['-O', fileURLToPath(new URL('crop-faces.swift', import.meta.url)), '-o', cropper]);
  }
  const { stdout } = await run(cropper, [dir]);
  if (stdout) console.log(stdout.trim());
  const thumbs = Object.fromEntries(ids.map(id => [id, `data:image/jpeg;base64,${readFileSync(join(dir, 'faces', `${id}.jpg`)).toString('base64')}`]));
  writeFileSync(join(dir, 'thumbs.js'), `window.THUMBS = ${JSON.stringify(thumbs, null, 1)};\n`);
}

function readSeason(number) {
  const file = join(ROOT, String(number), 'cast.js');
  if (!existsSync(file)) return null;
  const window = {};
  vm.runInNewContext(readFileSync(file, 'utf8'), { window });
  return window.SEASON;
}

async function importSeason(number, force) {
  const old = readSeason(number);
  if (old?.tribes.length && !force) return console.log(`${number}: already has a cast, skipped (use --force to replace it)`);
  const wanted = number <= NAMED.length ? `Survivor: ${NAMED[number - 1]}` : `Survivor ${number}`;
  const page = (await pages([wanted], TEXT)).get(wanted);
  const text = textOf(page);
  if (!text) throw new Error(`the Survivor Wiki has no page called "${wanted}" yet`);

  const cast = readCast(text);
  if (old?.tribes.length && !cast.length) throw new Error('the wiki lists no cast, so the saved one was kept');
  let [start, end] = field(text, 'seasonrun').split(/\s*–\s*|\s+-\s+/);
  // "February 25 – May 20, 2026" gives the year only once.
  if (start && !/\d{4}/.test(start)) start += `, ${end?.match(/\d{4}/)?.[0]}`;
  const location = field(text, 'location').split(/\s*,\s*/);
  const dir = join(ROOT, String(number)), temp = mkdtempSync(join(tmpdir(), 'survivor-import-'));
  const missing = [];
  try {
    const profiles = await pages(cast.map(p => p.page), TEXT);
    const ids = new Set();
    for (const p of cast) {
      p.id = slug(p.name);
      if (ids.has(p.id)) throw new Error(`two players share the id "${p.id}"`);
      ids.add(p.id);
      // A returning player has one portrait per season; take the one for this season.
      const files = [...textOf(profiles.get(p.page)).matchAll(new RegExp(`(?:file:|image:|=\\s*|^)(S${number} [^|\\]\\n<]+?\\.(?:jpe?g|png))`, 'gim'))].map(m => m[1].trim());
      // Otherwise use the profile's only portrait, if it has just one.
      const only = textOf(profiles.get(p.page)).match(/^\|\s*image\s*=\s*([^|[\]<>\n]+\.(?:jpe?g|png))\s*$/im)?.[1].trim();
      p.file = files.find(f => !/ t\.png$/i.test(f)) ?? only ?? null;
    }
    const info = { prop: 'imageinfo', iiprop: 'url', iiurlwidth: '400' };
    const files = await pages(cast.flatMap(p => [p.file, p.table]).filter(Boolean).map(f => `File:${f[0].toUpperCase()}${f.slice(1).replace(/_/g, ' ')}`), info);
    const url = name => { const i = name && files.get(`File:${name[0].toUpperCase()}${name.slice(1).replace(/_/g, ' ')}`)?.imageinfo?.[0]; return i && (i.thumburl || i.url); };
    const fresh = join(temp, 'images');
    mkdirSync(fresh);
    await inParallel(cast, 6, async p => {
      if (!url(p.file)) missing.push(p.name);
      const source = url(p.file) ?? url(p.table);
      if (!source) throw new Error(`no photo for ${p.name}`);
      await savePhoto(source, join(fresh, `${p.id}.jpg`), temp);
    });

    const keys = [...new Set(cast.map(p => p.tribe))].sort((a, b) => (a === 'none') - (b === 'none') || a.localeCompare(b));
    const tribes = cast.length ? await readTribes(keys) : new Map();
    const season = {
      number, title: page.title,
      premiere: isoDate(start), finale: isoDate(end),
      // The wiki sometimes repeats a place, as in "Malaysia, Borneo, Malaysia".
      location: location.filter((part, i) => part && location.lastIndexOf(part) === i).join(', '),
      credit: 'Photos: CBS. Photos and cast details via the Survivor Wiki (CC BY-SA).',
      tribes: keys.map(key => ({
        id: key === 'none' ? 'no-tribe' : slug(key),
        ...tribes.get(key) ?? { name: 'No tribe', color: '#6b7280' },
        // Sorted by name: the wiki lists players in the order they left the game.
        players: cast.filter(p => p.tribe === key).sort((a, b) => a.name.localeCompare(b.name))
          .map(({ id, name, age, job, home, returning }) => ({ id, name, age, job, home, ...returning.length && { returning } })),
      })),
    };
    mkdirSync(dir, { recursive: true });
    if (cast.length) {
      rmSync(join(dir, 'images'), { recursive: true, force: true });
      await run('mv', [fresh, join(dir, 'images')]);
      rmSync(join(dir, 'faces'), { recursive: true, force: true });
      await writeFaces(dir, cast.map(p => p.id));
    }
    writeFileSync(join(dir, 'cast.js'), `window.SEASON = ${JSON.stringify(season, null, 2)};\n`);
    console.log(`${number}: ${season.title}, ${cast.length || 'no'} players${cast.length ? '' : ' announced yet'}${missing.length ? `, small photo only: ${missing.join(', ')}` : ''}`);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function writeIndex() {
  const seasons = readdirSync(ROOT).filter(d => /^\d+$/.test(d)).map(Number).sort((a, b) => a - b).map(readSeason).filter(Boolean)
    .map(({ number, title, premiere, tribes }) => ({ number, title, premiere, players: tribes.reduce((sum, t) => sum + t.players.length, 0) }));
  writeFileSync(join(ROOT, 'index.js'), `// Built by tools/import-season.mjs.\nwindow.SEASONS = [\n${seasons.map(s => `  ${JSON.stringify(s)},`).join('\n')}\n];\n`);
}

const force = process.argv.includes('--force'), faces = process.argv.includes('--faces');
const numbers = process.argv.slice(2).filter(a => !['--force', '--faces'].includes(a)).flatMap(arg => {
  const [, from, to = from] = arg.match(/^(\d+)(?:-(\d+))?$/) ?? [];
  if (!from) { console.error(`Not a season number: ${arg}`); process.exit(1); }
  return Array.from({ length: to - from + 1 }, (_, i) => Number(from) + i);
});
if (!numbers.length) { console.error('Usage: node tools/import-season.mjs <number or range> [--force | --faces]'); process.exit(1); }
// One season at a time, so the wiki does not refuse the requests.
await inParallel(numbers, 1, async n => {
  try {
    if (faces) await writeFaces(join(ROOT, String(n)), readSeason(n).tribes.flatMap(t => t.players.map(p => p.id)));
    else await importSeason(n, force);
  } catch (error) { console.error(`${n}: FAILED, ${error.message}`); process.exitCode = 1; }
});
writeIndex();
