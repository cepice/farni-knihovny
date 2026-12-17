import { config } from '../config.js';

document.documentElement.dataset.theme = config.theme || 'slonovina';

const {
  formUrl: FORM_PATH,
  bookEntry: BOOK_ENTRY,
  loanDateEntry: LOAN_DATE_ENTRY,
  bookIdEntry: BOOK_ID_ENTRY,
  returnUrl: RETURN_URL,
  qr: SHOW_QR,
} = config.pujcovna;
const params = new URLSearchParams(location.search);
const isEmbed = params.get('embed') === '1';
const book = (params.get('kniha') || '').trim().slice(0, 300);
const bookId = (params.get('bookId') || '').trim().slice(0, 20);
const loanDate = new Intl.DateTimeFormat('cs-CZ', {
  timeZone: 'Europe/Prague',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).formatToParts(new Date());
const { year, month, day } = Object.fromEntries(loanDate.map(({ type, value }) => [type, value]));

if (FORM_PATH) {
  const formUrl = new URL(FORM_PATH);
  formUrl.searchParams.set('embedded', 'true');
  if (LOAN_DATE_ENTRY) formUrl.searchParams.set(LOAN_DATE_ENTRY, year + '-' + month + '-' + day);
  if (book && BOOK_ENTRY) formUrl.searchParams.set(BOOK_ENTRY, book);
  if (bookId && BOOK_ID_ENTRY) formUrl.searchParams.set(BOOK_ID_ENTRY, bookId);
  document.getElementById('borrow-form').src = formUrl.href;

  const directUrl = new URL(formUrl);
  directUrl.searchParams.delete('embedded');
  document.getElementById('form-direct').href = directUrl.href;
} else {
  // Bez formuláře zůstane stránka použitelná jako informace o půjčování.
  document.getElementById('borrow-form').hidden = true;
  document.getElementById('form-direct').parentElement.hidden = true;

}

if (book) {
  document.getElementById('prefill-note').hidden = false;
  document.getElementById('prefill-title').textContent = book;
}

if (isEmbed) {
  document.body.classList.add('embed');
  for (const link of document.querySelectorAll('[data-embed-link]')) {
    const url = new URL(link.href);
    url.searchParams.set('embed', '1');
    link.href = url.href;
  }
}
for (const link of document.querySelectorAll('[data-librarian-link]')) link.hidden = false;
if (isEmbed) {
  for (const link of document.querySelectorAll('[data-librarian-link]')) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
}

const returnLink = document.getElementById('return-link');
if (RETURN_URL && returnLink) {
  returnLink.href = RETURN_URL;
  returnLink.hidden = false;
  if (isEmbed) {
    returnLink.target = '_blank';
    returnLink.rel = 'noopener noreferrer';
  }
}

const qrPanel = document.getElementById('qr-panel');
if (qrPanel) {
  qrPanel.hidden = !SHOW_QR;
  if (SHOW_QR) document.getElementById('print-qr')?.addEventListener('click', () => window.print());
}
