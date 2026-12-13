/* ERRATA-v2 83 (round 13): focus marks only for the keyboard (`:focus-visible`), never a grey square after a tap (a phone
   keeps the hover look under the finger: Muse's × when it opened) nor on a menu's button once its menu closed (the
   computer's ⋯); a text field keeps the app's focus style; the « ? » glued to the page title's last word. */
import { describe, it, expect } from 'vitest';
import { quiet } from './ContextMenu';

const disk = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync: (p: URL, enc: 'utf8') => string };
const src = import.meta.url.replace(/ui\/[^/]*$/, '');
const read = (p: string) => disk.readFileSync(new URL(src + p), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('ERRATA 83', () => {
  it('an icon button\'s hover look only where there is a real hover, never on a button just made quiet', () => {
    const css = read('ui/styles/components.css');
    const outside = css.replace(/@media \(hover: hover\) \{[^{}]*\{[^{}]*\}[^{}]*\}/g, '');
    expect(outside).not.toMatch(/\.iconbtn:hover/);
    expect(css).toMatch(/@media \(hover: hover\) \{ \.iconbtn:hover:not\(\[data-quiet\]\)/);
  });
  it('focus rings are the keyboard\'s (`:focus-visible`); the text fields keep their focus style', () => {
    const base = read('ui/styles/base.css'), comp = read('ui/styles/components.css');
    expect(base).toMatch(/:focus-visible \{ outline: 3px solid var\(--focus\)/);
    expect(base + comp).not.toMatch(/\bbutton:focus\b|\.btn:focus\b|\.iconbtn:focus\b/);
    expect(comp).toMatch(/\.input:focus, \.select:focus, \.textarea:focus \{/);
  });
  it('a menu\'s button made quiet until the mouse moves on it or leaves it', () => {
    const b = document.createElement('button');
    quiet(b);
    expect(b.dataset.quiet).toBe('1');
    b.dispatchEvent(new Event('pointermove'));
    expect(b.dataset.quiet).toBeUndefined();
    quiet(b);
    b.dispatchEvent(new Event('pointerleave'));
    expect(b.dataset.quiet).toBeUndefined();
    quiet(null);
  });
  it('Muse\'s ⋯ hands its button to the menu; the menu makes it quiet when it closes', () => {
    expect(read('features/muse/MusePanel.tsx')).toMatch(/openMenuAt\([^;]*more\.current\?\.querySelector\('button'\)\)/);
    expect(read('ui/ContextMenu.tsx')).toMatch(/return \(\) => \{\s*quiet\(trigger\);/);
  });
  it('the « ? » is glued to the title\'s last word (a no-break space, no wrap), the title a size smaller under 360 px', () => {
    expect(read('ui/kit.tsx')).toMatch(/<span class="page-help">\{'\\u00a0'\}<Help/);
    const comp = read('ui/styles/components.css');
    expect(comp).toMatch(/\.page-help \{ white-space: nowrap; \}/);
    expect(comp).toMatch(/@media \(max-width: 359px\) \{ \.page-head h1 \{ font-size: var\(--t-lg\); \} \}/);
  });
});
