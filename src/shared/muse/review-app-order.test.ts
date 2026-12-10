// @vitest-environment node
/* The `order` card (« mets tout le camion 2 de demain dans la voiture », contract §3.4, §7.3 propose_moves): proof of
   review-app F1 / review-server F2, kept as the rule's test. When the server's day_order_preview has something to accept
   (someone late, early, over the hours, a new window, a pin), the card asks « Enregistrer quand même » (Part 28's rule,
   CLAUDE.md « Réorganiser la journée »: « the verdict shown first … the save refuses any other outcome »). The plain
   « Enregistrer » (no choice) never hands the preview's whole `accept` to day_order_save: that is what « quand même » is
   for. A day the preview warned nothing about is saved with its accept as it came (a flexible stop given its window). */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../../supabase/functions/_shared/db.ts', () => ({ adminDb: () => null, userDb: () => null, caller: async () => null, settings: async () => ({}), secret: async () => null }));
vi.mock('../../../supabase/functions/muse/db.ts', () => ({ asPerson: () => null, isAdmin: async () => false, museSettings: async () => ({}), roleOn: () => true }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Mod = Record<string, any>;
const load = (path: string): Promise<Mod> => import(/* @vite-ignore */ ['..', '..', '..', 'supabase', 'functions', 'muse', path].join('/'));
const engine = await load('actions.ts');
await load('tools/act/index.ts');

const DAY = '2026-12-11';
const LATE = { late: { 'job-b': 25 }, over: { 'truck-2': 15 } };
/** a stored `moves` proposal whose preview asked « Enregistrer quand même » (choices late_ok) */
const proposal = () => ({
  id: '0b6a3f0e-1c2d-4e5f-8a9b-0c1d2e3f4a5b', kind: 'moves', status: 'running', staff_id: 's', expires_at: new Date(Date.now() + 600000).toISOString(),
  args: { day: DAY, lists: [{ truck: 'truck-2', block: 'am', jobs: ['job-a', 'job-b'] }], moved: ['job-b'], was: {}, auto: false },
  preview: { answer: { accept: LATE, lists: [] }, choices: [{ choice: 'late_ok' }] }, target: { day: DAY }, tainted: null
});
/** the step's call to day_order_save, as the person's client would send it */
async function saveArgs(choice: string | null): Promise<Record<string, unknown>> {
  const calls: Record<string, unknown>[] = [];
  const db = { rpc: async (_name: string, args: Record<string, unknown>) => { calls.push(args); return { data: { rows: {} }, error: null }; } };
  const def = engine.kindOf('moves');
  const [step] = def.steps(proposal(), { db, choice, lang: 'fr', me: null, place: null, fields: {}, base: null, at: Date.now() });
  await step.run('op-1');
  return calls[0];
}

describe('the order card: « Enregistrer » vs « Enregistrer quand même »', () => {
  it('« Enregistrer quand même » (late_ok) accepts what the preview showed', async () => {
    expect((await saveArgs('late_ok')).p_accept).toEqual(LATE);
  });
  it('the plain « Enregistrer » sends no accept: the late / over-hours stops are never accepted by it', async () => {
    expect((await saveArgs(null)).p_accept).toEqual({});
  });
  it('a day the preview warned nothing about: « Enregistrer » sends its accept as it came', async () => {
    const calls: Record<string, unknown>[] = [];
    const db = { rpc: async (_name: string, args: Record<string, unknown>) => { calls.push(args); return { data: { rows: {} }, error: null }; } };
    const p = { ...proposal(), preview: { answer: { accept: { flex: { 'job-b': 540 } }, lists: [] }, choices: [] } };
    const [step] = engine.kindOf('moves').steps(p, { db, choice: null, lang: 'fr', me: null, place: null, fields: {}, base: null, at: Date.now() });
    await step.run('op-2');
    expect(calls[0].p_accept).toEqual({ flex: { 'job-b': 540 } });
  });
});
