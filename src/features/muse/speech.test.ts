/* ✨ Muse: the voice (contract §3.2, §15.1, §17 question 11): reading out loud without the formatting marks, dictation
   only where it can work, what is heard after what was typed, the phone's « Envoi dans 3 s · Annuler ». */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { spoken, voiceLang, recognition, heard, countdown, dictLang, setDictLang, voiceOn, setVoiceOn, speak, SEND_AFTER_S } from './speech';

class FakeRec {}
const win = (o: Record<string, unknown>) => o as unknown as Window & typeof globalThis;
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe('reading an answer out loud', () => {
  it('no formatting marks: bold, headings, lists, a table read as its cells', () => {
    expect(spoken('## Ta journée\n**Trois arrêts.** Commence par Jean.\n- Civic 2012\n1. Freins\n| Jour | Heure |\n|---|---|\n| mardi | 9 h |'))
      .toEqual(['Ta journée', 'Trois arrêts.', 'Commence par Jean.', 'Civic 2012', 'Freins', 'Jour, Heure', 'mardi, 9 h']);
  });
  it('the voice follows the words (French or English), the app’s language when it cannot tell', () => {
    expect(voiceLang('Vérifie les plaquettes avant, puis la pression des pneus dans le camion.')).toBe('fr-CA');
    expect(voiceLang('Check the front pads first, then the tire pressure in the truck.')).toBe('en-CA');
    expect(voiceLang('P0420', 'en-CA')).toBe('en-CA');
  });
  it('speaks each piece in the voice of its language; a phone without voices simply says nothing', () => {
    const said: { text: string; lang: string }[] = [];
    const ss = { cancel: vi.fn(), getVoices: () => [{ lang: 'fr-CA' }], speak: (u: { text: string; lang: string }) => said.push(u) };
    vi.stubGlobal('speechSynthesis', ss);
    vi.stubGlobal('SpeechSynthesisUtterance', class { lang = ''; voice: unknown = null; constructor(public text: string) {} });
    speak('**Oui.** Tu peux y aller.');
    expect(ss.cancel).toHaveBeenCalled();
    expect(said.map((u) => [u.text, u.lang])).toEqual([['Oui.', 'fr-CA'], ['Tu peux y aller.', 'fr-CA']]);
    vi.unstubAllGlobals();
    expect(() => speak('Rien')).not.toThrow();
  });
});

describe('dictation', () => {
  it('🎤 only where dictation can work: the browser has it and the site allows the microphone', () => {
    expect(recognition(win({}))).toBeNull();
    expect(recognition(win({ webkitSpeechRecognition: FakeRec }))).toBe(FakeRec);
    expect(recognition(win({ SpeechRecognition: FakeRec, document: { permissionsPolicy: { allowsFeature: (f: string) => f !== 'microphone' } } }))).toBeNull();
    expect(recognition(win({ SpeechRecognition: FakeRec, document: { featurePolicy: { allowsFeature: () => true } } }))).toBe(FakeRec);
  });
  it('what is heard goes after what was typed', () => {
    expect(heard('Bruit ', [[{ transcript: 'au freinage' }]])).toBe('Bruit au freinage');
    expect(heard('', [[{ transcript: 'Bon' }], [{ transcript: 'jour' }]])).toBe('Bonjour');
    expect(heard('Allo', [])).toBe('Allo');
  });
  it('the language of the dictation and the reading out loud are kept on the device (French first)', () => {
    expect(dictLang()).toBe('fr-CA');
    setDictLang('en-CA');
    expect(dictLang()).toBe('en-CA');
    expect(voiceOn()).toBe(false);
    setVoiceOn(true);
    expect(voiceOn()).toBe(true);
  });
});

describe('the send after silence on a phone: « Envoi dans 3 s · Annuler »', () => {
  it('3, 2, 1, then it sends', () => {
    vi.useFakeTimers();
    const ticks: number[] = [];
    const done = vi.fn();
    countdown(SEND_AFTER_S, (n) => ticks.push(n), done);
    expect(ticks).toEqual([3]);
    vi.advanceTimersByTime(2000);
    expect(ticks).toEqual([3, 2, 1]);
    expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(done).toHaveBeenCalledTimes(1);
  });
  it('« Annuler » before the end: nothing is sent, ever', () => {
    vi.useFakeTimers();
    const done = vi.fn();
    const c = countdown(SEND_AFTER_S, () => undefined, done);
    vi.advanceTimersByTime(1500);
    c.cancel();
    vi.advanceTimersByTime(10000);
    expect(done).not.toHaveBeenCalled();
  });
});
