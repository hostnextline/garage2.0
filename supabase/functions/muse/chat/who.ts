// Who a conversation's number is (contract §21.2), read AS THE PERSON who opened it (RLS: a mechanic sees only the
// customers of his jobs): no file → a number with no file (the owner only, the conversation function's rule); one → that
// customer; two or more → the `who` card « C'est qui ? » (names only, never a number) and NOTHING is drafted or booked
// before the pick. Owner: E7.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';
import type { WhoCard } from '../cards.ts';

/** a customer's file as the chats read it (the number and the position stay on the server: never to Meta) */
export interface ChatFile {
  id: string; first_name: string | null; last_name: string | null; company: string | null; lang: 'fr' | 'en';
  phone: string | null; sms_ok: boolean; lat: number | null; lng: number | null; updated_at: string;
}
const COLS = 'id, first_name, last_name, company, lang, phone, sms_ok, lat, lng, updated_at';

/** the 10 digits of a North-American number (« +1 514 555-1234 » → 5145551234); null when it is not one */
export function digitsOf(phone: string | null | undefined): string | null {
  let d = String(phone ?? '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  return d.length === 10 ? d : null;
}

/** the files that hold this number, as `db`'s person sees them (at most 10: a « C'est qui ? » longer than that helps nobody) */
export async function filesOf(db: SupabaseClient, digits: string): Promise<ChatFile[]> {
  const { data, error } = await db.from('customers').select(COLS).eq('phone_digits', digits).is('deleted_at', null)
    .order('created_at', { ascending: true }).limit(10);
  if (error) throw error;
  return (data ?? []) as ChatFile[];
}
/** one file, as `db`'s person sees it; null = gone or not theirs */
export async function fileOf(db: SupabaseClient, id: string): Promise<ChatFile | null> {
  const { data, error } = await db.from('customers').select(COLS).eq('id', id).is('deleted_at', null).maybeSingle();
  if (error) throw error;
  return (data as ChatFile | null) ?? null;
}

/** « Marc Tremblay », a company, or the first name alone */
export function nameOf(f: Pick<ChatFile, 'first_name' | 'last_name' | 'company'>): string {
  return [f.first_name, f.last_name].map((x) => String(x ?? '').trim()).filter(Boolean).join(' ') || String(f.company ?? '').trim();
}

/** « Ce numéro est à plusieurs clients : c'est qui ? »: one button per name, no number */
export function whoCard(files: readonly ChatFile[]): WhoCard {
  return { type: 'who', people: files.map((f) => ({ customer_id: f.id, name: nameOf(f) })) };
}
