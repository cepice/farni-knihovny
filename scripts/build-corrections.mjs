// Sestaví seznam oprav pro zdrojovou Google tabulku.
// Řádek knihy v tabulce odpovídá book.id (export začíná na řádku 3).
// Sloupce: B autor, C název, D vydání, E nakladatel, F místo, G rok, H signatura.
//
// Použití: node scripts/build-corrections.mjs
// Výstup: prace/opravy-google-tabulka.json a .csv

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const details = JSON.parse(await fs.readFile(path.join(root, '.dbk', 'author-mismatch-details.json'), 'utf8'));

const tidyTitle = value => String(value || '').replace(/\s+([:;,.])/g, '$1').replace(/\s{2,}/g, ' ').trim();

// Jen shody, u kterých název, rok i nakladatel souhlasí a popis potvrzuje skutečného autora.
const authorFixes = [
  { id: 10, author: 'Schubert, Kurt', reason: 'Databáze knih: Kurt Schubert, Vyšehrad 1971' },
  { id: 329, author: 'Chantal, Marie', reason: 'Databáze knih: Marie Chantal, Karmelitánské nakladatelství 1999' },
  { id: 534, author: 'Bowie, Fiona', reason: 'Databáze knih: Fiona Bowie, Karmelitánské nakladatelství 1998' },
  { id: 729, author: 'Zajíc, Jiří', reason: 'Databáze knih: Jiří Zajíc, Portál 2001' },
  { id: 1015, author: 'Graubner, Jan', reason: 'Databáze knih: Jan Graubner, Matice cyrilometodějská 1994' },
  { id: 1174, author: 'Heller, Jan', reason: 'Databáze knih: Jan Heller, Karmelitánské nakladatelství 2016' },
  { id: 1270, author: 'Secondin, Bruno', reason: 'Databáze knih: Bruno Secondin, Karmelitánské nakladatelství 1994' },
  { id: 1426, author: 'Jan XXIII.', reason: 'Databáze knih: Jan XXIII., Paulínky 2002' },
  { id: 71, author: 'Ratzinger, Joseph a Seewald, Peter', reason: 'Databáze knih: Joseph Ratzinger a Peter Seewald, Bůh a svět, 2003' },
  { id: 79, author: 'Ratzinger, Joseph', reason: 'Databáze knih: Joseph Ratzinger, Modlitba, 2008' },
  { id: 80, author: 'Ratzinger, Joseph', reason: 'Databáze knih: Joseph Ratzinger, Můj život, 2005' },
  { id: 634, author: 'Wojtyła, Karol', reason: 'ČBDB: Karol Wojtyła, Znamenie, ktorému budú odporovať' },
];

const byId = new Map(catalog.books.map(book => [book.id, book]));
const byKey = new Map(Object.entries(details));
const corrections = [];

for (const book of catalog.books) {
  const tidy = tidyTitle(book.title);
  if (tidy !== book.title) {
    corrections.push({ row: book.id, cell: 'C' + book.id, field: 'title', oldValue: book.title, newValue: tidy,
      reason: 'Mezera před interpunkcí', sourceUrl: '' });
  }
}

for (const fix of authorFixes) {
  const book = byId.get(fix.id);
  if (!book) continue;
  const key = [book.title.trim(), book.author?.trim() || '', book.year].join('|');
  const detail = byKey.get(key);
  if (!detail?.url) continue;
  if (book.author === fix.author) continue;
  corrections.push({ row: book.id, cell: 'B' + book.id, field: 'author', oldValue: book.author, newValue: fix.author,
    reason: fix.reason, sourceUrl: detail.url });
}

const output = {
  generated: new Date().toISOString().slice(0, 10),
  note: 'Řádek je číslo řádku v Google tabulce; B = autor, C = název. Před úpravou si ověř záložku verze.',
  summary: {
    title: corrections.filter(item => item.field === 'title').length,
    author: corrections.filter(item => item.field === 'author').length,
    total: corrections.length,
  },
  corrections,
};

await fs.writeFile(path.join(root, 'prace', 'opravy-google-tabulka.json'), JSON.stringify(output, null, 1), 'utf8');
const quote = value => '"' + String(value ?? '').replace(/"/g, '""') + '"';
const csv = '\uFEFF' + [
  ['Řádek', 'Buňka', 'Pole', 'Původní hodnota', 'Nová hodnota', 'Důvod', 'Zdroj'],
  ...corrections.map(item => [item.row, item.cell, item.field, item.oldValue, item.newValue, item.reason, item.sourceUrl]),
].map(row => row.map(quote).join(';')).join('\r\n');
await fs.writeFile(path.join(root, 'prace', 'opravy-google-tabulka.csv'), csv, 'utf8');
console.log('Připraveno ' + corrections.length + ' oprav: ' + output.summary.title + ' názvů, ' + output.summary.author + ' autorů.');
console.log('Soubory: prace/opravy-google-tabulka.json a .csv');
