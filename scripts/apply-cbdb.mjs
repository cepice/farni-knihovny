// Sestaví dist/cbdb.js z .cbdb/results.json a schválení.
//
// Vstupy:
//   .cbdb/results.json      – kandidáti z ČBDB (scripts/fetch-cbdb.mjs)
//   .cbdb/covers/vision.json – posudky vizuální kontroly { "<id>": { verdict, seenTitle, seenAuthor } }
//   .cbdb/approvals.json     – ruční schválení { approved: ["klíč", ...], rejected: ["klíč", ...] }
//
// Obálka se použije jen tam, kde ji schválil člověk, nebo kde ji potvrdila vizuální
// kontrola a platná ISBN si neodporují. Hodnocení se použije vždy,
// když ho ČBDB uvádí – u něj stačí shoda názvu a autora.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { normalizeIsbn } from '../dist/isbn.js';
import { matchesCatalogRecord } from '../dist/catalog-match.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = async file => {
  try { return JSON.parse(await fs.readFile(path.join(root, '.cbdb', file), 'utf8')); }
  catch { return null; }
};

const state = await read('results.json');
const vision = (await read(path.join('covers', 'vision.json'))) || {};
const approvals = (await read('approvals.json')) || { approved: [], rejected: [] };
const approved = new Set(approvals.approved || []);
const rejected = new Set(approvals.rejected || []);

if (!state) throw new Error('Chybí .cbdb/results.json – spusť nejdřív scripts/fetch-cbdb.mjs');

const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const byKey = new Map(catalog.books.map(book =>
  [[book.title.trim(), book.author?.trim() || '', book.year].join('|'), book]));
const cbdbPath = path.join(root, 'dist', 'cbdb.js');
const { cbdbBooks } = await import(pathToFileURL(cbdbPath).href);
const records = { ...cbdbBooks };
const entries = Object.entries(state.entries).filter(([, entry]) => entry && entry.id);
const stats = { approved: 0, vision: 0, rating: 0, skipped: 0 };

for (const [key, entry] of entries) {
  const previous = records[key];
  const book = byKey.get(key);
  if (rejected.has(key)) {
    if (String(previous?.id) === String(entry.id)) delete records[key];
    stats.skipped++;
    continue;
  }
  if (!book || !matchesCatalogRecord(book, entry)) { stats.skipped++; continue; }
  const seen = vision[entry.id];
  const humanYes = approved.has(key);
  const catalogIsbn = normalizeIsbn(book.isbn);
  const candidateIsbn = normalizeIsbn(entry.isbn);
  const differentIsbn = catalogIsbn && candidateIsbn && catalogIsbn !== candidateIsbn;
  const visionOk = !differentIsbn && seen?.verdict === 'match' && seen.seenTitle && matchesCatalogRecord(book, {
    ...entry,
    title: seen.seenTitle,
    author: seen.seenAuthor || entry.author,
  });
  // Rozdílná platná ISBN vyžadují ruční schválení obálky. Hodnocení patří dílu.
  const coverOk = humanYes || visionOk;
  const ratingOk = entry.rating > 0;
  if (previous && String(previous.id) !== String(entry.id) && !(coverOk && entry.sameYear && !previous.sameYear)) {
    stats.skipped++;
    continue;
  }
  const keepPrevious = String(previous?.id) === String(entry.id);
  if (humanYes) stats.approved++;
  else if (visionOk) stats.vision++;
  if (ratingOk) stats.rating++;
  records[key] = {
    id: entry.id,
    slug: entry.slug,
    url: entry.url,
    cover: coverOk && entry.cover ? entry.cover : (keepPrevious ? previous.cover : undefined),
    rating: ratingOk ? entry.rating : (keepPrevious ? previous.rating : undefined),
    year: entry.year || (keepPrevious ? previous.year : undefined),
    publisher: entry.publisher || (keepPrevious ? previous.publisher : undefined),
    sameYear: Boolean(entry.sameYear || (keepPrevious && previous.sameYear)),
  };
}

const rows = Object.entries(records);
const lines = [
  '// Záznamy z ČBDB (obálky, hodnocení, rok vydání). Generuje scripts/apply-cbdb.mjs.',
  'export const cbdbBooks = {',
];
for (const [key, entry] of rows.sort(([a], [b]) => a.localeCompare(b, 'cs'))) {
  const parts = [];
  for (const field of ['id', 'slug', 'url', 'cover', 'rating', 'year', 'publisher', 'sameYear']) {
    const value = entry[field];
    if (value == null || value === '') continue;
    parts.push(field + ': ' + (typeof value === 'string' ? JSON.stringify(value) : String(value)));
  }
  lines.push('  ' + JSON.stringify(key) + ': { ' + parts.join(', ') + ' },');
}
lines.push('};', '');

await fs.writeFile(cbdbPath, lines.join('\n'), 'utf8');
console.log('Zapsáno ' + rows.length + ' záznamů do dist/cbdb.js '
  + '(obálky: ' + rows.filter(([, e]) => e.cover).length
  + ', hodnocení: ' + rows.filter(([, e]) => e.rating != null).length + ').');
console.log('Schváleno ručně: ' + stats.approved + ', potvrzeno vizuálně: ' + stats.vision
  + ', vyřazeno: ' + stats.skipped + '.');
