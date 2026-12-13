// Which columns a tool reads (contract §7.0 « Columns », §12): every tool selects an explicit list (never `select *`), in
// two parts: `model` (may reach Meta, then scrub.ts) and `card` (to the app only: numbers, addresses, positions the card
// shows from them). A column in neither list is never read by Muse. `activity.data` keeps only the keys of its entity's
// `model` list. Tested in src/features/muse/muse-server.test.ts: no column §7.0 forbids is in any `model` list.
// Owner: E1. No import: the app's unit tests read this file.

export type Entity =
  | 'customers' | 'vehicles' | 'jobs' | 'job_items' | 'invoices' | 'payments' | 'messages' | 'trips' | 'positions'
  | 'staff' | 'trucks' | 'shifts' | 'quotes' | 'customer_notes' | 'activity' | 'incoming_calls' | 'incoming_texts'
  | 'services' | 'inventory_items' | 'inventory_moves' | 'expenses' | 'engine_specs' | 'settings';

export interface Columns { model: readonly string[]; card: readonly string[] }

/** the columns Muse reads, per table (the database's names) */
export const COLUMNS: Readonly<Record<Entity, Columns>> = {
  // the 3 first characters of `postal_code` go as « secteur », the last 4 digits of `phone_digits` as « last4 »: both
  // computed on the server from the card part
  customers: {
    model: ['id', 'first_name', 'last_name', 'company', 'lang', 'city', 'notes', 'card_on_file', 'no_shows', 'sms_ok', 'created_at', 'updated_at', 'created_by'],
    card: ['phone', 'phone_digits', 'email', 'address', 'unit', 'postal_code', 'lat', 'lng']
  },
  vehicles: {
    model: ['id', 'customer_id', 'year', 'make', 'model', 'trim', 'engine', 'displacement', 'cylinders', 'fuel', 'drive', 'vin', 'plate',
      'odometer_km', 'color', 'tire_size', 'spec_key', 'notes', 'oil_followup', 'last_oil_on', 'created_at', 'updated_at', 'created_by'],
    card: []
  },
  jobs: {
    model: ['id', 'number', 'customer_id', 'vehicle_id', 'day', 'block', 'truck_id', 'truck_pinned', 'stop_order', 'eta_min', 'travel_min',
      'duration_min', 'status', 'problem', 'notes', 'card_on_file', 'lost_cents', 'lost_reason', 'started_at', 'arrived_at', 'finished_at',
      'cancelled_at', 'pay_later', 'pay_later_reason', 'waiver_signed_at', 'confirm_sent_at', 'source', 'quote_id', 'estimate_signed_at',
      'estimate_cents', 'forced', 'coffre_id', 'manual_order', 'odometer_km', 'needs_machine', 'vehicle_kind', 'win_start', 'win_end',
      'win_flex', 'eta_measured', 'arrive_at', 'told_day', 'told_start', 'told_end', 'told_at', 'told_how', 'hand_at', 'via',
      'created_at', 'updated_at', 'created_by'],
    card: ['address', 'unit', 'postal_code', 'lat', 'lng', 'web_contact']
  },
  job_items: {
    model: ['id', 'job_id', 'kind', 'service_id', 'item_id', 'description', 'qty', 'unit_cents', 'taxable', 'duration_min', 'status',
      'answered_at', 'answered_via', 'note', 'sort', 'created_at', 'updated_at', 'created_by'],
    card: []
  },
  invoices: {
    model: ['id', 'job_id', 'customer_id', 'number', 'status', 'issued_at', 'due_on', 'lines', 'taxes_on', 'subtotal_cents', 'taxable_cents',
      'tps_cents', 'tvq_cents', 'total_cents', 'paid_cents', 'lang', 'notes', 'sent_at', 'voided_at', 'void_reason', 'created_at', 'updated_at'],
    card: []
  },
  payments: {
    model: ['id', 'invoice_id', 'job_id', 'amount_cents', 'method', 'paid_at', 'reference', 'note', 'created_at', 'created_by'],
    card: []
  },
  messages: {
    model: ['id', 'job_id', 'quote_id', 'customer_id', 'staff_id', 'kind', 'channel', 'body', 'status', 'error', 'created_at', 'created_by'],
    card: ['to_addr']
  },
  // a trip's road and destination are positions: to the card only (§0.6 H1)
  trips: {
    model: ['id', 'job_id', 'staff_id', 'kind', 'status', 'started_at', 'ended_at', 'eta_at', 'km', 'minutes', 'sms_status'],
    card: ['route', 'dest_lat', 'dest_lng']
  },
  positions: { model: [], card: ['id', 'lat', 'lng', 'accuracy_m', 'heading', 'speed_kmh', 'job_id', 'at'] },
  staff: { model: ['id', 'full_name', 'short_name', 'roles', 'active', 'color', 'lang', 'last_seen_at'], card: [] },
  // a vehicle's start is a place (label, address, position): to the card only
  trucks: { model: ['id', 'name', 'driver_id', 'active', 'color', 'plate', 'sort', 'tire_machine'], card: ['start'] },
  shifts: { model: ['id', 'staff_id', 'started_at', 'ended_at', 'fixed_by', 'fixed_at'], card: [] },
  quotes: {
    model: ['id', 'number', 'customer_id', 'vehicle_id', 'vehicle_text', 'contact_name', 'items', 'notes', 'status', 'job_id', 'lang',
      'valid_until', 'created_at', 'updated_at', 'created_by'],
    card: ['contact_phone']
  },
  customer_notes: { model: ['id', 'customer_id', 'body', 'remind_on', 'done_at', 'created_at', 'updated_at', 'created_by'], card: [] },
  activity: { model: ['id', 'at', 'actor', 'entity', 'entity_id', 'action', 'data', 'via'], card: [] },
  incoming_calls: { model: ['id', 'name', 'at'], card: ['phone'] },
  incoming_texts: { model: ['id', 'name', 'body', 'at'], card: ['phone'] },
  services: {
    model: ['id', 'name_fr', 'name_en', 'category', 'price_cents', 'duration_min', 'taxable', 'is_promo', 'promo_until', 'includes', 'active',
      'sort', 'needs', 'needs_machine', 'updated_at'],
    card: []
  },
  // `unit` (« L », « pièce ») shares its name with an address's unit, which the scrub drops at any depth: a tool sends it
  // as `measure`, read from the card part
  inventory_items: {
    model: ['id', 'name', 'sku', 'category', 'qty', 'min_qty', 'cost_cents', 'price_cents', 'supplier', 'notes', 'active', 'pool', 'updated_at'],
    card: ['unit']
  },
  inventory_moves: { model: ['id', 'item_id', 'delta', 'reason', 'job_id', 'note', 'created_at', 'created_by'], card: [] },
  expenses: {
    model: ['id', 'day', 'vendor', 'category', 'description', 'subtotal_cents', 'tps_cents', 'tvq_cents', 'total_cents', 'method', 'truck_id',
      'notes', 'created_at', 'created_by'],
    card: []
  },
  engine_specs: { model: ['id', 'key', 'year', 'make', 'model', 'engine', 'data', 'confirmed_at'], card: [] },
  // the garage's settings: `maps` never; `booking.home` / `booking.return_phone` are dropped by the scrub's deny keys
  settings: { model: ['company', 'taxes', 'booking', 'billing', 'messages', 'role_rights', 'appearance', 'expense_categories', 'updated_at'], card: [] }
};

/** §7.0 « Never in a model list » (and §12), plus this file's own stricter choices: the test reads it */
export const NEVER_MODEL: Readonly<Partial<Record<Entity, readonly string[]>>> = {
  customers: ['phone', 'phone_digits', 'email', 'address', 'unit', 'postal_code', 'lat', 'lng'],
  jobs: ['address', 'unit', 'postal_code', 'lat', 'lng', 'web_contact', 'waiver_attachment', 'estimate_attachment'],
  job_items: ['answer_attachment'],
  trips: ['route', 'dest_lat', 'dest_lng', 'dest_label', 'token_hash'],
  positions: ['lat', 'lng', 'accuracy_m', 'heading', 'speed_kmh'],
  messages: ['to_addr', 'provider_ref'],
  staff: ['email', 'phone'],
  payments: ['stripe_session'],
  quotes: ['contact_phone'],
  trucks: ['start'],
  incoming_calls: ['phone'],
  incoming_texts: ['phone'],
  expenses: ['receipt_id'],
  settings: ['maps']
};

/** the PostgREST `select` of a table: its model columns, and its card columns when the card needs them */
export function selectOf(entity: Entity, withCard = false): string {
  const c = COLUMNS[entity];
  return (withCard ? [...c.model, ...c.card] : [...c.model]).join(',');
}

function pick(row: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (Object.hasOwn(row, k)) out[k] = row[k];
  return out;
}

/** a row's part that may reach Meta (only its model columns; `activity.data` cut, below) */
export function modelOf(entity: Entity, row: Record<string, unknown>): Record<string, unknown> {
  const out = pick(row, COLUMNS[entity].model);
  if (entity === 'activity' && Object.hasOwn(out, 'data')) out.data = cutActivity(String(row.entity ?? ''), row.data);
  return out;
}

/** a row's part for the app's card only */
export function cardOf(entity: Entity, row: Record<string, unknown>): Record<string, unknown> {
  return pick(row, COLUMNS[entity].card);
}

const isEntity = (s: string): s is Entity => Object.hasOwn(COLUMNS, s);

/** `activity.data` (`{column: [old, new]}`, every changed column, numbers included) cut to the keys of that entity's
    model list; an entity Muse does not know keeps nothing */
export function cutActivity(entity: string, data: unknown): Record<string, unknown> | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (!isEntity(entity)) return {};
  return pick(data as Record<string, unknown>, COLUMNS[entity].model.filter((k) => k !== 'data'));
}
