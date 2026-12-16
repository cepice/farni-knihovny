import assert from 'node:assert/strict';
import { assessOcr, extractBookFromText, findIsbn, isPlausibleTitle, pickBestOcr } from '../dist/ocr-book.js';

const titlePage = extractBookFromText('Vydalo Nakladatelství Example, 2024\nMOJE KNIHA\nJan Novák\nISBN 978-80-255-0224-2');
assert.equal(titlePage.title, 'MOJE KNIHA');
assert.equal(titlePage.author, 'Jan Novák');
assert.equal(titlePage.publisher, 'Example');
assert.equal(titlePage.year, '2024');
assert.equal(titlePage.isbn, '9788025502242');
assert.equal(titlePage.ok, true);

const explicit = extractBookFromText('Název: Cesta domů\nAutor: Marie Svobodová\nNakladatel: Město\n1998');
assert.equal(explicit.title, 'Cesta domů');
assert.equal(explicit.author, 'Marie Svobodová');
assert.equal(explicit.publisher, 'Město');
assert.equal(explicit.year, '1998');

const spine = extractBookFromText('KRÁTKÉ PŘÍBĚHY\nPetr Dvořák\n');
assert.equal(spine.title, 'KRÁTKÉ PŘÍBĚHY');
assert.equal(spine.author, 'Petr Dvořák');

const empty = extractBookFromText('12345\n© 2020\n');
assert.equal(empty.title, '');
assert.equal(empty.ok, false);
assert.equal(empty.isbn, '');

// Skutečný výstup OCR z fotografie obalu „Čas prázdných kostelů“.
const cover = extractBookFromText([
  'TomášHalík',
  'ZZ | ČAS PRÁZDNÝCH',
  '',
  'o KOSTELŮ',
  '4 fl A S',
  'V a Ý | /',
  '',
  '17 NN',
  'AP «',
].join('\n'));
assert.equal(cover.ok, true);
assert.equal(cover.title, 'ČAS PRÁZDNÝCH KOSTELŮ');
assert.equal(cover.author, 'Tomáš Halík');

// Skutečný výstup OCR z fotografie šesti knih na polici: nic použitelného.
const shelfLines = [
  'un —— p ny',
  'ž „= ke AN zadá | “ *',
  'M + ee k). ros mv Státem) S kov: -„CXmně',
  '< l E 3 victětěch a 2- -OD „MA',
  'NSA RÁ | Ý okny ca A náledí )',
];
const shelf = extractBookFromText(shelfLines.join('\n'));
assert.equal(shelf.title, '');
assert.equal(shelf.ok, false);
const shelfAssess = assessOcr(shelfLines.join('\n'), { confidence: 19 });
assert.equal(shelfAssess.multiple, false);
assert.equal(shelfAssess.readable, false);
assert.equal(shelfAssess.candidate.ok, false);
// I když OCR hlásí vysokou jistotu, šum z police se nesmí stát návrhem.
const confidentShelf = assessOcr(shelfLines.join('\n'), { confidence: 55 });
assert.equal(confidentShelf.readable, false);
assert.equal(confidentShelf.candidate.title, '');

// Fotka obrazovky se zprávou o neúspěšném ověření nesmí vypadat jako kniha.
const uiShot = extractBookFromText('Ověření se nezdařilo\nŘešení potíží GLOUDTARE\nSoukromí Nápověda\nPřihlásit se\nZpět do katalogu');
assert.equal(uiShot.title, '');
assert.equal(uiShot.author, '');
assert.equal(uiShot.ok, false);

// Název rozdělený na dva řádky se spojí, i když druhé slovo je delší.
const splitTitle = extractBookFromText('FARNÍ\nKNIHOVNA');
assert.equal(splitTitle.title, 'FARNÍ KNIHOVNA');

// Běžný název s jedním krátkým slovem zůstává použitelný.
assert.equal(isPlausibleTitle('Jak se žije'), true);
assert.equal(isPlausibleTitle('AN zadá'), false);
assert.equal(isPlausibleTitle('NSA RÁ Ý okny ca A náledí'), false);

// Velká police: desítky řádků textu znamenají víc knih, ne jednu.
const crowded = Array.from({ length: 40 }, (_, index) => 'Název knihy číslo ' + index).join('\n');
assert.equal(assessOcr(crowded, { confidence: 60 }).multiple, true);
assert.equal(assessOcr(crowded, { confidence: 60 }).readable, false);

// Běžný obal: jedno použitelné čtení.
const readable = assessOcr(['TomášHalík', 'ČAS PRÁZDNÝCH', 'KOSTELŮ'].join('\n'), { confidence: 38 });
assert.equal(readable.readable, true);
assert.equal(readable.candidate.author, 'Tomáš Halík');

// ISBN se najde i tam, kde OCR spletlo číslice za podobná písmena.
assert.equal(findIsbn('ISBN 978-80-255-0224-2'), '9788025502242');
assert.equal(findIsbn('ISBN 978-80-255-0224-Z'), '9788025502242');
assert.equal(findIsbn('978 80 255 O224 2'), '9788025502242');
assert.equal(findIsbn('ISBN 0-3O6-4O615-2'), '9780306406157');
assert.equal(findIsbn('náhodné číslo 1234 5678 9012 3456'), '');

// Z více pokusů OCR vyhraje použitelný text před nesmyslem s vysokou jistotou.
const best = pickBestOcr([
  { text: 'NSA RÁ Ý okny ca A náledí', confidence: 80 },
  { text: 'ČAS PRÁZDNÝCH KOSTELŮ\nTomáš Halík', confidence: 42 },
]);
assert.equal(best.best.text, 'ČAS PRÁZDNÝCH KOSTELŮ\nTomáš Halík');
// Když je použitelný jen jeden, bere se podle jistoty.
const fallback = pickBestOcr([
  { text: '', confidence: 10 },
  { text: 'krátký text', confidence: 40 },
]);
assert.equal(fallback.best.confidence, 40);

console.log('OCR: všechny testy prošly.');
