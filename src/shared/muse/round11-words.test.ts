/* Round 11 (ERRATA-v2 70, the second shoot): words and lines elsewhere — today's text stamped without the year, the
   pilot's signature with typographic apostrophes, a duration in a draft never flagged as a number, the phone's tab bar
   never cutting its labels, room under the autopilot's controls, no-break spaces where a line broke badly (« Écran :
   Agenda », « « Faite » », « Pilote automatique » »). */
import { describe, it, expect } from 'vitest';
import { talkStamp } from '../../lib/dates';
import { lint, type LintFacts } from '../../../supabase/functions/muse/chat/lint';
import { SIGN } from '../../../supabase/functions/muse/pilot/caps';
import { museAdmin as fr } from '../../i18n/fr/museAdmin';
import { museChat as frChat } from '../../i18n/fr/museChat';

const disk = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync: (p: URL, enc: 'utf8') => string };
const src = import.meta.url.replace(/shared\/muse\/[^/]*$/, '');
const read = (p: string) => disk.readFileSync(new URL(src + p), 'utf8');
const facts = (o: Partial<LintFacts> = {}): LintFacts => ({ cents: [7999], days: ['2026-12-17'], weekdays: [1, 2, 3, 4, 5, 6], minutes: [480, 720], staff: [], others: [], phone: '4389016606', today: '2026-12-15', ...o });

describe('ERRATA 70: words and lines', () => {
  it('a text of today is stamped with its time only; this year without the year; another year in full', () => {
    const now = new Date();
    expect(talkStamp(now.toISOString())).not.toMatch(/\d{4}/);
    expect(talkStamp(now.toISOString())).toMatch(/^\d{1,2}\u00a0h(\u00a0\d\d)?$/);  // never broken (ERRATA 76)
    const sameYear = new Date(now.getFullYear(), now.getMonth() === 0 ? 1 : 0, 10, 15, 0).toISOString();
    expect(talkStamp(sameYear)).not.toMatch(new RegExp(String(now.getFullYear())));
    expect(talkStamp('2020-03-04T15:00:00Z')).toMatch(/2020/);
  });
  it('the pilot\'s signature has typographic apostrophes (the server\'s default and the screen\'s)', () => {
    expect(SIGN).not.toContain("'");
    expect(SIGN).toContain('l’assistant');
    expect(read('shared/muse/chat/PilotSettings.tsx')).not.toMatch(/sign: "— Muse, l'assistant/);
  });
  it('« environ 45 minutes » (a duration) is not a number to flag; an unexplained number still is', () => {
    expect(lint('Le travail prend environ 45 minutes.', facts()).map((f) => f.flag)).toEqual([]);
    expect(lint('Comptez 45 minutes de travail.', facts()).map((f) => f.flag)).toEqual([]);
    expect(lint('Comptez 65 pour la pièce.', facts()).map((f) => f.flag)).toContain('number');
  });
  it('the phone\'s tab bar never cuts a label (« Vue d\'ense… »): it takes two lines', () => {
    const shell = read('app/shell.css');
    expect(shell).not.toMatch(/\.tab span \{[^}]*text-overflow: ellipsis/);
    expect(shell).toMatch(/\.tab span \{[^}]*white-space: normal/);
  });
  it('room under the autopilot\'s controls (« Les jours », « Attendre … » were glued to the field above)', () => {
    expect(read('shared/muse/chat/chat.css')).toMatch(/\.muse-pilot-settings \{[^}]*gap: var\(--sp-4\)/);
  });
  it('no-break spaces where a line broke badly: « Écran : Agenda », « « Faite » », « « Pilote automatique » »', () => {
    expect(fr.screen).toContain('Écran : {screen}');
    expect(fr.intro).toContain('« Faite »');
    expect(frChat.settings.help).toContain('« Pilote automatique »');
    expect(frChat.settings.help).not.toMatch(/« | »/);
  });
});
