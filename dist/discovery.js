export function plain(value = '') {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const topics = [
  ['modlitba', /\b(?:modlit\w*|otcenas\w*|ruzenec|ruzenc\w*|novena|noven\w*)\b/, ['13', '16']],
  ['kontemplace', /\b(?:kontemplac\w*|rozjiman\w*|meditac\w*|meditov\w*|tichem|ticho|tis\w* modlit\w*|lectio divina|duchovn\w* cvicen\w*|exercici\w*)\b/, ['14', '15']],
  ['duchovní život', /\b(?:duchovn\w* (?:cest\w*|zivot\w*|rust\w*)|spiritualit\w*|mystik\w*|mystic\w*|svatost\w*)\b/, ['12']],
  ['Bible', /\b(?:bibl\w*|pism\w* svat\w*|svat\w* pism\w*|evangeli\w*|(?:star\w*|nov\w*) zakon\w*|zalm\w*)\b/, ['1', '3', '4']],
  ['křesťanská víra', /\b(?:krestanstv\w*|krestansk\w*|katolick\w* vir\w*|katechism\w*|teologi\w*|nabozenstv\w*|vir\w*|pochybnost\w*)\b/, ['7']],
  ['liturgie', /\b(?:liturgi\w*|eucharisti\w*|ms\w* svat\w*|svat\w* ms\w*|bohosluzb\w*|svatost\w*|svatostin\w*|krt\w*|krest)\b/, ['11']],
  ['svatí', /\b(?:sv|svat(?:a|e|eho|emu|em|i|ou|y|ym|ymi|ych)|svetc\w*|svetic\w*|svatc\w*|blahoslaven\w*|mucedni\w*)\b/, ['18', '19']],
  ['životopisy', /\b(?:biografi\w*|autobiografi\w*|zivotopis\w*|pamet\w*|vzpomink\w*|svedectv\w*)\b/, ['22']],
  ['rodina', /\b(?:rodin\w*|manzel\w*|rodic\w*|vychov\w*|partner\w*|vztah\w*|svatb\w*)\b/, ['29', '30']],
  ['psychologie', /\b(?:psycholog\w*|pedagog\w*|uzkost\w*|depres\w*|stres\w*|emoce|emoc\w*|sebevedom\w*|terapi\w*)\b/, ['27']],
  ['zármutek', /\b(?:zarmut\w*|truchl\w*|pozustal\w*|umiran\w*|smrt\w*|ztrat\w* blizk\w*)\b/, []],
  ['zdraví', /\b(?:zdravi\w*|nemoc\w*|lekarsk\w*|pec\w* o nemocn\w*|umiran\w*|lecba|lecb\w*)\b/, ['37']],
  ['historie', /\b(?:histori\w*|dejin\w*|stredovek\w*|valk\w*|totalit\w*)\b/, ['35']],
  ['fantasy', /\b(?:fantasy|fantastik\w*|myt\w*|stredozem\w*|carodej\w*|narnie|hobit\w*|pan prstenu|silmarillion)\b/, [], /\b(?:tolkien|lewis c s)\b/],
];

const people = [
  [/\b(?:frantisk\w*(?: z)? assisi|assisk\w* frantisk\w*|frantisk\w* assisk\w*)\b/, /\b(?:frantisk\w*(?: z)? assisi|svatec z assisi|bratr frantisek|ako frantisek)\b/],
  [/\bfrantisk\w* salesk\w*\b/, /\bfrantisk\w* salesk\w*\b/],
  [/\b(?:matk\w* terez\w*|terez\w* z kalkat\w*)\b/, /\b(?:matk\w* terez\w*|terez\w* z kalkat\w*)\b/],
  [/\b(?:terez\w* z avil\w*|terez\w* od jezis\w*)\b/, /\b(?:terez\w* z avil\w*|terez\w* od jezis\w*)\b/],
  [/\b(?:terezick\w*|terez\w* z lisieux|terez\w* od ditete jezis\w*)\b/, /\b(?:terezick\w*|terez\w* z lisieux|terez\w* od ditete jezis\w*)\b/],
  [/\b(?:jan\w* nepomuck\w*|jan\w* z pomuku|nepomuk)\b/, /\b(?:jan\w* nepomuck\w*|jan\w* z pomuku)\b/],
  [/\b(?:vojtech\w*|adalbert\w*)\b/, /\b(?:svat\w* vojtech\w*|bosy biskup z libice|vojtech\w* z libice|adalbert\w*)\b/],
  [/\b(?:anez\w* cesk\w*|anez\w* premyslov\w*)\b/, /\banez\w* (?:cesk\w*|premyslov\w*)\b/],
  [/\b(?:don\w* bos[ck]\w*|jan\w* bos[ck]\w*)\b/, /\b(?:don\w* bos[ck]\w*|bosco jan|jan\w* bos[ck]\w*)\b/],
  [/\b(?:(?:pater|patr\w*|otec|otc\w*|ojciec) pio\w*|pio z pietrelcin\w*)\b/, /\b(?:pater pio|ojciec pio|pio z pietrelcin\w*)\b/],
  [/\b(?:jan\w* pavl\w* (?:ii|2)|jan pavel (?:ii|2)|wojtyl\w*)\b/, /\b(?:jan\w* pavl\w* (?:ii|2)|jan pavel (?:ii|2)|johannes paul ii|wojtyl\w*|cely tvuj|papez ktery zmenil svet)\b/],
];

const stopWords = new Set('a abych ale asi by byt co chtel chtela chci chtit cokoli dalsi do jak jako je jeste jsem jsme kniha knih knihy knihu knizka knizku ktery ktera mi na nad nejakou nejake nejaky neco ne nebo o od pro prosim podle po podobna podobne podobnou podobneho precetl precetla precist prave s si se sv svata svate svateho svatem svaty ted to tu u v ve z za ze cist cetl cetla doporuc doporucit doporucis poradis'.split(' '));
const recommendation = /(?:(?:^|\b)(?:podobn\w* (?:jako|k|ke)|(?:prave |ted )?(?:jsem )?(?:precetl\w*|docetl\w*|cetl\w*|docitam|ctu)(?: jsem)?|(?:se )?mi libil\w*)\s+)/g;

function words(text) {
  return text.split(' ').filter(word => word.length > 1 && !stopWords.has(word));
}

function matches(tokens, word) {
  return tokens.some(token => token === word ||
    (Math.min(token.length, word.length) >= 4 && (token.startsWith(word) || word.startsWith(token))) ||
    (Math.min(token.length, word.length) >= 6 && token.slice(0, -2) === word.slice(0, -2)));
}

function contains(text, phrase) {
  return phrase && (' ' + text + ' ').includes(' ' + phrase + ' ');
}

export function createDiscovery(books, categories, titleHeading) {
  const entries = books.map(book => {
    const title = plain(book.title);
    const short = plain(titleHeading(book.title));
    const author = plain(book.author || '');
    const text = [title, author].join(' ');
    return {
      book, title, short, author, text, titleWords: words(title), authorWords: words(author),
      categoryWords: words(plain(categories[book.shelf] || '')),
      topics: topics.filter(([, pattern, shelves, fictionAuthors]) =>
        pattern.test(title) || shelves.includes(book.shelf) ||
        (['31', '32'].includes(book.shelf) && fictionAuthors?.test(author))),
      people: people.filter(([, pattern]) => pattern.test(text)),
    };
  });
  const byId = new Map(entries.map(entry => [entry.book.id, entry]));

  function related(entry, eligible) {
    const results = [];
    for (const item of entries) {
      if (item.short === entry.short && item.author === entry.author) continue;
      if (!eligible(item.book)) continue;
      const shared = item.topics.filter(topic => entry.topics.includes(topic));
      const samePerson = item.people.some(person => entry.people.includes(person));
      const sameAuthor = item.author && item.author === entry.author;
      const titleMatches = entry.titleWords.filter(word => matches(item.titleWords, word)).length;
      const sameShelf = item.book.shelf === entry.book.shelf;
      const score = (sameAuthor ? 14 : 0) + (samePerson ? 12 : 0) + (sameShelf ? 3 : 0) +
        shared.length * 5 + titleMatches * 2;
      if (score >= 3) results.push({ item, score });
    }
    const close = results.filter(({ score }) => score >= 5);
    return rank(close.length ? close : results, true).slice(0, 24);
  }

  function resolveTitle(raw) {
    const normalized = plain(raw);
    const exact = entries.find(entry => entry.title === normalized || entry.short === normalized);
    if (exact) return exact;
    const candidates = entries.filter(entry => entry.short.length >= 5 && contains(normalized, entry.short))
      .sort((a, b) => b.short.length - a.short.length);
    const full = candidates[0];
    if (full && (full.short.includes(' ') || normalized.startsWith(full.short + ' '))) return full;
    if (normalized.length < 6) return undefined;
    const partial = entries.filter(entry => entry.short.startsWith(normalized + ' '));
    if (new Set(partial.map(entry => entry.short)).size === 1) return partial[0];
    return undefined;
  }

  return function search(raw, eligible, sourceBook) {
    const normalized = plain(raw);
    const commands = [...normalized.matchAll(recommendation)];
    const command = commands[0];
    const wanted = command && normalized.slice(command.index + command[0].length)
      .split(/\s+(?:a ted|a chci|a hledam|tak chci|chci|hledam|neco|co dal)\b/)[0].trim();
    const quoted = raw.match(/[„“"«]([^“”"»]+)[“”"»]/)?.[1];
    if (sourceBook || command) {
      const seed = sourceBook ? byId.get(sourceBook.id) : resolveTitle(quoted || wanted);
      if (seed) return { books: related(seed, eligible), seed: titleHeading(seed.book.title) };
      return { books: [], missing: quoted || wanted || raw };
    }

    const tokens = words(normalized);
    const numbers = tokens.filter(word => /^\d+$/.test(word));
    const selectedTopics = topics.filter(([, pattern]) => pattern.test(normalized));
    const selectedPeople = people.filter(([pattern]) => pattern.test(normalized));
    const saintTopic = selectedTopics.find(([label]) => label === 'svatí');
    const honorific = /\b(?:sv|svata|svate|svateho|svatemu|svatem|svatou|svaty)\b/;
    const hasOtherSubject = selectedTopics.some(([label]) => label !== 'svatí' && label !== 'životopisy');
    const saintName = honorific.test(normalized) && !hasOtherSubject
      ? words(normalized.replace(honorific, ' '))
      : [];
    const ranked = [];
    for (const item of entries) {
      if (!eligible(item.book)) continue;
      const { book } = item;
      if (numbers.some(word => !book.search.includes(word))) continue;
      const exact = normalized === item.short || normalized === item.title || normalized === item.author;
      const direct = tokens.length && tokens.every(word => book.search.includes(word));
      const shared = selectedTopics.filter(topic => item.topics.includes(topic)).length;
      const person = selectedPeople.some(known => item.people.includes(known));
      const namedSaint = item.topics.includes(saintTopic) &&
        saintName.every(word => matches(item.titleWords, word) || matches(item.authorWords, word));
      let score = exact ? 100 : 0;
      if (direct) score += 18;
      for (const word of tokens) {
        if (matches(item.titleWords, word)) score += 6;
        else if (matches(item.authorWords, word)) score += 4;
        else if (matches(item.categoryWords, word)) score += 2;
      }
      score += shared * 8 + (person ? 35 : 0);
      if (selectedPeople.length && !person && !exact) continue;
      if (saintName.length && !person && !namedSaint && !exact) continue;
      if (exact || direct || person || (shared && score >= 8) || score >= Math.max(4, tokens.length * 4)) {
        ranked.push({ item, score });
      }
    }
    return { books: rank(ranked) };
  };
}

function rank(results, unique = false) {
  const seen = new Set();
  return results.sort((a, b) => b.score - a.score).filter(({ item }) => {
    if (!unique) return true;
    const key = item.short + '|' + item.author;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(({ item }) => item.book);
}
