// Copies the files that visitors need into dist/, ready to deploy.
// Usage: node tools/build.mjs [output folder]
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = resolve(process.argv[2] ?? join(root, 'dist'));
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const files = readdirSync(root).filter(name => name.endsWith('.js') || ['index.html', 'robots.txt', 'seasons'].includes(name));
for (const name of files) cpSync(join(root, name), join(out, name), { recursive: true, filter: path => basename(path) !== '.DS_Store' });

// Cloudflare sends these headers with every file, so photos are covered too.
const robots = readFileSync(join(root, 'index.html'), 'utf8').match(/<meta name="robots" content="([^"]+)">/)[1];
writeFileSync(join(out, '_headers'), `/*\n  X-Robots-Tag: ${robots}\n  Referrer-Policy: no-referrer\n  X-Content-Type-Options: nosniff\n`);
console.log(`Built ${out}`);
