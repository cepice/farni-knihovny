import { normalizeIsbn } from './isbn.js';

const noise = /^(?:isbn|vydal|vydala|vydali|vydalo|nakladatel|nakladatelství|nakladatelství|vydavatel|vydavatelství|vydavatelství|edice|rok|copyright|©|all rights|www\.?|https?:\/\/|tisk|tištěno|v knize|v knihovně|doporučená|poznamka|obsah)\b/i;
const authorPrefix = /^(?:autor|autorka|autoři|od|napsal|napsala|napsali|by)\s*[:\-]?\s+(.+)$/i;
const publisherPrefix = /^(?:vydal|vydala|vydali|vydalo|nakladatel|nakladatelství|nakladatelství|vydavatel|vydavatelství|vydavatelství)\s*[:\-]?\s+(.+)$/i;
const romanNumeral = /^(?:I{1,3}|IV|V|VI{0,3}|IX|X|XI{0,3})$/i;
const letterPattern = /\p{L}/gu;
const symbolPattern = /[^\p{L}\p{N}\s]/gu;

const letters = value => (String(value).match(letterPattern) || []).length;
const words = value => String(value).split(/\s+/).filter(Boolean);

// OCR běžně zamění číslice za podobná písmena (O/0, l/1, S/5, B/8, Z/2).
// Opravujeme jen uvnitř řádků, které vypadají jako ISBN, a výsledek musí
// projít kontrolní číslicí, takže náhodné číslo se nepřijme.
const digitFixes = { O: '0', o: '0', Q: '0', D: '0', I: '1', l: '1', L: '1', i: '1', S: '5', s: '5', B: '8', Z: '2', z: '2', G: '6', q: '9', T: '7' };

function repairDigits(value) {
  return [...String(value)].map(character => digitFixes[character] ?? character).join('');
}

function isbnWindows(digits) {
  const found = [];
  for (let start = 0; start + 13 <= digits.length; start += 1) {
    const window13 = digits.slice(start, start + 13);
    if (window13.length === 13 && /^[0-9]{13}$/.test(window13)) found.push(window13);
  }
  for (let start = 0; start + 10 <= digits.length; start += 1) {
    const window = digits.slice(start, start + 10);
    if (/^[0-9]{9}[0-9X]$/.test(window)) found.push(window);
  }
  return found;
}

export function findIsbn(value) {
  const text = String(value || '');
  const direct = normalizeIsbn(text);
  if (direct) return direct;
  for (const line of text.split(/\r?\n/)) {
    const digits = (line.match(/\d/g) || []).length;
    const lettersOnly = (line.match(/\p{L}/gu) || []).length;
    const isbnish = /\bISBN\b/i.test(line) || (digits >= 10 && lettersOnly <= digits);
    if (!isbnish) continue;
    const repaired = repairDigits(line);
    for (const match of repaired.matchAll(/\d[\d\s-]{8,}\d/g)) {
      const compact = match[0].replace(/\D/g, '');
      for (const window of isbnWindows(compact)) {
        if (window.length === 13 && !/^97[89]/.test(window)) continue;
        // Desetimístné ISBN se bere jen s výslovným označením ISBN nebo s X,
        // jinak by náhodné telefonní číslo prošlo kontrolní číslicí.
        if (window.length === 10 && !/ISBN/i.test(line) && !window.includes('X')) continue;
        const isbn = normalizeIsbn(window);
        if (isbn) return isbn;
      }
    }
  }
  return '';
}

function cleanLine(value) {
  return String(value || '')
    .replace(/[|«»“”„‟]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—•·_,;:.=<>*"'`~^\\/\[\]{}()]+/u, '')
    .replace(/[\s\-–—•·_,;:.=<>*"'`~^\\/\[\]{}()]+$/u, '')
    .trim();
}

// OCR často nechá před názvem zbytek jednoho nebo dvou znaků („o KOSTELŮ“).
function stripLeadingJunk(value) {
  const parts = words(value);
  while (parts.length >= 2 && parts[0].length <= 2 && !romanNumeral.test(parts[0]) &&
    (parts.length > 2 || isAllCaps(parts[1]))) parts.shift();
  return parts.join(' ');
}

function isAllCaps(value) {
  const found = String(value).match(letterPattern) || [];
  if (found.length < 3) return false;
  const upper = found.filter(letter => letter === letter.toUpperCase() && letter !== letter.toLowerCase()).length;
  return upper / found.length >= 0.8;
}

function lineQuality(value) {
  const text = String(value || '');
  const count = letters(text);
  const visible = text.replace(/\s+/g, '').length;
  const parts = words(text);
  if (!count || !visible || !parts.length) return 0;
  const letterRatio = count / visible;
  const singleRatio = parts.filter(part => part.length === 1).length / parts.length;
  const longWords = parts.filter(part => letters(part) >= 3).length;
  return letterRatio * 0.5 + (1 - singleRatio) * 0.3 + (Math.min(longWords, 4) / 4) * 0.2;
}

function isPlausibleLine(value) {
  const text = String(value || '');
  const count = letters(text);
  const parts = words(text);
  if (count < 4 || !parts.length) return false;
  const visible = text.replace(/\s+/g, '').length;
  const symbols = (text.match(symbolPattern) || []).length;
  const singleRatio = parts.filter(part => part.length === 1).length / parts.length;
  return lineQuality(text) >= 0.62 && singleRatio <= 0.34 && symbols / visible <= 0.18;
}

function looksLikeNoise(value) {
  if (noise.test(value)) return true;
  return letters(value) < 3 || /^\d+$/.test(value);
}

// Slova, která se na titulní straně neobjevují, ale OCR jich na fotkách
// obrazovky a webu vytváří hodně („Ověření se nezdařilo“ apod.).
// Pozor: \b v JavaScriptu počítá jen ASCII písmena, takže „řešení“ by s ním
// nebylo rozpoznáno. Místo toho ověřujeme, že za slovem následuje ne-písmeno.
const junkWords = /^(?:ověření|nezdařilo|nepodařilo|podařilo|řešení|potíží|problém|soukromí|nápověda|přihlásit|odhlásit|nastavení|stránka|kontakt|vyhledávání|výsledky|robot|captcha|turnstile|web|stránek|zpět|katalogu)(?!\p{L})/iu;
const nameParticles = new Set(['z', 'v', 'o', 'u', 'i', 'a', 'de', 'van', 'von', 'der', 'den']);

// Název nesmí být náhodná směs krátkých slov a jednotlivých písmen, což OCR
// z horní police běžně vyrobí („NSA RÁ Ý okny ca A náledí“).
export function isPlausibleTitle(value) {
  const text = String(value || '');
  if (!isPlausibleLine(text)) return false;
  const parts = words(text);
  if (parts.length < 2 && letters(text) < 6) return false;
  if (parts.filter(part => letters(part) === 1).length > 1) return false;
  const short = parts.filter(part => letters(part) <= 2).length;
  if (parts.length >= 2 && short / parts.length > 0.34) return false;
  if (parts.some(part => junkWords.test(part))) return false;
  return true;
}

function titleScore(value, index) {
  const parts = words(value);
  const count = letters(value);
  let score = 24 - Math.min(index, 10) * 1.4 + Math.min(parts.length, 8) * 1.2 + Math.min(count, 50) / 12;
  if (/\p{Lu}/u.test(value[0] || '')) score += 2;
  // Název na obalu bývá často celý velkými písmeny a z více slov.
  if (isAllCaps(value) && parts.length >= 2) score += 3;
  // Jeden samostatný tvar je obvykle jméno autora, ne název.
  if (parts.length === 1 && count >= 4) score -= 4;
  if (value.length > 90) score -= 8;
  if (/\b(?:díl|svazek|část)\b/i.test(value)) score += 1;
  return score;
}

// „TomášHalík“ je na obalu běžné, bez mezery by ho test jména odmítl.
function splitCamelCase(value) {
  return String(value || '').replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').trim();
}

function looksLikePerson(value) {
  const text = splitCamelCase(value);
  if (text.length > 70 || /\d/.test(text) || looksLikeNoise(text)) return false;
  if (/\b(?:nakladatelství|nakladatelství|vydavatelství|vydavatelství|edice|díl|svazek)\b/i.test(text)) return false;
  const parts = words(text);
  if (parts.length < 2 || parts.length > 5) return false;
  const validPart = part => {
    const clean = part.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
    const count = letters(clean);
    if (!count) return false;
    // „GLOUDTARE“ není jméno, ale výkřik z OCR obrazovky.
    if (count >= 5 && isAllCaps(clean)) return false;
    const first = [...clean][0];
    if (junkWords.test(clean)) return false;
    return first === first.toUpperCase() || nameParticles.has(clean.toLowerCase());
  };
  return parts.every(validPart) && isPlausibleLine(text);
}

function mergeTitleLines(lines, title) {
  const start = lines.indexOf(title);
  if (start < 0) return title;
  let merged = title;
  // Název bývá na obálce rozdělený na víc řádků: „FARNÍ“ nad „KNIHOVNA“.
  for (let index = start - 1; index >= Math.max(0, start - 2); index -= 1) {
    const previous = stripLeadingJunk(lines[index]);
    if (!previous || merged.length + previous.length > 90) break;
    if (!isAllCaps(merged) || !isAllCaps(previous) || !isPlausibleLine(previous)) break;
    merged = previous + ' ' + merged;
  }
  for (let index = start + 1; index < Math.min(lines.length, start + 4); index += 1) {
    const next = stripLeadingJunk(lines[index]);
    if (!next || merged.length + next.length > 90) break;
    if (!isAllCaps(merged)) break;
    if (!isAllCaps(next) || !isPlausibleLine(next)) break;
    merged = merged + ' ' + next;
  }
  return merged;
}

export function extractBookFromText(value) {
  const raw = String(value || '');
  const lines = raw.split(/\r?\n/).map(cleanLine).map(stripLeadingJunk).filter(Boolean);
  const usable = lines.filter(line => !looksLikeNoise(line) && isPlausibleTitle(line));

  let title = '';
  let titleIndex = -1;
  let bestScore = -Infinity;
  for (let index = 0; index < Math.min(usable.length, 14); index += 1) {
    const score = titleScore(usable[index], index);
    if (score > bestScore) {
      bestScore = score;
      title = usable[index];
      titleIndex = index;
    }
  }
  if (titleIndex >= 0) title = mergeTitleLines(lines, title);

  const explicitLine = lines.find(line => /^(?:název|titul)\s*[:\-]\s*(.+)$/i.test(line));
  const explicitTitle = explicitLine ? explicitLine.replace(/^(?:název|titul)\s*[:\-]\s*/i, '').trim() : '';
  if (isPlausibleTitle(explicitTitle)) {
    title = explicitTitle;
    titleIndex = Math.max(0, usable.indexOf(title));
  }

  let author = '';
  for (const line of lines) {
    const match = line.match(authorPrefix);
    if (match?.[1]) {
      const candidate = splitCamelCase(match[1].trim());
      if (looksLikePerson(candidate)) {
        author = candidate;
        break;
      }
    }
  }
  if (!author && titleIndex >= 0) {
    const originalIndex = lines.indexOf(usable[titleIndex]);
    const candidates = [
      lines[originalIndex + 1],
      lines[originalIndex + 2],
      lines[originalIndex - 1],
    ].filter(Boolean);
    author = candidates.find(candidate =>
      !title.includes(candidate) &&
      looksLikePerson(candidate) &&
      !publisherPrefix.test(candidate)) || '';
    author = splitCamelCase(author);
  }

  let publisher = '';
  for (const line of lines) {
    const match = line.match(publisherPrefix);
    if (match?.[1]) {
      publisher = match[1]
        .replace(/^(?:nakladatelství|nakladatelství|vydavatelství|vydavatelství)\s+/i, '')
        .replace(/[,\s]+(?:1[5-9]\d{2}|20\d{2})$/,'')
        .trim();
      break;
    }
  }

  const year = raw.match(/\b(1[5-9]\d{2}|20\d{2})\b/)?.[0] || '';
  const isbn = findIsbn(raw);
  const ok = isPlausibleTitle(title) &&
    (words(title).length >= 2 || letters(title) >= 6);
  const query = ok ? [title, author].filter(Boolean).join(' ').trim().slice(0, 180) : '';
  return { title: ok ? title : '', author: ok ? author : '', publisher, year, isbn, ok, query, rawText: raw.slice(0, 2000) };
}

// Fotografie police s více knihami dá desítky řádků textu. Takovou fotku
// nelze rozumně přiřadit jedné knize, takže se nabídne ruční doplnění.
// Z několika pokusů OCR (různé úpravy obrazu) vybere ten nejpoužitelnější.
export function pickBestOcr(results) {
  const scored = (results || []).map((result, index) => {
    const assessed = assessOcr(result.text, { confidence: result.confidence });
    let score = Number(result.confidence) || 0;
    if (assessed.candidate.ok) score += 100;
    if (assessed.candidate.author) score += 25;
    if (assessed.readable) score += 50;
    return { ...result, index, assessed, score };
  });
  const best = scored.reduce((winner, item) => (!winner || item.score > winner.score ? item : winner), null);
  return { best, scored };
}

export function assessOcr(value, { confidence = null } = {}) {
  const text = String(value || '');
  const candidate = extractBookFromText(text);
  const lineCount = text.split(/\r?\n/)
    .map(line => letters(line))
    .filter(count => count >= 3).length;
  // Fotografie police dá desítky řádků. Nízká jistota OCR znamená, že se
  // text nemá brát jako hotový návrh, i když pár slov vypadá použitelně.
  const multiple = lineCount > 30 || (lineCount > 10 && confidence != null && confidence < 25);
  const trustworthy = confidence == null || confidence >= 30;
  return { candidate, lineCount, multiple, readable: candidate.ok && !multiple && trustworthy };
}
