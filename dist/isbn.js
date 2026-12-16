export function isValidIsbn13(value) {
  const isbn = String(value || '').replace(/[^0-9]/g, '');
  if (!/^97[89]\d{10}$/.test(isbn)) return false;
  const sum = [...isbn].reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
  return sum % 10 === 0;
}

export function isValidIsbn10(value) {
  const isbn = String(value || '').toUpperCase().replace(/[^0-9X]/g, '');
  if (!/^\d{9}[\dX]$/.test(isbn)) return false;
  const sum = [...isbn].reduce((total, digit, index) => {
    const number = digit === 'X' ? 10 : Number(digit);
    return total + number * (10 - index);
  }, 0);
  return sum % 11 === 0;
}

export function isbn10To13(value) {
  const isbn10 = String(value || '').toUpperCase().replace(/[^0-9X]/g, '');
  if (!isValidIsbn10(isbn10)) return '';
  const base = '978' + isbn10.slice(0, 9);
  const sum = [...base].reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
  return base + String((10 - sum % 10) % 10);
}

export function normalizeIsbn(value) {
  let raw = String(value || '').trim().toUpperCase();
  raw = raw.replace(/^ISBN(?:-1[03])?\s*:?\s*/, '');
  let compact = raw.replace(/[^0-9X]/g, '');
  // Some scanners append a five-digit price add-on to the EAN-13.
  if (compact.length > 13 && /^97[89]/.test(compact)) compact = compact.slice(0, 13);
  if (isValidIsbn13(compact)) return compact;
  if (isValidIsbn10(compact)) return isbn10To13(compact);
  return '';
}
