// Ručně ověřené odkazy, které automatické hledání nenajde kvůli odlišnému
// tvaru názvu v databázi (např. čárka versus dvojtečka v podtitulu).
//
// Použití: node scripts/add-manual-links.mjs

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const byId = new Map(catalog.books.map(book => [book.id, book]));
const records = (await import(pathToFileURL(path.join(root, 'dist', 'book-records.js')).href + '?v=' + Date.now())).verifiedBooks;

// id knihy, název v Databázi knih, autoři v Databázi knih, slug, hodnocení
const manual = [
  { id: 295, slug: 'bila-kniha-cirkve-s-cernou-kapitolou-74369', rating: 100 },
  { id: 1531, slug: 'izajas-i-s-nami-je-buh-422850', rating: undefined },
];

for (const item of manual) {
  const book = byId.get(item.id);
  if (!book) continue;
  const key = [book.title.trim(), book.author?.trim() || '', book.year].join('|');
  const previous = records[key] || {};
  records[key] = { ...previous, slug: item.slug, rating: item.rating ?? previous.rating };
  console.log('Přidán odkaz pro knihu ' + item.id + ': ' + book.title);
}

const lines = [
  '// Verified records and cover images. Keys use title, author and year.',
  'export const verifiedBooks = {',
];
for (const key of Object.keys(records).sort((a, b) => a.localeCompare(b, 'cs'))) {
  const parts = [];
  for (const field of ['slug', 'rating', 'votes', 'cover', 'coverPage', 'otherEdition']) {
    const value = records[key][field];
    if (value == null) continue;
    parts.push(field + ': ' + (typeof value === 'string' ? JSON.stringify(value) : String(value)));
  }
  lines.push('  ' + JSON.stringify(key) + ': { ' + parts.join(', ') + ' },');
}
lines.push('};', '');
await fs.writeFile(path.join(root, 'dist', 'book-records.js'), lines.join('\n'), 'utf8');
