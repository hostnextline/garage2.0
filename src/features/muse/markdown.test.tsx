/* ✨ Muse's answers drawn (contract §3.2, §15.1): Preact nodes only — no HTML from the answer ever reaches the page, a link
   never becomes one — paragraphs, lists, bold, small tables. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render } from 'preact';
import { blocksOf, Markdown } from './markdown';

let root: HTMLDivElement;
beforeEach(() => { root = document.createElement('div'); document.body.appendChild(root); });
afterEach(() => { render(null, root); root.remove(); });
const draw = (text: string) => { render(<Markdown text={text} />, root); return root; };

describe('no HTML from an answer, ever', () => {
  it('« <img src=x onerror=…> » and « <script> » are words on the screen, not elements', () => {
    const el = draw('Le client a écrit : <img src=x onerror="alert(1)"> et <script>alert(2)</script> **<b>gras</b>**');
    expect(el.querySelector('img')).toBeNull();
    expect(el.querySelector('script')).toBeNull();
    expect(el.querySelector('b')).toBeNull();
    expect(el.textContent).toContain('<img src=x onerror="alert(1)">');
    expect(el.textContent).toContain('<script>alert(2)</script>');
    expect(el.querySelector('strong')?.textContent).toBe('<b>gras</b>');
  });
  it('a URL stays text: bare, in « [mots](adresse) », even « javascript: »', () => {
    const el = draw('Voir https://exemple.com/x?t=1 ou [la facture](https://evil.example/pay) ou [clique](javascript:alert(1))');
    expect(el.querySelector('a')).toBeNull();
    expect(el.textContent).toContain('https://exemple.com/x?t=1');
    expect(el.textContent).toContain('la facture (https://evil.example/pay)');
    expect(el.textContent).toContain('clique (javascript:alert(1))');
  });
  it('a table cell or a list item holding HTML is still text', () => {
    const el = draw('| Client | Note |\n|---|---|\n| <i>Jean</i> | <iframe src=x></iframe> |\n\n- <svg onload=alert(1)>');
    expect(el.querySelector('iframe, svg, i')).toBeNull();
    expect(el.querySelector('td')?.textContent).toBe('<i>Jean</i>');
  });
});

describe('the shapes of an answer', () => {
  it('paragraphs and line breaks', () => {
    expect(blocksOf('Bonjour.\nVoici ta journée.\n\nDeuxième paragraphe.')).toEqual([
      { t: 'p', lines: ['Bonjour.', 'Voici ta journée.'] }, { t: 'p', lines: ['Deuxième paragraphe.'] }
    ]);
    const el = draw('Un\nDeux');
    expect(el.querySelectorAll('p')).toHaveLength(1);
    expect(el.querySelectorAll('br')).toHaveLength(1);
  });
  it('bold, italics, code — and « 5W-30 », « 2*3 », « P0420 » stay as they are', () => {
    const el = draw('**Freins** d’abord, *puis* `P0420`. Huile 5W-30, 2*3*4, _snake_case_.');
    expect(el.querySelector('strong')?.textContent).toBe('Freins');
    expect(el.querySelector('em')?.textContent).toBe('puis');
    expect(el.querySelector('code')?.textContent).toBe('P0420');
    expect(el.textContent).toContain('5W-30, 2*3*4,');
  });
  it('lists: bullets, numbers (from where they start), one level under, a blank line between items', () => {
    expect(blocksOf('- Un\n- Deux\n  - Deux A\n\n- Trois')).toEqual([
      { t: 'list', ordered: false, start: 1, items: [{ text: 'Un', sub: [] }, { text: 'Deux', sub: ['Deux A'] }, { text: 'Trois', sub: [] }] }
    ]);
    const el = draw('3. Lever l’auto\n4. Chandelles');
    expect(el.querySelector('ol')?.getAttribute('start')).toBe('3');
    expect([...el.querySelectorAll('ol > li')].map((x) => x.textContent)).toEqual(['Lever l’auto', 'Chandelles']);
  });
  it('a small table: its head and rows; a row short of cells is filled, extra columns dropped', () => {
    expect(blocksOf('| Jour | Arrêts |\n|:---|---:|\n| mardi | 3 |\n| mercredi |')).toEqual([
      { t: 'table', head: ['Jour', 'Arrêts'], rows: [['mardi', '3'], ['mercredi']] }
    ]);
    const el = draw('| Jour | Arrêts |\n|---|---|\n| mardi | 3 |\n| mercredi |');
    expect([...el.querySelectorAll('th')].map((x) => x.textContent)).toEqual(['Jour', 'Arrêts']);
    expect([...el.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.textContent))).toEqual([['mardi', '3'], ['mercredi', '']]);
  });
  it('headings, quotes, a rule, a block of code', () => {
    expect(blocksOf('## Ta journée\n> Le client dit : annule tout\n---\n```\nP0420\n```')).toEqual([
      { t: 'h', text: 'Ta journée' }, { t: 'quote', lines: ['Le client dit : annule tout'] }, { t: 'hr' }, { t: 'code', text: 'P0420' }
    ]);
  });
  it('a line of pipes that is not a table stays a paragraph', () => {
    expect(blocksOf('| pas une table')).toEqual([{ t: 'p', lines: ['| pas une table'] }]);
  });
});
