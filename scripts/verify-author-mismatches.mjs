// Ověří u shod s jiným autorem i nakladatelství, rok a ISBN na detailu zdroje.
// Pomáhá odlišit chybu v katalogu od jiného vydání nebo obecného zápisu autora.
//
// Použití: node scripts/verify-author-mismatches.mjs
// Výstup: .dbk/author-mismatch-details.json

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
const plain = value => String(value || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const publisherKey = value => plain(value).replace(/\b(edice|nakladatelstvi|vydavatelstvi)\b/g, '').replace(/\s+/g, ' ').trim();

const relaxed = JSON.parse(await fs.readFile(path.join(root, '.dbk', 'relaxed.json'), 'utf8'));
const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const byKey = new Map(catalog.books.map(book => [[book.title.trim(), book.author?.trim() || '', book.year].join('|'), book]));

function clean(text = '') {
  return String(text).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}

function parseDbk(html) {
  const block = html.match(/<div class=['"]lora lineHeightMid['"]>([\s\S]*?)<\/div>/);
  const area = block?.[1] || html;
  const publisherBlock = area.match(/<br\s*\/?>\s*(\d{4})\s*<span class=['"]pozn['"]>,<\/span>\s*<a[^>]*>([^<]*)<\/a>/);
  const isbn = (html.match(/["']isbn["']\s*:\s*["']([^"']+)["']/) || [])[1] || '';
  return { publisher: clean(publisherBlock?.[2] || ''), year: publisherBlock?.[1] || '', isbn: isbn.trim() };
}

function parseCbdb(html) {
  const publisherBlock = html.match(/<b>Nakladatelství \(rok\):<\/b>\s*<a[^>]*>([^<]*)<\/a>\s*-\s*(\d{4})/);
  const isbn = (html.match(/<b>ISBN:<\/b>\s*([0-9Xx-]{10,20})/) || [])[1] || '';
  return { publisher: clean(publisherBlock?.[1] || ''), year: publisherBlock?.[2] || '', isbn: isbn.trim() };
}

const results = {};
let index = 0;
for (const [key, match] of Object.entries(relaxed.matches)) {
  if (!match || match.authorMatch) continue;
  const book = byKey.get(key);
  try {
    const response = await fetch(match.url, { headers: { 'User-Agent': userAgent }, signal: AbortSignal.timeout(25000) });
    const html = await response.text();
    const detail = match.source === 'Databáze knih' ? parseDbk(html) : parseCbdb(html);
    results[key] = {
      ...match,
      catalog: { title: book.title, author: book.author, year: book.year, publisher: book.publisher, city: book.city, id: book.id },
      detail,
      publisherMatch: Boolean(detail.publisher && book.publisher && publisherKey(detail.publisher) === publisherKey(book.publisher)),
      yearMatch: Boolean(detail.year && String(book.year).match(/\d{4}/)?.[0] === detail.year),
    };
  } catch (error) {
    results[key] = { ...match, error: String(error.message) };
  }
  index++;
  if (index % 10 === 0) console.log('  ' + index + ' ověřeno');
  await new Promise(resolve => setTimeout(resolve, 300));
}

await fs.writeFile(path.join(root, '.dbk', 'author-mismatch-details.json'), JSON.stringify(results, null, 1), 'utf8');
const strong = Object.values(results).filter(item => item.publisherMatch && item.yearMatch);
console.log('Ověřeno ' + Object.keys(results).length + ', shoda nakladatele i roku u ' + strong.length + '.');
