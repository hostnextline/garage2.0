/* ERRATA-v2 58 (round 10, the photographer's pictures): nothing hides under the ✨ button. On a computer the round button
   sat on the settings' « Enregistrer », on the « Réfléchir plus » switch and on the right edge of the agenda: every screen
   now keeps a lane on its right for it (while the panel is not docked: then the button is the panel). The end of every
   screen clears it on a phone and a computer, and the bars stuck at the bottom of a phone screen leave it room. Measured
   from muse.css itself: the button's place and size against each room. */
import { describe, it, expect } from 'vitest';

// the test runner empties CSS imports (even ?raw): the stylesheet is read from the disk
const disk = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync: (p: URL, enc: 'utf8') => string };
const css = disk.readFileSync(new URL(import.meta.url.replace(/[^/]*$/, 'muse.css')), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const px = (re: RegExp): number => { const m = re.exec(css); if (!m) throw new Error(`not in muse.css: ${re}`); return Number(m[1]); };

const size = px(/\.muse-bubble \{[^}]*width: (\d+)px/);
const phone = { right: px(/\.muse-bubble \{[^}]*right: max\((\d+)px/), bottom: px(/\.muse-bubble \{[^}]*bottom: calc\((\d+)px/) };
const wide = { right: px(/\.app-wide \.muse-bubble \{ right: (\d+)px/), bottom: px(/\.app-wide \.muse-bubble \{[^}]*bottom: (\d+)px/) };

describe('ERRATA 58: the room every screen leaves the round button', () => {
  it('a phone: the end of a screen (160 px) is above the button\'s top edge', () => {
    expect(px(/html\.has-muse \.page \{ padding-bottom: calc\((\d+)px/)).toBeGreaterThanOrEqual(phone.bottom + size + 8);
  });
  it('a phone: the bars stuck at the bottom (« Réserver », « Enregistrer ») keep their buttons left of it', () => {
    const pad = px(/@media \(max-width: 959px\) \{ html\.has-muse \.book-bar, html\.has-muse \.settings-savebar \{ padding-right: (\d+)px/);
    // the bar sits inside the page's 16 px margin: its buttons end 16 + pad from the edge
    expect(16 + pad).toBeGreaterThanOrEqual(phone.right + size + 8);
  });
  it('a computer: the end of a screen clears it, and every screen keeps a lane on its right for it (not under the docked panel)', () => {
    expect(px(/@media \(min-width: 960px\) \{ html\.has-muse \.page \{ padding-bottom: (\d+)px/)).toBeGreaterThanOrEqual(wide.bottom + size + 8);
    const lane = px(/@media \(min-width: 960px\) \{ html\.has-muse:not\(\.muse-docked\) \.app-wide \.page \{ padding-right: (\d+)px/);
    expect(lane).toBeGreaterThanOrEqual(wide.right + size + 8);
  });
});
