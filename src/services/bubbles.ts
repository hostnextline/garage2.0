/* What the floating hosts of the frame share (✨ Muse, « Appel entrant », « Texto entrant »), and what Réglages asks them.
   The hosts themselves stay in their sections (features/muse/host.tsx, features/booking/CallBanner.tsx,
   features/conversation/TextHost.tsx). No screen here. */
import { signal } from '@preact/signals';
import { isOwner, preview, access } from '../data/auth';
import { settings } from '../data/select';

/* ---------- ✨ Muse ---------- */
const OPEN = 'his-muse-open';
function stored(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } }
// Hermes is gone (Part 31): its choices kept on the device go with it (nothing of Hermes is kept)
try { for (const k of ['his-hermes-open', 'his-hermes-lang', 'his-hermes-voice']) localStorage.removeItem(k); } catch { /* private window */ }

/** the panel (computer) or the sheet (phone) is open; kept on the device, so a reload comes back to Muse */
export const museOpen = signal(stored(OPEN) === '1');
export function setMuseOpen(v: boolean) {
  museOpen.value = v;
  try { localStorage.setItem(OPEN, v ? '1' : '0'); } catch { /* private window: until the app closes */ }
}
/** the panel folded into ✨ because a screen was opened for the person (a card's « Modifier », Muse's own `open_screen` on
    a computer narrower than 1 680 px): Muse's host shows « Muse a ouvert : {words} · Revenir à Muse » (`words` null: the
    plain « Revenir à Muse »), as the phone's sheet does (contract §3.2, §3.3; fix2 B) */
export const museFolded = signal<{ words: string | null; at: number } | null>(null);
/** the line « Muse a ouvert : … · Revenir à Muse » the shell's banners show (MuseBack, in the page's flow: errata 14),
    set by Muse's host when its panel folded for a screen; null = none */
export const museBack = signal<{ words: string | null; at: number } | null>(null);
export function foldMuse(words: string | null) {
  setMuseOpen(false);
  museFolded.value = { words, at: Date.now() };
}

/** the place in the phone's top bar where ✨ sits (ERRATA 62: on a phone a floating button cannot keep a lane, so ✨ moves
    out of the content, into the top bar at its right end): set by the top bar (bars.tsx), filled by Muse's host (whose
    code is a file of its own); null = no top bar (a computer: ✨ floats in its lane) */
export const museSlot = signal<HTMLElement | null>(null);

/** the switches of `settings.muse` the app reads (Réglages → Muse, contract §14.1): on for the team, each role's switch
    (missing = on), the admin's account (Hassan's, set by SQL only), the month's budget */
export interface MuseSwitch { on: boolean; roles: Record<string, boolean>; admin: string | null; budget: number | null }
export function museSwitchOf(v: unknown): MuseSwitch {
  const m = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const roles = m.roles && typeof m.roles === 'object' ? m.roles as Record<string, unknown> : {};
  return {
    on: m.on === true,
    roles: Object.fromEntries(Object.entries(roles).map(([k, x]) => [k, x !== false])),
    admin: typeof m.admin_staff === 'string' && m.admin_staff ? m.admin_staff : null,
    budget: typeof m.budget_usd === 'number' && Number.isFinite(m.budget_usd) ? m.budget_usd : null
  };
}
const museSwitch = () => museSwitchOf(settings.value.muse);

/** who sees ✨ (contract §3.1, §11): `on` = everyone whose role has Muse on (an owner always, when Muse is on); `off` = an
    owner while Muse is off for the team (the button stays and says where to switch it on); `hidden` = nobody signed in,
    « Voir l'app comme… », or a role with Muse off. The server decides in the end. */
export type MuseState = 'hidden' | 'off' | 'on';
export function museState(): MuseState {
  const a = access.value;
  if (!a || preview.value) return 'hidden';
  const s = museSwitch();
  if (a.owner) return s.on ? 'on' : 'off';
  return s.on && a.roles.some((r) => r !== 'owner' && s.roles[r] !== false) ? 'on' : 'hidden';
}
/** Hassan's account (`settings.muse.admin_staff`, §22.1): « Demandes de changement »; the server checks it again */
export function isMuseAdmin(): boolean { const a = access.value; return !!a?.owner && !preview.value && museSwitch().admin === a.id; }
/** the month's ceiling in US dollars (the owner's words of « budget atteint ») */
export function museBudget(): number | null { return museSwitch().budget; }

/** Muse's sheet covers the screen (a phone): the « Texto entrant » window waits as a head meanwhile. On a computer the panel
    is docked beside the screen and the window stays, left of it (contract §3.3). */
export function museCovers(open: boolean, isWide: boolean): boolean { return open && !isWide; }

/** the customer's text in the conversation window on screen (its `incoming_texts` id), for Muse's « where » (§5.3.3) */
export const textInView = signal<string | null>(null);

/* ---------- « Appel entrant » ---------- */
export interface IncomingCall { id: string; phone: string; name: string | null; at: string }
/** Appel entrant with the number (10 digits) and the name already there */
export function callLink(c: Pick<IncomingCall, 'phone' | 'name'>): string {
  const d = c.phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return `/call?phone=${encodeURIComponent(d)}${c.name ? `&name=${encodeURIComponent(c.name)}` : ''}`;
}
let askCalls: (() => void) | null = null;
/** the host on screen says how to look now (null when it leaves) */
export function onCheckCalls(look: (() => void) | null) { askCalls = look; }
/** look now (after « Essayer » in Réglages) */
export const checkCalls = () => askCalls?.();

/** this account gets the incoming calls: an owner who switched them on */
export function callsOn(): boolean { return isOwner() && !preview.value && access.value?.prefs?.calls === true; }

/* ---------- « Texto entrant » ---------- */
let askTexts: (() => void) | null = null;
/** the host on screen says how to look now (null when it leaves) */
export function onCheckTexts(look: (() => void) | null) { askTexts = look; }
/** look now (after « Essayer » in Réglages) */
export const checkTexts = () => askTexts?.();

/** the texts come to this account: an owner who switched them on for themself (Réglages → Branchements) */
export function textsOn(): boolean { return isOwner() && !preview.value && access.value?.prefs?.texts === true; }
