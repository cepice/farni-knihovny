// Zkopíruje kód farní knihovny do veřejného šablonového repozitáře.
// Data, konfigurace a šablonové soubory zůstávají v cíli nedotčené.
//
// Použití: node scripts/sync-template.mjs <cesta-k-šabloně>

import { readFile, readdir, writeFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] ? path.resolve(process.argv[2]) : '';

if (!target) {
  console.error('Chybí cesta k repozitáři šablony. Například: node scripts/sync-template.mjs ../farni-knihovny');
  process.exit(1);
}

// Adresáře, které se přenášejí celé (kromě výjimek níže).
const folders = ['src', 'wordpress', 'scripts', 'dist', 'pujcovani'];

// Soubory a složky, které do šablony nepatří, mají vlastní obsah nebo jde o data.
const skip = new Set([
  'dist/config.js',
  'dist/catalog.json',
  'dist/book-records.js',
  'dist/cbdb.js',
  'dist/external-books.js',
  'dist/covers.js',
  'dist/free-ebooks.js',
  'dist/pujcovani/qr-zapujcka.png',
  'dist/pujcovani/qr-zapujcka.svg',
  'scripts/verified-links.json',
].map(file => file.split('/').join(path.sep)));

// Soubory mimo hlavní složky, které se mají přenést.
const extra = [path.join('docs', 'embed.md'), path.join('.github', 'workflows', 'deploy.yml')];

// Soubory, které už v šabloně být nemají.
const obsolete = ['dist/vraceni/vraceni.js'];

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function shouldSkip(relative) {
  if (skip.has(relative)) return true;
  if (relative.split(path.sep).includes('node_modules')) return true;
  if (relative.endsWith('.lock') || relative.endsWith('.tmp')) return true;
  return false;
}

async function copyFile(relative) {
  const from = path.join(source, relative);
  const to = path.join(target, relative);
  let current;
  try {
    current = await readFile(to);
  } catch {
    current = null;
  }
  const next = await readFile(from);
  if (current && Buffer.compare(current, next) === 0) return false;
  await mkdir(path.dirname(to), { recursive: true });
  await writeFile(to, next);
  return true;
}

const files = new Set(extra);
for (const folder of folders) {
  for (const full of await walk(path.join(source, folder))) {
    const relative = path.relative(source, full);
    if (!shouldSkip(relative)) files.add(relative);
  }
}

const changed = [];
for (const relative of [...files].sort()) {
  if (await copyFile(relative)) changed.push(relative);
}

for (const relative of obsolete) {
  await rm(path.join(target, relative), { force: true });
}

if (changed.length) {
  console.log('Změněné soubory v šabloně:');
  for (const file of changed) console.log('  ' + file);
} else {
  console.log('Šablona je už aktuální.');
}
