# Vložení do jiného CMS nebo webu

WordPress plugin není podmínkou. Katalog je webová stránka, takže jde vložit jako iframe kamkoli.

## Nejjednodušší varianta

Do stránky vložte HTML blok:

```html
<iframe
  src="https://knihovna.example.workers.dev/?embed=1"
  title="Katalog knihovny"
  loading="lazy"
  referrerpolicy="no-referrer"
  style="width:100%;min-height:800px;border:0"
></iframe>
```

Adresu nahraďte adresou svého Workeru. `?embed=1` zapne vložený režim.

## Automatická výška

Soubor [`dist/embed-widget.js`](../dist/embed-widget.js) vytvoří iframe sám a přizpůsobí výšku obsahu.

```html
<div
  data-farni-knihovna="https://knihovna.example.workers.dev"
  data-vyska="800"
  data-title="Katalog knihovny"
></div>
<script src="https://knihovna.example.workers.dev/embed-widget.js" defer></script>
```

Skript bere zprávy o výšce jen z iframu, který sám vytvořil, a jen z jeho origin.

## Kde to funguje

- WordPress: blok Vlastní HTML nebo shortcode pluginu.
- Joomla, Drupal, Ghost, Webflow, Shopify, Squarespace: blok vlastního HTML.
- Vlastní web: přímo do šablony nebo HTML pole v administraci.
- Statický web: do HTML souboru.

## Časté problémy

- CMS vymaže iframe nebo script: povolte neomezené HTML jen administrátorovi.
- Prázdný rám: zkontrolujte CSP. Web musí povolit doménu Workeru v `frame-src` a skript v `script-src`.
- Katalog se zobrazí, ale odkazy nefungují: použijte `?embed=1`.
- Výška nesedí: použijte `embed-widget.js`, nebo nastavte `min-height` v iframe.

Bez iframu jde katalog hostovat i samostatně, ale stavy výpůjček a import knih potřebují Worker.

## Úprava

Soubor `dist/embed-widget.js` je ve veřejném adresáři, takže ho Worker rovnou servíruje na `/embed-widget.js`.
