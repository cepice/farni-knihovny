// Aplikuje jen silné shody z relaxované kontroly, u kterých sedí i autor.
// Shody s jiným autorem zůstávají v přehledu pravděpodobných chyb a nepřidávají se.
//
// Použití: node scripts/apply-relaxed.mjs [--dry]

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dryRun = process.argv.includes('--dry');
const stamp = '?v=' + Date.now();
const recordsPath = path.join(root, 'dist', 'book-records.js');
const cbdbPath = path.join(root, 'dist', 'cbdb.js');

const state = JSON.parse(await fs.readFile(path.join(root, '.dbk', 'relaxed.json'), 'utf8'));
const records = (await import(pathToFileURL(recordsPath).href + stamp)).verifiedBooks;
const cbdb = (await import(pathToFileURL(cbdbPath).href + stamp)).cbdbBooks || {};

let dbkAdded = 0;
let cbdbAdded = 0;
let skipped = 0;

for (const [key, match] of Object.entries(state.matches)) {
  if (!match || !match.authorMatch) { if (match) skipped++; continue; }
  if (match.source === 'Databáze knih') {
    if (!records[key]?.slug) {
      records[key] = {
        slug: match.slug,
        rating: match.rating,
        cover: match.cover,
        otherEdition: match.sameYear ? undefined : true,
      };
      dbkAdded++;
    }
    if (cbdb[key]) delete cbdb[key];
  } else if (match.source === 'ČBDB' && !records[key]?.slug) {
    cbdb[key] = {
      id: match.id,
      slug: match.slug,
      url: match.url,
      cover: match.cover,
      rating: match.rating,
      sameYear: Boolean(match.sameYear),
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
console.log('Přidáno: Databáze knih ' + dbkAdded + ', ČBDB ' + cbdbAdded + '.');
console.log('Vynecháno shod s jiným autorem: ' + skipped + '.');
if (dryRun) console.log('(jen náhled)');
