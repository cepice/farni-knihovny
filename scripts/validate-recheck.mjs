// Znovu prověří cache vyhledávání včetně názvu, autora a čísla dílu.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchesCatalogRecord } from '../dist/catalog-match.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const statePath = path.join(root, '.dbk', 'recheck.json');
const reportPath = path.join(root, 'prace', 'navrhy-databaze-knih.json');
const state = JSON.parse(await fs.readFile(statePath, 'utf8'));
const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const byKey = new Map(catalog.books.map(book => [[book.title.trim(), book.author?.trim() || '', book.year].join('|'), book]));

let kept = 0;
let rejected = 0;
let replaced = 0;
for (const [key, match] of Object.entries(state.matches)) {
  if (!match) continue;
  const book = byKey.get(key);
  if (book && matchesCatalogRecord(book, match)) {
    kept++;
    continue;
  }
  const alternatives = (match.alternatives || []).filter(item => book && matchesCatalogRecord(book, item.candidate));
  if (alternatives.length === 1) {
    const { candidate, sameYear, points } = alternatives[0];
    state.matches[key] = { ...candidate, sameYear: Boolean(sameYear), points };
    replaced++;
  } else {
    state.matches[key] = null;
    rejected++;
  }
}

await fs.writeFile(statePath, JSON.stringify(state, null, 1), 'utf8');
const suggestions = Object.entries(state.matches).filter(([key, match]) => byKey.has(key) && !match).map(([key]) => {
  const [title, author, year] = key.split('|');
  return { key, title, author, year, addUrl: 'https://www.databazeknih.cz/user/add-book' };
});
await fs.mkdir(path.dirname(reportPath), { recursive: true });
await fs.writeFile(reportPath, JSON.stringify(suggestions, null, 1), 'utf8');
console.log('Ponecháno ' + kept + ', vyřazeno ' + rejected + ', nahrazeno alternativou ' + replaced + '.');
console.log('Zbývá ' + suggestions.length + ' návrhů k doplnění Databáze knih.');
