// Přepíše primární zdroj: záznamy z Databáze knih mají přednost před ČBDB.
//
// Použití: node scripts/promote-dbk.mjs [--dry]

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hasReaderRating, needsCbdbFallback } from '../dist/catalog-match.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dryRun = process.argv.includes('--dry');
const stamp = '?v=' + Date.now();

const records = (await import(pathToFileURL(path.join(root, 'dist', 'book-records.js')).href + stamp)).verifiedBooks;
const cbdb = (await import(pathToFileURL(path.join(root, 'dist', 'cbdb.js')).href + stamp)).cbdbBooks || {};

const lines = [
  '// Záznamy z ČBDB (obálky, hodnocení, rok vydání). Generuje scripts/apply-cbdb.mjs.',
  'export const cbdbBooks = {',
];
let kept = 0;
let dropped = 0;
for (const key of Object.keys(cbdb).sort((a, b) => a.localeCompare(b, 'cs'))) {
  const entry = cbdb[key];
  if (!needsCbdbFallback(records[key], entry)) { dropped++; continue; }
  const parts = [];
  for (const field of ['id', 'slug', 'url', 'cover', 'rating', 'year', 'publisher', 'sameYear']) {
    const value = entry[field];
    if (value == null || value === '') continue;
    parts.push(field + ': ' + (typeof value === 'string' ? JSON.stringify(value) : String(value)));
  }
  lines.push('  ' + JSON.stringify(key) + ': { ' + parts.join(', ') + ' },');
  kept++;
}
lines.push('};', '');

if (!dryRun) await fs.writeFile(path.join(root, 'dist', 'cbdb.js'), lines.join('\n'), 'utf8');

let withDbk = 0;
let ratingFromCbdb = 0;
for (const [key, record] of Object.entries(records)) {
  if (!hasReaderRating(record) && hasReaderRating(cbdb[key])) ratingFromCbdb++;
  if (record.slug) withDbk++;
}

console.log('Záznamů z ČBDB ponecháno: ' + kept + ', vyřazeno (přebíjí Databáze knih): ' + dropped);
console.log('Knih se záznamem v Databázi knih: ' + withDbk);
console.log('Hodnocení doplněné z ČBDB: ' + ratingFromCbdb);
if (dryRun) console.log('(jen náhled, nic se nezapsalo)');
