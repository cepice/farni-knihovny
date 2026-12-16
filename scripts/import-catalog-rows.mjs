import { resolve } from 'node:path';
import { findExistingEdition } from '../dist/intake-match.js';
import { editCatalog } from './catalog-file.mjs';

export async function importCatalogRows(rows) {
  const categories = Object.fromEntries(rows.filter(row => row[8] && row[9]).map(row => [row[8], row[9]]));
  const books = rows.flatMap((row, index) => {
    const [author, title, edition, publisher, city, year, shelf] = row;
    if (!title?.trim()) return [];
    if (!Object.hasOwn(categories, shelf)) throw new Error(`Neznámé oddělení na řádku ${index + 3}`);
    return [{ id: index + 3, title, author, edition, publisher, city, year, shelf }];
  });

  await editCatalog(resolve('dist/catalog.json'), {}, previous => {
    let nextId = rows.length + 3;
    for (const saved of previous?.books ?? []) {
      const { isbn, coverUrl, copies, lastIntakeAt, intakeAdded, source } = saved;
      if (!(isbn || coverUrl || copies || intakeAdded)) continue;
      const match = findExistingEdition(books, saved);
      if (match) {
        Object.assign(match, Object.fromEntries(Object.entries({ isbn, coverUrl, copies, lastIntakeAt, intakeAdded, source })
          .filter(([, value]) => value !== undefined)));
      } else if (intakeAdded) {
        if (!Object.hasOwn(categories, saved.shelf)) {
          throw new Error('Knihu „' + saved.title + '“ nelze zachovat: v tabulce chybí oddělení ' + saved.shelf + '.');
        }
        books.push({ ...saved, id: nextId++ });
      }
    }
    return { ...previous, categories, books };
  });
  console.log(`Uloženo ${books.length} knih a ${Object.keys(categories).length} oddělení.`);
}
