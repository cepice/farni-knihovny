import { config } from './config.js';

document.documentElement.dataset.theme = config.theme || 'slonovina';

for (const link of document.querySelectorAll('[data-config-link]')) {
  if (link.dataset.configLink === 'spravaVypujcek') link.href = config.spravaVypujcekUrl || '#';
  if (link.dataset.configLink === 'katalogSheet') {
    link.href = config.katalogSheetId
      ? 'https://docs.google.com/spreadsheets/d/' + config.katalogSheetId + '/edit'
      : '#';
  }
}

const hours = document.getElementById('hero-hours');
if (hours) hours.textContent = [config.misto, config.oteviraciDoba].filter(Boolean).join(' ');

for (const link of document.querySelectorAll('[data-librarian-link]')) link.hidden = false;

if (new URLSearchParams(location.search).get('embed') === '1') {
  document.body.classList.add('embed');
  for (const link of document.querySelectorAll('[data-embed-link], [data-staff-section]')) {
    const section = link.dataset.staffSection;
    const url = section ? new URL('/sprava/', location.href) : new URL(link.href);
    url.searchParams.set('embed', '1');
    if (section) url.hash = section;
    link.href = url.href;
    link.removeAttribute('target');
  }
}
