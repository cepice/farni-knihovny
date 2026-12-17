/**
 * Samoobslužné vrácení knih a automatický přenos stavu do katalogu.
 *
 * Instalace: otevři tabulku výpůjček → Rozšíření → Apps Script.
 * Vlož tento soubor, jednou spusť vrNastavit() a nasaď web app.
 * Podrobnosti jsou v pujcovani/README.md.
 *
 * Soubor je samostatný. Nevyžaduje upominky.gs ani žádnou knihovnu.
 */

const VR_STATE_SHEET_ID = '1gAV0_O2NYD4C0CtXWL2bNq4Slk9ccLNCOdkeFtXU6oU';
const VR_CATALOG_URL = 'https://farni-knihovna.capka-karel.workers.dev/catalog.json';
const VR_TZ = 'Europe/Prague';
const VR_DEN_MS = 24 * 60 * 60 * 1000;

const VR_SL_ID = ['ID knihy', 'Číslo knihy', 'Cislo knihy'];
const VR_SL_NAZEV = ['Název knihy', 'Kniha'];
const VR_SL_TEL = ['Telefon', 'Telefonní číslo', 'Telefonni cislo'];
const VR_SL_PUJCENO = ['Datum půjčení', 'Vypůjčeno dne'];
const VR_SL_VRACENO = ['Vráceno dne', 'Vráceno'];
const VR_SL_EMAIL = ['E-mail pro upomínku', 'E-mail', 'Email'];
const VR_SL_SOUHLAS = ['Souhlas s e-mailovou upomínkou', 'Souhlas'];
const VR_SL_KOD = ['Kód vrácení', 'Kod vraceni'];
const VR_SL_ZPUSOB = ['Způsob vrácení', 'Zpusob vraceni'];
const VR_LOG_HLAVICKY = ['Datum', 'Radek', 'E-mail', 'Vysledek', 'Poznamka'];

function vrText(value) {
  return value == null ? '' : String(value).trim();
}

function vrBezpecnyText(value) {
  const text = vrText(value);
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

function vrNormalize(value) {
  return vrText(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function vrTel(value) {
  let digits = vrText(value).replace(/\D/g, '');
  if (digits.length > 9 && digits.startsWith('420')) digits = digits.slice(3);
  return digits;
}

function vrJakoAno(value) {
  if (value === true || value === 1) return true;
  return /^(ano|yes|true|1|x|zaškrtnuto|checked)$/i.test(vrText(value));
}

function vrPlatnyEmail(value) {
  const email = vrText(value);
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function vrHlavicky(sheet) {
  if (!sheet || sheet.getLastColumn() < 1) return [];
  return sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
}

function vrSloupec(sheet, names) {
  const heads = vrHlavicky(sheet).map(vrNormalize);
  for (const name of names) {
    const index = heads.indexOf(vrNormalize(name));
    if (index >= 0) return index;
  }
  return -1;
}

function vrZajistitSloupec(sheet, name) {
  const existujici = vrSloupec(sheet, [name]);
  if (existujici >= 0) return existujici;
  const index = Math.max(sheet.getLastColumn(), 1);
  sheet.getRange(1, index + 1).setValue(name);
  return index;
}

function vrJakoDatum(value) {
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(Date.UTC(1899, 11, 30) + value * VR_DEN_MS);
  }
  const text = vrText(value);
  if (!text) return null;
  let cast = text.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  if (cast) return new Date(Date.UTC(Number(cast[3]), Number(cast[2]) - 1, Number(cast[1]), 12));
  cast = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (cast) return new Date(Date.UTC(Number(cast[1]), Number(cast[2]) - 1, Number(cast[3]), 12));
  const datum = new Date(text);
  return isNaN(datum.getTime()) ? null : datum;
}

function vrDenKlice(value) {
  const datum = vrJakoDatum(value);
  if (!datum) return null;
  const casti = Utilities.formatDate(datum, VR_TZ, 'yyyy-MM-dd').split('-').map(Number);
  return Date.UTC(casti[0], casti[1] - 1, casti[2]);
}

function vrDnesText() {
  return Utilities.formatDate(new Date(), VR_TZ, 'dd.MM.yyyy');
}

function vrNajitListVypujcek(ss) {
  const kandidati = ss.getSheets().filter(sheet =>
    sheet.getName() !== VR_LIST_PAPIROVYCH &&
    vrSloupec(sheet, VR_SL_NAZEV) >= 0 && vrSloupec(sheet, VR_SL_PUJCENO) >= 0
  );
  if (kandidati.length === 1) return kandidati[0];
  const odpovedi = ss.getSheetByName('Form Responses 1') ||
    ss.getSheetByName('Odpovědi formuláře 1') ||
    ss.getSheetByName('Odpovědi na formulář 1');
  if (odpovedi) return odpovedi;
  throw new Error('Nepodařilo se najít list s výpůjčkami.');
}

function vrNajitListStavu() {
  const ss = SpreadsheetApp.openById(VR_STATE_SHEET_ID);
  const kandidati = ss.getSheets().filter(sheet =>
    vrSloupec(sheet, VR_SL_ID) >= 0 && vrSloupec(sheet, ['Stav']) >= 0
  );
  return kandidati[0] || ss.getSheets()[0];
}

function vrLog(ss, radek, email, vysledek, poznamka) {
  let sheet = ss.getSheetByName('Log');
  if (!sheet) sheet = ss.insertSheet('Log');
  if (sheet.getLastRow() < 1) sheet.appendRow(VR_LOG_HLAVICKY);
  sheet.appendRow([
    new Date(),
    radek || '',
    vrBezpecnyText(email),
    vrBezpecnyText(vysledek),
    vrBezpecnyText(poznamka)
  ]);
}

function vrCatalog() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get('vr-catalog');
  if (cached) {
    try { return JSON.parse(cached); } catch (ignored) { /* načteme znovu */ }
  }
  const response = UrlFetchApp.fetch(VR_CATALOG_URL, { muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) throw new Error('Katalog není dostupný.');
  const data = JSON.parse(response.getContentText());
  const titles = {};
  (data.books || []).forEach(book => {
    const key = vrNormalize(book.title);
    if (!key) return;
    if (!titles[key]) titles[key] = [];
    titles[key].push(String(book.id));
  });
  const result = { titles: titles };
  cache.put('vr-catalog', JSON.stringify(result), 21600);
  return result;
}

function vrIdProNazev(title) {
  const key = vrNormalize(title);
  if (!key) return '';
  try {
    const matches = vrCatalog().titles[key] || [];
    return matches.length === 1 ? matches[0] : '';
  } catch (error) {
    return '';
  }
}

function vrWebUrl() {
  try { return vrText(ScriptApp.getService().getUrl()); } catch (error) { return ''; }
}

function vrNovyKod() {
  try { return Utilities.getUuid().replace(/-/g, '').slice(0, 12).toUpperCase(); }
  catch (error) { return String(Math.floor(Math.random() * 1e12)).padStart(12, '0'); }
}

function vrRadkyVypujcek(list) {
  const last = list.getLastRow();
  if (last < 2) return [];
  const values = list.getRange(2, 1, last - 1, list.getLastColumn()).getValues();
  return values.map((row, index) => ({ row: index + 2, values: row }));
}

function vrOtevrene(list, tel, kod, id) {
  const iNazev = vrSloupec(list, VR_SL_NAZEV);
  const iVraceno = vrSloupec(list, VR_SL_VRACENO);
  const iTel = vrSloupec(list, VR_SL_TEL);
  const iKod = vrSloupec(list, VR_SL_KOD);
  const iId = vrSloupec(list, VR_SL_ID);
  if (iNazev < 0 || iVraceno < 0) return [];
  const hledanyTel = vrTel(tel);
  const hledanyKod = vrText(kod).toUpperCase();
  const hledaneId = vrText(id);
  return vrRadkyVypujcek(list).filter(item => {
    if (vrText(item.values[iVraceno])) return false;
    if (!vrText(item.values[iNazev])) return false;
    if (hledanyTel && (iTel < 0 || vrTel(item.values[iTel]) !== hledanyTel)) return false;
    if (hledanyKod && (iKod < 0 || vrText(item.values[iKod]).toUpperCase() !== hledanyKod)) return false;
    if (hledaneId && (iId < 0 || vrText(item.values[iId]) !== hledaneId)) return false;
    return true;
  });
}

function vrSmazatStav(bookId, title) {
  const states = vrNajitListStavu();
  const iId = vrSloupec(states, VR_SL_ID);
  const iStav = vrSloupec(states, ['Stav']);
  if (iId < 0 || iStav < 0) return 0;
  const resolvedId = vrText(bookId) || vrIdProNazev(title);
  let smazano = 0;
  for (let r = states.getLastRow(); r >= 2; r -= 1) {
    const klic = vrText(states.getRange(r, iId + 1).getValue());
    const stav = vrNormalize(states.getRange(r, iStav + 1).getValue());
    if (stav && stav !== 'vypujceno' && stav !== 'pujceno' && stav !== 'vraceno') continue;
    const shodaId = resolvedId && klic === resolvedId;
    const shodaNazvu = !resolvedId && vrNormalize(klic) === vrNormalize(title) && !!vrNormalize(title);
    if (shodaId || shodaNazvu) {
      states.deleteRow(r);
      smazano += 1;
    }
  }
  return smazano;
}

function vrPoslatOdkaz(email, souhlas, tel, kod) {
  if (!vrPlatnyEmail(email) || !vrJakoAno(souhlas)) return;
  const base = vrWebUrl();
  if (!base) return;
  const url = base + (base.includes('?') ? '&' : '?') + 'kod=' + encodeURIComponent(kod);
  const body = [
    'Dobrý den,',
    '',
    'knihu jste si půjčili online. Po vrácení do boxu použijte prosím tento odkaz:',
    url,
    '',
    'Nebo na stránce zadejte telefon ' + vrText(tel) + '.',
    '',
    'Farní knihovna'
  ].join('\n');
  try {
    MailApp.sendEmail({
      to: email,
      subject: 'Farní knihovna – jak vrátit knihu',
      body: body,
      name: 'Farní knihovna'
    });
  } catch (error) { /* potvrzovací e-mail je volitelný */ }
}

function vrPoslatPotvrzeni(email, souhlas, title) {
  if (!vrPlatnyEmail(email) || !vrJakoAno(souhlas)) return;
  try {
    MailApp.sendEmail({
      to: email,
      subject: 'Farní knihovna – kniha je vrácená',
      body: 'Dobrý den,\n\nkniha „' + title + '“ je zapsaná jako vrácená. Děkujeme.\n\nFarní knihovna',
      name: 'Farní knihovna'
    });
  } catch (error) { /* potvrzovací e-mail je volitelný */ }
}

/** Jednorázová příprava sloupců, listu Log a tabulky stavů. */
function vrNastavit() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const list = vrNajitListVypujcek(ss);
  [VR_SL_ID[0], VR_SL_KOD[0], VR_SL_ZPUSOB[0]].forEach(name => vrZajistitSloupec(list, name));

  const states = vrNajitListStavu();
  if (states.getLastRow() < 1) states.appendRow(['ID knihy', 'Stav', 'Poznámka']);

  vrLog(ss, '', '', 'Připraveno', 'List výpůjček: ' + list.getName() + '.');
  return 'Vrácení je připravené. Nasaďte web app a nastavte trigger „Při odeslání formuláře“ pro funkci vrZapisPujcku.';
}

/** Vytvoří trigger „Při odeslání formuláře“ pro vrZapisPujcku. Opakované spuštění starý trigger nahradí. */
function vrVytvoritSpousteni() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ScriptApp.getProjectTriggers()
    .filter(trigger => trigger.getHandlerFunction() === 'vrZapisPujcku')
    .forEach(trigger => ScriptApp.deleteTrigger(trigger));
  ScriptApp.newTrigger('vrZapisPujcku').forSpreadsheet(ss).onFormSubmit().create();
  return 'Trigger vrZapisPujcku je nastavený.';
}

/** Trigger „Při odeslání formuláře“ pro formulář půjček. */
function vrZapisPujcku(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const list = (e && e.range && e.range.getSheet) ? e.range.getSheet() : vrNajitListVypujcek(ss);
    const row = (e && e.range && e.range.getRow) ? e.range.getRow() : list.getLastRow();
    const values = (e && Array.isArray(e.values)) ? e.values : list.getRange(row, 1, 1, list.getLastColumn()).getValues()[0];
    const hodnota = names => {
      const index = vrSloupec(list, names);
      return index >= 0 && index < values.length ? vrText(values[index]) : '';
    };

    const title = hodnota(VR_SL_NAZEV);
    let id = hodnota(VR_SL_ID);
    if (!id) id = vrIdProNazev(title);
    const kod = vrNovyKod();

    const iId = vrZajistitSloupec(list, VR_SL_ID[0]);
    const iKod = vrZajistitSloupec(list, VR_SL_KOD[0]);
    list.getRange(row, iId + 1).setValue(vrBezpecnyText(id));
    list.getRange(row, iKod + 1).setValue(kod);

    if (id || vrNormalize(title)) {
      const states = vrNajitListStavu();
      if (states.getLastRow() < 1) states.appendRow(['ID knihy', 'Stav', 'Poznámka']);
      states.appendRow([
        vrBezpecnyText(id || title),
        'vypůjčeno',
        id ? '' : 'bez ID – zkontrolovat'
      ]);
    }

    const email = hodnota(VR_SL_EMAIL);
    const souhlas = hodnota(VR_SL_SOUHLAS);
    const tel = hodnota(VR_SL_TEL);
    vrLog(ss, row, email, 'Půjčka zapsána', [title, 'ID ' + (id || 'chybí'), 'kód ' + kod].join('; '));
    vrPoslatOdkaz(email, souhlas, tel, kod);
    return 'Půjčka zapsána.';
  } finally {
    lock.releaseLock();
  }
}

const VR_SL_JMENO = ['Jméno a příjmení', 'Jméno', 'Čtenář'];
const VR_SL_IMPORT = 'Importováno';
const VR_SL_VYSLEDEK = 'Výsledek importu';
const VR_SL_ID_IMPORT = 'ID knihy (import)';
const VR_LIST_PAPIROVYCH = 'Papírové zápůjčky';

function vrPismenoSloupce(index) {
  let vysledek = '';
  let cislo = index + 1;
  while (cislo > 0) {
    const zbytek = (cislo - 1) % 26;
    vysledek = String.fromCharCode(65 + zbytek) + vysledek;
    cislo = Math.floor((cislo - 1) / 26);
  }
  return vysledek;
}

function vrNajitIdKnihy(title) {
  const key = vrNormalize(title);
  if (!key) return { id: '', poznamka: 'chybí název' };
  let titles;
  try {
    titles = vrCatalog().titles;
  } catch (error) {
    return { id: '', poznamka: 'katalog nedostupný' };
  }
  if (titles[key] && titles[key].length === 1) return { id: titles[key][0], poznamka: '' };
  if (titles[key] && titles[key].length > 1) return { id: '', poznamka: 'více knih se stejným názvem' };

  const keys = Object.keys(titles);
  const obsahuje = keys.filter(k => k.indexOf(key) >= 0 || key.indexOf(k) >= 0);
  const kandidati = obsahuje.length ? obsahuje : [];
  if (kandidati.length === 1 && titles[kandidati[0]].length === 1) {
    return { id: titles[kandidati[0]][0], poznamka: 'přibližná shoda: ' + kandidati[0] };
  }
  return { id: '', poznamka: kandidati.length ? 'nejednoznačná shoda' : 'v katalogu nenalezeno' };
}

/**
 * Import starých papírových zápůjček do tabulky výpůjček a stavů knih.
 * Do listu „Papírové zápůjčky“ napište řádky: Jméno a příjmení | Telefon |
 * Název knihy | Datum půjčení | Vráceno dne (nepovinné) | Poznámka.
 * Skript sloupce Importováno, Výsledek importu a ID knihy (import) doplní sám.
 * Opakované spuštění přeskočí už importované řádky; pro nový import vymažte Importováno.
 */
function vrImportPapirovych() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const list = vrNajitListVypujcek(ss);
  let paper = ss.getSheetByName(VR_LIST_PAPIROVYCH);
  if (!paper) {
    paper = ss.insertSheet(VR_LIST_PAPIROVYCH);
    paper.appendRow(['Jméno a příjmení', 'Telefon', 'Název knihy', 'Datum půjčení', 'Vráceno dne', 'Poznámka', VR_SL_IMPORT, VR_SL_VYSLEDEK, VR_SL_ID_IMPORT]);
    paper.setFrozenRows(1);
    return 'List „' + VR_LIST_PAPIROVYCH + '“ je připravený. Vložte papírové zápůjčky a spusťte import znovu.';
  }

  const iImport = vrZajistitSloupec(paper, VR_SL_IMPORT);
  const iVysledek = vrZajistitSloupec(paper, VR_SL_VYSLEDEK);
  const iId = vrZajistitSloupec(paper, VR_SL_ID_IMPORT);

  const iJmeno = vrSloupec(paper, VR_SL_JMENO);
  const iTel = vrSloupec(paper, VR_SL_TEL);
  const iNazev = vrSloupec(paper, VR_SL_NAZEV);
  const iPujceno = vrSloupec(paper, VR_SL_PUJCENO);
  const iVraceno = vrSloupec(paper, VR_SL_VRACENO);
  const iPoznamka = vrSloupec(paper, ['Poznámka']);
  if (iNazev < 0 || iPujceno < 0) throw new Error('V listu „' + VR_LIST_PAPIROVYCH + '“ chybí sloupce Název knihy a Datum půjčení.');

  const posledni = paper.getLastRow();
  if (posledni < 2) return 'List „' + VR_LIST_PAPIROVYCH + '“ je prázdný.';

  const sirka = paper.getLastColumn();
  const radky = paper.getRange(2, 1, posledni - 1, sirka).getValues();

  const iListId = vrZajistitSloupec(list, VR_SL_ID[0]);
  const iListKod = vrZajistitSloupec(list, VR_SL_KOD[0]);
  const iListVraceno = vrSloupec(list, VR_SL_VRACENO);
  const iListZpusob = vrZajistitSloupec(list, VR_SL_ZPUSOB[0]);
  const iListPujceno = vrSloupec(list, VR_SL_PUJCENO);
  const iListNazev = vrSloupec(list, VR_SL_NAZEV);
  const iStavNazev = vrSloupec(list, ['Stav']);
  const iVratitDo = vrSloupec(list, ['Vrátit do']);

  let importovano = 0;
  let preskoceno = 0;
  const problemy = [];

  radky.forEach((row, index) => {
    const radek = index + 2;
    const hodnota = i => (i >= 0 && i < row.length ? vrText(row[i]) : '');
    if (hodnota(iImport)) { preskoceno += 1; return; }
    const title = hodnota(iNazev);
    if (!title) return;

    const datum = vrJakoDatum(hodnota(iPujceno));
    if (!datum) problemy.push(radek);

    const shoda = vrNajitIdKnihy(title);
    const vraceno = vrJakoDatum(hodnota(iVraceno));
    const kod = vrNovyKod();
    const novyRadek = list.getLastRow() + 1;

    const values = [];
    values[0] = new Date();
    const iJmenoList = vrSloupec(list, VR_SL_JMENO);
    const iTelList = vrSloupec(list, VR_SL_TEL);
    const iPoznList = vrSloupec(list, ['Poznámka']);
    if (iJmenoList >= 0) values[iJmenoList] = vrBezpecnyText(hodnota(iJmeno));
    if (iTelList >= 0) values[iTelList] = vrBezpecnyText(hodnota(iTel));
    if (iListNazev >= 0) values[iListNazev] = vrBezpecnyText(title);
    if (iListPujceno >= 0) values[iListPujceno] = datum || '';
    if (iPoznList >= 0) values[iPoznList] = vrBezpecnyText('papírový záznam' + (hodnota(iPoznamka) ? ': ' + hodnota(iPoznamka) : ''));
    if (iListVraceno >= 0 && vraceno) values[iListVraceno] = vraceno;

    for (let c = 0; c < Math.max(list.getLastColumn(), values.length); c += 1) {
      if (values[c] === undefined) values[c] = '';
    }
    list.getRange(novyRadek, 1, 1, values.length).setValues([values]);
    if (vraceno && iListVraceno >= 0) list.getRange(novyRadek, iListVraceno + 1).setNumberFormat('dd.MM.yyyy');
    if (iListPujceno >= 0) list.getRange(novyRadek, iListPujceno + 1).setNumberFormat('dd.MM.yyyy');
    list.getRange(novyRadek, iListId + 1).setValue(vrBezpecnyText(shoda.id || title));
    list.getRange(novyRadek, iListKod + 1).setValue(kod);
    if (vraceno) list.getRange(novyRadek, iListZpusob + 1).setValue('papírový záznam');

    const pismenoDatum = vrPismenoSloupce(iListPujceno) + novyRadek;
    const pismenoVraceno = iListVraceno >= 0 ? vrPismenoSloupce(iListVraceno) + novyRadek : '';
    const pismenoNazev = vrPismenoSloupce(iListNazev) + novyRadek;
    if (iVratitDo >= 0) {
      const pismenoVratitDo = vrPismenoSloupce(iVratitDo) + novyRadek;
      list.getRange(novyRadek, iVratitDo + 1).setFormula('=IF(' + pismenoDatum + '="","",' + pismenoDatum + '+90)');
      if (iStavNazev >= 0) {
        const vracenoTest = pismenoVraceno ? pismenoVraceno + '<>""' : 'FALSE';
        list.getRange(novyRadek, iStavNazev + 1).setFormula(
          '=IF(' + pismenoNazev + '="","",IF(' + vracenoTest + ',"vráceno",IF(' + pismenoVratitDo + '="","chybí datum",IF(' + pismenoVratitDo + '<TODAY(),"po lhůtě","vypůjčeno"))))'
        );
      }
    }

    if (!vraceno) {
      const states = vrNajitListStavu();
      if (states.getLastRow() < 1) states.appendRow(['ID knihy', 'Stav', 'Poznámka']);
      states.appendRow([
        vrBezpecnyText(shoda.id || title),
        'vypůjčeno',
        (shoda.id ? 'papírový záznam' : 'papírový záznam, bez ID: ' + shoda.poznamka) + (datum ? '' : ', bez data půjčení')
      ]);
    }

    paper.getRange(radek, iImport + 1).setValue(new Date());
    paper.getRange(radek, iImport + 1).setNumberFormat('dd.MM.yyyy');
    paper.getRange(radek, iId + 1).setValue(vrBezpecnyText(shoda.id || ''));
    paper.getRange(radek, iVysledek + 1).setValue(
      (vraceno ? 'vrácená položka' : 'vypůjčeno') + (shoda.id ? '' : ' – ' + shoda.poznamka) + (datum ? '' : ' – bez data půjčení')
    );
    importovano += 1;
  });

  vrLog(ss, '', '', 'Import papírových zápůjček', 'Importováno: ' + importovano + ', přeskočeno: ' + preskoceno + ', problémů: ' + problemy.length + '.');
  return 'Import hotový. Importováno: ' + importovano + ', přeskočeno: ' + preskoceno + ', řádky s problémem: ' + (problemy.join(', ') || 'žádné') + '. Zkontrolujte sloupec „' + VR_SL_VYSLEDEK + '“ a doplňte ID u nejednoznačných knih.';
}

/** Uzavře výpůjčku. Vrací výsledek pro doPost i pro přímé volání. */
function vrVratit(params) {
  const p = params || {};
  const tel = vrTel(p.tel);
  const kod = vrText(p.kod).toUpperCase();
  const id = vrText(p.id);
  const rowParam = Number(p.row);

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const list = vrNajitListVypujcek(ss);
    let open = vrOtevrene(list, tel, kod, id);

    if (!open.length && tel && Number.isInteger(rowParam) && rowParam > 1) {
      const item = vrRadkyVypujcek(list).find(radek => radek.row === rowParam);
      const iTel = vrSloupec(list, VR_SL_TEL);
      if (item && iTel >= 0 && vrTel(item.values[iTel]) === tel) open = [item];
    }

    if (!open.length) {
      const jizVraceno = vrRadkyVypujcek(list).some(item => {
        const iKod = vrSloupec(list, VR_SL_KOD);
        const iId = vrSloupec(list, VR_SL_ID);
        const iTel = vrSloupec(list, VR_SL_TEL);
        const iVraceno = vrSloupec(list, VR_SL_VRACENO);
        const vraceno = iVraceno >= 0 && !!vrText(item.values[iVraceno]);
        if (!vraceno) return false;
        if (kod && iKod >= 0 && vrText(item.values[iKod]).toUpperCase() === kod) return true;
        if (id && iId >= 0 && vrText(item.values[iId]) === id) return true;
        return !!(tel && iTel >= 0 && vrTel(item.values[iTel]) === tel);
      });
      if (jizVraceno) {
        return { ok: true, message: 'Kniha už byla vrácena. Záznam je uzavřený.' };
      }
      return { ok: false, message: 'Otevřenou výpůjčku jsem nenašel. Zkontrolujte telefon nebo kód.' };
    }

    const item = open[open.length - 1];
    const iVraceno = vrSloupec(list, VR_SL_VRACENO);
    const iNazev = vrSloupec(list, VR_SL_NAZEV);
    const iId = vrSloupec(list, VR_SL_ID);
    const iEmail = vrSloupec(list, VR_SL_EMAIL);
    const iSouhlas = vrSloupec(list, VR_SL_SOUHLAS);
    if (iVraceno < 0 || iNazev < 0) throw new Error('Chybí sloupce Vráceno dne nebo Název knihy.');

    const title = vrText(item.values[iNazev]);
    const bookId = iId >= 0 ? vrText(item.values[iId]) : '';
    const email = iEmail >= 0 ? vrText(item.values[iEmail]) : '';
    const souhlas = iSouhlas >= 0 ? vrText(item.values[iSouhlas]) : '';

    list.getRange(item.row, iVraceno + 1).setValue(new Date());
    list.getRange(item.row, iVraceno + 1).setNumberFormat('dd.MM.yyyy');
    const iZpusob = vrZajistitSloupec(list, VR_SL_ZPUSOB[0]);
    list.getRange(item.row, iZpusob + 1).setValue('samoobslužně');

    vrSmazatStav(bookId, title);
    vrLog(ss, item.row, email, 'Vráceno', title + '; samoobslužně');
    vrPoslatPotvrzeni(email, souhlas, title);

    return {
      ok: true,
      message: 'Kniha „' + title + '“ je zapsaná jako vrácená dne ' + vrDnesText() + '.',
      title: title
    };
  } finally {
    lock.releaseLock();
  }
}

function vrEscape(value) {
  return vrText(value).replace(/[&<>"']/g, znak => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[znak]);
}

function vrStranka(body) {
  const css = [
    'body{font-family:Open Sans,Arial,sans-serif;color:#302422;background:#f8f4f0;margin:0;padding:1.5rem}',
    'main{max-width:40rem;margin:0 auto;background:#fff;padding:2rem;border-radius:12px}',
    'h1{font-size:1.6rem;margin-top:0}h2{font-size:1.15rem}',
    'label{display:block;font-weight:600;margin-bottom:.4rem}',
    'input[type=tel]{width:100%;padding:.7rem;font-size:1rem;box-sizing:border-box;margin-bottom:.8rem}',
    'button,.button{background:#8a5a44;color:#fff;border:0;border-radius:6px;padding:.65rem 1rem;font-size:1rem;cursor:pointer;text-decoration:none;display:inline-block}',
    'ul.loans{list-style:none;padding:0}ul.loans li{display:flex;gap:1rem;align-items:center;justify-content:space-between;border-bottom:1px solid #e5ddd7;padding:.7rem 0}',
    'p.note{color:#6c5b53;font-size:.92rem}a{color:#8a5a44}'
  ].join('');
  return '<!doctype html><html lang="cs"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Vrácení knihy · Farní knihovna</title><style>' + css + '</style></head><body><main>' +
    body + '</main></body></html>';
}

function vrHtml(body) {
  const output = HtmlService.createHtmlOutput(vrStranka(body));
  output.setTitle('Vrácení knihy · Farní knihovna');
  if (HtmlService.XFrameOptionsMode && HtmlService.XFrameOptionsMode.ALLOWALL) {
    output.setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
  return output;
}

function vrTelefonFormular(action, tel) {
  return '<form method="get" action="' + vrEscape(action) + '">' +
    '<label for="tel">Telefon, pod kterým je kniha půjčená</label>' +
    '<input id="tel" name="tel" type="tel" inputmode="numeric" autocomplete="tel" value="' + vrEscape(tel) + '" required>' +
    '<button type="submit">Zobrazit výpůjčky</button></form>' +
    '<p class="note">Použijte číslo, které jste uvedli při půjčce. Název knihy psát nemusíte: po odeslání se zobrazí vaše otevřené výpůjčky a vyberete tu, kterou vracíte.</p>';
}

function vrVypisVypujcek(list, open, action) {
  const iNazev = vrSloupec(list, VR_SL_NAZEV);
  const iKod = vrSloupec(list, VR_SL_KOD);
  const iId = vrSloupec(list, VR_SL_ID);
  return '<h2>Vaše otevřené výpůjčky</h2><ul class="loans">' + open.map(item => {
    const title = vrText(item.values[iNazev]);
    const kod = iKod >= 0 ? vrText(item.values[iKod]) : '';
    const id = iId >= 0 ? vrText(item.values[iId]) : '';
    return '<li><span>' + vrEscape(title) + '</span><form method="post" action="' + vrEscape(action) + '">' +
      '<input type="hidden" name="action" value="vratit">' +
      (kod ? '<input type="hidden" name="kod" value="' + vrEscape(kod) + '">' : '') +
      (id ? '<input type="hidden" name="id" value="' + vrEscape(id) + '">' : '') +
      '<button type="submit">Vrátit</button></form></li>';
  }).join('') + '</ul>';
}

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    const tel = vrText(p.tel);
    const kod = vrText(p.kod).toUpperCase();
    const id = vrText(p.id);
    const action = vrWebUrl();

    if (!tel && !kod && !id) {
      return vrHtml('<h1>Vrácení knihy</h1><p>Knihu vraťte do boxu a zapište ji tady. Stačí telefon; seznam vašich půjčených knih se načte z tabulky a název jen vyberete.</p>' +
        vrTelefonFormular(action, ''));
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const list = vrNajitListVypujcek(ss);
    const open = vrOtevrene(list, tel, kod, id);

    if (!open.length) {
      return vrHtml('<h1>Vrácení knihy</h1><p>Otevřenou výpůjčku jsem nenašel. Zkontrolujte telefon, nebo se ozvěte knihovníkovi.</p>' +
        vrTelefonFormular(action, tel));
    }

    if (open.length === 1 && (kod || id)) {
      const item = open[0];
      const title = vrText(item.values[vrSloupec(list, VR_SL_NAZEV)]);
      return vrHtml('<h1>Vrácení knihy</h1><p>Otevřená výpůjčka: <strong>' + vrEscape(title) + '</strong>.</p>' +
        '<form method="post" action="' + vrEscape(action) + '">' +
        '<input type="hidden" name="action" value="vratit">' +
        (kod ? '<input type="hidden" name="kod" value="' + vrEscape(kod) + '">' : '') +
        (id ? '<input type="hidden" name="id" value="' + vrEscape(id) + '">' : '') +
        '<button type="submit">Vrátit knihu</button></form>');
    }

    return vrHtml('<h1>Vrácení knihy</h1>' + vrVypisVypujcek(list, open, action));
  } catch (error) {
    return vrHtml('<h1>Vrácení knihy</h1><p>Chyba: ' + vrEscape(error.message) + '</p>');
  }
}

function doPost(e) {
  try {
    const p = (e && e.parameter) || {};
    const result = vrVratit(p);
    const zpet = vrWebUrl();
    const odkaz = zpet ? '<p><a href="' + vrEscape(zpet) + '">Zpět na vrácení</a></p>' : '';
    return vrHtml('<h1>' + (result.ok ? 'Kniha je vrácená' : 'Vrácení se nepovedlo') + '</h1>' +
      '<p>' + vrEscape(result.message) + '</p>' + odkaz);
  } catch (error) {
    return vrHtml('<h1>Vrácení se nepovedlo</h1><p>Chyba: ' + vrEscape(error.message) + '</p>');
  }
}