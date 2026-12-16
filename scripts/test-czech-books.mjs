import assert from 'node:assert/strict';
import worker, { parseCbdbDetail, parseCbdbSearch, parseDbkDetail, parseDbkSearch } from '../src/worker.js';

const dbkDetail = parseDbkDetail(`<script type="application/ld+json">{"@type":"Book","name":"Čas prázdných kostelů","isbn":"978-80-7422-761-5","author":[{"name":"Tomáš Halík"}],"publisher":[{"name":"NLN"}],"datePublished":"2020-09-30","image":"https://www.databazeknih.cz/img/books/45_/453400/cas.jpg"}</script><div class='ratValue'>81 <em>%</em></div><i>34 hodnocení</i>`, 'https://www.databazeknih.cz/prehled-knihy/cas-prazdnych-kostelu-453400');
assert.equal(dbkDetail.title, 'Čas prázdných kostelů');
assert.equal(dbkDetail.creators[0], 'Tomáš Halík');
assert.equal(dbkDetail.publisher, 'NLN');
assert.equal(dbkDetail.published, '2020');
assert.equal(dbkDetail.isbn, '978-80-7422-761-5');
assert.equal(dbkDetail.rating, 81);
assert.equal(dbkDetail.votes, 34);

const cbdbDetail = parseCbdbDetail(`<script type="application/ld+json">{"@type":["Product","Book"],"name":"Čas prázdných kostelů","author":[{"name":"Tomáš Halík"}],"datePublished":"2020","image":"https://www.cbdb.cz/books/cas.jpg","aggregateRating":{"ratingCount":"9"}}</script><h1>Čas prázdných kostelů</h1><b>Nakladatelství (rok):</b> <a>NLN</a> - 2020<b>ISBN:</b> 978-80-7422-761-5<a class="profile_rating_percent">98%</a>`, 'https://www.cbdb.cz/kniha-390983-cas-prazdnych-kostelu');
assert.equal(cbdbDetail.title, 'Čas prázdných kostelů');
assert.equal(cbdbDetail.creators[0], 'Tomáš Halík');
assert.equal(cbdbDetail.publisher, 'NLN');
assert.equal(cbdbDetail.published, '2020');
assert.equal(cbdbDetail.isbn, '978-80-7422-761-5');
assert.equal(cbdbDetail.rating, 98);
assert.equal(cbdbDetail.votes, 9);

const dbkSearch = parseDbkSearch(`<img src="https://www.databazeknih.cz/img/books/45_/453400/cas.jpg"><img title='81%' alt='81%'><a class='new' type='book' href='/prehled-knihy/cas-prazdnych-kostelu-453400'>Čas prázdných kostelů</a><br><span class='pozn'>2020, Tomáš Halík</span><hr />`);
assert.equal(dbkSearch[0].title, 'Čas prázdných kostelů');
assert.equal(dbkSearch[0].creators[0], 'Tomáš Halík');
assert.equal(dbkSearch[0].published, '2020');
assert.equal(dbkSearch[0].rating, 81);

// Stránka výsledků hledání ČBDB přes překladovou proxy. H1 je nadpis hledání,
// nesmí se proto zaměnit za název knihy.
const cbdbSearchPage = `<h1>Vyhledávání výrazu Čas prázdných kostelů Halík</h1><table class="textlist"><tbody>
<tr>
  <td class="search_text1 search_col1"><a href="https://www-cbdb-cz.translate.goog/kniha-390983-cas-prazdnych-kostelu?_x_tr_sl=cs&amp;_x_tr_tl=en&amp;_x_tr_hl=en"><img src="/books/cas-prazdnych-kostelu-390983.jpg" alt="Čas prázdných kostelů"></a></td>
  <td class="search_text1 search_col2"><a href="https://www-cbdb-cz.translate.goog/kniha-390983-cas-prazdnych-kostelu?_x_tr_sl=cs&amp;_x_tr_tl=en&amp;_x_tr_hl=en">Čas prázdných kostelů</a></td>
  <td class="search_text1 search_col3"><span class="smaller"></span></td>
  <td class="search_text1"><a href="https://www-cbdb-cz.translate.goog/autor-369-tomas-halik?_x_tr_sl=cs&amp;_x_tr_tl=en&amp;_x_tr_hl=en">Tomáš Halík</a></td>
</tr>
<tr>
  <td class="search_text2 search_col1"><a href="/kniha-217531-krajiny-prostrenych-i-prazdnych-stolu-i"><img src="/books/krajiny-217531.jpg" alt="Krajiny"></a></td>
  <td class="search_text2 search_col2"><a href="/kniha-217531-krajiny-prostrenych-i-prazdnych-stolu-i">Krajiny prostřených i prázdných stolů I.</a></td>
  <td class="search_text2"><a href="/autor-1970-milena-lenderova">Milena Lenderová</a> , <a href="/autor-34214-miroslav-kouba">Miroslav Kouba</a></td>
</tr>
</tbody></table>`;

assert.equal(parseCbdbDetail(cbdbSearchPage, 'https://www.cbdb.cz/hledat?text=cas'), null, 'hledání se nesmí tvářit jako detail knihy');

const cbdbSearch = parseCbdbSearch(cbdbSearchPage);
assert.equal(cbdbSearch.length, 2);
assert.equal(cbdbSearch[0].id, '390983');
assert.equal(cbdbSearch[0].title, 'Čas prázdných kostelů');
assert.equal(cbdbSearch[0].creators[0], 'Tomáš Halík');
assert.equal(cbdbSearch[0].cover, 'https://www.cbdb.cz/books/cas-prazdnych-kostelu-390983.jpg');
assert.equal(cbdbSearch[0].sourceUrl, 'https://www.cbdb.cz/kniha-390983-cas-prazdnych-kostelu');
assert.deepEqual(cbdbSearch[1].creators, ['Milena Lenderová', 'Miroslav Kouba'], 'autoři se nesmí přelévat mezi řádky');
assert.equal(cbdbSearch[1].sourceUrl, 'https://www.cbdb.cz/kniha-217531-krajiny-prostrenych-i-prazdnych-stolu-i');

const librarian = { access: {} };
const notFound = await worker.fetch(new Request('https://example.test/api/dbk-book'), {}, librarian);
assert.equal(notFound.status, 400);
const wrongMethod = await worker.fetch(new Request('https://example.test/api/cbdb-book?q=test', { method: 'POST' }), {}, librarian);
assert.equal(wrongMethod.status, 405);

console.log('Databáze knih a ČBDB: všechny testy prošly.');
