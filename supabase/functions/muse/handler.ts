// ✨ Muse, the assistant of the H.I.S team app (contract v2). One request = one action (§5.1), each sent to the module of
// the engineer who owns it (§20.2); `version` (POST `{action:'version'}` or GET `?version`) is answered by serve().
// Every module checks who is asking itself: the person's token (`caller()`), or the pilot's signature (`auto`, §21.5).
// Owner: E1.
// the region's street names first: nothing of this instance is scrubbed without them (§12, errata 13)
import './region.ts';
import { serve, body, fail } from '../_shared/http.ts';
import * as loop from './loop.ts';
import * as history from './history.ts';
import * as actions from './actions.ts';
import * as chat from './chat/draft.ts';
import * as pilot from './pilot/run.ts';
import * as requests from './tools/admin/requests.ts';

/** a request's JSON body; each module validates the fields of its own actions */
export type Body = Record<string, unknown>;
/** what an action's module is given besides the body: the request (its token, the pilot's `x-muse-auto` header) and
    when it came in (every time budget counts from it: 140 s, §5.3, §21.5) */
export interface ActionCtx { req: Request; at: number }
/** the function each owner's module exports for its actions */
export type ActionRun = (body: Body, ctx: ActionCtx) => Promise<Response>;

/** every action of §5.1 and §21.4 but `version` */
export type MuseAction =
  | 'ask' | 'thread' | 'stop' | 'log' | 'actions' | 'usage'
  | 'confirm' | 'pick' | 'revise' | 'cancel' | 'undo' | 'proposal' | 'card'
  | 'chat_draft' | 'chat_sent' | 'chat_ignore' | 'pilot_pause' | 'auto' | 'pilot'
  | 'requests' | 'request_note';

const ROUTES: Record<MuseAction, ActionRun> = {
  // E1: the question and its stream, the thread, « Arrêter », the owner's reads
  ask: loop.ask, stop: loop.stop, thread: history.thread, log: history.log, actions: history.actions, usage: history.usage,
  // E3: the cards' buttons (§8)
  confirm: actions.run, pick: actions.run, revise: actions.run, cancel: actions.run, undo: actions.run, proposal: actions.run, card: actions.run,
  // E7: the conversations' draft (A, §21.2, §21.4); the pilot's run and its list « Pilote automatique » (B, §21.5: the
  // same owner as PilotLog.tsx, which reads it)
  chat_draft: chat.run, chat_sent: chat.run, chat_ignore: chat.run, pilot_pause: chat.run, auto: pilot.run, pilot: pilot.run,
  // E2: « Demandes de changement » (§22.4)
  requests: requests.run, request_note: requests.run
};

export const handler = serve(async (req) => {
  const at = Date.now();
  const b = await body<Body>(req);
  const action = typeof b.action === 'string' && Object.hasOwn(ROUTES, b.action) ? (b.action as MuseAction) : null;
  if (!action) fail('action', 'Action inconnue.');
  return await ROUTES[action](b, { req, at });
});
