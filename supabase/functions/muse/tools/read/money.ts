// Reading the money and the stock (contract §7.1, §11.3): `invoices`, `invoice`, `quotes`, `money`, `treasury`, `coffre`,
// `stock`. As the person: the gates (gates.ts) keep a mechanic away from the garage's money (« Argent »), RLS and the
// RPCs' own checks decide in the end. Owner: E2.
import { seen, whoOf, type Ctx, type Tool, type ToolResult } from '../registry.ts';
import { modelOf } from '../../columns.ts';
import { may, prices } from '../gates.ts';
import {
  NAME, badArgs, capped, carOf, cols, dayStartIso, int, isDay, isUuid, monthOf, nameOf, refuse, sentOf, str, today
} from './common.ts';

type Row = Record<string, unknown>;
async function rows(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<Row[]> {
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as Row[];
}
async function rpc(ctx: Ctx, fn: string, args: Row): Promise<Row> {
  const { data, error } = await ctx.me.db.rpc(fn, args);
  if (error) throw error;
  return (data ?? {}) as Row;
}
const ids = (list: Row[], k: string) => [...new Set(list.map((r) => r[k]).filter((x): x is string => typeof x === 'string'))];

/** customers' names by id (as the person), their words marked */
async function names(ctx: Ctx, list: string[]): Promise<Map<string, string>> {
  if (!list.length) return new Map();
  const cs = await rows(ctx.me.db.from('customers').select(cols('customers', ['id', 'first_name', 'last_name', 'company', 'created_by'])).in('id', list));
  await seen(ctx, 'customers', sentOf(cs, NAME));
  return new Map(cs.map((c) => [String(c.id), nameOf(c as { first_name?: string; last_name?: string; company?: string })]));
}
/** `from` / `to` of a period (defaults: the month so far) */
function period(a: Row): { from: string; to: string } | null {
  const from = a.from == null || a.from === '' ? monthOf(today()) : a.from;
  const to = a.to == null || a.to === '' ? today() : a.to;
  return isDay(from) && isDay(to) && from <= to ? { from, to } : null;
}

const INVOICE_STATUS = ['draft', 'issued', 'paid', 'void'] as const;

/** `invoices {status?, from?, to?, customer_id?}`: number, customer, total, paid, due (100, newest first) */
export async function invoices(ctx: Ctx, a: Row): Promise<ToolResult> {
  if (a.status != null && !(INVOICE_STATUS as readonly unknown[]).includes(a.status)) return badArgs(`status: ${INVOICE_STATUS.join(', ')}`);
  if (a.customer_id != null && !isUuid(a.customer_id)) return badArgs('customer_id: a uuid');
  if ((a.from != null && !isDay(a.from)) || (a.to != null && !isDay(a.to))) return badArgs('from, to: YYYY-MM-DD');
  let q = ctx.me.db.from('invoices').select(cols('invoices', ['id', 'number', 'job_id', 'customer_id', 'status', 'issued_at', 'due_on', 'total_cents', 'paid_cents']))
    .is('deleted_at', null);
  if (a.status) q = q.eq('status', a.status as string);
  if (a.customer_id) q = q.eq('customer_id', a.customer_id as string);
  if (a.from) q = q.gte('issued_at', dayStartIso(a.from as string));
  if (a.to) q = q.lt('issued_at', dayStartIso(new Date(Date.parse(`${a.to}T12:00:00Z`) + 86400000).toISOString().slice(0, 10)));
  const { rows: list, more } = capped(await rows(q.order('issued_at', { ascending: false, nullsFirst: true }).limit(101)), 100);
  const who = await names(ctx, ids(list, 'customer_id'));
  return {
    model: {
      ok: true,
      invoices: list.map((i) => ({ ...modelOf('invoices', i), customer: who.get(String(i.customer_id)) ?? null, due_cents: Number(i.total_cents) - Number(i.paid_cents) })),
      ...(more ? { more: true } : {})
    }
  };
}

/** `invoice {invoice_id | number}`: its lines, taxes, payments */
export async function invoice(ctx: Ctx, a: Row): Promise<ToolResult> {
  const n = int(a.number);
  if (!isUuid(a.invoice_id) && n == null) return badArgs('invoice_id (uuid) or number');
  const q = ctx.me.db.from('invoices').select(cols('invoices', ['id', 'job_id', 'customer_id', 'number', 'status', 'issued_at', 'due_on', 'lines',
    'taxes_on', 'subtotal_cents', 'taxable_cents', 'tps_cents', 'tvq_cents', 'total_cents', 'paid_cents', 'lang', 'notes', 'sent_at', 'voided_at', 'void_reason'])).is('deleted_at', null);
  const found = await rows(isUuid(a.invoice_id) ? q.eq('id', a.invoice_id).limit(1) : q.eq('number', n!).limit(1));
  const inv = found[0];
  if (!inv) return refuse('not_found', 'No such invoice, or not readable by this person.');
  const [pays, job, who] = await Promise.all([
    rows(ctx.me.db.from('payments').select(cols('payments', ['id', 'amount_cents', 'method', 'paid_at', 'reference', 'note'])).eq('invoice_id', inv.id).is('deleted_at', null).order('paid_at')),
    inv.job_id ? rows(ctx.me.db.from('jobs').select(cols('jobs', ['id', 'number', 'day'])).eq('id', inv.job_id).limit(1)) : [],
    names(ctx, ids([inv], 'customer_id'))
  ]);
  return {
    model: {
      ok: true, ...modelOf('invoices', inv), customer: who.get(String(inv.customer_id)) ?? null,
      job: job[0] ? { id: job[0].id, number: job[0].number, day: job[0].day } : null,
      payments: pays.map((p) => modelOf('payments', p)), due_cents: Number(inv.total_cents) - Number(inv.paid_cents)
    }
  };
}

const QUOTE_STATUS = ['open', 'sent', 'accepted', 'declined', 'converted'] as const;
/** `quotes {status?, customer_id?}`: number, customer, car, lines, status (50, newest first); prices under the rule */
export async function quotes(ctx: Ctx, a: Row): Promise<ToolResult> {
  if (a.status != null && !(QUOTE_STATUS as readonly unknown[]).includes(a.status)) return badArgs(`status: ${QUOTE_STATUS.join(', ')}`);
  if (a.customer_id != null && !isUuid(a.customer_id)) return badArgs('customer_id: a uuid');
  let q = ctx.me.db.from('quotes').select(cols('quotes', ['id', 'number', 'customer_id', 'vehicle_id', 'vehicle_text', 'contact_name', 'items', 'notes',
    'status', 'job_id', 'valid_until', 'created_at', 'created_by'])).is('deleted_at', null);
  if (a.status) q = q.eq('status', a.status as string);
  if (a.customer_id) q = q.eq('customer_id', a.customer_id as string);
  const { rows: list, more } = capped(await rows(q.order('created_at', { ascending: false }).limit(51)), 50);
  const [who, cars] = await Promise.all([
    names(ctx, ids(list, 'customer_id')),
    ids(list, 'vehicle_id').length ? rows(ctx.me.db.from('vehicles').select(cols('vehicles', ['id', 'year', 'make', 'model'])).in('id', ids(list, 'vehicle_id'))) : []
  ]);
  await seen(ctx, 'quotes', sentOf(list, ['contact_name', 'vehicle_text', 'notes']));
  const money = prices(whoOf(ctx));
  return {
    model: {
      ok: true,
      quotes: list.map((x) => {
        const car = cars.find((v) => v.id === x.vehicle_id);
        return {
          id: x.id, number: x.number, status: x.status, customer: who.get(String(x.customer_id)) ?? x.contact_name ?? null, customer_id: x.customer_id,
          car: car ? carOf(car as { year?: number; make?: string; model?: string }) : x.vehicle_text ?? null, job_id: x.job_id, valid_until: x.valid_until,
          at: x.created_at, notes: x.notes,
          lines: ((x.items ?? []) as Row[]).map((l) => ({ what: l.description, qty: l.qty, ...(money ? { unit_cents: l.unit_cents } : {}) }))
        };
      }),
      ...(more ? { more: true } : {})
    }
  };
}

/** `money {month}`: the « Tableau de bord » figures of a month (`YYYY-MM` or a day of it) */
export async function money(ctx: Ctx, a: Row): Promise<ToolResult> {
  const m = a.month == null || a.month === '' ? monthOf(today()) : /^\d{4}-\d{2}$/.test(String(a.month)) ? `${a.month}-01` : a.month;
  if (!isDay(m)) return badArgs('month: YYYY-MM');
  return { model: { ok: true, ...(await rpc(ctx, 'dashboard', { p_month: monthOf(m) })) } };
}

/** `treasury {from, to}`: revenue and expenses, by category, the taxes to remit, the receipts kept */
export async function treasury(ctx: Ctx, a: Row): Promise<ToolResult> {
  const p = period(a);
  if (!p) return badArgs('from, to: YYYY-MM-DD, from before to');
  const [report, receipts] = await Promise.all([
    rpc(ctx, 'treasury_report', { p_from: p.from, p_to: p.to }),
    ctx.me.db.from('expenses').select('id', { count: 'exact', head: true }).gte('day', p.from).lte('day', p.to).is('deleted_at', null).not('receipt_id', 'is', null)
  ]);
  if (receipts.error) throw receipts.error;
  return { model: { ok: true, ...report, receipts: receipts.count ?? 0 } };
}

/** `coffre {from, to}`: what the Coffre received and spent, its balance and its stock's value (family and friends) */
export async function coffre(ctx: Ctx, a: Row): Promise<ToolResult> {
  const p = period(a);
  if (!p) return badArgs('from, to: YYYY-MM-DD, from before to');
  const r = await rpc(ctx, 'coffre_report', { p_from: p.from, p_to: p.to });
  return {
    model: {
      ok: true, from: p.from, to: p.to, received_cents: r.amount_cents, spent_cents: r.spent_cents, balance_cents: r.balance_cents,
      stock_cents: r.stock_cents, value_cents: r.value_cents, count: r.count,
      rows: ((r.rows ?? []) as Row[]).slice(0, 100).map((x) => ({ day: x.day, kind: x.kind, who: x.customer, amount_cents: x.amount_cents, work: x.work, jobs: x.job_numbers, by: x.by }))
    }
  };
}

/** `stock {text?, low?, pool?}`: items, quantities, minimum, cost / price, the last moves; the Coffre's pool for the
    owner or « Trésorerie » only */
export async function stock(ctx: Ctx, a: Row): Promise<ToolResult> {
  const pool = a.pool == null || a.pool === '' ? 'garage' : a.pool;
  if (pool !== 'garage' && pool !== 'coffre') return badArgs('pool: garage or coffre');
  if (pool === 'coffre' && !may.coffre(whoOf(ctx))) return refuse('not_allowed', 'The Coffre\'s stock is for the owner and « Trésorerie ».');
  let q = ctx.me.db.from('inventory_items').select(cols('inventory_items', ['id', 'name', 'sku', 'category', 'qty', 'min_qty', 'cost_cents', 'price_cents',
    'supplier', 'active', 'pool'], ['unit'])).eq('pool', pool).is('deleted_at', null);
  const text = str(a.text, 60);
  if (text) { const t = text.replace(/[,()*%\\]/g, ' ').trim(); q = q.or(`name.ilike.%${t}%,sku.ilike.%${t}%,category.ilike.%${t}%,supplier.ilike.%${t}%`); }
  let list = await rows(q.order('name').limit(200));
  if (a.low === true) list = list.filter((i) => i.min_qty != null && Number(i.qty) <= Number(i.min_qty));
  const { rows: items, more } = capped(list, 60);
  const moves = items.length ? await rows(ctx.me.db.from('inventory_moves').select(cols('inventory_moves', ['id', 'item_id', 'delta', 'reason', 'job_id', 'created_at']))
    .in('item_id', ids(items, 'id')).is('deleted_at', null).order('created_at', { ascending: false }).limit(60)) : [];
  return {
    model: {
      ok: true, pool,
      items: items.map((i) => ({
        ...modelOf('inventory_items', i), measure: i.unit ?? null, low: i.min_qty != null && Number(i.qty) <= Number(i.min_qty),
        last_moves: moves.filter((x) => x.item_id === i.id).slice(0, 5).map((x) => ({ delta: x.delta, reason: x.reason, at: x.created_at, job_id: x.job_id }))
      })),
      ...(more ? { more: true } : {})
    }
  };
}

const PERIOD = { from: { type: 'string', description: 'YYYY-MM-DD (default: the 1st of this month)' }, to: { type: 'string', description: 'YYYY-MM-DD (default today)' } };
export const TOOLS: Tool[] = [
  {
    name: 'invoices', pack: ['argent'],
    description: 'The invoices: number, customer, total, paid, due. Filters: status (draft, issued = not paid, paid, void), dates, customer.',
    params: { type: 'object', properties: { status: { type: 'string', enum: [...INVOICE_STATUS] }, ...PERIOD, customer_id: { type: 'string' } } },
    offered: () => true, run: invoices,
    status: (_a, lang) => (lang === 'en' ? 'Looking at the invoices…' : 'Je regarde les factures…')
  },
  {
    name: 'invoice', pack: ['argent'],
    description: 'One invoice: its lines, taxes, total, payments.',
    params: { type: 'object', properties: { invoice_id: { type: 'string' }, number: { type: 'integer' } } },
    offered: () => true, run: invoice
  },
  {
    name: 'quotes', pack: ['client'],
    description: 'The estimates: number, customer, car, lines, status.',
    params: { type: 'object', properties: { status: { type: 'string', enum: [...QUOTE_STATUS] }, customer_id: { type: 'string' } } },
    offered: () => true, run: quotes
  },
  {
    name: 'money', pack: ['argent'],
    description: 'The month\'s figures (« Tableau de bord »): revenue, taxes, collected, owed, jobs done / cancelled, km, the last 6 months.',
    params: { type: 'object', properties: { month: { type: 'string', description: 'YYYY-MM (default this month)' } } },
    offered: () => true, run: money,
    status: (_a, lang) => (lang === 'en' ? 'Adding up the month…' : 'Je fais les comptes du mois…')
  },
  {
    name: 'treasury', pack: ['argent'],
    description: 'The books of a period: revenue, expenses by category, profit, the GST (TPS) and QST (TVQ) to remit, receipts kept.',
    params: { type: 'object', properties: PERIOD },
    offered: () => true, run: treasury
  },
  {
    name: 'coffre', pack: ['argent'],
    description: 'The Coffre (family and friends, no taxes) for a period: received, spent, its balance and its stock\'s value.',
    params: { type: 'object', properties: PERIOD },
    offered: () => true, run: coffre
  },
  {
    name: 'stock', pack: ['stock'],
    description: 'The stock: items, quantities, minimum, cost and price, the last moves. Filters: words, `low` (at or under the minimum), pool (garage or coffre).',
    params: { type: 'object', properties: { text: { type: 'string' }, low: { type: 'boolean' }, pool: { type: 'string', enum: ['garage', 'coffre'] } } },
    offered: () => true, run: stock,
    status: (_a, lang) => (lang === 'en' ? 'Looking at the stock…' : 'Je regarde le stock…')
  }
];
