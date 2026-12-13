/* ✨ Muse: the phone's own voice (contract §3.2, §17 question 11). Dictation (« Parler »: the browser's speech recognition,
   in French of Québec or in English, chosen in ⋯), reading an answer out loud (« Lire », and « Lire les réponses à voix
   haute » for every answer), and on a phone the send after silence: when the person stops talking, « Envoi dans 3 s ·
   Annuler » counts down, then the question goes. A browser without dictation simply has no 🎤. The two choices are kept on
   the device. Pure parts tested in speech.test.ts. */

/* ---------- the choices kept on this device ---------- */
const LANG = 'his-muse-dictee', VOICE = 'his-muse-voix';
export type DictLang = 'fr-CA' | 'en-CA';
function read(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } }
// a private window or full storage: the choice holds until the app closes
function write(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* not kept on this device */ } }
/** « Langue de la dictée » (French first) */
export function dictLang(): DictLang { return read(LANG) === 'en-CA' ? 'en-CA' : 'fr-CA'; }
export function setDictLang(v: DictLang) { write(LANG, v); }
/** « Lire les réponses à voix haute » */
export function voiceOn(): boolean { return read(VOICE) === '1'; }
export function setVoiceOn(v: boolean) { write(VOICE, v ? '1' : '0'); }

/* ---------- reading out loud ---------- */
/** an answer as it is spoken: no marks of formatting (bold, lists, tables, headings), one piece per sentence or line */
export function spoken(text: string): string[] {
  return text
    .split('\n')
    .filter((line) => !/^\s*\|?\s*:?-{3,}/.test(line))                     // a table's line of dashes
    .map((line) => line.replace(/^\s*(?:#{1,6}\s+|[-*•]\s+|>\s?|\d+[.)]\s+)/, '').replace(/[*_`#>]/g, '').replace(/\s*\|\s*/g, ', ').replace(/^,\s*|,\s*$/g, ''))
    .flatMap((line) => line.match(/[^.!?]+[.!?]*/g) || [])
    .map((s) => s.trim())
    .filter((s) => /[\p{L}\p{N}]/u.test(s));
}
/** French or English, from the small words of the text (the voice must match the words, not the app's language) */
export function voiceLang(text: string, fallback: DictLang = 'fr-CA'): DictLang {
  const words = text.toLowerCase().match(/[\p{L}']+/gu) || [];
  const fr = words.filter((w) => /^(le|la|les|des|du|est|et|pour|tu|ton|ta|tes|une|un|avec|que|qui|pas|dans|sur|au|aux|je|il|elle)$/.test(w)).length;
  const en = words.filter((w) => /^(the|and|is|are|for|you|your|with|that|this|to|of|in|on|it|at|be)$/.test(w)).length;
  return fr === en ? fallback : fr > en ? 'fr-CA' : 'en-CA';
}
function synth(): SpeechSynthesis | null {
  try { return typeof window !== 'undefined' && window.speechSynthesis ? window.speechSynthesis : null; } catch { return null; }
}
/** the phone can read out loud (« Lire » is shown only then) */
export function canSpeak(): boolean { return !!synth() && typeof SpeechSynthesisUtterance !== 'undefined'; }
export function speak(text: string, fallback: DictLang = 'fr-CA') {
  const ss = synth();
  if (!ss || typeof SpeechSynthesisUtterance === 'undefined') return;
  ss.cancel();
  const l = voiceLang(text, fallback);
  const voices = ss.getVoices();
  const v = voices.find((x) => x.lang === l) || voices.find((x) => x.lang?.toLowerCase().startsWith(l.slice(0, 2)));
  for (const part of spoken(text)) { const u = new SpeechSynthesisUtterance(part); u.lang = l; if (v) u.voice = v; ss.speak(u); }
}
export function stopSpeaking() { synth()?.cancel(); }

/* ---------- dictation ---------- */
export interface Recognition {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
export type RecognitionClass = new () => Recognition;
type Policy = { allowsFeature?: (f: string) => boolean };

/** the browser's dictation, when it has one AND the site lets it use the microphone (the host's Permissions-Policy can
    switch the microphone off for the whole site: then 🎤 would only ever answer « not allowed ») */
export function recognition(w: Window & typeof globalThis = window): RecognitionClass | null {
  const g = w as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass; document?: { permissionsPolicy?: Policy; featurePolicy?: Policy } };
  const R = g.SpeechRecognition || g.webkitSpeechRecognition || null;
  if (!R) return null;
  const policy = g.document?.permissionsPolicy || g.document?.featurePolicy;
  try { if (policy?.allowsFeature && !policy.allowsFeature('microphone')) return null; } catch { /* an old browser: try anyway */ }
  return R;
}
/** the words heard so far, after what was already in the box */
export function heard(before: string, results: ArrayLike<ArrayLike<{ transcript: string }>>): string {
  let s = '';
  for (let i = 0; i < results.length; i++) s += results[i][0]?.transcript || '';
  s = s.trim();
  return before.trim() ? (s ? `${before.trimEnd()} ${s}` : before) : s;
}

/* ---------- the send after silence (phones) ---------- */
export const SEND_AFTER_S = 3;
export interface Countdown { cancel(): void }
/** counts down one second at a time (`tick(3)`, `tick(2)`, `tick(1)`), then `done()`; cancel() stops it for good */
export function countdown(seconds: number, tick: (left: number) => void, done: () => void): Countdown {
  let left = seconds, timer: ReturnType<typeof setTimeout> | null = null;
  const step = () => {
    if (left <= 0) { timer = null; done(); return; }
    tick(left);
    left -= 1;
    timer = setTimeout(step, 1000);
  };
  step();
  return { cancel() { if (timer) clearTimeout(timer); timer = null; left = -1; } };
}
