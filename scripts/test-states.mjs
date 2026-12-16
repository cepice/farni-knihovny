import assert from 'node:assert/strict';
import worker, { normalizeBookState, parseStateCsv } from '../src/worker.js';

// Běžné hodnoty ze slovenského/českého zápisu i bez diakritiky.
assert.equal(normalizeBookState('vypůjčeno'), 'borrowed');
assert.equal(normalizeBookState('VYPUJCENO'), 'borrowed');
assert.equal(normalizeBookState('půjčeno'), 'borrowed');
assert.equal(normalizeBookState('ztraceno'), 'lost');
assert.equal(normalizeBookState('ZTRACENA'), 'lost');
assert.equal(normalizeBookState(''), '');
assert.equal(normalizeBookState('vráceno'), '', 'vrácená kniha není stav, znamená dostupná');

const csv = [
  '"ID knihy","Stav","Poznámka"',
  '"3","vypůjčeno",""',
  '"12","ztraceno",""',
  '"","",""',
  '"Čas prázdných kostelů","vypůjčeno","podle názvu"',
  '"Bible","",""',
].join('\r\n');

const states = parseStateCsv(csv);
assert.deepEqual(states.byId, { 3: 'borrowed', 12: 'lost' });
assert.equal(states.byTitle['cas prazdnych kostelu'], 'borrowed');
assert.equal(Object.keys(states.byTitle).length, 1, 'prázdný stav se neukládá');

// Tabulka bez hlavičky nebo s jinými sloupci nesmí nic rozbít.
assert.deepEqual(parseStateCsv(''), { byId: {}, byTitle: {} });
assert.deepEqual(parseStateCsv('a,b\n1,2'), { byId: {}, byTitle: {} });

// Hlavička bez diakritiky i s ní.
const headerless = parseStateCsv('ID knihy,STAV\n7,ztraceno');
assert.deepEqual(headerless.byId, { 7: 'lost' });

const assets = { ASSETS: { fetch: () => new Response('static asset') } };
const protectedAssets = { ...assets, INTAKE_REQUIRE_ACCESS: '1' };
const request = path => new Request('https://example.test' + path);
// Bez přihlášení ukáže stránka přihlášení a API je zavřené.
for (const path of ['/pridat', '/pridat.html', '/pridat/']) {
  const response = await worker.fetch(request(path), protectedAssets);
  assert.equal(response.status, 200, path);
  assert.match(await response.text(), /Heslo knihovny/, path);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
}
for (const path of ['/api/dbk-book', '/api/cbdb-book', '/api/vision-book']) {
  const response = await worker.fetch(request(path), protectedAssets);
  assert.equal(response.status, 401, path);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
}
const intake = await worker.fetch(request('/pridat.html'), protectedAssets, { access: {} });
assert.equal(await intake.text(), 'static asset');
assert.equal(intake.headers.get('Content-Security-Policy'), "frame-ancestors 'none'");
assert.equal(intake.headers.get('Cache-Control'), 'private, no-store');
assert.equal(await (await worker.fetch(request('/pridat.html'), assets)).text(), 'static asset');
assert.equal(await (await worker.fetch(request('/?embed=1'), protectedAssets)).text(), 'static asset');
const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = async () => new Response(csv);
  const response = await worker.fetch(request('/api/book-states'), protectedAssets);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), states);
} finally {
  globalThis.fetch = originalFetch;
}

console.log('Stavy knih: všechny testy prošly.');
