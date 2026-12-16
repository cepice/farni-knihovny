// Sloučí posudky vizuální kontroly z dávek do .cbdb/covers/vision.json.
//
// Použití: node scripts/merge-vision.mjs
// Bere .cbdb/covers/vision-batch-*.json (výstup kontrolních agentů) a připíše je
// do vision.json. Dávky se čtou jednotlivě, takže je agenti mohou psát paralelně.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const coverDir = path.join(root, '.cbdb', 'covers');
const target = path.join(coverDir, 'vision.json');

let current = {};
try { current = JSON.parse(await fs.readFile(target, 'utf8')); } catch {}

const files = (await fs.readdir(coverDir)).filter(name => /^vision-batch-.*\.json$/.test(name)).sort();
let added = 0;
let invalid = 0;

for (const file of files) {
  let items;
  try { items = JSON.parse(await fs.readFile(path.join(coverDir, file), 'utf8')); }
  catch { invalid++; continue; }
  if (!Array.isArray(items)) { invalid++; continue; }
  for (const item of items) {
    if (!item?.id || !['match', 'mismatch', 'unreadable'].includes(item.verdict)) { invalid++; continue; }
    current[item.id] = {
      verdict: item.verdict,
      seenTitle: String(item.seenTitle || '').slice(0, 200),
      seenAuthor: String(item.seenAuthor || '').slice(0, 120),
      note: String(item.note || '').slice(0, 300),
      checked: new Date().toISOString().slice(0, 10),
    };
    added++;
  }
}

await fs.writeFile(target, JSON.stringify(current, null, 1), 'utf8');

const counts = Object.values(current).reduce((acc, item) => {
  acc[item.verdict] = (acc[item.verdict] || 0) + 1;
  return acc;
}, {});
console.log('Dávek: ' + files.length + ', přidáno posudků: ' + added + ', neplatných: ' + invalid);
console.log('Celkem: ' + Object.entries(counts).map(([key, value]) => key + ' ' + value).join(', '));
