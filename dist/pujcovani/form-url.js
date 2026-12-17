import { config } from '../config.js';

const loanDateFormat = new Intl.DateTimeFormat('cs-CZ', {
  timeZone: 'Europe/Prague',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function lendingFormUrl(book, date = new Date(), bookId = '') {
  const { formUrl, bookEntry, loanDateEntry, bookIdEntry } = config.pujcovna;
  if (!formUrl) return null;
  const { year, month, day } = Object.fromEntries(loanDateFormat.formatToParts(date)
    .map(({ type, value }) => [type, value]));
  const url = new URL(formUrl);
  url.searchParams.set('embedded', 'true');
  if (loanDateEntry) url.searchParams.set(loanDateEntry, year + '-' + month + '-' + day);
  const title = book?.trim().slice(0, 300);
  if (title && bookEntry) url.searchParams.set(bookEntry, title);
  const id = String(bookId || '').trim().slice(0, 20);
  if (id && bookIdEntry) url.searchParams.set(bookIdEntry, id);
  return url;
}
