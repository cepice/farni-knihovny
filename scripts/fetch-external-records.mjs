// Dohledá přímé záznamy v Google Books a Goodreads pro knihy, které nemají
// ověřený odkaz do Databáze knih ani ČBDB.
//
// Použití:
//   node scripts/fetch-external-records.mjs [--limit N] [--source google|goodreads] [--dry]
//
// Výsledky se průběžně ukládají do .external/results.json. Google Books má
// přednost; Goodreads se použije jen jako záloha.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { matchesCatalogRecord } from '../dist/catalog-match.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stateDir = path.join(root, '.external');
const statePath = path.join(stateDir, 'results.json');
const dryRun = process.argv.includes('--dry');
const limitArg = process.argv.indexOf('--limit');
const limit = limitArg > -1 ? Number(process.argv[limitArg + 1]) : Infinity;
const sourceArg = process.argv.indexOf('--source');
const onlySource = sourceArg > -1 ? process.argv[sourceArg + 1] : null;
const concurrency = 2;
const delayMs = 350;
const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const mainTitle = title => String(title || '').split(/\s+:\s+|\s+=\s+/)[0];
const surname = author => String(author || '').split(',')[0]?.trim().split(/\s+/).pop() || '';
const keyOf = book => [book.title.trim(), book.author?.trim() || '', book.year].join('|');

function decodeEntities(text = '') {
  return String(text || '')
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
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const text = await response.text();
  if (!text || text.length < 300) throw new Error('prázdná odpověď');
  return text;
}

function queryVariants(book) {
  const title = mainTitle(book.title);
  const who = surname(book.author);
  const values = [
    [title, who].filter(Boolean).join(' '),
    [title.split(/\s+/).slice(0, 5).join(' '), who].filter(Boolean).join(' '),
    title,
  ];
  return [...new Set(values.map(value => value.trim()).filter(Boolean))];
}

async function searchGoogle(book) {
  const title = mainTitle(book.title);
  const who = surname(book.author);
  const q = 'intitle:"' + title.replace(/"/g, '') + '"' + (who ? ' inauthor:' + who : '');
  const xml = await get('https://books.google.com/books/feeds/volumes?q=' + encodeURIComponent(q) + '&max-results=10');
  const results = [];
  for (const match of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const block = match[1];
    const id = (block.match(/<id>[^<]*\/volumes\/([^<]+)<\/id>/) || [])[1] || '';
    const foundTitle = clean((block.match(/<dc:title>([^<]*)<\/dc:title>/) || [])[1] || '');
    if (!id || !foundTitle) continue;
    const creators = [...block.matchAll(/<dc:creator>([^<]*)<\/dc:creator>/g)].map(item => clean(item[1]));
    const published = clean((block.match(/<dc:date>([^<]*)<\/dc:date>/) || [])[1] || '').slice(0, 4);
    const thumbnail = clean((block.match(/<link[^>]+rel=['"]http:\/\/schemas\.google\.com\/g\/2008#thumbnail['"][^>]+href=['"]([^'"]+)['"]/i) || [])[1] || '');
    const cover = thumbnail ? thumbnail.replace(/^http:/, 'https:').replace(/&edge=curl&source=gbs_gdata/, '&edge=curl&source=gbs_gdata') : '';
    results.push({
      source: 'Google Books',
      id,
      title: foundTitle,
      author: creators.join(', '),
      year: published,
      url: 'https://books.google.com/books?id=' + encodeURIComponent(id),
      cover,
    });
  }
  return results;
}

async function searchGoodreads(book) {
  const query = [mainTitle(book.title), surname(book.author)].filter(Boolean).join(' ');
  const html = await get('https://www.goodreads.com/search?q=' + encodeURIComponent(query));
  const results = [];
  const seen = new Set();
  const pattern = /<a\b[^>]*class=["'][^"']*\bbookTitle\b[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of html.matchAll(pattern)) {
    const href = decodeEntities(match[1]);
    const pathPart = href.split('?')[0];
    if (!/^\/book\/show\/[^/]+/.test(pathPart) || seen.has(pathPart)) continue;
    seen.add(pathPart);
    const title = clean(match[2]);
    if (!title) continue;
    const context = html.slice(Math.max(0, match.index - 700), match.index + 900);
    const author = clean((context.match(/class=["']authorName["'][^>]*>([\s\S]{0,160}?)<\/a>/i) || [])[1] || '');
    const cover = (context.match(/class=["']bookCover["'][^>]*src=["']([^"']+)['"]/i) || [])[1] || '';
    if (/nophoto/i.test(cover)) continue;
    results.push({
      source: 'Goodreads',
      id: pathPart.match(/\/book\/show\/([^/]+)/)?.[1] || '',
      title,
      author,
      year: '',
      url: 'https://www.goodreads.com' + pathPart,
      cover: cover ? cover.replace(/^http:/, 'https:').replace(/\._S[XY]\d+_\./, '.') : '',
    });
  }
  return results;
}

const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const records = (await import(pathToFileURL(path.join(root, 'dist', 'book-records.js')).href + '?v=' + Date.now())).verifiedBooks;
const cbdb = (await import(pathToFileURL(path.join(root, 'dist', 'cbdb.js')).href + '?v=' + Date.now())).cbdbBooks || {};

await fs.mkdir(stateDir, { recursive: true });
let state = { done: {}, entries: {} };
try { state = JSON.parse(await fs.readFile(statePath, 'utf8')); } catch {}

const queue = catalog.books.filter(book => {
  const key = keyOf(book);
  const previous = state.entries[key];
  if (state.done[key] && (previous === null || previous?.url)) return false;
  return !records[key]?.slug && !cbdb[key]?.url;
}).slice(0, limit === Infinity ? undefined : limit);

const activeSources = (onlySource ? [onlySource] : ['google', 'goodreads'])
  .filter(name => name === 'google' || name === 'goodreads')
  .map(name => [name, name === 'google' ? searchGoogle : searchGoodreads]);

console.log('K dohledání: ' + queue.length + ' knih. Zdroje: ' + activeSources.map(([name]) => name).join(', '));

let processed = 0;
let found = 0;
for (let index = 0; index < queue.length; index += concurrency) {
  const batch = queue.slice(index, index + concurrency);
  await Promise.all(batch.map(async book => {
    const key = keyOf(book);
    let entry = null;
    for (const [name, search] of activeSources) {
      try {
        const results = await search(book);
        for (const candidate of results) {
          if (!matchesCatalogRecord(book, candidate)) continue;
          const year = String(book.year || '').match(/\b\d{4}\b/)?.[0] || '';
          const sameYear = Boolean(year && candidate.year === year);
          // U Goodreads bez roku vyžadujeme alespoň dvě slova autora.
          if (name === 'goodreads' && !sameYear && String(candidate.author || '').trim().split(/\s+/).length < 2) continue;
          entry = { ...candidate, sameYear, checked: new Date().toISOString().slice(0, 10) };
          break;
        }
      } catch {
        // Zdroj může odmítnout požadavek; zkusí se další zdroj.
      }
      if (entry) break;
      await sleep(150);
    }
    state.entries[key] = entry;
    state.done[key] = true;
    if (entry) found++;
    await sleep(delayMs);
  }));
  processed += batch.length;
  if (processed % 40 === 0 || index + concurrency >= queue.length) {
    if (!dryRun) await fs.writeFile(statePath, JSON.stringify(state, null, 1), 'utf8');
    console.log('  ' + processed + '/' + queue.length + ' hotovo, nalezeno ' + found);
  }
}

if (!dryRun) await fs.writeFile(statePath, JSON.stringify(state, null, 1), 'utf8');
const rows = Object.values(state.entries).filter(entry => entry?.url);
const bySource = rows.reduce((acc, entry) => { acc[entry.source] = (acc[entry.source] || 0) + 1; return acc; }, {});
console.log('Nalezeno ' + rows.length + ' ověřených odkazů: ' + Object.entries(bySource).map(([name, count]) => name + ' ' + count).join(', '));
if (dryRun) console.log('(jen náhled)');
