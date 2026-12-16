import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const cesta = fileURLToPath(new URL('../pujcovani/upominky.gs', import.meta.url));
const zdroj = readFileSync(cesta, 'utf8');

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
    throw new Error('Nepodporovaný formát data: ' + format);
  }
};

const kontext = vm.createContext({ Date, Utilities, console });
vm.runInContext(zdroj, kontext, { filename: cesta });

assert.equal(kontext.normalizovat('Vrátit do'), 'vratit do');
assert.equal(kontext.normalizovat('E-mail pro upomínku'), 'e mail pro upominku');
assert.equal(kontext.jakoAno('ANO'), true);
assert.equal(kontext.jakoAno(true), true);
assert.equal(kontext.jakoAno('NE'), false);
assert.equal(kontext.jakoAno(''), false);
assert.equal(kontext.platnyEmail('ctenar@example.cz'), true);
assert.equal(kontext.platnyEmail('chybny-mail'), false);
assert.equal(kontext.textProTabulku('=1+1'), "'=1+1");
assert.equal(kontext.textProTabulku('ctenar@example.cz'), 'ctenar@example.cz');

const den = Date.UTC(2026, 10, 28);
assert.equal(kontext.denKlice('28.11.2026', 'Europe/Prague'), den);
assert.equal(kontext.denKlice('2026-11-28', 'Europe/Prague'), den);
assert.equal(kontext.denKlice(new Date(den + 12 * 60 * 60 * 1000), 'Europe/Prague'), den);
assert.equal(kontext.denKlice('', 'Europe/Prague'), null);
assert.equal(kontext.zformatovatDatum(den, 'Europe/Prague'), '28.11.2026');

assert.equal(kontext.dniSlov(1), 'den');
assert.equal(kontext.dniSlov(2), 'dny');
assert.equal(kontext.dniSlov(5), 'dní');
assert.equal(kontext.pridatDny(den, 7), den + 7 * 24 * 60 * 60 * 1000);
assert.equal(kontext.potrebujeUpominku(3, null, den, 2), false);
assert.equal(kontext.potrebujeUpominku(2, null, den, 2), true);
assert.equal(kontext.potrebujeUpominku(-1, null, den, 2), true);
assert.equal(kontext.potrebujeUpominku(-1, den + 24 * 60 * 60 * 1000, den, 2), false);
assert.equal(
  kontext.dalsiDatumPoOdeslani(2, den, den + 2 * 24 * 60 * 60 * 1000, 7),
  den + 2 * 24 * 60 * 60 * 1000
);
assert.equal(kontext.dalsiDatumPoOdeslani(0, den, den, 7), den + 7 * 24 * 60 * 60 * 1000);

const zpravaPred = kontext.sestavitZpravu('Jana Nováková', 'Bible', 2, den + 2 * 24 * 60 * 60 * 1000, 'Farní knihovna', 'Europe/Prague');
assert.match(zpravaPred, /Jana Nováková/);
assert.match(zpravaPred, /Bible/);
assert.match(zpravaPred, /30\.11\.2026/);
assert.match(zpravaPred, /2 dny/);
assert.doesNotMatch(zpravaPred, /undefined/);

const zpravaPo = kontext.sestavitZpravu('Jan Novák', 'Bible', -5, den, 'Farní knihovna', 'Europe/Prague');
assert.match(zpravaPo, /5 dní po lhůtě/);

const mockList = {
  getLastColumn: () => 5,
  getRange: () => ({
    getValues: () => [[
      'Časová značka',
      'Jméno a příjmení',
      'E-mail pro upomínku',
      'Souhlas s e-mailovou upomínkou',
      'Název knihy'
    ]]
  })
};
assert.equal(kontext.najitSloupec(mockList, ['E-mail pro upomínku', 'E-mail']), 2);
assert.equal(kontext.najitSloupec(mockList, ['Souhlas s e-mailovou upomínkou']), 3);
assert.equal(kontext.najitSloupec(mockList, ['Název knihy']), 4);
assert.equal(kontext.najitSloupec(mockList, ['Telefon']), -1);

assert.equal(kontext.pismenoSloupce(0), 'A');
assert.equal(kontext.pismenoSloupce(25), 'Z');
assert.equal(kontext.pismenoSloupce(26), 'AA');

assert.throws(
  () => kontext.overPovinneSloupce({ email: -1, souhlas: 0, vratitDo: 1, vraceno: 2, kniha: 3, posledni: 4, dalsi: 5 }),
  /E-mail pro upomínku/
);

function mockSheet(name, headers, rows) {
  return {
    getName: () => name,
    getLastColumn: () => headers.length,
    getLastRow: () => rows.length + 1,
    getRange(row, column, rowsCount = 1, columnsCount = 1) {
      if (row === 1 && rowsCount === 1 && columnsCount > 1) {
        return { getValues: () => [headers] };
      }
      if (row === 2 && columnsCount > 1) {
        return { getValues: () => rows };
      }
      let value = rows[row - 2] && rows[row - 2][column - 1];
      return {
        getValue: () => value == null ? '' : value,
        setValue(novaHodnota) { value = novaHodnota; rows[row - 2][column - 1] = novaHodnota; },
        setNumberFormat() {}
      };
    },
    appendRow(novyRadek) { rows.push(novyRadek); }
  };
}

function vytvoritKontext(odesilat, odeslane) {
  const nastaveni = mockSheet('Nastaveni', ['Nastaveni', 'Hodnota', 'Popis'], [
    ['List vypujcek', 'Vypujcky', ''],
    ['Odesilat e-maily', odesilat, ''],
    ['Dny pred vracenim', 2, ''],
    ['Opakovani po splatnosti kazdych (dni)', 7, ''],
    ['Predmet e-mailu', 'Upomínka', ''],
    ['Podpis', 'Farní knihovna', ''],
    ['Testovaci e-mail', '', ''],
    ['Maximum e-mailu za beh', 20, ''],
    ['Pozadovat potvrzeni knihovnika', 'ANO', ''],
    ['Casove pasmo', 'Europe/Prague', '']
  ]);

  const dnes = new Date();
  const dnesKlic = Date.UTC(dnes.getUTCFullYear(), dnes.getUTCMonth(), dnes.getUTCDate());
  const hlavickyVypujcek = [
    'Časová značka', 'Jméno a příjmení', 'Telefon', 'Název knihy', 'Datum půjčení',
    'Poznámka', 'Vrátit do', 'Vráceno dne', 'Stav', 'E-mail pro upomínku',
    'Souhlas s e-mailovou upomínkou', 'Potvrzeno knihovnikem',
    'Poslední upomínka', 'Další upomínka'
  ];
  const vypujcky = mockSheet('Vypujcky', hlavickyVypujcek, [[
    '2026-11-01 10:00', 'Jana Nováková', '123456789', 'Bible', new Date(dnesKlic), '',
    new Date(dnesKlic + 2 * 24 * 60 * 60 * 1000), '', 'vypůjčeno', 'ctenar@example.cz',
    true, 'ANO', '', ''
  ]]);
  const log = mockSheet('Log', ['Datum', 'Radek', 'E-mail', 'Vysledek', 'Poznamka'], []);

  const SpreadsheetApp = {
    getActiveSpreadsheet: () => ({
      getSheetByName: (nazev) => ({ Nastaveni: nastaveni, Vypujcky: vypujcky, Log: log }[nazev] || null)
    })
  };
  const MailApp = { sendEmail: (options) => odeslane.push(options) };
  const testKontext = vm.createContext({ Date, Utilities, console, SpreadsheetApp, MailApp });
  vm.runInContext(zdroj, testKontext, { filename: cesta });
  return testKontext;
}

const odeslane1 = [];
const vysledek1 = vytvoritKontext('NE', odeslane1).poslatUpominky();
assert.equal(odeslane1.length, 0);
assert.match(vysledek1, /vypnuté/);

const odeslane2 = [];
const vysledek2 = vytvoritKontext('ANO', odeslane2).poslatUpominky();
assert.equal(odeslane2.length, 1);
assert.equal(odeslane2[0].to, 'ctenar@example.cz');
assert.equal(odeslane2[0].subject, 'Upomínka');
assert.match(odeslane2[0].body, /Bible/);
assert.match(odeslane2[0].body, /2 dny/);
assert.match(vysledek2, /Odesláno: 1/);

console.log('Testy upomínek prošly.');
