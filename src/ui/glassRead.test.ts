/* ERRATA-v2 56 (round 10, the photographer's pictures): « readable glass ». Muse's panel / sheet, the conversation window,
   the ⋯ menu (the app's one menu) and the bars over Muse let the page's text show through behind their words (« Réserver »
   pink behind Marc's message, « Mets le changement d'huile… » behind the menu, « Muse pour l'équipe » behind the top bar).
   They now use `.glass-read`: the SAME glass (blur, sheen, edge, shadow) over a more opaque tint, `--glass-read`, in every
   theme, light and dark; WCAG AA (4.5:1) for body text (`--ink`, `--ink-2`) on that tint whatever lies behind it (black or
   white, the extremes). */
import { describe, it, expect } from 'vitest';

// the test runner empties CSS imports (even ?raw): the files are read from the disk
const disk = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync: (p: URL, enc: 'utf8') => string };
const src = import.meta.url.replace(/ui\/[^/]*$/, '');
const read = (path: string) => disk.readFileSync(new URL(src + path), 'utf8');
const tokens = read('ui/styles/tokens.css');
const base = read('ui/styles/base.css');

/** each block of a stylesheet: its selector and its declarations (custom properties only) */
function blocks(css: string): { sel: string; vars: Record<string, string> }[] {
  const out: { sel: string; vars: Record<string, string> }[] = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const vars: Record<string, string> = {};
    for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars[d[1]] = d[2].trim();
    out.push({ sel: m[1].trim(), vars });
  }
  return out;
}
type RGBA = [number, number, number, number];
function color(v: string): RGBA {
  const hex = /^#([0-9a-f]{6})$/i.exec(v);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)).concat(1) as RGBA;
  const rgba = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(v);
  if (rgba) return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), rgba[4] == null ? 1 : Number(rgba[4])];
  throw new Error(`not a colour: ${v}`);
}
const lum = ([r, g, b]: RGBA) => {
  const c = (x: number) => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
};
const over = ([r, g, b, a]: RGBA, [R, G, B]: RGBA): RGBA => [r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a), 1];
const contrast = (x: RGBA, y: RGBA) => { const [p, q] = [lum(x), lum(y)].sort((s, t) => t - s); return (p + 0.05) / (q + 0.05); };

const all = blocks(tokens);
const themed = all.filter((b) => b.vars['--glass-strong'] && b.vars['--glass-strong'] !== 'var(--solid)');
const lightInk = all.find((b) => b.sel.startsWith(':root,'))!.vars;
const darkInk = all.find((b) => b.sel.includes("[data-mode='dark']") && b.vars['--ink'])!.vars;

describe('ERRATA 56: a more opaque glass for the surfaces that carry words over the page', () => {
  it('every theme that sets its glass sets `--glass-read` too, at least 0.94 opaque (0.90 still let a 60 px title ghost through on the after pictures)', () => {
    expect(themed.length).toBeGreaterThanOrEqual(8);
    for (const b of themed) {
      const v = b.vars['--glass-read'];
      expect(v, `${b.sel}: --glass-read`).toBeTruthy();
      expect(color(v)[3], `${b.sel}: ${v}`).toBeGreaterThanOrEqual(0.94);
    }
  });
  it('« less transparency » (the setting, or the phone\'s): `--glass-read` is solid, like the other glass', () => {
    const off = all.filter((b) => b.vars['--glass-strong'] === 'var(--solid)');
    expect(off.length).toBe(2);
    for (const b of off) expect(b.vars['--glass-read'], b.sel).toBe('var(--solid)');
  });
  it('WCAG AA for body text on it, in every theme, whatever is behind (black or white)', () => {
    for (const b of themed) {
      const dark = /dark|'or'|emeraude|saphir|bordeaux/.test(b.sel);
      const ink = b.vars['--ink'] ?? (dark ? darkInk : lightInk)['--ink'];
      const ink2 = b.vars['--ink-2'] ?? (dark ? darkInk : lightInk)['--ink-2'];
      const tint = color(b.vars['--glass-read']);
      for (const behind of [[0, 0, 0, 1], [255, 255, 255, 1]] as RGBA[]) {
        const bg = over(tint, behind);
        expect(contrast(color(ink), bg), `${b.sel}: --ink on ${behind}`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(color(ink2), bg), `${b.sel}: --ink-2 on ${behind}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
  it('`.glass-read` keeps the glass look (blur, sheen, edge, shadow), not a flat panel; off with the other glass', () => {
    const rule = [...base.matchAll(/\.glass-read\s*\{([^}]*)\}/g)].map((m) => m[1]).join('\n');
    expect(rule).toMatch(/var\(--glass-read\)/);
    expect(rule).toMatch(/var\(--glass-sheen\)/);
    expect(rule).toMatch(/backdrop-filter:\s*blur\(/);
    // a red button behind must not blush through: less saturation than the strong glass's 170 %
    const own = [...base.matchAll(/\.glass-read\s*\{([^}]*)\}/g)].map((m) => m[1]).find((r) => r.includes('var(--glass-read)')) ?? '';
    expect(Number(/backdrop-filter:\s*blur\(\d+px\) saturate\((\d+)%\)/.exec(own)?.[1])).toBeLessThanOrEqual(130);
    expect(base).toMatch(/\.glass,\s*\.glass-strong,\s*\.glass-read\s*\{/);
    expect(base).toMatch(/\[data-glass='off'\][^{]*\.glass-read/);
    expect(base).toMatch(/prefers-reduced-transparency[\s\S]*\.glass-read/);
  });
  it('Muse\'s panel, the conversation window, the menu and the two bars use it', () => {
    expect(read('features/muse/MusePanel.tsx')).toMatch(/muse-panel glass-read/);
    expect(read('features/conversation/ChatWindow.tsx')).toMatch(/conv-win glass-read/);
    expect(read('ui/ContextMenu.tsx')).toMatch(/agenda-menu glass-read/);
    const bars = read('app/bars.tsx');
    expect(bars).toMatch(/class="topbar glass-read/);
    expect(bars).toMatch(/class="tabbar glass-read/);
    // and none of them paints a lighter glass of its own over it (the top bar did: the after pictures showed the page's
    // text through it, its own gradient of --glass and --glass-strong)
    const own = (css: string, sel: string) => [...css.matchAll(new RegExp(`(?:^|\\n)${sel.replace('.', '\\.')}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1]).join('\n');
    const shell = read('app/shell.css');
    expect(own(shell, '.topbar')).toMatch(/background:[^;]*var\(--glass-read\)/);
    expect(own(shell, '.topbar')).not.toMatch(/var\(--glass\)|var\(--glass-strong\)/);
    for (const [file, sel] of [['app/shell.css', '.tabbar'], ['shared/customers/conversation.css', '.conv-win'], ['features/muse/muse.css', '.muse-panel'], ['ui/styles/menu.css', '.agenda-menu']]) {
      expect(own(read(file), sel), `${sel} paints no background of its own`).not.toMatch(/background:/);
    }
  });
});
