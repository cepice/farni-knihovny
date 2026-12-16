// Univerzální vložení katalogu do jiného CMS nebo vlastního webu.
//
// <div data-farni-knihovna="https://knihovna.example.workers.dev" data-vyska="800"></div>
// <script src="https://knihovna.example.workers.dev/embed-widget.js" defer></script>
//
// Skript vytvoří iframe v režimu embed=1 a přizpůsobí jeho výšku obsahu.
// Zprávy o výšce přijímá jen z vlastního origin iframu.

(() => {
  const mounts = document.querySelectorAll('[data-farni-knihovna]');

  for (const mount of mounts) {
    const raw = (mount.dataset.farniKnihovna || '').trim();
    let url;
    try {
      url = new URL(raw);
    } catch {
      continue;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') continue;

    url.searchParams.set('embed', '1');

    const fallback = Math.max(400, Math.min(1600, Number(mount.dataset.vyska) || 800));
    const iframe = document.createElement('iframe');
    iframe.src = url.href;
    iframe.title = mount.dataset.title || 'Katalog knihovny';
    iframe.loading = 'lazy';
    iframe.referrerPolicy = 'no-referrer';
    iframe.style.cssText = 'width:100%;min-height:' + fallback + 'px;border:0;display:block';
    mount.replaceChildren(iframe);

    const origin = url.origin;

    addEventListener('message', event => {
      if (event.origin !== origin) return;
      if (event.source !== iframe.contentWindow) return;
      if (!event.data || event.data.type !== 'farni-knihovna:resize') return;
      const height = Math.ceil(Number(event.data.height));
      if (!Number.isFinite(height)) return;
      iframe.style.height = Math.max(200, Math.min(60000, height)) + 'px';
    });

    iframe.addEventListener('load', () => {
      iframe.contentWindow.postMessage({ type: 'farni-knihovna:resize-request' }, origin);
    });
  }
})();
