import { copyFile, mkdir } from 'node:fs/promises';

const target = new URL('../dist/vendor/', import.meta.url);
await mkdir(target, { recursive: true });
await Promise.all([
  copyFile(new URL('../node_modules/@zxing/browser/umd/zxing-browser.min.js', import.meta.url), new URL('zxing-browser.min.js', target)),
  copyFile(new URL('../node_modules/@zxing/browser/LICENSE', import.meta.url), new URL('zxing-browser.LICENSE', target)),
  copyFile(new URL('../node_modules/@zxing/library/LICENSE', import.meta.url), new URL('zxing-library.LICENSE', target)),
  copyFile(new URL('../node_modules/tesseract.js/dist/tesseract.min.js', import.meta.url), new URL('tesseract.min.js', target)),
  copyFile(new URL('../node_modules/tesseract.js/dist/worker.min.js', import.meta.url), new URL('tesseract-worker.min.js', target)),
  copyFile(new URL('../node_modules/tesseract.js/dist/tesseract.min.js.LICENSE.txt', import.meta.url), new URL('tesseract.LICENSE.txt', target)),
]);
console.log('Nástroje pro rozpoznání knih zkopírovány do dist/vendor.');
