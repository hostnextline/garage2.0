/* ERRATA-v2 89 (round 14): Muse's answer text on screen gets the cards' typography — no break between a number and its
   word (« 3 rendez-vous », « 3 arrêts »), no-break spaces before « : » « ? » « ! » (and inside « »). Display only: the
   answer kept and sent stays as the model wrote it. The real model's words too (no list of words: a rule). And the panel
   title of « Demandes de changement » fits on one line (a shorter title). */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render } from 'preact';
import { lang } from '../../lib/i18n';
import { Markdown, Plain, screenWords } from './markdown';

let root: HTMLDivElement;
beforeEach(() => { lang.value = 'fr'; root = document.createElement('div'); document.body.appendChild(root); });
afterEach(() => { render(null, root); root.remove(); lang.value = 'fr'; });
const draw = (text: string) => { render(<Markdown text={text} />, root); return root.textContent ?? ''; };

describe('ERRATA 89: Muse’s words on screen', () => {
  it('a number never leaves its word: « 3 rendez-vous », « 3 arrêts », « 2019 Honda » (the fifth shoot’s « a 3 / rendez-vous », « : 3 / arrêts »)', () => {
    const t = draw('Demain, **jeudi 17 décembre**, le Camion Complet a **3 rendez-vous** :\n\nVoici la tournée de demain, dimanche 13 décembre : 3 arrêts pour le Camion Complet.');
    expect(t).toContain('3 rendez-\u2060vous'); // ERRATA 94: never cut at its hyphen
    expect(t).toContain('3 arrêts');
    expect(t).toContain('17 décembre');
    expect(t).not.toMatch(/\d [\p{L}]/u);
  });
  it('no break before « : » « ? » « ! » « ; », none inside « » (French)', () => {
    const t = draw('Voici ta journée : 2 jobs. Tu veux la carte ? Super ! Attention ; « Réserver » est rouge.');
    expect(t).toContain('journée :');
    expect(t).toContain('carte ?');
    expect(t).toContain('Super !');
    expect(t).toContain('Attention ;');
    expect(t).toContain('« Réserver »');
    expect(t).toContain('2 jobs');
  });
  it('lists, tables, bold and headings too; code stays as written', () => {
    render(<Markdown text={'## Demain : 3 arrêts\n\n1. **Alice Côté** — 2 pneus\n- Benoit : 4 roues\n\n| Client | Jobs |\n|---|---|\n| Marc | 2 jobs |\n\n`a : 3 b`'} />, root);
    expect(root.querySelector('h4')!.textContent).toBe('Demain : 3 arrêts');
    expect(root.querySelectorAll('li')[0].textContent).toBe('Alice Côté — 2 pneus');
    expect(root.querySelectorAll('li')[1].textContent).toBe('Benoit : 4 roues');
    expect(root.querySelector('td + td')!.textContent).toBe('2 jobs');
    expect(root.querySelector('code')!.textContent).toBe('a : 3 b');
  });
  it('English: a number with its word, no space added before « : » or « ? »', () => {
    lang.value = 'en';
    const t = draw('Tomorrow you have 3 appointments: Alice, Benoit and Chloé. Want the map?');
    expect(t).toContain('3 appointments:');
    expect(t).toContain('map?');
    expect(t).not.toContain(' ');
  });
  it('the team’s questions (« Questions de l’équipe ») draw an answer the same way', () => {
    render(<Plain text={'Demain : 3 rendez-vous.'} />, root);
    expect(root.textContent).toBe('Demain : 3 rendez-\u2060vous.');
  });
  it('display only: the words themselves are not changed (screenWords returns a copy, the answer kept is the model’s)', () => {
    const answer = 'Demain : 3 rendez-vous ?';
    expect(screenWords(answer, 'fr')).toBe('Demain : 3 rendez-\u2060vous ?');
    expect(answer).toBe('Demain : 3 rendez-vous ?');
    expect(screenWords('', 'fr')).toBe('');
  });
});

describe('ERRATA 89: Muse’s words in the conversation window', () => {
  it('a flag line shows Muse’s piece of the draft with the same typography (« le 17 décembre » whole); the box keeps the words as written (ReplyStrip.test: `x.s.text` = the draft)', async () => {
    const { flagWords } = await import('../../shared/muse/chat/ReplyStrip');
    expect(flagWords({ flag: 'day', words: 'jeudi 17 décembre' })).toBe('un jour qui n’a pas été offert (jeudi 17 décembre)');
    expect(flagWords({ flag: 'url', words: 'www.x.com' })).toBe('un lien (www.x.com)');
  });
});
