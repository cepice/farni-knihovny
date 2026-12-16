import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const catalog = await read('../dist/index.html');
const page = await read('../dist/pujcovani/index.html');
const returnPage = await read('../dist/vraceni/index.html');
const script = await read('../dist/pujcovani/pujcovani.js');
const app = await read('../dist/app.js');
const plugin = await read('../wordpress/moje-knihovna/moje-knihovna.php');
const configSource = await read('../dist/config.js');

assert.match(page, /class="site-nav" aria-label="Rychlé odkazy"/);
assert.match(page, /href="\.\/" aria-current="page">Půjčení knih<\/a>/);
assert.match(page, /id="borrow-form"/);
assert.match(page, /id="zapis" class="form-shell"/);
assert.match(page, /id="borrow-form"/);
assert.match(page, /id="form-direct"/);
assert.match(page, /src="about:blank"/);
assert.match(page, /data-librarian-link data-intake-link hidden[^>]*>Import knih/);
assert.match(page, /data-embed-link[^>]*>Zobrazit seznam všech knih/);
assert.match(catalog, /data-return-link href="vraceni\/">Vrácení knih/);
assert.match(page, /data-embed-link href="\.\.\/vraceni\/">Vrácení knih/);
assert.match(returnPage, /aria-current="page">Vrácení knih/);
assert.match(returnPage, /Zapsat vrácení \(pro knihovníky\)/);

assert.match(script, /searchParams\.set\('embedded', 'true'\)/);
assert.match(configSource, /bookEntry:/);
assert.match(configSource, /loanDateEntry:/);
assert.match(script, /import \{ config \} from '\.\.\/config\.js'/);
assert.match(script, /bookIdEntry: BOOK_ID_ENTRY/);
assert.match(script, /getElementById\('prefill-title'\)\.textContent = book/);
assert.match(script, /querySelectorAll\('\[data-librarian-link\]'\)/);
assert.doesNotMatch(script, /link\.target = '_top'/);
assert.match(script, /link\.target = '_blank'/);
assert.doesNotMatch(script, /innerHTML/);

// In the evening UTC, the next day may already have started at the library.
const controls = new Map([
  ['borrow-form', {}], ['form-direct', {}], ['prefill-note', {}], ['prefill-title', {}],
  ['print-qr', { addEventListener() {} }],
  ['return-link', {}],
]);
runInNewContext(script.replace(/^import .*$/m, ''), {
  config: {
    pujcovna: {
      formUrl: 'https://docs.google.com/forms/d/e/test/viewform',
      bookEntry: 'entry.461936690',
      loanDateEntry: 'entry.1326796988',
      bookIdEntry: '',
      returnUrl: '',
    },
  },
  URL,
  URLSearchParams,
  location: { search: '?kniha=Silmarillion' },
  Date: class extends Date {
    constructor() {
      super('2026-07-14T22:30:00Z');
    }
  },
  document: {
    documentElement: { dataset: {} },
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

assert.match(app, /new URL\('pujcovani\/index\.html', location\.href\)/);
assert.match(app, /if \(isEmbed\) \{\s*link\.target = '_blank';/);
assert.match(app, /searchParams\.set\('kniha', tidyTitle\(book\.title\)\)/);
assert.match(app, /url\.hash = 'zapis'/);
assert.match(app, /setBorrowLink\(borrow, book\)/);
assert.match(app, /querySelectorAll\('\[data-librarian-link\]'\)/);
assert.doesNotMatch(app, /link\.target = '_top'/);
assert.match(app, /link\.target = '_blank'/);
assert.doesNotMatch(app, /BORROW_FORM_URL|BORROW_BOOK_ENTRY/);
assert.match(plugin, /\ballow-forms\b/);
assert.match(plugin, /allow-top-navigation-by-user-activation/);

console.log('Půjčování knih: všechny testy prošly.');
