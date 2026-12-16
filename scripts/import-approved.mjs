// Importuje schválené návrhy z nástroje dist/pridat.html.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { normalizeIsbn } from '../dist/isbn.js';
import { findMatchingEditions, httpsUrl } from '../dist/intake-match.js';
import { editCatalog } from './catalog-file.mjs';

const inputPath = process.argv[2];
const dryRun = process.argv.includes('--dry');
if (!inputPath) {
  console.error('Použití: node scripts/import-approved.mjs <soubor.json> [--dry]');
  process.exit(1);
}

const catalogPath = fileURLToPath(new URL('../dist/catalog.json', import.meta.url));
const payload = JSON.parse(await readFile(inputPath, 'utf8'));
if (!Array.isArray(payload?.books)) throw new Error('Soubor neobsahuje pole books.');

const textFields = ['title', 'author', 'edition', 'publisher', 'city', 'year', 'shelf'];
const occurrences = new Map();
const importedAt = new Date().toISOString();
const stats = { added: 0, increased: 0, skipped: 0 };

function entryKey(entry, book) {
  const id = typeof entry.proposalId === 'string' ? entry.proposalId.trim() : '';
  if (id && id.length <= 180) return 'proposal:' + id;
  if (payload.version >= 2 || entry.proposalId != null) throw new Error('Návrh nemá platné ID.');

  // Starší export neobsahuje ID návrhu. Rozlišíme i totožné položky v jednom souboru.
  const fingerprint = createHash('sha256').update(JSON.stringify(book)).digest('hex');
  const occurrence = (occurrences.get(fingerprint) || 0) + 1;
  occurrences.set(fingerprint, occurrence);
  return 'legacy:' + fingerprint + ':' + occurrence;
}

await editCatalog(catalogPath, { dryRun }, catalog => {
  if (!catalog) throw new Error('Katalog chybí.');
  const { books } = catalog;
  const applied = new Set(catalog.appliedIntake || []);
  let nextId = books.reduce((max, book) => Math.max(max, Number(book.id) || 0), 0) + 1;

  for (const entry of payload.books) {
    if (!entry || typeof entry !== 'object') throw new Error('Neplatná položka exportu.');
    const book = Object.fromEntries(textFields.map(field => [field, String(entry[field] ?? '').trim()]));
    book.isbn = normalizeIsbn(entry.isbn);
    book.copies = Math.max(1, Math.min(99, Math.floor(Number(entry.copies) || 1)));
    book.coverUrl = httpsUrl(entry.coverUrl);
    const key = entryKey(entry, book);
    if (applied.has(key)) {
      stats.skipped++;
      continue;
    }
    if (!book.title) throw new Error('Položka bez názvu nemůže být importována.');
    if (!Object.hasOwn(catalog.categories, book.shelf)) throw new Error('Neznámé oddělení u knihy „' + book.title + '“.');
    if (entry.isbn && !book.isbn) throw new Error('Chybné ISBN u knihy „' + book.title + '“.');
    if (entry.coverUrl && !book.coverUrl) throw new Error('Neplatná adresa obálky u knihy „' + book.title + '“.');

    const matches = findMatchingEditions(books, book);
    if (matches.length > 1) {
      throw new Error('Kniha „' + book.title + '“ odpovídá více záznamům. Před importem zkontrolujte katalog.');
    }
    const [existing] = matches;
    if (entry.duplicateId != null && !existing) {
      throw new Error('U knihy „' + book.title + '“ se nepotvrdila dříve navržená duplicita. Ověřte ji v katalogu a opakujte export.');
    }
    if (existing) {
      existing.copies = (Number(existing.copies) || 1) + book.copies;
      if (book.isbn && !existing.isbn) existing.isbn = book.isbn;
      if (book.coverUrl && !existing.coverUrl) existing.coverUrl = book.coverUrl;
      existing.lastIntakeAt = importedAt;
      stats.increased++;
    } else {
      if (!book.isbn) delete book.isbn;
      if (!book.coverUrl) delete book.coverUrl;
      books.push({ id: nextId++, ...book, intakeAdded: true, ...(entry.source ? { source: entry.source } : {}) });
      stats.added++;
    }
    applied.add(key);
  }

  return stats.added || stats.increased ? { ...catalog, books, appliedIntake: [...applied] } : null;
});

console.log((dryRun ? 'Suchý běh' : 'Import dokončen') + ': nové knihy ' + stats.added +
  ', navýšení výtisků ' + stats.increased + ', dříve importované položky ' + stats.skipped + '.');
