import assert from 'node:assert/strict';
import { averageLuminance, invert, otsuThreshold, sharpen, stretchContrast, toGrayscale } from '../dist/ocr-image.js';

function image(values) {
  const data = new Uint8ClampedArray(values.length * 4);
  values.forEach(([r, g, b], index) => {
    data[index * 4] = r;
    data[index * 4 + 1] = g;
    data[index * 4 + 2] = b;
    data[index * 4 + 3] = 255;
  });
  return { data, width: values.length, height: 1 };
}

const red = toGrayscale(image([[255, 0, 0]]));
assert.equal(red.data[0], 76);
assert.equal(red.data[1], 76);
assert.equal(red.data[2], 76);
assert.equal(red.data[3], 255);

const dark = image([[20, 20, 20], [30, 30, 30]]);
assert.equal(averageLuminance(dark), 25);
assert.equal(averageLuminance(invert(dark)), 230);

// Slabý kontrast se roztáhne na plný rozsah.
const flat = image([[100, 100, 100], [120, 120, 120], [140, 140, 140]]);
const stretched = stretchContrast(flat, 0, 1);
assert.equal(Math.min(...[0, 4, 8].map(index => stretched.data[index])), 0);
assert.equal(Math.max(...[0, 4, 8].map(index => stretched.data[index])), 255);

// Otsu najde mez mezi dvěma hromadami.
const bimodal = image([
  ...Array.from({ length: 10 }, () => [30, 30, 30]),
  ...Array.from({ length: 10 }, () => [220, 220, 220]),
]);
const threshold = otsuThreshold(bimodal);
assert.ok(threshold >= 30 && threshold < 220);

// Doostření zvýší rozdíl na okraji a plochu nechá být.
const edge = image([[100], [100], [100], [200], [200], [200]].map(([value]) => [value, value, value]));
const sharpened = sharpen(edge);
assert.ok(sharpened.data[2 * 4] < 100);
const plain = image([[120], [120], [120]].map(([value]) => [value, value, value]));
assert.equal(sharpen(plain).data[4], 120);

console.log('OCR obraz: všechny testy prošly.');
