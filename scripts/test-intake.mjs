import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findExistingEdition, findMatchingEditions, findSimilarEditions } from '../dist/intake-match.js';
import { suggestIntakeShelf } from '../dist/intake-shelf.js';

const base = { id: 3, title: 'Příběhy. II. díl', author: 'Novák, Jan', year: '2010', shelf: '1', isbn: '9780306406157' };
assert.equal(findExistingEdition([base], { ...base, isbn: '', author: 'Jan Novák' }), base);
assert.equal(findExistingEdition([base], { ...base, isbn: '9780306406164' }), undefined);
assert.equal(findExistingEdition([base], { ...base, isbn: '', title: 'Příběhy. I. díl' }), undefined);
assert.equal(findExistingEdition([base], { ...base, isbn: '', author: '' }), undefined);
assert.deepEqual(findMatchingEditions([base], { isbn: '0-306-40615-2' }), [base]);
assert.deepEqual(findMatchingEditions([base, { ...base, id: 8 }], { isbn: base.isbn }).map(book => book.id), [3, 8]);

assert.deepEqual(findSimilarEditions([base], { ...base, isbn: '', publisher: 'Jiné nakladatelství' }), [base]);
assert.deepEqual(findSimilarEditions([base], { ...base, isbn: '', year: '2011' }), [base]);
assert.deepEqual(findSimilarEditions([base], { title: base.title, author: '' }), [base]);
assert.deepEqual(findSimilarEditions([base], { ...base, author: 'Jiný autor' }), []);
assert.deepEqual(findSimilarEditions([base], { ...base, title: 'Příběhy. I. díl' }), []);

const categories = { 1: 'Bible', 2: 'Dětské Bible', 18: 'Čeští a moravští svatí', 21: 'Halík, T.' };
assert.equal(suggestIntakeShelf(categories, { title: 'Bible pro děti' }), '2');
assert.equal(suggestIntakeShelf(categories, { title: 'Svatý Václav – životopis' }), '18');
assert.equal(suggestIntakeShelf(categories, { title: 'Nová kniha', author: 'Halík, Tomáš' }), '21');
assert.equal(suggestIntakeShelf(categories, { title: 'Bible pro děti' }, base), '1');
assert.equal(suggestIntakeShelf(categories, { title: 'Obyčejný příběh' }), '');
assert.equal(suggestIntakeShelf({}, { title: 'Bible pro děti' }), '');

const scratch = await mkdtemp(path.join(os.tmpdir(), 'farni-intake-'));
const root = fileURLToPath(new URL('..', import.meta.url));
try {
  await mkdir(path.join(scratch, 'scripts'));
  await mkdir(path.join(scratch, 'dist'));
  for (const file of [
    'scripts/catalog-file.mjs', 'scripts/import-approved.mjs', 'scripts/import.mjs',
    'scripts/import-catalog-rows.mjs', 'scripts/import-sheet.mjs', 'dist/config.js', 'dist/intake-match.js', 'dist/isbn.js',
  ]) {
    await cp(path.join(root, file), path.join(scratch, file));
  }
  const file = path.join(scratch, 'dist', 'catalog.json');
  const save = (name, value) => writeFile(path.join(scratch, name), JSON.stringify(value));
  const state = async () => JSON.parse(await readFile(file, 'utf8'));
  const run = (...args) => execFileSync(process.execPath, args, {
    cwd: scratch, encoding: 'utf8', env: { ...process.env, NODE_NO_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const added = { proposalId: 'new-title', title: 'Nový titul', shelf: '1', copies: 1, coverUrl: 'https://example.test/cover.jpg' };
  const copy = { ...base, proposalId: 'new-copy', duplicateId: 100, copies: 1 };
  const latest = { proposalId: 'later-title', title: 'Další titul', shelf: '1', copies: 1 };
  const old = { title: 'Starší export', shelf: '1' };
  const invalid = { ...added, proposalId: 'invalid', shelf: '99' };

  await save('dist/catalog.json', { categories: { 1: 'Bible' }, books: [base], info: 'zůstává' });
  await save('v2.json', { version: 2, books: [added, copy] });
  run('scripts/import-approved.mjs', 'v2.json', '--dry');
  assert.equal((await state()).books.length, 1);
  assert.equal((await state()).appliedIntake, undefined);
  run('scripts/import-approved.mjs', 'v2.json');
  run('scripts/import-approved.mjs', 'v2.json');
  await save('overlap.json', { version: 2, books: [latest, added, copy] });
  run('scripts/import-approved.mjs', 'overlap.json');
  assert.equal((await state()).books.length, 3);
  assert.equal((await state()).books[0].copies, 2);
  assert.equal((await state()).books[1].coverUrl, added.coverUrl);
  assert.equal((await state()).info, 'zůstává');

  await save('v1.json', { version: 1, books: [old, old] });
  run('scripts/import-approved.mjs', 'v1.json');
  run('scripts/import-approved.mjs', 'v1.json');
  assert.equal((await state()).books.filter(book => book.title === old.title).length, 2);

  await save('invalid.json', { version: 2, books: [{ ...added, proposalId: 'before-error' }, invalid] });
  const before = await readFile(file, 'utf8');
  assert.throws(() => run('scripts/import-approved.mjs', 'invalid.json'), /Neznámé oddělení/);
  assert.equal(await readFile(file, 'utf8'), before);

  await save('source.json', [[base.author, base.title, '', '', '', base.year, base.shelf, '', '1', 'Bible']]);
  await writeFile(path.join(scratch, 'mock-sheet.mjs'), `
    import { readFile } from 'node:fs/promises';
    globalThis.fetch = async () => new Response(await readFile('source.csv'));
  `);
  const sheetCsv = path.join(scratch, 'source.csv');
  const runSheet = () => run('--import', './mock-sheet.mjs', 'scripts/import-sheet.mjs');
  await writeFile(sheetCsv, `Poznámka\r\nZáhlaví\r\n,"${base.author}","${base.title}",,,,${base.year},${base.shelf},,1,Bible\r\n`);
  for (const importSource of [() => run('scripts/import.mjs', 'source.json'), runSheet]) {
    importSource();
    run('scripts/import-approved.mjs', 'v2.json');
    const restored = await state();
    assert.equal(restored.books.length, 5);
    assert.equal(restored.books[0].copies, 2);
    assert.equal(restored.books.find(book => book.title === added.title).coverUrl, added.coverUrl);
    assert.equal(restored.appliedIntake.length, 5);
  }
  const beforeEmptySheet = await readFile(file, 'utf8');
  await writeFile(sheetCsv, 'Poznámka\r\nZáhlaví\r\n');
  assert.throws(runSheet, /neobsahuje žádné knihy/);
  assert.equal(await readFile(file, 'utf8'), beforeEmptySheet);

  const ambiguous = { ...base, id: 8, isbn: '' };
  await save('dist/catalog.json', { categories: { 1: 'Bible' }, books: [base, ambiguous] });
  await save('ambiguous.json', { version: 2, books: [added, { ...copy, isbn: '' }] });
  const beforeAmbiguous = await readFile(file, 'utf8');
  assert.throws(() => run('scripts/import-approved.mjs', 'ambiguous.json'), /odpovídá více záznamům/);
  assert.equal(await readFile(file, 'utf8'), beforeAmbiguous);

  const otherEdition = { ...copy, isbn: '9780306406164', year: '2011', duplicateId: undefined };
  await save('other-edition.json', { version: 2, books: [otherEdition] });
  run('scripts/import-approved.mjs', 'other-edition.json');
  assert.equal((await state()).books.at(-1).year, '2011');
} finally {
  await rm(scratch, { recursive: true, force: true });
}
console.log('Import: opakování, starší export, přerušení a obnova katalogu prošly.');
