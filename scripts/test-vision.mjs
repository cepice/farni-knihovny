import assert from 'node:assert/strict';
import worker, { normalizeVisionBook, parseVisionContent } from '../src/worker.js';

const normalized = normalizeVisionBook({
  title: '  Moje   kniha ',
  author: 'Jan Novák',
  year: 2024,
  confidence: 1.8,
  note: 'Čitelné',
  ignored: 'x',
});
assert.equal(normalized.title, 'Moje kniha');
assert.equal(normalized.author, 'Jan Novák');
assert.equal(normalized.year, '2024');
assert.equal(normalized.confidence, 1);
assert.equal(normalized.ignored, undefined);

assert.equal(parseVisionContent('```json\n{"title":"Cesta domů","confidence":0.82}\n```')?.title, 'Cesta domů');
assert.equal(parseVisionContent([{ type: 'text', text: '{"title":"Hřbet"}' }])?.title, 'Hřbet');
assert.equal(parseVisionContent('Neplatná odpověď'), null);
assert.equal(parseVisionContent(''), null);

const librarian = { access: {} };
const unconfigured = await worker.fetch(new Request('http://localhost/api/vision-book', { method: 'POST', body: '{}' }), {}, librarian);
assert.equal(unconfigured.status, 200);
assert.equal((await unconfigured.json()).configured, false);

const request = (method, token, body) => new Request('http://localhost/api/vision-book', {
  method, headers: { 'x-intake-token': token }, body,
});
const configured = {
  VISION_API_URL: 'https://example.test/v1',
  VISION_API_KEY: 'test-key',
  VISION_MODEL: 'test-model',
  VISION_ACCESS_TOKEN: 'test-token',
};
const unavailable = await worker.fetch(request('GET', 'test-token'), {}, librarian);
assert.equal((await unavailable.json()).configured, false);
// Bez přihlášení knihovníka je chráněné API zavřené, i když je Access zapnutý.
assert.equal((await worker.fetch(request('GET', 'test-token'), { ...configured, INTAKE_REQUIRE_ACCESS: '1' })).status, 401);
assert.equal((await worker.fetch(request('GET', ''), configured, librarian)).status, 401);
const ready = await worker.fetch(request('GET', 'test-token'), configured, librarian);
assert.deepEqual(await ready.json(), { configured: true });
assert.equal((await worker.fetch(request('POST', '', '{}'), configured, librarian)).status, 401);
assert.equal((await worker.fetch(request('POST', 'test-token', 'null'), configured, librarian)).status, 400);

console.log('Vision endpoint: všechny testy prošly.');
