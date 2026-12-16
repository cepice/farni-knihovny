// Přidá ověřené záznamy z Databáze knih tam, kde se shodoval název, rok i nakladatel,
// ale lišil se zápis autora. Po opravě zdrojové tabulky je klíč nový.
//
// Použití: node scripts/apply-verified-mismatches.mjs [--dry]

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dryRun = process.argv.includes('--dry');
const details = JSON.parse(await fs.readFile(path.join(root, '.dbk', 'author-mismatch-details.json'), 'utf8'));
const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const byId = new Map(catalog.books.map(book => [book.id, book]));
const recordsPath = path.join(root, 'dist', 'book-records.js');
const records = (await import(pathToFileURL(recordsPath).href + '?v=' + Date.now())).verifiedBooks;

let added = 0;
for (const detail of Object.values(details)) {
  if (!detail.catalog || !detail.publisherMatch || !detail.yearMatch || detail.source !== 'Databáze knih') continue;
  const book = byId.get(detail.catalog.id);
  if (!book) continue;
  const key = [book.title.trim(), book.author?.trim() || '', book.year].join('|');
  if (records[key]?.slug) continue;
  records[key] = { slug: detail.slug, rating: detail.rating, cover: detail.cover };
  added++;
}

const lines = [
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
  lines.push('  ' + JSON.stringify(key) + ': { ' + parts.join(', ') + ' },');
}
lines.push('};', '');

if (!dryRun) await fs.writeFile(recordsPath, lines.join('\n'), 'utf8');
console.log('Přidáno ' + added + ' ověřených záznamů z Databáze knih.');
if (dryRun) console.log('(jen náhled)');
