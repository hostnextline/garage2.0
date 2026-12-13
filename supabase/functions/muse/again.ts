// ERRATA 105 (round 18): a write PostgreSQL stopped — a deadlock (40P01) between two writes on one block, or a conflict
// (40001) — kept nothing: it is sent again. Every write step of a Muse change (tools/act/*: an RPC with its op, an insert
// whose id is its op, an update with its basis) runs again from its start, at most twice, after a short random wait; the
// third time the error goes on as before (« Le serveur a eu un problème. Réessaie dans un instant. »). A step happens once
// whatever: its op (contract §8.2.4). Pure: no Deno, read by vitest too. Owner: E3.

/** the error is PostgreSQL stopping a write (nothing of it kept), not a refusal nor a bug */
export function stoppedByDb(e: unknown): boolean {
  const code = String((e as { code?: unknown } | null)?.code ?? '');
  return code === '40P01' || code === '40001';
}

/** ERRATA 107: a read that gave up waiting for a row another write held (55P03, a lock_timeout such as day_order_preview's
    500 ms). Nothing was written; the preview is asked again, as the app's « Réorganiser » does (src/data/dayOrder.ts). */
export function lockBusy(e: unknown): boolean {
  return String((e as { code?: unknown } | null)?.code ?? '') === '55P03';
}

/** the times a stopped write is sent again (the server's own functions also try twice: migration ERRATA 105) */
export const AGAIN = 2;

/** `run` again while PostgreSQL stops it (`again`, by default stoppedByDb), at most AGAIN more times, each after `wait(n)` ms
    (50 to 200 ms by default) */
export async function againWhenStopped<T>(run: () => Promise<T>, wait: (n: number) => number = () => 50 + Math.random() * 150,
  again: (e: unknown) => boolean = stoppedByDb): Promise<T> {
  for (let n = 0; ; n++) {
    try {
      return await run();
    } catch (e) {
      if (!again(e) || n >= AGAIN) throw e;
      await new Promise((r) => setTimeout(r, wait(n)));
    }
  }
}
