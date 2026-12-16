// Hledá v ČBDB obálky a hodnocení pro knihy z katalogu.
//
// Použití:
//   node scripts/fetch-cbdb.mjs [--limit N] [--all] [--ids 1,2,3] [--dry]
//
// Bez --all bere jen knihy, kterým chybí obálka nebo hodnocení.
// Výsledky ukládá průběžně do .cbdb/results.json (lze přerušit a spustit znovu),
// na konci zapíše dist/cbdb.js.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hasReaderRating, matchesCatalogRecord } from '../dist/catalog-match.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stateDir = path.join(root, '.cbdb');
const statePath = path.join(stateDir, 'results.json');
const dryRun = process.argv.includes('--dry');
const allBooks = process.argv.includes('--all');
const limitArg = process.argv.indexOf('--limit');
const limit = limitArg > -1 ? Number(process.argv[limitArg + 1]) : Infinity;
const idsArg = process.argv.indexOf('--ids');
const onlyIds = idsArg > -1 ? new Set(String(process.argv[idsArg + 1] || '').split(',').map(Number).filter(Boolean)) : null;
const concurrency = 3;
const delayMs = 250;
const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const mainTitle = title => title.split(/\s+:\s+|\s+=\s+/)[0];

function decodeEntities(text = '') {
  return text
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, '&');
}

const clean = text => decodeEntities(String(text || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

async function get(url) {
  // Node undici i https na cbdb.cz padají na TLS (EPROTO), curl projde.
  const { execFile } = await import('node:child_process');
  return new Promise((resolve, reject) => {
    execFile(process.platform === 'win32' ? 'curl.exe' : 'curl', [
      '--fail', '--silent', '--show-error', '--location', '--compressed', '--max-time', '25',
      '-A', userAgent, '-H', 'Accept-Language: cs-CZ,cs;q=0.9', url,
    ], { maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' }, (error, stdout) => {
      if (error) reject(new Error('curl: ' + error.message));
      else if (!stdout || stdout.length < 500) reject(new Error('curl: prázdná odpověď ' + url));
      else resolve(stdout);
    });
  });
}

function parseSearch(html) {
  const found = new Map();
  const pattern = /href="kniha-(\d+)-([a-z0-9-]+)"[^>]*>([^<]{0,200})/g;
  for (const match of html.matchAll(pattern)) {
    const [, id, slug, label] = match;
    const entry = found.get(id) || {
      id,
      slug,
      url: 'https://www.cbdb.cz/kniha-' + id + '-' + slug,
      cover: 'https://www.cbdb.cz/img.php?id=' + id + '&type=book&size=preview',
      image: '',
      title: '',
      author: '',
      rating: undefined,
    };
    const text = clean(label || '');
    if (!entry.title && text.length > 1) entry.title = text;
    const window = html.slice(Math.max(0, match.index - 700), match.index + 700);
    if (!entry.image) entry.image = (window.match(/src="(\/books\/[^"]+)"/) || [])[1] || '';
    if (!entry.author) entry.author = clean((window.match(/href="autor-\d+-[^"]*"[^>]*>([^<]{2,80})</) || [])[1] || '');
    if (entry.rating == null) {
      const ratingText = (window.match(/class="book_item_rating[^"]*">(\d{1,3})%</) || [])[1];
      if (ratingText) entry.rating = Number(ratingText);
    }
    found.set(id, entry);
  }
  return [...found.values()].filter(entry => entry.title);
}

function parseDetail(html) {
  const title = clean((html.match(/<h1>([\s\S]{1,300}?)<\/h1>/) || [])[1] || '');
  const author = clean((html.match(/class="book_author"[^>]*>([^<]{2,90})</) || [])[1] || '');
  const publisherBlock = html.match(/<b>Nakladatelství \(rok\):<\/b>\s*<a[^>]*>([^<]*)<\/a>\s*-\s*(\d{4})/);
  const ratingBlock = html.match(/class="profile_rating_percent[^"]*">(\d{1,3})%</);
  const isbn = (html.match(/<b>ISBN:<\/b>\s*([0-9Xx-]{10,20})/) || [])[1] || '';
  return {
    title,
    author,
    publisher: clean(publisherBlock ? publisherBlock[1] : ''),
    year: publisherBlock ? publisherBlock[2] : '',
    rating: ratingBlock ? Number(ratingBlock[1]) : undefined,
    isbn: isbn.trim(),
  };
}

const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const recordsUrl = pathToFileURL(path.join(root, 'dist', 'book-records.js')).href + '?v=' + Date.now();
const { verifiedBooks } = await import(recordsUrl);
const cbdb = (await import(pathToFileURL(path.join(root, 'dist', 'cbdb.js')).href)).cbdbBooks;
const keyOf = book => [book.title.trim(), book.author?.trim() || '', book.year].join('|');

if (!dryRun) await fs.mkdir(stateDir, { recursive: true });
let state = { done: {}, entries: {} };
try {
  state = JSON.parse(await fs.readFile(statePath, 'utf8'));
} catch {}

const queue = catalog.books.filter(book => {
  if (onlyIds) return onlyIds.has(book.id);
  const key = keyOf(book);
  const checked = state.entries[key];
  if (state.done[key] && (checked === null || (checked?.id && matchesCatalogRecord(book, checked)))) return false;
  if (allBooks) return true;
  const record = verifiedBooks[key];
  const backup = cbdb[key];
  return (!record?.cover && !backup?.cover) || (!hasReaderRating(record) && !hasReaderRating(backup)) ||
    (!record?.slug && !backup?.url);
}).slice(0, limit === Infinity ? undefined : limit);

console.log('Ke zpracování: ' + queue.length + ' knih (celkem ' + catalog.books.length + ').');

let processed = 0;
for (let index = 0; index < queue.length; index += concurrency) {
  const batch = queue.slice(index, index + concurrency);
  await Promise.all(batch.map(async book => {
    const key = keyOf(book);
    const query = [mainTitle(book.title), (book.author || '').split(',')[0]].filter(Boolean).join(' ');
    try {
      const results = parseSearch(await get('https://www.cbdb.cz/hledat?text=' + encodeURIComponent(query)));
      // Datum vydání je až na detailu. Titul s autorem ověříme ještě jednou po načtení.
      const year = String(book.year ?? '').match(/\d{4}/)?.[0];
      const possible = results.filter(candidate => matchesCatalogRecord(book, { ...candidate, year }));
      let entry = null;
      if (possible.length === 1) {
        const candidate = possible[0];
        const detail = parseDetail(await get(candidate.url));
        const checked = { ...candidate, ...detail, title: detail.title || candidate.title, author: detail.author || candidate.author };
        if (matchesCatalogRecord(book, checked)) {
          entry = {
            ...checked,
            sameYear: Boolean(year && year === detail.year),
            checked: new Date().toISOString().slice(0, 10),
          };
        }
      }
      state.entries[key] = entry;
      state.done[key] = true;
    } catch (error) {
      state.entries[key] = { error: String(error && error.message || error) };
      delete state.done[key];
    }
    await sleep(delayMs);
  }));
  processed += batch.length;
  if (processed % 60 === 0 || index + concurrency >= queue.length) {
    if (!dryRun) await fs.writeFile(statePath, JSON.stringify(state, null, 1), 'utf8');
    const hits = Object.values(state.entries).filter(entry => entry && entry.id).length;
    console.log('  ' + processed + '/' + queue.length + ' hotovo, nalezeno ' + hits);
  }
}

const entries = Object.entries(state.entries).filter(([, entry]) => entry && entry.id);
const sameYear = entries.filter(([, entry]) => entry.sameYear).length;
const rated = entries.filter(([, entry]) => entry.rating > 0).length;
console.log('Nalezeno ' + entries.length + ' shod (' + sameYear + ' se stejným rokem, ' + rated + ' s hodnocením).');
console.log('Zápis do dist/cbdb.js obstará scripts/apply-cbdb.mjs (bere ohled na vizuální kontrolu a ruční schválení).');
