// Relaxovaná opakovaná kontrola návrhů: silná shoda názvu stačí i při jiném autorovi.
// Cílem je odhalit chyby v katalogu (např. špatné příjmení, mezery před dvojtečkou),
// ne automaticky je zatahovat. Výstup rozličí "match" a "author_mismatch".
//
// Použití: node scripts/recheck-relaxed.mjs [--limit N] [--dry]
// Stav: .dbk/relaxed.json

import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const statePath = path.join(root, '.dbk', 'relaxed.json');
const dryRun = process.argv.includes('--dry');
const limitArg = process.argv.indexOf('--limit');
const limit = limitArg > -1 ? Number(process.argv[limitArg + 1]) : Infinity;
const concurrency = 2;
const delayMs = 350;
const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

const plain = (value = '') => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim();
const normalizedTitle = value => String(value || '')
  .replace(/\s+([:;,.])(?=\s|$)/g, '$1')
  .replace(/([:;])(?=\S)/g, '$1 ')
  .replace(/\s{2,}/g, ' ').trim();
const mainTitle = title => normalizedTitle(title).split(/\s*:\s*|\s*=\s*/)[0];
const words = text => plain(text).split(' ').filter(word => word.length > 2);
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
    execFile('curl.exe', ['-s', '-L', '--compressed', '--max-time', '25', '-A', userAgent,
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
  const title = normalizedTitle(book.title);
  const short = mainTitle(book.title);
  const titleWords = short.split(/\s+/).filter(Boolean);
  const variants = [
    title,
    short,
    titleWords.slice(0, 4).join(' '),
    plain(short),
  ];
  return [...new Set(variants.map(value => value.trim()).filter(value => value.length >= 3))];
}

function parseDbk(html) {
  const results = [];
  const seen = new Set();
  for (const block of html.split('<hr />')) {
    const slug = (block.match(/\/prehled-knihy\/([a-z0-9-]+-\d+)/) || [])[1];
    if (!slug || seen.has(slug)) continue;
    const title = clean((block.match(/<a class='new' type='book'[^>]*>([^<]+)<\/a>/) ||
      block.match(/title="([^"]+)" class="img_39_left/) || [])[1] || '');
    if (!title) continue;
    const meta = clean((block.match(/<span class='pozn'>([^<]*)<\/span>/) || [])[1] || '');
    results.push({
      source: 'Databáze knih', slug, title,
      author: meta.replace(/\b\d{4}\b/, '').replace(/^[\s,]+|[\s,]+$/g, '').trim(),
      year: (meta.match(/\b(\d{4})\b/) || [])[1] || '',
      cover: (block.match(/<img src="(https:\/\/www\.databazeknih\.cz\/img\/books\/[^"]+)"/) || [])[1] || '',
      rating: Number((block.match(/title='(\d{1,3})%'/) || [])[1]) || undefined,
      url: 'https://www.databazeknih.cz/prehled-knihy/' + slug,
    });
    seen.add(slug);
  }
  return results;
}

function parseCbdb(html) {
  const found = new Map();
  const pattern = /href="kniha-(\d+)-([a-z0-9-]+)"[^>]*>([^<]{0,200})/g;
  for (const match of html.matchAll(pattern)) {
    const [, id, slug, label] = match;
    const entry = found.get(id) || {
      source: 'ČBDB', id, slug,
      url: 'https://www.cbdb.cz/kniha-' + id + '-' + slug,
      cover: 'https://www.cbdb.cz/img.php?id=' + id + '&type=book&size=preview',
      title: '', author: '', rating: undefined, year: '',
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

function editDistance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = old;
    }
  }
  return row[b.length];
}

function closeName(a, b) {
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  if (Math.min(a.length, b.length) < 4) return false;
  return editDistance(a, b) <= Math.max(1, Math.floor(Math.max(a.length, b.length) * 0.2));
}

function authorMatches(author, foundAuthor) {
  const foundNames = plain(foundAuthor).split(' ').filter(name => name.length > 2);
  return surnamesOf(author).some(surname => {
    const value = plain(surname);
    return value.length > 2 && foundNames.some(name => closeName(value, name));
  });
}

function scoreTitle(bookTitle, candidateTitle) {
  const phrase = value => plain(normalizedTitle(value));
  const wantedFull = words(normalizedTitle(bookTitle));
  const foundFull = words(normalizedTitle(candidateTitle));
  const wanted = words(mainTitle(bookTitle));
  const found = words(mainTitle(candidateTitle));
  if (!wanted.length || !found.length) return { points: 0, exact: false, main: false };
  const fullEqual = phrase(bookTitle) === phrase(candidateTitle);
  const mainEqual = phrase(mainTitle(bookTitle)) === phrase(mainTitle(candidateTitle));
  if (fullEqual) return { points: 10, exact: true, main: true };
  if (mainEqual) return { points: 8, exact: false, main: true };
  if (wanted.length <= 2) return { points: 0, exact: false, main: false };
  const wantedText = wanted.join(' ');
  const foundText = found.join(' ');
  if (foundText.startsWith(wantedText) || wantedText.startsWith(foundText)) return { points: 7, exact: false, main: false };
  if (foundText.includes(wantedText) || wantedText.includes(foundText)) return { points: 6, exact: false, main: false };
  const shorter = wanted.length <= found.length ? wanted : found;
  const longer = wanted.length <= found.length ? found : wanted;
  const shared = shorter.filter(word => longer.includes(word)).length;
  const overlap = shared / shorter.length;
  return { points: overlap >= 0.9 ? 5 : 0, exact: false, main: false, overlap };
}

function volumeOf(title = '') {
  const text = String(title);
  const romanToNumber = value => {
    const map = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };
    return map[value.toLowerCase()] || Number(value) || '';
  };
  const labelled = text.match(/\b(?:díl|svazek|část)\s*([IVX]+|\d+)\b/i);
  if (labelled) return String(romanToNumber(labelled[1]));
  const dotted = text.match(/\.\s*([IVX]+)\.(?:\s|$)/);
  return dotted ? String(romanToNumber(dotted[1])) : '';
}

const suggestions = JSON.parse(await fs.readFile(path.join(root, 'prace', 'navrhy-databaze-knih.json'), 'utf8'));
const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const byKey = new Map(catalog.books.map(book => [[book.title.trim(), book.author?.trim() || '', book.year].join('|'), book]));

await fs.mkdir(path.dirname(statePath), { recursive: true });
let state = { done: {}, matches: {}, weak: {} };
try { state = JSON.parse(await fs.readFile(statePath, 'utf8')); } catch {}

const queue = suggestions.filter(item => !state.done[item.key]).slice(0, limit === Infinity ? undefined : limit);
console.log('K relaxované kontrole: ' + queue.length + ' knih.');

let processed = 0;
let found = 0;
for (let index = 0; index < queue.length; index += concurrency) {
  const batch = queue.slice(index, index + concurrency);
  await Promise.all(batch.map(async item => {
    const book = byKey.get(item.key) || item;
    const candidates = [];
    const weak = [];
    for (const query of queryVariants(book)) {
      let dbk = [];
      let cb = [];
      try { dbk = parseDbk(await fetchPage('https://www.databazeknih.cz/search?q=' + encodeURIComponent(query))); } catch {}
      try { cb = parseCbdb(await curl('https://www.cbdb.cz/hledat?text=' + encodeURIComponent(query))); } catch {}
      for (const candidate of [...dbk, ...cb]) {
        const title = scoreTitle(book.title, candidate.title);
        if (title.points < 6) continue;
        if (volumeOf(book.title) !== volumeOf(candidate.title)) continue;
        const author = authorMatches(book.author, candidate.author);
        const year = String(book.year || '').match(/\d{4}/)?.[0];
        const sameYear = Boolean(year && candidate.year === year);
        const item = { candidate, title, author, sameYear,
          points: title.points + (author ? 3 : 0) + (sameYear ? 2 : 0) };
        const shortTitle = words(mainTitle(book.title)).length <= 2;
        const strong = title.exact
          ? (!shortTitle || sameYear || author)
          : (title.main && (sameYear || author)) || (title.points >= 7 && author && sameYear);
        (strong ? candidates : weak).push(item);
      }
      await sleep(250);
    }
    candidates.sort((a, b) => b.points - a.points);
    weak.sort((a, b) => b.points - a.points);
    const unique = [];
    const seen = new Set();
    for (const candidate of candidates) {
      const id = candidate.candidate.slug || candidate.candidate.id;
      if (seen.has(id)) continue;
      seen.add(id);
      unique.push(candidate);
    }
    const best = unique[0];
    state.matches[item.key] = best ? {
      source: best.candidate.source,
      slug: best.candidate.slug,
      id: best.candidate.id,
      title: best.candidate.title,
      author: best.candidate.author,
      year: best.candidate.year,
      url: best.candidate.url,
      cover: best.candidate.cover,
      rating: best.candidate.rating,
      sameYear: best.sameYear,
      titleExact: best.title.exact,
      titleMain: best.title.main,
      authorMatch: best.author,
      points: best.points,
      alternatives: unique.slice(1, 4),
    } : null;
    state.weak[item.key] = weak[0] ? {
      source: weak[0].candidate.source,
      title: weak[0].candidate.title,
      author: weak[0].candidate.author,
      year: weak[0].candidate.year,
      url: weak[0].candidate.url,
      points: weak[0].points,
    } : null;
    if (best) found++;
    state.done[item.key] = true;
    await sleep(delayMs);
  }));
  processed += batch.length;
  if (processed % 20 === 0 || index + concurrency >= queue.length) {
    await fs.writeFile(statePath, JSON.stringify(state, null, 1), 'utf8');
    console.log('  ' + processed + '/' + queue.length + ' hotovo, kandidátů ' + found);
  }
}

const summary = Object.values(state.matches).reduce((acc, match) => {
  if (!match) acc.unmatched++;
  else if (match.authorMatch) acc.authorMatch++;
  else acc.authorMismatch++;
  return acc;
}, { unmatched: 0, authorMatch: 0, authorMismatch: 0 });
console.log('Výsledek: ' + JSON.stringify(summary));
if (!dryRun) await fs.writeFile(statePath, JSON.stringify(state, null, 1), 'utf8');
