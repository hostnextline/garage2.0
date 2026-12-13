/* The cards Muse shows (contract §3.4, §7.5, §8, §21, §22) and the answers of their buttons (§5.1). A card is drawn by
   the app from ids and the server's preview; the model never writes one. TWO copies, byte for byte:
   supabase/functions/muse/cards.ts (the server) and src/shared/muse/cardTypes.ts (the app; src never imports supabase).
   src/shared/muse/act-server.test.ts compares them: change both or neither. This file imports nothing.

   A card goes to the app only, never to Meta (§7.0): positions, addresses and numbers may be in it. Words: the lines,
   title and warnings of an `action` / `setting` card (they differ by kind) are the server's, in the person's language;
   every other word on a card (buttons, states, « Total : … + tx », « Meilleur ») is the app's (src/i18n/{fr,en}/museCards.ts). */

/** a proposal's kind (`muse_actions.kind`, §14.1) */
export type ProposalKind =
  | 'booking' | 'walk_in' | 'move' | 'moves' | 'day_order' | 'cancel' | 'job_change' | 'work' | 'invoice' | 'payment'
  | 'text' | 'day_texts' | 'told' | 'customer' | 'vehicle' | 'note' | 'quote' | 'stock' | 'expense' | 'setting'
  | 'request' | 'chat_reply' | 'chat_booking' | 'auto_reply' | 'auto_booking' | 'auto_handoff';

/** a proposal's life (§8.1): draft (moments, 30 min) → proposed (15 min; chats 24 h) → running → done | refused |
    cancelled | expired; shadow = what the pilot WOULD have done (« Essai ») */
export type ProposalStatus = 'draft' | 'proposed' | 'running' | 'done' | 'refused' | 'cancelled' | 'expired' | 'shadow';

/** « Avec la voiture » / « Avec le camion »: what a customer is told, never a mechanic's name */
export type VehicleKind = 'car' | 'truck';

/** the ids a card is about (`muse_actions.target`): « Ouvrir », « Modifier » (§8.4) and the phone's copy use them */
export interface CardTarget { job_id?: string; customer_id?: string; vehicle_id?: string; invoice_id?: string; day?: string }

/** made after reading words the person did not write (§10.4, §21.2): `read` = « Proposé après lecture d'un message de
    client ou d'une note d'un autre : vérifie bien. », `chat` = « Proposé à partir d'un message du client »; `quote` = that
    text, scrubbed, ≤ 140 characters */
export interface CardTaint { via: 'read' | 'chat'; quote: string | null }

/** an extra button the preview offers, sent back as confirm's `choice` (§3.4, §8.2.3): `force` « Réserver quand même »
    (a full block; owner / office), `late_ok` « Déplacer / Enregistrer quand même » (exactly the late stops shown),
    `earliest` « Mettre à 8 h 06 » (`at`: minutes of the day) */
export type CardChoice = { choice: 'force' } | { choice: 'late_ok' } | { choice: 'earliest'; at: number };
export type Choice = CardChoice['choice'];

/** a step of « Confirmer » as it ended (§8.2.4): a refused step, and which ones went before it */
export interface CardStep { step: string; ok: boolean; code: string | null }

/** what every confirmable card carries */
export interface ProposalBase {
  /** the proposal (`muse_actions.id`): confirm, pick, revise, cancel, undo and proposal name it */
  id: string;
  kind: ProposalKind;
  status: ProposalStatus;
  /** ISO time: past it, « Expirée : redemande à Muse » */
  expires_at: string;
  target: CardTarget;
  tainted: CardTaint | null;
  choices: CardChoice[];
  /** « Ça a changé depuis : {quoi} » (back to `proposed` with a new preview) */
  changed: string | null;
  /** « Refusé : {raison du serveur} »: the refused step's or check's code and the server's words */
  refused: { code: string; error: string } | null;
  steps: CardStep[];
  /** « Fait ✓ »: « Ouvrir » (an app address) and « Remettre comme avant » (the kind has an undo, §7.3) */
  done: { href: string | null; undo: boolean } | null;
  /** a card cancelled by a newer one (ERRATA 72 d): `replaced` « Remplacée par une carte plus récente », `booked` « Ce
      client vient d’être réservé par une autre carte » (another card of the conversation was confirmed) — or, with the
      booking card's `appointment` (ERRATA 78), « Ce client a déjà été réservé (jeu. 17 déc., 8 h – 12 h) après cette
      carte. » (a job made anywhere after it); `sibling` « Ce client vient d’être réservé par l’autre carte » (two cards of
      one answer, ERRATA 79); else null */
  ended?: Ended;
  /** ISO time the card was made: an ended card's map is the day as it was then (ERRATA 102) */
  made_at?: string;
}
/** why a card no longer waits, when a newer card or a booking ended it (ERRATA 72 d, 78, 79), or « Modifier » handed it to
    the app's booking screen (`continued`, ERRATA 97) */
export type Ended = 'replaced' | 'booked' | 'sibling' | 'continued' | null;

/** a line « before → after », the server's words; before null = new, after null = gone */
export interface CardLine { label: string; before: string | null; after: string | null }
/** amber « Denis sera en retard de 25 min »; red a refusal the preview foresees */
export interface CardWarning { level: 'amber' | 'red'; words: string }

/** the server's row of a moment (« Vraies routes » on): the app's `ServerPlace` (src/domain/moment/serverPlace.ts) */
export interface CardRow {
  block?: string | null; truck?: string | null; rank?: number | null; route?: string[] | null; stops?: number | null;
  add_min?: number | null; add_km?: number | null; day_min?: number | null; day_km?: number | null; unmeasured?: number | null;
}
/** the map's ask (§8.3): the fields of the app's `PreviewAsk` (src/shared/moment/RoutePreview.tsx) the server knows; the
    app adds the stop's name and address from its own copy */
export interface CardAsk {
  day: string; block: string; truckId: string | null; lat: number; lng: number;
  /** the moment's words under the new stop */
  when: string;
  /** « Plages d'arrivée »: the arrival, minutes of the day */
  eta?: number | null;
  /** « Déplacer » to that very minute (`eta`) */
  exact?: boolean;
  /** the job being moved (left out of the day as it is) */
  exclude?: string | null;
  row?: CardRow | null;
}
/** an area's point (§7.5, §8.3): the day's routes and a pin « {Laval} (environ) », never « + N min » */
export interface CardArea { label: string; lat: number; lng: number }

/** a text the card sends (§7.3 propose_text): the EXACT words (a template's link as « [lien] ») and who gets them (name +
    last 4); `editable` = free words (`revise`); `sms_ok` false = « ne veut pas de textos » */
export interface CardMessage { to: string; words: string; editable: boolean; sms_ok: boolean }

/** `action` (§3.4): every kind without a card of its own */
export interface ActionCard extends ProposalBase {
  type: 'action';
  title: string;
  lines: CardLine[];
  warnings: CardWarning[];
  /** the real map (move, walk-in…); none without « Carte » (the app decides) */
  ask: CardAsk | null;
  message: CardMessage | null;
  /** an address picked in the card's AddressField (a customer's file, « for this appointment only »: §7.3); `revise
      {place}` sends it; « Confirmer » stays off while it is `required` and not `picked` */
  place: CardPlaceField | null;
}

/** a moment the planner offers (§7.5); `n` = its number in the moments row (`pick`) */
export interface CardMoment {
  n: number; day: string; block: string | null;
  /** « Plages d'arrivée »: the window, minutes of the day; `flex` = booked « flexible » (no window until the evening before) */
  win_start: number | null; win_end: number | null; flex: boolean;
  kind: VehicleKind | null;
  /** « + 12 min de route »; null = not measured, or an area (no minutes until the address is picked) */
  add_min: number | null;
  unmeasured: boolean;
  /** « Meilleur »: the first measured one, never an unmeasured one */
  best: boolean;
  /** « Voir sur la carte » */
  ask: CardAsk | null;
}

/** `moments` (§3.4, §7.5): the planner's places; a tap = `{action:'pick', id, offer: n}`, no model round */
export interface MomentsCard {
  type: 'moments';
  /** the moments row (`muse_actions`, status `draft`, 30 min) */
  id: string; status: ProposalStatus; expires_at: string;
  offers: CardMoment[];
  /** an area: « près de Laval · l'heure exacte avec l'adresse » */
  area: CardArea | null;
  /** the moment tapped was taken meanwhile: « Ce moment n'est plus libre » above that day's other places */
  taken: boolean;
  tainted: CardTaint | null;
  /** a newer card replaced it, or the customer was booked by another card or elsewhere (ERRATA 72 d, 78) */
  ended?: Ended;
}

/** a sure place picked in the card's `AddressField` (sent back as `place`) */
export interface CardPlace { address: string; unit: string | null; postal_code: string | null; city: string | null; lat: number; lng: number }
/** « Adresse du rendez-vous » (§7.5): `required` (an area, a new customer, « for this appointment only ») keeps
    « Réserver » off until `picked`; `prefill` = the address WORDS the server found in the raw question / texts */
export interface CardPlaceField { required: boolean; prefill: string | null; picked: CardPlace | null }

/** a booking's « Nouveau client » (§7.5, §21.2): `to_check` = the name came from GoHighLevel's contact (« à vérifier »);
    `phone` = the number the server holds (the person's own words, the text's or the call's number); null = the card's
    « Cellulaire » field, typed by the person */
export interface CardNewCustomer {
  first_name: string; last_name: string | null; company: string | null; lang: 'fr' | 'en'; phone: string | null; to_check: boolean;
}
export interface CardCar { vehicle_id: string | null; year: number | null; make: string; model: string; vin: string | null }
/** a service line at its list price (`services.price_cents`; null = by the hour) */
export interface CardService { service_id: string | null; name: string; qty: number; unit_cents: number | null }

/** `booking` (§3.4, §7.5, §21.2; kinds booking, chat_booking): « Réserver » · « Modifier » · « Annuler » */
export interface BookingCard extends ProposalBase {
  type: 'booking';
  /** a customer on file, or the « Nouveau client » fields */
  customer: { id: string; name: string } | null;
  new_customer: CardNewCustomer | null;
  /** « Déjà au dossier : {nom} » + « Utiliser ce client » */
  dupes: { id: string; name: string }[];
  /** no customer named (« trouve-moi une place à Laval »): the card asks « Pour qui ? » (a file of the team's, or the
      « Nouveau client » fields) */
  choose_customer?: boolean;
  car: CardCar | null;
  /** the customer's cars when none is chosen and he has several: one is picked on the card (`revise {vehicle_id}`) */
  cars?: CardCar[];
  services: CardService[];
  /** « Total : … + tx », as the booking text will say it; null when a line is by the hour */
  total_cents: number | null;
  moment: CardMoment;
  /** the moment asked again at this point: false = « Ce moment n'est plus libre » (owner / office: « Réserver quand
      même » in `choices`); null = not asked yet (no address until one is picked) */
  offered?: boolean | null;
  /** why it is not offered (ERRATA 86): `full` (no place left then), `far` (too much driving that day), `kind` (not with
      the vehicle asked); the card says it in one sentence above its ONE booking button */
  offered_why?: 'full' | 'far' | 'kind' | null;
  /** 2 other moments, as chips */
  others: CardMoment[];
  /** null = the address on the customer's file */
  place: CardPlaceField | null;
  area: CardArea | null;
  /** « {prénom} recevra le texto de confirmation », or « Pas de texto : {raison} » (`off`: a code, sms_off, no_phone…) */
  text: { first_name: string; off: string | null };
  problem: string | null;
  notes: string | null;
  /** the customer's appointment that counts for this card (ERRATA 78), read from the jobs table (any source); null: none */
  appointment?: CardAppointment | null;
}
/** a customer's appointment as a booking card says it (ERRATA 78): its day and hours (`from` / `to`, minutes of the day:
    its window, else its block's; null = « dans la journée »); `after` = made after this card, the same car or none named
    (the card ended, `booked`: « Ce client a déjà été réservé (jeu. 17 déc., 8 h – 12 h) après cette carte. »); `blocks` =
    the same car or none named: « Marc a déjà un rendez-vous jeu. 17 déc., 8 h – 12 h. » above the buttons and no
    « Réserver »; else it is for another named car (`car`): said, and the card still books */
export interface CardAppointment {
  day: string; from: number | null; to: number | null;
  car: { year: number | null; make: string; model: string } | null;
  after: boolean; blocks: boolean;
}

/** a vehicle's stops of a day in order (the app's `DayOrderList`, src/data/dayOrder.ts) */
export interface CardList { truck: string; block: string; jobs: string[] }
/** `order` (§3.4, §7.3 propose_moves / propose_day_order): « Avant » / « Après » maps (`RouteListsInline`), each stop's
    arrival before → after, late, over hours. `preview` = `day_order_preview`'s answer as it came (the app reads it with its
    own `dayAnswer()`); `was`, `lists`, `moved`, `auto` = what was sent (« Modifier » keeps them as the phone's draft) */
export interface OrderCard extends ProposalBase {
  type: 'order';
  day: string;
  was: Record<string, unknown[]>;
  lists: CardList[];
  moved: string[];
  auto: boolean;
  preview: unknown;
}

/** `who` (§21.2): « Ce numéro est à plusieurs clients : c'est qui ? », one button per name (no numbers); a tap =
    `chat_draft` again with that `customer_id` */
export interface WhoCard { type: 'who'; people: { customer_id: string; name: string }[] }

/** the parts the admin may change by card (§22.2) */
export type SettingPart =
  | 'services' | 'texts' | 'booking' | 'windows' | 'roads' | 'web' | 'hours' | 'role_rights' | 'member_rights' | 'muse';
/** `setting` (§22.2, the admin only): « Avant → Après », what follows (« Les rendez-vous déjà pris gardent leur prix »),
    and for `hours` the booked appointments outside the new hours (read as him) */
export interface SettingCard extends ProposalBase {
  type: 'setting';
  part: SettingPart;
  title: string;
  lines: CardLine[];
  follows: string[];
  jobs: { job_id: string; words: string }[];
}

/** `request` (§22.4, the admin only): « Demande de changement : {titre} » → « Envoyer au développeur »; `words` = his own
    questions, verbatim; `summary` = Muse's write-up, editable (`revise`); `shots` = screenshots kept; `request_id` +
    `note` = a note added to a request already sent */
export interface RequestCard extends ProposalBase {
  type: 'request';
  title: string; words: string; summary: string; screen: string | null; shots: number;
  request_id: string | null; note: string | null;
}

/** the STOP card (§21.5, made by code, never by the model): « {prénom} a écrit STOP. Mettre ce client sans textos ? » —
    a `customer` proposal `{customer_id, sms_ok: false}` (the customer = `target.customer_id`), one per owner taking
    the texts */
export interface StopCard extends ProposalBase { type: 'stop'; first_name: string }

/** `job` / `customer` / `invoice` (§7.2 `show`): the app's own ticket from its copy (address, full phone, « Appeler »,
    « Itinéraire »), « Ouvrir » */
export interface ShowCard { type: 'job' | 'customer' | 'invoice'; id: string }
/** `day_map` (§7.2 `show`): `DayRoute` of that day, « Plein écran », « Ouvrir la carte » */
export interface DayMapCard { type: 'day_map'; day: string }

export type Card =
  | ActionCard | BookingCard | MomentsCard | OrderCard | WhoCard | SettingCard | RequestCard | StopCard | ShowCard | DayMapCard;
export type CardType = Card['type'];

/* ———————————— the buttons' requests and answers (§5.1) ———————————— */

/** what the person types on a card: the « Nouveau client » fields and car, the « Cellulaire » (§7.3) */
export interface CardFields {
  first_name?: string; last_name?: string | null; company?: string | null; lang?: 'fr' | 'en'; phone?: string;
  car?: { year: number | null; make: string; model: string; vin: string | null };
}
/** `{action:'confirm'}`: an extra choice only as the preview offered it; `base` = the app's address (the links of the texts
    a step sends, as `notify` takes it) */
export interface ConfirmBody { action: 'confirm'; id: string; choice?: Choice; place?: CardPlace; fields?: CardFields; base?: string }
/** `{action:'pick'}` (a moment tapped) */
export interface PickBody { action: 'pick'; id: string; offer: number }
/** `{action:'revise'}`: a place picked, a text's words, a request's summary, new-customer fields, « Utiliser ce client »
    (`customer_id`: one of the booking card's `dupes`) → the same id, a new preview and basis */
export interface ReviseBody { action: 'revise'; id: string; patch: { place?: CardPlace; words?: string; summary?: string; fields?: CardFields; customer_id?: string; vehicle_id?: string } }

/** `confirm` done (§8.5): the card in its new state; `rows` for the phone's copy (`callFn` applies them); `text` = the
    answer of the `text` step's `notify` / `conversation` (the app's own outcome words); `follow` = the follow-up card
    (« Envoyer les heures aux clients de ce jour », « Envoyer au client pour approbation »); `ask_text` = a move whose
    customer should hear about it: the app asks its own « Texter … ? » (askMovedText) for that job, nothing is sent;
    `again` = a second confirm of a proposal already done (its stored answer) */
export interface ConfirmDone {
  ok: true; status: 'done'; card: Card;
  rows?: Record<string, Record<string, unknown>[]>; text?: Record<string, unknown>; follow?: Card; ask_text?: string; again?: true;
}
/** `pick`, `revise`, `undo` (a NEW proposal, `undo_of`) */
export interface CardAnswer { ok: true; card: Card }
/** `{action:'proposal'}`, for « Modifier » (§8.4); a booking's `moment` as « Réserver » books it (ERRATA 103) */
export interface ProposalArgs { ok: true; kind: ProposalKind; args: Record<string, unknown>; moment?: Record<string, unknown> | null }
/** a button refused: `changed` brings the new card; `pending` = « Déjà en cours sur ton autre appareil » */
export interface CardRefusal { ok: false; code: string; error: string; card?: Card; retry_after?: number; ref?: string }
