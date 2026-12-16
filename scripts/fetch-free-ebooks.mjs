// Stáhne seznamy e-knih zdarma z českých obchodů a spáruje je s katalogem.
// Výsledek se zapíše do dist/free-ebooks.js jako mapa "název|autor|rok" -> odkazy.
//
// Použití: node scripts/fetch-free-ebooks.mjs [--dry] [--unmatched]
// Proměnná MAX_PAGES omezí počet stránek (rychlý test).
//
// Skript běží při obnově katalogu, ne v prohlížeči: obchody neposílají CORS hlavičky.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dryRun = process.argv.includes('--dry');
const showUnmatched = process.argv.includes('--unmatched');
const delayMs = 350;
const pageLimit = Number(process.env.MAX_PAGES) || Infinity;
const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

const plain = (value = '') => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const heading = title => title.split(/\s+:\s+/)[0];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function fetchText(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': userAgent, 'Accept-Language': 'cs-CZ,cs;q=0.9,en;q=0.6' },
    redirect: 'follow',
  });
  if (!response.ok) throw new Error('HTTP ' + response.status + ' pro ' + url);
  return response.text();
}

function decodeEntities(text) {
  return text
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, '&');
}

const clean = text => decodeEntities(text.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

const sources = [
  {
    site: 'Databáze knih',
    origin: 'https://www.databazeknih.cz',
    pageUrl: page => 'https://www.databazeknih.cz/eknihy-zdarma-ke-stazeni?page=' + page,
    maxPages: 200,
    // U této stránky není autor v seznamu, ověří se až v detailu e-knihy.
    authorFromDetail: html => {
      const authors = [...html.matchAll(/href="[^"]*\/autori\/[^"]*"[^>]*>([\s\S]{0,120}?)<\/a>/gi)]
        .map(match => clean(match[1]))
        .filter(name => name && name.length < 60);
      return [...new Set(authors)].join(', ');
    },
    extract(html, origin) {
      const items = [];
      const seen = new Set();
      for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']*\/ekniha-zdarma-ke-stazeni\/[a-z0-9-]+-\d+)["'][^>]*>/gi)) {
        const tag = match[0];
        const titleAttribute = (tag.match(/title=(?:"([^"]*)"|'([^']*)')/) || []);
        const title = clean(titleAttribute[1] || titleAttribute[2] || '');
        const url = new URL(match[1], origin).href;
        if (!title || seen.has(url)) continue;
        seen.add(url);
        items.push({ title, url });
      }
      return items;
    },
  },
  {
    site: 'Knihy Dobrovský',
    origin: 'https://www.knihydobrovsky.cz',
    pageUrl: page => 'https://www.knihydobrovsky.cz/eknihy-zdarma' + (page > 1 ? '?currentPage=' + page : ''),
    maxPages: 100,
    extract(html, origin) {
      const items = [];
      for (const block of html.split('data-cy="productPreviewList"').slice(1)) {
        const raw = decodeEntities((block.match(/data-productinfo='([\s\S]*?)'/) || [])[1] || '');
        const value = key => (raw.match(new RegExp('"' + key + '"\\s*:\\s*([^,]+)')) || [])[1]?.replace(/^["'\s]+|["'\s]+$/g, '') || '';
        const name = value('name');
        const brand = value('brand');
        const url = (block.match(/href=["'](\/e-kniha\/[a-z0-9-]+-\d+)["']/) || [])[1];
        if (!name || !url) continue;
        items.push({ title: name, author: brand, url: origin + url });
      }
      return items;
    },
  },
  {
    site: 'Kosmas',
    origin: 'https://www.kosmas.cz',
    pageUrl: page => 'https://www.kosmas.cz/vyklad/43/e-knihy-zdarma/' + (page > 1 ? '?page=' + page : ''),
    maxPages: 40,
    extract(html, origin) {
      const items = [];
      const seen = new Set();
      for (const match of html.matchAll(/<a\b[^>]*href="(\/knihy\/\d+\/[^"]*)"[^>]*>([\s\S]{0,220}?)<\/a>/gi)) {
        const title = clean(match[2]);
        if (!title || /^(kniha|e-kniha)$/i.test(title)) continue;
        const url = new URL(match[1], origin).href;
        if (seen.has(url)) continue;
        seen.add(url);
        items.push({ title, url });
      }
      return items;
    },
  },
  {
    site: 'Databook',
    origin: 'https://www.databook.cz',
    pageUrl: page => 'https://www.databook.cz/e-knihy-zdarma' + (page > 1 ? '?page=' + page : ''),
    maxPages: 60,
    extract(html, origin) {
      const items = [];
      const anchors = [...html.matchAll(/<a\b[^>]*href="(\/[^"?#]+)"[^>]*>([\s\S]{0,160}?)<\/a>/gi)]
        .map(match => ({ href: match[1], text: clean(match[2]) }));
      for (let index = 0; index < anchors.length; index++) {
        const { href, text } = anchors[index];
        if (!/-\d+$/.test(href) || !text || text.length < 2) continue;
        const next = anchors[index + 1];
        const author = next && !/-\d+$/.test(next.href) && /^\/[^/]+$/.test(next.href) ? next.text : '';
        items.push({ title: text, author, url: origin + href });
      }
      return items;
    },
  },
];

async function collect(source) {
  const entries = [];
  const seen = new Set();
  for (let page = 1; page <= Math.min(source.maxPages, pageLimit); page++) {
    let html;
    try {
      html = await fetchText(source.pageUrl(page));
    } catch (error) {
      console.warn('  ' + source.site + ': ' + error.message);
      break;
    }
    const items = source.extract(html, source.origin).filter(item => !seen.has(item.url));
    if (!items.length) break;
    for (const item of items) seen.add(item.url);
    entries.push(...items);
    if (page % 20 === 0) console.log('  ' + source.site + ': ' + page + ' stran, ' + entries.length + ' položek');
    await sleep(delayMs);
  }
  console.log(source.site + ': ' + entries.length + ' e-knih zdarma');
  return entries;
}

function buildIndex(books) {
  const byTitle = new Map();
  const add = (key, book) => {
    if (!key) return;
    if (!byTitle.has(key)) byTitle.set(key, []);
    if (!byTitle.get(key).includes(book)) byTitle.get(key).push(book);
  };
  for (const book of books) {
    add(plain(book.title), book);
    const short = plain(heading(book.title));
    if (short && short !== plain(book.title)) add(short, book);
  }
  return byTitle;
}

const surname = (author = '') => plain(author.split(/,|\s+a\s+/)[0]);

function titleMatches(entry, index) {
  const wanted = plain(entry.title).replace(/\s*\(.*?\)\s*$/, '');
  const candidates = index.get(wanted) || index.get(plain(entry.title)) || [];
  if (!candidates.length) return [];
  if (!entry.author) return candidates;
  const entryPlain = plain(entry.author);
  const entryWords = entryPlain.split(' ').filter(word => word.length > 3);
  const filtered = candidates.filter(book => {
    const bookSurname = surname(book.author);
    if (!bookSurname) return false;
    return entryPlain.includes(bookSurname) || entryWords.some(word => bookSurname.includes(word) || word.includes(bookSurname));
  });
  // Když název sedí přesně a v katalogu je jediná taková kniha, autor se nevyžaduje.
  return filtered.length ? filtered : candidates.length === 1 ? candidates : [];
}

const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const books = catalog.books;
const index = buildIndex(books);
const found = new Map();
const unmatched = [];

for (const source of sources) {
  const entries = await collect(source);
  const detailCache = new Map();
  let hits = 0;
  for (const entry of entries) {
    let matches = titleMatches(entry, index);
    if (matches.length && !entry.author && source.authorFromDetail) {
      let author = detailCache.get(entry.url);
      if (author === undefined) {
        try {
          author = source.authorFromDetail(await fetchText(entry.url));
        } catch {
          author = '';
        }
        detailCache.set(entry.url, author);
        await sleep(delayMs);
      }
      entry.author = author;
      if (author) matches = titleMatches(entry, index);
    }
    if (!matches.length) { unmatched.push(source.site + ' · ' + entry.title); continue; }
    for (const book of matches) {
      const key = [book.title.trim(), book.author?.trim() || '', book.year].join('|');
      if (!found.has(key)) found.set(key, []);
      const list = found.get(key);
      const sameSite = list.filter(item => item.site === source.site).length;
      if (sameSite >= 2 || list.some(item => item.url === entry.url)) continue;
      list.push({ site: source.site, url: entry.url });
      hits++;
    }
  }
  console.log(source.site + ': spárováno ' + hits + '×');
}

const sorted = Object.fromEntries([...found.entries()].sort(([a], [b]) => a.localeCompare(b, 'cs')));
const lines = [
  '// E-knihy zdarma: název|autor|rok -> odkazy na nabídky obchodů.',
  '// Generuje scripts/fetch-free-ebooks.mjs, needituj ručně.',
  'export const freeEbooks = {',
];
for (const [key, items] of Object.entries(sorted)) {
  lines.push('  ' + JSON.stringify(key) + ': [');
  for (const item of items) lines.push('    { site: ' + JSON.stringify(item.site) + ', url: ' + JSON.stringify(item.url) + ' },');
  lines.push('  ],');
}
lines.push('};', '');

console.log('Celkem knih s e-knihou zdarma: ' + Object.keys(sorted).length);
if (dryRun) {
  console.log(JSON.stringify(sorted, null, 2).slice(0, 6000));
} else {
  await fs.writeFile(path.join(root, 'dist', 'free-ebooks.js'), lines.join('\n'), 'utf8');
  console.log('Zapsáno do dist/free-ebooks.js');
  if (!process.argv.includes('--no-verify')) {
    const { execFile } = await import('node:child_process');
    await new Promise((resolve, reject) => {
      execFile(process.execPath, [path.join(root, 'scripts', 'verify-free-ebooks.mjs')], { stdio: 'inherit' },
        error => error ? reject(error) : resolve());
    });
  }
}
if (showUnmatched) console.log(unmatched.slice(0, 200).join('\n'));
