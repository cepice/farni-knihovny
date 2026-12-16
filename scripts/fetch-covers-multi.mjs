// Dohledá obálky pro knihy, které ještě žádnou nemají.
// Zdroje v pořadí priority: Kosmas, Goodreads, Google Books (jen když není kvóta).
// Databáze knih a ČBDB mají vlastní skripty (fetch-dbk-records.mjs, fetch-cbdb.mjs).
//
// Použití: node scripts/fetch-covers-multi.mjs [--limit N] [--source kosmas|goodreads|google] [--ids 1,2,3] [--dry]
// Stav: .covers/results.json (lze přerušit a spustit znovu)

import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stateDir = path.join(root, '.covers');
const statePath = path.join(stateDir, 'results.json');
const dryRun = process.argv.includes('--dry');
const limitArg = process.argv.indexOf('--limit');
const limit = limitArg > -1 ? Number(process.argv[limitArg + 1]) : Infinity;
const sourceArg = process.argv.indexOf('--source');
const onlySource = sourceArg > -1 ? process.argv[sourceArg + 1] : null;
const idsArg = process.argv.indexOf('--ids');
const onlyIds = idsArg > -1 ? new Set(String(process.argv[idsArg + 1] || '').split(',').map(Number).filter(Boolean)) : null;
const concurrency = 2;
const delayMs = 500;
const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

const plain = (value = '') => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim();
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

// Kosmas a Martinus mají na některých strojích problém s TLS v Node, proto curl.
function curl(url) {
  return new Promise((resolve, reject) => {
    execFile(process.platform === 'win32' ? 'curl.exe' : 'curl', ['--fail', '--silent', '--show-error', '--location', '--compressed', '--max-time', '25',
      '-A', userAgent, '-H', 'Accept-Language: cs-CZ,cs;q=0.9', url],
    { maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' }, (error, stdout) => {
      if (error) reject(error);
      else if (!stdout || stdout.length < 300) reject(new Error('prázdná odpověď'));
      else resolve(stdout);
    });
  });
}

function score(title, author, candidateTitle, candidateAuthor, candidateYear, bookYear) {
  const wanted = plain(mainTitle(title));
  const found = plain(mainTitle(candidateTitle));
  if (!wanted || !found) return { points: 0, titlePoints: 0 };
  let titlePoints = 0;
  if (found === wanted) titlePoints = 6;
  else if (found.startsWith(wanted) || wanted.startsWith(found)) titlePoints = 4;
  else if (found.includes(wanted) || wanted.includes(found)) titlePoints = 2;
  else {
    const a = new Set(wanted.split(' ').filter(word => word.length > 2));
    const b = new Set(found.split(' ').filter(word => word.length > 2));
    const shared = [...a].filter(word => b.has(word)).length;
    titlePoints = shared >= Math.max(2, Math.ceil(a.size * 0.7)) ? 2 : 0;
  }
  const surname = plain((author || '').split(/,|\s+a\s+/)[0].split(' ').pop() || '');
  const authorPoints = surname.length > 2 && plain(candidateAuthor).includes(surname) ? 4 : 0;
  const yearPoints = candidateYear && bookYear && candidateYear === bookYear ? 2 : 0;
  return { points: titlePoints + authorPoints + yearPoints, titlePoints, authorPoints };
}

const sources = {
  kosmas: {
    site: 'Kosmas',
    async search(book) {
      const query = [mainTitle(book.title), (book.author || '').split(',')[0]].filter(Boolean).join(' ');
      const html = await curl('https://www.kosmas.cz/hledani/?q=' + encodeURIComponent(query));
      const results = [];
      // Hledání Kosmasu může vrátit výchozí nabídku místo výsledků: bereme jen to,
      // co se opravdu shoduje s hledaným názvem nebo autorem.
      const wantedTitle = plain(mainTitle(book.title));
      const wantedAuthor = plain((book.author || '').split(',')[0].split(' ').pop() || '');
      for (const match of html.matchAll(/<img class="img__cover" src="(https:\/\/obalky\.kosmas\.cz\/ArticleCovers\/[^"]+)"[^>]*alt="([^"]*)"/g)) {
        const alt = clean(match[2]);
        const [title, ...rest] = alt.split(' - ');
        const author = rest.join(' - ').split('/')[0].trim();
        const titleHit = plain(title).includes(wantedTitle) || wantedTitle.includes(plain(title));
        const authorHit = wantedAuthor.length > 2 && plain(author).includes(wantedAuthor);
        if (!titleHit && !authorHit) continue;
        results.push({ cover: match[1], title: clean(title), author, url: null });
      }
      return results;
    },
  },
  goodreads: {
    site: 'Goodreads',
    async search(book) {
      const query = [mainTitle(book.title), (book.author || '').split(',')[0]].filter(Boolean).join(' ');
      const html = await curl('https://www.goodreads.com/search?q=' + encodeURIComponent(query));
      const results = [];
      // Každý záznam je blok: název, autor a obálka. Bloky oddělujeme podle obálky.
      const blocks = html.split('<img alt=').slice(1);
      for (const block of blocks) {
        const title = clean((block.match(/^"([^"]*)"/) || [])[1] || '');
        const cover = (block.match(/class="bookCover"[^>]*src="([^"]+)"/) || [])[1];
        if (!title || !cover) continue;
        const author = clean((block.match(/class="authorName"[^>]*>([\s\S]{0,160}?)<\/a>/) || [])[1] || '');
        if (/nophoto/i.test(cover)) continue;
        // Náhled _SY75_/_SX50_ nahradíme plnohodnotným obrázkem.
        results.push({ cover: cover.replace(/\._S[XY]\d+_\./, '.'), title, author, url: null });
      }
      return results;
    },
  },
  google: {
    site: 'Google Books',
    async search(book) {
      const surname = (book.author || '').split(',')[0].split(' ').pop() || '';
      const url = new URL('https://books.google.com/books/feeds/volumes');
      url.searchParams.set('q', [mainTitle(book.title), surname].filter(Boolean).join(' '));
      url.searchParams.set('max-results', '10');
      const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const xml = await response.text();
      const results = [];
      for (const match of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
        const block = match[1];
        const id = (block.match(/<id>[^<]*\/volumes\/([^<]+)<\/id>/) || [])[1] || '';
        const title = clean((block.match(/<dc:title>([^<]*)<\/dc:title>/) || [])[1] || '');
        if (!id || !title) continue;
        const creators = [...block.matchAll(/<dc:creator>([^<]*)<\/dc:creator>/g)].map(match => clean(match[1]));
        const year = clean((block.match(/<dc:date>([^<]*)<\/dc:date>/) || [])[1] || '').slice(0, 4);
        results.push({
          cover: 'https://books.google.com/books/content?id=' + encodeURIComponent(id)
            + '&printsec=frontcover&img=1&zoom=2',
          title,
          author: creators.join(', '),
          year,
          url: 'https://books.google.com/books?id=' + id,
        });
      }
      return results;
    },
  },
};

const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const keyOf = book => [book.title.trim(), book.author?.trim() || '', book.year].join('|');

await fs.mkdir(stateDir, { recursive: true });
let state = { done: {}, covers: {} };
try { state = JSON.parse(await fs.readFile(statePath, 'utf8')); } catch {}

const { verifiedBooks } = await import(pathToFileURL(path.join(root, 'dist', 'book-records.js')).href + '?v=' + Date.now());
let cbdb = {};
try {
  cbdb = (await import(pathToFileURL(path.join(root, 'dist', 'cbdb.js')).href + '?v=' + Date.now())).cbdbBooks;
} catch {}

const hasCover = key => Boolean(verifiedBooks[key]?.cover || cbdb[key]?.cover || state.covers[key]?.cover);

const queue = catalog.books.filter(book => {
  const key = keyOf(book);
  if (onlyIds) return onlyIds.has(book.id) && !hasCover(key);
  if (state.done[key] || hasCover(key)) return false;
  return true;
}).slice(0, limit === Infinity ? undefined : limit);

const activeSources = (onlySource ? [onlySource] : ['kosmas', 'goodreads', 'google'])
  .map(name => [name, sources[name]]).filter(([, source]) => source);

console.log('Bez obálky: ' + queue.length + ' knih. Zdroje: ' + activeSources.map(([name]) => name).join(', '));

let processed = 0;
for (let index = 0; index < queue.length; index += concurrency) {
  const batch = queue.slice(index, index + concurrency);
  await Promise.all(batch.map(async book => {
    const key = keyOf(book);
    const year = String(book.year || '').match(/\d{4}/)?.[0] || '';
    const found = [];
    for (const [name, source] of activeSources) {
      try {
        const results = await source.search(book);
        for (const candidate of results) {
          const scored = score(book.title, book.author, candidate.title, candidate.author, candidate.year, year);
          // Různé vydání nevadí, ale musí jít o stejný titul a ideálně autora.
          if (scored.titlePoints >= 4 && (scored.authorPoints > 0 || !book.author)) {
            found.push({ source: source.site, cover: candidate.cover, url: candidate.url || null,
              seenTitle: candidate.title, points: scored.points });
            break;
          }
        }
      } catch (error) {
        if (String(error.message).includes('QUOTA')) break;
      }
      await sleep(200);
    }
    state.covers[key] = found[0] || null;
    if (found.length > 1) state.covers[key].alternatives = found.slice(1, 3);
    state.done[key] = true;
    await sleep(delayMs);
  }));
  processed += batch.length;
  if (processed % 40 === 0 || index + concurrency >= queue.length) {
    await fs.writeFile(statePath, JSON.stringify(state, null, 1), 'utf8');
    const hits = Object.values(state.covers).filter(Boolean).length;
    console.log('  ' + processed + '/' + queue.length + ' hotovo, obálek ' + hits);
  }
}

const found = Object.entries(state.covers).filter(([, entry]) => entry && entry.cover);
const bySource = found.reduce((acc, [, entry]) => {
  acc[entry.source] = (acc[entry.source] || 0) + 1;
  return acc;
}, {});
console.log('Nalezeno ' + found.length + ' obálek: ' + Object.entries(bySource).map(([key, value]) => key + ' ' + value).join(', '));

if (!dryRun) {
  await fs.writeFile(statePath, JSON.stringify(state, null, 1), 'utf8');
}
