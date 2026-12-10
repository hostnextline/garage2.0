// What reaches Meta (contract §7.0, §12): every string of every tool result (`model` part, walked deep, `activity.data`
// included) and every conversation body is scrubbed here first. A customer's or a team member's number, e-mail, street
// address, postal code, position, link and secret token NEVER leave; « 5W-30 », « P0420 », a 17-character VIN, years,
// prices, names, cities, the 3-character postal area and the ids the model needs to call a tool stay.
// Corpus: tests/fixtures/scrub-qc.json (real texts the app sends, Québec forms), read by src/features/muse/muse-server.test.ts.
// Owner: E1. No import: the app's unit tests read this file.

/** keys dropped at ANY depth of a `model` part whatever their value (§7.0 second guard; no result uses these names for
    anything else): a stock item's unit of measure must be sent under another name (`measure`) */
export const DENY_KEYS: ReadonlySet<string> = new Set([
  'address', 'unit', 'postal_code', 'lat', 'lng', 'web_contact', 'phone', 'phone_digits', 'email', 'to_addr', 'route',
  'dest_lat', 'dest_lng', 'home', 'return_phone',
  // stricter than §7.0 (decision): a quote's contact number, a trip's secret and its place's words, a card payment's
  // session, GoHighLevel's message id, the pictures of a receipt, a signature or an answer
  'contact_phone', 'token_hash', 'dest_label', 'stripe_session', 'provider_ref', 'receipt_id', 'waiver_attachment',
  'estimate_attachment', 'answer_attachment'
]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// a word of a street's name after its type: letters (accents too), digits, ' . - ; a stop word ends the name (« 1234 rue
// des Érables jeudi matin » keeps « jeudi matin »)
const STOP = String.raw`(?:et|à|a|au|pour|svp|merci|demain|aujourd'hui|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|matin|soir|je|j'|on|nous|vous|il|elle|and|for|on|at|please|monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|today)(?![\wÀ-ÿ'’])`;
const NAME_WORD = String.raw`[ \t]+(?!${STOP})[A-Za-zÀ-ÿ0-9'’.-]+`;
// « Est », « O. », « N. »… (« 1401 Legendre O. »); a lone letter needs its period
const DIRECTIONS = String.raw`(?:Est|Ouest|Nord|Sud|East|West|North|South)(?![\wÀ-ÿ])|[EONSW]\.`;
const DIRECTION = String.raw`(?:[ \t]+(?:${DIRECTIONS}))?`;
// French order: number + type + name (« 4500, boul. Saint-Laurent », « 3 ch. de la Côte-Sainte-Catherine »); « ch » alone
// is horsepower (« 400 ch »), so the short form needs its period
const FR_TYPE = String.raw`(?:rue|boulevard|boul\.?|blvd\.?|bd\.?|avenue|av\.|ave\.?|chemin|ch\.|rang|mont[ée]e|croissant|terrasse|impasse|all[ée]e|c[ôo]te|route|rte\.?|autoroute|promenade|carr[ée]|square|sentier)`;
const UNIT_FIRST = String.raw`(?:#?\d{1,5}[A-Za-z]?[ \t]?[-–][ \t]?)?`;
const CIVIC = String.raw`(?<![\w#-])${UNIT_FIRST}\d{1,6}[A-Za-z]?,?`;
// « au 99 de la rue Fleury »: « de la » / « du » / « de » between the number and the type
const FR_ADDRESS = new RegExp(String.raw`${CIVIC}[ \t]+(?:(?:de[ \t]+la|de[ \t]+l['’]|du|de|des)[ \t]+)?${FR_TYPE}(?![\wÀ-ÿ])(?:${NAME_WORD}){0,4}${DIRECTION}`, 'gi');
// « place » is also « one spot » (« il reste 1 place jeudi »): a square only with its name (« 7 place Ville-Marie »,
// « 2 place d’Youville »)
const PLACE_ADDRESS = new RegExp(String.raw`${CIVIC}[ \t]+(?:place|pl\.)[ \t]+(?:d['’]|du[ \t]+|de[ \t]+|des[ \t]+)?[A-ZÀ-Ý][A-Za-zÀ-ÿ0-9'’.-]*(?:${NAME_WORD}){0,3}`, 'g');
// English order: number + 1–3 names + type (« 1401 Main Street », « 55 Elm St. »)
const EN_ADDRESS = new RegExp(String.raw`${CIVIC}(?:[ \t]+[A-ZÀ-Ý][\wÀ-ÿ'’-]*){1,3}[ \t]+(?:Street|St\.?|Road|Rd\.?|Avenue|Ave\.?|Boulevard|Blvd\.?|Drive|Dr\.?|Lane|Ln\.?|Court|Ct\.?|Crescent|Way|Place|Pl\.?)(?![\wÀ-ÿ])${DIRECTION}`, 'g');
// Montréal's spoken forms with no type: « 1234 Sherbrooke Est », « 4500 St-Laurent »
const SAINT_ADDRESS = new RegExp(String.raw`${CIVIC}[ \t]+(?:Saint|Sainte|St|Ste)-[A-Za-zÀ-ÿ'’-]+${DIRECTION}`, 'gi');
const DIR_ADDRESS = new RegExp(String.raw`${CIVIC}[ \t]+[A-ZÀ-Ý][\wÀ-ÿ'’-]+[ \t]+(?:${DIRECTIONS})`, 'g');
// an apartment alone (« app 3 », « apt. 12B ») and a unit-civic alone (« #3-1401 »)
const UNIT = /(?<![\wÀ-ÿ])(?:appartement|appt|app|apt|unité|unite|unit|logement|suite)\.?[ \t]*#?[ \t]*\d{1,5}[A-Za-z]?(?![\wÀ-ÿ])/gi;
const UNIT_CIVIC = /#\d{1,5}[ \t]?[-–][ \t]?\d{1,6}(?![\w])/g;

// Montréal's usual way, with no street type at all (« 4500 Papineau », « 3455 Masson, Montréal », « 1401 Legendre O. »):
// a civic number of 2–6 digits, then 1–3 capitalised words. After « au / chez / at » the name may be in lower case
// (« au 4500 papineau »). Not an address (decided in `bare()`): a year (« 2012 Honda Civic »), a number after a
// capitalised word (« Ram 1500 Laramie ») or after « facture », « code », « 14 h »…, a month, a day or a measure after it
// (« 17 Décembre », « 12 Volts », « 10 AM »)
const BARE = new RegExp(String.raw`(?<![\wÀ-ÿ#$.,/\-–])(\d{2,6})((?:[ \t]+[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’\-]*){1,3})((?:[ \t]+(?:${DIRECTIONS}))?)`, 'g');
/** words after a number that are never a street's name (any case); a unit ends the name (« app 3 » is the UNIT rule's) */
const NOT_STREET = new Set((
  'janvier février fevrier mars avril mai juin juillet août aout septembre octobre novembre décembre decembre janv févr ' +
  'fevr avr juil sept oct nov déc dec january february march april may june july august september october november ' +
  'december jan feb mar apr jun jul aug sep lundi mardi mercredi jeudi vendredi samedi dimanche monday tuesday wednesday ' +
  'thursday friday saturday sunday km kms kilomètres kilometres kilometers miles h hr hrs heure heures hour hours min mins ' +
  'minute minutes seconde secondes seconds jour jours day days semaine semaines week weeks mois month months an ans année ' +
  'années year years fois times litre litres liter liters volt volts amp amps ampères watts dollars dollar bucks piasses ' +
  'cents places place personnes clients pneus tires roues wheels pieds feet pouces inches lb lbs livres kg psi ch hp am ' +
  'pm noon midi minuit midnight app appt apt appartement suite unité unite unit logement'
).split(' '));
/** small words that never start a street's name in lower case (« jusqu'au 15 de chaque mois ») */
const SMALL = new Set('de du des la le les l et ou à a au aux pour par sur avec dans en ce cette ces chaque autres the and or for to in on of with each every other'.split(' '));
/** what may come right before a civic number written in capitals (« Adresse 4500 Papineau », « Au 4500 Papineau ») */
const LEADS = new Set(['adresse', 'address', 'au', 'chez', 'at', 'domicile', 'travail', 'bureau', 'maison', 'home']);
function bare(whole: string, num: string, names: string, dir: string, at: number, s: string): string {
  const before = s.slice(Math.max(0, at - 40), at);
  const prep = /(?:^|[^\wÀ-ÿ])(?:au|chez|at)[ \t]+$/i.test(before);
  if (!prep) {
    if (/^(?:19|20)\d\d$/.test(num)) return whole;
    const lead = /(?:^|[^\wÀ-ÿ'’-])([A-ZÀ-Ý][\wÀ-ÿ'’-]*)[ \t]+$/.exec(before);
    if (lead && !LEADS.has(lead[1].toLowerCase())) return whole;
    if (/(?:facture|invoice|rendez-vous|rdv|job|camion|truck|code|poste|ext|n°|no\.?|numéro|number|\d[ \t]*h)[ \t]*$/i.test(before)) return whole;
  }
  const parts = names.match(/[ \t]+[^ \t]+/g) ?? [];
  let kept = 0;
  for (const part of parts) {
    const w = part.trim();
    const ok = !NOT_STREET.has(w.toLowerCase()) && (prep
      ? (kept > 0 || (w.length >= 3 && !SMALL.has(w.toLowerCase())))
      : /^[A-ZÀ-Ý][a-zà-ÿ'’]/.test(w));
    if (!ok) break;
    kept++;
  }
  if (!kept) return whole;
  return kept === parts.length ? '[adresse]' : `[adresse]${parts.slice(kept).join('')}${dir}`;
}

/** the patterns, in their order: a link before anything inside it, a phone before a coordinate reads « 555.1234 », a
    position before its decimals read as digits, an address before its civic number */
const RULES: ReadonlyArray<readonly [RegExp, string | typeof bare]> = [
  [/\b(?:https?:\/\/|www\.)\S+/gi, '[lien]'],
  [/\S*(?:client\.html|#(?:t|suivi|invite)=)\S*/gi, '[lien]'],
  // a JWT (its middle part may be short)
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[lien]'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[courriel]'],
  // « 514 555-1234 », « (514) 555-1234 », « 514.555.1234 poste 22 », « +1 438 555 1234 », « 1-514-555-1234 », « 5145551234 »,
  // any dash (« 514–555–1234 », copied from a web page), the last four in pairs (« 514 555 12 34 »)
  [/(?<![\w+])(?:\+?1[ \t.\-–—‒]?)?(?:\(\d{3}\)|\d{3})[ \t.\-–—‒]?\d{3}[ \t.\-–—‒]?(?:\d{4}|\d{2}[ \t.\-–—‒]\d{2})(?:[ \t]*(?:poste|post\.|ext\.?|x|#)[ \t]*\d{1,6})?(?!\w)/gi, '[téléphone]'],
  // a coordinate; a time's seconds (« 14:02:33.1234 ») stay
  [/(?<![\d:])-?\d{2,3}\.\d{4,}/g, '[position]'],
  [/(?<![A-Za-z0-9])[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ \t-]?\d[ABCEGHJ-NPRSTV-Z]\d(?![A-Za-z0-9])/gi, '[code postal]'],
  [FR_ADDRESS, '[adresse]'],
  [PLACE_ADDRESS, '[adresse]'],
  [EN_ADDRESS, '[adresse]'],
  [SAINT_ADDRESS, '[adresse]'],
  [DIR_ADDRESS, '[adresse]'],
  [UNIT_CIVIC, '[adresse]'],
  [BARE, bare],
  [UNIT, '[adresse]'],
  // a local number « 555-1234 », and any long run of digits (7 and more), once positions and addresses are gone
  [/(?<![\w.,])\d{3}[ \t.\-–—‒]\d{4}(?!\w)/g, '[téléphone]'],
  [/(?<!\w)\d{7,}(?!\w)/g, '[téléphone]']
];

/** a run of 20+ `[A-Za-z0-9_-]` is a link's token or a secret (base64, hex, a JWT's parts) when it holds a digit, an
    underscore or a lower case letter right before an upper case one; a long hyphenated name stays (« Saint-Jean-sur-
    Richelieu »), and so does a uuid (the ids the model passes back to the tools: reading one needs the person's rights) */
const TOKEN = /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])/g;
function token(run: string): string {
  if (UUID.test(run)) return run;
  return /\d|_|[a-z][A-Z]/.test(run) ? '[lien]' : run;
}

/** a uuid standing alone (not glued to a longer run): the ids the model passes back to the tools */
const UUID_IN = /(?<![A-Za-z0-9_-])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![A-Za-z0-9_-])/gi;
/** a uuid's stand-in while the rules run: private-use characters no rule reads as a digit, a letter or a space (a link's
    `\S*` still swallows it, so a uuid inside a link goes with the link) */
const KEPT = /([-])/g;

/** a string with every number, e-mail, street address, postal code, position, link and token replaced by its word; the
    uuids are set aside first (« 94889266-adaa-… » would read as a phone number) and put back after */
export function scrubText(s: string): string {
  const ids: string[] = [];
  let out = s.replace(UUID_IN, (id) => (ids.length < 0x17ff ? `${String.fromCharCode(0xe100 + ids.push(id) - 1)}` : id));
  for (const [re, word] of RULES) out = typeof word === 'string' ? out.replace(re, word) : out.replace(re, word);
  out = out.replace(TOKEN, token);
  return ids.length ? out.replace(KEPT, (_m, c: string) => ids[c.charCodeAt(0) - 0xe100]) : out;
}

/** one line of at most `max` characters (a quote on a card, a conversation's message): scrubbed, spaces folded, clipped
    with « … » */
export function scrubLine(s: string, max = 140): string {
  const one = scrubText(s).replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one;
}

/** a picture or a document that came with a text (GoHighLevel's `files`): its word, never its address */
export function fileWord(name: string): '[photo]' | '[document]' {
  return /\.(?:jpe?g|png|gif|heic|heif|webp|bmp)(?:[?#]|$)/i.test(name) ? '[photo]' : '[document]';
}

/** a number that reads as a Québec latitude or longitude (4 decimals and more, 40 to 80 in absolute value): the guard of
    a position that a tool would put under a name the deny list does not know */
function looksLikePosition(n: number): boolean {
  const a = Math.abs(n);
  if (!Number.isFinite(n) || a < 40 || a > 80) return false;
  const dec = String(n).split('.')[1] || '';
  return dec.length >= 4;
}

/** a tool result as Meta reads it, at most `max` characters of JSON (§5.3.5: 12 000): too long, its longest lists are
    shortened (the first rows kept) and it says `"truncated": true` with `next` (ask something narrower); a result that
    still does not fit keeps only its words, clipped. Always valid JSON */
export function clipJson(v: unknown, max = 12_000): string {
  const whole = JSON.stringify(v ?? null);
  if (whole.length <= max) return whole;
  const next = 'Résultat coupé : demande une période, une recherche ou un client plus précis.';
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const o: Record<string, unknown> = { ...(v as Record<string, unknown>), truncated: true, next };
    for (let guard = 0; guard < 40; guard++) {
      const s = JSON.stringify(o);
      if (s.length <= max) return s;
      const lists = Object.entries(o).filter(([, x]) => Array.isArray(x) && x.length > 0) as [string, unknown[]][];
      if (!lists.length) break;
      const [k, list] = lists.reduce((a, b) => (JSON.stringify(b[1]).length > JSON.stringify(a[1]).length ? b : a));
      o[k] = list.slice(0, Math.floor(list.length / 2));
    }
  } else if (Array.isArray(v)) {
    return clipJson({ rows: v }, max);
  }
  return JSON.stringify({ truncated: true, next, text: whole.slice(0, Math.max(0, max - 300)) });
}

/** a tool's `model` part as it may reach Meta: walked deep, the deny keys dropped, every string scrubbed, the files of a
    text named « [photo] » / « [document] », a position-like number replaced; the input is not changed */
export function scrubDeep(v: unknown): unknown {
  if (typeof v === 'string') return scrubText(v);
  if (typeof v === 'number') return looksLikePosition(v) ? '[position]' : v;
  if (Array.isArray(v)) return v.map(scrubDeep);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (DENY_KEYS.has(k)) continue;
      out[k] = (k === 'files' || k === 'attachments') && Array.isArray(x)
        ? x.map((f) => (typeof f === 'string' ? fileWord(f) : '[document]'))
        : scrubDeep(x);
    }
    return out;
  }
  return v;
}
