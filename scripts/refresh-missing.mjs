// Obnoví seznam knih, které nemají záznam ani v Databázi knih, ani na ČBDB.
//
// Použití: node scripts/refresh-missing.mjs

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stamp = '?v=' + Date.now();
const catalog = JSON.parse(await fs.readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
const records = (await import(pathToFileURL(path.join(root, 'dist', 'book-records.js')).href + stamp)).verifiedBooks;
const cbdb = (await import(pathToFileURL(path.join(root, 'dist', 'cbdb.js')).href + stamp)).cbdbBooks || {};
const keyOf = book => [book.title.trim(), book.author?.trim() || '', book.year].join('|');

const missing = catalog.books.filter(book => !records[keyOf(book)]?.slug && !cbdb[keyOf(book)]?.id).map(book => ({
  key: keyOf(book), title: book.title, author: book.author, year: book.year,
  addUrl: 'https://www.databazeknih.cz/user/add-book',
}));
await fs.writeFile(path.join(root, 'prace', 'navrhy-databaze-knih.json'), JSON.stringify(missing, null, 1), 'utf8');
console.log('Zbývá ' + missing.length + ' knih bez záznamu v Databázi knih i ČBDB.');
