// Cloudflare Worker: statické assety, proxy pro Google Books a volitelný vision model.

import { config } from '../dist/config.js';

export { IntakeLoginRateLimiter } from './intake-login-rate-limiter.js';

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    },
  });
}

function clean(value, max) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

// --- Stavy knih (vypůjčeno / ztraceno) ---------------------------------------
// Tabulka stavů je veřejně čitelná, obsahuje jen číslo knihy a stav.

const STATE_SHEET_URL = config.stavSheetUrl;

function stripDiacritics(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function normalizeBookState(value) {
  const text = stripDiacritics(String(value || '').replace(/^"|"$/g, '').trim());
  if (!text) return '';
  if (/^(vypujceno|pujceno|vypujcena|pujcena|vypujcene|pujcene|borrowed)$/.test(text)) return 'borrowed';
  if (/^(ztraceno|ztracena|ztracene|ztrata|lost|missing)$/.test(text)) return 'lost';
  return '';
}

function parseCsvRows(csv) {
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

export function parseStateCsv(csv) {
  const rows = parseCsvRows(String(csv || ''));
  const result = { byId: {}, byTitle: {} };
  if (!rows.length) return result;
  const header = rows[0].map(value => stripDiacritics(value).trim());
  const idColumn = header.findIndex(value => /^(id|id knihy|id knihy v katalogu|kod|nazev|nazev knihy|kniha|titul)$/.test(value));
  const statusColumn = header.findIndex(value => /^(stav|status)$/.test(value));
  if (idColumn < 0 || statusColumn < 0) return result;
  for (const row of rows.slice(1)) {
    const key = String(row[idColumn] || '').trim();
    const status = normalizeBookState(row[statusColumn]);
    if (!key || !status) continue;
    const id = Number(key);
    if (Number.isInteger(id) && id > 0) {
      result.byId[id] = status;
    } else {
      const title = stripDiacritics(key).replace(/\s+/g, ' ').trim();
      if (title) result.byTitle[title] = status;
    }
  }
  return result;
}

async function bookStates() {
  const response = await fetch(STATE_SHEET_URL, {
    headers: { 'Accept': 'text/csv' },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return parseStateCsv(await response.text());
}

export function normalizeVisionBook(value) {
  const book = value && typeof value === 'object' ? value : {};
  const confidence = Number(book.confidence);
  return {
    title: clean(book.title, 300),
    author: clean(book.author, 200),
    publisher: clean(book.publisher, 200),
    year: clean(book.year, 4),
    edition: clean(book.edition, 120),
    city: clean(book.city, 120),
    isbn: clean(book.isbn, 24),
    confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0,
    note: clean(book.note, 500),
  };
}

export function parseVisionContent(content) {
  let text = '';
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) text = content.map(part => part?.text || '').join('\n');
  text = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  if (!text) return null;
  try {
    return normalizeVisionBook(JSON.parse(text));
  } catch {
    return null;
  }
}

function htmlClean(value) {
  return String(value || '')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, '&')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function jsonLdBooks(html) {
  const books = [];
  for (const match of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const value = JSON.parse(match[1]);
      for (const candidate of Array.isArray(value?.['@graph']) ? value['@graph'] : [value]) {
        const types = Array.isArray(candidate?.['@type']) ? candidate['@type'] : [candidate?.['@type']];
        if (types.includes('Book')) books.push(candidate);
      }
    } catch {}
  }
  return books;
}

function names(value) {
  if (Array.isArray(value)) return value.map(item => item?.name || item).filter(Boolean);
  return value?.name ? [value.name] : value ? [value] : [];
}

export function parseDbkDetail(html, url = '') {
  const data = jsonLdBooks(html)[0];
  if (!data?.name) return null;
  const ratingText = html.match(/class=['"]ratValue['"]>(\d{1,3})\s*<em>/);
  const votesText = html.match(/<i>\s*([\d\s\u00a0]+)\s*(?:hodnocen[íi]|čtenář\w*|hlas\w*)/i);
  return {
    id: url.match(/\/prehled-knihy\/([a-z0-9-]+-\d+)/)?.[1] || '',
    title: clean(data.name, 300),
    creators: names(data.author),
    publisher: names(data.publisher).join(', '),
    published: clean(data.datePublished, 4),
    cover: clean(data.image, 1000),
    isbn: clean(data.isbn, 24),
    rating: ratingText ? Number(ratingText[1])
      : data.aggregateRating?.ratingValue ? Math.round(Number(data.aggregateRating.ratingValue) * 20) : undefined,
    votes: votesText ? Number(votesText[1].replace(/[\s\u00a0]/g, ''))
      : data.aggregateRating?.ratingCount ? Number(data.aggregateRating.ratingCount) : undefined,
    provider: 'Databáze knih',
    sourceUrl: url,
  };
}

export function parseDbkSearch(html) {
  const found = [];
  const seen = new Set();
  for (const block of html.split('<hr />')) {
    const slug = (block.match(/\/prehled-knihy\/([a-z0-9-]+-\d+)/) || [])[1];
    if (!slug || seen.has(slug)) continue;
    const title = htmlClean((block.match(/<a class='new' type='book'[^>]*>([^<]+)<\/a>/) ||
      block.match(/title="([^"]+)" class="img_39_left/) || [])[1] || '');
    if (!title) continue;
    const meta = htmlClean((block.match(/<span class='pozn'>([^<]*)<\/span>/) || [])[1] || '');
    const year = (meta.match(/\b(\d{4})\b/) || [])[1] || '';
    const author = meta.replace(/\b\d{4}\b/, '').replace(/^[\s,]+|[\s,]+$/g, '').trim();
    const cover = (block.match(/<img src="(https:\/\/www\.databazeknih\.cz\/img\/books\/[^"]+)"/) || [])[1] || '';
    const ratingText = (block.match(/title='(\d{1,3})%'\s+alt=/) || [])[1];
    seen.add(slug);
    found.push({
      id: slug,
      title,
      creators: author ? [author] : [],
      publisher: '',
      published: year,
      cover,
      isbn: '',
      rating: ratingText ? Number(ratingText) : undefined,
      provider: 'Databáze knih',
      sourceUrl: 'https://www.databazeknih.cz/prehled-knihy/' + slug,
    });
  }
  return found;
}

export function parseCbdbDetail(html, url = '') {
  const data = jsonLdBooks(html)[0];
  const publisherBlock = html.match(/<b>Nakladatelství \(rok\):<\/b>\s*<a[^>]*>([^<]*)<\/a>\s*-\s*(\d{4})/);
  const ratingText = html.match(/class="profile_rating_percent[^"]*">(\d{1,3})%</);
  // H1 je nadpis i na stránce výsledků hledání, proto se používá jen u detailu knihy.
  const isDetail = /\/kniha-\d+-/.test(url);
  const title = data?.name || (isDetail ? htmlClean((html.match(/<h1>([\s\S]{1,300}?)<\/h1>/) || [])[1] || '') : '');
  if (!title) return null;
  const image = clean(data?.image || data?.thumbnailUrl, 1000);
  return {
    id: url.match(/\/kniha-(\d+)-/)?.[1] || '',
    title: clean(title, 300),
    creators: names(data?.author),
    publisher: publisherBlock ? htmlClean(publisherBlock[1]) : '',
    published: publisherBlock ? publisherBlock[2] : clean(data?.datePublished, 4),
    cover: /^https?:\/\//i.test(image) ? image : image ? 'https://www.cbdb.cz' + (image.startsWith('/') ? image : '/' + image) : '',
    isbn: clean((html.match(/<b>ISBN:<\/b>\s*([0-9Xx-]{10,20})/) || [])[1], 24),
    rating: ratingText ? Number(ratingText[1])
      : data?.aggregateRating?.ratingValue ? Math.round(Number(data.aggregateRating.ratingValue) * 20) : undefined,
    votes: data?.aggregateRating?.ratingCount ? Number(data.aggregateRating.ratingCount) : undefined,
    provider: 'ČBDB',
    sourceUrl: url,
  };
}

export function parseCbdbSearch(html) {
  const found = new Map();
  // Odkazy z překladové proxy mají na konci query string, ten se při porovnání ignoruje.
  const source = String(html || '').replace(/https:\/\/www-cbdb-cz\.translate\.goog\//g, '/');
  const pattern = /href="\/?kniha-(\d+)-([a-z0-9-]+)[^"]*"[^>]*>\s*([^<]{2,200})</g;
  for (const match of source.matchAll(pattern)) {
    const [, id, slug, label] = match;
    const text = htmlClean(label || '');
    if (!text) continue;
    const entry = found.get(id) || {
      id,
      title: '',
      creators: [],
      publisher: '',
      published: '',
      cover: '',
      isbn: '',
      provider: 'ČBDB',
      sourceUrl: 'https://www.cbdb.cz/kniha-' + id + '-' + slug,
    };
    if (!entry.title) entry.title = text;
    // Náhled je v tabulce před názvem, autor až za ním. Oba se hledají jen v rámci jednoho řádku.
    const rowStart = source.lastIndexOf('<tr', match.index);
    const rowEnd = source.indexOf('</tr', match.index);
    const row = source.slice(rowStart < 0 ? 0 : rowStart, rowEnd < 0 ? match.index + 800 : rowEnd);
    if (!entry.creators.length) {
      entry.creators = [...row.matchAll(/href="\/?autor-\d+-[^"]*"[^>]*>([^<]{2,80})</g)]
        .map(author => htmlClean(author[1]))
        .filter(Boolean)
        .slice(0, 3);
    }
    if (!entry.cover) {
      const path = (row.match(/<img[^>]+src="(\/books\/[^"]+)"/) || [])[1] || '';
      entry.cover = path ? 'https://www.cbdb.cz' + path : 'https://www.cbdb.cz/img.php?id=' + id + '&type=book&size=preview';
    }
    found.set(id, entry);
  }
  return [...found.values()].filter(entry => entry.title);
}

async function fetchHtml(url, timeout = 20000) {
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; FarniKnihovna/1.0)',
      'Accept-Language': 'cs-CZ,cs;q=0.9',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response;
}

// cbdb.cz odmítá přímé požadavky z některých sítí, proto se používá
// čtecí proxy Googlu. Výsledná stránka je stejná, jen s jinou adresou.
async function cbdbViaTranslate(query) {
  const proxyUrl = 'https://www-cbdb-cz.translate.goog/hledat?text=' + encodeURIComponent(query)
    + '&_x_tr_sl=cs&_x_tr_tl=en&_x_tr_hl=en';
  const response = await fetchHtml(proxyUrl, 45000);
  const html = await response.text();
  const canonical = (html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i) || [])[1] || '';
  const detail = parseCbdbDetail(html, canonical || response.url);
  if (detail) return [detail];
  const results = parseCbdbSearch(html).slice(0, 5);
  const enriched = await Promise.allSettled(results.slice(0, 3).map(async item => {
    try {
      const parsed = await cbdbDetailViaTranslate(item.sourceUrl);
      return parsed ? { ...item, ...parsed } : item;
    } catch {
      return item;
    }
  }));
  return results.map((item, index) => enriched[index]?.status === 'fulfilled' ? enriched[index].value : item);
}

// Detail ČBDB se z některých sítí nenačte přímo, proto se zkusí i čtecí proxy.
async function cbdbDetailViaTranslate(sourceUrl) {
  const path = String(sourceUrl || '').replace(/^https?:\/\/[^/]+/i, '');
  if (!path) return null;
  const proxyUrl = 'https://www-cbdb-cz.translate.goog' + path + '?_x_tr_sl=cs&_x_tr_tl=en&_x_tr_hl=en';
  const response = await fetchHtml(proxyUrl, 45000);
  const html = await response.text();
  const canonical = (html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i) || [])[1] || '';
  return parseCbdbDetail(html, canonical || sourceUrl);
}

async function czechBooks(source, query) {
  const isDbk = source === 'dbk';
  const searchUrl = isDbk
    ? 'https://www.databazeknih.cz/search?q=' + encodeURIComponent(query)
    : 'https://www.cbdb.cz/hledat?text=' + encodeURIComponent(query);
  let response;
  try {
    response = await fetchHtml(searchUrl);
  } catch (error) {
    if (isDbk) throw error;
    return cbdbViaTranslate(query);
  }
  const html = await response.text();
  const detail = isDbk ? parseDbkDetail(html, response.url) : parseCbdbDetail(html, response.url);
  if (detail) return [detail];
  const results = (isDbk ? parseDbkSearch(html) : parseCbdbSearch(html)).slice(0, 5);
  if (!isDbk && !results.length) return cbdbViaTranslate(query);
  const enriched = await Promise.allSettled(results.slice(0, 3).map(async item => {
    let parsed = null;
    try {
      const detailResponse = await fetchHtml(item.sourceUrl);
      parsed = isDbk
        ? parseDbkDetail(await detailResponse.text(), detailResponse.url)
        : parseCbdbDetail(await detailResponse.text(), detailResponse.url);
    } catch {
      parsed = null;
    }
    if (!parsed && !isDbk) {
      try {
        parsed = await cbdbDetailViaTranslate(item.sourceUrl);
      } catch {
        parsed = null;
      }
    }
    return parsed ? { ...item, ...parsed } : item;
  }));
  return results.map((item, index) => enriched[index]?.status === 'fulfilled' ? enriched[index].value : item);
}

async function czechBookRequest(request, source) {
  if (request.method !== 'GET') return json({ error: 'Pouze GET' }, 405);
  const query = (new URL(request.url).searchParams.get('q') || '').trim().slice(0, 200);
  if (!query) return json({ error: 'Chybí dotaz' }, 400);
  try {
    return json({ books: await czechBooks(source, query) });
  } catch {
    return json({ error: 'Zdroj není dostupný' }, 502);
  }
}

async function visionBook(request, env) {
  if (!['GET', 'POST'].includes(request.method)) return json({ error: 'Pouze GET nebo POST' }, 405);
  if (!env.VISION_API_URL || !env.VISION_API_KEY || !env.VISION_MODEL || !env.VISION_ACCESS_TOKEN) {
    return json({ configured: false, book: null });
  }
  if (request.headers.get('x-intake-token') !== env.VISION_ACCESS_TOKEN) {
    return json({ error: 'Chybný přístupový kód' }, 401);
  }
  if (request.method === 'GET') return json({ configured: true });

  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > 8 * 1024 * 1024) return json({ error: 'Fotografie je příliš velká' }, 413);
  const raw = await request.text();
  if (raw.length > 8 * 1024 * 1024) return json({ error: 'Fotografie je příliš velká' }, 413);

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return json({ error: 'Neplatné JSON' }, 400);
  }
  const image = payload?.image;
  if (typeof image !== 'string' || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) {
    return json({ error: 'Očekávám fotografii JPEG, PNG nebo WebP' }, 400);
  }

  let endpoint;
  try {
    endpoint = new URL(env.VISION_API_URL);
    if (endpoint.protocol !== 'https:') throw new Error('HTTPS');
    if (!/\/chat\/completions$/i.test(endpoint.pathname)) {
      endpoint.pathname = endpoint.pathname.replace(/\/$/, '') + '/chat/completions';
    }
  } catch {
    return json({ error: 'Chybná adresa vision API' }, 500);
  }

  const system = 'Jsi pomocník knihovny. Z fotografie titulní strany, hřbetu nebo obálky knihy přečti bibliografické údaje. Nevymýšlej. Pokud údaj nečitelný, vrať prázdný řetězec. Vrať pouze JSON objekt s klíči title, author, publisher, year, edition, city, isbn, confidence, note. confidence je číslo 0 až 1. note je krátká česká poznámka o čitelnosti nebo nejistotě.';
  const user = 'Přečti knihu na fotografii. Hřbet může být otočený vertikálně. Dbej na přesný název a autora.';
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + env.VISION_API_KEY,
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: JSON.stringify({
        model: env.VISION_MODEL,
        temperature: 0,
        max_tokens: 900,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: [
            { type: 'text', text: user },
            { type: 'image_url', image_url: { url: image } },
          ] },
        ],
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (!response.ok) return json({ error: 'Vision model není dostupný' }, 502);
    const data = await response.json();
    const book = parseVisionContent(data.choices?.[0]?.message?.content);
    if (!book) return json({ error: 'Vision model nevrátil použitelný JSON' }, 502);
    return json({ book });
  } catch {
    return json({ error: 'Vision model neodpověděl' }, 502);
  }
}

const INTAKE_SESSION_COOKIE = 'farni_intake';
const INTAKE_SESSION_DAYS = 30;

function constantTimeEqual(leftValue, rightValue) {
  const left = new TextEncoder().encode(String(leftValue));
  const right = new TextEncoder().encode(String(rightValue));
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return [...new Uint8Array(signature)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function cookieValue(request, name) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return '';
}

// Podpis cookie. Bez hesla (režim jen s captchou) stačí tajný klíč Turnstile.
function sessionSecret(env) {
  return env.INTAKE_PASSWORD || env.INTAKE_SESSION_SECRET || env.TURNSTILE_SECRET || '';
}

function turnstileConfigured(env) {
  return Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET);
}

// Režim "jen captcha": knihovník nemusí znát heslo, projde po ověření Turnstile.
function captchaOnly(env) {
  return turnstileConfigured(env) && !env.INTAKE_PASSWORD && env.INTAKE_CAPTCHA_ONLY === '1';
}

async function hasIntakeSession(request, env) {
  const secret = sessionSecret(env);
  if (!secret) return false;
  const value = cookieValue(request, INTAKE_SESSION_COOKIE);
  const [expires, signature] = value.split('.');
  if (!expires || !signature) return false;
  const expiresAt = Number(expires);
  if (!Number.isFinite(expiresAt) || expiresAt < Math.floor(Date.now() / 1000)) return false;
  const expected = await hmacHex(secret, 'intake:' + expires);
  return constantTimeEqual(signature, expected);
}

async function createIntakeSession(env) {
  const maxAge = INTAKE_SESSION_DAYS * 86400;
  const expires = Math.floor(Date.now() / 1000) + maxAge;
  const signature = await hmacHex(sessionSecret(env), 'intake:' + expires);
  return { value: expires + '.' + signature, maxAge };
}

// Ověření Cloudflare Turnstile. Bez klíčů vrací ok: true (captcha není zapnutá).
async function verifyTurnstile(env, token, ip) {
  if (!turnstileConfigured(env)) return { ok: true };
  if (!token) return { ok: false, reason: 'missing' };
  const body = new FormData();
  body.set('secret', env.TURNSTILE_SECRET);
  body.set('response', String(token).slice(0, 2048));
  if (ip && ip !== 'unknown') body.set('remoteip', ip);
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return { ok: false, reason: 'unavailable' };
    const data = await response.json();
    return data?.success === true ? { ok: true } : { ok: false, reason: 'rejected' };
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
}

function intakeLoginPage(env, message = '', status = 200, headers = {}) {
  const scriptNonce = crypto.randomUUID().replace(/-/g, '');
  const withCaptcha = turnstileConfigured(env);
  const withoutPassword = captchaOnly(env);
  const notice = message
    ? '<p class="error" role="alert">' + message + '</p>'
    : withCaptcha && withoutPassword
      ? '<p class="hint">Potvrďte, že nejste robot. Nástroj je určený jen knihovníkům.</p>'
      : withCaptcha
        ? '<p class="hint">Zadejte heslo knihovny a potvrďte, že nejste robot.</p>'
        : '<p class="hint">Zadejte heslo, které jste dostali od správce knihovny.</p>';
  const passwordField = withoutPassword ? '' : `
    <label for="password">Heslo knihovny</label>
    <input id="password" name="password" type="password" autocomplete="current-password" maxlength="200" required autofocus aria-describedby="password-hint">
    <p id="password-hint" class="hint field-hint">${config.intakeHint}</p>`;
  const captcha = withCaptcha
    ? '<div class="cf-turnstile" data-sitekey="' + String(env.TURNSTILE_SITE_KEY).replace(/"/g, '') + '" data-theme="light" data-error-callback="onTurnstileError"></div>'
      + '<p id="captcha-note" class="hint captcha-note" role="status" hidden>Ověření proti robotům se nezdařilo. Přihlaste se prosím heslem.</p>'
    : '';
  const captchaScript = withCaptcha
    ? '\n<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>\n<script nonce="' + scriptNonce + '">function onTurnstileError(){var n=document.getElementById("captcha-note");if(n)n.hidden=false;}</script>'
    : '';
  return new Response(`<!doctype html>
<html lang="cs">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Přihlášení knihovníka | ${config.nazev}</title>
<style>
  :root { color-scheme: light; --paper:#f7f2e8; --ink:#29201b; --muted:#67584e; --plum:#302422; --line:#d9cdbc; --cream:#fff8ea; }
  * { box-sizing: border-box; }
  html, body { overflow-x: clip; }
  body { margin:0; min-height:100dvh; display:flex; flex-direction:column; background:var(--paper); color:var(--ink); font:16px/1.5 system-ui,sans-serif; }
  .skip-link { position:fixed; top:6px; left:6px; z-index:10; padding:8px 12px; color:var(--cream); background:var(--plum); border-radius:8px; transform:translateY(-200%); }
  .skip-link:focus { transform:translateY(0); }
  .topbar { border-bottom:1px solid var(--line); background:#f1e9dc; }
  .topbar-inner { width:min(72rem,calc(100% - 40px)); min-height:64px; margin:0 auto; padding:6px 0; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:2px 18px; }
  .brand { display:inline-flex; align-items:center; gap:6px; min-height:40px; color:var(--ink); font-size:1.2rem; font-weight:700; text-decoration:none; white-space:nowrap; }
  .brand span { color:#713f31; }
  .site-nav { display:flex; flex-wrap:wrap; align-items:center; gap:2px 14px; }
  .site-nav a { display:inline-flex; align-items:center; min-height:40px; color:var(--muted); font-size:.9rem; text-decoration:none; border-bottom:2px solid transparent; }
  .site-nav a[aria-current="page"] { color:#713f31; border-bottom-color:#713f31; }
  .site-nav a:active { color:var(--ink); }
  main { width:min(26rem,calc(100% - 32px)); margin:auto; background:#fff9ee; border:1px solid var(--line); border-radius:14px; padding:clamp(24px,5vw,36px); box-shadow:0 18px 60px #21130e16; }
  h1 { margin:0 0 8px; font-family:Georgia,serif; font-weight:500; font-size:1.9rem; line-height:1.1; }
  p { margin:0 0 16px; }
  .hint { color:var(--muted); font-size:.9rem; }
  .field-hint { margin:6px 0 0; font-size:.85rem; }
  .error { color:#8c2f2f; font-size:.9rem; }
  label { display:block; margin-bottom:6px; font-size:.9rem; font-weight:650; }
  input { width:100%; min-height:48px; padding:0 12px; border:1px solid #b9a997; border-radius:8px; background:#fffbf4; color:var(--ink); font:inherit; }
  button { width:100%; min-height:48px; margin-top:14px; border:1px solid transparent; border-radius:8px; background:var(--plum); color:var(--cream); font:inherit; font-weight:650; cursor:pointer; }
  .cf-turnstile { margin-top:10px; }
  .captcha-note { margin:8px 0 0; font-size:.85rem; color:#8c2f2f; }
  :focus-visible { outline:3px solid #aa664a; outline-offset:3px; }
  a { color:#713f31; }
  @media (max-width:40rem) {
    .topbar-inner { width:calc(100% - 24px); gap:0 10px; }
    .site-nav { gap:0 10px; }
    .site-nav a { font-size:.82rem; }
  }
</style>
</head>
<body>
<a class="skip-link" href="#login-main">Přejít k přihlášení</a>
<header class="topbar">
  <div class="topbar-inner">
    <a class="brand" href="/"><span aria-hidden="true">▥</span> ${config.nazev}</a>
    <nav class="site-nav" aria-label="Rychlé odkazy">
      <a href="/">Katalog</a>
      <a href="/pujcovani/">Půjčení knih</a>
      <a href="${config.spravaVypujcekUrl}" target="_blank" rel="noopener noreferrer">Správa výpůjček</a>
      <a href="/pridat" aria-current="page">Import knih</a>
    </nav>
  </div>
</header>
<main id="login-main">
  <h1>Přidat knihy</h1>
  ${notice}
  <form id="login" method="post" action="/api/intake-login">
    ${passwordField}
    ${captcha}
    <button type="submit">Přihlásit se</button>
  </form>
  <p class="hint" style="margin-top:16px"><a href="/">Zpět do katalogu</a></p>
</main>${captchaScript}
</body>
</html>`, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-" + scriptNonce + "' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; child-src https://challenges.cloudflare.com; worker-src blob:; connect-src 'self' https://challenges.cloudflare.com data: blob:; img-src 'self' data: https://challenges.cloudflare.com; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      ...headers,
    },
  });
}

async function intakeLogin(request, env) {
  if (request.method !== 'POST') return json({ error: 'Pouze POST' }, 405);
  const isForm = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() === 'application/x-www-form-urlencoded';
  const fail = (message, status, headers) => isForm
    ? intakeLoginPage(env, message, status, headers)
    : json({ error: message }, status, headers);
  const captchaLogin = captchaOnly(env);
  const hasTurnstile = turnstileConfigured(env);
  if ((!env.INTAKE_PASSWORD && !captchaLogin) || (env.TURNSTILE_REQUIRED === '1' && !hasTurnstile)) {
    return fail('Přihlášení není nastavené', 503);
  }

  let password;
  let captchaToken;
  try {
    const payload = isForm ? await request.formData() : await request.json();
    password = isForm ? payload.get('password') : payload?.password;
    captchaToken = isForm ? payload.get('cf-turnstile-response') : payload?.turnstileToken;
  } catch {
    return fail('Neplatný požadavek', 400);
  }

  const passwordMatches = Boolean(env.INTAKE_PASSWORD) && typeof password === 'string' && Boolean(password.length) &&
    password.length <= 200 && constantTimeEqual(password, env.INTAKE_PASSWORD);
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';

  // Turnstile je posila, ne podmínka. Když se widget v prohlížeči nespustí
  // (blokátory, VPN, přísné soukromí), přihlášení heslem musí projít.
  // Ochranu proti hádání drží limit pokusů níže.
  if (hasTurnstile) {
    const token = typeof captchaToken === 'string' ? captchaToken.trim() : '';
    const required = captchaLogin || env.TURNSTILE_REQUIRED === '1';
    if (token) {
      const check = await verifyTurnstile(env, token, ip);
      if (required && !check.ok) {
        if (check.reason === 'unavailable') return fail('Ověření proti robotům teď neodpovídá. Zkuste to znovu.', 503);
        return fail('Ověření proti robotům neprošlo. Zkuste to prosím znovu.', 400);
      }
    } else if (required) {
      return fail('Potvrďte prosím, že nejste robot.', 400);
    }
  }

  try {
    const limiter = env.INTAKE_LOGIN_LIMITER.getByName(ip);
    const result = await limiter.fetch('https://intake-rate-limiter/attempt', {
      method: 'POST', body: passwordMatches || captchaLogin ? '1' : '0',
    });
    if (result.status === 429) {
      return fail('Příliš mnoho pokusů. Zkuste to později.', 429, { 'Retry-After': result.headers.get('Retry-After') });
    }
    if (result.status !== 204) throw new Error('Přihlášení nelze zkontrolovat');
  } catch {
    return fail('Přihlášení je dočasně nedostupné.', 503);
  }
  if (env.INTAKE_PASSWORD && !passwordMatches) return fail('Nesprávné heslo.', 401);

  const session = await createIntakeSession(env);
  const headers = {
    'Set-Cookie': INTAKE_SESSION_COOKIE + '=' + session.value +
      '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + session.maxAge,
  };
  return isForm
    ? new Response(null, { status: 303, headers: { ...headers, Location: '/pridat', 'Cache-Control': 'no-store' } })
    : json({ ok: true }, 200, headers);
}

function intakeLogout(request) {
  const cookie = INTAKE_SESSION_COOKIE + '=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0';
  if (request.method === 'GET') {
    return new Response(null, {
      status: 302,
      headers: { Location: '/pridat', 'Set-Cookie': cookie, 'Cache-Control': 'no-store' },
    });
  }
  return json({ ok: true }, 200, { 'Set-Cookie': cookie });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    let path;
    try {
      const decoded = decodeURIComponent(url.pathname).replace(/[\\/]+/g, '/');
      path = new URL(decoded, url.origin).pathname.replace(/\/$/, '');
    } catch {
      return json({ error: 'Neplatná adresa' }, 400);
    }
    const intakePage = /^\/pridat(?:\.html)?$/i.test(path);
    const intakeApi = /^\/api\/(?:dbk-book|cbdb-book|vision-book)$/i.test(path);

    if (path === '/api/intake-login') return intakeLogin(request, env);
    if (path === '/api/intake-logout') return intakeLogout(request);

    // Ochrana je zapnutá heslem, Turnstile nebo Cloudflare Access.
    const guardOn = Boolean(sessionSecret(env)) || turnstileConfigured(env) || env.INTAKE_REQUIRE_ACCESS === '1';
    if (guardOn && (intakePage || intakeApi)) {
      const viaAccess = Boolean(ctx?.access);
      const viaSession = viaAccess ? true : await hasIntakeSession(request, env);
      if (!viaSession) {
        if (intakePage && request.method === 'GET') return intakeLoginPage(env);
        return json({ error: 'Přihlaste se prosím jako knihovník.' }, 401);
      }
    }

    if (intakePage) {
      const response = await env.ASSETS.fetch(request);
      const headers = new Headers(response.headers);
      headers.set('Content-Security-Policy', "frame-ancestors 'none'");
      headers.set('Cache-Control', 'private, no-store');
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }

    if (url.pathname === '/api/google-books') {
      if (request.method !== 'GET') return json({ error: 'Pouze GET' }, 405);
      const query = (url.searchParams.get('q') || '').trim().slice(0, 200);
      if (!query) return json({ error: 'Chybí dotaz' }, 400);

      const upstream = new URL('https://books.google.com/books/feeds/volumes');
      upstream.searchParams.set('q', query);
      upstream.searchParams.set('max-results', '10');

      try {
        const response = await fetch(upstream, {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FarniKnihovna/1.0)' },
        });
        if (!response.ok) return json({ error: 'Google Books není dostupný' }, 502);
        const xml = await response.text();
        return new Response(xml, {
          headers: {
            'Content-Type': 'application/xml; charset=utf-8',
            'Cache-Control': 'public, max-age=3600',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      } catch {
        return json({ error: 'Google Books se nepodařilo načíst' }, 502);
      }
    }

    if (url.pathname === '/api/vision-book') return visionBook(request, env);
    if (url.pathname === '/api/dbk-book') return czechBookRequest(request, 'dbk');
    if (url.pathname === '/api/cbdb-book') return czechBookRequest(request, 'cbdb');

    if (url.pathname === '/api/book-states') {
      if (request.method !== 'GET') return json({ error: 'Pouze GET' }, 405);
      try {
        // Krátká cache: změna v tabulce se na webu projeví do půl minuty.
        return json(await bookStates(), 200, { 'Cache-Control': 'public, max-age=30' });
      } catch {
        return json({ error: 'Tabulka stavů není dostupná' }, 502);
      }
    }

    return env.ASSETS.fetch(request);
  },
};
