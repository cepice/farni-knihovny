// Rozdělí kandidáty z ČBDB na dávky pro vizuální kontrolu jiným modelem.
//
// Použití: node scripts/prepare-vision-batches.mjs [--size 12]
// Vstup:  .cbdb/results.json, .cbdb/covers/manifest.json
// Výstup: .cbdb/covers/batches/batch-01.json … (seznam obrázků a očekávaných údajů)

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const coverDir = path.join(root, '.cbdb', 'covers');
const batchDir = path.join(coverDir, 'batches');
const sizeArg = process.argv.indexOf('--size');
const size = sizeArg > -1 ? Number(process.argv[sizeArg + 1]) : 12;

let manifest;
try {
  manifest = JSON.parse(await fs.readFile(path.join(coverDir, 'manifest.json'), 'utf8'));
} catch {
  throw new Error('Chybí .cbdb/covers/manifest.json, spusť nejdřív scripts/download-cbdb-covers.mjs');
}

let vision = {};
try {
  vision = JSON.parse(await fs.readFile(path.join(coverDir, 'vision.json'), 'utf8'));
} catch {}

const pending = manifest.filter(item => !vision[item.id]);
await fs.mkdir(batchDir, { recursive: true });
for (const file of await fs.readdir(batchDir)) await fs.rm(path.join(batchDir, file), { force: true });

let count = 0;
for (let index = 0; index < pending.length; index += size) {
  const batch = pending.slice(index, index + size).map(item => ({
    id: item.id,
    image: path.join(root, '.cbdb', 'covers', item.id + '.jpg'),
    expectedTitle: item.title,
    expectedAuthor: item.author,
    expectedYear: item.year,
    cbdbTitle: item.cbdbTitle,
  }));
  const number = String(index / size + 1).padStart(2, '0');
  await fs.writeFile(path.join(batchDir, 'batch-' + number + '.json'), JSON.stringify(batch, null, 1), 'utf8');
  count++;
}

console.log('Připraveno ' + count + ' dávek po ' + size + ' obrázcích (' + pending.length + ' ke kontrole, '
  + Object.keys(vision).length + ' už hotových).');
