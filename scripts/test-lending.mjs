import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { lendingFormUrl } from '../dist/pujcovani/form-url.js';
import { config } from '../dist/config.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const catalog = await read('../dist/index.html');
const page = await read('../dist/pujcovani/index.html');
const returnPage = await read('../dist/vraceni/index.html');
const script = await read('../dist/pujcovani/pujcovani.js');
const app = await read('../dist/app.js');
const navigation = await read('../dist/embed-navigation.js');
const staff = await read('../dist/sprava/index.html');
const plugin = await read('../wordpress/moje-knihovna/moje-knihovna.php');

config.pujcovna = {
  formUrl: 'https://docs.google.com/forms/d/e/test/viewform',
  bookEntry: 'entry.461936690',
  loanDateEntry: 'entry.1326796988',
  bookIdEntry: '',
  returnUrl: '',
  qr: false,
};

assert.match(page, /class="site-nav" aria-label="Rychlé odkazy"/);
assert.match(page, /href="\.\/" aria-current="page">Půjčení knih<\/a>/);
assert.match(page, /id="borrow-form"/);
assert.match(page, /id="zapis" class="form-shell"/);
assert.match(page, /src="about:blank"/);
assert.match(page, /id="form-direct"/);
assert.match(page, /id="print-qr"/);
assert.match(page, /data-librarian-link data-staff-section="import" hidden[^>]*>Import knih/);
assert.match(page, /data-embed-link[^>]*>Zobrazit seznam všech knih/);
assert.match(catalog, /data-embed-link href="vraceni\/">Vrácení knih/);
assert.match(page, /data-embed-link href="\.\.\/vraceni\/">Vrácení knih/);
assert.match(returnPage, /aria-current="page">Vrácení knih/);
assert.match(returnPage, /data-librarian-link data-staff-section="vypujcky"[^>]*hidden[^>]*>Správa výpůjček/);
assert.match(returnPage, /data-librarian-link data-staff-section="import" hidden[^>]*>Import knih/);
assert.match(returnPage, /data-staff-section="vypujcky"[^>]*>Zapsat vrácení \(pro knihovníky\)/);

assert.match(script, /getElementById\('prefill-title'\)\.textContent = book/);
assert.doesNotMatch(script, /innerHTML/);
assert.match(script, /lendingFormUrl\(book, new Date\(\), bookId\)/);

// In the evening UTC, the next day may already have started at the library.
const controls = new Map([
  ['borrow-form', {}], ['form-direct', { parentElement: {} }], ['prefill-note', {}], ['prefill-title', {}],
  ['print-qr', { addEventListener() {} }], ['return-link', {}],
]);
runInNewContext(script.replace(/^import .+;\n/gm, ''), {
  URL,
  URLSearchParams,
  location: { search: '?kniha=Silmarillion' },
  config,
  lendingFormUrl: (book, date, bookId) => lendingFormUrl(book, new Date('2026-07-14T22:30:00Z'), bookId),
  document: {
    getElementById: id => controls.get(id),
    querySelectorAll: () => [],
  },
});
const embeddedForm = new URL(controls.get('borrow-form').src);
const directForm = new URL(controls.get('form-direct').href);
assert.equal(embeddedForm.searchParams.get('entry.1326796988'), '2026-07-15');
assert.equal(directForm.searchParams.get('entry.1326796988'), '2026-07-15');
assert.equal(embeddedForm.searchParams.get('entry.461936690'), 'Silmarillion');
assert.equal(directForm.searchParams.has('embedded'), false);

assert.match(app, /new URL\('pujcovani\/', location\.href\)/);
assert.match(app, /searchParams\.set\('kniha', title\)/);
assert.match(app, /url\.hash = 'zapis'/);
assert.match(app, /setBorrowLink\(borrow, book\)/);
assert.match(app, /openDialog\(\$\('loan-dialog'\), link\)/);
assert.match(catalog, /id="loan-frame"/);
assert.match(staff, /id="vypujcky"/);
assert.match(staff, /data-config-link="katalogSheet"[^>]*>Otevřít původní tabulkový katalog/);
assert.match(staff, /data-config-link="spravaVypujcek"[^>]*>Otevřít evidenci v nové kartě/);
assert.match(staff, /id="import"/);

const publicLink = { href: 'https://worker.test/pujcovani/#zapis', dataset: {}, removeAttribute(name) { delete this[name]; } };
const staffLink = { href: 'https://worker.test/pridat', target: '_blank', dataset: { staffSection: 'import' }, removeAttribute(name) { delete this[name]; } };
const returnLink = { href: 'https://docs.google.com/spreadsheets/', target: '_blank', dataset: { staffSection: 'vypujcky' }, removeAttribute(name) { delete this[name]; } };
runInNewContext(navigation.replace(/^import .+;\n/gm, ''), {
  URL,
  URLSearchParams,
  location: new URL('https://worker.test/?embed=1'),
  config: { ...config, theme: 'slonovina', spravaVypujcekUrl: 'https://docs.google.com/spreadsheets/d/test/edit', katalogSheetId: 'test' },
  document: {
    documentElement: { dataset: {} },
    getElementById: () => null,
    body: { classList: { add() {} } },
    querySelectorAll: selector => selector === '[data-librarian-link]' ? [staffLink] : selector === '[data-config-link]' ? [] : [publicLink, staffLink, returnLink],
  },
});
assert.equal(publicLink.href, 'https://worker.test/pujcovani/?embed=1#zapis');
assert.equal(staffLink.href, 'https://worker.test/sprava/?embed=1#import');
assert.equal(staffLink.target, undefined);
assert.equal(returnLink.href, 'https://worker.test/sprava/?embed=1#vypujcky');
assert.equal(returnLink.target, undefined);
assert.doesNotMatch(app, /BORROW_FORM_URL|BORROW_BOOK_ENTRY/);
assert.match(plugin, /\ballow-forms\b/);
assert.match(plugin, /allow-top-navigation-by-user-activation/);

console.log('Půjčování knih: všechny testy prošly.');
