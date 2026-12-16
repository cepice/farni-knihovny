// Ověří obálky z ČBDB offline: porovná text přečtený Windows OCR s katalogem.
//
// Použití: node scripts/verify-covers-ocr.mjs [--dry]
// Vstup:  .cbdb/covers/manifest.json, .cbdb/covers/ocr.json
// Výstup: .cbdb/covers/vision.json (posudky se zdrojem "ocr", existující se nepřepisují)

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const coverDir = path.join(root, '.cbdb', 'covers');
const dryRun = process.argv.includes('--dry');

const plain = (value = '') => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim();

const words = text => plain(text).split(' ').filter(word => word.length > 2);

const manifest = JSON.parse(await fs.readFile(path.join(coverDir, 'manifest.json'), 'utf8'));
const ocr = JSON.parse(await fs.readFile(path.join(coverDir, 'ocr.json'), 'utf8'));
let vision = {};
try { vision = JSON.parse(await fs.readFile(path.join(coverDir, 'vision.json'), 'utf8')); } catch {}

const mainTitle = title => String(title || '').split(/\s+:\s+|\s+=\s+/)[0];

const verdicts = {};
for (const item of manifest) {
  const text = plain(ocr[item.id] || '');
  if (!text) { verdicts[item.id] = { verdict: 'unreadable', titleHit: 0, authorHit: false }; continue; }
  const titleWords = words(mainTitle(item.title));
  const hits = titleWords.filter(word => text.includes(word)).length;
  const titleHit = titleWords.length ? hits / titleWords.length : 0;
  const surname = plain((item.author || '').split(/,|\s+a\s+/)[0].split(' ').pop() || '');
  const authorHit = surname.length > 2 && text.includes(surname);
  // OCR je hlučné, takže smí jen POTVRDIT. Nikdy samo nevyhazuje obálku:
  // negativní výsledek znamená "nerozhodnuto" a jde na ruční kontrolu.
  const verdict = titleHit >= 0.75 && authorHit ? 'match' : 'unclear';
  verdicts[item.id] = { verdict, titleHit: Math.round(titleHit * 100) / 100, authorHit };
}

const counts = Object.values(verdicts).reduce((acc, item) => {
  acc[item.verdict] = (acc[item.verdict] || 0) + 1;
  return acc;
}, {});
console.log('OCR posudky: ' + Object.entries(counts).map(([key, value]) => key + ' ' + value).join(', '));

// Zpětná kontrola proti posudkům vizuálního modelu.
let agree = 0;
let disagree = 0;
for (const [id, seen] of Object.entries(vision)) {
  const mine = verdicts[id];
  if (!mine || mine.verdict === 'unclear' || mine.verdict === 'unreadable') continue;
  if (seen.verdict === mine.verdict) agree++;
  else {
    disagree++;
    if (disagree <= 8) console.log('  rozpor ' + id + ': model ' + seen.verdict + ', OCR ' + mine.verdict
      + ' | obálka: ' + (seen.seenTitle || '?') + ' | OCR: ' + String(ocr[id] || '').slice(0, 70));
  }
}
console.log('Shoda s vizuálním modelem: ' + agree + ' shod, ' + disagree + ' rozporů.');

if (dryRun) process.exit(0);

let added = 0;
for (const [id, mine] of Object.entries(verdicts)) {
  if (vision[id]) continue;
  if (mine.verdict !== 'match') continue;
  const item = manifest.find(entry => entry.id === id);
  vision[id] = {
    verdict: mine.verdict,
    seenTitle: String(ocr[id] || '').slice(0, 160),
    seenAuthor: mine.authorHit ? String(item?.author || '') : '',
    note: 'Windows OCR: název ' + Math.round(mine.titleHit * 100) + ' %, autor ' + (mine.authorHit ? 'nalezen' : 'nenalezen'),
    source: 'ocr',
    checked: new Date().toISOString().slice(0, 10),
  };
  added++;
}
await fs.writeFile(path.join(coverDir, 'vision.json'), JSON.stringify(vision, null, 1), 'utf8');
console.log('Přidáno ' + added + ' OCR posudků do vision.json.');
