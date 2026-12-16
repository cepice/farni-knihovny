import assert from 'node:assert/strict';
import { isbn10To13, isValidIsbn10, isValidIsbn13, normalizeIsbn } from '../dist/isbn.js';

assert.equal(isValidIsbn13('9780140449136'), true);
assert.equal(isValidIsbn13('9780140449137'), false);
assert.equal(isValidIsbn13('8591234567890'), false);
assert.equal(isValidIsbn10('0140449132'), true);
assert.equal(isValidIsbn10('0140449133'), false);
assert.equal(isbn10To13('0140449132'), '9780140449136');
assert.equal(normalizeIsbn('ISBN 978-80-255-0224-2'), '9788025502242');
assert.equal(normalizeIsbn('978-0-14-044913-6'), '9780140449136');
assert.equal(normalizeIsbn('0-14-044913-2'), '9780140449136');
assert.equal(normalizeIsbn('978014044913612345'), '9780140449136');
assert.equal(normalizeIsbn('123456789012'), '');
assert.equal(normalizeIsbn(''), '');

console.log('ISBN: všechny testy prošly.');
