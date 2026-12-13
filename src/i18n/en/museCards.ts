/* Muse's cards (contract §3.4, §8, §21, §22): buttons, states, booking, the day's order. The « before → after » lines
   and the warnings of an `action` / `setting` card are written by the server; everything else is here. */
import type { museCards as fr } from '../fr/museCards';

export const museCards: typeof fr = {
  confirm: 'Confirm',
  modify: 'Edit',
  otherTime: 'Pick another time',
  cancel: 'Cancel',
  book: 'Book',
  save: 'Save',
  open: 'Open',
  undo: 'Put it back',
  choice: {
    force: 'Book anyway',
    lateMove: 'Move anyway',
    lateSave: 'Save anyway',
    earliest: 'Set to {time}'
  },
  state: {
    waiting: 'Waiting for your confirmation',
    running: 'Applying…',
    done: 'Done ✓',
    refused: 'Refused: {why}',
    changed: 'It changed since: {what}',
    pending: 'Already running on your other device',
    cancelled: 'Cancelled',
    replaced: 'Replaced by a newer card',
    booked: 'This customer was just booked by another card',
    bookedAfter: 'This customer was already booked ({when}) after this card.',
    sibling: 'This customer was just booked by the other card',
    expired: 'Expired: ask Muse again',
    continued: 'Continued in the app',
    shadow: 'Trial: nothing was done',
    went: 'Done before the refusal: {steps}',
    offline: 'No network: nothing was sent. Try again when you have a signal.',
    tellMuse: 'Tell Muse what to change.'
  },
  steps: {
    customer: 'the customer’s file', contact: 'the texting contact', vehicle: 'the car', book: 'the appointment', job: 'the job',
    text: 'the text', move: 'the move', order: 'the day’s order', cancel: 'the cancellation', fields: 'the changes',
    duration: 'the length', item: 'a work line', remove: 'a line removed', price: 'a price', longer: 'the longer time',
    draft: 'the invoice', finish: 'the final invoice', reopen: 'the reopened invoice', pay: 'the payment', told: 'told',
    note: 'the note', quote: 'the estimate', buy: 'the purchase', expense: 'the expense', service: 'the service', request: 'the request',
    day: 'some of the day’s texts'
  },
  taint: {
    read: 'Proposed after reading a customer’s message or someone else’s note: check it carefully.',
    chat: 'Proposed from the customer’s message'
  },
  map: {
    full: 'Full screen',
    noAccess: 'Map: no access',
    ownTruck: 'Map: your truck only',
    before: 'Before',
    after: 'After',
    area: '{label} (approx.)',
    title: 'On the map'
  },
  moments: {
    title: 'Possible times',
    best: 'Best',
    withCar: 'With the car',
    withTruck: 'With the truck',
    hours: '{from} – {to}',
    flex: 'During the day',
    road: '+ {d} of driving',
    unmeasured: 'Driving not measured yet',
    near: 'near {label}',
    exactLater: 'the exact time comes with the address',
    see: 'See on the map',
    more: 'See more ({n})',
    taken: 'That time is no longer free. The other times that day:',
    none: 'No free time to offer.'
  },
  booking: {
    title: 'Appointment to book',
    titleDone: 'Appointment booked',
    titleReplaced: 'Card replaced',
    titleBooked: 'Customer already booked',
    titleCancelled: 'Booking cancelled',
    titleContinued: 'Booking continued in the app',
    titleExpired: 'Card expired',
    titleRefused: 'Booking refused',
    newCustomer: 'New customer',
    toCheck: 'to check',
    firstName: 'First name',
    lastName: 'Last name',
    company: 'Company',
    phone: 'Cell phone',
    phoneHint: 'The customer’s number, typed by you.',
    carIs: 'Customer’s vehicle: {car}',
    noCar: 'No car chosen',
    byHour: 'by the hour',
    total: 'Total: {total} + tax',
    totalByHour: 'Total: by the hours',
    others: 'Other times',
    text: '{name} will get the confirmation text.',
    noText: 'No text: {why}',
    place: 'Appointment address',
    placeNeeded: 'Choose the address: the exact time comes with it, then “Book”.',
    dupe: 'Already on file: {name}',
    useDupe: 'Use this customer',
    whoFor: 'Who is it for?',
    orNew: 'Or a new customer:',
    pickCar: 'Which car?',
    problemIs: 'Problem: {text}',
    notesIs: 'Notes: {text}',
    hasAppt: '{name} already has an appointment {when}.',
    hasApptCar: '{name} already has an appointment {when} ({car}).',
    hasApptHint: 'For a second appointment for the same car, tap “Edit”.',
    when: '{day}, {hours}',
    allDay: 'during the day',
    someone: 'This customer',
    notOffered: 'This time is no longer offered: {why}.',
    notOfferedWhy: {
      full: 'there is no room left at that time',
      far: 'it adds too much driving to that day',
      kind: 'not with this vehicle',
      other: 'the schedule changed'
    }
  },
  noTextWhy: {
    sms_off: 'the customer does not want texts',
    no_phone: 'no cell phone on file',
    off: 'booking texts are switched off',
    quiet: 'the customer does not want texts',
    other: 'the text cannot go'
  },
  sms: {
    sent: 'Confirmation text sent ✓',
    sentText: 'Text sent ✓',
    already: 'The text had already been sent',
    nothing_new: 'Nothing new to tell them',
    no_phone: 'No cell phone on file: no text',
    quiet: 'The customer does not want texts',
    by_hand: 'Text to send by hand',
    show: 'See the text',
    busy: 'The text is on its way',
    failed: 'The text did not go',
    none: 'No text sent'
  },
  message: {
    to: 'To {to}',
    keep: 'Keep these words',
    never: 'A text sent cannot be taken back.',
    noSms: 'This customer does not want texts.'
  },
  order: {
    title: 'New order of the day',
    arrival: '{before} → {after}',
    late: 'late by {d}',
    over: '{truck} ends {d} after its hours',
    unmeasured: 'time: trips not measured yet',
    stale: 'The day changed since: ask Muse again.'
  },
  who: {
    title: 'This number belongs to several customers: who is it?'
  },
  setting: {
    follows: 'What follows'
  },
  request: {
    title: 'Change request: {title}',
    send: 'Send to the developer',
    words: 'Your words',
    summary: 'Muse’s summary',
    editSummary: 'Change the summary',
    shots: { one: '{n} screenshot', other: '{n} screenshots' },
    note: 'Note added to the request',
    screen: 'Screen: {screen}'
  },
  stop: {
    title: '{name} wrote STOP. Stop texting this customer?'
  },
  show: {
    call: 'Call',
    route: 'Directions',
    gone: 'Not on this phone.'
  },
  dayMap: {
    open: 'Open the map'
  },
  bookFill: {
    failed: 'Muse could not find that appointment to book: fill in the booking here.'
  },
  booked: {
    phone: '{who} with Muse, {when}',
    walkIn: '{who}, on the spot, with Muse, {when}'
  }
};
