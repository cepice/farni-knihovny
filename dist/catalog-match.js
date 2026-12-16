// Kontrola záznamů před převzetím odkazu, obálky či hodnocení.
import { plain } from './discovery.js';
import { normalizeIsbn } from './isbn.js';

const volumeLabel = '(?:díl|dil|svazek|část|cast)';
const number = '(\\d+|[IVXLCDM]+)';
const volumePatterns = [
  new RegExp('(?:^|[\\s.,])' + volumeLabel + '\\s+' + number + '(?=$|[\\s.,:])', 'i'),
  new RegExp('(?:^|[\\s.,])' + number + '\\.?\\s+' + volumeLabel + '(?=$|[\\s.,:])', 'i'),
  /\.\s*([IVX]+)\.(?=[\s,.:]|$)/i,
];
const romans = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };

const text = value => plain(String(value ?? '').replace(/[Łł]/g, character => character === 'Ł' ? 'L' : 'l'));
const yearOf = value => String(value ?? '').match(/\b\d{4}\b/)?.[0];
const main = value => String(value ?? '').split(/\s*:\s*|\s+=\s+/)[0];

function volumeOf(value) {
  for (const pattern of volumePatterns) {
    const match = String(value ?? '').match(pattern);
    if (!match) continue;
    if (/^\d+$/.test(match[1])) return Number(match[1]);
    const parts = [...match[1].toUpperCase()].map(character => romans[character]);
    return parts.reduce((sum, part, index) => sum + (part < parts[index + 1] ? -part : part), 0);
  }
  return null;
}

function titleOf(value) {
  let title = main(value);
  for (const pattern of volumePatterns) title = title.replace(pattern, ' ');
  return text(title);
}

// Papežové jsou v katalogu vedeni pod jménem úřadu, databáze je ale často
// uvádějí pod občanským jménem. Bez této mapy by se tituly nespárovaly.
const authorAliases = {
  'benedikt xvi': ['joseph', 'ratzinger'],
  'ratzinger joseph': ['joseph', 'ratzinger'],
  'jan pavel ii': ['karol', 'wojtyla'],
  'wojtyla karol': ['karol', 'wojtyla'],
};

function authorWords(value) {
  const normalized = text(String(value ?? '').split(/\s+a\s+|&|;/i)[0]);
  if (/^(?:neznamy|neuveden|kolektiv|redakce)(?: |$)/.test(normalized)) return [];
  const words = normalized.split(' ').filter(word =>
    word && !/^(?:ed|edd|kol|svaty|svata|papez|dr|mgr|phdr|thdr)$/.test(word));
  const base = words.join(' ');
  if (authorAliases[base]) return authorAliases[base];
  return words;
}

export function matchesCatalogRecord(book, candidate) {
  const title = titleOf(book.title);
  if (!title || title !== titleOf(candidate.title) || volumeOf(book.title) !== volumeOf(candidate.title)) return false;

  const isbn = normalizeIsbn(book.isbn);
  const candidateIsbn = normalizeIsbn(candidate.isbn);
  if (isbn && candidateIsbn && isbn === candidateIsbn) return true;

  const author = authorWords(book.author);
  const otherAuthor = new Set(authorWords(candidate.author));
  const year = yearOf(book.year);
  const sameYear = Boolean(year && year === yearOf(candidate.year));
  if (author.length) {
    if (!author.every(word => otherAuthor.has(word) || (word.length === 1 && [...otherAuthor].some(name => name.startsWith(word))))) return false;
    return author.filter(word => word.length > 1).length >= 2 || sameYear;
  }

  // U anonymních titulů je nutná přesná shoda úplného názvu a stejného roku.
  return sameYear && !otherAuthor.size && text(book.title) === text(candidate.title);
}

export function hasReaderRating(record) {
  return record?.rating > 0 || (record?.rating === 0 && record.votes > 0);
}

export function needsCbdbFallback(record, cbdb) {
  return !record?.slug || (Boolean(cbdb.cover) && (!record.cover || (record.otherEdition && cbdb.sameYear))) ||
    (!hasReaderRating(record) && hasReaderRating(cbdb));
}
