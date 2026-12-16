// Širší opakovaná kontrola knih, které nebyly nalezeny v Databázi knih ani ČBDB.
// Zkouší zkrácené názvy, jen příjmení a varianty bez podtitulu.
//
// Použití: node scripts/recheck-missing.mjs [--limit N] [--dry]
// Stav: .dbk/recheck.json (lze přerušit a spustit znovu)

import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { matchesCatalogRecord } from '../dist/catalog-match.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const statePath = path.join(root, '.dbk', 'recheck.json');
const reportPath = path.join(root, 'prace', 'navrhy-databaze-knih.json');
const dryRun = process.argv.includes('--dry');
const limitArg = process.argv.indexOf('--limit');
const limit = limitArg > -1 ? Number(process.argv[limitArg + 1]) : Infinity;
const concurrency = 2;
const delayMs = 400;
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

function curl(url) {
  return new Promise((resolve, reject) => {
    execFile(process.platform === 'win32' ? 'curl.exe' : 'curl', ['--fail', '--silent', '--show-error', '--location', '--compressed', '--max-time', '25', '-A', userAgent,
      '-H', 'Accept-Language: cs-CZ,cs;q=0.9', url],
    { maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' }, (error, stdout) => {
      if (error) reject(error);
      else if (!stdout || stdout.length < 300) reject(new Error('prázdná odpověď'));
      else resolve(stdout);
    });
  });
}

async function fetchPage(url) {
  const response = await fetch(url, { headers: { 'User-Agent': userAgent, 'Accept-Language': 'cs-CZ,cs;q=0.9' },
    signal: AbortSignal.timeout(25000) });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.text();
}

function surnamesOf(author = '') {
  const roles = new Set(['ed', 'edd', 'kol', 'svatý', 'svatá', 'papež', 'dr', 'mgr', 'phdr', 'thdr']);
  return String(author).split(/\s+a\s+|&|;|\s+\/\s+/i).map(part => {
    const value = part.trim();
    if (!value) return '';
    if (value.includes(',')) return value.split(',')[0].trim();
    return value.split(/\s+/).filter(Boolean).pop() || '';
  }).filter(value => value && !roles.has(value.toLowerCase()));
}

function queryVariants(book) {
  const title = mainTitle(book.title);
  const surnames = surnamesOf(book.author);
  const titleWords = title.split(/\s+/).filter(Boolean);
  const variants = [];
  for (const surname of surnames) {
    variants.push([title, surname].filter(Boolean).join(' '));
    variants.push([titleWords.slice(0, 4).join(' '), surname].filter(Boolean).join(' '));
  }
  variants.push(titleWords.slice(0, 3).join(' '));
  return [...new Set(variants.map(value => value.trim()).filter(value => value.length >= 3))];
}

// Databáze knih
function parseDbk(html) {
  const results = [];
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
    results.push({
      source: 'Databáze knih', slug, title,
      author: meta.replace(/\b\d{4}\b/, '').replace(/^[\s,]+|[\s,]+$/g, '').trim(),
      year: (meta.match(/\b(\d{4})\b/) || [])[1] || '',
      cover,
      rating: Number((block.match(/title='(\d{1,3})%'/) || [])[1]) || undefined,
      url: 'https://www.databazeknih.cz/prehled-knihy/' + slug,
    });
    seen.add(slug);
  }
  return results;
}

// ČBDB
function parseCbdb(html) {
  const found = new Map();
  const pattern = /href="kniha-(\d+)-([a-z0-9-]+)"[^>]*>([^<]{0,200})/g;
  for (const match of html.matchAll(pattern)) {
    const [, id, slug, label] = match;
    const entry = found.get(id) || {
      source: 'ČBDB', id, slug,
      url: 'https://www.cbdb.cz/kniha-' + id + '-' + slug,
      cover: 'https://www.cbdb.cz/img.php?id=' + id + '&type=book&size=preview',
      title: '', author: '', rating: undefined,
    };
    if (!entry.title && clean(label).length > 1) entry.title = clean(label);
    const window = html.slice(Math.max(0, match.index - 700), match.index + 700);
    if (!entry.author) entry.author = clean((window.match(/href="autor-\d+-[^"]*"[^>]*>([^<]{2,80})</) || [])[1] || '');
    if (entry.rating == null) {
      const rating = (window.match(/class="book_item_rating[^"]*">(\d{1,3})%</) || [])[1];
      if (rating) entry.rating = Number(rating);
    }
    found.set(id, entry);
  }
  return [...found.values()].filter(entry => entry.title);
}

const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const keyOf = book => [book.title.trim(), book.author?.trim() || '', book.year].join('|');
const records = (await import(pathToFileURL(path.join(root, 'dist', 'book-records.js')).href + '?v=' + Date.now())).verifiedBooks;
const cbdb = (await import(pathToFileURL(path.join(root, 'dist', 'cbdb.js')).href + '?v=' + Date.now())).cbdbBooks || {};

if (!dryRun) await fs.mkdir(path.dirname(statePath), { recursive: true });
let state = { done: {}, matches: {} };
try { state = JSON.parse(await fs.readFile(statePath, 'utf8')); } catch {}

const queue = catalog.books.filter(book => {
  const key = keyOf(book);
  const checked = state.matches[key];
  const done = state.done[key] && (checked === null || (checked && matchesCatalogRecord(book, checked)));
  return !done && !records[key]?.slug && !cbdb[key]?.id;
}).slice(0, limit === Infinity ? undefined : limit);

console.log('K opakované kontrole: ' + queue.length + ' knih.');

let processed = 0;
let found = 0;
for (let index = 0; index < queue.length; index += concurrency) {
  const batch = queue.slice(index, index + concurrency);
  await Promise.all(batch.map(async book => {
    const key = keyOf(book);
    const candidates = [];
    let checkedBoth = false;
    const year = String(book.year ?? '').match(/\d{4}/)?.[0];
    for (const query of queryVariants(book)) {
      const [dbk, cb] = await Promise.allSettled([
        fetchPage('https://www.databazeknih.cz/search?q=' + encodeURIComponent(query)).then(parseDbk),
        curl('https://www.cbdb.cz/hledat?text=' + encodeURIComponent(query)).then(parseCbdb),
      ]);
      if (dbk.status === 'fulfilled' && cb.status === 'fulfilled') checkedBoth = true;
      for (const candidate of [...(dbk.value ?? []), ...(cb.value ?? [])]) {
        if (!matchesCatalogRecord(book, candidate)) continue;
        const sameYear = Boolean(year && candidate.year === year);
        const points = (sameYear ? 2 : 0) + (candidate.source === 'Databáze knih' ? 1 : 0);
        candidates.push({ candidate, sameYear, points });
      }
      await sleep(250);
    }
    candidates.sort((a, b) => b.points - a.points);
    const unique = [];
    const seen = new Set();
    for (const item of candidates) {
      const id = item.candidate.source + ':' + (item.candidate.id || item.candidate.slug);
      if (seen.has(id)) continue;
      seen.add(id);
      unique.push(item);
    }
    const first = unique[0];
    const unambiguous = first && first.points !== unique[1]?.points;
    state.matches[key] = unambiguous ? {
      source: unique[0].candidate.source,
      slug: unique[0].candidate.slug,
      id: unique[0].candidate.id,
      title: unique[0].candidate.title,
      author: unique[0].candidate.author,
      year: unique[0].candidate.year,
      url: unique[0].candidate.url,
      cover: unique[0].candidate.cover,
      rating: unique[0].candidate.rating,
      sameYear: unique[0].sameYear,
      points: unique[0].points,
      alternatives: unique.slice(1, 3),
    } : null;
    if (state.matches[key]) found++;
    if (state.matches[key] || checkedBoth) state.done[key] = true;
    else delete state.done[key];
    await sleep(delayMs);
  }));
  processed += batch.length;
  if (processed % 20 === 0 || index + concurrency >= queue.length) {
    if (!dryRun) await fs.writeFile(statePath, JSON.stringify(state, null, 1), 'utf8');
    console.log('  ' + processed + '/' + queue.length + ' hotovo, nalezeno ' + found);
  }
}

const suggestions = Object.entries(state.matches).filter(([, match]) => !match).map(([key]) => {
  const [title, author, year] = key.split('|');
  return { key, title, author, year, addUrl: 'https://www.databazeknih.cz/user/add-book' };
});

if (!dryRun) {
  await fs.mkdir(path.dirname(reportPath), { recursive: true });
  await fs.writeFile(reportPath, JSON.stringify(suggestions, null, 1), 'utf8');
}
console.log('Nalezeno ' + found + ' shod, ' + suggestions.length + ' knih připraveno jako návrh k doplnění Databáze knih.');
