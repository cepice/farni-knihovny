import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const cesta = fileURLToPath(new URL('../pujcovani/vraceni.gs', import.meta.url));
const zdroj = readFileSync(cesta, 'utf8');
const STATE_ID = '1gAV0_O2NYD4C0CtXWL2bNq4Slk9ccLNCOdkeFtXU6oU';
const WEB_URL = 'https://script.google.com/macros/s/TEST/exec';

const HLAVICKY_ZAPIS = [
  'Časová značka', 'Jméno a příjmení', 'Telefon', 'Název knihy', 'Datum půjčení',
  'Poznámka', 'Vrátit do', 'Vráceno dne', 'Stav', 'E-mail pro upomínku',
  'Souhlas s e-mailovou upomínkou', 'ID knihy'
];
const HLAVICKY_PLNE = HLAVICKY_ZAPIS.concat(['Kód vrácení', 'Způsob vrácení']);

function mockSheet(name, rows = []) {
  const data = rows.map(row => row.slice());
  return {
    getName: () => name,
    getLastRow: () => data.length,
    getLastColumn: () => (data.length ? Math.max(1, ...data.map(row => row.length)) : 0),
    getRange(row, column, rowCount = 1, colCount = 1) {
      return {
        getValues: () => data.slice(row - 1, row - 1 + rowCount).map(r => {
          const result = [];
          for (let i = column - 1; i < column - 1 + colCount; i += 1) {
            result.push(r[i] == null ? '' : r[i]);
          }
          return result;
        }),
        getValue: () => {
          const r = data[row - 1];
          return r && r[column - 1] != null ? r[column - 1] : '';
        },
        setValue(value) {
          while (data.length < row) data.push([]);
          const r = data[row - 1];
          while (r.length < column) r.push('');
          r[column - 1] = value;
          return this;
        },
        setValues(values) {
          values.forEach((radek, i) => {
            while (data.length < row + i) data.push([]);
            const r = data[row - 1 + i];
            radek.forEach((value, j) => {
              while (r.length < column + j) r.push('');
              r[column - 1 + j] = value;
            });
          });
          return this;
        },
        setFormula(formula) { return this.setValue(formula); },
        setNumberFormat() { return this; }
      };
    },
    appendRow(values) { data.push(values.slice()); },
    deleteRow(row) { data.splice(row - 1, 1); },
    rows: data
  };
}

function mockSS(sheets) {
  return {
    getSheets: () => sheets,
    getSheetByName: name => sheets.find(sheet => sheet.getName() === name) || null,
    insertSheet: name => {
      const sheet = mockSheet(name);
      sheets.push(sheet);
      return sheet;
    }
  };
}

function vytvoritKontext(options = {}) {
  const hlavicky = options.hlavicky || HLAVICKY_PLNE;
  const radky = options.radky || [];
  const list = mockSheet('Form Responses 1', [hlavicky, ...radky]);
  const states = mockSheet('Stavy knih', options.stavRadky || []);
  const ss = mockSS([list]);
  const stateSS = mockSS([states]);
  const odeslane = [];
  const cacheData = {};
  let uuid = 0;

  const Utilities = {
    formatDate(datum, pasmo, format) {
      assert.equal(pasmo, 'Europe/Prague');
      if (format === 'yyyy-MM-dd') return datum.toISOString().slice(0, 10);
      if (format === 'dd.MM.yyyy') {
        return [
          String(datum.getUTCDate()).padStart(2, '0'),
          String(datum.getUTCMonth() + 1).padStart(2, '0'),
          datum.getUTCFullYear()
        ].join('.');
      }
      throw new Error('Nepodporovaný formát: ' + format);
    },
    getUuid: () => 'uuid' + String(++uuid).padStart(4, '0') + '-aaaa-bbbb-cccc-dddddddddddd'
  };

  const SpreadsheetApp = {
    getActiveSpreadsheet: () => ss,
    openById: id => {
      assert.equal(id, STATE_ID);
      return stateSS;
    }
  };
  const LockService = {
    getScriptLock: () => ({ waitLock() {}, releaseLock() {} })
  };
  const CacheService = {
    getScriptCache: () => ({
      get: key => (key in cacheData ? cacheData[key] : null),
      put: (key, value) => { cacheData[key] = value; }
    })
  };
  const UrlFetchApp = {
    fetch: url => {
      assert.equal(url, 'https://farni-knihovna.capka-karel.workers.dev/catalog.json');
      return {
        getResponseCode: () => 200,
        getContentText: () => JSON.stringify({ books: [
          { id: '3', title: 'Bible' },
          { id: '4', title: 'Bible' },
          { id: '12', title: 'Čas prázdných kostelů' }
        ] })
      };
    }
  };
  const HtmlService = {
    XFrameOptionsMode: { ALLOWALL: 'ALLOWALL' },
    createHtmlOutput: html => ({
      html,
      setTitle() { return this; },
      setXFrameOptionsMode() { return this; },
      getContent() { return this.html; }
    })
  };
  const ScriptApp = { getService: () => ({ getUrl: () => WEB_URL }) };
  const MailApp = { sendEmail: options => odeslane.push(options) };

  const kontext = vm.createContext({
    Date, console, Utilities, SpreadsheetApp, LockService, CacheService,
    UrlFetchApp, HtmlService, ScriptApp, MailApp
  });
  vm.runInContext(zdroj, kontext, { filename: cesta });
  return { kontext, list, states, ss, odeslane };
}

// Pomocné funkce.
{
  const { kontext } = vytvoritKontext();
  assert.equal(kontext.vrNormalize(' Čas prázdných kostelů '), 'cas prazdnych kostelu');
  assert.equal(kontext.vrTel('+420 123 456 789'), '123456789');
  assert.equal(kontext.vrTel('123 456 789'), '123456789');
  assert.equal(kontext.vrBezpecnyText('=1+1'), "'=1+1");
  assert.equal(kontext.vrBezpecnyText('Bible'), 'Bible');
  assert.equal(kontext.vrJakoAno('ANO'), true);
  assert.equal(kontext.vrJakoAno('NE'), false);
  assert.equal(kontext.vrPlatnyEmail('ctenar@example.cz'), true);
  assert.equal(kontext.vrPlatnyEmail('spatny'), false);
}

// Příprava přidá sloupce a hlavičky tabulky stavů.
{
  const { kontext, list, states, ss } = vytvoritKontext({ hlavicky: HLAVICKY_ZAPIS, stavRadky: [] });
  const vysledek = kontext.vrNastavit();
  assert.match(vysledek, /web app/);
  assert.ok(list.rows[0].includes('Kód vrácení'));
  assert.ok(list.rows[0].includes('Způsob vrácení'));
  assert.equal(states.rows[0].join('|'), 'ID knihy|Stav|Poznámka');
  assert.ok(ss.getSheetByName('Log').rows.some(r => r[3] === 'Připraveno'));
}

// Zápůjčka zapíše ID, kód a stav do veřejné tabulky.
let kodReturnu = '';
{
  const vals = [
    '2026-12-06 10:00', 'Jana Nováková', '+420 123 456 789',
    'Čas prázdných kostelů', new Date(), '', '', '', 'vypůjčeno',
    'ctenar@example.cz', 'ANO', '12'
  ];
  const { kontext, list, states, ss, odeslane } = vytvoritKontext({
    hlavicky: HLAVICKY_ZAPIS,
    radky: [vals],
    stavRadky: []
  });
  kontext.vrZapisPujcku({
    values: vals.slice(),
    range: { getSheet: () => list, getRow: () => 2 }
  });

  assert.equal(list.rows[1][11], '12');
  kodReturnu = list.rows[1][12];
  assert.match(kodReturnu, /^[A-Z0-9]{12}$/);
  assert.equal(states.rows[1][0], '12');
  assert.equal(states.rows[1][1], 'vypůjčeno');
  assert.ok(ss.getSheetByName('Log').rows.some(r => r[3] === 'Půjčka zapsána'));
  assert.equal(odeslane.length, 1);
  assert.match(odeslane[0].body, /kod=/);
}

// Vrácení uzavře záznam, smaže stav a je idempotentní.
{
  const vals = [
    '2026-12-06 10:00', 'Jana Nováková', '123456789',
    'Čas prázdných kostelů', new Date(), '', '', '', 'vypůjčeno',
    'ctenar@example.cz', 'ANO', '12', kodReturnu, ''
  ];
  const { kontext, list, states, ss, odeslane } = vytvoritKontext({
    radky: [vals],
    stavRadky: [['ID knihy', 'Stav', 'Poznámka'], ['12', 'vypůjčeno', '']]
  });

  const vysledek = kontext.vrVratit({ kod: kodReturnu.toLowerCase() });
  assert.equal(vysledek.ok, true);
  assert.match(vysledek.message, /Čas prázdných kostelů/);
  assert.ok(list.rows[1][7] instanceof Date);
  assert.equal(list.rows[1][13], 'samoobslužně');
  assert.equal(states.rows.length, 1);
  assert.ok(ss.getSheetByName('Log').rows.some(r => r[3] === 'Vráceno'));
  assert.equal(odeslane.length, 1);
  assert.match(odeslane[0].subject, /vrácená/);

  const znovu = kontext.vrVratit({ kod: kodReturnu });
  assert.equal(znovu.ok, true);
  assert.match(znovu.message, /už byla vrácena/);
  assert.equal(states.rows.length, 1);
}

// Stránka ukáže výpůjčky podle telefonu i podle ID z QR kódu.
{
  const vals1 = [
    '2026-12-01 10:00', 'Jana Nováková', '123456789', 'Bible',
    new Date(), '', '', '', 'vypůjčeno', '', '', '3', 'AAA111', ''
  ];
  const vals2 = [
    '2026-12-05 10:00', 'Jana Nováková', '+420 123 456 789', 'Čas prázdných kostelů',
    new Date(), '', '', '', 'vypůjčeno', '', '', '12', 'BBB222', ''
  ];
  const { kontext } = vytvoritKontext({ radky: [vals1, vals2] });

  const podleTel = kontext.doGet({ parameter: { tel: '123 456 789' } }).getContent();
  assert.match(podleTel, /Bible/);
  assert.match(podleTel, /Čas prázdných kostelů/);
  assert.match(podleTel, /AAA111/);
  assert.match(podleTel, /BBB222/);

  const podleId = kontext.doGet({ parameter: { id: '12' } }).getContent();
  assert.match(podleId, /Čas prázdných kostelů/);
  assert.match(podleId, /Vrátit knihu/);

  const uvod = kontext.doGet({ parameter: {} }).getContent();
  assert.match(uvod, /Zobrazit výpůjčky/);
}

// doPost vrátí potvrzení a zavře záznam.
{
  const vals = [
    '2026-12-06 10:00', 'Jan Novák', '987654321', 'Bible',
    new Date(), '', '', '', 'vypůjčeno', '', '', '3', 'CCC333', ''
  ];
  const { kontext, list } = vytvoritKontext({ radky: [vals] });
  const html = kontext.doPost({ parameter: { action: 'vratit', kod: 'CCC333' } }).getContent();
  assert.match(html, /Kniha je vrácená/);
  assert.ok(list.rows[1][7] instanceof Date);
}

// Import papírových zápůjček zapíše výpůjčky, stavy a je idempotentní.
{
  const { kontext, list, states, ss } = vytvoritKontext({ radky: [], stavRadky: [['ID knihy', 'Stav', 'Poznámka']] });
  const paper = ss.insertSheet('Papírové zápůjčky');
  paper.appendRow(['Jméno a příjmení', 'Telefon', 'Název knihy', 'Datum půjčení', 'Vráceno dne', 'Poznámka']);
  paper.appendRow(['Jana Nováková', '123456789', 'Bible', '1.12.2026', '', '']);
  paper.appendRow(['Petr Malý', '777888999', 'cas prazdnych kostelu', '2.12.2026', '', '']);
  paper.appendRow(['Eva Kolářová', '555666777', 'Neznámá kniha', '3.12.2026', '', '']);
  paper.appendRow(['Jan Starý', '111', 'Bible', '1.11.2026', '20.11.2026', 'vráceno']);

  const vysledek = kontext.vrImportPapirovych();
  assert.match(vysledek, /Importováno: 4/);
  assert.equal(list.rows.length, 5);
  assert.equal(list.rows[1][11], 'Bible');
  assert.equal(list.rows[2][11], '12');
  assert.match(list.rows[1][12], /^[A-Z0-9]{12}$/);
  assert.ok(list.rows[1][6].startsWith('='));
  assert.ok(list.rows[1][8].startsWith('='));
  assert.ok(list.rows[4][7] instanceof Date);
  assert.equal(states.rows.length, 4);
  assert.equal(states.rows[1][1], 'vypůjčeno');
  assert.match(states.rows[1][2], /bez ID/);

  const znovu = kontext.vrImportPapirovych();
  assert.match(znovu, /Importováno: 0/);
  assert.match(znovu, /přeskočeno: 4/);
  assert.equal(list.rows.length, 5);
}

console.log('Vrácení knih (Apps Script): všechny testy prošly.');