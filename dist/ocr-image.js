// Pomocné operace nad pixely před OCR. Vstup i výstup je objekt jako ImageData:
// { data: Uint8ClampedArray RGBA, width, height }. Bez canvasu, aby se dalo testovat v Node.

function pixels(image) {
  const { data } = image;
  const out = new Uint8ClampedArray(data.length);
  for (let index = 0; index < data.length; index += 4) {
    const value = Math.round(data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114);
    out[index] = value;
    out[index + 1] = value;
    out[index + 2] = value;
    out[index + 3] = data[index + 3] ?? 255;
  }
  return { data: out, width: image.width, height: image.height };
}

export function toGrayscale(image) {
  return pixels(image);
}

function histogram(image) {
  const counts = new Uint32Array(256);
  for (let index = 0; index < image.data.length; index += 4) counts[image.data[index]] += 1;
  return counts;
}

export function averageLuminance(image) {
  const counts = histogram(image);
  let sum = 0;
  let total = 0;
  for (let value = 0; value < 256; value += 1) {
    sum += value * counts[value];
    total += counts[value];
  }
  return total ? sum / total : 0;
}

// Roztáhne jas do plného rozsahu 0–255 a vyřízne prvních a posledních několik
// procent pixelů. Tím zmizí šedý papír i tmavé stíny okolo knihy.
export function stretchContrast(image, low = 0.02, high = 0.98) {
  const counts = histogram(image);
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (!total) return image;
  const lowTarget = total * low;
  const highTarget = total * (1 - high);
  let seen = 0;
  let min = 0;
  let max = 255;
  for (let value = 0; value < 256; value += 1) {
    if (!counts[value]) continue;
    min = value;
    seen += counts[value];
    if (seen > lowTarget) break;
  }
  seen = 0;
  for (let value = 255; value >= 0; value -= 1) {
    if (!counts[value]) continue;
    max = value;
    seen += counts[value];
    if (seen > highTarget) break;
  }
  if (max - min < 16) return image;
  const scale = 255 / (max - min);
  const out = new Uint8ClampedArray(image.data.length);
  for (let index = 0; index < image.data.length; index += 4) {
    const value = Math.max(0, Math.min(255, Math.round((image.data[index] - min) * scale)));
    out[index] = value;
    out[index + 1] = value;
    out[index + 2] = value;
    out[index + 3] = image.data[index + 3] ?? 255;
  }
  return { data: out, width: image.width, height: image.height };
}

export function invert(image) {
  const out = new Uint8ClampedArray(image.data.length);
  for (let index = 0; index < image.data.length; index += 4) {
    out[index] = 255 - image.data[index];
    out[index + 1] = 255 - image.data[index + 1];
    out[index + 2] = 255 - image.data[index + 2];
    out[index + 3] = image.data[index + 3] ?? 255;
  }
  return { data: out, width: image.width, height: image.height };
}

// Jemné doostření (konvoluce 3×3) pomáhá u rozmazaného písma z mobilu.
export function sharpen(image) {
  const { data, width, height } = image;
  const out = new Uint8ClampedArray(data.length);
  const kernel = [0, -1, 0, -1, 5, -1, 0, -1, 0];
  const at = (x, y) => {
    const clampedX = Math.max(0, Math.min(width - 1, x));
    const clampedY = Math.max(0, Math.min(height - 1, y));
    return data[(clampedY * width + clampedX) * 4];
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let value = 0;
      let k = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          value += at(x + dx, y + dy) * kernel[k];
          k += 1;
        }
      }
      const index = (y * width + x) * 4;
      const clamped = Math.max(0, Math.min(255, value));
      out[index] = clamped;
      out[index + 1] = clamped;
      out[index + 2] = clamped;
      out[index + 3] = data[index + 3] ?? 255;
    }
  }
  return { data: out, width, height };
}

// Otsuho prahování: oddělí text od podkladu, když je kontrast jinak slabý.
export function otsuThreshold(image) {
  const counts = histogram(image);
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (!total) return 128;
  let sum = 0;
  for (let value = 0; value < 256; value += 1) sum += value * counts[value];
  let sumBackground = 0;
  let weightBackground = 0;
  let best = 0;
  let threshold = 128;
  for (let value = 0; value < 256; value += 1) {
    weightBackground += counts[value];
    if (!weightBackground) continue;
    const weightForeground = total - weightBackground;
    if (!weightForeground) break;
    sumBackground += value * counts[value];
    const meanBackground = sumBackground / weightBackground;
    const meanForeground = (sum - sumBackground) / weightForeground;
    const variance = weightBackground * weightForeground * (meanBackground - meanForeground) ** 2;
    if (variance > best) { best = variance; threshold = value; }
  }
  return threshold;
}
