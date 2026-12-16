// Uloží posudky vizuální kontroly do .cbdb/covers/vision.json.
//
// Použití: node scripts/save-vision.mjs <soubor.json>
// Soubor obsahuje pole: [{ id, verdict, seenTitle, seenAuthor, note }]
//   verdict: "match" (obálka odpovídá knize) | "mismatch" | "unreadable"

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, '.cbdb', 'covers', 'vision.json');
const input = process.argv[2];
if (!input) throw new Error('Použití: node scripts/save-vision.mjs <soubor.json>');

const incoming = JSON.parse(await fs.readFile(path.resolve(input), 'utf8'));
if (!Array.isArray(incoming)) throw new Error('Čekám pole posudků.');

let current = {};
try { current = JSON.parse(await fs.readFile(target, 'utf8')); } catch {}

let added = 0;
for (const item of incoming) {
  if (!item?.id || !['match', 'mismatch', 'unreadable'].includes(item.verdict)) continue;
  current[item.id] = {
    verdict: item.verdict,
    seenTitle: item.seenTitle || '',
    seenAuthor: item.seenAuthor || '',
    note: item.note || '',
    checked: new Date().toISOString().slice(0, 10),
  };
  added++;
}

await fs.writeFile(target, JSON.stringify(current, null, 1), 'utf8');
const counts = Object.values(current).reduce((acc, item) => {
  acc[item.verdict] = (acc[item.verdict] || 0) + 1;
  return acc;
}, {});
console.log('Přidáno ' + added + ' posudků. Celkem: '
  + Object.entries(counts).map(([key, value]) => key + ' ' + value).join(', '));
