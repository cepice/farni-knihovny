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
