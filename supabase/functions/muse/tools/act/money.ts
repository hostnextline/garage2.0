// Money and stock with Muse (contract §7.3): an invoice made, finished or reopened (`propose_invoice`), a cash / transfer /
// cheque payment (`propose_payment`; never a card), an expense (`propose_expense`), a stock move or a purchase
// (`propose_stock`). None of them after a customer's words (§10.4: `never_tainted`). Owner: E3.
import type { Caller } from '../../../_shared/db.ts';
import { fail } from '../../../_shared/http.ts';
import type { Tool } from '../registry.ts';
import type { CardWarning } from '../../cards.ts';
import { defineKind, propose, type Step } from '../../actions.ts';
import { actionCard, amber, gateFor, insertOnce, line, money, rpcStep, saidOfJob, type Shown } from './common.ts';
import { badArgs, refuse, isUuid, isDay, str, int, nameOf } from '../read/common.ts';

type Row = Record<string, any>;

/** the invoice of a job as the person sees it (RLS), or null */
async function invoiceOfJob(me: Caller, jobId: string): Promise<Row | null> {
  const { data, error } = await me.db.from('invoices').select('id, job_id, number, status, total_cents, paid_cents, customer_id')
    .eq('job_id', jobId).neq('status', 'void').is('deleted_at', null).maybeSingle();
  if (error) throw error;
  return (data as Row | null) ?? null;
}
async function invoiceById(me: Caller, id: string): Promise<Row> {
  const { data, error } = await me.db.from('invoices').select('id, job_id, number, status, total_cents, paid_cents, customer_id')
    .eq('id', id).is('deleted_at', null).maybeSingle();
  if (error) throw error;
  if (!data) fail('not_found', 'Cette facture n’existe plus (ou tu n’y as pas accès).', 404);
  return data as Row;
}
const invoiceWords = (i: Row | null, lang: 'fr' | 'en'): string =>
  !i ? (lang === 'en' ? 'none yet' : 'pas encore')
    : `${i.number != null ? `#${i.number} · ` : ''}${i.status} · ${money(Number(i.total_cents) || 0, lang)}`;

/* ———————————— propose_invoice ———————————— */

export interface InvoiceArgs { job_id: string; op: 'draft' | 'finish' | 'reopen' }
interface InvoicePreview extends Shown { invoice_id: string | null; status: string | null }
export const INVOICE = defineKind<InvoiceArgs, InvoicePreview>({
  kind: 'invoice',
  async preview(a, x) {
    const { data: j, error } = await x.me.db.from('jobs').select('id, number, status, customers(first_name, last_name, company)').eq('id', a.job_id).is('deleted_at', null).maybeSingle();
    if (error) throw error;
    if (!j) fail('not_found', 'Ce rendez-vous n’existe plus (ou tu n’y as pas accès).', 404);
    const inv = await invoiceOfJob(x.me, a.job_id);
    const fr = x.lang !== 'en';
    if (a.op === 'reopen' && (!inv || inv.status === 'draft')) fail('invoice_first', 'Cette facture n’est pas terminée.');
    if (a.op === 'finish' && inv && inv.status !== 'draft') fail('invoice_done', 'Cette facture est déjà terminée.');
    const after = a.op === 'draft' ? (fr ? 'brouillon à jour' : 'draft up to date') : a.op === 'finish' ? (fr ? 'terminée' : 'finished') : (fr ? 'rouverte' : 'reopened');
    const warnings: CardWarning[] = [];
    const over = inv ? Number(inv.paid_cents) - Number(inv.total_cents) : 0;
    if (inv && a.op === 'finish' && over > 0) warnings.push(amber(fr ? `${money(over, x.lang)} à remettre au client` : `${money(over, x.lang)} to give back to the customer`));
    return { preview: {
      title: fr ? `La facture de #${j.number} · ${nameOf(j.customers as Row)}` : `The invoice of #${j.number} · ${nameOf(j.customers as Row)}`,
      lines: [line(fr ? 'Facture' : 'Invoice', invoiceWords(inv, x.lang), after)], warnings, invoice_id: inv?.id ?? null, status: inv?.status ?? null,
      said: saidOfJob(j)
    }, basis: { status: inv?.status ?? null } };
  },
  async basis(p, x) {
    const inv = await invoiceOfJob(x.me, p.args.job_id);
    return (inv?.status ?? null) !== (p.basis as Row)?.status ? (x.lang === 'en' ? 'The invoice changed meanwhile.' : 'La facture a changé entre-temps.') : null;
  },
  steps(p, x) {
    const a = p.args;
    const out: Step[] = [];
    if (a.op !== 'reopen') {
      out.push({ name: 'draft', run: async (op) => {
        const r = await rpcStep(x.db, 'invoice_for_job', { p_op: op, p_job: a.job_id, p_refresh: true });
        return r.ok ? { ok: true, rows: (r.data.rows ?? {}) as Record<string, Row[]>, target: { job_id: a.job_id } } : r;
      } });
    }
    if (a.op === 'finish' || a.op === 'reopen') {
      out.push({ name: a.op, run: async (op) => {
        // the invoice the draft step made (or the one shown), read again as the person
        const inv = await invoiceOfJob(x.me, a.job_id);
        if (!inv) return { ok: false, code: 'not_found', error: 'Cette facture n’existe plus.' };
        const r = await rpcStep(x.db, a.op === 'finish' ? 'invoice_finish' : 'invoice_reopen', { p_op: op, p_invoice: inv.id });
        return r.ok ? { ok: true, rows: (r.data.rows ?? {}) as Record<string, Row[]>, target: { invoice_id: inv.id } } : r;
      } });
    }
    return out;
  },
  undo: (p) => (p.args.op === 'finish' ? { kind: 'invoice', args: { job_id: p.args.job_id, op: 'reopen' } } : null),
  never_tainted: true,
  may: gateFor('propose_invoice'),
  card: (p) => actionCard(p, p.preview)
});
export const proposeInvoice: Tool = {
  name: 'propose_invoice', pack: ['argent'],
  description: 'Propose la facture d’un rendez-vous (job_id) : op « draft » (la faire ou la mettre à jour), « finish » (la terminer : un numéro), « reopen » (la rouvrir pour la corriger).',
  params: { type: 'object', required: ['job_id', 'op'], properties: { job_id: { type: 'string' }, op: { type: 'string', enum: ['draft', 'finish', 'reopen'] } } },
  offered: () => true,
  async run(ctx, args) {
    if (!isUuid(args.job_id) || !['draft', 'finish', 'reopen'].includes(String(args.op))) return badArgs('Arguments : job_id, op (draft | finish | reopen).');
    const { data: j, error } = await ctx.me.db.from('jobs').select('id, customer_id').eq('id', args.job_id).maybeSingle();
    if (error) throw error;
    if (!j) return refuse('not_found', 'Ce rendez-vous n’existe pas, ou la personne n’y a pas accès.');
    return propose(ctx, INVOICE, { job_id: j.id, op: args.op as InvoiceArgs['op'] }, { job_id: j.id, customer_id: j.customer_id ?? undefined });
  }
};

/* ———————————— propose_payment ———————————— */

export const METHODS = ['cash', 'transfer', 'cheque'] as const;
export interface PaymentArgs { invoice_id: string | null; job_id: string | null; amount_cents: number; method: (typeof METHODS)[number]; reference: string | null }
const METHOD_WORDS: Record<string, { fr: string; en: string }> = { cash: { fr: 'comptant', en: 'cash' }, transfer: { fr: 'virement', en: 'transfer' }, cheque: { fr: 'chèque', en: 'cheque' } };
export const PAYMENT = defineKind<PaymentArgs, Shown & { invoice_id: string }>({
  kind: 'payment',
  async preview(a, x) {
    const inv = a.invoice_id ? await invoiceById(x.me, a.invoice_id) : await invoiceOfJob(x.me, a.job_id!);
    if (!inv) fail('invoice_first', 'Ce rendez-vous n’a pas encore de facture.');
    const fr = x.lang !== 'en';
    const left = Math.max(0, Number(inv.total_cents) - Number(inv.paid_cents));
    const warnings = a.amount_cents > left ? [amber(fr ? `Plus que ce qui reste à payer (${money(left, x.lang)})` : `More than what is left to pay (${money(left, x.lang)})`)] : [];
    return { preview: {
      title: fr ? `Paiement de ${money(a.amount_cents, x.lang)} (${METHOD_WORDS[a.method].fr})` : `Payment of ${money(a.amount_cents, x.lang)} (${METHOD_WORDS[a.method].en})`,
      lines: [line(fr ? 'Reste à payer' : 'Left to pay', money(left, x.lang), money(Math.max(0, left - a.amount_cents), x.lang))],
      warnings, invoice_id: inv.id
    }, basis: { paid: inv.paid_cents, status: inv.status } };
  },
  async basis(p, x) {
    const inv = await invoiceById(x.me, p.preview.invoice_id);
    const b = p.basis as Row;
    return inv.paid_cents !== b?.paid || inv.status !== b?.status ? (x.lang === 'en' ? 'The invoice changed meanwhile.' : 'La facture a changé entre-temps.') : null;
  },
  steps: (p, x) => [{ name: 'pay', run: async (op) => {
    const a = p.args;
    const r = await rpcStep(x.db, 'payment_add', { p_op: op, p_invoice: p.preview.invoice_id, p_amount_cents: a.amount_cents, p_method: a.method,
      p_reference: a.reference, p_job: a.job_id, p_session: null });
    return r.ok ? { ok: true, rows: (r.data.rows ?? {}) as Record<string, Row[]>, target: { invoice_id: p.preview.invoice_id } } : r;
  } }],
  // « Retirer le paiement » stays in the app (§7.4)
  undo: null,
  never_tainted: true,
  may: gateFor('propose_payment'),
  card: (p) => actionCard(p, p.preview)
});
export const proposePayment: Tool = {
  name: 'propose_payment', pack: ['argent'],
  description: 'Propose d’inscrire un paiement reçu (amount_cents) comptant, virement ou chèque (method : cash, transfer, cheque ; jamais une carte) sur une facture (invoice_id) ou la facture d’un rendez-vous (job_id), avec une référence.',
  params: { type: 'object', required: ['amount_cents', 'method'], properties: {
    invoice_id: { type: 'string' }, job_id: { type: 'string' }, amount_cents: { type: 'integer' }, method: { type: 'string', enum: [...METHODS] }, reference: { type: 'string' } } },
  offered: () => true,
  async run(ctx, args) {
    const cents = int(args.amount_cents);
    if ((!isUuid(args.invoice_id) && !isUuid(args.job_id)) || cents == null || cents <= 0 || cents > 10_000_000 || !METHODS.includes(args.method as never)) {
      return badArgs('Arguments : invoice_id ou job_id, amount_cents (> 0), method (cash | transfer | cheque), reference.');
    }
    const a: PaymentArgs = { invoice_id: isUuid(args.invoice_id) ? String(args.invoice_id) : null, job_id: isUuid(args.job_id) ? String(args.job_id) : null,
      amount_cents: cents, method: args.method as PaymentArgs['method'], reference: str(args.reference, 80) };
    const inv = (a.invoice_id ? (await ctx.me.db.from('invoices').select('id, job_id, customer_id').eq('id', a.invoice_id).maybeSingle()).data
      : (await ctx.me.db.from('jobs').select('id, customer_id').eq('id', a.job_id!).maybeSingle()).data) as Row | null;
    if (!inv) return refuse('not_found', 'Cette facture ou ce rendez-vous n’existe pas, ou la personne n’y a pas accès.');
    return propose(ctx, PAYMENT, a, { invoice_id: a.invoice_id ?? undefined, job_id: (a.job_id ?? inv.job_id) ?? undefined, customer_id: inv.customer_id ?? undefined });
  }
};

/* ———————————— propose_expense ———————————— */

/** the Québec taxes inside a total (TPS 5 %, TVQ 9,975 %): what the total was before them */
export function taxesOf(total: number): { subtotal: number; tps: number; tvq: number } {
  const subtotal = Math.round(total / 1.14975);
  const tps = Math.round(subtotal * 0.05);
  return { subtotal, tps, tvq: total - subtotal - tps };
}
export interface ExpenseArgs { day: string; vendor: string; category: string; total_cents: number; taxes: boolean; method: string | null; description: string | null }
export const EXPENSE = defineKind<ExpenseArgs, Shown>({
  kind: 'expense',
  async preview(a, x) {
    const fr = x.lang !== 'en';
    const t = a.taxes ? taxesOf(a.total_cents) : { subtotal: a.total_cents, tps: 0, tvq: 0 };
    return { preview: {
      title: fr ? `Dépense : ${a.vendor}` : `Expense: ${a.vendor}`,
      lines: [line(fr ? 'Jour' : 'Day', null, a.day), line(fr ? 'Catégorie' : 'Category', null, a.category), line('Total', null, money(a.total_cents, x.lang)),
        ...(a.taxes ? [line('TPS / TVQ', null, `${money(t.tps, x.lang)} / ${money(t.tvq, x.lang)}`)] : [])],
      warnings: []
    }, basis: null };
  },
  basis: async () => null,
  steps: (p, x) => [{ name: 'expense', run: async (op) => {
    const a = p.args;
    const t = a.taxes ? taxesOf(a.total_cents) : { subtotal: a.total_cents, tps: 0, tvq: 0 };
    const r = await insertOnce(x.db, 'expenses', { id: op, day: a.day, vendor: a.vendor, category: a.category, description: a.description,
      subtotal_cents: t.subtotal, tps_cents: t.tps, tvq_cents: t.tvq, total_cents: a.total_cents, method: a.method });
    return r.ok ? { ok: true, rows: { expenses: [r.row] } } : r;
  } }],
  undo: null,
  never_tainted: true,
  may: gateFor('propose_expense'),
  card: (p) => actionCard(p, p.preview)
});
export const proposeExpense: Tool = {
  name: 'propose_expense', pack: ['argent'],
  description: 'Propose une dépense : day, vendor, category, total_cents (taxes comprises), taxes (vrai : TPS et TVQ dedans), method, description.',
  params: { type: 'object', required: ['day', 'vendor', 'category', 'total_cents'], properties: {
    day: { type: 'string' }, vendor: { type: 'string' }, category: { type: 'string' }, total_cents: { type: 'integer' }, taxes: { type: 'boolean' },
    method: { type: 'string' }, description: { type: 'string' } } },
  offered: () => true,
  async run(ctx, args) {
    const total = int(args.total_cents);
    const vendor = str(args.vendor, 120), category = str(args.category, 40);
    if (!isDay(args.day) || !vendor || !category || total == null || total <= 0 || total > 10_000_000) {
      return badArgs('Arguments : day (YYYY-MM-DD), vendor, category, total_cents (> 0), taxes, method, description.');
    }
    const a: ExpenseArgs = { day: String(args.day), vendor, category, total_cents: total, taxes: args.taxes !== false, method: str(args.method, 40), description: str(args.description, 500) };
    return propose(ctx, EXPENSE, a, { day: a.day });
  }
};

/* ———————————— propose_stock ———————————— */

export const REASONS = ['used', 'restock', 'adjust', 'return'] as const;
export const FROM = ['treasury', 'coffre', 'none'] as const;
export interface StockArgs {
  item_id: string;
  move: { delta: number; reason: (typeof REASONS)[number]; note: string | null } | null;
  buy: { qty: number; total_cents: number; from: (typeof FROM)[number]; vendor: string | null } | null;
}
interface StockPreview extends Shown { qty: number }
export const STOCK = defineKind<StockArgs, StockPreview>({
  kind: 'stock',
  async preview(a, x) {
    const { data: it, error } = await x.me.db.from('inventory_items').select('id, name, qty, unit, pool').eq('id', a.item_id).is('deleted_at', null).maybeSingle();
    if (error) throw error;
    if (!it) fail('not_found', 'Cet article n’existe plus (ou tu n’y as pas accès).', 404);
    const fr = x.lang !== 'en';
    const qty = Number(it.qty) || 0;
    const delta = a.move ? a.move.delta : a.buy!.qty;
    const paid = a.buy ? (a.buy.from === 'treasury' ? (fr ? 'Payé par la Trésorerie' : 'Paid by the Treasury') : a.buy.from === 'coffre' ? (fr ? 'Payé par le Coffre' : 'Paid by the Coffre') : (fr ? 'Rien' : 'Nothing')) : null;
    return { preview: {
      title: fr ? `Stock : ${it.name}` : `Stock: ${it.name}`,
      lines: [line(fr ? 'Quantité' : 'Quantity', `${qty} ${it.unit ?? ''}`.trim(), `${qty + delta} ${it.unit ?? ''}`.trim()),
        ...(a.buy ? [line(fr ? 'Achat' : 'Purchase', null, `${money(a.buy.total_cents, x.lang)} · ${paid}`)] : [])],
      warnings: qty + delta < 0 ? [amber(fr ? 'La quantité passerait sous zéro.' : 'The quantity would go below zero.')] : [], qty
    }, basis: null };
  },
  basis: async () => null,
  steps: (p, x) => [{ name: p.args.buy ? 'buy' : 'move', run: async (op) => {
    const a = p.args;
    if (a.buy) {
      const r = await rpcStep(x.db, 'inventory_buy', { p_op: op, p_item: a.item_id, p_qty: a.buy.qty, p_total_cents: a.buy.total_cents, p_from: a.buy.from, p_vendor: a.buy.vendor, p_note: null });
      return r.ok ? { ok: true, rows: (r.data.rows ?? {}) as Record<string, Row[]> } : r;
    }
    const r = await insertOnce(x.db, 'inventory_moves', { id: op, item_id: a.item_id, delta: a.move!.delta, reason: a.move!.reason, note: a.move!.note });
    return r.ok ? { ok: true, rows: { inventory_moves: [r.row] } } : r;
  } }],
  undo: (p) => (p.args.move ? { kind: 'stock', args: { item_id: p.args.item_id, move: { delta: -p.args.move.delta, reason: 'adjust', note: 'Remis comme avant avec Muse' }, buy: null } } : null),
  never_tainted: true,
  may: gateFor('propose_stock'),
  card: (p) => actionCard(p, p.preview)
});
export const proposeStock: Tool = {
  name: 'propose_stock', pack: ['stock'],
  description: 'Propose un mouvement de stock d’un article (item_id) : delta + reason (used, restock, adjust, return), ou un achat purchase {qty, total_cents, from: treasury | coffre | none, vendor}.',
  params: { type: 'object', required: ['item_id'], properties: {
    item_id: { type: 'string' }, delta: { type: 'number' }, reason: { type: 'string', enum: [...REASONS] }, note: { type: 'string' },
    purchase: { type: 'object', properties: { qty: { type: 'number' }, total_cents: { type: 'integer' }, from: { type: 'string', enum: [...FROM] }, vendor: { type: 'string' } } } } },
  offered: () => true,
  async run(ctx, args) {
    const bad = () => badArgs('Arguments : item_id, et delta + reason (used | restock | adjust | return), ou purchase {qty, total_cents, from: treasury | coffre | none, vendor}.');
    if (!isUuid(args.item_id)) return bad();
    const pu = args.purchase as Row | undefined;
    let a: StockArgs;
    if (pu) {
      const qty = Number(pu.qty), total = int(pu.total_cents);
      if (!Number.isFinite(qty) || qty <= 0 || total == null || total < 0 || !FROM.includes(pu.from)) return bad();
      a = { item_id: String(args.item_id), move: null, buy: { qty, total_cents: total, from: pu.from, vendor: str(pu.vendor, 120) } };
    } else {
      const delta = Number(args.delta);
      if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 100000 || !REASONS.includes(args.reason as never)) return bad();
      a = { item_id: String(args.item_id), move: { delta, reason: args.reason as (typeof REASONS)[number], note: str(args.note, 300) }, buy: null };
    }
    return propose(ctx, STOCK, a, {});
  }
};
