import { normalizeIsbn } from './isbn.js';
import { assessOcr, pickBestOcr } from './ocr-book.js';
import { averageLuminance, invert, sharpen, stretchContrast, toGrayscale } from './ocr-image.js';
import { findExistingEdition, findMatchingEditions, findSimilarEditions, httpsUrl } from './intake-match.js';
import { matchesCatalogRecord } from './catalog-match.js';
import { suggestIntakeShelf } from './intake-shelf.js';
import { config } from './config.js';

document.documentElement.dataset.theme = config.theme || 'slonovina';

const $ = id => document.getElementById(id);
const DB_NAME = 'farni-knihovna-intake';
const DB_VERSION = 1;
const STORE_NAME = 'proposals';
const isEmbed = new URLSearchParams(location.search).get('embed') === '1';
const filters = new Set(['review', 'approved', 'rejected']);
const filterFromUrl = () => {
  const value = new URLSearchParams(location.search).get('stav');
  return filters.has(value) ? value : 'review';
};

const state = {
  proposals: [],
  catalog: [],
  appliedIntake: new Set(),
  categories: {},
  filter: filterFromUrl(),
  selected: new Set(),
  loading: true,
  storageAvailable: true,
  cameraStream: null,
  staticReader: null,
  ocrWorkerPromise: null,
  batchProcessing: false,
  sessionExpired: false,
};

let databasePromise;
let pendingSaves = 0;
const lookupQueue = [];
let lookupActive = 0;
let resolveReady;
const ready = new Promise(resolve => { resolveReady = resolve; });

function makeId() {
  return globalThis.crypto?.randomUUID?.() || 'book-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function openDatabase() {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('IndexedDB není dostupné.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Databázi prohlížeče se nepodařilo otevřít.'));
  });
  return databasePromise;
}

async function readProposals() {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readonly');
    const request = transaction.objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error || new Error('Uložené návrhy se nepodařilo načíst.'));
  });
}

async function writeProposal(proposal) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put(proposal);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error('Návrh se nepodařilo uložit.'));
    transaction.onabort = () => reject(transaction.error || new Error('Ukládání bylo přerušeno.'));
  });
}

async function persist(proposal) {
  pendingSaves += 1;
  $('save-status').textContent = 'Ukládám…';
  try {
    await writeProposal(proposal);
    state.storageAvailable = true;
  } catch (error) {
    state.storageAvailable = false;
    $('save-status').textContent = 'Trvalé uložení není dostupné. Před zavřením stránky si data stáhněte.';
    console.error(error);
  } finally {
    pendingSaves -= 1;
    if (!pendingSaves && state.storageAvailable) $('save-status').textContent = 'Uloženo v tomto prohlížeči.';
  }
}

function yearOf(value = '') {
  return String(value).match(/\b(1[0-9]{3}|20[0-9]{2})\b/)?.[0] || '';
}

const safeHttpUrl = httpsUrl;

function shelfLabel(value = '') {
  return state.categories[value] || 'Není vybráno';
}

function fillFromCatalog(proposal) {
  const match = findExistingEdition(state.catalog, proposal);
  if (!match) return;
  for (const field of ['title', 'author', 'year', 'publisher', 'edition', 'city']) {
    if (!proposal[field]) proposal[field] = String(match[field] ?? '');
  }
}

function isPending(proposal) {
  return proposal.status !== 'rejected' && !state.appliedIntake.has('proposal:' + proposal.id);
}

function otherPendingProposals(proposal) {
  return state.proposals.filter(item => item.id !== proposal.id && isPending(item));
}

function newProposal({ isbn = '', photo = '', lookupStatus = 'manual' } = {}) {
  const proposal = {
    id: makeId(),
    isbn,
    photo,
    title: '',
    author: '',
    publisher: '',
    year: '',
    edition: '',
    city: '',
    shelf: '',
    copies: 1,
    coverUrl: '',
    source: '',
    sourceUrl: '',
    recognitionNote: '',
    recognitionRaw: '',
    confidence: 0,
    lookupStatus,
    duplicateId: null,
    status: 'review',
    createdAt: new Date().toISOString(),
    approvedAt: '',
    rejectedAt: '',
  };
  return proposal;
}

async function fetchJson(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    headers: { Accept: 'application/json' },
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}

function parseGoogleFeed(xml) {
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  if (document.querySelector('parsererror')) return [];
  return [...document.getElementsByTagNameNS('*', 'entry')].flatMap(entry => {
    const text = name => entry.getElementsByTagNameNS('*', name)[0]?.textContent?.trim() || '';
    const creators = [...entry.getElementsByTagNameNS('*', 'creator')].map(node => node.textContent.trim()).filter(Boolean);
    const id = text('id').match(/\/volumes\/([^/?#]+)/)?.[1] || '';
    const title = text('title');
    if (!id || !title) return [];
    return [{
      id,
      title,
      creators,
      publisher: text('publisher'),
      published: text('date'),
      cover: 'https://books.google.com/books/content?id=' + encodeURIComponent(id) + '&printsec=frontcover&img=1&zoom=2',
    }];
  });
}

async function fetchGoogleVolume(isbn) {
  try {
    if (isEmbed) throw new Error('Worker není součástí WordPress balíčku.');
    const response = await fetch('/api/google-books?q=' + encodeURIComponent('isbn:' + isbn), {
      signal: AbortSignal.timeout(10000),
      headers: { Accept: 'application/xml' },
      referrerPolicy: 'no-referrer',
    });
    if (!response.ok) throw new Error('Worker proxy HTTP ' + response.status);
    return parseGoogleFeed(await response.text())[0] || null;
  } catch {
    const url = new URL('https://www.googleapis.com/books/v1/volumes');
    url.searchParams.set('q', 'isbn:' + isbn);
    url.searchParams.set('maxResults', '1');
    const data = await fetchJson(url);
    const info = data.items?.[0]?.volumeInfo;
    if (!info?.title) return null;
    return {
      id: data.items[0].id || '',
      title: info.title,
      creators: info.authors || [],
      publisher: info.publisher || '',
      published: info.publishedDate || '',
      cover: safeHttpUrl(info.imageLinks?.thumbnail || info.imageLinks?.smallThumbnail || ''),
      isbn,
    };
  }
}

async function fetchCzechBooks(source, query) {
  if (isEmbed) return [];
  try {
    const response = await fetch('/api/' + source + '-book?q=' + encodeURIComponent(query), {
      signal: AbortSignal.timeout(25000),
      headers: { Accept: 'application/json' },
      referrerPolicy: 'same-origin',
    });
    if (response.status === 401) {
      sessionExpired();
      return [];
    }
    if (!response.ok) return [];
    const data = await response.json();
    if (!Array.isArray(data.books)) return [];
    return data.books.map(book => ({
      id: book.id || '',
      title: book.title || '',
      creators: Array.isArray(book.creators) ? book.creators : [],
      publisher: book.publisher || '',
      published: book.published || '',
      cover: safeHttpUrl(book.cover || ''),
      isbn: normalizeIsbn(book.isbn),
      provider: book.provider || (source === 'dbk' ? 'Databáze knih' : 'ČBDB'),
      sourceUrl: safeHttpUrl(book.sourceUrl || ''),
    })).filter(book => book.title);
  } catch {
    return [];
  }
}

async function lookupIsbn(isbn) {
  const openUrl = 'https://openlibrary.org/api/books?bibkeys=ISBN:' + encodeURIComponent(isbn) + '&format=json&jscmd=data';
  const [googleResult, openResult, dbkResult, cbdbResult] = await Promise.allSettled([
    fetchGoogleVolume(isbn),
    fetchJson(openUrl),
    fetchCzechBooks('dbk', isbn),
    fetchCzechBooks('cbdb', isbn),
  ]);
  const google = googleResult.status === 'fulfilled' ? googleResult.value : null;
  const openBook = openResult.status === 'fulfilled' ? openResult.value['ISBN:' + isbn] : undefined;
  const bestForIsbn = books => books.find(book => book.isbn === isbn) ||
    books.find(book => !book.isbn);
  const dbk = dbkResult.status === 'fulfilled' ? bestForIsbn(dbkResult.value) : undefined;
  const cbdb = cbdbResult.status === 'fulfilled' ? bestForIsbn(cbdbResult.value) : undefined;
  const found = Boolean(dbk?.title || cbdb?.title || google?.title || openBook?.title);
  if (!found) {
    const failed = [googleResult, openResult, dbkResult, cbdbResult].every(result => result.status === 'rejected');
    return { found: false, lookupStatus: failed ? 'error' : 'missing' };
  }
  const sources = [
    dbk?.provider,
    cbdb?.provider,
    google?.title ? 'Google Books' : '',
    openBook?.title ? 'Open Library' : '',
  ].filter(Boolean);
  return {
    found: true,
    lookupStatus: 'found',
    fields: {
      title: dbk?.title || cbdb?.title || google?.title || openBook?.title || '',
      author: dbk?.creators?.join(' a ') || cbdb?.creators?.join(' a ') ||
        google?.creators?.join(' a ') || openBook?.authors?.map(author => author.name).join(' a ') || '',
      publisher: dbk?.publisher || cbdb?.publisher || google?.publisher || openBook?.publishers?.[0]?.name || '',
      year: yearOf(dbk?.published || cbdb?.published || google?.published || openBook?.publish_date || ''),
      coverUrl: safeHttpUrl(dbk?.cover || '') || safeHttpUrl(cbdb?.cover || '') ||
        safeHttpUrl(google?.cover || '') || safeHttpUrl(openBook?.cover?.medium || openBook?.cover?.large || ''),
    },
    source: [...new Set(sources)].join(' a '),
    sourceUrl: dbk?.sourceUrl || cbdb?.sourceUrl ||
      (google?.id ? 'https://books.google.com/books?id=' + encodeURIComponent(google.id) : 'https://openlibrary.org/isbn/' + encodeURIComponent(isbn)),
  };
}

async function fetchGoogleText(query) {
  try {
    if (isEmbed) throw new Error('Worker není součástí WordPress balíčku.');
    const response = await fetch('/api/google-books?q=' + encodeURIComponent(query), {
      signal: AbortSignal.timeout(10000),
      headers: { Accept: 'application/xml' },
      referrerPolicy: 'no-referrer',
    });
    if (!response.ok) throw new Error('Worker proxy HTTP ' + response.status);
    return parseGoogleFeed(await response.text());
  } catch {
    const url = new URL('https://www.googleapis.com/books/v1/volumes');
    url.searchParams.set('q', query);
    url.searchParams.set('maxResults', '5');
    const data = await fetchJson(url);
    return (data.items || []).flatMap(item => {
      const info = item.volumeInfo;
      if (!info?.title) return [];
      return [{
        id: item.id || '',
        title: info.title,
        creators: info.authors || [],
        publisher: info.publisher || '',
        published: info.publishedDate || '',
        cover: safeHttpUrl(info.imageLinks?.thumbnail || info.imageLinks?.smallThumbnail || ''),
      }];
    });
  }
}

async function lookupByText(candidate) {
  const query = candidate.query || candidate.title;
  if (!query) return { found: false, fields: {} };
  const openUrl = new URL('https://openlibrary.org/search.json');
  openUrl.searchParams.set('q', query);
  openUrl.searchParams.set('limit', '5');
  openUrl.searchParams.set('fields', 'title,author_name,first_publish_year,cover_i');
  const [googleResult, openResult, dbkResult, cbdbResult] = await Promise.allSettled([
    fetchGoogleText(query),
    fetchJson(openUrl),
    fetchCzechBooks('dbk', query),
    fetchCzechBooks('cbdb', query),
  ]);
  const googles = googleResult.status === 'fulfilled' ? googleResult.value.map(volume => ({ ...volume, provider: 'Google Books' })) : [];
  const opens = openResult.status === 'fulfilled' ? (openResult.value.docs || []).map(doc => ({
    id: '',
    title: doc.title || '',
    creators: doc.author_name || [],
    publisher: '',
    published: doc.first_publish_year || '',
    cover: doc.cover_i ? 'https://covers.openlibrary.org/b/id/' + doc.cover_i + '-L.jpg' : '',
    provider: 'Open Library',
  })) : [];
  const czechs = [dbkResult, cbdbResult].flatMap(result => result.status === 'fulfilled' ? result.value : []);
  const year = yearOf(candidate.year);
  const matched = [...czechs, ...googles, ...opens].filter(volume => matchesCatalogRecord(candidate, {
    title: volume.title,
    author: volume.creators.join(' a '),
    year: volume.published,
  })).sort((a, b) => {
    const czechDifference = Number(['Databáze knih', 'ČBDB'].includes(b.provider)) - Number(['Databáze knih', 'ČBDB'].includes(a.provider));
    return czechDifference || Number(yearOf(b.published) === year) - Number(yearOf(a.published) === year);
  });
  const best = matched[0];
  if (!best) return { found: false, fields: {} };
  const fromCzech = ['Databáze knih', 'ČBDB'].includes(best.provider);
  return {
    found: true,
    fields: {
      title: fromCzech ? best.title : candidate.title || best.title || '',
      author: fromCzech ? best.creators.join(' a ') : candidate.author || best.creators?.join(' a ') || '',
      publisher: best.publisher || candidate.publisher || '',
      year: yearOf(fromCzech ? best.published : candidate.year || best.published),
      coverUrl: safeHttpUrl(best.cover || ''),
      isbn: normalizeIsbn(best.isbn) || normalizeIsbn(candidate.isbn),
    },
    source: best.provider,
    sourceUrl: best.sourceUrl || (best.id ? 'https://books.google.com/books?id=' + encodeURIComponent(best.id) : 'https://openlibrary.org/search?q=' + encodeURIComponent(query)),
  };
}

function applyLookup(proposal, result) {
  proposal.lookupStatus = result.lookupStatus;
  if (result.found) {
    for (const [field, value] of Object.entries(result.fields)) {
      if (!proposal[field] && value) proposal[field] = value;
    }
    proposal.source = result.source || '';
    proposal.sourceUrl = safeHttpUrl(result.sourceUrl || '');
  }
  fillFromCatalog(proposal);
}

function scheduleLookup(task) {
  return new Promise(resolve => {
    lookupQueue.push({ task, resolve });
    pumpLookupQueue();
  });
}

function pumpLookupQueue() {
  while (lookupActive < 3 && lookupQueue.length) {
    const { task, resolve } = lookupQueue.shift();
    lookupActive += 1;
    Promise.resolve().then(task).catch(console.error).finally(() => {
      lookupActive -= 1;
      resolve();
      pumpLookupQueue();
    });
  }
}

function queueProposalLookup(proposal, isbn) {
  return scheduleLookup(async () => {
    try {
      const result = await lookupIsbn(isbn);
      applyLookup(proposal, result);
      if (!state.batchProcessing) {
        if (result.found) setProcessStatus('Návrh pro ISBN ' + isbn + ' je připraven ke kontrole.');
        else if (result.lookupStatus === 'missing') setProcessStatus('ISBN ' + isbn + ' se nepodařilo dohledat. Doplňte údaje ručně.');
        else setProcessStatus('Dohledání podle ISBN ' + isbn + ' se nezdařilo. Můžete to zkusit znovu.');
      }
    } catch (error) {
      proposal.lookupStatus = 'error';
      if (!state.batchProcessing) setProcessStatus('Dohledání podle ISBN ' + isbn + ' se nezdařilo. Můžete to zkusit znovu.');
      console.error(error);
    } finally {
      await persist(proposal);
      render();
    }
  });
}

async function addFromIsbn(isbn, photo = '') {
  await ready;
  const existing = state.proposals.find(proposal => isPending(proposal) && normalizeIsbn(proposal.isbn) === isbn);
  if (existing) {
    setFilter(existing.status);
    return { proposal: existing, repeated: true };
  }
  const rejected = state.proposals.find(proposal => proposal.status === 'rejected' &&
    !state.appliedIntake.has('proposal:' + proposal.id) && normalizeIsbn(proposal.isbn) === isbn);
  if (rejected) {
    rejected.status = 'review';
    rejected.rejectedAt = '';
    if (photo && !rejected.photo) rejected.photo = photo;
    await persist(rejected);
    setFilter('review');
    render();
    return { proposal: rejected, repeated: false };
  }
  const proposal = newProposal({ isbn, photo, lookupStatus: 'loading' });
  fillFromCatalog(proposal);
  state.proposals.unshift(proposal);
  await persist(proposal);
  setFilter('review');
  render();
  queueProposalLookup(proposal, isbn);
  return { proposal, repeated: false };
}

async function scanIsbn(isbn, photo) {
  const { proposal, repeated } = await addFromIsbn(isbn, photo);
  announceScan(proposal, repeated
    ? 'V návrzích už je kniha se stejným ISBN. Počet výtisků upravte v původním návrhu.'
    : 'Návrh pro ISBN ' + isbn + ' je připraven ke kontrole.');
  return { kind: repeated ? 'repeated' : 'isbn', proposal };
}

async function addFieldsProposal(fields, photo, source, recognitionNote = '') {
  const isbn = normalizeIsbn(fields.isbn);
  const proposal = newProposal({ isbn, photo, lookupStatus: isbn ? 'loading' : source });
  for (const name of ['title', 'author', 'publisher', 'year', 'edition', 'city']) {
    const value = String(fields[name] || '').trim();
    if (value) proposal[name] = value;
  }
  proposal.coverUrl = safeHttpUrl(fields.coverUrl || '');
  proposal.source = fields.catalogSource || source;
  proposal.recognitionNote = recognitionNote;
  proposal.confidence = Math.max(0, Math.min(1, Number(fields.confidence) || 0));
  fillFromCatalog(proposal);
  state.proposals.unshift(proposal);
  await persist(proposal);
  setFilter('review');
  render();
  if (isbn) queueProposalLookup(proposal, isbn);
  return proposal;
}

async function relookup(proposal) {
  const isbn = normalizeIsbn(proposal.isbn);
  if (!isbn && !proposal.title.trim()) {
    setItemError(proposal.id, 'Zadejte platné ISBN-13 nebo ISBN-10, případně název knihy.');
    return;
  }
  if (isbn) proposal.isbn = isbn;
  proposal.lookupStatus = 'loading';
  await persist(proposal);
  render();
  await scheduleLookup(async () => {
    try {
      const result = isbn
        ? await lookupIsbn(isbn)
        : await lookupByText({
            title: proposal.title,
            author: proposal.author,
            year: proposal.year,
            isbn: proposal.isbn,
            query: [proposal.title, proposal.author].filter(Boolean).join(' '),
          });
      applyLookup(proposal, result);
      if (!state.batchProcessing) {
        setProcessStatus(result.found
          ? 'Návrh je připraven ke kontrole.'
          : 'Dohledání se nezdařilo. Doplňte údaje ručně.');
      }
    } catch (error) {
      proposal.lookupStatus = 'error';
      console.error(error);
    } finally {
      await persist(proposal);
      render();
    }
  });
}

function setProcessStatus(message) {
  $('process-status').textContent = message;
}

// Po skenu je výsledek hned vidět v ovládacím panelu a nový návrh se sám
// posune do zorného pole (na mobilu je panel návrhů pod panelem s kamerou).
function revealProposal(id) {
  if (!id) return;
  requestAnimationFrame(() => {
    const article = $('proposal-list').querySelector('[data-id="' + id + '"]');
    if (!article) return;
    const heading = article.querySelector('.proposal-title');
    heading.setAttribute('tabindex', '-1');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    article.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
    heading.focus({ preventScroll: true });
    article.classList.add('is-new');
    setTimeout(() => article.classList.remove('is-new'), 4000);
  });
}

function announceScan(proposal, message) {
  const banner = $('scan-result');
  $('scan-result-text').textContent = message;
  banner.hidden = false;
  $('scan-result-link').hidden = !proposal;
  banner.dataset.proposalId = proposal?.id || '';
  if (proposal && !state.batchProcessing) revealProposal(proposal.id);
}

// Přihlášení knihovníka vypršelo. Stránka se načte znovu a ukáže přihlášení.
function sessionExpired() {
  if (state.sessionExpired) return;
  state.sessionExpired = true;
  setProcessStatus('Přihlášení vypršelo. Obnovte stránku a přihlaste se znovu.');
  setTimeout(() => location.replace('/pridat'), 1200);
}

function setProgress(value, text) {
  const progress = $('process-progress');
  progress.hidden = false;
  progress.value = value;
  setProcessStatus(text);
}

function finishProgress(added, manual, repeated, failed) {
  $('process-progress').hidden = true;
  const parts = [];
  if (added) parts.push('přidáno ' + added + (added === 1 ? ' kniha' : added < 5 ? ' knihy' : ' knih'));
  if (manual) parts.push('k ručnímu doplnění ' + manual);
  if (repeated) parts.push('opakované ISBN ' + repeated);
  if (failed) parts.push('selhalo ' + failed);
  setProcessStatus('Zpracování dokončeno' + (parts.length ? ': ' + parts.join(', ') : '') + '.');
}

async function fileToCanvas(file) {
  let source;
  let objectUrl = '';
  if ('createImageBitmap' in window) {
    source = await createImageBitmap(file);
  } else {
    objectUrl = URL.createObjectURL(file);
    source = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Fotografii se nepodařilo načíst.'));
      image.src = objectUrl;
    });
  }
  const draw = maxSide => {
    const scale = Math.min(1, maxSide / Math.max(source.width, source.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    canvas.getContext('2d', { alpha: false }).drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  };
  // Menší kopie se ukládá k návrhu, větší se používá jen pro OCR: Tesseract
  // potřebuje vyšší rozlišení, aby přečetl drobné písmo na titulní straně.
  const canvas = draw(1600);
  const ocrCanvas = Math.max(source.width, source.height) > 1600 ? draw(2200) : canvas;
  if (source.close) source.close();
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  return { canvas, ocrCanvas, photo: canvas.toDataURL('image/jpeg', 0.8) };
}

function getStaticReader() {
  if (!state.staticReader) state.staticReader = new ZXingBrowser.BrowserMultiFormatReader();
  return state.staticReader;
}

async function decodeCanvas(canvas) {
  let reader;
  try {
    reader = getStaticReader();
  } catch {
    return '';
  }
  const regions = [
    [0, 0, canvas.width, canvas.height],
    [0, 0, canvas.width, Math.round(canvas.height * 0.55)],
    [0, Math.round(canvas.height * 0.25), canvas.width, Math.round(canvas.height * 0.5)],
    [0, Math.round(canvas.height * 0.5), canvas.width, Math.round(canvas.height * 0.5)],
  ];
  for (const [x, y, width, height] of regions) {
    try {
      let source = canvas;
      if (x || y || width !== canvas.width || height !== canvas.height) {
        source = document.createElement('canvas');
        source.width = width;
        source.height = height;
        source.getContext('2d', { alpha: false }).drawImage(canvas, x, y, width, height, 0, 0, width, height);
      }
      const result = await reader.decodeFromCanvas(source);
      const isbn = normalizeIsbn(result?.getText?.() || result?.text || '');
      if (isbn) return isbn;
    } catch {
      // Další oblast může čárový kód obsahovat.
    }
  }
  return '';
}

async function recognizeWithVision(photo) {
  try {
    const token = isEmbed ? '' : (sessionStorage.getItem('farni-vision-token') || '').trim();
    if (!token) return { book: null, error: '' };
    const ready = await fetch('/api/vision-book', {
      headers: { Accept: 'application/json', 'x-intake-token': token },
      signal: AbortSignal.timeout(8000),
    });
    if (ready.status === 401) {
      const data = await ready.json().catch(() => ({}));
      if (String(data.error || '').includes('knihovník')) {
        sessionExpired();
        return { book: null, error: '' };
      }
      return { book: null, error: 'Vision model potřebuje platný přístupový kód.' };
    }
    if (!ready.ok || (await ready.json()).configured !== true) return { book: null, error: '' };
    const response = await fetch('/api/vision-book', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'x-intake-token': token,
      },
      body: JSON.stringify({ image: photo }),
      signal: AbortSignal.timeout(50000),
      referrerPolicy: 'same-origin',
    });
    if (response.status === 404 || response.status === 503) return { book: null, error: '' };
    if (response.status === 401) return { book: null, error: 'Vision model potřebuje přístupový kód.' };
    if (!response.ok) return { book: null, error: 'Vision model není dostupný.' };
    const data = await response.json();
    if (data.configured === false) return { book: null, error: '' };
    return { book: data.book || null, error: '' };
  } catch {
    return { book: null, error: 'Vision model neodpověděl.' };
  }
}

function rotateCanvas(canvas, direction = 1) {
  const rotated = document.createElement('canvas');
  rotated.width = canvas.height;
  rotated.height = canvas.width;
  const context = rotated.getContext('2d', { alpha: false });
  context.translate(rotated.width / 2, rotated.height / 2);
  context.rotate(direction * Math.PI / 2);
  context.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return rotated;
}

async function getOcrWorker() {
  if (!window.Tesseract?.createWorker) throw new Error('OCR knihovna se nenačetla.');
  if (!state.ocrWorkerPromise) {
    state.ocrWorkerPromise = (async () => {
      const worker = await Tesseract.createWorker('ces', 1, {
        workerPath: new URL('vendor/tesseract-worker.min.js', location.href).href,
        corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0',
        langPath: 'https://tessdata.projectnaptha.com/4.0.0',
      });
      // Fotky z mobilu nemají DPI; bez této hodnoty Tesseract hádá špatně.
      await worker.setParameters({ user_defined_dpi: '300', preserve_interword_spaces: '1' });
      return worker;
    })();
  }
  return state.ocrWorkerPromise;
}

function canvasFrom(image) {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d', { alpha: false }).putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
  return canvas;
}

// Tesseractu nejlépe sedí tmavý text na světlém podkladu. Na tmavé obálce
// s bílým textem proto obrázek obrátíme, jinde zvýšíme kontrast a doostříme.
function ocrVariantPlan(canvas) {
  const context = canvas.getContext('2d', { alpha: false });
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const gray = stretchContrast(toGrayscale(image));
  const dark = averageLuminance(gray) < 110;
  const plan = [{ name: dark ? 'obrácené barvy' : 'vyšší kontrast', make: () => canvasFrom(dark ? invert(gray) : gray) }];
  if (!dark) plan.push({ name: 'doostření', make: () => canvasFrom(sharpen(gray)) });
  plan.push({ name: 'původní fotografie', make: () => canvas });
  return plan;
}

async function recognizeOcr(canvas) {
  const worker = await getOcrWorker();
  const plan = ocrVariantPlan(canvas);
  const results = [];
  let bestCanvas = canvas;
  for (let index = 0; index < plan.length; index += 1) {
    if (!state.batchProcessing) setProcessStatus('Čtu text z fotografie… (pokus ' + (index + 1) + ' z ' + plan.length + ')');
    const variant = plan[index];
    const target = variant.make();
    const output = await worker.recognize(target);
    results.push({ text: output.data.text || '', confidence: Number(output.data.confidence) || 0, variant: variant.name });
    const { best } = pickBestOcr(results);
    if (best?.variant === variant.name) bestCanvas = target;
    if (best?.assessed.readable) break;
  }

  let { best } = pickBestOcr(results);
  // Hřbet bývá na fotce otočený o 90 stupňů a OCR z něj přečte jen pár písmen.
  const letterCount = (best?.text || '').replace(/[^A-Za-zÁ-Žá-ž]/g, '').length;
  if (canvas.height > canvas.width * 1.25 && letterCount < 12) {
    if (!state.batchProcessing) setProcessStatus('Text je krátký. Zkouším hřbet otočený o 90 stupňů…');
    const rotated = await worker.recognize(rotateCanvas(bestCanvas));
    results.push({ text: rotated.data.text || '', confidence: Number(rotated.data.confidence) || 0, variant: (best?.variant || '') + ' otočeno' });
    ({ best } = pickBestOcr(results));
  }
  return { text: best?.text || '', confidence: best?.confidence || 0, attempts: results.length, variant: best?.variant || '' };
}

async function processPhoto(canvas, photo, ocrCanvas = canvas) {
  const isbn = await decodeCanvas(canvas);
  if (isbn) return scanIsbn(isbn, photo);

  if (!state.batchProcessing) setProcessStatus('Čárový kód nenalezen. Zkouším rozpoznat obálku…');
  const vision = await recognizeWithVision(photo);
  if (vision.book?.title) {
    const note = [vision.book.note, vision.error].filter(Boolean).join(' ');
    const proposal = await addFieldsProposal(vision.book, photo, 'vision', note || 'Rozpoznáno vizuálním modelem.');
    announceScan(proposal, 'Návrh z fotografie je připraven ke kontrole: ' + proposal.title);
    return { kind: 'vision', proposal };
  }

  if (!state.batchProcessing) setProcessStatus('Obálku se nepodařilo přečíst. Čtu text z fotografie…');
  let raw = '';
  try {
    const ocr = await recognizeOcr(ocrCanvas);
    raw = ocr.text.trim().slice(0, 2000);
    const { candidate, readable, multiple } = assessOcr(ocr.text, { confidence: ocr.confidence });
    if (multiple) {
      const proposal = await addFieldsProposal({}, photo, 'manual', 'Na fotografii je více knih. Vyfoťte prosím jednu knihu, nebo je naskenujte po jedné.');
      proposal.recognitionRaw = raw;
      await persist(proposal);
      announceScan(proposal, 'Skenování proběhlo, ale fotografie obsahuje více knih. Návrh je připraven k ručnímu doplnění.');
      return { kind: 'manual', proposal };
    }
    if (candidate.isbn) return scanIsbn(candidate.isbn, photo);
    if (readable) {
      setProcessStatus('Text je přečtený. Ověřuji údaje v katalogu…');
      const catalog = await lookupByText(candidate);
      // Bez autora, shody v katalogu i jistoty je „název“ jen pravděpodobný šum.
      if (catalog.found || candidate.author || (candidate.ok && ocr.confidence >= 55)) {
        const fields = { ...candidate, ...catalog.fields, catalogSource: catalog.source || '' };
        const note = catalog.found
          ? 'Údaje byly dohledány podle textu z fotografie. Zkontrolujte je prosím.'
          : 'Údaje byly přečteny lokálním OCR. Zkontrolujte je prosím.';
        const proposal = await addFieldsProposal(fields, photo, 'ocr', note);
        proposal.recognitionRaw = raw;
        await persist(proposal);
        announceScan(proposal, 'Návrh je připraven ke kontrole: ' + (proposal.title || 'bez názvu'));
        return { kind: 'ocr', proposal };
      }
    }
  } catch (error) {
    console.error(error);
    const proposal = await addFieldsProposal({}, photo, 'manual', 'Fotografii se nepodařilo zpracovat. Doplňte údaje ručně.');
    announceScan(proposal, 'Skenování proběhlo, ale zpracování selhalo. Návrh je připraven k ručnímu doplnění.');
    return { kind: 'manual', proposal };
  }

  const proposal = await addFieldsProposal({}, photo, 'manual', 'Text na fotografii se nepodařilo spolehlivě přečíst. Doplňte název a autora ručně.');
  proposal.recognitionRaw = raw;
  await persist(proposal);
  announceScan(proposal, 'Skenování proběhlo, ale text se nepodařilo přečíst. Návrh je připraven k ručnímu doplnění.');
  return { kind: 'manual', proposal };
}

async function processFiles(files) {
  await ready;
  if (!files.length) return;
  state.batchProcessing = true;
  $('photo-input').disabled = true;
  $('photo-button').disabled = true;
  let added = 0;
  let manual = 0;
  let repeated = 0;
  let failed = 0;
  let lastProposal = null;
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    setProgress(Math.round((index / files.length) * 100), 'Zpracovávám fotografii ' + (index + 1) + ' z ' + files.length + '…');
    if (!file.type.startsWith('image/') || file.size > 20 * 1024 * 1024) {
      failed += 1;
      continue;
    }
    try {
      const { canvas, ocrCanvas, photo } = await fileToCanvas(file);
      const { kind, proposal } = await processPhoto(canvas, photo, ocrCanvas);
      if (proposal) lastProposal = proposal;
      if (kind === 'manual') manual += 1;
      else if (kind === 'repeated') repeated += 1;
      else added += 1;
    } catch (error) {
      failed += 1;
      console.error(error);
    }
  }
  state.batchProcessing = false;
  $('photo-input').disabled = false;
  $('photo-button').disabled = false;
  $('photo-input').value = '';
  finishProgress(added, manual, repeated, failed);
  render();
  announceScan(lastProposal, $('process-status').textContent +
    (lastProposal ? ' Nejnovější návrh je zvýrazněný.' : ''));
}

function captureVideoFrame() {
  const video = $('camera');
  if (!video.videoWidth || !video.videoHeight) return null;
  const draw = maxSide => {
    const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext('2d', { alpha: false }).drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas;
  };
  const canvas = draw(1600);
  return { canvas, ocrCanvas: draw(2200), photo: canvas.toDataURL('image/jpeg', 0.86) };
}

async function captureAndRecognize() {
  const frame = captureVideoFrame();
  if (!frame) {
    setProcessStatus('Kamera ještě není připravená. Zkuste to za chvíli.');
    return;
  }
  // Fotografie pro OCR se pořizuje ve vyšším rozlišení než náhled k návrhu.
  const toggle = $('camera-toggle');
  toggle.disabled = true;
  toggle.setAttribute('aria-busy', 'true');
  toggle.querySelector('span').textContent = 'Rozpoznávám…';
  setProcessStatus('Zpracovávám fotografii knihy…');
  try {
    await processPhoto(frame.canvas, frame.photo, frame.ocrCanvas);
  } catch (error) {
    console.error(error);
    setProcessStatus('Fotografii se nepodařilo zpracovat. Zkuste to znovu.');
  } finally {
    toggle.disabled = false;
    toggle.removeAttribute('aria-busy');
    toggle.querySelector('span').textContent = 'Vyfotit a rozpoznat';
  }
}

function cameraErrorMessage(error) {
  if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') return 'Přístup ke kameře byl zamítnut. Povolte kameru v nastavení prohlížeče nebo nahrajte fotografii.';
  if (error?.name === 'NotFoundError' || error?.name === 'OverconstrainedError') return 'Kamera nebyla nalezena. Zkontrolujte připojení nebo nahrajte fotografii.';
  if (error?.name === 'NotReadableError') return 'Kameru používá jiná aplikace. Zavřete ji a zkuste to znovu.';
  return 'Kameru se nepodařilo spustit. Zkontrolujte oprávnění nebo nahrajte fotografii.';
}

function showCameraError(message) {
  $('camera-error').textContent = message;
  $('camera-error').hidden = false;
  $('camera').hidden = true;
  $('camera-empty').hidden = true;
  $('camera-stop').hidden = true;
  $('camera-frame').setAttribute('aria-busy', 'false');
  $('camera-toggle').querySelector('span').textContent = 'Zkusit kameru znovu';
}

async function startCamera() {
  await ready;
  if (!window.isSecureContext) {
    showCameraError('Kamera funguje jen na HTTPS nebo na localhost. Otevřete nástroj přes zabezpečenou adresu.');
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    showCameraError('Tento prohlížeč nepodporuje kameru. Nahrát fotografie můžete i tak.');
    return;
  }
  stopCamera();
  const toggle = $('camera-toggle');
  toggle.disabled = true;
  toggle.setAttribute('aria-busy', 'true');
  toggle.querySelector('span').textContent = 'Zapínám kameru…';
  $('camera-error').hidden = true;
  $('camera-frame').setAttribute('aria-busy', 'true');
  try {
    state.cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    });
    const video = $('camera');
    video.srcObject = state.cameraStream;
    await video.play();
    video.hidden = false;
    $('camera-empty').hidden = true;
    $('camera-stop').hidden = false;
    toggle.querySelector('span').textContent = 'Vyfotit a rozpoznat';
    setProcessStatus('Kamera běží. Zaměřte čárový kód s ISBN, nebo celou obálku, a stiskněte Vyfotit.');
  } catch (error) {
    stopCamera();
    showCameraError(cameraErrorMessage(error));
    console.error(error);
  } finally {
    toggle.disabled = false;
    toggle.removeAttribute('aria-busy');
    $('camera-frame').setAttribute('aria-busy', 'false');
  }
}

function stopCamera() {
  state.cameraStream?.getTracks().forEach(track => track.stop());
  state.cameraStream = null;
  const video = $('camera');
  if (video.srcObject) video.srcObject = null;
  video.hidden = true;
  $('camera-empty').hidden = false;
  $('camera-error').hidden = true;
  $('camera-stop').hidden = true;
  $('camera-toggle').querySelector('span').textContent = 'Zapnout kameru';
}

async function loadCatalog() {
  $('catalog-retry').disabled = true;
  try {
    const response = await fetch('catalog.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('Katalog vrátil HTTP ' + response.status);
    const data = await response.json();
    state.catalog = Array.isArray(data.books) ? data.books : [];
    state.appliedIntake = new Set(Array.isArray(data.appliedIntake) ? data.appliedIntake : []);
    state.categories = data.categories && typeof data.categories === 'object' ? data.categories : {};
    $('catalog-error').hidden = true;
    for (const proposal of state.proposals) fillFromCatalog(proposal);
    render();
  } catch (error) {
    $('catalog-error').hidden = false;
    console.error(error);
  } finally {
    $('catalog-retry').disabled = false;
  }
}

function setFilter(filter) {
  if (!filters.has(filter)) return;
  state.filter = filter;
  state.selected.clear();
  const url = new URL(location.href);
  url.searchParams.set('stav', filter);
  history.replaceState(null, '', url);
  render();
}

function lookupNote(proposal) {
  if (proposal.lookupStatus === 'loading') return 'Dohledávám údaje podle ISBN…';
  if (proposal.lookupStatus === 'found') return 'Návrh podle: ' + (proposal.source || 'catalogového zdroje') + '. Údaje si prosím zkontrolujte.';
  if (proposal.lookupStatus === 'missing') return 'ISBN se nepodařilo dohledat. Doplňte název a oddělení ručně.';
  if (proposal.lookupStatus === 'error') return 'Dohledání se nezdařilo. Můžete to zkusit znovu nebo doplnit údaje ručně.';
  if (proposal.lookupStatus === 'vision') return proposal.recognitionNote || 'Návrh rozpoznaný vizuálním modelem. Zkontrolujte ho prosím.';
  if (proposal.lookupStatus === 'ocr') return proposal.recognitionNote || 'Návrh přečtený lokálním OCR. Zkontrolujte ho prosím.';
  return proposal.recognitionNote || 'Fotografii se nepodařilo rozpoznat. Doplňte údaje ručně.';
}

function populateShelfSelect(select, selected) {
  select.replaceChildren();
  const empty = new Option('Vyberte oddělení', '');
  select.add(empty);
  for (const [id, label] of Object.entries(state.categories)) select.add(new Option(label, id));
  select.value = selected || '';
}

function refreshDuplicateNotes(proposal, elements) {
  const matches = findMatchingEditions(state.catalog, proposal);
  const duplicate = matches.length === 1 ? matches[0] : undefined;
  proposal.duplicateId = duplicate?.id ?? null;
  const similar = matches.length ? [] : findSimilarEditions(state.catalog, proposal);
  const [possible] = similar;
  const suggested = proposal.status === 'review'
    ? suggestIntakeShelf(state.categories, proposal, duplicate || (similar.length === 1 ? possible : undefined)) : '';
  elements.shelfSuggestion.hidden = !suggested || suggested === proposal.shelf;
  elements.shelfSuggestionText.textContent = suggested ? 'Návrh oddělení: ' + shelfLabel(suggested) : '';
  elements.useShelf.value = suggested;

  elements.duplicate.hidden = !matches.length && !similar.length;
  if (duplicate) {
    elements.duplicateLabel.textContent = 'Stejné vydání v katalogu';
    const identity = [duplicate.title, duplicate.author, duplicate.year].filter(Boolean).join(', ');
    elements.duplicateText.textContent = identity + '. Oddělení „' + shelfLabel(duplicate.shelf) +
      '“. Po importu se navýší počet výtisků.';
  } else if (matches.length > 1) {
    elements.duplicateLabel.textContent = 'Shoda s více záznamy';
    elements.duplicateText.textContent = 'V katalogu odpovídá ' + matches.length +
      ' záznamů. Ověřte údaje o vydání před schválením.';
  } else if (possible) {
    elements.duplicateLabel.textContent = 'Možná duplicita v katalogu';
    elements.duplicateText.textContent = similar.length === 1
      ? [possible.title, possible.author, possible.year].filter(Boolean).join(', ') +
        '. Porovnejte ISBN, rok a vydání.'
      : 'Stejný název má ' + similar.length + ' možných záznamů. Porovnejte ISBN, rok a vydání.';
  }
  elements.approveLabel.textContent = duplicate ? 'Schválit výtisk' : 'Schválit';

  const pending = isPending(proposal) ? otherPendingProposals(proposal) : [];
  const repeated = findMatchingEditions(pending, proposal);
  const similarPending = repeated.length ? [] : findSimilarEditions(pending, proposal);
  elements.queueDuplicate.hidden = !repeated.length && !similarPending.length;
  elements.queueDuplicateLabel.textContent = repeated.length ? 'Stejné vydání v návrzích' : 'Podobný návrh v dávce';
  elements.queueDuplicateText.textContent = repeated.length
    ? 'Porovnejte oba návrhy. Více výtisků zadejte v jednom návrhu.'
    : 'Porovnejte údaje s druhým návrhem před schválením.';
}

function refreshSummary(proposal, elements) {
  elements.title.textContent = proposal.title || 'Název zatím není vyplněný';
  elements.byline.textContent = [proposal.author, proposal.year].filter(Boolean).join(', ') || 'Autor a rok nejsou známé';
  elements.facts.isbn.textContent = proposal.isbn || 'Chybí';
  elements.facts.publisher.textContent = proposal.publisher || 'Není známý';
  elements.facts.year.textContent = proposal.year || 'Není známý';
  elements.facts.shelf.textContent = shelfLabel(proposal.shelf);
  elements.facts.copies.textContent = String(proposal.copies || 1);
  elements.lookup.textContent = lookupNote(proposal);
  elements.ocr.hidden = !proposal.recognitionRaw;
  elements.ocrRaw.textContent = proposal.recognitionRaw || '';
  elements.select.setAttribute('aria-label', 'Vybrat knihu: ' + (proposal.title || 'návrh bez názvu'));
  if (proposal.photo) elements.image.alt = 'Fotografie knihy ' + (proposal.title || 'bez názvu');
  refreshDuplicateNotes(proposal, elements);
  elements.relookup.hidden = proposal.status !== 'review' ||
    !(proposal.isbn || proposal.title) ||
    !['missing', 'error', 'ocr', 'vision', 'manual'].includes(proposal.lookupStatus);
}

function setItemError(id, message) {
  const article = $('proposal-list').querySelector('[data-id="' + id + '"]');
  if (!article) return;
  const error = article.querySelector('.item-error');
  error.textContent = message;
  error.hidden = !message;
}

function showPhoto(proposal, elements) {
  const image = elements.image;
  const fallback = elements.fallback;
  const source = proposal.photo || safeHttpUrl(proposal.coverUrl);
  image.onload = () => {
    image.hidden = false;
    fallback.hidden = true;
  };
  image.onerror = () => {
    image.hidden = true;
    image.removeAttribute('src');
    fallback.hidden = false;
  };
  if (source) {
    image.alt = proposal.photo ? 'Fotografie knihy ' + (proposal.title || 'bez názvu') : '';
    image.src = source;
  } else {
    image.hidden = true;
    fallback.hidden = false;
  }
}

function renderProposal(proposal) {
  const fragment = $('proposal-template').content.cloneNode(true);
  const article = fragment.querySelector('.proposal');
  article.dataset.id = proposal.id;
  article.classList.toggle('is-final', proposal.status !== 'review');
  const image = document.createElement('img');
  image.className = 'photo-thumb';
  image.alt = '';
  image.decoding = 'async';
  image.hidden = true;
  fragment.querySelector('.proposal-photo').prepend(image);
  const elements = {
    select: fragment.querySelector('.item-select'),
    image,
    fallback: fragment.querySelector('.photo-fallback'),
    title: fragment.querySelector('.proposal-title'),
    byline: fragment.querySelector('.proposal-byline'),
    badge: fragment.querySelector('.state-badge'),
    lookup: fragment.querySelector('.lookup-note'),
    ocr: fragment.querySelector('.ocr-details'),
    ocrRaw: fragment.querySelector('.ocr-raw'),
    duplicate: fragment.querySelector('.catalog-duplicate'),
    duplicateLabel: fragment.querySelector('.catalog-duplicate strong'),
    duplicateText: fragment.querySelector('.catalog-duplicate span'),
    queueDuplicate: fragment.querySelector('.queue-duplicate'),
    queueDuplicateLabel: fragment.querySelector('.queue-duplicate strong'),
    queueDuplicateText: fragment.querySelector('.queue-duplicate span'),
    facts: Object.fromEntries([...fragment.querySelectorAll('[data-fact]')].map(node => [node.dataset.fact, node])),
    shelfField: fragment.querySelector('[data-field="shelf"]'),
    shelfSuggestion: fragment.querySelector('.shelf-suggestion'),
    shelfSuggestionText: fragment.querySelector('.shelf-suggestion p'),
    useShelf: fragment.querySelector('.use-shelf'),
    details: fragment.querySelector('.edit-details'),
    approve: fragment.querySelector('.item-approve'),
    approveLabel: fragment.querySelector('.item-approve span'),
    reject: fragment.querySelector('.item-reject'),
    restore: fragment.querySelector('.item-restore'),
    relookup: fragment.querySelector('.item-relookup'),
    error: fragment.querySelector('.item-error'),
  };
  elements.title.id = 'proposal-title-' + proposal.id;
  elements.title.tabIndex = -1;
  article.setAttribute('aria-labelledby', elements.title.id);
  elements.select.checked = state.selected.has(proposal.id);
  elements.select.disabled = proposal.status !== 'review';
  elements.badge.textContent = proposal.status === 'approved' ? 'Schváleno' : proposal.status === 'rejected' ? 'Odmítnuto' : 'Ke kontrole';
  elements.badge.classList.toggle('is-approved', proposal.status === 'approved');
  elements.badge.classList.toggle('is-rejected', proposal.status === 'rejected');
  elements.approve.hidden = proposal.status !== 'review';
  elements.reject.hidden = proposal.status !== 'review';
  elements.restore.hidden = proposal.status === 'review';
  fragment.querySelector('.final-shelf').hidden = proposal.status === 'review';
  fragment.querySelector('.shelf-field').hidden = proposal.status !== 'review';
  elements.shelfField.disabled = !Object.keys(state.categories).length;
  showPhoto(proposal, elements);
  refreshSummary(proposal, elements);

  for (const field of fragment.querySelectorAll('[data-field]')) {
    const name = field.dataset.field;
    if (name === 'shelf') populateShelfSelect(field, proposal.shelf);
    else field.value = proposal[name] ?? '';
    field.addEventListener('input', () => {
      if (name === 'copies') proposal.copies = Math.max(1, Math.min(99, Number(field.value) || 1));
      else proposal[name] = field.value;
      refreshSummary(proposal, elements);
    });
    field.addEventListener('change', async () => {
      if (name === 'isbn') {
        const normalized = normalizeIsbn(field.value);
        if (field.value.trim() && !normalized) {
          field.setAttribute('aria-invalid', 'true');
          elements.error.textContent = 'ISBN má chybnou kontrolní číslici nebo formát.';
          elements.error.hidden = false;
          return;
        }
        field.removeAttribute('aria-invalid');
        proposal.isbn = normalized;
        field.value = normalized;
        elements.error.hidden = true;
      }
      refreshSummary(proposal, elements);
      await persist(proposal);
    });
  }

  elements.useShelf.addEventListener('click', async () => {
    proposal.shelf = elements.useShelf.value;
    elements.shelfField.value = proposal.shelf;
    elements.shelfField.focus({ preventScroll: true });
    refreshSummary(proposal, elements);
    await persist(proposal);
  });

  elements.select.addEventListener('change', () => {
    if (elements.select.checked) state.selected.add(proposal.id);
    else state.selected.delete(proposal.id);
    updateBulkControls();
  });
  elements.approve.addEventListener('click', () => approveOne(proposal.id));
  elements.reject.addEventListener('click', async () => {
    proposal.status = 'rejected';
    proposal.rejectedAt = new Date().toISOString();
    state.selected.delete(proposal.id);
    await persist(proposal);
    render();
    setProcessStatus('Návrh byl přesunut mezi odmítnuté. Lze ho vrátit ke kontrole.');
  });
  elements.restore.addEventListener('click', async () => {
    proposal.status = 'review';
    proposal.rejectedAt = '';
    await persist(proposal);
    render();
  });
  elements.relookup.addEventListener('click', () => relookup(proposal));
  return fragment;
}

function visibleProposals() {
  return state.proposals
    .filter(proposal => proposal.status === state.filter)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

function updateBulkControls() {
  const visible = visibleProposals();
  const selectedVisible = visible.filter(proposal => state.selected.has(proposal.id));
  const selectAll = $('select-all');
  selectAll.disabled = !visible.length || state.loading;
  selectAll.checked = visible.length > 0 && selectedVisible.length === visible.length;
  selectAll.indeterminate = selectedVisible.length > 0 && selectedVisible.length < visible.length;
  $('approve-selected').disabled = selectedVisible.length === 0;
  $('selection-count').textContent = selectedVisible.length ? 'Vybráno: ' + selectedVisible.length : '';
}

function render() {
  const counts = { review: 0, approved: 0, rejected: 0 };
  for (const proposal of state.proposals) counts[proposal.status] = (counts[proposal.status] || 0) + 1;
  for (const button of document.querySelectorAll('[data-filter]')) {
    const filter = button.dataset.filter;
    button.setAttribute('aria-pressed', String(filter === state.filter));
    button.querySelector('[data-count]').textContent = String(counts[filter] || 0);
  }
  $('export-button').disabled = counts.approved === 0;
  const list = $('proposal-list');
  list.setAttribute('aria-busy', String(state.loading));
  list.replaceChildren();
  if (state.loading) {
    for (let index = 0; index < 3; index += 1) {
      const skeleton = document.createElement('li');
      skeleton.className = 'skeleton';
      skeleton.setAttribute('aria-hidden', 'true');
      const photo = document.createElement('div');
      photo.className = 'skeleton-photo';
      const content = document.createElement('div');
      content.append(document.createElement('div'));
      content.firstElementChild.className = 'skeleton-line';
      const short = document.createElement('div');
      short.className = 'skeleton-line is-short';
      content.append(short);
      skeleton.append(photo, content);
      list.append(skeleton);
    }
    $('empty-state').hidden = true;
    updateBulkControls();
    return;
  }
  const visible = visibleProposals();
  for (const proposal of visible) list.append(renderProposal(proposal));
  $('empty-state').hidden = visible.length > 0;
  if (!visible.length) {
    $('empty-state').querySelector('h3').textContent = state.filter === 'approved'
      ? 'Zatím nejsou schválené knihy'
      : state.filter === 'rejected' ? 'Odmítnuté návrhy jsou prázdné' : 'Zatím tu nejsou žádné knihy';
    $('empty-state').querySelector('p').textContent = state.filter === 'approved'
      ? 'Nejprve zkontrolujte návrhy a schvalte pouze správné údaje.'
      : state.filter === 'rejected' ? 'Zamítnuté položky můžete kdykoli vrátit ke kontrole.' : 'Zapněte kameru, nahrajte fotografie titulní strany nebo hřbetu, případně zadejte ISBN ručně.';
  }
  updateBulkControls();
}

function validationError(proposal, catalogMatches) {
  if (!proposal.title.trim()) return { message: 'Vyplňte název knihy.', field: 'title' };
  if (!proposal.shelf || !Object.hasOwn(state.categories, proposal.shelf)) {
    return { message: 'Vyberte oddělení, do kterého kniha patří.', field: 'shelf' };
  }
  if (proposal.isbn && !normalizeIsbn(proposal.isbn)) {
    return { message: 'Opravte ISBN nebo ho nechte prázdné.', field: 'isbn' };
  }
  if (catalogMatches.length > 1) {
    return { message: 'Kniha odpovídá více záznamům. Nejdřív ověřte její vydání v katalogu.', field: proposal.isbn ? 'isbn' : 'year' };
  }
  const approved = otherPendingProposals(proposal).filter(item => item.status === 'approved');
  if (findMatchingEditions(approved, proposal).length) {
    return { message: 'Toto vydání už je schválené v jiném návrhu. Počet výtisků upravte tam.', field: 'copies' };
  }
  return null;
}

function focusInvalid(id, field = 'title') {
  requestAnimationFrame(() => {
    const article = $('proposal-list').querySelector('[data-id="' + id + '"]');
    if (!article) return;
    const control = article.querySelector('[data-field="' + field + '"]');
    const details = control?.closest('details');
    if (details) details.open = true;
    control?.focus();
  });
}

async function approveOne(id) {
  const proposal = state.proposals.find(item => item.id === id);
  if (!proposal) return;
  const matches = findMatchingEditions(state.catalog, proposal);
  const error = validationError(proposal, matches);
  if (error) {
    setItemError(id, error.message);
    focusInvalid(id, error.field);
    return;
  }
  proposal.duplicateId = matches[0]?.id ?? null;
  proposal.status = 'approved';
  proposal.approvedAt = new Date().toISOString();
  state.selected.delete(id);
  await persist(proposal);
  render();
  setProcessStatus('Kniha je schválená pro export. Do katalogu se zapíše až po importu.');
}

async function approveSelected() {
  const candidates = state.proposals.filter(proposal => state.selected.has(proposal.id) && proposal.status === 'review');
  const invalid = [];
  let approved = 0;
  for (const proposal of candidates) {
    const matches = findMatchingEditions(state.catalog, proposal);
    const error = validationError(proposal, matches);
    if (error) {
      invalid.push({ proposal, error });
      continue;
    }
    proposal.status = 'approved';
    proposal.approvedAt = new Date().toISOString();
    approved += 1;
    proposal.duplicateId = matches[0]?.id ?? null;
    await persist(proposal);
  }
  state.selected.clear();
  render();
  if (invalid.length) {
    setItemError(invalid[0].proposal.id, invalid[0].error.message);
    focusInvalid(invalid[0].proposal.id, invalid[0].error.field);
    setProcessStatus('Schváleno ' + approved + '. Zbývá opravit ' + invalid.length + ' neplatných položek.');
  } else {
    setProcessStatus('Schváleno ' + approved + ' položek pro export.');
  }
}

function exportApproved() {
  const approved = state.proposals.filter(proposal => proposal.status === 'approved');
  if (!approved.length) return;
  const books = approved.map(proposal => ({
    proposalId: proposal.id,
    title: proposal.title.trim(),
    author: proposal.author.trim(),
    edition: proposal.edition.trim(),
    publisher: proposal.publisher.trim(),
    city: proposal.city.trim(),
    year: proposal.year.trim(),
    shelf: proposal.shelf,
    isbn: normalizeIsbn(proposal.isbn),
    copies: Math.max(1, Math.min(99, Number(proposal.copies) || 1)),
    coverUrl: safeHttpUrl(proposal.coverUrl),
    source: proposal.source,
    duplicateId: proposal.duplicateId || undefined,
  }));
  const payload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    catalog: 'farni-knihovna',
    books,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'schvalene-knihy-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setProcessStatus('Připraven soubor s ' + approved.length + (approved.length === 1 ? ' schválenou knihou' : ' schválenými knihami') + '.');
}

$('camera-toggle').addEventListener('click', () => {
  if (state.cameraStream) captureAndRecognize();
  else startCamera();
});
$('camera-stop').addEventListener('click', stopCamera);
$('photo-button').addEventListener('click', () => $('photo-input').click());
$('photo-input').addEventListener('change', event => processFiles([...event.target.files]));
$('scan-result-link').addEventListener('click', () => revealProposal($('scan-result').dataset.proposalId));
const visionToken = $('vision-token');
if (isEmbed) {
  const details = visionToken.closest('details');
  if (details) details.hidden = true;
  for (const link of document.querySelectorAll('a[href="index.html"]')) link.href = 'index.html?embed=1';
}
try { visionToken.value = sessionStorage.getItem('farni-vision-token') || ''; } catch {}
visionToken.addEventListener('input', () => {
  try {
    if (visionToken.value) sessionStorage.setItem('farni-vision-token', visionToken.value);
    else sessionStorage.removeItem('farni-vision-token');
  } catch {}
});
$('isbn-form').addEventListener('submit', async event => {
  event.preventDefault();
  const input = $('isbn-input');
  const isbn = normalizeIsbn(input.value);
  const help = $('isbn-help');
  if (!isbn) {
    input.setAttribute('aria-invalid', 'true');
    help.textContent = 'Zadejte platné ISBN-13 nebo ISBN-10.';
    help.classList.add('is-error');
    input.focus();
    return;
  }
  input.removeAttribute('aria-invalid');
  help.textContent = '';
  help.classList.remove('is-error');
  await scanIsbn(isbn);
  input.value = '';
  render();
});
$('catalog-retry').addEventListener('click', loadCatalog);
$('export-button').addEventListener('click', exportApproved);
$('approve-selected').addEventListener('click', approveSelected);
$('select-all').addEventListener('change', event => {
  for (const proposal of visibleProposals()) {
    if (event.target.checked) state.selected.add(proposal.id);
    else state.selected.delete(proposal.id);
  }
  render();
});
for (const button of document.querySelectorAll('[data-filter]')) {
  button.addEventListener('click', () => setFilter(button.dataset.filter));
}
$('empty-scan').addEventListener('click', () => {
  $('capture-title').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  $('camera-toggle').focus({ preventScroll: true });
});
window.addEventListener('popstate', () => {
  state.filter = filterFromUrl();
  state.selected.clear();
  render();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.cameraStream) stopCamera();
});
window.addEventListener('pagehide', stopCamera);

async function initVisionSettings() {
  if (isEmbed) return;
  const input = $('vision-token');
  const status = $('vision-status');
  try {
    const response = await fetch('/api/vision-book', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 401) {
      status.textContent = 'Server je připraven. Zadejte přístupový kód k vizuálnímu modelu.';
      return;
    }
    if (!response.ok) throw new Error('Vision HTTP ' + response.status);
    const data = await response.json();
    if (data.configured === false) {
      input.disabled = true;
      input.value = '';
      try { sessionStorage.removeItem('farni-vision-token'); } catch {}
      status.textContent = 'Vizuální model není na serveru nastavený. Nástroj použije lokální OCR.';
      return;
    }
    status.textContent = 'Server je připraven. Zadejte přístupový kód k vizuálnímu modelu.';
  } catch {
    status.textContent = 'Stav vizuálního modelu se nepodařilo zjistit. Lokální OCR zůstává dostupné.';
  }
}

async function start() {
  render();
  try {
    state.proposals = (await readProposals()).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  } catch (error) {
    state.storageAvailable = false;
    $('save-status').textContent = 'Uložené návrhy nejsou dostupné. Data se neukládají trvale.';
    console.error(error);
  }
  state.loading = false;
  if (state.storageAvailable && !pendingSaves) $('save-status').textContent = state.proposals.length ? 'Uloženo v tomto prohlížeči.' : 'Připraveno pro první fotografii.';
  render();
  resolveReady();
  void initVisionSettings();
  await loadCatalog();
}

start();
