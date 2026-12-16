// Ověří odkazy na e-knihy zdarma: otevře stránku nabídky a zkontroluje,
// že název (a když je známý, i autor) opravdu odpovídá knize v katalogu.
// Volá se na konci scripts/fetch-free-ebooks.mjs, jde spustit i samostatně:
//   node scripts/verify-free-ebooks.mjs

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const delayMs = 300;
const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

const plain = (value = '') => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const heading = title => title.split(/\s+:\s+/)[0];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const decodeEntities = text => text
  .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
  .replace(/&amp;/g, '&');

const clean = text => decodeEntities(text.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

function pageSignals(html) {
  const title = clean((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
  const h1 = clean((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || '');
  const authors = [...html.matchAll(/href="[^"]*\/(?:autori|autori\/[^"]*|autor\/[^"]*|authors?\/[^"]*)"[^>]*>([\s\S]{0,120}?)<\/a>/gi)]
    .map(match => clean(match[1]))
    .filter(name => name && name.length < 60);
  const ogTitle = clean((html.match(/property=["']og:title["'][^>]*content=["']([^"']*)["']/i) || [])[1] || '');
  return { title, h1, authors, ogTitle };
}

export function matchesBook(signals, book) {
  const wanted = plain(heading(book.title));
  const names = [signals.title, signals.h1, signals.ogTitle].map(plain).filter(Boolean);
  if (!wanted) return false;
  const titleOk = names.some(name => name.includes(wanted));
  if (!titleOk) return false;
  const surname = plain((book.author || '').split(/,|\s+a\s+/)[0]);
  if (!surname) return true;
  const authorText = plain(signals.authors.join(' '));
  return !authorText || authorText.includes(surname);
}

async function verifyLink(book, url) {
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': userAgent, 'Accept-Language': 'cs-CZ,cs;q=0.9' },
      redirect: 'follow',
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) return false;
    return matchesBook(pageSignals(await response.text()), book);
  } catch {
    return false;
  }
}

async function main() {
  const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
  const booksByKey = new Map(catalog.books.map(book =>
    [[book.title.trim(), book.author?.trim() || '', book.year].join('|'), book]));
  const moduleUrl = pathToFileURL(path.join(root, 'dist', 'free-ebooks.js')).href + '?v=' + Date.now();
  const { freeEbooks } = await import(moduleUrl);

  const verified = {};
  let checked = 0;
  let dropped = 0;
  for (const [key, items] of Object.entries(freeEbooks)) {
    const book = booksByKey.get(key);
    if (!book) { dropped += items.length; continue; }
    const keep = [];
    for (const item of items) {
      checked++;
      if (await verifyLink(book, item.url)) keep.push(item);
      else dropped++;
      await sleep(delayMs);
    }
    if (keep.length) verified[key] = keep;
  }

  const lines = [
    '// E-knihy zdarma: název|autor|rok -> odkazy na nabídky obchodů.',
    '// Generuje scripts/fetch-free-ebooks.mjs, needituj ručně.',
    'export const freeEbooks = {',
  ];
  for (const [key, items] of Object.entries(verified)) {
    lines.push('  ' + JSON.stringify(key) + ': [');
    for (const item of items) lines.push('    { site: ' + JSON.stringify(item.site) + ', url: ' + JSON.stringify(item.url) + ' },');
    lines.push('  ],');
  }
  lines.push('};', '');
  await fs.writeFile(path.join(root, 'dist', 'free-ebooks.js'), lines.join('\n'), 'utf8');
  console.log('Ověřeno ' + checked + ' odkazů, vyřazeno ' + dropped + ', zbylo ' + Object.keys(verified).length + ' knih.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
