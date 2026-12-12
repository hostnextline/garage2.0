/* « Demandes de changement » says the screen's name, never its address (ERRATA-v2 57 e: « Écran : /agenda » on the
   photographer's picture). */
import { describe, it, expect, beforeEach } from 'vitest';
import { lang } from '../../../lib/i18n';
import { screenName } from './screenName';

beforeEach(() => { lang.value = 'fr'; });

describe('screenName', () => {
  it('a screen of the menu: its menu words', () => {
    expect(screenName('/agenda')).toBe('Agenda');
    expect(screenName('/agenda/2026-12-17')).toBe('Agenda');
    expect(screenName('/')).toBe('Aujourd’hui');
    expect(screenName('/map')).toBe('Carte');
    expect(screenName('/book')).toBe('Réserver');
    expect(screenName('#/oil?tab=due')).toBe('Rappels d’huile');
  });
  it('Réglages and its section', () => {
    expect(screenName('/settings')).toBe('Réglages');
    expect(screenName('/settings/muse')).toBe('Réglages → Muse');
    expect(screenName('/settings/nope')).toBe('Réglages');
  });
  it('a screen of one thing', () => {
    expect(screenName('/job/7b0c6f7e-1d2a-4f3b-9c5e-0a1b2c3d4e5f')).toBe('Un rendez-vous');
    expect(screenName('/customer/7b0c6f7e-1d2a-4f3b-9c5e-0a1b2c3d4e5f')).toBe('La fiche d’un client');
  });
  it('an address the app does not know, or none: nothing (never the address itself); English too', () => {
    expect(screenName('/zorblatt/12')).toBeNull();
    expect(screenName(null)).toBeNull();
    lang.value = 'en';
    expect(screenName('/agenda')).toBe('Schedule');
    expect(screenName('/settings/muse')).toBe('Settings → Muse');
  });
});
