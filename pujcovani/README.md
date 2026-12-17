# Půjčování knih – online zápis

Čtenář si zapíše výpůjčku sám přes Google formulář a uvede kontakt. Knihovník
pak v tabulce jen označí vrácení. Nic se neposílá na papír. Volitelně lze
v zapojené tabulce nastavit bezplatné e-mailové upomínky k vrácení knih.

## Odkazy

| Co | Odkaz |
|---|---|
| Formulář pro čtenáře (poslat / QR kód) | https://docs.google.com/forms/d/e/1FAIpQLSfl5Q3hCILUA0NhyfwZBBVmqLq9qSLVKVICjvMMYqAmvfYvvA/viewform |
| Úprava formuláře (jen knihovník) | https://docs.google.com/forms/d/1r2MhMEe7X8df2758YEpSifDBTiu2nMcTYy8NeUyN_V0/edit |
| Tabulka výpůjček (jen knihovník) | https://docs.google.com/spreadsheets/d/1Vb6gTl7T7_8Kn2syrqhjZyHLuaQwqchR_qAmjixLhPU/edit |
| Stavy knih (jen knihovník, veřejné jen jako CSV) | https://docs.google.com/spreadsheets/d/1gAV0_O2NYD4C0CtXWL2bNq4Slk9ccLNCOdkeFtXU6oU/edit |

Formulář je publikovaný, takže odkaz funguje i bez přihlášení. Tabulka
s odpověďmi je soukromá – vidí ji jen vlastník účtu.

V katalogu je odkaz **Půjčit si knihu** na stránku `dist/pujcovani/index.html`.
Ta má stejné horní menu a vizuální styl jako hlavní katalog a Google formulář
je vložený přímo do stránky přes `iframe`. Odkaz na přímý formulář zůstává
jako záloha, QR kód a tlačítko pro tisk taky zůstávají. Odkaz
**Zobrazit seznam všech knih** otevře katalog rovnou v seznamu.
V detailu každé knihy je navíc tlačítko **Půjčit si tuto knihu**, které na
stránce výpůjček předvyplní název knihy do formuláře.

## Samoobslužné vrácení a import papírových zápůjček

Skript [`vraceni.gs`](vraceni.gs) uzavírá výpůjčku bez knihovníka a přenáší stav do katalogu. Běží v Apps Scriptu připojeném k tabulce výpůjček.

### Instalace

1. Otevři tabulku výpůjček → **Rozšíření → Apps Script** a vlož celý obsah `vraceni.gs`.
2. Spusť jednou `vrNastavit()`. Doplní sloupce `ID knihy`, `Kód vrácení`, `Způsob vrácení` a hlavičky tabulky stavů.
3. Spusť `vrVytvoritSpousteni()`. Nastaví trigger `vrZapisPujcku` na **Při odeslání formuláře**.
4. **Nasadit → Nové nasazení → Web app → Spustit jako: já → Kdo má přístup: Každý**. Adresu `/exec` vlož do `dist/config.js` jako `pujcovna.returnUrl`.

### Import papírových zápůjček

Funkce `vrImportPapirovych()` přenese staré papírové lístky do tabulky:

1. Spusť `vrImportPapirovych()` naprázdno. Vytvoří list **Papírové zápůjčky** s hlavičkami.
2. Vlož řádky: Jméno a příjmení | Telefon | Název knihy | Datum půjčení | Vráceno dne (nepovinné) | Poznámka.
3. Spusť `vrImportPapirovych()` znovu. Skript dohledá ID knihy, zapíše výpůjčku i kód vrácení, přidá stav do katalogu a u vrácených položek jen uloží historii.
4. Ve sloupci **Výsledek importu** zkontroluj nejednoznačné knihy. Opakované spuštění přeskočí už importované řádky; nový import povolíš vymazáním sloupce **Importováno**.

## Otázky ve formuláři

| Otázka | Povinná | Poznámka |
|---|---|---|
| Jméno a příjmení | ano | |
| Telefon | ano | čtenář uvede telefonní číslo |
| Název knihy | ano | |
| Datum půjčení | ano | výběr data |
| Poznámka | ne | volný text |
| E-mail pro upomínku | ne | doplnit, pokud chcete e-mailové upomínky |
| Souhlas s e-mailovou upomínkou | ne | zaškrtnutí je podmínkou odeslání |

E-mail respondenta se **neshromažďuje automaticky**. Přidá se jen jako výslovně
zadaný kontakt pro upomínku, pokud knihovna tuto volbu zapne.

## Tabulka odpovědí

Sloupce A–F plní formulář, G–I počítá tabulka:

| Sloupec | Význam |
|---|---|
| A | Časová značka |
| B | Jméno a příjmení |
| C | Telefon |
| D | Název knihy |
| E | Datum půjčení |
| F | Poznámka |
| G | Vrátit do = datum půjčení + 90 dní (počítá se samo) |
| H | Vráceno dne – vyplňuje knihovník |
| I | Stav: `vypůjčeno` / `po lhůtě` / `vráceno` (počítá se samo) |

Výpůjční lhůta je v obou vzorcích napevno 90 dní. Když ji chcete změnit,
upravte `+90` ve vzorci v buňce G2 a přepište i `90` v popisu formuláře.

## Jak to knihovník používá

1. Čtenář vyplní formulář – ideálně na mobilu přes odkaz nebo QR kód u knihovny.
2. Odpověď se sama objeví jako nový řádek v tabulce, stav je `vypůjčeno`.
3. Když kniha vrátí, knihovník doplní do sloupce H datum vrácení. Stav se
   změní na `vráceno`.
4. Kdo je po lhůtě, pozná podle stavu `po lhůtě` (řádek lze vyfiltrovat).

## E-mailové upomínky

Upomínky posílá Google Apps Script ze stejné tabulky, do které přicházejí
odpovědi formuláře. Pro zhruba 20 knih měsíčně stačí bezplatné limity běžného
Google účtu; konkrétní limity se mohou měnit. Skript neobsahuje SMS, protože
automatizované SMS nemají spolehlivou trvale bezplatnou variantu.

### 1. Doplňte formulář

V úpravě formuláře přidejte tyto dvě otázky:

1. **E-mail pro upomínku** – krátká odpověď, ověření platnosti e-mailu,
   nepovinná.
2. **Souhlas s e-mailovou upomínkou** – zaškrtávací políčko, nepovinné.

Přesné názvy jsou důležité, protože je skript hledá v hlavičkách tabulky.
Přidáním otázek se sloupce v tabulce mohou posunout; skript pracuje s názvy
sloupců, ne s pevnými písmeny.

### 2. Vložte skript do tabulky

1. Otevřete [tabulku výpůjček](https://docs.google.com/spreadsheets/d/1Vb6gTl7T7_8Kn2syrqhjZyHLuaQwqchR_qAmjixLhPU/edit).
2. Zvolte **Rozšíření → Apps Script**.
3. Do editoru vložte celý obsah souboru
   [`pujcovani/upominky.gs`](upominky.gs) a uložte.
4. V editoru vyberte funkci `pripravitSystem` a spusťte ji. Google požádá
   o schválení přístupu k tabulce a odesílání e-mailů.
5. Funkce vytvoří listy **Nastaveni** a **Log** a interní sloupce
   **Potvrzeno knihovnikem**, **Poslední upomínka** a **Další upomínka**.

Odesílání zůstává vypnuté. Skript během přípravy nic čtenářům neposílá.

### 3. Ověřte a zapněte

1. V listu **Nastaveni** vyplňte **Testovaci e-mail** vlastní adresou.
2. Spusťte funkci `poslatTestovaciEmail` a zkontrolujte doručení.
3. U výpůjčky, ke které má upomínka jít, vyplňte **Potvrzeno knihovnikem**
   hodnotou `ANO`. Čtenář musí mít zároveň vyplněný e-mail a zaškrtnutý souhlas.
4. V listu **Nastaveni** změňte **Odesilat e-maily** z `NE` na `ANO`.
5. Spusťte funkci `vytvoritSpousteni`. Vytvoří denní kontrolu v 8:00
   v pásmu `Europe/Prague`. Opakované spuštění starý trigger nahradí.

Výchozí chování:

- první upomínka 2 dny před vrácením,
- další v den vrácení,
- po splatnosti opakování každých 7 dní,
- nejvýše 20 e-mailů za jeden běh,
- při chybějícím e-mailu, souhlasu nebo potvrzení se zpráva nepošle.

Intervaly a max počet měníte v listu **Nastaveni**. Ruční kontrolu spustíte
funkcí `poslatUpominky`. Denní spouštění zrušíte funkcí `smazatSpousteni`.

### Co dělat, když upomínka neprišla

1. Podívejte se do listu **Log** na řádek dané výpůjčky.
2. Zkontrolujte, že je vyplněný platný e-mail, souhlas i potvrzení knihovníka.
3. Zkontrolujte, že kniha nemá vyplněné **Vráceno dne**.
4. Zkontrolujte, že v **Nastaveni** je **Odesilat e-maily** = `ANO`.
5. V Apps Script otevřete **Spouštěče** a ověřte, že existuje denní trigger.

Při prvním spuštění může Google zobrazit upozornění na neověřenou aplikaci;
jde o vlastní skript v tabulce, nikoli o cizí službu.

## Osobní údaje

- Ve formuláři jsou jméno a kontakty potřebné pro výpůjčku a případnou upomínku.
- E-mail se používá jen tehdy, pokud čtenář zaškrtne souhlas. Bez souhlasu
  skript e-mail neodešle.
- Až výpůjčka skončí, smažte e-mail i telefon. Tabulka tak zůstane jako
  evidence výpůjček bez aktuálních kontaktních údajů.
- I list **Log** obsahuje e-mailové adresy. Starší záznamy pravidelně mažte.
- Tabulku ani listy Nastaveni a Log nikdy nesdílejte veřejně, jen s knihovníky.

## Stav knih (vypůjčeno / ztraceno)

Katalog umí u knihy zobrazit odznak **vypůjčeno** nebo **ztraceno**. U dostupné
knihy se nic nezobrazuje. Stav se bere z tabulky
[Farní knihovna – stavy knih](https://docs.google.com/spreadsheets/d/1gAV0_O2NYD4C0CtXWL2bNq4Slk9ccLNCOdkeFtXU6oU/edit),
která je publikovaná jako CSV a neobsahuje žádné osobní údaje.

| Sloupec | Význam |
|---|---|
| A – ID knihy | číslo knihy z katalogu, nebo přesný název knihy |
| B – Stav | `vypůjčeno` nebo `ztraceno`; prázdné = dostupná |
| C – Poznámka | volitelná poznámka pro knihovníka, na webu se nezobrazuje |

Postup knihovníka:

1. Otevři tabulku stavů a přidej řádek.
2. Do sloupce A napiš buď **číslo knihy** (najdeš ho v detailu knihy jako
   *Číslo knihy*), nebo **přesný název knihy**.
3. Do sloupce B napiš `vypůjčeno` nebo `ztraceno`.
4. Po vrácení knihy řádek smaž (nebo vymaž stav) – kniha se tím vrátí mezi dostupné.

Název se používá jen tehdy, když je v katalogu jednoznačný. Když má knih o
stejném názvu víc (například Bible), název se ignoruje a musí se zadat číslo
knihy – jinak by se stav přilepil na všechna vydání.

Ve formuláři pro čtenáře se stav nezmění sám. Výpůjčku z formuláře je potřeba
do tabulky stavů promítnout ručně; kdo chce méně práce, může v tabulce stavů
nechat jen aktuálně vypůjčené a ztracené knihy.

Publikované CSV se u Google obnovuje s několika minutovým zpožděním. Web proto
čte tabulku přes Worker endpoint `/api/book-states` s cache na 30 sekund, takže
se změna v tabulce projeví nejpozději do půl minuty po obnovení stránky.

## QR kód

Trvalé soubory jsou součástí webu:

- `dist/pujcovani/qr-zapujcka.svg` – vektorový QR kód pro tisk
- `dist/pujcovani/qr-zapujcka.png` – PNG verze pro snadné vložení do dokumentu
- `dist/pujcovani/index.html` – stránka s QR kódem, tlačítkem pro tisk a stažením SVG/PNG

Po nasazení na Cloudflare jsou dostupné na adrese:

`https://farni-knihovna.capka-karel.workers.dev/pujcovani/`

QR kód lze vygenerovat znovu příkazem:

```sh
python -m pip install qrcode pillow
python scripts/generate-qr.py
```

Skript používá vysokou úroveň opravy chyb (H), takže QR kód lépe snese
poškození při tisku nebo mírné zašpinění.
