// Which tools go to Meta with a question (contract §7.0 « Tools per request », Meta: keep the list short): a fixed core
// of 6, then packs chosen from the words of the question (fr / en), then from where the person is (`where.path`: the
// screen is context, the words say what is asked — « déplace Jean » from the agenda needs `changer` more than `jour`),
// then the pack `more_tools {pack}` asked for the NEXT round, while the total stays ≤ 16; the gates (gates.ts) take out what
// the person may not use and take no room. Quality is measured on tests/fixtures/muse-eval.json (tests/tools/muse-eval.mjs).
// Owner: E1. No import: the app's unit tests read this file.

export const PACK_NAMES = ['jour', 'client', 'reserver', 'changer', 'argent', 'stock', 'textos', 'admin'] as const;
export type PackName = (typeof PACK_NAMES)[number];

export const CORE = ['find_customer', 'agenda', 'job', 'settings', 'open_screen', 'more_tools'] as const;
export const MAX_TOOLS = 16;

/** the tools of each pack (§7.0) */
export const PACK_TOOLS: Readonly<Record<PackName, readonly string[]>> = {
  jour: ['day_plan', 'trucks_now', 'team', 'hours', 'show'],
  client: ['customer', 'vehicle', 'texts', 'incoming', 'quotes', 'show'],
  reserver: ['suggest_moments', 'propose_booking', 'propose_walk_in', 'propose_customer', 'propose_vehicle'],
  changer: ['propose_move', 'propose_moves', 'propose_day_order', 'propose_cancel', 'propose_job_change', 'propose_work', 'propose_note', 'propose_told'],
  argent: ['invoices', 'invoice', 'money', 'treasury', 'coffre', 'propose_invoice', 'propose_payment', 'propose_expense'],
  stock: ['stock', 'propose_stock', 'propose_quote'],
  textos: ['propose_text', 'propose_day_texts'],
  admin: ['health', 'propose_setting', 'propose_request', 'my_requests']
};

/** the pack of a screen (`where.path`, `#/job/…` or `/job/…`) */
export function packOfPath(path: string | null | undefined): PackName | null {
  const p = String(path || '').replace(/^#/, '').split('?')[0];
  if (/^\/(?:job)(?:\/|$)/.test(p)) return 'changer';
  if (/^\/(?:customer|customers|vehicle|call|oil)(?:\/|$)/.test(p)) return 'client';
  if (/^\/(?:agenda|map|overview|hours|timesheet)?(?:\/|$)/.test(p)) return 'jour';
  if (/^\/(?:invoice|invoices|dashboard|treasury|coffre|quote|quotes)(?:\/|$)/.test(p)) return 'argent';
  if (/^\/(?:inventory|needs)(?:\/|$)/.test(p)) return 'stock';
  if (/^\/(?:settings)(?:\/|$)/.test(p)) return 'admin';
  if (/^\/(?:book)(?:\/|$)/.test(p)) return 'reserver';
  return null;
}

/** the words of a question that bring a pack (fr / en, read folded: lower case, no accents); §7.0's table, widened to
    the words Hassan uses (tests/fixtures/muse-eval.json) */
export const KEYWORDS: ReadonlyArray<readonly [PackName, RegExp]> = [
  ['reserver', /\b(?:reserv|place|book|dispo|libre|rendez-vous pour|rdv pour|nouveau client|new customer|walk-in|sans rendez-vous)/],
  ['changer', /\b(?:deplac|decal|annul|move|cancel|reschedul|change[rz]? (?:le|la|les|l')|remets\b|reorganis|note|duree|allonge|averti)|\b(?:mets?|passe|transfere|bouge)\b.{0,60}\b(?:dans|sur|vers) (?:la voiture|le camion|l'autre)/],
  ['argent', /\b(?:factur|pay|paie|argent|tps|tvq|taxe|depense|invoice|money|expense|doit|dois|owe|revenu|vente|profit|chiffre|combien on a fait|coffre|tresor|solde|balance)/],
  ['stock', /\b(?:stock|piece|inventaire|inventory|parts?\b|commande|estimation|soumission|quote|filtre|plaquett|il (?:nous )?reste|how many .{0,30}(?:do we have|left))/],
  ['textos', /\b(?:text|sms|avise|message|ecri[st]? a|envoie|send)/],
  ['admin', /\b(?:prix|tarif|price)|\bmets? .{0,40}\d+[,.]\d{2} ?\$/],
  ['client', /\b(?:client|customer|auto|car\b|vin|niv|vehicul|historique|history|plaque|textos? de|appel)/],
  ['jour', /\b(?:journee|ordre|camion|truck|voiture de service|equipe|team|heures|hours|carte|map|trajet|route|arret|stop|ou est|where is|en route|qui travaille|aujourd|today|important)/]
];

/** the admin's back office named plainly (« dans les réglages », « la sauvegarde »): its pack comes FIRST for him, before
    the screen's (core 6 + an 8-tool pack leave no room for its 4 tools after) */
export const ADMIN_FIRST = /\b(?:reglage|setting|sauvegarde|backup|demande de changement|change request|sante|health|migration|version)/;
/** generic verbs (« ajoute une dépense », « enlève la note »): they bring their pack only AFTER the packs named by
    the question's other words, so the thing named (the expense: `argent`) gets in first */
export const LATE_WORDS: ReadonlyArray<readonly [PackName, RegExp]> = [
  ['changer', /\b(?:ajout|enleve|retire|marque)/]
];

const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** the packs of a question, in order: the admin's back office first (for him), the words' (table order), the generic
    verbs', then the screen's; `admin` only for the admin */
export function choosePacks(path: string | null | undefined, question: string, admin: boolean): PackName[] {
  const out: PackName[] = [];
  const add = (p: PackName | null) => { if (p && !out.includes(p) && (p !== 'admin' || admin)) out.push(p); };
  const q = fold(question);
  if (ADMIN_FIRST.test(q)) add('admin');
  for (const [p, re] of KEYWORDS) if (re.test(q)) add(p);
  for (const [p, re] of LATE_WORDS) if (re.test(q)) add(p);
  add(packOfPath(path));
  return out;
}

/** the tools offered for a round: the core, then each pack in order when ALL its tools the person may use still fit
    (a pack that does not fit is left out, a later smaller one may come in); `offered(name)` = the gate and the tool
    exists; a tool in two packs counts once */
export function toolNames(packs: readonly PackName[], offered: (name: string) => boolean): string[] {
  const out: string[] = CORE.filter(offered);
  for (const p of packs) {
    const add = PACK_TOOLS[p].filter((n) => offered(n) && !out.includes(n));
    if (out.length + add.length <= MAX_TOOLS) out.push(...add);
  }
  return out;
}

/** `more_tools {pack}`: the pack asked comes FIRST for the next round (it always gets in), the others after */
export function withPack(packs: readonly PackName[], asked: PackName): PackName[] {
  return [asked, ...packs.filter((p) => p !== asked)];
}

export const isPack = (s: unknown): s is PackName => typeof s === 'string' && (PACK_NAMES as readonly string[]).includes(s);
