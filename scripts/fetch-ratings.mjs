// Doplní hodnocení z Databáze knih k ověřeným záznamům v dist/book-records.js.
// Pro každý záznam se podívá na stránku knihy a přečte hodnocení a počet hlasů.
//
// Použití: node scripts/fetch-ratings.mjs [--dry]

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const recordsPath = path.join(root, 'dist', 'book-records.js');
const dryRun = process.argv.includes('--dry');
const concurrency = 4;
const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function readPage(slug) {
  const url = 'https://www.databazeknih.cz/prehled-knihy/' + slug;
  const response = await fetch(url, {
    headers: { 'User-Agent': userAgent, 'Accept-Language': 'cs-CZ,cs;q=0.9' },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) return {};
  return parseRatings(await response.text());
}

export function parseRatings(html) {
  const value = html.match(/class=['"]ratValue['"]>(\d{1,3})\s*<em>/);
  if (!value) return {};
  const votes = html.match(/<i>\s*([\d\s\u00a0]+)\s*(?:hodnocen[íi]|čtenář\w*|hlas\w*)/i);
  return {
    rating: Number(value[1]),
    votes: votes ? Number(votes[1].replace(/[\s\u00a0]/g, '')) : undefined,
  };
}

const moduleUrl = pathToFileURL(recordsPath).href + '?v=' + Date.now();
const { verifiedBooks } = await import(moduleUrl);

const entries = Object.entries(verifiedBooks);
const updated = {};
let found = 0;
let missing = 0;
let done = 0;

for (let index = 0; index < entries.length; index += concurrency) {
  const batch = entries.slice(index, index + concurrency);
  const results = await Promise.all(batch.map(async ([key, record]) => {
    if (!record.slug) return [key, record, {}];
    try {
      return [key, record, await readPage(record.slug)];
    } catch {
      return [key, record, {}];
    }
  }));
  for (const [key, record, ratings] of results) {
    if (ratings.rating != null) found++;
    else missing++;
    updated[key] = { ...record, ...ratings };
  }
  done += batch.length;
  if (done % 40 === 0) console.log('  ' + done + '/' + entries.length + ' hotovo, hodnocení u ' + found);
  await sleep(220);
}

const lines = [
  '// Verified records and cover images. Keys use title, author and year.',
  'export const verifiedBooks = {',
];
for (const key of Object.keys(updated).sort((a, b) => a.localeCompare(b, 'cs'))) {
  const record = updated[key];
  const parts = [];
  for (const field of ['slug', 'rating', 'votes', 'cover', 'coverPage', 'otherEdition']) {
    const value = record[field];
    if (value == null) continue;
    parts.push(field + ': ' + (typeof value === 'string' ? JSON.stringify(value) : String(value)));
  }
  lines.push('  ' + JSON.stringify(key) + ': { ' + parts.join(', ') + ' },');
}
lines.push('};', '');

console.log('Hodnocení nalezeno u ' + found + ' z ' + entries.length + ' záznamů, bez hodnocení ' + missing + '.');
if (dryRun) {
  console.log(lines.slice(2, 8).join('\n'));
} else {
  await fs.writeFile(recordsPath, lines.join('\n'), 'utf8');
  console.log('Zapsáno do dist/book-records.js');
}
