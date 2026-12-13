// Files with Muse (contract §7.3): a customer's file made or fixed (`propose_customer`: `sms_ok` only to false, a number
// only from the person's own raw question or typed on the card, never after a customer's words), a car (`propose_vehicle`,
// its VIN decoded), a note on a file (`propose_note`), an estimate at the list prices (`propose_quote`). Every insert's
// id is its step's op; every update carries its basis. Owner: E3.
import { fail } from '../../../_shared/http.ts';
import { adminDb } from '../../../_shared/db.ts';
import type { Tool } from '../registry.ts';
import type { CardLine, CardPlace, CardWarning } from '../../cards.ts';
import { defineKind, fileComing, opOf, propose, twoWords, type Step } from '../../actions.ts';
import { callFn } from '../../callfn.ts';
import { onePhone } from '../../words.ts';
import { serviceAsks, servicesOf, type ServiceLine } from '../book/moments.ts';
import { actionCard, againOnDeadlock, amber, gateFor, insertOnce, line, money, red, saidNames, updateOnce, type Shown } from './common.ts';
import { badArgs, isUuid, isDay, str, int, nameOf, carOf, last4 } from '../read/common.ts';

type Row = Record<string, any>;
/** « 514 555-1234 », as the app writes a number */
const phoneWords = (d: string): string => `${d.slice(0, 3)} ${d.slice(3, 6)}-${d.slice(6)}`;
/** 10 digits of a North-American number typed by the person, or null */
function digitsOf(v: unknown): string | null {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? d : null;
}
/** a place picked in the card's AddressField: an address on the map */
function placeOf(v: unknown): CardPlace | null {
  if (v == null) return null;
  const o = v as Row;
  const address = str(o.address, 200);
  if (!address || typeof o.lat !== 'number' || typeof o.lng !== 'number') fail('no_position', 'Choisis une adresse de la liste : elle doit être sur la carte.', 400);
  return { address, unit: str(o.unit, 20), postal_code: str(o.postal_code, 10), city: str(o.city, 80), lat: o.lat, lng: o.lng };
}

/* ———————————— propose_customer ———————————— */

/** the file's fields Muse may set (the number as 10 digits the server holds; `sms_ok` only to false) */
const CUSTOMER_FIELDS = ['first_name', 'last_name', 'company', 'lang', 'email', 'notes'] as const;
export interface CustomerArgs {
  customer_id: string | null;
  first_name?: string | null; last_name?: string | null; company?: string | null; lang?: 'fr' | 'en'; email?: string | null; notes?: string | null;
  /** 10 digits from the person's own question or typed on the card; null = to type on the card */
  phone?: string | null;
  sms_ok?: false;
  /** the file's address, picked on the card (undefined: not changed) */
  place?: CardPlace | null;
}
interface CustomerPreview extends Shown { before: Row | null; dupes: { id: string; name: string }[]; needs_phone: boolean }

/** the columns this proposal writes, as the screen writes them */
function customerPatch(a: CustomerArgs): Row {
  const out: Row = {};
  for (const k of CUSTOMER_FIELDS) if (a[k] !== undefined) out[k] = a[k];
  if (a.phone) out.phone = phoneWords(a.phone);
  if (a.sms_ok === false) out.sms_ok = false;
  if (a.place) Object.assign(out, { address: a.place.address, unit: a.place.unit, postal_code: a.place.postal_code, city: a.place.city, lat: a.place.lat, lng: a.place.lng });
  return out;
}
/** the other STOP cards of a group still waiting: cancelled (`error` 'group'), Muse's own table */
async function cancelGroup(id: string, group: string): Promise<{ ok: true } | { ok: false; code: string; error: string }> {
  const { error } = await adminDb().from('muse_actions').update({ status: 'cancelled', error: 'group', decided_at: new Date().toISOString() })
    .eq('kind', 'customer').eq('target->>group', group).neq('id', id).eq('status', 'proposed');
  return error ? { ok: false, code: 'server', error: error.message } : { ok: true };
}

export const CUSTOMER = defineKind<CustomerArgs, CustomerPreview>({
  kind: 'customer',
  async preview(a, x) {
    const fr = x.lang !== 'en';
    let before: Row | null = null;
    if (a.customer_id) {
      const { data, error } = await x.me.db.from('customers').select('id, first_name, last_name, company, lang, email, notes, phone, phone_digits, sms_ok, address, updated_at')
        .eq('id', a.customer_id).is('deleted_at', null).maybeSingle();
      if (error) throw error;
      if (!data) fail('not_found', 'Ce client n’existe plus (ou tu n’y as pas accès).', 404);
      before = data as Row;
    }
    const lines: CardLine[] = [];
    const label: Record<string, string> = fr
      ? { first_name: 'Prénom', last_name: 'Nom', company: 'Entreprise', lang: 'Langue', email: 'Courriel', notes: 'Notes' }
      : { first_name: 'First name', last_name: 'Last name', company: 'Company', lang: 'Language', email: 'Email', notes: 'Notes' };
    for (const k of CUSTOMER_FIELDS) if (a[k] !== undefined) lines.push(line(label[k], before?.[k] ?? null, (a[k] as string | null) ?? null));
    const warnings: CardWarning[] = [];
    if (a.phone !== undefined) {
      lines.push(line(fr ? 'Cellulaire' : 'Cell', before?.phone_digits ? `…${last4(before.phone_digits)}` : null, a.phone ? `…${last4(a.phone)}` : null));
      if (before?.phone_digits && a.phone && a.phone !== before.phone_digits) {
        warnings.push(amber(fr ? 'Ses liens seront fermés et ce qu’il a signé en ligne effacé.' : 'Their links will be closed and what they signed online erased.'));
      }
    }
    if (a.sms_ok === false) lines.push(line(fr ? 'Textos' : 'Texts', fr ? 'oui' : 'yes', fr ? 'non' : 'no'));
    if (a.place !== undefined) lines.push(line(fr ? 'Adresse' : 'Address', before?.address ? (fr ? 'au dossier' : 'on file') : null, a.place ? a.place.address : null));
    // « Déjà au dossier : … (même numéro) »
    const dupes: { id: string; name: string }[] = [];
    if (a.phone) {
      const { data, error } = await x.me.db.from('customers').select('id, first_name, last_name, company').eq('phone_digits', a.phone).is('deleted_at', null).limit(3);
      if (error) throw error;
      for (const r of (data ?? []) as Row[]) if (r.id !== a.customer_id) dupes.push({ id: r.id, name: nameOf(r) });
    }
    for (const d of dupes) warnings.push(amber(fr ? `Déjà au dossier : ${d.name} (même numéro)` : `Already on file: ${d.name} (same number)`));
    if (!a.customer_id && !a.first_name && !a.last_name && !a.company) warnings.push(red(fr ? 'Il faut un nom.' : 'A name is needed.'));
    if (!lines.length) fail('bad_args', 'Rien à changer.');
    const name = before ? nameOf(before) : nameOf({ first_name: a.first_name, last_name: a.last_name, company: a.company });
    // ERRATA 101 (a): his file has a coming appointment and so has a file of that number: the number will then have two
    // (said with their days, beside « Déjà au dossier »; a person may still confirm)
    if (a.customer_id && a.phone && a.phone !== before?.phone_digits && dupes.length) {
      const mine = await fileComing(a.customer_id);
      for (const d of mine ? dupes : []) {
        const theirs = await fileComing(d.id);
        if (theirs) { warnings.push(amber(twoWords('number', [{ when: mine!, who: name }, { when: theirs, who: d.name }], fr ? 'fr' : 'en'))); break; }
      }
    }
    return { preview: { title: a.customer_id ? (fr ? `Modifier la fiche de ${name}` : `Change ${name}’s file`) : (fr ? `Nouveau client : ${name}` : `New customer: ${name}`),
      lines, warnings, before, dupes, needs_phone: a.phone === null, said: saidNames(name, ...dupes.map((d) => d.name)) }, basis: before?.updated_at ?? null };
  },
  async basis(p, x) {
    if (!p.args.customer_id) return null;
    const { data, error } = await x.me.db.from('customers').select('updated_at').eq('id', p.args.customer_id).maybeSingle();
    if (error) throw error;
    return data?.updated_at === p.basis ? null : (x.lang === 'en' ? 'Someone changed this file meanwhile.' : 'Quelqu’un a changé cette fiche entre-temps.');
  },
  steps(p, x) {
    const a = p.args;
    const patch = customerPatch(a);
    const out: Step[] = [{ name: 'customer', run: async (op) => {
      const r = a.customer_id
        // ERRATA 100: a new position re-plans his appointments' blocks after the row (againOnDeadlock)
        ? await againOnDeadlock(() => updateOnce(x.db, 'customers', a.customer_id!, patch, p.basis as string | null))
        : await insertOnce(x.db, 'customers', { id: op, lang: 'fr', sms_ok: true, card_on_file: false, ...patch });
      return r.ok ? { ok: true, rows: { customers: [r.row] }, target: { customer_id: String(r.row.id) } } : r;
    } }];
    // a STOP card (§21.5): one per owner taking the texts, one group; the first « Confirmer » cancels the others
    if (p.target.group) out.push({ name: 'group', run: () => cancelGroup(p.id, p.target.group as string) });
    // the GoHighLevel contact when the name or the number changed (as the app does; nothing is sent to the customer)
    if (['first_name', 'last_name', 'company', 'phone'].some((k) => k in patch)) {
      out.push({ name: 'contact', run: async () => {
        try { await callFn(x.me.jwt, 'conversation', { action: 'contact', customer_id: a.customer_id ?? await opOf(p.id, 'customer') }, 20000); }
        catch { /* made again at the next change of the file */ }
        return { ok: true };
      } });
    }
    return out;
  },
  undo: (p) => {
    const b = p.preview.before;
    if (!p.args.customer_id || !b) return null;
    const back: Row = { customer_id: p.args.customer_id };
    for (const k of CUSTOMER_FIELDS) if (p.args[k] !== undefined) back[k] = b[k] ?? null;
    return Object.keys(back).length > 1 ? { kind: 'customer', args: back } : null;
  },
  // a number or the « textos » switch after a customer's words: never (§10.4; the STOP card is made by code, E7)
  never_tainted: (a) => a.phone !== undefined || a.sms_ok !== undefined,
  may: gateFor('propose_customer'),
  card: (p) => actionCard(p, { ...p.preview, place: p.args.place !== undefined ? { required: !p.args.customer_id, prefill: null, picked: p.args.place ?? null } : null }),
  async revise(p, patch) {
    const a = { ...p.args };
    if (patch.place !== undefined) a.place = placeOf(patch.place);
    const f = patch.fields as Row | undefined;
    if (f?.phone !== undefined) {
      const d = digitsOf(f.phone);
      if (f.phone && !d) fail('phone', 'Ce numéro n’est pas complet.', 400);
      a.phone = d;
    }
    for (const k of ['first_name', 'last_name', 'company'] as const) if (f?.[k] !== undefined) a[k] = str(f[k], 80);
    if (f?.lang === 'fr' || f?.lang === 'en') a.lang = f.lang;
    return a;
  }
});
export const proposeCustomer: Tool = {
  name: 'propose_customer', pack: ['reserver'],
  description: 'Propose une fiche client : nouvelle (sans customer_id) ou à corriger (customer_id) — first_name, last_name, company, lang, email, notes ; phone « from_question » = le numéro que la personne a écrit ; sms_ok false = ne plus texter ; place: true = l’adresse se choisit sur la carte.',
  params: { type: 'object', properties: {
    customer_id: { type: 'string' }, first_name: { type: 'string' }, last_name: { type: 'string' }, company: { type: 'string' },
    lang: { type: 'string', enum: ['fr', 'en'] }, phone: { type: 'string', enum: ['from_question'] }, email: { type: 'string' }, notes: { type: 'string' },
    sms_ok: { type: 'boolean' }, place: { type: 'boolean' } } },
  offered: () => true,
  async run(ctx, args) {
    // Muse never turns texts back on (§7.3, S6); a number is never one the model writes
    if (args.sms_ok === true || (args.phone !== undefined && args.phone !== 'from_question') || (args.customer_id != null && !isUuid(args.customer_id))
      || (args.lang !== undefined && args.lang !== 'fr' && args.lang !== 'en')) {
      return badArgs('Arguments : customer_id (pour corriger), first_name, last_name, company, lang (fr | en), email, notes, phone « from_question », sms_ok false (jamais true), place: true.');
    }
    const a: CustomerArgs = { customer_id: isUuid(args.customer_id) ? String(args.customer_id) : null };
    for (const k of CUSTOMER_FIELDS) if (args[k] !== undefined) (a as Row)[k] = k === 'lang' ? args[k] : str(args[k], k === 'notes' ? 2000 : 120);
    if (args.phone === 'from_question') a.phone = onePhone(ctx.question.text);
    if (args.sms_ok === false) a.sms_ok = false;
    if (args.place === true) a.place = null;
    return propose(ctx, CUSTOMER, a, a.customer_id ? { customer_id: a.customer_id } : {});
  }
};

/* ———————————— propose_vehicle ———————————— */

const VEHICLE_FIELDS = ['year', 'make', 'model', 'vin', 'plate', 'odometer_km', 'last_oil_on'] as const;
export interface VehicleArgs {
  customer_id: string; vehicle_id: string | null;
  year?: number | null; make?: string | null; model?: string | null; vin?: string | null; plate?: string | null; odometer_km?: number | null; last_oil_on?: string | null;
}
interface VehiclePreview extends Shown { before: Row | null; values: Row }
export const VEHICLE = defineKind<VehicleArgs, VehiclePreview>({
  kind: 'vehicle',
  async preview(a, x) {
    const fr = x.lang !== 'en';
    let before: Row | null = null;
    if (a.vehicle_id) {
      const { data, error } = await x.me.db.from('vehicles').select('id, customer_id, year, make, model, vin, plate, odometer_km, last_oil_on, updated_at').eq('id', a.vehicle_id).is('deleted_at', null).maybeSingle();
      if (error) throw error;
      if (!data) fail('not_found', 'Cette auto n’est plus au dossier.', 404);
      before = data as Row;
    }
    const values: Row = {};
    for (const k of VEHICLE_FIELDS) if (a[k] !== undefined) values[k] = a[k];
    const warnings: CardWarning[] = [];
    // the VIN read by the app's own decoder (`vin`): what it says fills what was not said
    if (a.vin && (!a.make || !a.model || !a.year)) {
      try {
        const d = (await callFn(x.me.jwt, 'vin', { vin: a.vin }, 15000)).vehicle as Row | undefined;
        if (d) for (const k of ['year', 'make', 'model'] as const) if (values[k] == null && d[k] != null) values[k] = d[k];
      } catch { warnings.push(amber(fr ? 'Le VIN n’a pas pu être lu.' : 'The VIN could not be read.')); }
    }
    const label: Record<string, string> = fr
      ? { year: 'Année', make: 'Marque', model: 'Modèle', vin: 'VIN', plate: 'Plaque', odometer_km: 'Km', last_oil_on: 'Dernier changement d’huile' }
      : { year: 'Year', make: 'Make', model: 'Model', vin: 'VIN', plate: 'Plate', odometer_km: 'Km', last_oil_on: 'Last oil change' };
    const lines = Object.keys(values).map((k) => line(label[k], before?.[k] != null ? String(before[k]) : null, values[k] != null ? String(values[k]) : null));
    if (!lines.length) fail('bad_args', 'Rien à changer.');
    const title = carOf((before ?? values) as Row) || (fr ? 'l’auto' : 'the car');
    return { preview: { title: a.vehicle_id ? (fr ? `Modifier ${title}` : `Change ${title}`) : (fr ? `Ajouter ${title}` : `Add ${title}`), lines, warnings, before, values },
      basis: before?.updated_at ?? null };
  },
  async basis(p, x) {
    if (!p.args.vehicle_id) return null;
    const { data, error } = await x.me.db.from('vehicles').select('updated_at').eq('id', p.args.vehicle_id).maybeSingle();
    if (error) throw error;
    return data?.updated_at === p.basis ? null : (x.lang === 'en' ? 'Someone changed this car meanwhile.' : 'Quelqu’un a changé cette auto entre-temps.');
  },
  steps: (p, x) => [{ name: 'vehicle', run: async (op) => {
    const a = p.args, v = p.preview.values;
    const r = a.vehicle_id ? await updateOnce(x.db, 'vehicles', a.vehicle_id, v, p.basis as string | null)
      : await insertOnce(x.db, 'vehicles', { id: op, customer_id: a.customer_id, ...v });
    return r.ok ? { ok: true, rows: { vehicles: [r.row] }, target: { vehicle_id: String(r.row.id) } } : r;
  } }],
  undo: (p) => {
    const b = p.preview.before;
    if (!p.args.vehicle_id || !b) return null;
    const back: Row = { customer_id: p.args.customer_id, vehicle_id: p.args.vehicle_id };
    for (const k of Object.keys(p.preview.values)) back[k] = b[k] ?? null;
    return { kind: 'vehicle', args: back };
  },
  never_tainted: false,
  may: gateFor('propose_vehicle'),
  card: (p) => actionCard(p, p.preview)
});
export const proposeVehicle: Tool = {
  name: 'propose_vehicle', pack: ['reserver'],
  description: 'Propose une auto au dossier d’un client (customer_id), nouvelle ou à corriger (vehicle_id) : year, make, model, vin (lu par le décodeur), plate, odometer_km, last_oil_on (YYYY-MM-DD).',
  params: { type: 'object', required: ['customer_id'], properties: {
    customer_id: { type: 'string' }, vehicle_id: { type: 'string' }, year: { type: 'integer' }, make: { type: 'string' }, model: { type: 'string' },
    vin: { type: 'string' }, plate: { type: 'string' }, odometer_km: { type: 'integer' }, last_oil_on: { type: 'string' } } },
  offered: () => true,
  async run(ctx, args) {
    const year = args.year == null ? undefined : int(args.year);
    const km = args.odometer_km == null ? undefined : int(args.odometer_km);
    const vin = args.vin == null ? undefined : str(args.vin, 17);
    if (!isUuid(args.customer_id) || (args.vehicle_id != null && !isUuid(args.vehicle_id)) || year === null || (year != null && (year < 1900 || year > 2100))
      || km === null || (km != null && (km < 0 || km > 2_000_000)) || (vin != null && !/^[A-HJ-NPR-Z0-9]{17}$/i.test(vin))
      || (args.last_oil_on != null && !isDay(args.last_oil_on))) {
      return badArgs('Arguments : customer_id, vehicle_id (pour corriger), year, make, model, vin (17 caractères), plate, odometer_km, last_oil_on (YYYY-MM-DD).');
    }
    const a: VehicleArgs = { customer_id: String(args.customer_id), vehicle_id: isUuid(args.vehicle_id) ? String(args.vehicle_id) : null };
    if (year !== undefined) a.year = year;
    if (args.make !== undefined) a.make = str(args.make, 40);
    if (args.model !== undefined) a.model = str(args.model, 40);
    if (vin !== undefined) a.vin = vin ? vin.toUpperCase() : null;
    if (args.plate !== undefined) a.plate = str(args.plate, 12);
    if (km !== undefined) a.odometer_km = km;
    if (args.last_oil_on !== undefined) a.last_oil_on = args.last_oil_on == null ? null : String(args.last_oil_on);
    return propose(ctx, VEHICLE, a, { customer_id: a.customer_id, ...(a.vehicle_id ? { vehicle_id: a.vehicle_id } : {}) });
  }
};

/* ———————————— propose_note ———————————— */

export interface NoteArgs { customer_id: string; body: string | null; remind_on: string | null; note_id: string | null }
export const NOTE = defineKind<NoteArgs, Shown>({
  kind: 'note',
  async preview(a, x) {
    const { data: cu, error } = await x.me.db.from('customers').select('id, first_name, last_name, company').eq('id', a.customer_id).is('deleted_at', null).maybeSingle();
    if (error) throw error;
    if (!cu) fail('not_found', 'Ce client n’existe plus (ou tu n’y as pas accès).', 404);
    const fr = x.lang !== 'en';
    if (a.note_id) return { preview: { title: fr ? `Note de ${nameOf(cu)} : faite` : `${nameOf(cu)}’s note: done`, lines: [], warnings: [], said: saidNames(nameOf(cu)) }, basis: null };
    return { preview: { title: fr ? `Note au dossier de ${nameOf(cu)}` : `Note on ${nameOf(cu)}’s file`,
      lines: [line('Note', null, a.body), ...(a.remind_on ? [line(fr ? 'Rappel' : 'Reminder', null, a.remind_on)] : [])], warnings: [], said: saidNames(nameOf(cu)) }, basis: null };
  },
  basis: async () => null,
  steps: (p, x) => [p.args.note_id
    ? { name: 'done', run: async () => {
      const r = await updateOnce(x.db, 'customer_notes', p.args.note_id!, { done_at: new Date().toISOString() }, null, (row) => row.done_at != null);
      return r.ok ? { ok: true, rows: { customer_notes: [r.row] } } : r;
    } }
    : { name: 'note', run: async (op) => {
      const r = await insertOnce(x.db, 'customer_notes', { id: op, customer_id: p.args.customer_id, body: p.args.body, remind_on: p.args.remind_on });
      return r.ok ? { ok: true, rows: { customer_notes: [r.row] } } : r;
    } }],
  // « marquer fait »: the note made by this proposal (its id is the step's op, kept in the rows)
  undo: (p) => {
    const id = ((p.result as Row | null)?.rows?.customer_notes?.[0]?.id ?? null) as string | null;
    return !p.args.note_id && id ? { kind: 'note', args: { customer_id: p.args.customer_id, body: null, remind_on: null, note_id: id } } : null;
  },
  never_tainted: false,
  may: gateFor('propose_note'),
  card: (p) => actionCard(p, p.preview)
});
export const proposeNote: Tool = {
  name: 'propose_note', pack: ['changer'],
  description: 'Propose une note au dossier d’un client (customer_id) : body, et un rappel (remind_on, YYYY-MM-DD).',
  params: { type: 'object', required: ['customer_id', 'body'], properties: { customer_id: { type: 'string' }, body: { type: 'string' }, remind_on: { type: 'string' } } },
  offered: () => true,
  async run(ctx, args) {
    const body = str(args.body, 4000);
    if (!isUuid(args.customer_id) || !body || (args.remind_on != null && !isDay(args.remind_on))) return badArgs('Arguments : customer_id, body, remind_on (YYYY-MM-DD).');
    return propose(ctx, NOTE, { customer_id: String(args.customer_id), body, remind_on: args.remind_on == null ? null : String(args.remind_on), note_id: null }, { customer_id: String(args.customer_id) });
  }
};

/* ———————————— propose_quote ———————————— */

export interface QuoteArgs { customer_id: string; vehicle_id: string | null; services: ServiceLine[]; notes: string | null }
export const QUOTE = defineKind<QuoteArgs, Shown & { lang: 'fr' | 'en' }>({
  kind: 'quote',
  async preview(a, x) {
    const { data: cu, error } = await x.me.db.from('customers').select('id, first_name, last_name, company, lang').eq('id', a.customer_id).is('deleted_at', null).maybeSingle();
    if (error) throw error;
    if (!cu) fail('not_found', 'Ce client n’existe plus (ou tu n’y as pas accès).', 404);
    const fr = x.lang !== 'en';
    const priced = a.services.every((l) => l.unit_cents != null);
    const total = a.services.reduce((t, l) => t + Math.round(l.qty * (l.unit_cents ?? 0)), 0);
    return { preview: {
      title: fr ? `Estimation pour ${nameOf(cu)}` : `Estimate for ${nameOf(cu)}`,
      lines: [...a.services.map((l) => line(l.name, null, [`× ${l.qty}`, l.unit_cents != null ? money(l.unit_cents, x.lang) : null].filter(Boolean).join(' · '))),
        ...(priced ? [line('Total', null, `${money(total, x.lang)} + tx`)] : [])],
      warnings: [], lang: cu.lang === 'en' ? 'en' : 'fr', said: saidNames(nameOf(cu))
    }, basis: null };
  },
  basis: async () => null,
  steps: (p, x) => [{ name: 'quote', run: async (op) => {
    const a = p.args;
    const items = a.services.map((l) => ({ kind: 'service', description: l.name, qty: l.qty, unit_cents: l.unit_cents ?? 0, taxable: l.taxable, service_id: l.service_id, duration_min: l.duration_min }));
    const r = await insertOnce(x.db, 'quotes', { id: op, customer_id: a.customer_id, vehicle_id: a.vehicle_id, items, notes: a.notes, status: 'open', lang: p.preview.lang });
    return r.ok ? { ok: true, rows: { quotes: [r.row] } } : r;
  } }],
  undo: null,
  never_tainted: false,
  may: gateFor('propose_quote'),
  card: (p) => actionCard(p, p.preview)
});
export const proposeQuote: Tool = {
  name: 'propose_quote', pack: ['stock'],
  description: 'Propose une estimation pour un client (customer_id), son auto (vehicle_id), des services aux prix de la liste (items [{ service_id | words, qty }]), des notes.',
  params: { type: 'object', required: ['customer_id', 'items'], properties: {
    customer_id: { type: 'string' }, vehicle_id: { type: 'string' }, items: { type: 'array', items: { type: 'object' } }, notes: { type: 'string' } } },
  offered: () => true,
  async run(ctx, args) {
    const asks = serviceAsks(args.items);
    if (!isUuid(args.customer_id) || !asks || !asks.length || (args.vehicle_id != null && !isUuid(args.vehicle_id))) {
      return badArgs('Arguments : customer_id, vehicle_id, items [{ service_id | words, qty }], notes.');
    }
    const sv = await servicesOf(ctx.me, asks, ctx.lang);
    if (sv.unknown.length) return badArgs(`Service inconnu : ${sv.unknown.join(', ')}. Les services : ${sv.names.join(', ')}.`);
    const a: QuoteArgs = { customer_id: String(args.customer_id), vehicle_id: isUuid(args.vehicle_id) ? String(args.vehicle_id) : null, services: sv.lines, notes: str(args.notes, 2000) };
    return propose(ctx, QUOTE, a, { customer_id: a.customer_id });
  }
};
