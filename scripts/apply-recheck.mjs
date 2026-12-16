// Přepíše výsledky opakované kontroly (.dbk/recheck.json) do dist/book-records.js
// a dist/cbdb.js. Databáze knih má vždy přednost.
//
// Použití: node scripts/apply-recheck.mjs [--dry]

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { matchesCatalogRecord, needsCbdbFallback } from '../dist/catalog-match.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dryRun = process.argv.includes('--dry');
const stamp = '?v=' + Date.now();
const recordsPath = path.join(root, 'dist', 'book-records.js');
const cbdbPath = path.join(root, 'dist', 'cbdb.js');

const state = JSON.parse(await fs.readFile(path.join(root, '.dbk', 'recheck.json'), 'utf8'));
const records = (await import(pathToFileURL(recordsPath).href + stamp)).verifiedBooks;
const cbdb = (await import(pathToFileURL(cbdbPath).href + stamp)).cbdbBooks || {};
const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const byKey = new Map(catalog.books.map(book =>
  [[book.title.trim(), book.author?.trim() || '', book.year].join('|'), book]));

let dbkAdded = 0;
let cbdbAdded = 0;
let dbkRemoved = 0;

for (const [key, match] of Object.entries(state.matches)) {
  const book = byKey.get(key);
  if (!book || !match || !matchesCatalogRecord(book, match)) continue;
  if (match.source === 'Databáze knih') {
    if (!records[key]?.slug) {
      const previous = records[key];
      const useMatchCover = match.cover && (match.sameYear || !previous?.cover);
      records[key] = {
        ...previous,
        slug: match.slug,
        rating: match.rating ?? previous?.rating,
        cover: useMatchCover ? match.cover : previous?.cover,
        coverPage: useMatchCover ? undefined : previous?.coverPage,
        otherEdition: useMatchCover ? !match.sameYear : previous?.otherEdition,
      };
      dbkAdded++;
    }
    if (cbdb[key] && !needsCbdbFallback(records[key], cbdb[key])) {
      delete cbdb[key];
      dbkRemoved++;
    }
  } else if (match.source === 'ČBDB' && !records[key]?.slug) {
    const previous = cbdb[key];
    if (previous && String(previous.id) !== String(match.id)) continue;
    cbdb[key] = {
      ...previous,
      id: match.id,
      slug: match.slug,
      url: match.url,
      // Vyhledávání potvrdí záznam. Obálku později přidá apply-cbdb po vizuální kontrole.
      rating: match.rating ?? previous?.rating,
      sameYear: Boolean(previous?.sameYear || match.sameYear),
    };
    cbdbAdded++;
  }
}

const recordLines = [
  '// Verified records and cover images. Keys use title, author and year.',
  'export const verifiedBooks = {',
];
for (const key of Object.keys(records).sort((a, b) => a.localeCompare(b, 'cs'))) {
  const record = records[key];
  const parts = [];
  for (const field of ['slug', 'rating', 'votes', 'cover', 'coverPage', 'otherEdition']) {
    const value = record[field];
    if (value == null) continue;
    parts.push(field + ': ' + (typeof value === 'string' ? JSON.stringify(value) : String(value)));
  }
  recordLines.push('  ' + JSON.stringify(key) + ': { ' + parts.join(', ') + ' },');
}
recordLines.push('};', '');

const cbdbLines = [
  '// Záznamy z ČBDB (obálky, hodnocení, rok vydání). Generuje scripts/apply-cbdb.mjs.',
  'export const cbdbBooks = {',
];
for (const key of Object.keys(cbdb).sort((a, b) => a.localeCompare(b, 'cs'))) {
  const entry = cbdb[key];
  const parts = [];
  for (const field of ['id', 'slug', 'url', 'cover', 'rating', 'year', 'publisher', 'sameYear']) {
    const value = entry[field];
    if (value == null || value === '') continue;
    parts.push(field + ': ' + (typeof value === 'string' ? JSON.stringify(value) : String(value)));
  }
  cbdbLines.push('  ' + JSON.stringify(key) + ': { ' + parts.join(', ') + ' },');
}
cbdbLines.push('};', '');

if (!dryRun) {
  await fs.writeFile(recordsPath, recordLines.join('\n'), 'utf8');
  await fs.writeFile(cbdbPath, cbdbLines.join('\n'), 'utf8');
}
console.log('Databáze knih: přidáno ' + dbkAdded + ', vyřazáno duplicit z ČBDB ' + dbkRemoved + '.');
console.log('ČBDB: přidáno ' + cbdbAdded + ' záznamů.');
console.log('Celkem v Databázi knih: ' + Object.keys(records).length + ', v ČBDB: ' + Object.keys(cbdb).length + '.');
if (dryRun) console.log('(jen náhled)');
