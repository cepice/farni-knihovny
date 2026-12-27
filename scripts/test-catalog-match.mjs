import assert from 'node:assert/strict';
import { matchesCatalogRecord as matches, needsCbdbFallback } from '../dist/catalog-match.js';
import { verifiedBooks } from '../dist/book-records.js';
import { cbdbBooks } from '../dist/cbdb.js';
import { externalBooks } from '../dist/external-books.js';

const volume = { title: 'Humor za kostelem. III. díl', author: 'Jílek, Ladislav', year: '1998' };
assert.equal(matches(volume, { title: 'Humor za kostelem I. díl', author: 'Ladislav Jílek', year: '1998' }), false);
assert.equal(matches(volume, { title: 'Humor za kostelem – díl 3', author: 'Ladislav Jílek', year: '1998' }), true);
assert.equal(matches({ title: 'Život patriarchu Jozefa' }, { title: 'Život', author: 'Terezie od Ježíše' }), false);
assert.equal(matches({ title: 'Modlitby básníků', author: 'Janoušková, Anděla' }, { title: 'Modlitby', author: 'Anděla Janoušková' }), false);
assert.equal(matches({ title: 'Písmo sväté : Nová Zmluva', year: '1995' }, { title: 'Písmo svaté v obrazech', year: '1995' }), false);
assert.equal(matches({ title: 'Kronika města', year: '1990' }, { title: 'Kronika města', year: '1991' }), false);
assert.equal(matches({ title: 'Kronika města', year: '1990' }, { title: 'Kronika města', year: '1990' }), true);
// Papež úřad versus občanské jméno v databázi.
assert.equal(matches({ title: 'Bůh a svět: víra a život v naší době', author: 'Benedikt XVI., papež', year: '2003' },
  { title: 'Bůh a svět', author: 'Joseph Ratzinger', year: '2003' }), true);
assert.equal(matches({ title: 'Znamenie, ktorému budú odporovať', author: 'Jan Pavel II., svatý', year: '1987' },
  { title: 'Znamenie, ktorému budú odporovať', author: 'Karol Wojtyła', year: '1987' }), true);
assert.equal(matches({ title: 'Tvář svaté Panny', author: 'František od Panny Marie' },
  { title: 'Tvář svaté Panny', author: 'František od Panny Marie' }), true);
// Datové kontroly běží jen na knihovně, která má vlastní záznamy.
const jezis = verifiedBooks['Ježíš Nazaretský|Benedikt XVI., papež|2007'];
const jezis2 = verifiedBooks['Ježíš Nazaretský. Díl II., Od vjezdu do Jeruzaléma do zmrtvýchvstání|Benedikt XVI., papež|2011'];
if (jezis && jezis2) assert.notEqual(jezis.slug, jezis2.slug);
assert.ok(!Object.keys(cbdbBooks).some(key => key.startsWith('Dary Ducha Ježíšova.')));
assert.equal(needsCbdbFallback({ slug: 'kniha-1', rating: 0 }, { cover: 'cover', rating: 80 }), true);
assert.equal(needsCbdbFallback({ slug: 'kniha-1', cover: 'cover', rating: 80 }, { cover: 'backup', rating: 70 }), false);
assert.ok(Object.entries(externalBooks).every(([key, entry]) =>
  typeof entry.source === 'string' && entry.source && /^https:\/\//.test(entry.url) && key.split('|').length === 3),
  'externí odkazy musí mít zdroj, HTTPS adresu a platný klíč');
console.log('Párování katalogu: názvy, díly a záložní obálky ověřeny.');

import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Každý scénář zapisuje pouze do vlastní dočasné kopie katalogu.
const fixture = await mkdtemp(join(tmpdir(), 'catalog-isbn-'));
try {
  const book = { title: 'Test', author: 'Jan Test', year: '2001', isbn: '9780306406157' };
  const key = 'Test|Jan Test|2001';
  const cases = [
    ['9780140328721', false, false],
    ['9780140328721', true, true],
    ['0306406152', false, true],
    ['', false, true],
  ];
  for (const [index, [isbn, approved, expectCover]] of cases.entries()) {
    const dir = join(fixture, String(index));
    const save = (file, data) => writeFile(join(dir, file), JSON.stringify(data));
    await mkdir(join(dir, '.cbdb', 'covers'), { recursive: true });
    await save('package.json', { type: 'module' });
    for (const file of ['scripts/apply-cbdb.mjs', 'dist/catalog-match.js', 'dist/discovery.js', 'dist/isbn.js']) {
      await cp(new URL('../' + file, import.meta.url), join(dir, file));
    }
    await writeFile(join(dir, 'dist/cbdb.js'), 'export const cbdbBooks = {};');
    await save('dist/catalog.json', { books: [book] });
    await save('.cbdb/results.json', { entries: { [key]: { ...book, isbn, id: 1, cover: 'sample.jpg', rating: 81, sameYear: true } } });
    await save('.cbdb/approvals.json', { approved: approved ? [key] : [] });
    await save('.cbdb/covers/vision.json', { 1: { verdict: 'match', seenTitle: book.title } });
    await import(pathToFileURL(join(dir, 'scripts/apply-cbdb.mjs')).href);
    const output = await readFile(join(dir, 'dist/cbdb.js'), 'utf8');
    assert.equal(output.includes('sample.jpg'), expectCover);
    assert.ok(output.includes('rating: 81'));
  }
} finally {
  await rm(fixture, { recursive: true, force: true });
}
