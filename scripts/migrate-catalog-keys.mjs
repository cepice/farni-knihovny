// Přenese klíče odvozených map po změně názvu nebo autora v katalogu.
// Porovná katalog před opravou (.dbk/catalog-before-fixes.json) s novým dist/catalog.json.
//
// Použití: node scripts/migrate-catalog-keys.mjs [--dry]

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dryRun = process.argv.includes('--dry');
const before = JSON.parse(await fs.readFile(path.join(root, '.dbk', 'catalog-before-fixes.json'), 'utf8'));
const after = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const keyOf = book => [book.title.trim(), book.author?.trim() || '', book.year].join('|');
const beforeById = new Map(before.books.map(book => [book.id, book]));

const migrations = [];
for (const book of after.books) {
  const old = beforeById.get(book.id);
  if (!old) continue;
  const oldKey = keyOf(old);
  const newKey = keyOf(book);
  if (oldKey !== newKey) migrations.push({ oldKey, newKey, id: book.id });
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

console.log('Přeneseno ' + migrations.length + ' klíčů v odvozených mapách.');
if (dryRun) console.log('(jen náhled)');
