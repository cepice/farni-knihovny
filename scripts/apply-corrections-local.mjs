// Aplikuje opravy z prace/opravy-google-tabulka.json do dist/catalog.json
// a zároveň přenesne klíče v odvozených mapách, aby se záznamy nepřilepily jiné knize.
//
// Použití: node scripts/apply-corrections-local.mjs [--dry]

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dryRun = process.argv.includes('--dry');
const corrections = JSON.parse(await fs.readFile(path.join(root, 'prace', 'opravy-google-tabulka.json'), 'utf8')).corrections;
const catalogPath = path.join(root, 'dist', 'catalog.json');
const catalog = JSON.parse(await fs.readFile(catalogPath, 'utf8'));
const byId = new Map(catalog.books.map(book => [book.id, book]));
const keyOf = book => [book.title.trim(), book.author?.trim() || '', book.year].join('|');

const migrations = [];
for (const correction of corrections) {
  const book = byId.get(correction.row);
  if (!book) continue;
  const oldKey = keyOf(book);
  if (book[correction.field] !== correction.oldValue) continue;
  book[correction.field] = correction.newValue;
  const newKey = keyOf(book);
  if (newKey !== oldKey) migrations.push({ oldKey, newKey, id: book.id });
}

const files = [
  ['dist/book-records.js', 'verifiedBooks'],
  ['dist/cbdb.js', 'cbdbBooks'],
  ['dist/covers.js', 'extraCovers'],
  ['dist/free-ebooks.js', 'freeEbooks'],
];

for (const [relative, exportName] of files) {
  const file = path.join(root, relative);
  const data = (await import(pathToFileURL(file).href + '?v=' + Date.now()))[exportName];
  for (const migration of migrations) {
    if (data[migration.oldKey] && !data[migration.newKey]) {
      data[migration.newKey] = data[migration.oldKey];
      delete data[migration.oldKey];
    }
  }
  const lines = ['// Vygenerováno; klíče odpovídají opravenému katalogu.', 'export const ' + exportName + ' = {'];
  for (const key of Object.keys(data).sort((a, b) => a.localeCompare(b, 'cs'))) {
    const value = data[key];
    if (Array.isArray(value)) {
      lines.push('  ' + JSON.stringify(key) + ': [');
      for (const item of value) lines.push('    ' + JSON.stringify(item) + ',');
      lines.push('  ],');
    } else {
      const parts = [];
      for (const [field, fieldValue] of Object.entries(value)) {
        if (fieldValue == null) continue;
        parts.push(field + ': ' + (typeof fieldValue === 'string' ? JSON.stringify(fieldValue) : String(fieldValue)));
      }
      lines.push('  ' + JSON.stringify(key) + ': { ' + parts.join(', ') + ' },');
    }
  }
  lines.push('};', '');
  if (!dryRun) await fs.writeFile(file, lines.join('\n'), 'utf8');
}

if (!dryRun) await fs.writeFile(catalogPath, JSON.stringify(catalog), 'utf8');
console.log('Aplikováno ' + corrections.length + ' oprav do katalogu, přeneseno ' + migrations.length + ' klíčů v odvozených mapách.');
if (dryRun) console.log('(jen náhled)');
