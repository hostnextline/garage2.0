import { describe, it, expect } from 'vitest';
import { bookedBy } from './bookedBy';

// 9 Nov., 14 h 32 on the garage's clock (Montréal, UTC−5 in November): the words follow Montréal, whatever the phone's zone
const at = '2026-11-09T19:32:00Z';
describe('« Réservé par »', () => {
  it('names the team member and when', () => {
    expect(bookedBy({ source: 'phone', created_by: 'x', created_at: at }, 'Nadia', 'fr')).toMatch(/^Nadia, le 9 nov\.?( 2026)?, 14 h 32$/);
    expect(bookedBy({ source: 'phone', created_by: 'x', created_at: at }, 'Nadia', 'en')).toMatch(/^Nadia, Nov\.? 9(, 2026)?, 2:32/);
  });
  it('says how: on the spot, from an estimate, by the customer online', () => {
    expect(bookedBy({ source: 'walk_in', created_by: 'x', created_at: at }, 'Saleh', 'fr')).toMatch(/^Saleh, sur place, le /);
    expect(bookedBy({ source: 'quote', created_by: 'x', created_at: at }, 'Hassan', 'fr')).toMatch(/^Hassan, depuis une estimation, le /);
    expect(bookedBy({ source: 'web', created_by: null, created_at: at }, '', 'fr')).toMatch(/^Le client, en ligne, le /);
  });
  it('a member this phone does not know, or nobody recorded', () => {
    expect(bookedBy({ source: 'phone', created_by: 'x', created_at: at }, '', 'fr')).toMatch(/^Quelqu’un de l’équipe, le /);
    expect(bookedBy({ source: 'phone', created_by: null, created_at: at }, '', 'fr')).toBeNull();
  });
});

// Part 31 (contract §9): `jobs.via = 'muse'` set by the server when a person confirms Muse's card, or the pilot books
describe('« Réservé par … avec Muse »', () => {
  it('a person who confirmed Muse’s card', () => {
    expect(bookedBy({ source: 'phone', created_by: 'h', created_at: at, via: 'muse' }, 'Hassan', 'fr', null)).toMatch(/^Hassan avec Muse, le 9 nov\.?( 2026)?, 14 h 32$/);
    expect(bookedBy({ source: 'phone', created_by: 'h', created_at: at, via: 'muse' }, 'Hassan', 'en', null)).toMatch(/^Hassan with Muse, Nov\.? 9/);
    expect(bookedBy({ source: 'walk_in', created_by: 's', created_at: at, via: 'muse' }, 'Saleh', 'fr', null)).toMatch(/^Saleh, sur place, avec Muse, le /);
    expect(bookedBy({ source: 'phone', created_by: 'h', created_at: at, via: 'muse' }, '', 'fr', null)).toMatch(/^Quelqu’un de l’équipe avec Muse, le /);
  });
  it('the pilot « Muse (auto) » is named alone, never « Muse (auto) avec Muse »', () => {
    expect(bookedBy({ source: 'phone', created_by: 'bot', created_at: at, via: 'muse' }, 'Muse (auto)', 'fr', 'bot')).toMatch(/^Muse \(auto\), le 9 nov/);
  });
  it('no `via` (a server of before Part 31, or booked by hand): as before', () => {
    expect(bookedBy({ source: 'phone', created_by: 'h', created_at: at, via: null }, 'Hassan', 'fr', null)).toMatch(/^Hassan, le /);
    expect(bookedBy({ source: 'web', created_by: null, created_at: at, via: 'muse' }, '', 'fr', null)).toMatch(/^Le client, en ligne, le /);
  });
});
