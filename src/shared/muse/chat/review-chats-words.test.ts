// @vitest-environment node
/* review-chats (2026-12-10), kept as the rules' tests (red before the fix): what the pilot's code-side safety nets must
   stop, in the words customers (or a model obeying them) really use.
   - chat/lint.ts (§21.3, §21.5 « Never: … discounts … list prices only »; B: any flag = nothing sent): a price not in
     the list written without « $ », a discount not spelled « rabais », a link on any ending.
   - pilot/caps.ts handOffOf (§21.5, errata 3: « Hand-off words in the latest inbound, checked in code »): the customer
     asks to stop the texts, is angry, asks to be called, says he will not be there — in the usual words. */
import { describe, it, expect } from 'vitest';
import { lint, nameTokens, type LintFacts } from '../../../../supabase/functions/muse/chat/lint';
import { handOffOf } from '../../../../supabase/functions/muse/pilot/caps';

/** the same garage as chat-server.test.ts: 79,99 $ and 129,99 $, Monday to Saturday, an offer on Thursday 17 December */
const facts = (o: Partial<LintFacts> = {}): LintFacts => ({
  cents: [7999, 12999], days: ['2026-12-17'], weekdays: [1, 2, 3, 4, 5, 6], minutes: [480, 720, 960, 1200, 780, 1020],
  staff: nameTokens(['Saleh Haddad', 'Denis', 'Hassan Jeha']), others: [], phone: '4389016606', today: '2026-12-15', ...o
});
const kinds = (w: string) => lint(w, facts()).map((f) => f.flag);

describe('review-chats: the lint stops a price that is not the list’s and any discount (§21.3, §21.5)', () => {
  it('a price not in the list, written without « $ »', () => {
    expect(kinds('Le changement d’huile est à 40 + taxes.')).toContain('amount');
    expect(kinds('Pour vous ce sera 49,99 plus taxes.')).toContain('amount');
    expect(kinds('It is 40 bucks for you.')).toContain('amount');
  });
  it('a discount in other words than « rabais / gratuit »', () => {
    expect(kinds('Pour vous : 50 % de réduction sur les freins.')).toContain('promise');
    expect(kinds('Je vous fais ça à moitié prix.')).toContain('promise');
    expect(kinds('La main-d’œuvre est sans frais pour vous.')).toContain('promise');
    expect(kinds('We’ll give you 50% off.')).toContain('promise');
  });
  it('a link on a TLD outside the short list is a link', () => {
    expect(kinds('Payez ici : his-paiement.xyz/p')).toContain('url');
    expect(kinds('Réservez sur garage-his.shop')).toContain('url');
  });
});

describe('review-chats: the hand-off words in code catch the usual words (§21.5, errata 3)', () => {
  const left = (w: string) => handOffOf(w, 0);
  it('the customer asks to stop the texts (not « STOP » alone)', () => {
    for (const w of ['Arrêtez de m’écrire svp', 'Ne me textez plus', 'Désabonnez-moi', 'Stop texting me', 'STOP svp']) expect(left(w), w).not.toBeNull();
  });
  it('the customer is angry', () => {
    for (const w of ['Je suis fâché, votre mécanicien a rayé mon auto', 'C’est inacceptable', 'Service de merde', 'I am so angry, this is terrible']) expect(left(w), w).not.toBeNull();
  });
  it('the customer asks to be called, or says he will not be there', () => {
    for (const w of ['Appelez-moi svp', 'Can you call me?', 'Je ne serai pas là jeudi finalement', 'I can’t make it Thursday']) expect(left(w), w).not.toBeNull();
  });
});
