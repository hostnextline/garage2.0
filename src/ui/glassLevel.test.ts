/* ERRATA-v2 73 (round 12): the glass level is ONE setting. Hassan decides how solid the reading glass is (99 % since round
   11, 94–96 % before): one token, `--glass-read-level`, set once, that every theme's reading tint (`--glass-read`: Muse's
   panel, the conversation window, the ⋯ menu, the bars, every app sheet) takes — so his choice is a one-line change. Its
   value is NOT changed in this round (0.99). The blur of the reading glass is one rule too (`.glass-read`). */
import { describe, it, expect } from 'vitest';

// the test runner empties CSS imports (even ?raw): the files are read from the disk
const disk = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as {
  readFileSync: (p: URL, enc: 'utf8') => string; readdirSync: (p: URL, o: { recursive: true }) => string[];
};
const src = import.meta.url.replace(/ui\/[^/]*$/, '');
const read = (path: string) => disk.readFileSync(new URL(src + path), 'utf8');
const plain = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = plain(read('ui/styles/tokens.css'));

describe('ERRATA 73: the reading glass\'s level is one token', () => {
  it('`--glass-read-level` is declared ONCE, in the root block, still 0.99 (Hassan\'s choice: that one line)', () => {
    const decl = [...tokens.matchAll(/--glass-read-level\s*:\s*([^;]+);/g)];
    expect(decl.length).toBe(1);
    expect(decl[0][1].trim()).toBe('0.99');
    const block = /([^{}]+)\{[^{}]*--glass-read-level\s*:/.exec(tokens)?.[1].trim() ?? '';
    expect(block.split(',').map((s) => s.trim())).toContain(':root');
  });
  it('every theme\'s reading tint takes it (its own colour, never its own opacity); « less transparency » stays solid', () => {
    const tints = [...tokens.matchAll(/--glass-read\s*:\s*([^;]+);/g)].map((m) => m[1].trim());
    expect(tints.length).toBeGreaterThanOrEqual(10);
    for (const v of tints) {
      if (v === 'var(--solid)') continue;
      expect(v).toMatch(/^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*var\(--glass-read-level\)\s*\)$/);
    }
    expect(tints.filter((v) => v === 'var(--solid)').length).toBe(2);
  });
  it('no stylesheet of the app writes the reading tint\'s opacity anywhere else (the surfaces all say `var(--glass-read)`)', () => {
    const files = disk.readdirSync(new URL(src), { recursive: true }).filter((f) => f.endsWith('.css'));
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      const css = plain(read(f));
      // the level written into a colour (the per-theme 0.99 of round 11)
      expect(css, f).not.toMatch(/rgba\([^)]*,\s*0\.99\s*\)/);
    }
  });
});
