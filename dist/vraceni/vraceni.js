import { config } from '../config.js';

document.documentElement.dataset.theme = config.theme || 'slonovina';

const librarianSheet = document.getElementById('librarian-sheet');
if (librarianSheet && config.spravaVypujcekUrl) librarianSheet.href = config.spravaVypujcekUrl;

if (new URLSearchParams(location.search).get('embed') === '1') {
  document.body.classList.add('embed');
  for (const link of document.querySelectorAll('[data-embed-link]')) {
    const url = new URL(link.href);
    url.searchParams.set('embed', '1');
    link.href = url.href;
  }
}
