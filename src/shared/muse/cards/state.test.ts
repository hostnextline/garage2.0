/* The life of a card (contract §3.4, §8.1, §8.4, §7.5): its state from the server's card and this phone, the buttons
   the preview offers, the steps that went before a refusal, where « Modifier » goes, what « Réserver » waits for, and
   the moments' words (never a mechanic's name; an area without minutes; « Meilleur » never on an unmeasured one). */
import { describe, it, expect, beforeEach } from 'vitest';
import { lang } from '../../../lib/i18n';
import { replaceLocal } from '../../../data/store';
import type { ActionCard, BookingCard, CardMoment, ProposalBase } from '../cardTypes';
import { phaseOf, actionable, choiceKey, stepsWent, modifyWay, bookingMissing } from './state';
import { cardAfterRefusal } from './useCard';
import { momentWords, dayShort } from './words';

const NOW = Date.parse('2026-12-15T15:00:00Z');
const base = (o: Partial<ProposalBase> = {}): ProposalBase => ({
  id: '7b0c6f7e-1d2a-4f3b-9c5e-0a1b2c3d4e5f', kind: 'move', status: 'proposed', expires_at: '2026-12-15T15:10:00Z', target: { job_id: 'J1' },
  tainted: null, choices: [], changed: null, refused: null, steps: [], done: null, ...o
});

beforeEach(() => { lang.value = 'fr'; replaceLocal('settings', [{ id: '1', booking: { blocks: [{ key: 'am', start: 480, end: 720 }, { key: 'pm', start: 780, end: 1020 }, { key: 'eve', start: 1020, end: 1200 }] } } as never]); });

describe('the state of a card (§3.4)', () => {
  it('« En attente » → « J’applique… » → « Fait ✓ » | refused | changed | other device | cancelled | expired', () => {
    expect(phaseOf(base(), NOW)).toBe('waiting');
    expect(phaseOf(base(), NOW, { busy: true })).toBe('running');
    expect(phaseOf(base({ status: 'done' }), NOW)).toBe('done');
    expect(phaseOf(base({ status: 'refused' }), NOW)).toBe('refused');
    expect(phaseOf(base({ changed: 'Denis a été déplacé' }), NOW)).toBe('changed');
    expect(phaseOf(base(), NOW, { pending: true })).toBe('pending');
    // running on the server, not from this phone: another device of this person has it
    expect(phaseOf(base({ status: 'running' }), NOW)).toBe('pending');
    expect(phaseOf(base({ status: 'cancelled' }), NOW)).toBe('cancelled');
    expect(phaseOf(base({ status: 'expired' }), NOW)).toBe('expired');
    expect(phaseOf(base({ status: 'shadow' }), NOW)).toBe('shadow');
    expect(phaseOf(base(), NOW, { continued: true })).toBe('continued');
  });
  it('a card past its time is expired by itself, even before the server says so; a moments row too', () => {
    expect(phaseOf(base({ expires_at: '2026-12-15T14:59:59Z' }), NOW)).toBe('expired');
    expect(phaseOf(base({ status: 'draft' }), NOW)).toBe('draft');
    expect(phaseOf(base({ status: 'draft', expires_at: '2026-12-15T14:00:00Z' }), NOW)).toBe('expired');
  });
  it('the buttons only while it waits (or after a change, with the new preview)', () => {
    expect(['waiting', 'changed'].every((p) => actionable(p as never))).toBe(true);
    expect(['running', 'pending', 'done', 'refused', 'cancelled', 'expired', 'continued', 'shadow', 'draft'].some((p) => actionable(p as never))).toBe(false);
  });
  it('the extra buttons are worded by kind: « Déplacer quand même » for a move, « Enregistrer quand même » for a day', () => {
    expect(choiceKey('move', { choice: 'late_ok' })).toBe('museCards.choice.lateMove');
    expect(choiceKey('moves', { choice: 'late_ok' })).toBe('museCards.choice.lateSave');
    expect(choiceKey('booking', { choice: 'force' })).toBe('museCards.choice.force');
    expect(choiceKey('move', { choice: 'earliest', at: 486 })).toBe('museCards.choice.earliest');
  });
  it('a refused step: the ones that went before it are said, once each (§8.2.4)', () => {
    expect(stepsWent([{ step: 'customer', ok: true, code: null }, { step: 'vehicle', ok: true, code: null }, { step: 'book', ok: false, code: 'block_full' }])).toEqual(['customer', 'vehicle']);
    expect(stepsWent([{ step: 'item:1', ok: true, code: null }, { step: 'item:2', ok: true, code: null }, { step: 'price:x', ok: false, code: 'not_allowed' }])).toEqual(['item']);
    expect(stepsWent([{ step: 'book', ok: true, code: null }])).toEqual([]);
  });
});

describe('a refusal read into the card', () => {
  const c: ActionCard = { type: 'action', title: 'x', lines: [], warnings: [], ask: null, message: null, place: null, ...base() };
  it('changed: the new card the server sent; pending: another device; expired; else refused with the server’s words', () => {
    const fresh = { ...c, changed: 'Denis a été déplacé' };
    expect(cardAfterRefusal(c, { ok: false, code: 'changed', error: 'x', card: fresh }).card).toBe(fresh);
    expect(cardAfterRefusal(c, { ok: false, code: 'pending', error: 'x' }).local).toEqual({ pending: true });
    expect((cardAfterRefusal(c, { ok: false, code: 'expired', error: 'x' }).card as ProposalBase).status).toBe('expired');
    const r = cardAfterRefusal(c, { ok: false, code: 'block_full', error: 'Ce bloc est plein.' }).card as ProposalBase;
    expect(r.status).toBe('refused');
    expect(r.refused).toEqual({ code: 'block_full', error: 'Ce bloc est plein.' });
  });
});

describe('« Modifier » opens the app’s own screen (§8.4)', () => {
  it('booking → the booking screen filled from the proposal; move → the job’s own move; a day → its order', () => {
    expect(modifyWay({ ...base({ kind: 'booking' }) })).toEqual({ way: 'book', href: '#/book?muse=7b0c6f7e-1d2a-4f3b-9c5e-0a1b2c3d4e5f' });
    expect(modifyWay({ ...base({ kind: 'chat_booking' }) }).way).toBe('book');
    expect(modifyWay(base())).toEqual({ way: 'move', href: '#/job/J1?do=move' });
    expect(modifyWay(base({ kind: 'moves', target: { day: '2026-12-16' } }))).toEqual({ way: 'order', day: '2026-12-16' });
    expect(modifyWay(base({ kind: 'job_change' }))).toEqual({ way: 'edit', href: '#/job/J1?do=edit' });
    expect(modifyWay(base({ kind: 'customer', target: { customer_id: 'C1' } }))).toEqual({ way: 'edit', href: '#/customer/C1?do=edit' });
  });
  it('a text: its words editable on the card (free words only); anything else: « Dis à Muse ce qu’il faut changer »', () => {
    expect(modifyWay({ ...base({ kind: 'text' }), message: { editable: true } })).toEqual({ way: 'words' });
    expect(modifyWay({ ...base({ kind: 'text' }), message: { editable: false } })).toEqual({ way: 'tell' });
    expect(modifyWay(base({ kind: 'payment' }))).toEqual({ way: 'tell' });
    expect(modifyWay(base({ kind: 'move', target: {} }))).toEqual({ way: 'tell' });
  });
});

describe('« Réserver » waits for (§7.5)', () => {
  const card = (o: Partial<BookingCard> = {}) => ({ place: null, new_customer: null, ...o }) as Pick<BookingCard, 'place' | 'new_customer'>;
  const NEW = { first_name: 'Marc', last_name: null, company: null, lang: 'fr' as const, phone: null, to_check: false };
  it('a sure address when the card asks one', () => {
    expect(bookingMissing(card())).toBeNull();
    expect(bookingMissing(card({ place: { required: true, prefill: '12 rue X', picked: null } }))).toBe('place');
    expect(bookingMissing(card({ place: { required: true, prefill: null, picked: { address: '12 rue X', unit: null, postal_code: null, city: 'Laval', lat: 45.6, lng: -73.7 } } }))).toBeNull();
    expect(bookingMissing(card({ place: { required: false, prefill: null, picked: null } }))).toBeNull();
  });
  it('a new customer: a first name, and a cell phone the server holds or the person typed (10 digits)', () => {
    expect(bookingMissing(card({ new_customer: NEW }))).toBe('phone');
    expect(bookingMissing(card({ new_customer: NEW }), { phone: '514 555-12' })).toBe('phone');
    expect(bookingMissing(card({ new_customer: NEW }), { phone: '1 (514) 555-1234' })).toBeNull();
    expect(bookingMissing(card({ new_customer: { ...NEW, phone: '5145551234' } }))).toBeNull();
    expect(bookingMissing(card({ new_customer: { ...NEW, phone: '5145551234' } }), { first_name: '  ' })).toBe('name');
  });
});

describe('a moment in words (§3.4, §7.5)', () => {
  const m = (o: Partial<CardMoment> = {}): CardMoment => ({ n: 1, day: '2026-12-17', block: 'pm', win_start: null, win_end: null, flex: false, kind: 'truck', add_min: 12, unmeasured: false, best: true, ask: null, ...o });
  it('« Jeu. 17 déc. », the block’s hours, « Avec le camion », « + 12 min de route », « Meilleur »', () => {
    expect(dayShort('2026-12-17', 'fr')).toMatch(/^Jeu\.? 17 déc\.?$/);
    // the hours and the road never break across two lines (ERRATA 70: no-break spaces)
    expect(momentWords(m(), 'fr')).toEqual({ day: dayShort('2026-12-17', 'fr'), hours: '13\u00a0h\u00a0–\u00a017\u00a0h', kind: 'Avec\u00a0le\u00a0camion', road: '+\u00a012\u00a0min\u00a0de\u00a0route', best: true });
    expect(momentWords(m({ kind: 'car' }), 'en').kind).toBe('With\u00a0the\u00a0car');
  });
  it('a window, a flexible day', () => {
    expect(momentWords(m({ block: 'day', win_start: 840, win_end: 1080 }), 'fr').hours).toBe('14\u00a0h\u00a0–\u00a018\u00a0h');
    expect(momentWords(m({ block: 'day', flex: true }), 'fr').hours).toBe('Dans la journée');
  });
  it('not measured: said so, never « Meilleur »; an area: no minutes at all', () => {
    expect(momentWords(m({ unmeasured: true, add_min: null }), 'fr')).toMatchObject({ road: 'Route pas encore mesurée', best: false });
    expect(momentWords(m(), 'fr', true)).toMatchObject({ road: null, best: false });
  });
});
