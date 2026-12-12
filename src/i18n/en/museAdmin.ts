/* Muse’s back office, Hassan’s account only (contract §22): “Change requests” (the ⋯ of Muse’s panel). */
import type { museAdmin as fr } from '../fr/museAdmin';

export const museAdmin: typeof fr = {
  requests: 'Change requests',
  intro: 'What you asked the developer through Muse. The developer sets “In progress” when starting, then “Done” or “Declined”.',
  loading: 'Loading your requests…',
  failed: 'The requests do not load.',
  retry: 'Try again',
  empty: 'No request yet.',
  emptyHow: 'Tell Muse: “Change request: …”, then “Send to the developer” on the card.',
  status: { nouvelle: 'New', en_cours: 'In progress', faite: 'Done', refusee: 'Declined' },
  sent: 'Sent on {date}',
  sentToday: 'Today, {time}',
  done: 'Finished on {date}',
  doneToday: 'Finished today, {time}',
  screen: 'Screen: {screen}',
  screens: { job: 'An appointment', customer: 'A customer’s file', vehicle: 'A car’s file', invoice: 'An invoice', quote: 'An estimate', call: 'Incoming call', coffre: 'Coffre', needs: 'The week’s needs' },
  shots: { one: '{n} screenshot', other: '{n} screenshots' },
  words: 'Your words',
  summary: 'Muse’s summary',
  devNotes: 'Developer’s note',
  myNotes: 'Your notes',
  myNotesHelp: 'Add a detail for the developer. It is read with your request.',
  saveNotes: 'Save my notes',
  saved: 'Notes saved'
};
