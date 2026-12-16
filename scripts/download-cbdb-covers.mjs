// Stáhne obálky kandidátů z ČBDB na disk a připraví manifest pro vizuální kontrolu.
//
// Použití: node scripts/download-cbdb-covers.mjs [--limit N]
// Výstup: .cbdb/covers/<id>.jpg a .cbdb/covers/manifest.json

import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const statePath = path.join(root, '.cbdb', 'results.json');
const coverDir = path.join(root, '.cbdb', 'covers');
const manifestPath = path.join(coverDir, 'manifest.json');
const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

const limitArg = process.argv.indexOf('--limit');
const limit = limitArg > -1 ? Number(process.argv[limitArg + 1]) : Infinity;

const state = JSON.parse(await fs.readFile(statePath, 'utf8'));
await fs.mkdir(coverDir, { recursive: true });

let manifest = [];
try {
  manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
} catch {}
const known = new Set(manifest.map(item => item.id));

const candidates = Object.entries(state.entries)
  .filter(([, entry]) => entry && entry.id && entry.cover)
  .filter(([, entry]) => !known.has(entry.id))
  .slice(0, limit === Infinity ? undefined : limit);

function download(url, target) {
  return new Promise((resolve, reject) => {
    execFile(process.platform === 'win32' ? 'curl.exe' : 'curl', ['--fail', '--silent', '--show-error', '--location', '--max-time', '30', '-A', userAgent, '-o', target, url],
      { maxBuffer: 1024 * 1024 }, error => error ? reject(error) : resolve());
  });
}

let done = 0;
for (const [key, entry] of candidates) {
  const file = path.join(coverDir, entry.id + '.jpg');
  try {
    await download(entry.cover, file);
    const stats = await fs.stat(file);
    if (stats.size < 2000) { await fs.rm(file, { force: true }); continue; }
    const [title, author, year] = key.split('|');
    manifest.push({ id: entry.id, file: 'covers/' + entry.id + '.jpg', key, title, author, year, cbdbTitle: entry.title, cbdbAuthor: entry.author, cbdbYear: entry.year, sameYear: Boolean(entry.sameYear) });
  } catch {}
  done++;
  if (done % 50 === 0) {
    await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 1), 'utf8');
    console.log('  ' + done + ' obálek');
  }
}

await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 1), 'utf8');
console.log('Staženo ' + manifest.length + ' obálek do .cbdb/covers, manifest připraven.');
