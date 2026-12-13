/* ERRATA-v2 58 (round 10) and 62 (round 11): nothing hides under the ✨ button. On a computer the round button sat on the
   settings' « Enregistrer », on the « Réfléchir plus » switch and on the right edge of the agenda: every screen keeps a
   lane on its right for it (while the panel is not docked: then the button is the panel), and the end of every screen
   clears it. On a phone a floating button cannot keep a lane (390 px): ✨ is IN the top bar, at its right end (the e2e
   step 15 of muse.test.cjs scans 18 screens × 5 scroll positions). Measured from muse.css itself. */
import { describe, it, expect } from 'vitest';

// the test runner empties CSS imports (even ?raw): the stylesheet is read from the disk
const disk = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync: (p: URL, enc: 'utf8') => string };
const css = disk.readFileSync(new URL(import.meta.url.replace(/[^/]*$/, 'muse.css')), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const px = (re: RegExp): number => { const m = re.exec(css); if (!m) throw new Error(`not in muse.css: ${re}`); return Number(m[1]); };

const size = px(/\.muse-bubble \{[^}]*width: (\d+)px/);
const wide = { right: px(/\.app-wide \.muse-bubble \{ right: (\d+)px/), bottom: px(/\.app-wide \.muse-bubble \{[^}]*bottom: (\d+)px/) };

describe('ERRATA 58 / 62: the room every screen leaves the round button', () => {
  it('a phone: ✨ is in the top bar (not floating over the screen), a 44 px target at least', () => {
    const bar = /\.muse-bubble\.in-bar \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(bar).toMatch(/position: relative/);
    expect(Number(/width: (\d+)px/.exec(bar)?.[1])).toBeGreaterThanOrEqual(44);
    expect(Number(/height: (\d+)px/.exec(bar)?.[1])).toBeGreaterThanOrEqual(44);
    // no room is taken any more from a phone's screens for a floating button
    expect(css).not.toMatch(/html\.has-muse \.page \{ padding-bottom: calc\(160px/);
    expect(css).not.toMatch(/max-width: 959px\) \{ html\.has-muse \.book-bar/);
  });
  it('a computer: the end of a screen clears it, and every screen keeps a lane on its right for it (not under the docked panel)', () => {
    expect(px(/@media \(min-width: 960px\) \{ html\.has-muse \.page \{ padding-bottom: (\d+)px/)).toBeGreaterThanOrEqual(wide.bottom + size + 8);
    const lane = px(/@media \(min-width: 960px\) \{ html\.has-muse:not\(\.muse-docked\) \.app-wide \.page \{ padding-right: (\d+)px/);
    expect(lane).toBeGreaterThanOrEqual(wide.right + size + 8);
  });
});
