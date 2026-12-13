/* ERRATA-v2 94 (round 15, verify14 W14w at 320 px): « rendez-vous » never breaks at its hyphen in Muse's words on screen
   (« a 3 rendez- / vous ») — display only, a word joiner after the hyphen (the hyphen as written; what is kept or sent
   never changes); and « Mes demandes » fits on one line on a 320 px phone (the panel title a little smaller there). */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render } from 'preact';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lang } from '../../lib/i18n';
import { Markdown, screenWords } from './markdown';

let root: HTMLDivElement;
beforeEach(() => { lang.value = 'fr'; root = document.createElement('div'); document.body.appendChild(root); });
afterEach(() => { render(null, root); root.remove(); lang.value = 'fr'; });

describe('ERRATA 94: « rendez-vous » whole on screen', () => {
  it('no line break at its hyphen (a word joiner right after it), in the panel\'s answer, any case, French and English', () => {
    render(<Markdown text={'Demain, le Camion Complet a **3 rendez-vous** : Rendez-vous à 8 h.'} />, root);
    const t = root.textContent ?? '';
    expect(t).toContain('rendez-⁠vous');
    expect(t).toContain('Rendez-⁠vous');
    expect(t).not.toMatch(/endez-(?!⁠)/);
    expect(screenWords('RENDEZ-VOUS', 'en')).toBe('RENDEZ-⁠VOUS');
  });
  it('display only, and only that word: other hyphens as written; the answer kept is the model\'s', () => {
    const answer = 'Saint-Denis : 2 rendez-vous ; peut-être';
    expect(screenWords(answer, 'fr')).toContain('Saint-Denis');
    expect(screenWords(answer, 'fr')).toContain('peut-être');
    expect(answer).toBe('Saint-Denis : 2 rendez-vous ; peut-être');
    expect(screenWords('rendez-vousx', 'fr')).toBe('rendez-vousx');
  });
});

describe('ERRATA 94: « Mes demandes » on one line at 320 px', () => {
  const css = readFileSync(join(__dirname, 'muse.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  it('the panel title is smaller on a phone narrower than 360 px (the 390 px phone and the computer keep 20 px)', () => {
    const m = /@media \(max-width: 359px\) \{\s*\.muse-title \{([^}]*)\}/.exec(css);
    expect(m, 'a rule for the narrow phone').not.toBeNull();
    expect(Number(/font-size: (\d+)px/.exec(m![1])?.[1])).toBeLessThanOrEqual(17);
    expect(css).toMatch(/\.muse-title \{[^}]*font-size: var\(--t-lg, 20px\)/);
  });
});
