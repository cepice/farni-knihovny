import { plain } from './discovery.js';

// Put the more specific departments before the broader ones they overlap.
const titleRules = [
  ['2', /\b(?:bibl\w* pro deti|detsk\w* bibl\w*|children s bible)\b/],
  ['4', /\b(?:biblick\w* komentar\w*|komentar\w* k (?:bibli|evangeli\w*|pismu)|vyklad\w* (?:biblick\w*|evangeli\w*))\b/],
  ['3', /\b(?:uvod do bible|o bibli|jak cist bibli|biblick\w* (?:stud\w*|pribeh\w*))\b/],
  ['1', /^(?:bible|pismo svate|svate pismo|stary zakon|novy zakon|parabible)\b/],
  ['5', /\b(?:cirkevn\w* otcov\w*|patristik\w*)\b/],
  ['6', /\b(?:encyklik\w*|konciln\w* dokument\w*|apostolsk\w* exhortac\w*)\b/],
  ['14', /\blectio divina\b/],
  ['15', /\b(?:rozjiman\w*|duchovn\w* cvicen\w*|exercici\w*|kontemplac\w*)\b/],
  ['13', /\b(?:o modlitb\w*|jak se modlit|skol\w* modlitb\w*)\b/],
  ['16', /\b(?:modlitb\w*|ruzenec|ruzenc\w*|noven\w*)\b/],
  ['11', /\b(?:liturgi\w*|eucharisti\w*|mse svata|bohosluzb\w*|svatostin\w*)\b/],
  ['10', /\b(?:pann\w* mari\w*|matk\w* bozi|mariansk\w*)\b/],
  ['18', /\b(?:svat\w* (?:anez\w* cesk\w*|vojtech\w*|vacl\w*|ludmil\w*)|jan\w* nepomuck\w*|cyril\w* a metodej\w*)\b/],
  ['19', /\b(?:svat\w* frantisk\w*|frantisk\w* z assisi|matk\w* terez\w*|pater pio|svetc\w*|svetic\w*|svatych|blahoslaven\w*)\b/],
  ['9', /\b(?:jezis\w*|christolog\w*)\b/],
  ['17', /\b(?:zasvecen\w* zivot\w*|klastern\w* zivot\w*|reholn\w* zivot\w*)\b/],
  ['20', /\b(?:pastorac\w*|pastoracn\w*|pastorali\w*)\b/],
  ['8', /\b(?:etik\w*|moraln\w* teologi\w*|krestansk\w* zivot\w*)\b/],
  ['7', /\b(?:krestanstv\w*|krestansk\w* vir\w*|katechism\w*|teologi\w*)\b/],
  ['12', /\b(?:duchovn\w* zivot\w*|spiritualit\w*|mystik\w*|duchovn\w* rust\w*)\b/],
  ['25', /\b(?:vir\w*|boh\w*|panu bohu) pro deti\b/],
  ['31', /\b(?:pohadk\w*|detsk\w* pribeh\w*)\b/],
  ['32', /\b(?:roman|novela|fantasy|detektivka)\b/],
  ['22', /\b(?:zivotopis\w*|biografi\w*|autobiografi\w*|pamet\w*|vzpomink\w*)\b/],
  ['23', /\b(?:rozhovor\w*|interview)\b/],
  ['24', /\b(?:aforism\w*|anekdot\w*|humor\w*)\b/],
  ['26', /\b(?:esej\w*|fejeton\w*|uvah\w*)\b/],
  ['28', /\b(?:spolecensk\w* hr\w*|volnocas\w*|hr\w* a hratky)\b/],
  ['29', /\b(?:sexualit\w*|partnersk\w* vztah\w*)\b/],
  ['30', /\b(?:rodin\w*|manzel\w*|rodicovstv\w*)\b/],
  ['27', /\b(?:psycholog\w*|pedagog\w*|psychoterapi\w*|vychov\w*)\b/],
  ['33', /\b(?:svat\w* zem\w*|pout\w* do jeruzalem\w*)\b/],
  ['34', /\b(?:obrazov\w* publikac\w*|fotografick\w* album)\b/],
  ['35', /\b(?:dejin\w*|stredovek\w*|svetov\w* valk\w*)\b/],
  ['36', /\b(?:kultur\w*|umeni|architektur\w*)\b/],
  ['37', /\b(?:zdravi\w*|nemoc\w*|lekarsk\w*|lecba|lecb\w*)\b/],
];

export function suggestIntakeShelf(categories, { title, author }, catalogMatch) {
  const existing = catalogMatch?.shelf;
  if (existing && Object.hasOwn(categories, existing)) return String(existing);
  if (Object.hasOwn(categories, '21') && /\b(?:halik tomas|tomas halik|halik t)\b/.test(plain(author || ''))) return '21';
  const normalized = plain(title || '');
  return titleRules.find(([id, pattern]) => Object.hasOwn(categories, id) && pattern.test(normalized))?.[0] || '';
}
