// Texts with Muse (contract §7.3, §8.5): never sent by Muse itself — a card shows the EXACT words and who gets them, the
// person taps. `propose_text`: a template of Réglages → Textos (its words from `notify {action:'preview'}`, the link
// shown as « [lien] ») or free words (`conversation`); `propose_day_texts`: « Envoyer les heures aux clients de ce jour »
// (notify's day button, again while some are left, at most 100 s); `propose_told`: « Je l'ai averti » / « C'est envoyé »
// (tell_mark). Owner: E3.
import type { Caller } from '../../../_shared/db.ts';
import { Fail, fail } from '../../../_shared/http.ts';
import { clock, type Lang } from '../../../_shared/texts.ts';
import type { Tool } from '../registry.ts';
import type { CardLine, CardMessage, CardWarning } from '../../cards.ts';
import { defineKind, propose, type Step, type StepOutcome } from '../../actions.ts';
import { callFn, refusedBy, type FnAnswer } from '../../callfn.ts';
import { shortDay } from '../book/moments.ts';
import { actionCard, amber, gateFor, line, mayTell, mine, red, rpcStep, saidNames, type Shown } from './common.ts';
import { badArgs, refuse, isUuid, isDay, str, nameOf, last4 } from '../read/common.ts';

type Row = Record<string, any>;

/* ———————————— propose_text ———————————— */

/** notify's own refusal, passed on as it said it (notify raises the code, its words are there) */
function passOn(code: string, error: string): never { throw new Fail(code, error); }

/** the templates Muse may propose (« arrived » stays the mechanic's own button: it makes the invoice) */
export const TEXT_KINDS = ['booking', 'moved', 'window', 'reminder', 'invoice', 'payment_reminder', 'extras', 'free'] as const;
export type TextKind = (typeof TEXT_KINDS)[number];
export interface TextArgs { customer_id: string | null; job_id: string | null; kind: TextKind; message: string | null }
interface TextPreview extends Shown { message: CardMessage }

const FREE_MAX = 1000;
/** a template's words as notify would send them NOW (nothing sent, no link made: « [lien] »); its refusal passed on */
async function templateNow(me: Caller, a: TextArgs): Promise<FnAnswer> {
  const ans = await callFn(me.jwt, 'notify', { action: 'preview', kind: a.kind, job_id: a.job_id });
  const no = refusedBy(ans);
  if (no) passOn(no.code, no.error);
  return ans;
}
/** who gets it: « Jean Tremblay (…1234) » */
const toWords = (name: string, digits: unknown) => { const l4 = last4(digits); return l4 ? `${name} (…${l4})` : name; };

export const TEXT = defineKind<TextArgs, TextPreview>({
  kind: 'text',
  async preview(a, x) {
    const fr = x.lang !== 'en';
    const warnings: CardWarning[] = [];
    let message: CardMessage;
    if (a.kind === 'free') {
      const { data: cu, error } = await x.me.db.from('customers').select('id, first_name, last_name, company, phone_digits, sms_ok').eq('id', a.customer_id!).is('deleted_at', null).maybeSingle();
      if (error) throw error;
      if (!cu) fail('not_found', 'Ce client n’existe plus (ou tu n’y as pas accès).', 404);
      message = { to: toWords(nameOf(cu), cu.phone_digits), words: a.message ?? '', editable: true, sms_ok: cu.sms_ok !== false };
      if (!cu.phone_digits) warnings.push(red(fr ? 'Ce client n’a pas de cellulaire au dossier.' : 'This customer has no cell number on file.'));
    } else {
      // the template's exact words, as notify would send them now
      const ans = await templateNow(x.me, a);
      message = { to: toWords(String(ans.name ?? ''), ans.last4), words: String(ans.message ?? ''), editable: false, sms_ok: ans.sms_ok !== false };
      if (ans.already === true) warnings.push(amber(fr ? 'Ce texto est déjà parti : il partira de nouveau seulement si quelque chose a changé.' : 'This text already went: it goes again only if something changed.'));
      if (ans.kind_on === false) warnings.push(amber(fr ? 'Ce texto est éteint dans Réglages → Textos.' : 'This text is off in Settings → Texts.'));
      if (ans.phone === false) warnings.push(red(fr ? 'Ce client n’a pas de cellulaire au dossier.' : 'This customer has no cell number on file.'));
    }
    if (!message.sms_ok) warnings.push(red(fr ? 'Ce client ne veut pas de textos.' : 'This customer does not want texts.'));
    warnings.push(amber(fr ? 'Un texto envoyé ne se reprend pas.' : 'A text sent cannot be taken back.'));
    const lines: CardLine[] = [line(fr ? 'À' : 'To', null, message.to)];
    // a template: its words are the basis — « Confirmer » sends notify's words of THAT moment, so they must still be the
    // ones on the card (a move or a price changed meanwhile: the card shows the new words first, review-server F8)
    return { preview: { title: fr ? 'Texter le client' : 'Text the customer', lines, warnings, message }, basis: a.kind === 'free' ? null : { words: message.words } };
  },
  async basis(p, x) {
    if (p.args.kind === 'free') return null;
    const now = String((await templateNow(x.me, p.args)).message ?? '');
    return now === (p.basis as { words?: string } | null)?.words ? null
      : (x.lang === 'en' ? 'The words of this text changed: read them again.' : 'Les mots de ce texto ont changé : relis-les.');
  },
  steps: (p, x) => [{ name: 'text', run: async (op): Promise<StepOutcome> => {
    const a = p.args;
    const ans: FnAnswer = a.kind === 'free'
      ? await callFn(x.me.jwt, 'conversation', { action: 'send', customer_id: a.customer_id, message: a.message, op })
      : await callFn(x.me.jwt, 'notify', { kind: a.kind, job_id: a.job_id, op, ...(x.base ? { base: x.base } : {}) });
    return refusedBy(ans) ?? { ok: true, text: { ...ans, kind: ans.kind ?? a.kind, ...(a.job_id ? { job_id: a.job_id } : {}) } };
  } }],
  undo: null,
  never_tainted: false,
  may: gateFor('propose_text'),
  card: (p) => actionCard(p, { title: p.preview.title, lines: p.preview.lines, warnings: p.preview.warnings, message: p.preview.message }),
  async revise(p, patch) {
    // only free words change on the card (a template's words are Réglages')
    if (p.args.kind !== 'free' || typeof patch.words !== 'string') return p.args;
    const words = patch.words.trim();
    if (!words) fail('empty', 'Écris le message.', 400);
    if (words.length > FREE_MAX) fail('too_long', 'Ce message est trop long (1000 caractères au plus).', 400);
    return { ...p.args, message: words };
  }
});
export const proposeText: Tool = {
  name: 'propose_text', pack: ['textos'],
  description: 'Propose un texto à un client : un modèle de Réglages (kind : booking, moved, window, reminder, invoice, payment_reminder, extras) pour un rendez-vous (job_id), ou des mots libres (kind free, message, customer_id). La personne voit les mots exacts et confirme.',
  params: { type: 'object', required: ['kind'], properties: {
    customer_id: { type: 'string' }, job_id: { type: 'string' }, kind: { type: 'string', enum: [...TEXT_KINDS] }, message: { type: 'string' } } },
  offered: () => true,
  status: (_a, lang) => (lang === 'en' ? 'Preparing the text…' : 'Je prépare le texto…'),
  async run(ctx, args) {
    const kind = args.kind as TextKind;
    const message = str(args.message, FREE_MAX + 1);
    if (!TEXT_KINDS.includes(kind) || (kind === 'free' ? !isUuid(args.customer_id) || !message || message.length > FREE_MAX : !isUuid(args.job_id))) {
      return badArgs('Arguments : kind (booking, moved, window, reminder, invoice, payment_reminder, extras) + job_id, ou kind free + customer_id + message (1000 caractères au plus).');
    }
    let customer = isUuid(args.customer_id) ? String(args.customer_id) : null;
    if (kind !== 'free') {
      const { data, error } = await ctx.me.db.from('jobs').select('id, customer_id').eq('id', args.job_id).maybeSingle();
      if (error) throw error;
      if (!data) return refuse('not_found', 'Ce rendez-vous n’existe pas, ou la personne n’y a pas accès.');
      customer = data.customer_id ?? null;
    }
    const a: TextArgs = { customer_id: customer, job_id: kind === 'free' ? null : String(args.job_id), kind, message: kind === 'free' ? message : null };
    return propose(ctx, TEXT, a, { customer_id: customer ?? undefined, job_id: a.job_id ?? undefined });
  }
};

/* ———————————— propose_day_texts ———————————— */

export interface DayTextsArgs { day: string; only: string[] | null }
interface DayTextsPreview extends Shown { ids: string[] }
/** the day's button answer, added up over the rounds (sent, already, quiet, no_phone, failed, by_hand, left…) */
export type DayOut = Record<string, unknown[]>;
const DAY_KEYS = ['sent', 'maybe', 'already', 'busy', 'gone', 'quiet', 'no_phone', 'failed', 'by_hand'] as const;
export function addDay(sum: DayOut, ans: Row): DayOut {
  const out: DayOut = { ...sum };
  for (const k of DAY_KEYS) out[k] = [...(out[k] ?? []), ...(Array.isArray(ans[k]) ? ans[k] : [])];
  out.left = Array.isArray(ans.left) ? ans.left : [];
  return out;
}
/** the day's texts loop while some are left, at most this long from the request (the app's own call waits ~2 min) */
const DAY_LOOP_MS = 100_000;

/** the appointments still owed their hours that day (tell_list), as the person may see them */
async function owed(me: Caller, day: string): Promise<Row[]> {
  const { data, error } = await me.db.rpc('tell_list', { p_day: day });
  if (error) throw error;
  return ((Array.isArray(data) ? data : []) as Row[]).filter((x) => x && typeof x.id === 'string' && x.kind);
}
/** what a customer is told: « entre 13 h et 17 h » / « dans la journée » */
function hoursWords(now: Row | null, lang: Lang): string {
  if (!now || now.start == null || now.end == null) return lang === 'en' ? 'during the day' : 'dans la journée';
  return lang === 'en' ? `between ${clock(now.start, lang)} and ${clock(now.end, lang)}` : `entre ${clock(now.start, lang)} et ${clock(now.end, lang)}`;
}
export const DAY_TEXTS = defineKind<DayTextsArgs, DayTextsPreview>({
  kind: 'day_texts',
  async preview(a, x) {
    const list = (await owed(x.me, a.day)).filter((e) => !a.only || a.only.includes(e.id));
    const fr = x.lang !== 'en';
    const ids = list.map((e) => String(e.id));
    const custs = [...new Set(list.map((e) => e.customer_id).filter(Boolean))];
    const { data, error } = custs.length ? await x.me.db.from('customers').select('id, first_name, last_name, company').in('id', custs) : { data: [], error: null };
    if (error) throw error;
    const names = new Map(((data ?? []) as Row[]).map((c) => [c.id, nameOf(c)]));
    const lines = list.map((e) => line(`#${e.number} · ${names.get(e.customer_id) ?? ''}`.trim(), null, hoursWords(e.now, x.lang)));
    const warnings = list.filter((e) => e.sms_ok === false || e.phone_ok === false)
      .map((e) => amber(fr ? `#${e.number} : à avertir toi-même (pas de textos)` : `#${e.number}: tell them yourself (no texts)`));
    if (!ids.length) fail('nothing', 'Personne n’a de nouvelles heures à savoir ce jour-là.');
    // the contract's words (§8.5), then the day: the card may come long after the move that made it
    return { preview: { title: fr ? `Envoyer les heures aux clients de ce jour : ${shortDay(a.day, x.lang)} (${ids.length})` : `Send the hours to this day’s customers: ${shortDay(a.day, x.lang)} (${ids.length})`,
      lines, warnings, ids }, basis: null };
  },
  basis: async () => null,
  steps(p, x) {
    let sum: DayOut = {};
    const round = (n: number, only: string[]): Step => ({ name: `day:${n}`, run: async (op) => {
      const ans = await callFn(x.me.jwt, 'notify', { action: 'day', day: p.args.day, op, only, ...(x.base ? { base: x.base } : {}) });
      const no = refusedBy(ans);
      if (no) return no;
      sum = addDay(sum, ans);
      const left = sum.left as string[];
      // again with a new op while some are left and there is time; else « Continuer : N restants » (a follow-up)
      const next = left.length && Date.now() - x.at < DAY_LOOP_MS ? round(n + 1, left) : undefined;
      return { ok: true, text: { ok: true, status: 'day', day: p.args.day, ...sum }, ...(next ? { next } : {}) };
    } });
    return [round(1, p.preview.ids)];
  },
  undo: null,
  never_tainted: true,
  may: gateFor('propose_day_texts'),
  card: (p) => actionCard(p, p.preview),
  follow: (_p, done) => {
    const left = (done.text?.left ?? []) as string[];
    return left.length ? { kind: 'day_texts', args: { day: String(done.text?.day ?? _p.args.day), only: left } } : null;
  }
});
export const proposeDayTexts: Tool = {
  name: 'propose_day_texts', pack: ['textos'],
  description: 'Propose « Envoyer les heures aux clients » d’un jour (day) : chaque client qui doit savoir ses nouvelles heures reçoit le texto de son cas.',
  params: { type: 'object', required: ['day'], properties: { day: { type: 'string' } } },
  offered: () => true,
  async run(ctx, args) {
    if (!isDay(args.day)) return badArgs('Argument : day (YYYY-MM-DD).');
    return propose(ctx, DAY_TEXTS, { day: String(args.day), only: null }, { day: String(args.day) });
  }
};

/* ———————————— propose_told ———————————— */

export interface ToldArgs { job_id: string; how: 'call' | 'hand' }
interface ToldPreview extends Shown { mark: { id: string; how: string; kind: string | null; day: string; start: number | null; end: number | null } }
export const TOLD = defineKind<ToldArgs, ToldPreview>({
  kind: 'told',
  async preview(a, x) {
    const { data: j, error } = await x.me.db.from('jobs').select('id, number, day, customers(first_name, last_name, company)').eq('id', a.job_id).is('deleted_at', null).maybeSingle();
    if (error) throw error;
    if (!j) fail('not_found', 'Ce rendez-vous n’existe plus (ou tu n’y as pas accès).', 404);
    const e = (await owed(x.me, j.day)).find((r) => r.id === a.job_id);
    if (!e) fail('already', 'Ce client n’a rien de nouveau à savoir.');
    const fr = x.lang !== 'en';
    const now = (e.now ?? {}) as Row;
    const when = `${shortDay(String(now.day ?? j.day), x.lang)}, ${hoursWords(now, x.lang)}`;
    return { preview: {
      title: fr ? `${nameOf(j.customers as Row)} : marqué averti` : `${nameOf(j.customers as Row)}: marked as told`,
      lines: [line(fr ? 'Marqué averti' : 'Marked as told', null, when), line(fr ? 'Comment' : 'How', null, a.how === 'call' ? (fr ? 'Je l’ai averti' : 'I told them') : (fr ? 'Texto envoyé à la main' : 'Text sent by hand'))],
      warnings: [], mark: { id: a.job_id, how: a.how, kind: e.kind ?? null, day: String(now.day ?? j.day), start: now.start ?? null, end: now.end ?? null },
      said: saidNames(nameOf(j.customers as Row))
    }, basis: null };
  },
  basis: async () => null,
  steps: (p, x) => [{ name: 'told', run: async (op) => {
    const r = await rpcStep(x.db, 'tell_mark', { p_op: op, p_marks: [p.preview.mark] });
    if (!r.ok) return r;
    // « changed »: the hours to tell are no longer the ones shown (the card is asked again)
    if (Array.isArray(r.data.changed) && r.data.changed.includes(p.args.job_id)) return { ok: false, code: 'changed', error: 'Ses heures ont changé entre-temps : redemande à Muse.' };
    return { ok: true, rows: (r.data.rows ?? {}) as Record<string, Row[]> };
  } }],
  undo: null,
  never_tainted: false,
  may: gateFor('propose_told'),
  card: (p) => actionCard(p, p.preview)
});
export const proposeTold: Tool = {
  name: 'propose_told', pack: ['changer'],
  description: 'Propose de marquer un client averti de ses heures (job_id) : how « call » (je l’ai appelé) ou « hand » (texto envoyé à la main).',
  params: { type: 'object', required: ['job_id', 'how'], properties: { job_id: { type: 'string' }, how: { type: 'string', enum: ['call', 'hand'] } } },
  offered: () => true,
  async run(ctx, args) {
    if (!isUuid(args.job_id) || (args.how !== 'call' && args.how !== 'hand')) return badArgs('Arguments : job_id, how (call | hand).');
    const { data: j, error } = await ctx.me.db.from('jobs').select('id, customer_id, truck_id').eq('id', args.job_id).maybeSingle();
    if (error) throw error;
    if (!j) return refuse('not_found', 'Ce rendez-vous n’existe pas, ou la personne n’y a pas accès.');
    // « Je l'ai averti »: the owner and the office; « C'est envoyé » also the job's mechanic
    if (!mayTell(ctx.me.access) && !(args.how === 'hand' && mine(ctx.me.access, j))) return refuse('not_allowed', 'Seuls le propriétaire et le bureau marquent un client averti.');
    return propose(ctx, TOLD, { job_id: j.id, how: args.how as ToldArgs['how'] }, { job_id: j.id, customer_id: j.customer_id ?? undefined });
  }
};
