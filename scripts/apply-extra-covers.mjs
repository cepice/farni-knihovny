// Sestaví dist/covers.js z výsledků hledání obálek v dalších zdrojích.
// Databáze knih a ČBDB mají přednost; tenhle soubor je jen záloha pro knihy
// bez obálky z primárních zdrojů.
//
// Použití: node scripts/apply-extra-covers.mjs [--dry]

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dryRun = process.argv.includes('--dry');
const stamp = '?v=' + Date.now();

const state = JSON.parse(await fs.readFile(path.join(root, '.covers', 'results.json'), 'utf8'));
const records = (await import(pathToFileURL(path.join(root, 'dist', 'book-records.js')).href + stamp)).verifiedBooks;
const cbdb = (await import(pathToFileURL(path.join(root, 'dist', 'cbdb.js')).href + stamp)).cbdbBooks || {};

const rows = Object.entries(state.covers).filter(([key, entry]) =>
  entry?.cover && !records[key]?.cover && !cbdb[key]?.cover);

const lines = [
  '// Zálohové obálky z dalších zdrojů (Goodreads, Kosmas, Google Books).',
  '// Generuje scripts/apply-extra-covers.mjs, needituj ručně.',
  'export const extraCovers = {',
];
for (const [key, entry] of rows.sort(([a], [b]) => a.localeCompare(b, 'cs'))) {
  const sourceUrl = entry.source === 'Goodreads' ? 'https://www.goodreads.com/'
    : entry.source === 'Kosmas' ? 'https://www.kosmas.cz/'
    : 'https://books.google.com/';
  lines.push('  ' + JSON.stringify(key) + ': { source: ' + JSON.stringify(entry.source)
    + ', sourceUrl: ' + JSON.stringify(sourceUrl) + ', cover: ' + JSON.stringify(entry.cover) + ' },');
}
lines.push('};', '');

await fs.writeFile(path.join(root, 'dist', 'covers.js'), lines.join('\n'), 'utf8');
console.log('Zapsáno ' + rows.length + ' obálek do dist/covers.js.');
console.log('Přebírá Databáze knih: ' + Object.values(state.covers).filter(entry => entry?.cover && records[[...Object.keys(state.covers).find(key => state.covers[key] === entry)]]?.cover).length);
if (dryRun) console.log('(jen náhled)');
