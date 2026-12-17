// Konfigurace jedné instance knihovny.
// Tento soubor je veřejný: nedávejte sem hesla ani API klíče.
// Po vyplnění nahraďte dist/catalog.json vlastním importem tabulky.

export const config = {
  // Název knihovny. Zobrazuje se v přihlášení knihovníka.
  nazev: 'Moje farní knihovna',

  // Barevná varianta: slonovina (výchozí), sakura, matcha, indigo, terakota, les.
  theme: 'slonovina',

  // Místo a otevírací doba. Zobrazuje se na úvodní stránce.
  misto: 'Fara, Ulice 1, Město',
  oteviraciDoba: 'Každou neděli po mši, přibližně od 9:45 do 10:30, jindy po domluvě.',

  // Veřejná Google tabulka s katalogem knih. Formát: řádek 1 poznámka,
  // řádek 2 hlavičky, data od řádku 3 ve sloupcích B:K.
  katalogSheetId: '',

  // Veřejný CSV export tabulky stavů (vypůjčeno / ztraceno).
  // Tabulka obsahuje jen číslo knihy a stav, nikdy jména čtenářů.
  stavSheetUrl: '',

  // Tabulka výpůjček pro knihovníky. Obsahuje osobní údaje, proto ji sdílejte
  // jen s knihovníky. Samotný odkaz přístup neuděluje, rozhodují oprávnění tabulky.
  spravaVypujcekUrl: '',

  // Google formulář pro zápis výpůjčky.
  pujcovna: {
    formUrl: '',
    // Entry ID otázek formuláře. Najdete je v odkazu „Získat předvyplněný odkaz“.
    bookEntry: '',
    loanDateEntry: '',
    // Entry ID otázky „ID knihy“. Prázdné = formulář otázku nemá.
    bookIdEntry: '',
    // Adresa web app pro samoobslužné vrácení. Prázdné = odkaz se nezobrazí.
    returnUrl: '',
    // Zobrazit QR kód na stránce půjčování. Vyžaduje qr-zapujcka.svg a .png v dist/pujcovani/.
    qr: false,
  },

  // Entry ID otázky „ID knihy“ v katalogu. Prázdné = neposílá se.
  knihaIdEntry: '',

  // Nápověda k heslu knihovníka na přihlašovací stránce.
  intakeHint: 'Heslo dostanete od správce knihovny.',
};
