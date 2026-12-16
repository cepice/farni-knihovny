// Vytvoří přehled knih, které se nepodařilo najít ani v Databázi knih, ani na ČBDB.
// Jde o návrhy k ručnímu doplnění Databáze knih (formulář /user/add-book).
//
// Použití: node scripts/build-missing-report.mjs
// Vstup:  prace/navrhy-databaze-knih.json
// Výstup: prace/navrhy-databaze-knih.html a .csv

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const input = path.join(root, 'prace', 'navrhy-databaze-knih.json');
const output = path.join(root, 'prace', 'navrhy-databaze-knih.html');

const suggestions = JSON.parse(await fs.readFile(input, 'utf8'));
const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const byKey = new Map(catalog.books.map(book => [[book.title.trim(), book.author?.trim() || '', book.year].join('|'), book]));
const rows = suggestions.map(item => ({ ...item, ...byKey.get(item.key) }));

const escape = value => String(value ?? '')
  .replace(/\s+([:;,.])/g, '$1')
  .replace(/[–—]/g, ', ')
  .replace(/\.{3}/g, '…')
  .replace(/"([^"]*)"/g, '“$1”')
  .replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]));

const cards = rows.map((book, index) => {
  const record = [book.title, book.author, book.year, book.publisher, book.city, book.edition]
    .filter(Boolean).join(' | ');
  return `
      <article class="card" data-search="${escape([book.title, book.author, book.shelf].join(' ').toLowerCase())}">
        <div class="meta">
          <h2>${escape(book.title)}</h2>
          <p class="by">${escape(book.author || 'autor neznámý')}</p>
          <dl class="facts">
            <div><dt>Rok</dt><dd>${escape(book.year || 'neuveden')}</dd></div>
            <div><dt>Nakladatel</dt><dd>${escape(book.publisher || 'neuveden')}</dd></div>
            <div><dt>Místo</dt><dd>${escape(book.city || 'neuvedeno')}</dd></div>
            <div><dt>Vydání</dt><dd>${escape(book.edition || 'neuvedeno')}</dd></div>
            <div><dt>Signatura</dt><dd>${escape(book.shelf || 'neuvedena')}</dd></div>
          </dl>
          <div class="actions">
            <a href="https://www.databazeknih.cz/user/add-book" target="_blank" rel="noopener">Otevřít formulář</a>
            <button type="button" data-copy="${escape(record)}">Kopírovat záznam</button>
          </div>
        </div>
      </article>`;
}).join('\n');

const css = `/* Hallmark stamp · v2.0.0 · shape: Submission queue · genre: editorial · theme: none (project paper and plum) · hero: count and instructions, no decoration · signature: each bibliographic record can be copied as one line · material: real catalog metadata */
/* critique: this is a queue for adding records, so the bibliographic facts stay compact and the action is repeated exactly once per card; colour only marks a live action and never stands in for data */
:root {
  --paper: #f6f1e7; --ink: #241c18; --muted: #6a5a4e; --line: #d7c9b6; --card: #fffaf1;
  --accent: #783c2c; --accent-ink: #fdf6f2; --soft: #efe4d4;
  font-family: system-ui, sans-serif; color: var(--ink); background: var(--paper);
}
* { box-sizing: border-box }
html, body { overflow-x: clip }
body { margin: 0; padding: 32px clamp(16px, 4vw, 48px) 64px }
header, .tools, main, .help { max-width: 1180px; margin-inline: auto }
.help { color: var(--muted); font-size: .84rem; line-height: 1.5; margin: 0 0 20px }
header { display: grid; gap: 12px; margin-bottom: 24px }
h1 { font: 500 clamp(1.7rem, 4vw, 2.6rem)/1.05 Georgia, serif; margin: 0; overflow-wrap: break-word; text-wrap: balance }
.lead { max-width: 760px; color: var(--muted); font-size: .95rem; line-height: 1.55; margin: 0 }
.count { color: var(--accent); font-weight: 650; font-variant-numeric: tabular-nums }
.tools { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 20px }
.tools input, .tools button { border: 1px solid var(--line); border-radius: 7px; background: var(--card); color: var(--ink); min-height: 40px; padding: 8px 12px; font: inherit; font-size: .86rem }
.tools input { flex: 1 1 280px; min-width: 0 }
.tools button { cursor: pointer; white-space: nowrap }
.tools button:hover { border-color: var(--accent) }
.tools button:active { background: var(--soft) }
.tools button:disabled { color: var(--muted); border-style: dashed }
main { display: grid; gap: 16px }
.card { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; padding: 16px; border: 1px solid var(--line); border-radius: 10px; background: var(--card) }
.card[hidden] { display: none }
.index { color: var(--muted); font-size: .8rem; font-variant-numeric: tabular-nums; padding-top: 4px }
.meta { min-width: 0 }
.meta h2 { font: 500 1.05rem/1.25 Georgia, serif; margin: 0 0 4px; overflow-wrap: break-word }
.by { margin: 0 0 12px; color: var(--muted); font-size: .88rem }
.facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px 16px; margin: 0 0 16px }
.facts div { min-width: 0 }
.facts dt { color: var(--muted); font-size: .72rem; margin-bottom: 2px }
.facts dd { margin: 0; font-size: .84rem; overflow-wrap: break-word }
.actions { display: flex; flex-wrap: wrap; gap: 8px }
.actions a, .actions button { display: inline-flex; align-items: center; min-height: 36px; border: 1px solid var(--accent); border-radius: 6px; padding: 8px 12px; background: transparent; color: var(--accent); font: inherit; font-size: .82rem; text-decoration: none; cursor: pointer }
.actions a { background: var(--accent); color: var(--accent-ink) }
.actions a:hover { filter: brightness(.94) }
.actions button:hover { background: var(--soft) }
.actions button:active { background: var(--line) }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px }
.empty { padding: 32px; border: 1px solid var(--line); border-radius: 10px; background: var(--card); text-align: center }
@media (prefers-reduced-motion: reduce) { * { transition: none !important } }
@media (max-width: 520px) { body { padding: 24px 16px 48px } }`;

const html = `<!doctype html>
<html lang="cs">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="description" content="Návrhy knih, které se nepodařilo najít v Databázi knih ani na ČBDB a měly by se ručně doplnit do Databáze knih.">
<title>Návrhy knih k doplnění Databáze knih</title>
<style>
${css}
</style>
</head>
<body>
<header>
  <h1>Knihy k doplnění Databáze knih</h1>
  <p class="lead">Tyto knihy se nepodařilo najít v Databázi knih ani na ČBDB.</p>
  <p class="count">${rows.length} ${rows.length === 1 ? 'návrh' : rows.length > 1 && rows.length < 5 ? 'návrhy' : 'návrhů'}</p>
</header>
<div class="tools">
  <input id="filter" type="search" placeholder="Hledat podle názvu, autora nebo signatury" aria-label="Filtrovat návrhy">
  <button type="button" id="csv">Stáhnout CSV</button>
</div>
<p class="help">Formulář <a href="https://www.databazeknih.cz/user/add-book" target="_blank" rel="noopener">Přidat knihu</a> vyžaduje přihlášení. U knih od roku 1989 Databáze knih požaduje ISBN a zdrojový web, který existenci knihy ověřuje. Pro hromadné doplnění lze použít i <a href="https://www.databazeknih.cz/kontakt" target="_blank" rel="noopener">kontakt na redakci</a> a přiložit vyexportované CSV.</p>
<main id="list">
${cards || '<p class="empty">Všechny knihy se podařilo spárovat. Není co doplňovat.</p>'}
</main>
<script>
const cards = [...document.querySelectorAll('.card')];
const filter = document.getElementById('filter');
filter.addEventListener('input', () => {
  const value = filter.value.toLowerCase().trim();
  for (const card of cards) card.hidden = !card.dataset.search.includes(value);
});
for (const button of document.querySelectorAll('[data-copy]')) {
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copy);
      const original = button.textContent;
      button.textContent = 'Zkopírováno';
      setTimeout(() => { button.textContent = original; }, 1400);
    } catch {
      button.textContent = 'Kopírování selhalo';
    }
  });
}
document.getElementById('csv').addEventListener('click', () => {
  const data = cards.filter(card => !card.hidden).map(card => {
    const facts = [...card.querySelectorAll('.facts div')].map(row => row.querySelector('dd').textContent);
    const copy = buttonValue(card);
    return [card.querySelector('h2').textContent, card.querySelector('.by').textContent, ...facts, copy];
  });
  function buttonValue(card) { return card.querySelector('[data-copy]').dataset.copy; }
  const head = ['Název', 'Autor', 'Rok', 'Nakladatel', 'Místo', 'Vydání', 'Signatura', 'Záznam'];
  const quote = value => '"' + String(value).replace(/"/g, '""') + '"';
  const csv = '\\uFEFF' + [head, ...data].map(row => row.map(quote).join(';')).join('\\r\\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'navrhy-databaze-knih.csv';
  link.click();
  URL.revokeObjectURL(link.href);
});
</script>
</body>
</html>
`;

await fs.writeFile(output, html, 'utf8');
const csvHead = ['Název', 'Autor', 'Rok', 'Nakladatel', 'Místo', 'Vydání', 'Signatura'];
const quote = value => '"' + String(value ?? '').replace(/"/g, '""') + '"';
const csv = '\uFEFF' + [csvHead, ...rows.map(book => [book.title, book.author, book.year, book.publisher, book.city, book.edition, book.shelf])]
  .map(row => row.map(quote).join(';')).join('\r\n');
await fs.writeFile(path.join(root, 'prace', 'navrhy-databaze-knih.csv'), csv, 'utf8');
console.log('Vytvořeno ' + rows.length + ' návrhů: prace/navrhy-databaze-knih.html a .csv');
