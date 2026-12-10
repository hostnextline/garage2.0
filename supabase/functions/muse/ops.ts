// The op of each step of « Confirmer » (contract §8.2.4): UUID version 5 (RFC 4122 §4.3, SHA-1) of "<proposal_id>:<step>"
// in Muse's namespace. The same proposal and step always give the same op, so a step tried again (two taps, two devices,
// a stuck claim taken again) is done once: an RPC gets it as `p_op` (op_begin / op_done answer the stored result), an
// insert as its row id (upsert that ignores duplicates), a function call (notify, conversation) as its `op`.
// NEVER change NS_MUSE: every op already recorded would stop matching. No import: the app's unit tests read this file.

export const NS_MUSE = 'b1d5a0c2-7f3e-5c4b-9a61-6d7573650031';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** the name-based UUID, version 5 (SHA-1), of `name` (UTF-8) in `namespace` (RFC 4122 §4.3) */
export async function uuidV5(namespace: string, name: string): Promise<string> {
  if (!UUID.test(namespace)) throw new Error('uuidV5: the namespace is not a uuid');
  const ns = namespace.replace(/-/g, '');
  const text = new TextEncoder().encode(name);
  const data = new Uint8Array(16 + text.length);
  for (let i = 0; i < 16; i++) data[i] = parseInt(ns.slice(2 * i, 2 * i + 2), 16);
  data.set(text, 16);
  const b = new Uint8Array(await crypto.subtle.digest('SHA-1', data)).slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50;   // version 5
  b[8] = (b[8] & 0x3f) | 0x80;   // variant RFC 4122
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** the op of one step (« job », « item:2 », « text »…) of a proposal; the id is read in lower case (as Postgres writes it) */
export async function opOf(proposal: string, step: string): Promise<string> {
  if (!UUID.test(proposal)) throw new Error('opOf: the proposal is not a uuid');
  if (!step) throw new Error('opOf: no step');
  return uuidV5(NS_MUSE, `${proposal.toLowerCase()}:${step}`);
}
