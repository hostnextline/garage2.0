/* Round 12 (ERRATA-v2 75–77, the third shoot): the layout and the words outside the cards. 75: the computer's « La carte de
   Muse » keeps air under its buttons (a sheet keeps room under what is scrolled into view), the autopilot's « Éteint · Essai ·
   En vrai » fills its bar in three equal parts. 76: every French word of Muse's dictionaries has its no-break spaces
   (verify11's W6 reader: before « : ; ? ! », inside « », a number and its unit), the hour lists, today's request
   « Aujourd’hui, 6 h 11 ». 77: a 320 px phone — the top bar's title in a few words, the tab labels inside their tab, the
   red count on ✨ inside the screen. (The same reader runs over every Muse screen in a browser: tests/e2e/muse.test.cjs
   step 16.) */
import { describe, it, expect } from 'vitest';

const disk = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync: (p: URL, enc: 'utf8') => string };
const src = import.meta.url.replace(/shared\/muse\/[^/]*$/, '');
const read = (p: string) => disk.readFileSync(new URL(src + p), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('ERRATA 75: the layout', () => {
  it('a sheet keeps air under what is scrolled into view (the computer\'s « La carte de Muse »: « Réserver » sat on its bottom edge)', () => {
    const body = /\.sheet-body \{([^}]*)\}/.exec(read('ui/styles/components.css'))?.[1] ?? '';
    expect(body).toMatch(/scroll-padding-block:\s*var\(--sp-4\)\s*calc\(/);
  });
  it('the autopilot\'s « Éteint · Essai · En vrai » fills its bar in three equal parts', () => {
    expect(read('shared/muse/chat/PilotSettings.tsx')).toMatch(/class="seg-fill" data-testid="muse-pilot-mode"/);
    const rule = /\.seg\.seg-fill \{([^}]*)\}/.exec(read('ui/styles/components.css'))?.[1] ?? '';
    expect(rule).toMatch(/grid-auto-columns:\s*minmax\(0, 1fr\)/);
    expect(rule).toMatch(/width:\s*100%/);
  });
  it('the move card\'s buttons: the first the whole row, the others sharing the row under it', () => {
    const css = read('shared/muse/cards.css');
    expect(css).toMatch(/\.muse-card-actions\.is-lead \{ display: flex; flex-direction: column; \}/);
    // the row under « Confirmer » never wraps: each button takes its words' room and shares what is left
    expect(css).toMatch(/\.muse-card-actions-rest \{ display: flex; gap: var\(--sp-2\); \}/);
    expect(css).toMatch(/\.muse-card-actions-rest > \.btn \{ flex: 1 1 auto; min-width: 0; white-space: normal;/);
  });
});

