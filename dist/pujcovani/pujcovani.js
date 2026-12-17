import { config } from '../config.js';
import { lendingFormUrl } from './form-url.js';

const params = new URLSearchParams(location.search);
const isEmbed = params.get('embed') === '1';
const book = (params.get('kniha') || '').trim().slice(0, 300);
const bookId = (params.get('bookId') || '').trim().slice(0, 20);
const formUrl = lendingFormUrl(book, new Date(), bookId);

if (formUrl) {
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

const returnLink = document.getElementById('return-link');
if (config.pujcovna.returnUrl && returnLink) {
  returnLink.href = config.pujcovna.returnUrl;
  returnLink.hidden = false;
  if (isEmbed) {
    returnLink.target = '_blank';
    returnLink.rel = 'noopener noreferrer';
  }
}

const qrPanel = document.getElementById('qr-panel');
if (qrPanel) {
  qrPanel.hidden = !config.pujcovna.qr;
  if (config.pujcovna.qr) {
    const qrImage = document.getElementById('qr-image');
    if (qrImage) qrImage.src = 'qr-zapujcka.svg';
    document.getElementById('print-qr')?.addEventListener('click', () => window.print());
  }
}
