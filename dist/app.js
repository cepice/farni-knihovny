import { createDiscovery, plain } from './discovery.js';
import { httpsUrl } from './intake-match.js';
import { verifiedBooks } from './book-records.js';
import { freeEbooks } from './free-ebooks.js';
import { cbdbBooks } from './cbdb.js';
import { extraCovers } from './covers.js';
import { externalBooks } from './external-books.js';
import { config } from './config.js';

document.documentElement.dataset.theme = config.theme || 'slonovina';

const $ = id => document.getElementById(id);
const query = $('query');
const category = $('category');
const sort = $('sort');
const detail = $('detail');
const results = $('results');
const pageSize = 24;
const number = new Intl.NumberFormat('cs');
const plurals = new Intl.PluralRules('cs');
const collator = new Intl.Collator('cs', { numeric: true });
const colors = ['#475a4a','#713f3a','#3e505c','#7e5940','#5c4a61','#6f642e','#3d5554','#674a3f'];
const known = {
  'Čas prázdných kostelů|2020': {
    slug: 'cas-prazdnych-kostelu-453400', rating: 80, votes: 29,
    cover: 'https://www.nln.cz/media/obalky/velke/441756.jpg',
    sample: { url: 'https://www.nln.cz/knihy/cas-prazdnych-kostelu/', label: 'Ukázka u nakladatele NLN' },
  },
  'Odpoledne křesťanství|2021': {
    slug: 'odpoledne-krestanstvi-odvaha-k-promene-484101', rating: 90, votes: 31,
    cover: 'https://obalky.kosmas.cz/ArticleCovers/296/512_bg.jpg',
    sample: { url: 'https://www.nln.cz/knihy/odpoledne-krestanstvi/', label: 'Ukázka u nakladatele NLN' },
  },
  'Chci, abys byl|2012': {
    slug: 'chci-abys-byl-139538', rating: 83, votes: 91,
    cover: 'https://obalky.kosmas.cz/ArticleCovers/173/637_bg.jpg',
    sample: { url: 'https://www.nln.cz/knihy/chci-abys-byl/', label: 'Ukázka u nakladatele NLN' },
  },
  'Divadlo pro anděly|2010': {
    slug: 'divadlo-pro-andely-57886', rating: 81, votes: 56,
    sample: { url: 'https://www.nln.cz/knihy/divadlo-pro-andely/', label: 'Ukázka u nakladatele NLN', otherEdition: true },
  },
  'List od Nimrala a jiné příběhy|2008': {
    slug: 'list-od-nimrala-a-jine-pribehy-7881', rating: 85, votes: 612,
    cover: 'https://obalky.kosmas.cz/ArticleCovers/143/508_big.jpg',
  },
  'Silmarillion|2003': { slug: 'silmarillion-286', rating: 88, votes: 3237 },
  'Tvář svaté Panny|1992': { slug: 'tvar-svate-panny-520655' },
  'Parabible|2019': {
    slug: 'parabible-395127', rating: 79, votes: 161,
    sample: { url: 'https://parabible.cz/kniha/parabible-ukazka.pdf', label: 'Ukázka knihy (PDF)', pdf: true, otherEdition: true },
  },
  'Hovory s T. G. Masarykem|1969': { slug: 'hovory-s-t-g-masarykem-192998', rating: 90, votes: 784 },
  'Možná že odcházíme|2011': { slug: 'mozna-ze-odchazime-80652', rating: 82, votes: 478 },
  'Deník venkovského faráře|1969': { slug: 'denik-venkovskeho-farare-38742', rating: 89, votes: 46 },
  '... A přesto říci životu ano|1996': { slug: 'a-presto-rici-zivotu-ano-psycholog-proziva-koncentracni-tabor-172309', rating: 91, votes: 935 },
  'Lékařská péče o duši|1996': { slug: 'lekarska-pece-o-dusi-36462', rating: 89, votes: 36 },
  'To že byl život?|2018': { slug: 'to-ze-byl-zivot-z-podzemni-cirkve-do-labyrintu-svobody-379827', rating: 87, votes: 70 },
  'Co je bez chvění, není pevné|2002': { slug: 'co-je-bez-chveni-neni-pevne-labyrintem-sveta-s-virou-a-pochybnosti-9202', rating: 82, votes: 105 },
};
const STATE_URL = config.stavSheetUrl;
let library = [];
let categories = {};
let mode = 'shelf';
let limit = pageSize;
let sourceBook;
let discover;
const bookStates = new Map();
const bookTitles = new Map();
const titleCounts = new Map();
for (const link of document.querySelectorAll('[data-config-link]')) {
  if (link.dataset.configLink === 'spravaVypujcek') link.href = config.spravaVypujcekUrl || '#';
}
if ($('hero-hours')) $('hero-hours').textContent = [config.misto, config.oteviraciDoba].filter(Boolean).join(' ');
const isEmbed = new URLSearchParams(location.search).get('embed') === '1';
document.body.classList.toggle('embed', isEmbed);
for (const link of document.querySelectorAll('[data-librarian-link]')) link.hidden = false;
if (isEmbed) {
  for (const link of document.querySelectorAll('[data-lending-link]')) setBorrowLink(link);
  for (const link of document.querySelectorAll('[data-return-link]')) {
    const url = new URL(link.href);
    url.searchParams.set('embed', '1');
    link.href = url.href;
  }
  for (const link of document.querySelectorAll('[data-librarian-link]')) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
}
if (new URLSearchParams(location.search).get('zobrazeni') === 'seznam') mode = 'list';

const stickySearch = $('search-sticky');
function updateStickySearch() {
  if (!stickySearch) return;
  stickySearch.classList.toggle('is-stuck', stickySearch.getBoundingClientRect().top <= 13);
}
window.addEventListener('scroll', updateStickySearch, { passive: true });
window.addEventListener('resize', updateStickySearch);
updateStickySearch();

function node(tag, className = '', value = '') {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (value) n.textContent = value;
  return n;
}

function countLabel(count, nouns) {
  return number.format(count) + ' ' + (nouns[plurals.select(count)] || nouns.other);
}

function tidyTitle(title = '') {
  return String(title || '').replace(/\s+([:;,.])/g, '$1').replace(/\s{2,}/g, ' ').trim();
}

function heading(title) {
  return tidyTitle(title).split(/\s*:\s*/)[0];
}

function normalizeStatus(value) {
  const text = plain(String(value || '').replace(/^"|"$/g, '').trim());
  if (!text) return '';
  if (/^(vypujceno|pujceno|vypujcena|pujcena|vypujcene|pujcene|borrowed)$/.test(text)) return 'borrowed';
  if (/^(ztraceno|ztracena|ztracene|ztrata|lost|missing)$/.test(text)) return 'lost';
  return '';
}

function parseStateRows(csv) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < csv.length; index++) {
    const char = csv[index];
    if (quoted) {
      if (char === '"' && csv[index + 1] === '"') { cell += '"'; index++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { row.push(cell); cell = ''; }
    else if (char === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (char !== '\r') cell += char;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function applyStates(csv) {
  const rows = parseStateRows(csv);
  if (!rows.length) return;
  const header = rows[0].map(value => plain(value));
  const idColumn = header.findIndex(value => /^(id|id knihy|id knihy v katalogu|kod|kód|nazev|název|nazev knihy|název knihy|kniha|titul)$/.test(value));
  const statusColumn = header.findIndex(value => /^(stav|status)$/.test(value));
  if (idColumn < 0 || statusColumn < 0) return;
  for (const row of rows.slice(1)) {
    const key = String(row[idColumn] || '').trim();
    const status = normalizeStatus(row[statusColumn]);
    if (!key || !status) continue;
    const id = Number(key);
    if (Number.isInteger(id) && id > 0) bookStates.set(id, status);
    else bookTitles.set(plain(key), status);
  }
}

async function loadStates() {
  if (!STATE_URL) return;
  // Primárně Worker: jeden požadavek, bez CORS a bez znalosti adresy tabulky.
  try {
    const response = await fetch('api/book-states', {
      signal: AbortSignal.timeout(8000),
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (response.ok) {
      const data = await response.json();
      const byId = data?.byId;
      const byTitle = data?.byTitle;
      if (byId && typeof byId === 'object') {
        for (const [id, status] of Object.entries(byId)) {
          const number = Number(id);
          const normalized = normalizeStatus(status);
          if (Number.isInteger(number) && number > 0 && normalized) bookStates.set(number, normalized);
        }
        if (byTitle && typeof byTitle === 'object') {
          for (const [title, status] of Object.entries(byTitle)) {
            const normalized = normalizeStatus(status);
            if (normalized && title) bookTitles.set(plain(title), normalized);
          }
        }
        return;
      }
    }
  } catch {
    // Pokračuje se přímým čtením tabulky.
  }
  try {
    const response = await fetch(STATE_URL, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return;
    applyStates(await response.text());
  } catch {
    // Bez tabulky stavů katalog funguje jako dřív, jen bez odznaků dostupnosti.
  }
}

function bookState(book) {
  const byId = bookStates.get(book.id);
  if (byId) return byId;
  // Název se používá jen tam, kde je v katalogu jednoznačný; jinak hrozí,
  // že se stav přilepí na jiné vydání se stejným názvem (např. Bible).
  const full = plain(book.title);
  if (bookTitles.has(full) && titleCounts.get(full) === 1) return bookTitles.get(full);
  const short = plain(heading(book.title));
  if (bookTitles.has(short) && titleCounts.get(short) === 1) return bookTitles.get(short);
  return '';
}

function statusBadge(book) {
  const status = bookState(book);
  if (!status) return null;
  return node('span', 'state-badge ' + status, status === 'lost' ? 'ztraceno' : 'vypůjčeno');
}

function getBookMetadata(book) {
  const key = [book.title.trim(), book.author?.trim() || '', book.year].join('|');
  const listed = known[heading(book.title) + '|' + book.year];
  const verified = verifiedBooks[key];
  const free = freeEbooks[key];
  const cbdb = cbdbBooks[key];
  const extra = extraCovers[key];
  const external = externalBooks[key];
  const importedCover = httpsUrl(book.coverUrl);
  if (!listed && !verified && !free && !cbdb && !extra && !external && !importedCover) return undefined;
  const metadata = { ...listed, ...verified };
  if (free) metadata.free = free;
  if (external) metadata.external = external;
  if (verified) {
    metadata.cover = listed?.cover || verified.cover;
    metadata.ratingSlug = listed?.slug;
    metadata.otherEdition = !listed?.cover && verified.otherEdition;
    metadata.coverPage = listed?.cover ? undefined : verified.coverPage;
  }
  if (importedCover && (!metadata.cover || metadata.otherEdition)) {
    metadata.cover = importedCover;
    metadata.otherEdition = false;
    metadata.coverPage = undefined;
  }
  if (metadata.rating === 0 && !metadata.votes) delete metadata.rating;
  if (cbdb) {
    metadata.cbdb = cbdb;
    if (cbdb.cover && (!metadata.cover || (metadata.otherEdition && cbdb.sameYear))) {
      metadata.cover = cbdb.cover;
      metadata.coverSource = 'cbdb';
      metadata.otherEdition = !cbdb.sameYear;
    }
    if (metadata.rating == null && cbdb.rating > 0) {
      metadata.rating = cbdb.rating;
      metadata.ratingSource = 'cbdb';
    }
  }
  if (extra && !metadata.cover && !/nophoto/i.test(extra.cover || '')) {
    metadata.cover = extra.cover;
    metadata.coverSource = extra.source.toLowerCase();
    metadata.coverSourceUrl = extra.sourceUrl;
    metadata.otherEdition = true;
  }
  if (external?.cover && !metadata.cover && !/nophoto/i.test(external.cover)) {
    metadata.cover = external.cover;
    metadata.coverSource = external.source.toLowerCase();
    metadata.coverSourceUrl = external.url;
    metadata.otherEdition = !external.sameYear;
  }
  return metadata;
}

function authorName(author) {
  if (!author || author.includes(' a ')) return author || '';
  const [last, first] = author.split(', ');
  return first ? first + ' ' + last : last;
}

function addCover(cover, url, callback, lazy = false) {
  const image = node('img');
  image.alt = '';
  image.setAttribute('decoding', 'async');
  if (lazy) image.setAttribute('loading', 'lazy');
  image.referrerPolicy = 'no-referrer';
  image.onload = () => {
    image.classList.add('loaded');
    callback?.(true);
  };
  image.onerror = () => { image.remove(); callback?.(false); };
  image.src = url;
  cover.append(image);
}

function makeCover(book, observe, lazy = false) {
  const cover = node('span','cover');
  cover.setAttribute('aria-hidden','true');
  cover.style.setProperty('--binding', colors[(book.id + Number(book.shelf)) % colors.length]);
  cover.append(node('span','ornament','❦'), node('span','cover-title',heading(book.title)));
  if (book.author) cover.append(node('span','cover-author',authorName(book.author)));
  if (book.metadata?.rating != null) cover.append(node('span','rating-badge',book.metadata.rating + ' %'));
  if (book.metadata?.free?.length) cover.append(node('span','free-badge','e-kniha zdarma'));
  const state = statusBadge(book);
  if (state) cover.append(state);
  const url = book.metadata?.cover;
  if (url) addCover(cover, url, observe, lazy);
  return cover;
}

function makeBook(book, list = false, lazyCover = true) {
  const button = node('button', list ? 'book list-book' : 'book');
  button.type = 'button';
  const rating = book.metadata?.rating != null ? book.metadata.rating + ' %' : '';
  const signature = book.shelf ? 'Signatura ' + book.shelf : '';
  const state = bookState(book);
  button.setAttribute('aria-label', [tidyTitle(book.title), authorName(book.author), book.year, signature,
    rating && 'Hodnocení ' + rating, state === 'lost' ? 'Ztraceno' : state === 'borrowed' ? 'Vypůjčeno' : '',
    book.metadata?.otherEdition && 'Obálka jiného vydání'].filter(Boolean).join(' · '));
  button.title = [signature, categories[book.shelf]].filter(Boolean).join(' · ');
  button.append(makeCover(book, undefined, lazyCover));
  if (list) {
    const copy = node('span');
    copy.append(node('strong','',tidyTitle(book.title)), node('small','',[authorName(book.author), categories[book.shelf], signature].filter(Boolean).join(' · ')));
    const meta = node('span','meta');
    if (state) meta.append(node('span','state-badge inline ' + state, state === 'lost' ? 'ztraceno' : 'vypůjčeno'));
    if (rating) meta.append(node('span','list-rating',rating));
    meta.append(node('span','year',book.year || ''));
    button.append(copy, meta);
  } else {
    button.append(node('span','book-caption',heading(book.title)));
  }
  button.addEventListener('click', () => showDetail(book, button));
  return button;
}

function catalogLink(book, slug) {
  if (slug) return 'https://www.databazeknih.cz/prehled-knihy/' + slug;
  const url = new URL('https://www.databazeknih.cz/search');
  const author = book.author?.split(/,|\s+a\s+/)[0].trim();
  url.searchParams.set('q', [heading(book.title).trim(), author].filter(Boolean).join(' '));
  return url.href;
}

function setBorrowLink(link, book) {
  const url = new URL('pujcovani/index.html', location.href);
  if (book) url.searchParams.set('kniha', tidyTitle(book.title));
  if (book && config.knihaIdEntry) url.searchParams.set('bookId', String(book.id));
  url.hash = 'zapis';
  link.href = url.href;
  if (isEmbed) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
}

function csfdLink(book) {
  const url = new URL('https://www.csfd.cz/hledat/');
  const surname = book.author?.split(',')[0]?.trim();
  url.searchParams.set('q', [heading(book.title), surname].filter(Boolean).join(' '));
  return url.href;
}

function retailerSearchLinks(book) {
  const author = book.author?.split(/,|\s+a\s+/)[0].trim();
  const query = [heading(book.title), author].filter(Boolean).join(' ');
  return [
    ['Goodreads', 'https://www.goodreads.com/search?q=' + encodeURIComponent(query)],
    ['Dobrovský', 'https://www.knihydobrovsky.cz/hledani?q=' + encodeURIComponent(query)],
    ['Luxor', 'https://www.luxor.cz/hledani/?q=' + encodeURIComponent(query)],
    ['Palmknihy', 'https://www.palmknihy.cz/vyhledavani?query=' + encodeURIComponent(query)],
    ['Martinus', 'https://www.martinus.cz/hledani/?q=' + encodeURIComponent(query)],
  ];
}

function openDialog(dialog, trigger) {
  if (isEmbed && window.parent !== window) {
    // The visible part of a tall WordPress iframe can be far from its center.
    // IntersectionObserver reports that part in the iframe's own coordinates.
    const position = (center, height) => {
      dialog.style.setProperty('--dialog-center', center + 'px');
      dialog.style.setProperty('--dialog-height', height + 'px');
    };
    const triggerRect = trigger.getBoundingClientRect();
    const fallbackHeight = Math.min(window.innerHeight - 24, 480);
    const inset = fallbackHeight / 2 + 12;
    const center = Math.max(inset, Math.min(window.innerHeight - inset, (triggerRect.top + triggerRect.bottom) / 2));
    position(center, fallbackHeight);
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(([entry]) => {
        observer.disconnect();
        const { top, height } = entry.intersectionRect;
        if (dialog.open && height > 24) position(top + height / 2, height - 24);
      });
      observer.observe(document.documentElement);
    }
  }
  dialog.showModal();
  dialog.scrollTop = 0;
  dialog.querySelector('#detail-body')?.scrollTo(0, 0);
}

function showDetail(book, trigger) {
  const content = node('div','detail-layout');
  const figure = node('div');
  const metadata = book.metadata;
  const otherEdition = metadata?.otherEdition;
  const note = node('span','cover-note','Náhradní obálka');
  const enlarge = node('button','text-button','Zvětšit přední obálku');
  enlarge.type = 'button';
  enlarge.hidden = true;
  const sourceLabels = { cbdb: 'ČBDB', goodreads: 'Goodreads', kosmas: 'Kosmas', 'google books': 'Google Books' };
  const sourceLabel = metadata?.coverSource ? sourceLabels[metadata.coverSource] || metadata.coverSource : '';
  const sourceUrl = metadata?.coverSource === 'cbdb'
    ? metadata.cbdb?.url || 'https://www.cbdb.cz/'
    : metadata?.coverSourceUrl;
  const source = sourceUrl
    ? externalLink('Zdroj obálky: ' + sourceLabel, sourceUrl)
    : metadata?.coverPage ? externalLink('Zdroj obálky', metadata.coverPage) : null;
  if (source) {
    source.className = 'cover-note';
    source.hidden = true;
  }
  const cover = makeCover(book, loaded => {
    if (loaded) {
      const origin = sourceLabel ? ' · ' + sourceLabel : '';
      note.textContent = (otherEdition ? 'Obálka jiného vydání' : 'Přední obálka') + origin;
      enlarge.hidden = false;
      if (source) source.hidden = false;
    }
  });
  enlarge.addEventListener('click', () => {
    const url = cover.querySelector('img')?.src;
    if (url) openCover(url, tidyTitle(book.title), otherEdition, enlarge);
  });
  figure.append(cover, note, enlarge);
  if (source) figure.append(source);
  const copy = node('div');
  const title = node('h2','',tidyTitle(book.title));
  title.id = 'detail-title';
  copy.append(title);
  if (book.author) copy.append(node('p','',authorName(book.author)));
  const facts = node('dl');
  const fields = [
    ['Oddělení', categories[book.shelf]], ['Signatura', book.shelf], ['Rok', book.year],
    ['Vydání',book.edition], ['Nakladatel',book.publisher], ['Místo vydání',book.city],
    ['Číslo knihy', String(book.id)],
  ];
  for (const [label,value] of fields.filter(([,value]) => value)) {
    const row = node('div');
    row.append(node('dt','',label), node('dd','',value));
    facts.append(row);
  }
  copy.append(facts);
  const borrowSection = node('section','detail-card borrow-card');
  borrowSection.append(node('h3','','Výpůjčka knihy'));
  const state = bookState(book);
  if (state) {
    const line = node('p','state-line');
    line.append(node('span','state-badge inline ' + state, state === 'lost' ? 'ztraceno' : 'vypůjčeno'));
    line.append(node('span','', state === 'lost'
      ? 'Kniha je ztracená, půjčení teď není možné. Obrať se na knihovníka.'
      : 'Kniha je právě vypůjčená. Můžeš si ji domluvit u knihovníka.'));
    borrowSection.append(line);
  }
  if (state !== 'lost') {
    const borrow = node('a','borrow-button', state ? 'Domluvit výpůjčku' : 'Půjčit si tuto knihu');
    setBorrowLink(borrow, book);
    const formNote = isEmbed ? 'Formulář s předvyplněným názvem knihy se otevře v nové kartě.'
      : 'Formulář se otevře s předvyplněným názvem knihy.';
    const nextStep = state ? 'Knihovník ověří, jestli je kniha volná.'
      : 'Stačí doplnit jméno a telefon. Kniha se půjčuje na 30 dní.';
    borrowSection.append(borrow, node('p','detail-note', formNote + ' ' + nextStep));
  }
  copy.append(borrowSection);
  if (metadata?.free?.length) {
    const freeSection = node('section','detail-card');
    freeSection.append(node('h3','','E-kniha zdarma'));
    const freeList = node('ul','free-list');
    for (const item of metadata.free) {
      const entry = node('li');
      entry.append(externalLink(item.site, item.url));
      freeList.append(entry);
    }
    freeSection.append(freeList, node('p','detail-note','Otevře nabídku obchodu. Ke stažení je obvykle potřeba registrace nebo aplikace obchodu.'));
    copy.append(freeSection);
  }
  const rating = node('section','detail-card');
  rating.append(node('h3','',metadata?.rating != null ? 'Hodnocení čtenářů' : 'Záznam o knize'));
  if (metadata?.rating != null) {
    const row = node('p','rating-line');
    row.append(node('strong','rating-number',metadata.rating + ' %'));
    if (metadata.votes != null) row.append(node('span','',countLabel(metadata.votes,{ other: 'hodnocení' })));
    rating.append(row, node('p','detail-note', metadata.ratingSource === 'cbdb'
      ? 'Hodnocení z ČBDB · převzato v listopadu 2026'
      : 'Hodnocení díla z Databáze knih · převzato v listopadu 2026'));
  }
  const cbdb = metadata?.cbdb;
  const cbdbFirst = cbdb?.url && (metadata?.ratingSource === 'cbdb' || !metadata?.slug);
  if (cbdbFirst) {
    rating.append(externalLink('Otevřít v ČBDB', cbdb.url));
    const second = node('p');
    second.append(externalLink(metadata?.slug ? 'Otevřít v Databázi knih' : 'Vyhledat v Databázi knih', catalogLink(book, metadata?.slug)));
    rating.append(second);
  } else {
    rating.append(externalLink(metadata?.slug ? 'Otevřít v Databázi knih' : 'Vyhledat v Databázi knih', catalogLink(book, metadata?.slug)));
    if (cbdb?.url) {
      const second = node('p');
      second.append(externalLink('Záznam v ČBDB', cbdb.url));
      rating.append(second);
    }
  }
  if (metadata?.rating != null && metadata.ratingSource !== 'cbdb' && metadata.slug) {
    const ratingLink = node('p');
    ratingLink.append(externalLink('Zobrazit aktuální hodnocení',
      'https://www.databazeknih.cz/hodnoceni-knihy/' + (metadata.ratingSlug || metadata.slug)));
    rating.append(ratingLink);
  }
  const external = metadata?.external;
  if (external) {
    const externalLinkRow = node('p');
    const label = external.source === 'Goodreads' ? 'Záznam na Goodreads'
      : external.source === 'Google Books' ? 'Záznam v Google Books'
      : 'Záznam: ' + external.source;
    externalLinkRow.append(externalLink(label, external.url));
    if (external.note || external.sameYear === false) {
      externalLinkRow.append(node('span','detail-note',' · ' + (external.note || 'jiné vydání')));
    }
    rating.append(externalLinkRow);
  }
  const csfd = node('p');
  csfd.append(externalLink('Hledat filmovou adaptaci na ČSFD', csfdLink(book)));
  csfd.append(node('span','detail-note',' · ČSFD je filmová databáze; odkaz hledá případnou adaptaci knihy.'));
  rating.append(csfd);
  copy.append(rating);
  const search = node('details','detail-card search-card');
  search.append(node('summary','','Hledat v dalších knihkupectvích'));
  const searchLinks = node('p','search-links');
  for (const [label, url] of retailerSearchLinks(book)) {
    if (searchLinks.childNodes.length) searchLinks.append(document.createTextNode(' · '));
    searchLinks.append(externalLink(label, url));
  }
  search.append(searchLinks, node('p','detail-note','Odkazy otevírají vyhledávání s názvem a autorem knihy. Nejde o ověřené záznamy.'));
  copy.append(search);
  const related = node('button','text-button','Najít podobné knihy');
  related.type = 'button';
  const actions = node('div','detail-actions');
  actions.append(related);
  copy.append(actions);
  related.addEventListener('click', () => {
    sourceBook = book;
    query.value = 'Podobné jako „' + heading(book.title) + '“';
    category.value = '';
    $('extras').value = '';
    sort.value = 'source';
    detail.close();
    update();
    query.focus();
    query.scrollIntoView({ block: 'center' });
  });
  content.append(figure, copy);
  $('detail-body').replaceChildren(content);
  openDialog(detail, trigger);
}

function externalLink(label, url) {
  const link = node('a','',label);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function openCover(url, title, otherEdition, trigger) {
  const viewer = $('cover-viewer');
  const image = viewer.querySelector('img');
  image.alt = (otherEdition ? 'Obálka jiného vydání knihy ' : 'Přední obálka knihy ') + title;
  image.src = url;
  openDialog(viewer, trigger);
}

function shelf(books, label, id = '') {
  const section = node('section','shelf-section');
  const header = node('div','section-title');
  header.append(node('h3','',label));
  if (id && books.total > books.length) {
    const link = node('button','text-button','Celé oddělení (' + number.format(books.total) + ')');
    link.type = 'button';
    link.addEventListener('click', () => {
      category.value = id;
      update();
      category.focus();
    });
    header.append(link);
  }
  const rail = node('div','bookshelf');
  rail.append(...books.map(book => makeBook(book)));
  section.append(header, rail);
  return section;
}

const sorters = {
  rating: (a,b) => (b.metadata?.rating ?? -1) - (a.metadata?.rating ?? -1) ||
    (b.metadata?.votes ?? 0) - (a.metadata?.votes ?? 0) || collator.compare(a.title,b.title),
  title: (a,b) => collator.compare(a.title,b.title),
  author: (a,b) => collator.compare(a.author || 'Žžž',b.author || 'Žžž') || collator.compare(a.title,b.title),
  year: (a,b) => (b.yearNumber || -1) - (a.yearNumber || -1) || collator.compare(a.title,b.title),
  'year-asc': (a,b) => (a.yearNumber || Infinity) - (b.yearNumber || Infinity) || collator.compare(a.title,b.title),
};

const sortTitles = {
  rating: 'Nejlépe hodnocené',
  title: 'Abecedně podle názvu',
  author: 'Podle autora',
  year: 'Od nejnovějších',
  'year-asc': 'Od nejstarších',
};

function shelfTitle(search, department) {
  if (department) return categories[department];
  if (search) return 'Nalezené knihy';
  return sortTitles[sort.value] || 'Knihy';
}

function render() {
  const search = query.value.trim();
  const department = category.value;
  const extras = $('extras').value;
  const availability = $('availability')?.value || '';
  const eligible = book => (!department || book.shelf === department) &&
    (!extras || book.metadata?.[extras] != null || (extras === 'external' && book.metadata?.external != null)) &&
    (!availability ||
      (availability === 'free' && !bookState(book)) ||
      bookState(book) === availability);
  const discovery = search && discover ? discover(search, eligible, sourceBook) : null;
  const matching = discovery?.books || library.filter(eligible);
  sort.options[0].text = search ? 'Podle relevance' : 'Podle katalogu';
  const ordered = sorters[sort.value];
  if (ordered) matching.sort(ordered);
  $('status').textContent = discovery?.seed
    ? 'Podobné ke knize „' + discovery.seed + '“ (' + number.format(matching.length) + ')'
    : countLabel(matching.length,{ one:'kniha', few:'knihy', other:'knih' }) + ' v tomto zobrazení';
  results.replaceChildren();
  $('more').hidden = true;
  if (!matching.length) {
    const message = discovery?.missing
      ? 'Předlohu jsem v katalogu nenašel. Zkus přesný název nebo napiš téma, které tě na knize zaujalo.'
      : discovery?.seed ? 'Podobné knihy se v tomto zobrazení nenašly.' : 'Žádná kniha neodpovídá zadanému hledání.';
    results.append(node('p','',message));
    return;
  }
  if (mode === 'shelf' && !department && !search && !extras && !availability && sort.value === 'source') {
    const groups = Map.groupBy ? Map.groupBy(matching, book => book.shelf) : matching.reduce((acc, book) => {
      if (!acc.has(book.shelf)) acc.set(book.shelf, []);
      acc.get(book.shelf).push(book);
      return acc;
    }, new Map());
    for (const [id, label] of Object.entries(categories)) {
      const books = groups.get(id) || [];
      const preview = books.slice(0,6);
      preview.total = books.length;
      if (preview.length) results.append(shelf(preview,label,id));
    }
    return;
  }
  const visible = matching.slice(0,limit);
  if (mode === 'list') {
    const list = node('ul','catalog-list');
    for (const book of visible) {
      const item = node('li');
      item.append(makeBook(book,true));
      list.append(item);
    }
    results.append(list);
  } else {
    for (let index = 0; index < visible.length; index += 6) {
      const group = visible.slice(index,index+6);
      if (index === 0) results.append(shelf(group,shelfTitle(search,department)));
      else {
        const rail = node('div','bookshelf');
        rail.append(...group.map(book => makeBook(book)));
        results.lastElementChild.append(rail);
      }
    }
  }
  $('more').hidden = visible.length >= matching.length;
}

function update() {
  limit = pageSize;
  render();
}

for (const [button, view] of [['shelf-view','shelf'],['list-view','list']]) {
  $(button).addEventListener('click', () => {
    mode = view;
    $('shelf-view').setAttribute('aria-pressed', String(mode === 'shelf'));
    $('list-view').setAttribute('aria-pressed', String(mode === 'list'));
    update();
  });
}
$('shelf-view').setAttribute('aria-pressed', String(mode === 'shelf'));
$('list-view').setAttribute('aria-pressed', String(mode === 'list'));
query.addEventListener('input', () => {
  sourceBook = undefined;
  if (discover) update();
});
$('search-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!discover) return;
  update();
  const status = $('status');
  status.focus({ preventScroll: true });
  status.scrollIntoView({ block: 'start' });
});
category.addEventListener('change',update);
sort.addEventListener('change',update);
$('extras').addEventListener('change',update);
$('availability')?.addEventListener('change',update);
$('more').addEventListener('click', () => {
  const alreadyVisible = limit;
  limit += pageSize;
  render();
  results.querySelectorAll('.book')[alreadyVisible]?.focus({ preventScroll: true });
});
$('close').addEventListener('click', () => detail.close());
$('close-cover').addEventListener('click', () => $('cover-viewer').close());
detail.addEventListener('click', event => { if (event.target === detail) detail.close(); });

async function start() {
  const response = await fetch('catalog.json');
  if (!response.ok) throw new Error('Catalog could not be loaded');
  const data = await response.json();
  categories = data.categories;
  await loadStates();
  library = data.books.map(book => ({
    ...book, search: plain([book.title,book.author,book.year,book.publisher].filter(Boolean).join(' ')),
    yearNumber: Number(book.year?.match(/\d{4}/)?.[0]) || 0,
    metadata: getBookMetadata(book),
  }));
  discover = createDiscovery(library, categories, heading);
  for (const book of library) {
    for (const key of new Set([plain(book.title), plain(heading(book.title))])) {
      if (key) titleCounts.set(key, (titleCounts.get(key) || 0) + 1);
    }
  }
  const counts = new Map();
  for (const book of library) counts.set(book.shelf, (counts.get(book.shelf) || 0) + 1);
  for (const [key,label] of Object.entries(categories)) category.add(new Option(label + ' (' + number.format(counts.get(key) || 0) + ')',key));
  $('counts').textContent = number.format(library.length) + ' knih  ·  ' + Object.keys(categories).length + ' oddělení';
  const chosen = ['Čas prázdných kostelů','List od Nimrala a jiné příběhy','Odpoledne křesťanství','Silmarillion'];
  for (const name of chosen) {
    const book = library.find(entry => heading(entry.title) === name);
    if (book) $('featured').append(makeBook(book, false, false));
  }
  update();
  $('search-submit').disabled = false;
}
start().catch(() => {
  $('counts').textContent = 'Katalog se nepodařilo načíst.';
  $('status').textContent = 'Zkus obnovit stránku.';
});
