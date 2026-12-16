// Naimportuje katalog přímo ze zdrojové Google tabulky Knihovna.
// Export CSV je veřejný; data začínají na řádku 3, sloupce B:K.
//
// Použití: node scripts/import-sheet.mjs
// Výstup: dist/catalog.json

import { importCatalogRows } from './import-catalog-rows.mjs';
import { config } from '../dist/config.js';

const spreadsheetId = config.katalogSheetId;
const url = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=0&t=${Date.now()}`;

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { field += '"'; index++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { row.push(field); field = ''; }
    else if (char === '\n') {
      row.push(field); rows.push(row); row = []; field = '';
    } else if (char !== '\r') field += char;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const response = await fetch(url, { redirect: 'follow' });
if (!response.ok) throw new Error('HTTP ' + response.status);
const csv = await response.text();
const rows = parseCsv(csv).slice(2); // řádek 1 poznámka, řádek 2 hlavičky
const dataRows = rows.map(row => row.slice(1, 11)); // B:K
if (!dataRows.some(row => row[1]?.trim())) {
  throw new Error('Export Google tabulky neobsahuje žádné knihy.');
}
await importCatalogRows(dataRows);
