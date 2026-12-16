// Vytvoří kontrolní stránku pro ruční schválení obálek z ČBDB.
// Čte .cbdb/results.json a dist/catalog.json, zapisuje prace/cbdb-recenze.html.
//
// Použití: node scripts/build-cbdb-review.mjs [--all]

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const includeAll = process.argv.includes('--all');

const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const state = JSON.parse(await fs.readFile(path.join(root, '.cbdb', 'results.json'), 'utf8'));
const records = (await import(new URL('../dist/book-records.js', import.meta.url).href + '?v=' + Date.now())).verifiedBooks;

const keyOf = book => [book.title.trim(), book.author?.trim() || '', book.year].join('|');
const escape = value => String(value ?? '')
  .replace(/[–—]/g, ', ')
  .replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]));

const rows = [];
for (const book of catalog.books) {
  const key = keyOf(book);
  const entry = state.entries[key];
  if (!entry || !entry.id) continue;
  const record = records[key];
  const hasDbkCover = Boolean(record?.cover);
  if (!includeAll && hasDbkCover) continue;
  let localCover = '';
  try {
    await fs.access(path.join(root, '.cbdb', 'covers', entry.id + '.jpg'));
    localCover = 'covers/' + entry.id + '.jpg';
  } catch {}
  rows.push({ book, entry, hasDbkCover, rating: record?.rating, dbkCover: record?.cover || '', localCover });
}

rows.sort((a, b) => (b.entry.sameYear ? 1 : 0) - (a.entry.sameYear ? 1 : 0) || a.book.title.localeCompare(b.book.title, 'cs'));

const sameYear = rows.filter(row => row.entry.sameYear).length;
const withRating = rows.filter(row => row.entry.rating > 0).length;

const cards = rows.map(({ book, entry, hasDbkCover, rating, dbkCover, localCover }) => `
      <article class="card" data-key="${escape(keyOf(book))}" data-year="${entry.sameYear ? 'same' : 'other'}">
        <div class="covers">
          <figure class="shot">
            <img src="${escape(localCover || entry.cover)}" alt="Obálka z ČBDB: ${escape(entry.title)}" loading="lazy" referrerpolicy="no-referrer">
            <figcaption>ČBDB ${escape(entry.year || '?')}</figcaption>
          </figure>
          ${dbkCover ? `<figure class="shot muted">
            <img src="${escape(dbkCover)}" alt="" loading="lazy" referrerpolicy="no-referrer">
            <figcaption>Databáze knih</figcaption>
          </figure>` : `<figure class="shot muted empty"><figcaption>bez obálky</figcaption></figure>`}
        </div>
        <div class="meta">
          <h2>${escape(book.title)}</h2>
          <p class="by"><span>${escape(book.author || 'neznámý autor')}</span><span>${escape(book.year)}</span><span>${escape(book.publisher || '')}</span></p>
          <p class="cmp"><span>ČBDB</span><span>${escape(entry.title)}</span><span>${escape(entry.author || '?')}</span><span>${escape(entry.publisher || '?')} ${escape(entry.year || '')}</span></p>
          <p class="flags">
            <span class="flag ${entry.sameYear ? 'ok' : 'warn'}">${entry.sameYear ? 'stejné vydání' : 'jiné vydání'}</span>
            ${entry.rating > 0 ? `<span class="flag ok">ČBDB ${entry.rating} %</span>` : ''}
            ${rating != null ? `<span class="flag">DBK ${rating} %</span>` : ''}
            ${hasDbkCover ? '<span class="flag">má obálku z DBK</span>' : ''}
          </p>
          <p class="links"><a href="${escape(entry.url)}" target="_blank" rel="noopener">Otevřít v ČBDB</a></p>
          <div class="verdict">
            <button type="button" data-vote="yes" class="yes">Sedí</button>
            <button type="button" data-vote="no" class="no">Nesedí</button>
          </div>
        </div>
      </article>`).join('\n');

const css = `/* Hallmark stamp · v2.0.0 · shape: Review sheet (dense comparison grid) · genre: editorial · theme: none (project's own paper and plum) · hero: none, the sheet is the page · signature: two covers side by side, each captioned with its source · material: real ČBDB and Databáze knih covers, real catalog metadata */
/* critique: a review sheet lives or dies on the covers being big enough to judge, so each shot is a fixed column and the metadata column carries the verdict buttons; nothing here is decorative, and the only colour outside the paper/ink pair marks a verdict or a year mismatch */
:root {
  --paper: #f6f1e7; --ink: #241c18; --muted: #6a5a4e; --line: #d7c9b6; --card: #fffaf1;
  --ok: #3f5a3c; --ok-ink: #f4f7f0; --warn: #8a5a1e; --accent: #783c2c; --accent-ink: #fdf6f2;
  --shade: #241c1820; --shot: #fbf6ec;
  font-family: system-ui, sans-serif; color: var(--ink); background: var(--paper);
}
* { box-sizing: border-box }
html, body { overflow-x: clip }
body { margin: 0; padding: 28px clamp(16px, 4vw, 48px) 60px }
header { max-width: 1180px; margin: 0 auto 24px; display: flex; flex-wrap: wrap; gap: 12px 24px; align-items: baseline; justify-content: space-between }
h1 { font: 500 clamp(1.5rem, 3.4vw, 2.3rem)/1.1 Georgia, serif; margin: 0; min-width: 0; overflow-wrap: break-word; text-wrap: balance }
.counts { color: var(--muted); font-size: .9rem; margin: 0; font-variant-numeric: tabular-nums }
.tools { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; max-width: 1180px; margin: 0 auto 20px }
.tools button, .tools label { border: 1px solid var(--line); background: var(--card); color: var(--ink); border-radius: 7px; padding: 8px 12px; font-size: .86rem }
.tools button { white-space: nowrap }
.tools button:hover { border-color: var(--accent) }
.tools button:active { background: var(--line) }
.tools button:disabled { color: var(--muted); border-style: dashed }
.grid { max-width: 1180px; margin: 0 auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 20px }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 16px; display: grid; grid-template-columns: 136px minmax(0, 1fr); gap: 16px }
.card[hidden] { display: none }
.covers { display: flex; gap: 8px; align-items: flex-start }
.shot { margin: 0; text-align: center; min-width: 0 }
.shot img { width: 64px; height: auto; border-radius: 3px; box-shadow: 2px 4px 8px var(--shade); background: var(--shot) }
.shot figcaption { font-size: .62rem; color: var(--muted); margin-top: 4px; line-height: 1.2 }
.shot.empty { width: 64px; padding-top: 8px }
.meta { min-width: 0 }
.meta h2 { font: 500 .98rem/1.25 Georgia, serif; margin: 0 0 4px; overflow-wrap: break-word }
.by, .cmp { font-size: .78rem; margin: 0 0 4px; color: var(--muted); display: grid; gap: 1px; overflow-wrap: break-word }
.cmp { padding-top: 4px; border-top: 1px solid var(--line) }
.flags { display: flex; flex-wrap: wrap; gap: 4px; margin: 8px 0 }
.flag { font-size: .66rem; border: 1px solid var(--line); border-radius: 999px; padding: 1px 8px; color: var(--muted) }
.flag.ok { color: var(--ok); border-color: var(--ok) }
.flag.warn { color: var(--warn); border-color: var(--warn) }
.links { margin: 0 0 8px; font-size: .76rem }
a { color: var(--accent); text-underline-offset: .18em }
.verdict { display: flex; gap: 8px }
.verdict button { flex: 1; border: 1px solid var(--line); background: transparent; border-radius: 6px; padding: 4px 8px; font-size: .8rem; color: var(--ink); cursor: pointer }
.verdict button:hover { border-color: var(--accent) }
.verdict button:active { background: var(--line) }
.verdict button:disabled { color: var(--muted); border-style: dashed }
.verdict button.yes[aria-pressed="true"] { background: var(--ok); border-color: var(--ok); color: var(--ok-ink) }
.verdict button.no[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--accent-ink) }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px }
@media (prefers-reduced-motion: reduce) { * { transition: none !important } }
@media (max-width: 460px) { .card { grid-template-columns: minmax(0, 1fr) } .covers { justify-content: flex-start } }`;

const html = `<!doctype html>
<html lang="cs">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="description" content="Kontrolní arch obálek z ČBDB pro Farní knihovnu: kandidátní obálka vedle údajů z katalogu, schválení nebo odmítnutí u každé knihy.">
<title>Kontrola obálek z ČBDB</title>
<style>
${css}
</style>
</head>
<body>
<header>
  <h1>Kontrola obálek z ČBDB</h1>
  <p class="counts">${rows.length} kandidátů, ${sameYear} se stejným rokem, ${withRating} s hodnocením na ČBDB</p>
</header>
<div class="tools">
  <label><input type="checkbox" id="only-same"> jen stejné vydání</label>
  <label><input type="checkbox" id="only-unvoted"> jen nerozhodnuté</label>
  <button type="button" id="export">Stáhnout schválené (JSON)</button>
  <button type="button" id="reset">Zrušit hlasy</button>
</div>
<main class="grid" id="grid">
${cards}
</main>
<script>
const storageKey = 'cbdb-review-v1';
const votes = JSON.parse(localStorage.getItem(storageKey) || '{}');
const cards = [...document.querySelectorAll('.card')];
function paint(card) {
  const vote = votes[card.dataset.key];
  for (const button of card.querySelectorAll('[data-vote]')) {
    button.setAttribute('aria-pressed', String(vote === button.dataset.vote));
  }
}
function applyFilters() {
  const sameOnly = document.getElementById('only-same').checked;
  const unvotedOnly = document.getElementById('only-unvoted').checked;
  for (const card of cards) {
    const hide = (sameOnly && card.dataset.year !== 'same') || (unvotedOnly && votes[card.dataset.key]);
    card.hidden = hide;
  }
}
for (const card of cards) {
  paint(card);
  for (const button of card.querySelectorAll('[data-vote]')) {
    button.addEventListener('click', () => {
      votes[card.dataset.key] = votes[card.dataset.key] === button.dataset.vote ? undefined : button.dataset.vote;
      localStorage.setItem(storageKey, JSON.stringify(votes));
      paint(card);
      applyFilters();
    });
  }
}
document.getElementById('only-same').addEventListener('change', applyFilters);
document.getElementById('only-unvoted').addEventListener('change', applyFilters);
document.getElementById('reset').addEventListener('click', () => {
  for (const key of Object.keys(votes)) delete votes[key];
  localStorage.setItem(storageKey, '{}');
  cards.forEach(paint);
  applyFilters();
});
document.getElementById('export').addEventListener('click', () => {
  const approved = Object.entries(votes).filter(([, vote]) => vote === 'yes').map(([key]) => key);
  const rejected = Object.entries(votes).filter(([, vote]) => vote === 'no').map(([key]) => key);
  const blob = new Blob([JSON.stringify({ approved, rejected }, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'cbdb-schvalene.json';
  link.click();
  URL.revokeObjectURL(link.href);
});
</script>
</body>
</html>
`;

await fs.mkdir(path.join(root, 'prace'), { recursive: true });
await fs.writeFile(path.join(root, 'prace', 'cbdb-recenze.html'), html, 'utf8');

// Zkopíruj stažené obálky vedle stránky, aby fungovala i bez přístupu na ČBDB.
const coverTarget = path.join(root, 'prace', 'covers');
await fs.mkdir(coverTarget, { recursive: true });
let copied = 0;
for (const { entry, localCover } of rows) {
  if (!localCover) continue;
  await fs.copyFile(path.join(root, '.cbdb', 'covers', entry.id + '.jpg'), path.join(coverTarget, entry.id + '.jpg'));
  copied++;
}
console.log('Zapsáno ' + rows.length + ' kandidátů do prace/cbdb-recenze.html, ' + copied + ' obálek lokálně.');
