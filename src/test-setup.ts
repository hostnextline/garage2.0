import 'fake-indexeddb/auto';
import { tapPausesForTests } from './ui/tapGuard';

// a test clicks faster than a person: the kit buttons' pauses against double taps are off, except in the guard's own
// tests (tapGuard.test.ts, kit.test.tsx turn them back on). The lock while an action is pending still holds.
tapPausesForTests(false);

// Preact runs a component's effects after the next frame (rAF, or a 100 ms timer): a test file that ends with a sheet or a
// screen still open must let those run before its page goes away, or a slow machine (GitHub's « Publier l'app ») reports
// « document is not defined » after every test passed (the release run of 2026-12-13, notify.test.tsx)
import { afterAll } from 'vitest';
afterAll(() => new Promise((r) => setTimeout(r, 150)));
