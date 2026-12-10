// What the pilot tells the owners (contract §21.5): a hand-off « Muse te laisse ce texto : {raison} », a booking « Muse a
// réservé {nom} : {moment} », on the devices of the owners who take the texts — never in « Essai ». The tag `texto-<number>`
// is the one `ring` uses: a tap opens that number's conversation, where the A draft waits. The garage's signing keys are
// the ones `ring` made (`secrets.vapid_*`): read only, never created here. A device answering 404 / 410 is forgotten, as
// `ring` does. Never an error for the run: the push is a courtesy. Owner: E7.
import { adminDb } from '../../_shared/db.ts';
import { sendPush, type Vapid } from '../../_shared/webpush.ts';
import { DEFAULT_BASES } from '../../_shared/links.ts';
import type { HandOff } from './caps.ts';

/** the owners who take the texts (« Recevoir les textos », `prefs.texts`); `orAll` = none of them → every active owner
    (the STOP cards must reach somebody) */
export async function textOwners(orAll = false): Promise<string[]> {
  const db = adminDb();
  const { data, error } = await db.from('staff').select('id, prefs').contains('roles', ['owner']).eq('active', true).is('deleted_at', null);
  if (error) throw error;
  const all = (data ?? []) as { id: string; prefs: Record<string, unknown> | null }[];
  const takers = all.filter((s) => s.prefs?.texts === true).map((s) => s.id);
  return takers.length || !orAll ? takers : all.map((s) => s.id);
}

/** why a text is left to a person, in the owner's words (French: the push goes to Hassan's phone) */
export const HANDOFF_WORDS: Record<HandOff, string> = {
  stop: 'le client a écrit STOP', human: 'le client veut parler à quelqu’un', move: 'il veut déplacer son rendez-vous',
  cancel: 'il veut annuler', complaint: 'il n’est pas content', refund: 'il parle de remboursement', warranty: 'il parle de garantie',
  insurance: 'il parle d’assurance', owed: 'il parle d’une facture ou d’argent dû', wrong_number: 'mauvais numéro',
  attachment: 'il a envoyé une photo ou un document', no_position: 'sa fiche n’a pas d’adresse sur la carte',
  shared: 'ce numéro est à plusieurs clients', lint: 'la réponse préparée avait un problème', asked: 'Muse n’était pas sûr',
  model: 'Muse n’a pas trouvé de réponse', book: 'la réservation n’a pas pu se faire seule', book_text: 'réservé, mais le texto de confirmation n’est pas parti'
};
/** the push of a reply the second read stopped (errata 15) */
export const SECOND_READ_WORDS = 'la relecture a bloqué la réponse préparée';

/** one alert on every device of the owners who take the texts; how many devices took it */
export async function pushOwners(title: string, body: string, phone: string): Promise<number> {
  try {
    const owners = await textOwners();
    if (!owners.length) return 0;
    const db = adminDb();
    const { data: keys } = await db.from('secrets').select('key, value').in('key', ['vapid_public', 'vapid_private']);
    const k = Object.fromEntries(((keys ?? []) as { key: string; value: string }[]).map((r) => [r.key, r.value]));
    if (!k.vapid_public || !k.vapid_private) return 0;
    const v: Vapid = { publicKey: k.vapid_public, privateJwk: k.vapid_private };
    const { data: subs } = await db.from('push_subs').select('id, endpoint, p256dh, auth').in('staff_id', owners);
    const list = ((subs ?? []) as { id: string; endpoint: string; p256dh: string; auth: string }[])
      .filter((s) => /^https:\/\/[^/\s]+\//i.test(s.endpoint) || /^http:\/\/127\.0\.0\.1(:\d+)?\//.test(s.endpoint));
    const payload = JSON.stringify({ title, body: body.slice(0, 300), tag: `texto-${phone}` });
    const gone: string[] = [];
    let sent = 0;
    await Promise.all(list.map(async (s) => {
      try {
        const status = await sendPush(s, payload, v, DEFAULT_BASES[0]);
        if (status === 404 || status === 410) gone.push(s.id); else if (status >= 200 && status < 300) sent++;
      } catch { /* that device's service did not answer */ }
    }));
    if (gone.length) await db.from('push_subs').delete().in('id', gone);
    return sent;
  } catch (e) {
    console.error('muse pilot push', String((e as Error)?.message || e).slice(0, 200));
    return 0;
  }
}
