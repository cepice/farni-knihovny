// Vytvoří přehled silných shod z relaxované kontroly a oddělí je od návrhů.
// Shoda s jiným autorem je pravděpodobná chyba v katalogu, ne automatický záznam.
//
// Použití: node scripts/build-relaxed-report.mjs
// Vstup:  .dbk/relaxed.json
// Výstup: prace/pravdepodobne-chyby.html, prace/navrhy-databaze-knih.json

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const state = JSON.parse(await fs.readFile(path.join(root, '.dbk', 'relaxed.json'), 'utf8'));
const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const byKey = new Map(catalog.books.map(book => [[book.title.trim(), book.author?.trim() || '', book.year].join('|'), book]));
const recheck = JSON.parse(await fs.readFile(path.join(root, '.dbk', 'recheck.json'), 'utf8'));
const originalSuggestions = Object.entries(recheck.matches).filter(([, match]) => !match).map(([key]) => {
  const [title, author, year] = key.split('|');
  return { key, title, author, year, addUrl: 'https://www.databazeknih.cz/user/add-book' };
});
const suggestionKeys = new Set(originalSuggestions.map(item => item.key));

const matches = [];
const unmatched = [];
for (const item of originalSuggestions) {
  const match = state.matches[item.key];
  if (!match) { unmatched.push(item); continue; }
  matches.push({ ...item, ...byKey.get(item.key), match });
}

const authorMatches = matches.filter(item => item.match.authorMatch);
const authorMismatches = matches.filter(item => !item.match.authorMatch);

const escape = value => String(value ?? '')
  .replace(/\s+([:;,.])/g, '$1')
  .replace(/[–—]/g, ', ')
  .replace(/\.{3}/g, '…')
  .replace(/"([^"]*)"/g, '“$1”')
  .replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]));

const cards = authorMismatches.map(item => {
  const record = [item.title, item.author, item.year, item.publisher, item.city].filter(Boolean).join(' | ');
  return `
      <article class="card" data-search="${escape([item.title, item.author, item.match.title, item.match.author].join(' ').toLowerCase())}">
        <div class="meta">
          <h2>${escape(item.title)}</h2>
          <div class="compare">
            <section>
              <h3>V katalogu</h3>
              <p>${escape(item.author || 'autor neznámý')}</p>
              <p>${escape(item.year || 'rok neuveden')} · ${escape(item.publisher || 'nakladatel neuveden')}</p>
              <button type="button" data-copy="${escape(record)}">Kopírovat záznam</button>
            </section>
            <section>
              <h3>${escape(item.match.source)}</h3>
              <p>${escape(item.match.title)}</p>
              <p>${escape(item.match.author || 'autor neuvězen')} · ${escape(item.match.year || 'rok neuvězen')}</p>
              <a href="${escape(item.match.url)}" target="_blank" rel="noopener">Otevřít záznam</a>
            </section>
          </div>
          <p class="reason">Název ${item.match.titleExact ? 'sedí přesně' : 'sedí v hlavním titulu'}${item.match.sameYear ? ' i rok' : ''}. Autor se liší.</p>
        </div>
      </article>`;
}).join('\n');

const css = `/* Hallmark stamp · v2.0.0 · shape: Comparison queue · genre: editorial · theme: none (project paper and plum) · hero: count and one sentence · signature: catalog record and database record side by side · material: real catalog and database metadata */
/* critique: the page exists to make disagreements visible, so the two records get equal visual weight and colour is reserved for links; nothing is auto-approved */
:root {
  --paper: #f6f1e7; --ink: #241c18; --muted: #6a5a4e; --line: #d7c9b6; --card: #fffaf1;
  --accent: #783c2c; --accent-ink: #fdf6f2; --soft: #efe4d4; --warn: #8a5a1e;
  font-family: system-ui, sans-serif; color: var(--ink); background: var(--paper);
}
* { box-sizing: border-box }
html, body { overflow-x: clip }
body { margin: 0; padding: 32px clamp(16px, 4vw, 48px) 64px }
header, .tools, main { max-width: 1180px; margin-inline: auto }
header { display: grid; gap: 12px; margin-bottom: 24px }
h1 { font: 500 clamp(1.7rem, 4vw, 2.6rem)/1.05 Georgia, serif; margin: 0; overflow-wrap: break-word; text-wrap: balance }
.lead { color: var(--muted); font-size: .95rem; line-height: 1.5; margin: 0 }
.count { color: var(--warn); font-weight: 650; font-variant-numeric: tabular-nums }
.tools { display: flex; gap: 8px; margin-bottom: 20px }
.tools input { flex: 1; min-width: 0; min-height: 40px; border: 1px solid var(--line); border-radius: 7px; background: var(--card); color: var(--ink); padding: 8px 12px; font: inherit; font-size: .86rem }
main { display: grid; gap: 16px }
.card { border: 1px solid var(--line); border-radius: 10px; background: var(--card); padding: 16px }
.card[hidden] { display: none }
.meta { min-width: 0 }
.meta h2 { font: 500 1.08rem/1.25 Georgia, serif; margin: 0 0 12px; overflow-wrap: break-word }
.compare { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px }
.compare section { border: 1px solid var(--line); border-radius: 7px; padding: 12px; min-width: 0 }
.compare h3 { margin: 0 0 8px; font: 500 .9rem/1.2 Georgia, serif }
.compare p { margin: 0 0 8px; color: var(--muted); font-size: .84rem; overflow-wrap: break-word }
.compare a, .compare button { display: inline-flex; align-items: center; min-height: 32px; margin-top: 4px; border: 1px solid var(--accent); border-radius: 6px; padding: 4px 12px; background: transparent; color: var(--accent); font: inherit; font-size: .78rem; text-decoration: none; cursor: pointer }
.compare a { background: var(--accent); color: var(--accent-ink) }
.compare a:hover { filter: brightness(.94) }
.compare button:hover { background: var(--soft) }
.compare button:active { background: var(--line) }
.compare button:disabled { color: var(--muted); border-style: dashed }
.reason { margin: 12px 0 0; color: var(--warn); font-size: .82rem; line-height: 1.45 }
a { color: var(--accent); text-underline-offset: .18em }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px }
.empty { padding: 32px; border: 1px solid var(--line); border-radius: 10px; background: var(--card); text-align: center }
@media (prefers-reduced-motion: reduce) { * { transition: none !important } }
@media (max-width: 640px) { .compare { grid-template-columns: minmax(0, 1fr) } }`;

const html = `<!doctype html>
<html lang="cs">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="description" content="Silné shody mezi katalogem a Databází knih či ČBDB, u kterých se liší autor. Pomáhá odhalit chyby v katalogu.">
<title>Pravděpodobné chyby v katalogu</title>
<style>
${css}
</style>
</head>
<body>
<header>
  <h1>Pravděpodobné chyby v katalogu</h1>
  <p class="lead">Název i rok sedí, autor se liší.</p>
  <p class="count">${authorMismatches.length} ${authorMismatches.length === 1 ? 'případ' : authorMismatches.length > 1 && authorMismatches.length < 5 ? 'případy' : 'případů'}</p>
</header>
<div class="tools"><input id="filter" type="search" placeholder="Hledat v katalogu i v databázi" aria-label="Filtrovat případy"></div>
<main>
${cards || '<p class="empty">Žádné rozdíly v autorovi.</p>'}
</main>
<script>
const cards = [...document.querySelectorAll('.card')];
document.getElementById('filter').addEventListener('input', event => {
  const value = event.target.value.toLowerCase().trim();
  for (const card of cards) card.hidden = !card.dataset.search.includes(value);
});
for (const button of document.querySelectorAll('[data-copy]')) {
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copy);
      button.textContent = 'Zkopírováno';
      setTimeout(() => { button.textContent = 'Kopírovat záznam'; }, 1400);
    } catch { button.textContent = 'Kopírování selhalo'; }
  });
}
</script>
</body>
</html>
`;

await fs.writeFile(path.join(root, 'prace', 'pravdepodobne-chyby.html'), html, 'utf8');
await fs.writeFile(path.join(root, 'prace', 'navrhy-databaze-knih.json'), JSON.stringify(unmatched, null, 1), 'utf8');
await fs.writeFile(path.join(root, 'prace', 'silne-shody.json'), JSON.stringify(matches, null, 1), 'utf8');
console.log('Silné shody: ' + matches.length + ' (autor sedí ' + authorMatches.length + ', liší se ' + authorMismatches.length + ').');
console.log('Zbývá ' + unmatched.length + ' knih jako návrh k doplnění.');
