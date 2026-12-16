import assert from 'node:assert/strict';
import worker, { IntakeLoginRateLimiter } from '../src/worker.js';

const password = 'testovaci-kod-knihovny-123';
const stateByClient = new Map();
const limiter = {
  getByName(client) {
    if (!stateByClient.has(client)) stateByClient.set(client, new Map());
    const records = stateByClient.get(client);
    const transaction = async callback => callback({
      get: key => records.get(key),
      put: (key, value) => records.set(key, value),
      delete: key => records.delete(key),
      setAlarm: () => {},
    });
    const object = new IntakeLoginRateLimiter({ storage: { transaction } });
    return { fetch: (url, options) => object.fetch(new Request(url, options)) };
  },
};

function assets() {
  return {
    fetch: async () => new Response('<!doctype html><title>page</title>', {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    }),
  };
}

function call(path, { env = {}, method = 'GET', headers = {}, body } = {}) {
  return worker.fetch(
    new Request('https://example.test' + path, { method, headers, body }),
    { ASSETS: assets(), INTAKE_LOGIN_LIMITER: limiter, ...env },
    {},
  );
}

async function login(value, client = '192.0.2.1') {
  return call('/api/intake-login', {
    method: 'POST',
    env: { INTAKE_PASSWORD: password },
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': client },
    body: JSON.stringify({ password: value }),
  });
}

function loginForm(value, client = '192.0.2.2') {
  return call('/api/intake-login', {
    method: 'POST',
    env: { INTAKE_PASSWORD: password },
    headers: { 'CF-Connecting-IP': client },
    body: new URLSearchParams({ password: value }),
  });
}

// Bez nastaveného kódu zůstává stránka dostupná jako dřív.
const open = await call('/pridat');
assert.equal(open.status, 200);
assert.match(await open.text(), /page/);

// S nastaveným kódem se stránka změní na přihlášení.
const guarded = await call('/pridat', { env: { INTAKE_PASSWORD: password } });
assert.equal(guarded.status, 200);
const loginHtml = await guarded.text();
assert.match(loginHtml, /Heslo knihovny/);
assert.match(loginHtml, /<form[^>]+method="post"[^>]+action="\/api\/intake-login"/);
assert.match(loginHtml, /class="site-nav" aria-label="Rychlé odkazy"/);
assert.match(loginHtml, /href="\/">Katalog<\/a>/);
assert.doesNotMatch(loginHtml, /<title>page<\/title>/);

// Rozhraní pro dohledání knih je bez přihlášení zavřené.
const apiClosed = await call('/api/dbk-book?q=test', { env: { INTAKE_PASSWORD: password } });
assert.equal(apiClosed.status, 401);

const visionClosed = await call('/api/vision-book', { env: { INTAKE_PASSWORD: password } });
assert.equal(visionClosed.status, 401);

// Špatný kód neprojde.
const wrong = await login('spatny-kod');
assert.equal(wrong.status, 401);

// Prázdný kód neprojde.
const empty = await login('');
assert.equal(empty.status, 401);

// Správný kód vydá podepsanou cookie.
const correct = await login(password);
assert.equal(correct.status, 200);
const cookie = (correct.headers.get('Set-Cookie') || '').split(';')[0];
assert.match(cookie, /^farni_intake=\d+\.[0-9a-f]{64}$/);
assert.match(correct.headers.get('Set-Cookie') || '', /HttpOnly/);
assert.match(correct.headers.get('Set-Cookie') || '', /Secure/);
assert.match(correct.headers.get('Set-Cookie') || '', /SameSite=Strict/);

// Nativní formulář vrátí chybu v HTML a po přihlášení přejde na čistou URL.
const wrongForm = await loginForm('spatny-kod');
assert.equal(wrongForm.status, 401);
assert.match(wrongForm.headers.get('Content-Type'), /^text\/html/);
assert.match(await wrongForm.text(), /Nesprávné heslo/);
const correctForm = await loginForm(password);
assert.equal(correctForm.status, 303);
assert.equal(correctForm.headers.get('Location'), '/pridat');
assert.match(correctForm.headers.get('Set-Cookie'), /^farni_intake=/);
assert.equal(await correctForm.text(), '');

// Počítadlo je společné pro nativní formulář a JSON, oddělené podle klienta.
const originalNow = Date.now;
let now = originalNow();
Date.now = () => now;
try {
  const client = '192.0.2.3';
  for (let attempt = 0; attempt < 8; attempt += 1) {
    assert.equal((await login('spatny-kod', client)).status, 401);
  }
  const limited = await loginForm(password, client);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('Retry-After'), '600');
  assert.equal(limited.headers.get('Set-Cookie'), null);
  assert.equal((await login(password, '192.0.2.4')).status, 200);
  now += 10 * 60 * 1000;
  assert.equal((await login(password, client)).status, 200);
} finally {
  Date.now = originalNow;
}

const limiterUnavailable = await call('/api/intake-login', {
  method: 'POST',
  env: { INTAKE_PASSWORD: password, INTAKE_LOGIN_LIMITER: undefined },
  body: new URLSearchParams({ password }),
});
assert.equal(limiterUnavailable.status, 503);
assert.equal(limiterUnavailable.headers.get('Set-Cookie'), null);

// S cookie se stránka načte.
const allowed = await call('/pridat', { env: { INTAKE_PASSWORD: password }, headers: { Cookie: cookie } });
assert.equal(allowed.status, 200);
assert.match(await allowed.text(), /page/);

// Podepsaná cookie z jiného kódu neplatí.
const forged = await call('/pridat', {
  env: { INTAKE_PASSWORD: password },
  headers: { Cookie: 'farni_intake=9999999999.' + 'a'.repeat(64) },
});
assert.match(await forged.text(), /Heslo knihovny/);

// Prošlá cookie neplatí.
const expired = await call('/pridat', {
  env: { INTAKE_PASSWORD: password },
  headers: { Cookie: 'farni_intake=1.' + 'a'.repeat(64) },
});
assert.match(await expired.text(), /Heslo knihovny/);

// Odhlášení smaže cookie a vrátí na přihlášení.
const logout = await call('/api/intake-logout', { env: { INTAKE_PASSWORD: password }, headers: { Cookie: cookie } });
assert.equal(logout.status, 302);
assert.equal(logout.headers.get('Location'), '/pridat');
assert.match(logout.headers.get('Set-Cookie') || '', /Max-Age=0/);

// Přihlašovací endpoint neexistuje bez nastaveného kódu.
const notConfigured = await call('/api/intake-login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ password: 'x' }),
});
assert.equal(notConfigured.status, 503);

// Veřejný katalog a stavy knih zůstávají otevřené.
const catalog = await call('/', { env: { INTAKE_PASSWORD: password } });
assert.equal(catalog.status, 200);
assert.match(await catalog.text(), /page/);

// --- Cloudflare Turnstile -------------------------------------------------
// safe-anything:ignore -- testovací zástupné hodnoty, ne skutečné klíče
const turnstile = { TURNSTILE_SITE_KEY: 'site-key-test', TURNSTILE_SECRET: 'turnstile-secret-test' };
const originalFetch = globalThis.fetch;
let siteverifyCalls = 0;
let siteverifyAnswer = { success: true };
let siteverifyFails = false;

globalThis.fetch = async (url, init) => {
  if (String(url).includes('challenges.cloudflare.com/turnstile')) {
    siteverifyCalls += 1;
    if (siteverifyFails) throw new Error('offline');
    return new Response(JSON.stringify(siteverifyAnswer), { status: 200 });
  }
  return originalFetch(url, init);
};

async function loginJson(body, env, client = '192.0.2.50') {
  return call('/api/intake-login', {
    method: 'POST',
    env,
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': client },
    body: JSON.stringify(body),
  });
}

try {
  // Turnstile zapne ochranu i bez hesla.
  const turnstilePage = await call('/pridat', { env: turnstile });
  const turnstileHtml = await turnstilePage.text();
  assert.match(turnstileHtml, /class="cf-turnstile"/);
  assert.match(turnstileHtml, /data-sitekey="site-key-test"/);
  assert.match(turnstileHtml, /challenges\.cloudflare\.com\/turnstile\/v0\/api\.js/);
  assert.match(turnstileHtml, /Heslo knihovny/);
  assert.match(turnstilePage.headers.get('Content-Security-Policy') || '', /challenges\.cloudflare\.com/);
  const scriptNonce = turnstileHtml.match(/<script nonce="([^"]+)">/)?.[1];
  assert.ok(scriptNonce, 'inline Turnstile callback must have a CSP nonce');
  assert.ok(turnstilePage.headers.get('Content-Security-Policy')?.includes("'nonce-" + scriptNonce + "'"));

  // Bez tokenu se přihlášení heslem nezablokuje, dokud není TURNSTILE_REQUIRED.
  const noToken = await loginJson({ password }, { ...turnstile, INTAKE_PASSWORD: password }, '192.0.2.60');
  assert.equal(noToken.status, 200);
  assert.equal(siteverifyCalls, 0);

  // S TURNSTILE_REQUIRED=1 je token povinný.
  const required = await loginJson({ password }, { ...turnstile, INTAKE_PASSWORD: password, TURNSTILE_REQUIRED: '1' }, '192.0.2.61');
  assert.equal(required.status, 400);
  const unavailableSetup = await loginJson({ password }, { INTAKE_PASSWORD: password, TURNSTILE_REQUIRED: '1' });
  assert.equal(unavailableSetup.status, 503);
  assert.equal(unavailableSetup.headers.get('Set-Cookie'), null);

  const unconfiguredMode = await loginJson({}, turnstile);
  assert.equal(unconfiguredMode.status, 503);
  assert.equal(unconfiguredMode.headers.get('Set-Cookie'), null);

  // V běžném režimu je chybný token pouze doplňkem a heslo projde.
  siteverifyAnswer = { success: false };
  const rejected = await loginJson({ password, turnstileToken: 'token' }, { ...turnstile, INTAKE_PASSWORD: password }, '192.0.2.62');
  assert.equal(rejected.status, 200);
  assert.equal(siteverifyCalls, 1);

  // Pokud je Turnstile vynucený, chybný token už přihlášení zablokuje.
  const rejectedRequired = await loginJson(
    { password, turnstileToken: 'token' },
    { ...turnstile, INTAKE_PASSWORD: password, TURNSTILE_REQUIRED: '1' },
    '192.0.2.63',
  );
  assert.equal(rejectedRequired.status, 400);
  assert.equal(siteverifyCalls, 2);

  // Přijatý token a správné heslo projdou.
  siteverifyAnswer = { success: true };
  const passed = await loginJson({ password, turnstileToken: 'token' }, { ...turnstile, INTAKE_PASSWORD: password }, '192.0.2.51');
  assert.equal(passed.status, 200);
  assert.match(passed.headers.get('Set-Cookie') || '', /farni_intake=/);

  // Nativní formulář posílá token jako cf-turnstile-response.
  const formPassed = await call('/api/intake-login', {
    method: 'POST',
    env: { ...turnstile, INTAKE_PASSWORD: password },
    headers: { 'CF-Connecting-IP': '192.0.2.52' },
    body: new URLSearchParams({ password, 'cf-turnstile-response': 'token' }),
  });
  assert.equal(formPassed.status, 303);

  // Režim jen captcha: bez hesla, jen s platným tokenem.
  const captchaOnlyEnv = { ...turnstile, INTAKE_CAPTCHA_ONLY: '1' };
  const captchaOnlyPage = await call('/pridat', { env: captchaOnlyEnv });
  const captchaOnlyHtml = await captchaOnlyPage.text();
  assert.match(captchaOnlyHtml, /class="cf-turnstile"/);
  assert.doesNotMatch(captchaOnlyHtml, /id="password"/);

  const missingCaptcha = await loginJson({}, captchaOnlyEnv);
  assert.equal(missingCaptcha.status, 400);
  assert.equal(missingCaptcha.headers.get('Set-Cookie'), null);

  const captchaOnlyLogin = await loginJson({ turnstileToken: 'token' }, captchaOnlyEnv, '192.0.2.53');
  assert.equal(captchaOnlyLogin.status, 200);
  assert.match(captchaOnlyLogin.headers.get('Set-Cookie') || '', /farni_intake=/);

  // V běžném režimu ani nedostupný Turnstile neblokuje správné heslo.
  siteverifyFails = true;
  const unavailable = await loginJson({ password, turnstileToken: 'token' }, { ...turnstile, INTAKE_PASSWORD: password }, '192.0.2.54');
  assert.equal(unavailable.status, 200);

  // Ve vynuceném režimu se nedostupná captcha odmítne.
  const unavailableRequired = await loginJson(
    { password, turnstileToken: 'token' },
    { ...turnstile, INTAKE_PASSWORD: password, TURNSTILE_REQUIRED: '1' },
    '192.0.2.55',
  );
  assert.equal(unavailableRequired.status, 503);
  siteverifyFails = false;

  // Jen site key bez secretu se nebere jako ochrana.
  const halfConfigured = await call('/pridat', { env: { TURNSTILE_SITE_KEY: 'site-key-test' } });
  assert.match(await halfConfigured.text(), /page/);
} finally {
  globalThis.fetch = originalFetch;
}

console.log('Ochrana importu: všechny testy prošly.');
