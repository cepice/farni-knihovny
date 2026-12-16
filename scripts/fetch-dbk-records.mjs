// Dohledá v Databázi knih záznamy pro knihy, které v dist/book-records.js chybí.
// Databáze knih je primární zdroj: slug, obálka, hodnocení i počet hlasů.
//
// Použití:
//   node scripts/fetch-dbk-records.mjs [--limit N] [--dry] [--refresh]
//
// --refresh  prohledá i knihy, které už záznam mají (doplní chybějící obálku/hodnocení)
// Stav se ukládá do .dbk/results.json, běh lze přerušit a znovu spustit.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { matchesCatalogRecord } from '../dist/catalog-match.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stateDir = path.join(root, '.dbk');
const statePath = path.join(stateDir, 'results.json');
const recordsPath = path.join(root, 'dist', 'book-records.js');

const dryRun = process.argv.includes('--dry');
const refresh = process.argv.includes('--refresh');
const limitArg = process.argv.indexOf('--limit');
const limit = limitArg > -1 ? Number(process.argv[limitArg + 1]) : Infinity;
const concurrency = 3;
const delayMs = 300;
const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

const mainTitle = title => String(title || '').split(/\s+:\s+|\s+=\s+/)[0];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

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
  const response = await fetch(url, {
    headers: { 'User-Agent': userAgent, 'Accept-Language': 'cs-CZ,cs;q=0.9' },
    redirect: 'follow',
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) throw new Error('HTTP ' + response.status + ' ' + url);
  return response.text();
}

// Výsledek hledání: každá kniha je jeden blok oddělený <hr />.
function parseSearch(html) {
  const found = [];
  const seen = new Set();
  for (const block of html.split('<hr />')) {
    const link = block.match(/<a\b(?=[^>]*\btype=['"]book['"])[^>]*\bhref=['"]\/prehled-knihy\/([a-z0-9-]+-\d+)['"][^>]*>([\s\S]*?)<\/a>/i);
    if (!link) continue;
    const [, slug, label] = link;
    if (seen.has(slug)) continue;
    const title = clean(label);
    if (!title) continue;
    const meta = clean((block.slice(link.index + link[0].length).match(/<span class=['"]pozn['"]>([\s\S]*?)<\/span>/) || [])[1] || '');
    const number = slug.split('-').at(-1);
    const cover = [...block.matchAll(/<img src="(https:\/\/www\.databazeknih\.cz\/img\/books\/[^"]+)"/g)]
      .map(match => match[1]).find(url => url.includes('/' + number + '/')) || '';
    const year = (meta.match(/\b(\d{4})\b/) || [])[1] || '';
    const author = meta.replace(/\b\d{4}\b/, '').replace(/^[\s,]+|[\s,]+$/g, '').trim();
    const ratingText = (block.match(/title='(\d{1,3})%'/) || [])[1];
    seen.add(slug);
    found.push({ slug, title, author, year, cover, rating: ratingText ? Number(ratingText) : undefined });
  }
  return found;
}

function parseDetail(html) {
  const value = html.match(/class=['"]ratValue['"]>(\d{1,3})\s*<em>/);
  const votes = html.match(/<i>\s*([\d\s\u00a0]+)\s*(?:hodnocen[íi]|čtenář\w*|hlas\w*)/i);
  return {
    rating: value ? Number(value[1]) : undefined,
    votes: votes ? Number(votes[1].replace(/[\s\u00a0]/g, '')) : undefined,
  };
}

const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const keyOf = book => [book.title.trim(), book.author?.trim() || '', book.year].join('|');
const catalogByKey = new Map(catalog.books.map(book => [keyOf(book), book]));

if (!dryRun) await fs.mkdir(stateDir, { recursive: true });
let state = { done: {}, entries: {} };
try { state = JSON.parse(await fs.readFile(statePath, 'utf8')); } catch {}

const { verifiedBooks } = await import(pathToFileURL(recordsPath).href + '?v=' + Date.now());

const queue = catalog.books.filter(book => {
  const key = keyOf(book);
  const checked = state.entries[key];
  if (!refresh && state.done[key] && (checked === null || (checked?.slug && matchesCatalogRecord(book, checked)))) return false;
  const record = verifiedBooks[key];
  if (!record) return true;
  if (!refresh) return false;
  return !record.cover || record.rating == null;
}).slice(0, limit === Infinity ? undefined : limit);

console.log('Ke zpracování: ' + queue.length + ' knih (celkem ' + catalog.books.length + ').');

let processed = 0;
for (let index = 0; index < queue.length; index += concurrency) {
  const batch = queue.slice(index, index + concurrency);
  await Promise.all(batch.map(async book => {
    const key = keyOf(book);
    const surname = (book.author || '').split(/,|\s+a\s+/)[0].split(' ').pop() || '';
    const query = [mainTitle(book.title), surname].filter(Boolean).join(' ');
    try {
      const results = parseSearch(await get('https://www.databazeknih.cz/search?q=' + encodeURIComponent(query)));
      const year = String(book.year ?? '').match(/\d{4}/)?.[0];
      const bookedSlug = verifiedBooks[key]?.slug;
      const matching = results.filter(candidate => (!bookedSlug || candidate.slug === bookedSlug) &&
        matchesCatalogRecord(book, candidate));
      const sameYear = matching.filter(candidate => candidate.year === year);
      const candidates = sameYear.length ? sameYear : matching;
      const best = candidates.length === 1 ? candidates[0] : null;
      if (best) {
        const detail = parseDetail(await get('https://www.databazeknih.cz/prehled-knihy/' + best.slug));
        state.entries[key] = {
          slug: best.slug,
          title: best.title,
          author: best.author,
          year: best.year,
          cover: best.cover,
          rating: detail.rating ?? best.rating,
          votes: detail.votes,
          sameYear: best.year === String(book.year || '').match(/\d{4}/)?.[0],
          checked: new Date().toISOString().slice(0, 10),
        };
      } else {
        state.entries[key] = null;
      }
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
    const hits = Object.values(state.entries).filter(entry => entry && entry.slug).length;
    console.log('  ' + processed + '/' + queue.length + ' hotovo, nalezeno ' + hits);
  }
}

const found = Object.entries(state.entries).filter(([key, entry]) =>
  entry?.slug && catalogByKey.has(key) && matchesCatalogRecord(catalogByKey.get(key), entry));
console.log('Nalezeno v Databázi knih: ' + found.length + '.');

if (dryRun) {
  for (const [key, entry] of found.slice(0, 15)) {
    console.log('  ' + key.slice(0, 60) + ' -> ' + entry.slug + ' | ' + entry.year + ' | ' + (entry.rating ?? '?') + ' %');
  }
  process.exit(0);
}

// Sloučí nové záznamy do book-records.js (existující mají přednost).
const merged = { ...verifiedBooks };
let added = 0;
for (const [key, entry] of found) {
  const existing = merged[key];
  if (existing?.slug && existing.slug !== entry.slug) continue;
  merged[key] = {
    ...existing,
    slug: entry.slug,
    rating: entry.rating ?? existing?.rating,
    votes: entry.votes ?? existing?.votes,
    cover: existing?.cover || entry.cover,
    otherEdition: existing?.cover ? existing.otherEdition : Boolean(entry.cover && !entry.sameYear) || undefined,
  };
  added++;
}

const lines = [
  '// Verified records and cover images. Keys use title, author and year.',
  'export const verifiedBooks = {',
];
for (const key of Object.keys(merged).sort((a, b) => a.localeCompare(b, 'cs'))) {
  const record = merged[key];
  const parts = [];
  for (const field of ['slug', 'rating', 'votes', 'cover', 'coverPage', 'otherEdition']) {
    const value = record[field];
    if (value == null) continue;
    parts.push(field + ': ' + (typeof value === 'string' ? JSON.stringify(value) : String(value)));
  }
  lines.push('  ' + JSON.stringify(key) + ': { ' + parts.join(', ') + ' },');
}
lines.push('};', '');

await fs.writeFile(recordsPath, lines.join('\n'), 'utf8');
console.log('Přidáno ' + added + ' záznamů do dist/book-records.js (celkem ' + Object.keys(merged).length + ').');
