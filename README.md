# Farní knihovny

Katalog knih a evidence výpůjček pro farní a menší knihovny. Každá knihovna si nasadí vlastní kopii na Cloudflare a vloží vlastní Google tabulku. Osobní údaje čtenářů zůstávají v tabulce dané knihovny.

Součástí je WordPress plugin, který vloží katalog na web farnosti přes shortcode.

## Co to umí

- Katalog knih s odděleními, policemi, seznamem a vyhledáváním bez ohledu na diakritiku.
- Stavy knih (vypůjčeno, ztraceno) jen podle čísla knihy, bez jmen čtenářů.
- Zápis výpůjčky přes Google formulář s předvyplněným názvem knihy.
- Volitelné samoobslužné vrácení a e-mailové upomínky přes Apps Script.
- Import knih z fotografie obálky nebo ISBN pro knihovníky.
- WordPress plugin se shortcodem `[farni_knihovna]` a automatickou výškou iframu.

## Barevné varianty

Výchozí je `slonovina`. Další palety: `sakura`, `matcha`, `indigo`, `terakota` a `les`.

Barvu vyberete v [`dist/config.js`](dist/config.js):

```js
theme: 'sakura',
```

Palety jsou v [`dist/themes.css`](dist/themes.css). Inspiraci jsem vzal z tradičních japonských barevných kombinací a slovníků barev, konkrétní odstíny jsou vlastní. Barvy se dají snadno upravit nebo přidat další varianta stejnou strukturou proměnných.

## Co potřebujete

- **Vlastní Cloudflare účet** pro svůj Worker. Nestačí účet toho, kdo šablonu spravuje.
- Google účet pro katalogovou tabulku, tabulku výpůjček a formulář.
- Node.js 22 nebo novější pro ruční nasazení. Nebo GitHub účet a Cloudflare API token pro nasazení přes GitHub Action.
- Volitelně WordPress web, kam se vloží katalog.

Cloudflare Workers mají bezplatnou úroveň. Její limity se mohou měnit, aktuální podmínky jsou na cloudflare.com.

## Rychlé nasazení

1. Klikněte **Use this template** a vytvořte si vlastní repozitář.
2. Upravte [`dist/config.js`](dist/config.js): název, místo, otevírací dobu, ID katalogové tabulky a odkazy.
3. Nahraďte ukázkový `dist/catalog.json` vlastním importem.
4. V `wrangler.jsonc` změňte `name` na jedinečné jméno, například `knihovna-moje-farnost`.
5. Nasaďte: `npm install` a `npm run deploy`.
6. Volitelně nastavte GitHub Action. V repozitáři přidejte secrety `CLOUDFLARE_API_TOKEN` a `CLOUDFLARE_ACCOUNT_ID`.

Pro ruční nasazení stačí Cloudflare účet a Node.js 22 nebo novější.

## Google tabulky

### Katalog

Veřejná tabulka s knihami. Formát:

- řádek 1: poznámka,
- řádek 2: hlavičky,
- data od řádku 3 ve sloupcích B:K (autor, název, ...).

Přesné sloupce viz [`pujcovani/README.md`](pujcovani/README.md) a importní skripty. ID tabulky vložte do `config.katalogSheetId` a spusťte:

```sh
node scripts/import-sheet.mjs
```

Skript zapíše `dist/catalog.json`. Po změně katalogu znovu spusťte `npm run deploy`.

### Stavy výpůjček

Tabulka, kterou plní formulář výpůjček. Veřejně se čte jen export s číslem knihy a stavem. Adresu CSV exportu vložte do `config.stavSheetUrl`. Pokud je prázdná, katalog funguje bez odznaků dostupnosti.

### Výpůjčky

Tabulka se jmény a telefony čtenářů. Odkaz patří jen knihovníkům do `config.spravaVypujcekUrl`. Přístup řídí oprávnění v Google tabulce, ne odkaz.

## Výpůjčky a vrácení

Google formulář pro zápis výpůjčky nastavte v `config.pujcovna`. Entry ID získáte v Google formuláři přes **Získat předvyplněný odkaz**.

Volitelné samoobslužné vrácení je Apps Script web app z `pujcovani/vraceni.gs`. Jeho adresu vložte do `config.pujcovna.returnUrl`. Upomínky řeší `pujcovani/upominky.gs`. Podrobný postup je v [`pujcovani/README.md`](pujcovani/README.md).

## Vložení do jiného CMS

Plugin není nutný. Katalog jde vložit jako iframe do WordPressu, Joomly, Drupalu, Ghostu, Webflow, Shopify nebo vlastního webu. Návod a skript pro automatickou výšku jsou v [`docs/embed.md`](docs/embed.md) a [`dist/embed-widget.js`](dist/embed-widget.js).

## WordPress

Plugin je v `wordpress/moje-knihovna`. Nahrajte stejnojmennou složku do `wp-content/plugins`, aktivujte plugin a v **Nastavení → Farní knihovna** zadejte adresu svého Workeru. Na stránku vložte shortcode:

```
[farni_knihovna]
```

Výšku lze nastavit: `[farni_knihovna vyska="1000"]`.

## Přihlášení knihovníků

Stránka **Přidat knihy** je chráněná heslem. Heslo uložte jako secret Workeru:

```sh
npx wrangler secret put INTAKE_PASSWORD
```

Volitelně lze přidat Cloudflare Turnstile (`TURNSTILE_SITE_KEY` a `TURNSTILE_SECRET`) nebo Cloudflare Access. Bez hesla je stránka pro import otevřená, což je vhodné jen pro místní vývoj.

Volitelný vision model pro čtení obálek se nastavuje secrets `VISION_API_URL`, `VISION_MODEL`, `VISION_API_KEY` a `VISION_ACCESS_TOKEN`. Klíče nikdy nedávejte do Gitu.

## Vývoj

```sh
npm install
npm test
npm run dev
```

Místní náhled statických souborů: `python3 -m http.server --directory dist 8000`.

## Soukromí a licence

Neposílejte osobní údaje čtenářů do tohoto repozitáře ani do testů. Použijte syntetická data.

Kód je pod licencí **AGPL-3.0**. Kdo upravenou verzi nabízí ostatním po síti, musí zpřístupnit i její zdrojový kód. Farnost, která provozuje vlastní kopii pro sebe, nic zveřejňovat nemusí. Plné znění je v [LICENSE](LICENSE).

Konzultace a nasazení: [nemamweb.cz](https://nemamweb.cz). V případě žádosti o nasazení mě můžete kontaktovat na karel@nemamweb.cz nebo 731 604 133.
