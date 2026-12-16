/**
 * E-mailové upomínky k vrácení knih.
 *
 * Instalace: otevřete tabulku s odpověďmi formuláře → Rozšíření → Apps Script
 * a vložte celý obsah tohoto souboru. Podrobnosti jsou v pujcovani/README.md.
 *
 * Skript není připojen k žádné placené SMS službě. E-maily posílá přes účet,
 * pod kterým je Apps Script spuštěn.
 */

const DEN_MS = 24 * 60 * 60 * 1000;
const NAZEV_NASTAVENI = 'Nastaveni';
const NAZEV_LOGU = 'Log';

const VYCHOZI_NASTAVENI = [
  ['List vypujcek', '', 'Vyplní se při přípravě systému.'],
  ['Odesilat e-maily', 'NE', 'Po ověření testovací zprávy změňte na ANO.'],
  ['Dny pred vracenim', 2, 'První upomínka přijde nejvýše tolik dní před vrácením.'],
  ['Opakovani po splatnosti kazdych (dni)', 7, 'Jak často opakovat upomínku po splatnosti.'],
  ['Predmet e-mailu', 'Farní knihovna – upomínka vrácení knihy', 'Stejný předmět pro všechny upomínky.'],
  ['Podpis', 'Farní knihovna', 'Text na konci zprávy.'],
  ['Testovaci e-mail', '', 'Vaše e-mailová adresa pro zkušební zprávu.'],
  ['Maximum e-mailu za beh', 20, 'Omezuje nárazy a chyby; zbylé řádky se zpracují příští den.'],
  ['Pozadovat potvrzeni knihovnika', 'ANO', 'ANO = knihovník musí před odesláním vyplnit sloupec Potvrzeno knihovnikem.'],
  ['Casove pasmo', 'Europe/Prague', 'Časové pásmo pro data a denní spouštění.']
];

const VYCHOZI_HLAVICKY_LOGU = ['Datum', 'Radek', 'E-mail', 'Vysledek', 'Poznamka'];

function normalizovat(text) {
  return String(text == null ? '' : text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function jakoAno(value) {
  if (value === true || value === 1) return true;
  return /^(ano|yes|true|1|x|zaškrtnuto|checked)$/i.test(String(value == null ? '' : value).trim());
}

function jakoCislo(value, vychozi) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.floor(number) : vychozi;
}

function platnyEmail(value) {
  const email = String(value == null ? '' : value).trim();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function textProTabulku(value) {
  const text = String(value == null ? '' : value);
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

function datumZKlice(klic) {
  return new Date(klic + 12 * 60 * 60 * 1000);
}

function pridatDny(klic, pocet) {
  return klic + pocet * DEN_MS;
}

function jakoDatum(value, casovePasmo) {
  if (value instanceof Date) {
    return isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    const serial = new Date(Date.UTC(1899, 11, 30) + value * DEN_MS);
    return isNaN(serial.getTime()) ? null : serial;
  }

  const text = String(value == null ? '' : value).trim();
  if (!text) return null;

  let shoda = text.match(/^(\d{1,2})[.\/](\d{1,2})[.\/](\d{4})$/);
  if (shoda) {
    return new Date(Date.UTC(Number(shoda[3]), Number(shoda[2]) - 1, Number(shoda[1]), 12));
  }

  shoda = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (shoda) {
    return new Date(Date.UTC(Number(shoda[1]), Number(shoda[2]) - 1, Number(shoda[3]), 12));
  }

  const datum = new Date(text);
  return isNaN(datum.getTime()) ? null : datum;
}

function denKlice(value, casovePasmo) {
  const datum = jakoDatum(value, casovePasmo);
  if (!datum) return null;
  const casti = Utilities.formatDate(datum, casovePasmo, 'yyyy-MM-dd').split('-').map(Number);
  return Date.UTC(casti[0], casti[1] - 1, casti[2]);
}

function dnesKlice(casovePasmo) {
  return denKlice(new Date(), casovePasmo);
}

function zformatovatDatum(klic, casovePasmo) {
  return Utilities.formatDate(datumZKlice(klic), casovePasmo, 'dd.MM.yyyy');
}

function dniSlov(pocet) {
  if (pocet === 1) return 'den';
  if (pocet >= 2 && pocet <= 4) return 'dny';
  return 'dní';
}

function potrebujeUpominku(dnyDoVraceni, dalsiKlic, dnesKlic, dnyPredVracenim) {
  if (dalsiKlic !== null) return dalsiKlic <= dnesKlic;
  return dnyDoVraceni <= dnyPredVracenim;
}

function dalsiDatumPoOdeslani(dnyDoVraceni, dnesKlic, vratitDoKlic, opakovaniDnu) {
  return dnyDoVraceni > 0 ? vratitDoKlic : pridatDny(dnesKlic, opakovaniDnu);
}

function sestavitZpravu(jmeno, kniha, dnyDoVraceni, vratitDoKlic, podpis, casovePasmo) {
  const datum = zformatovatDatum(vratitDoKlic, casovePasmo);
  const osloveni = jmeno ? jmeno : 'čtenáři';
  let radek;

  if (dnyDoVraceni < 0) {
    const poSplatnosti = Math.abs(dnyDoVraceni);
    radek = 'Knihu jste měli vrátit dne ' + datum + '. Je to ' + poSplatnosti + ' ' + dniSlov(poSplatnosti) + ' po lhůtě.';
  } else if (dnyDoVraceni === 0) {
    radek = 'Knihu vraťte prosím dnes, dne ' + datum + '.';
  } else {
    radek = 'Knihu vraťte prosím dne ' + datum + '. Do vrácení zbývá ' + dnyDoVraceni + ' ' + dniSlov(dnyDoVraceni) + '.';
  }

  return [
    'Dobrý den, ' + osloveni + ',',
    '',
    'rádi bychom vám připomněli výpůjčku knihy „' + kniha + '“.',
    radek,
    '',
    'Pokud jste knihu už vrátili, tuto zprávu prosím ignorujte.',
    '',
    'Děkujeme a přejeme hezké čtení.',
    podpis
  ].join('\n');
}

function zajistitSheet(ss, nazev) {
  return ss.getSheetByName(nazev) || ss.insertSheet(nazev);
}

function precistNastaveni(ss) {
  const sheet = ss.getSheetByName(NAZEV_NASTAVENI);
  const hodnoty = {};
  if (sheet && sheet.getLastRow() >= 2) {
    const radky = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues();
    radky.forEach(function (radek) {
      if (radek[0]) hodnoty[normalizovat(radek[0])] = radek[1];
    });
  }

  VYCHOZI_NASTAVENI.forEach(function (radek) {
    const klic = normalizovat(radek[0]);
    if (hodnoty[klic] == null || hodnoty[klic] === '') hodnoty[klic] = radek[1];
  });
  return hodnoty;
}

function ziskatNastaveni(ss) {
  const hodnoty = precistNastaveni(ss);
  return {
    odesilat: jakoAno(hodnoty['odesilat e maily']),
    dnyPredVracenim: jakoCislo(hodnoty['dny pred vracenim'], 2),
    opakovaniDnu: jakoCislo(hodnoty['opakovani po splatnosti kazdych dni'], 7),
    predmet: String(hodnoty['predmet e mailu'] || 'Farní knihovna – upomínka vrácení knihy'),
    podpis: String(hodnoty['podpis'] || 'Farní knihovna'),
    testovaciEmail: String(hodnoty['testovaci email'] || '').trim(),
    maximumEmailu: jakoCislo(hodnoty['maximum emailu za beh'], 20),
    pozadovatPotvrzeni: jakoAno(hodnoty['pozadovat potvrzeni knihovnika']),
    casovePasmo: String(hodnoty['casove pasmo'] || 'Europe/Prague').trim()
  };
}

function hlavicky(sheet) {
  if (sheet.getLastColumn() < 1) return [];
  return sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
}

function najitSloupec(sheet, aliasy) {
  const nazvy = hlavicky(sheet).map(normalizovat);
  for (let i = 0; i < aliasy.length; i += 1) {
    const index = nazvy.indexOf(normalizovat(aliasy[i]));
    if (index >= 0) return index;
  }
  return -1;
}

function najitListVypujcek(ss) {
  const nastaveni = precistNastaveni(ss);
  const nastavenyNazev = String(nastaveni['list vypujcek'] || '').trim();
  if (nastavenyNazev) {
    const sheet = ss.getSheetByName(nastavenyNazev);
    if (sheet) return sheet;
  }

  const kandidati = ss.getSheets().filter(function (sheet) {
    return najitSloupec(sheet, ['Název knihy', 'Kniha']) >= 0 &&
      najitSloupec(sheet, ['Datum půjčení', 'Vypůjčeno dne']) >= 0;
  });

  if (kandidati.length !== 1) {
    throw new Error('Nepodařilo se jednoznačně najít list s výpůjčkami. Zadejte jeho název v listu Nastaveni, řádek List vypujcek.');
  }
  return kandidati[0];
}

function ziskatSloupce(sheet) {
  const sloupce = {
    email: najitSloupec(sheet, ['E-mail pro upomínku', 'E-mail', 'Email']),
    souhlas: najitSloupec(sheet, ['Souhlas s e-mailovou upomínkou', 'Souhlas s upomínkou', 'Souhlas']),
    potvrzeno: najitSloupec(sheet, ['Potvrzeno knihovnikem', 'Potvrzeno', 'Schváleno']),
    vratitDo: najitSloupec(sheet, ['Vrátit do', 'Vrátit dne']),
    vraceno: najitSloupec(sheet, ['Vráceno dne', 'Vráceno']),
    pujceno: najitSloupec(sheet, ['Datum půjčení', 'Vypůjčeno dne']),
    kniha: najitSloupec(sheet, ['Název knihy', 'Kniha']),
    jmeno: najitSloupec(sheet, ['Jméno a příjmení', 'Jméno', 'Čtenář']),
    posledni: najitSloupec(sheet, ['Poslední upomínka', 'Poslední e-mail']),
    dalsi: najitSloupec(sheet, ['Další upomínka', 'Další e-mail'])
  };
  return sloupce;
}

function overPovinneSloupce(sloupce) {
  const chybejici = [];
  if (sloupce.email < 0) chybejici.push('E-mail pro upomínku');
  if (sloupce.souhlas < 0) chybejici.push('Souhlas s e-mailovou upomínkou');
  if (sloupce.vratitDo < 0) chybejici.push('Vrátit do');
  if (sloupce.vraceno < 0) chybejici.push('Vráceno dne');
  if (sloupce.kniha < 0) chybejici.push('Název knihy');
  if (sloupce.posledni < 0) chybejici.push('Poslední upomínka');
  if (sloupce.dalsi < 0) chybejici.push('Další upomínka');

  if (chybejici.length) {
    throw new Error('Chybějící sloupce: ' + chybejici.join(', ') + '. Nejprve spusťte funkci pripravitSystem().');
  }
}

function pismenoSloupce(index) {
  let vysledek = '';
  let cislo = index + 1;
  while (cislo > 0) {
    const zbytek = (cislo - 1) % 26;
    vysledek = String.fromCharCode(65 + zbytek) + vysledek;
    cislo = Math.floor((cislo - 1) / 26);
  }
  return vysledek;
}

function zajistitSloupec(sheet, nazev, vychoziHodnota) {
  const existujici = najitSloupec(sheet, [nazev]);
  if (existujici >= 0) return existujici;

  const posledniSloupec = Math.max(sheet.getLastColumn(), 1);
  sheet.getRange(1, posledniSloupec + 1).setValue(nazev);
  const novyIndex = posledniSloupec;
  const posledniRadek = sheet.getLastRow();
  if (vychoziHodnota != null && posledniRadek >= 2) {
    sheet.getRange(2, novyIndex + 1, posledniRadek - 1, 1).setValue(vychoziHodnota);
  }
  return novyIndex;
}

function zalogovat(ss, radek, email, vysledek, poznamka) {
  const sheet = zajistitSheet(ss, NAZEV_LOGU);
  if (sheet.getLastRow() < 1) {
    sheet.appendRow(VYCHOZI_HLAVICKY_LOGU);
  }
  sheet.appendRow([
    new Date(),
    radek || '',
    textProTabulku(email || ''),
    textProTabulku(vysledek || ''),
    textProTabulku(poznamka || '')
  ]);
}

/** Připraví listy a interní sloupce. Nic neodesílá. */
function pripravitSystem() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Skript musí být spuštěn z tabulky, ke které je připojen.');

  const sheet = najitListVypujcek(ss);
  const nastaveni = zajistitSheet(ss, NAZEV_NASTAVENI);
  if (nastaveni.getLastRow() < 1) {
    nastaveni.appendRow(['Nastaveni', 'Hodnota', 'Popis']);
  }

  const existujiciKlice = {};
  if (nastaveni.getLastRow() >= 2) {
    nastaveni.getRange(2, 1, nastaveni.getLastRow() - 1, 1).getValues().forEach(function (radek) {
      if (radek[0]) existujiciKlice[normalizovat(radek[0])] = true;
    });
  }

  VYCHOZI_NASTAVENI.forEach(function (radek) {
    if (!existujiciKlice[normalizovat(radek[0])]) nastaveni.appendRow(radek);
  });

  if (nastaveni.getLastRow() >= 2) {
    const kliceNastaveni = nastaveni.getRange(2, 1, nastaveni.getLastRow() - 1, 1).getValues();
    for (let i = 0; i < kliceNastaveni.length; i += 1) {
      if (normalizovat(kliceNastaveni[i][0]) === 'list vypujcek') {
        const bunka = nastaveni.getRange(i + 2, 2);
        if (!bunka.getValue()) bunka.setValue(sheet.getName());
        break;
      }
    }
  }

  const log = zajistitSheet(ss, NAZEV_LOGU);
  if (log.getLastRow() < 1) log.appendRow(VYCHOZI_HLAVICKY_LOGU);
  zajistitSloupec(sheet, 'Potvrzeno knihovnikem', 'NE');
  zajistitSloupec(sheet, 'Poslední upomínka');
  zajistitSloupec(sheet, 'Další upomínka');

  const sloupce = ziskatSloupce(sheet);
  const posledniRadek = sheet.getLastRow();
  if (posledniRadek >= 2) {
    if (sloupce.pujceno >= 0 && sloupce.vratitDo >= 0) {
      const pujceno = pismenoSloupce(sloupce.pujceno);
      const vratitDo = pismenoSloupce(sloupce.vratitDo);
      for (let radek = 2; radek <= posledniRadek; radek += 1) {
        const bunka = sheet.getRange(radek, sloupce.vratitDo + 1);
        if (!bunka.getValue()) {
          bunka.setFormula('=IF(' + pujceno + radek + '="","",' + pujceno + radek + '+30)');
        }
      }
    }

    if (sloupce.vratitDo >= 0 && sloupce.vraceno >= 0 && sloupce.kniha >= 0) {
      const vratitDo = pismenoSloupce(sloupce.vratitDo);
      const vraceno = pismenoSloupce(sloupce.vraceno);
      const kniha = pismenoSloupce(sloupce.kniha);
      const stav = najitSloupec(sheet, ['Stav']);
      if (stav >= 0) {
        for (let radek = 2; radek <= posledniRadek; radek += 1) {
          const bunka = sheet.getRange(radek, stav + 1);
          if (!bunka.getValue()) {
            bunka.setFormula(
              '=IF(' + kniha + radek + '="","",IF(' + vraceno + radek + '<>"","vráceno",' +
              'IF(' + vratitDo + radek + '="","chybí datum",IF(' + vratitDo + radek + '<TODAY(),"po lhůtě","vypůjčeno"))))'
            );
          }
        }
      }
    }
  }

  sheet.setFrozenRows(1);
  zalogovat(ss, '', '', 'Připraveno', 'List výpůjček: ' + sheet.getName() + '. Odesílání zůstává podle listu Nastaveni.');
  return 'Systém je připravený. Doplňte e-mail a souhlas do formuláře, vyplňte testovací e-mail a pak spusťte poslatTestovaciEmail().';
}

/** Odešle jednu zkušební zprávu na adresu v Nastaveni. */
function poslatTestovaciEmail() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Skript musí být spuštěn z tabulky, ke které je připojen.');
  const nastaveni = ziskatNastaveni(ss);
  if (!platnyEmail(nastaveni.testovaciEmail)) {
    throw new Error('V listu Nastaveni vyplňte platnou adresu v řádku Testovaci e-mail.');
  }

  MailApp.sendEmail({
    to: nastaveni.testovaciEmail,
    subject: 'Test e-mailových upomínek – Farní knihovna',
    body: 'Testovací zpráva funguje. Do čtenářů se nyní nic neposlalo.'
  });
  zalogovat(ss, '', nastaveni.testovaciEmail, 'Test odeslán', 'Zkušební zpráva.');
  return 'Testovací e-mail byl odeslán na ' + nastaveni.testovaciEmail + '.';
}

/** Zkontroluje výpůjčky a pošle pouze schválené a souhlasící řádky. */
function poslatUpominky() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Skript musí být spuštěn z tabulky, ke které je připojen.');

  const nastaveni = ziskatNastaveni(ss);
  if (!nastaveni.odesilat) {
    zalogovat(ss, '', '', 'Přeskočeno', 'Odesílání je vypnuté v listu Nastaveni.');
    return 'Odesílání je vypnuté. Žádné e-maily nebyly odeslány.';
  }

  const sheet = najitListVypujcek(ss);
  const sloupce = ziskatSloupce(sheet);
  overPovinneSloupce(sloupce);
  if (nastaveni.pozadovatPotvrzeni && sloupce.potvrzeno < 0) {
    throw new Error('Chybí sloupec Potvrzeno knihovnikem. Spusťte nejprve pripravitSystem().');
  }

  const posledniRadek = sheet.getLastRow();
  if (posledniRadek < 2) {
    zalogovat(ss, '', '', 'Hotovo', 'Tabulka neobsahuje žádné výpůjčky.');
    return 'Tabulka neobsahuje žádné výpůjčky.';
  }

  const posledniSloupec = sheet.getLastColumn();
  const radky = sheet.getRange(2, 1, posledniRadek - 1, posledniSloupec).getValues();
  const dnes = dnesKlice(nastaveni.casovePasmo);
  let odeslano = 0;
  let preskoceno = 0;
  let chyby = 0;

  for (let i = 0; i < radky.length; i += 1) {
    const radek = radky[i];
    const cisloRadku = i + 2;
    const kniha = String(radek[sloupce.kniha] == null ? '' : radek[sloupce.kniha]).trim();
    if (!kniha) continue;
    if (radek[sloupce.vraceno] != null && String(radek[sloupce.vraceno]).trim() !== '') continue;
    if (!jakoAno(radek[sloupce.souhlas])) {
      preskoceno += 1;
      continue;
    }
    if (nastaveni.pozadovatPotvrzeni && !jakoAno(radek[sloupce.potvrzeno])) {
      preskoceno += 1;
      continue;
    }

    const email = String(radek[sloupce.email] == null ? '' : radek[sloupce.email]).trim();
    if (!platnyEmail(email)) {
      chyby += 1;
      zalogovat(ss, cisloRadku, email, 'Chyba', 'Chybějící nebo neplatný e-mail.');
      continue;
    }

    const vratitDo = denKlice(radek[sloupce.vratitDo], nastaveni.casovePasmo);
    if (vratitDo === null) {
      chyby += 1;
      zalogovat(ss, cisloRadku, email, 'Chyba', 'Chybějící nebo neplatné datum vrácení.');
      continue;
    }

    const dalsi = denKlice(radek[sloupce.dalsi], nastaveni.casovePasmo);
    const dnyDoVraceni = Math.round((vratitDo - dnes) / DEN_MS);
    if (!potrebujeUpominku(dnyDoVraceni, dalsi, dnes, nastaveni.dnyPredVracenim)) {
      preskoceno += 1;
      continue;
    }

    if (odeslano >= nastaveni.maximumEmailu) {
      preskoceno += 1;
      continue;
    }

    const jmeno = String(radek[sloupce.jmeno] == null ? '' : radek[sloupce.jmeno]).trim();
    const zprava = sestavitZpravu(jmeno, kniha, dnyDoVraceni, vratitDo, nastaveni.podpis, nastaveni.casovePasmo);

    try {
      MailApp.sendEmail({
        to: email,
        subject: nastaveni.predmet,
        body: zprava,
        name: 'Farní knihovna'
      });
      odeslano += 1;

      const noveDalsi = dalsiDatumPoOdeslani(dnyDoVraceni, dnes, vratitDo, nastaveni.opakovaniDnu);
      try {
        sheet.getRange(cisloRadku, sloupce.posledni + 1).setValue(datumZKlice(dnes));
        sheet.getRange(cisloRadku, sloupce.dalsi + 1).setValue(datumZKlice(noveDalsi));
        sheet.getRange(cisloRadku, sloupce.posledni + 1).setNumberFormat('dd.MM.yyyy');
        sheet.getRange(cisloRadku, sloupce.dalsi + 1).setNumberFormat('dd.MM.yyyy');
      } catch (zapisChyba) {
        zalogovat(ss, cisloRadku, email, 'Odesláno, ale zápis selhal', String(zapisChyba));
      }

      zalogovat(ss, cisloRadku, email, 'Odesláno', kniha + '; vrácení ' + zformatovatDatum(vratitDo, nastaveni.casovePasmo));
    } catch (odesilaciChyba) {
      chyby += 1;
      zalogovat(ss, cisloRadku, email, 'Chyba odeslání', String(odesilaciChyba));
    }
  }

  const souhrn = 'Hotovo. Odesláno: ' + odeslano + ', přeskočeno: ' + preskoceno + ', chyby: ' + chyby + '.';
  zalogovat(ss, '', '', 'Souhrn', souhrn);
  return souhrn;
}

/** Vytvoří denní spouštění v 8:00. Opakované spuštění nahradí starý trigger. */
function vytvoritSpousteni() {
  ScriptApp.getProjectTriggers()
    .filter(function (trigger) { return trigger.getHandlerFunction() === 'poslatUpominky'; })
    .forEach(function (trigger) { ScriptApp.deleteTrigger(trigger); });

  ScriptApp.newTrigger('poslatUpominky')
    .timeBased()
    .atHour(8)
    .everyDays(1)
    .inTimezone('Europe/Prague')
    .create();

  return 'Denní spouštění bylo vytvořeno na 8:00 Europe/Prague.';
}

/** Zruší všechny spouštěče této upomínkové funkce. */
function smazatSpousteni() {
  let pocet = 0;
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === 'poslatUpominky') {
      ScriptApp.deleteTrigger(trigger);
      pocet += 1;
    }
  });
  return 'Smazáno spouštěčů: ' + pocet + '.';
}
