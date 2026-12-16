// Sestaví dist/external-books.js z ověřených výsledků Google Books/Goodreads
// a z ručně ověřených odkazů v scripts/verified-links.json.
//
// Použití: node scripts/apply-external-records.mjs [--dry]

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { matchesCatalogRecord } from '../dist/catalog-match.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dryRun = process.argv.includes('--dry');
const state = JSON.parse(await fs.readFile(path.join(root, '.external', 'results.json'), 'utf8'));
const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const byKey = new Map(catalog.books.map(book =>
  [[book.title.trim(), book.author?.trim() || '', book.year].join('|'), book]));
const byId = new Map(catalog.books.map(book => [book.id, book]));

const records = (await import(pathToFileURL(path.join(root, 'dist', 'book-records.js')).href + '?v=' + Date.now())).verifiedBooks;
const cbdb = (await import(pathToFileURL(path.join(root, 'dist', 'cbdb.js')).href + '?v=' + Date.now())).cbdbBooks || {};

const rows = [];
for (const [key, entry] of Object.entries(state.entries)) {
  if (!entry?.url) continue;
  const book = byKey.get(key);
  if (!book || !matchesCatalogRecord(book, entry)) continue;
  if (records[key]?.slug || cbdb[key]?.url) continue;
  rows.push([key, {
    source: entry.source,
    url: entry.url,
    cover: entry.cover || '',
    year: entry.year || '',
    sameYear: Boolean(entry.sameYear),
  }]);
}

const manualPath = path.join(root, 'scripts', 'verified-links.json');
let manual = [];
try { manual = JSON.parse(await fs.readFile(manualPath, 'utf8')); } catch {}
const seen = new Set(rows.map(([key]) => key));
for (const item of manual) {
  const book = byId.get(item.id);
  if (!book) continue;
  const key = [book.title.trim(), book.author?.trim() || '', book.year].join('|');
  if (seen.has(key) || !/^https:\/\//.test(item.url || '')) continue;
  seen.add(key);
  const entry = { source: item.source, url: item.url };
  if (item.cover) entry.cover = item.cover;
  if (item.year) entry.year = item.year;
  if (item.sameYear != null) entry.sameYear = Boolean(item.sameYear);
  if (item.note) entry.note = item.note;
  rows.push([key, entry]);
}

const lines = [
  '// Ověřené externí záznamy. Generuje scripts/apply-external-records.mjs.',
  'export const externalBooks = {',
];
for (const [key, entry] of rows.sort(([a], [b]) => a.localeCompare(b, 'cs'))) {
  const parts = [];
  for (const field of ['source', 'url', 'cover', 'year', 'sameYear', 'note']) {
    const value = entry[field];
    if (value == null || value === '') continue;
    parts.push(field + ': ' + (typeof value === 'string' ? JSON.stringify(value) : String(value)));
  }
  lines.push('  ' + JSON.stringify(key) + ': { ' + parts.join(', ') + ' },');
}
lines.push('};', '');

if (!dryRun) await fs.writeFile(path.join(root, 'dist', 'external-books.js'), lines.join('\n'), 'utf8');
const bySource = rows.reduce((acc, [, entry]) => { acc[entry.source] = (acc[entry.source] || 0) + 1; return acc; }, {});
console.log('Připraveno ' + rows.length + ' externích odkazů: ' + Object.entries(bySource).map(([name, count]) => name + ' ' + count).join(', '));
if (dryRun) console.log('(jen náhled)');
