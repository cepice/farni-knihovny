import { normalizeIsbn } from './isbn.js';

function normalize(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

function normalizedAuthor(value) {
  return normalize(value).split(' ').sort().join(' ');
}

const yearOf = value => String(value ?? '').match(/\b\d{4}\b/)?.[0];

export function findMatchingEditions(books, proposal) {
  const isbn = normalizeIsbn(proposal.isbn);
  if (isbn) {
    const matches = books.filter(book => normalizeIsbn(book.isbn) === isbn);
    if (matches.length) return matches;
  }

  const title = normalize(proposal.title);
  const author = normalizedAuthor(proposal.author);
  const year = yearOf(proposal.year);
  if (!title || !author || !year) return [];

  return books.filter(book => {
    if (normalize(book.title) !== title || normalizedAuthor(book.author) !== author ||
        yearOf(book.year) !== year) return false;
    const existingIsbn = normalizeIsbn(book.isbn);
    if (isbn && existingIsbn && isbn !== existingIsbn) return false;
    return ['publisher', 'edition', 'city'].every(field =>
      !proposal[field] || !book[field] || normalize(proposal[field]) === normalize(book[field]));
  });
}

export function findExistingEdition(books, proposal) {
  const matches = findMatchingEditions(books, proposal);
  return matches.length === 1 ? matches[0] : undefined;
}

export function findSimilarEditions(books, proposal) {
  const title = normalize(proposal.title);
  const author = normalizedAuthor(proposal.author);
  if (!title) return [];
  return books.filter(book => {
    if (normalize(book.title) !== title) return false;
    const otherAuthor = normalizedAuthor(book.author);
    return !author || !otherAuthor || author === otherAuthor;
  });
}

export function httpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}
