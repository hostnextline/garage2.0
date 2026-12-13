# Architecture — Mécanique Mobile H.I.S (V2)

The app of a **mobile garage** in Montréal: the owner (Hassan) and the office book appointments by phone into time
**blocks** (matin 8–12, après-midi 12–16, soir 16–20); the server places each job on a truck and orders the stops
from « Départ des camions » (`settings.booking.home`, Réglages → Réservations; also reached from Horaires and the map
legend): cheapest insertion, then each truck's route improved (`route_improve`: a piece turned around, a stop moved).
Moving the start or a number of the route estimate re-plans every coming booked block (trigger `settings_replan`,
Part 17). With « Vraies routes » on (Part 27, `settings.booking.roads_on`, off on live), the driving is not estimated:
it is the real road times the server function `drive` measured (TomTom, OSRM behind) and kept in `drive_times`; a trip
not measured yet counts the fixed « Trajet inconnu » and is said « pas encore mesuré », never a straight line (an arrival
that counts it carries `jobs.eta_measured = false` and is said « heure : trajets pas encore mesurés »). Off, the screens
show the server's estimate as live does (the way back). Each truck may leave from its own address (`trucks.start`, Horaires → « Départ de ce camion », Part 18); the afternoon and evening leave from the truck's last stop of the block before, and each block tries to end near the next one's first stop (only with an order that still fits in the truck's hours); the mechanics (Saleh: Camion Complet, Adam: Voiture) do the work at the customer's place, get the waiver signed, invoice
and get paid before leaving; a treasurer keeps the books. People are beginners with apps: **simple words, one obvious
action per screen, help bubbles « ? »**. Read `docs/DESIGN.md` first (the look and the writing rules).

Languages: French (Québec) first, English second. Phones first (mechanics with gloves, in the sun), computer second.

## Stack

Vite 7 · Preact 10 + `@preact/signals` · TypeScript strict · no CSS framework (our own tokens) · `lucide-preact` icons ·
Supabase (Postgres with row-level security, RPC functions, Edge Functions) · IndexedDB copy of the data (works offline) ·
PWA (installable, offline shell). Allowed libraries (already installed): `leaflet`, `jspdf`, `jspdf-autotable`, `fflate`,
`idb`. **Do not add packages.** Heavy tools loaded only when used come from `https://cdn.jsdelivr.net/npm/<pkg>@<exact version>`
(cached by the service worker), e.g. `tesseract.js@5.1.1` for reading receipts. Maps, roads and addresses: TomTom when
the build has its browser key (`TOMTOM_KEY` of `src/lib/config.ts`, from `VITE_TOMTOM_KEY`), else and whenever TomTom does
not answer the free OpenStreetMap services (tiles, OSRM and its FOSSGIS copy, Photon); plain `fetch`, no package.

## Folders

Every file of `src/` sits in a **layer**. A file imports only from its own layer and from the layers its row lists
(the ones below it); tests (`*.test.ts`, `*.test.tsx`) may import anything. `src/architecture.test.ts` checks every
import at each `npm test` (« The architecture test », below).

| Layer | Holds | May import |
|---|---|---|
| `src/lib` | pure helpers: dates, money, text, the i18n runtime, config, errors (`errorMessage`, `isNetworkError`, `Refused`, `codeWords`), TomTom's addresses and answers (`tomtom.ts`) | lib (and `lib/i18n.ts` the dictionaries) |
| `src/platform` | the browser: hash router (`route`, `href`, `navigate`, `goBack`, `setQuery`, `ScreenProps`), history, media (`wide`, `touch`), focus | lib |
| `src/data` | types, schema, store, local copy (IndexedDB), sync, sign-in and rights, `api.ts` (every change), `select.ts` | lib, platform |
| `src/domain/<concept>` | the garage's rules, **no JSX**, no `preact` (`@preact/signals` is fine), no `lucide-preact` | lib, platform, data, domain |
| `src/ui` | the design kit (+ `ContextMenu`) | lib, platform, ui; data only as `import type` |
| `src/services` | background work with no screen: theme, backdrop, position, push, bubbles, the roads sweep, the trip's arrival time asked again | lib, platform, data, domain, services |
| `src/shared/<concept>` | components and hooks used by several screens, with their CSS | lib, platform, data, domain, ui, services + a shared concept of **lower rank** |
| `src/features/<section>` | the screens and their private parts | lib … shared + its **own** section; never another feature, never `src/app` |
| `src/app` | the frame: App, Shell, routes table, menu, « Plus » | anything except dev |
| `src/client` | the customer's public page | lib, platform, domain, ui, shared; never data, features, app, not even through another file |
| `src/dev` | the demo (dev only) | anything; nothing imports it except `main.tsx` (with `import()`) |
| `src/i18n` | the dictionaries | each other only; read by `lib/i18n.ts` and `client/i18n.ts` |

Rank of the shared concepts (a shared module imports only lower ranks): sign 0, look 0, export 0, app 0, places 1,
map 2, charts 2, vehicles 3, customers 4, stock 4, moment 5, jobs 6, invoices 7, guide 8, muse 9.

```
src/
  main.tsx              boot (theme, language, auth, PWA); the demo (src/dev) only through import(), with ?demo in dev
  lib/                  dates, money, text (phone, postal code, VIN, names; norm/squash for search), i18n, config (the
                        TomTom browser key, never in the demo: tomtomKeyFor), errors (codeWords: the words of a refusal
                        code alone), tomtom (TomTom's tiles, route, geocoding addresses and the reading of their answers;
                        checkTile / tileWatch: TomTom's own answer decides the switch to OpenStreetMap's tiles),
                        dict-check (a test helper: two dictionaries have the same keys)
  platform/             router (the # addresses), history (a sheet's own back step), media (wide, touch, roomy), focus
  data/                 types, schema (the tables kept), store (in-memory tables), local (IndexedDB copy), select (lookups),
                        api (every change), sync (offline outbox), auth (who/rights, callFn), roads (« Vraies routes »:
                        what the app asks the function « drive », the switch, the two previews)
  domain/               rights.ts (may, isField: who may open what)
    moment/             days and blocks in words (words, dayWords), the booking rules (logic, choice), « Choisir sur la
                        carte » (days), the time grids of « Plages d'arrivée » (grid, units), the outbox helper (outbox),
                        the server's row with the real roads (serverPlace: place, order, what it adds)
    jobs/               the one next step (steps), who may do what on a job (rights), a job in words, a day's counts,
                        a server preview's state (asked: off / asking / none / done), the server's answers for « Changer
                        de camion » (move: fitOf) and « Ordre des arrêts » (stopOrder: serverOrder), a stop en route's
                        real time (when: enRouteTicket)
    money/              invoices and estimates (invoice, quote), the report's periods (period), expenses, the Coffre's jobs
    stock/              quantities, value and moves (stock), what the week's work takes (needs)
    oil/                « Rappels d'huile » (due, select)
    vehicles/           the old app's engine list (engineRef), cars in words
    team/               the rights of each role (rights), the « team » server function (teamApi)
  ui/                   the design kit (import from '../../ui'); ContextMenu (right-click / long press), hooks, backdrops
                        (the H.I.S pictures); styles/ (tokens, base, components, menu)
  services/             theme (the look), backdrop (my photo behind the glass), position (shared during the day), push (the
                        alert while the app is closed), bubbles (what ✨ Muse, « Appel entrant » and « Texto entrant » share:
                        museOpen / setMuseOpen, museState, museCovers, textInView),
                        roadsSweep (« Vraies routes »: the trips left, measured in the background by the owner's or the
                        office's app), tripRefresh (the driver's phone asks the arrival time again while it drives)
  shared/               one folder per concept (rank):
    sign/ (0)           SignaturePad, signature
    look/ (0)           LookChoices (« Apparence »: Réglages and Mon compte), settings.css
    export/ (0)         the accountant's files (exports, xlsx), the receipt reader (ocr)
    app/ (0)            pwa (the installed app, its updates), UpdatePanel, moved (MovedBanner)
    places/ (1)         AddressField, locate, places (TomTom and Photon together), photon (placeKey: one key for an
                        address from either service), tomtom (TomTom's answers → suggestions), match (what was typed: is it
                        the door, the merge of the two lists), address, TruckStartPanel, customers.css
    map/ (2)            MapView (TomTom's tiles with the key, OpenStreetMap's when refused), roads (TomTom, then OSRM,
                        then FOSSGIS; nothing drawn until a real road), useRoads (roadOf, roadTotal, roadState, roadAdded),
                        assemble, device, ago
    charts/ (2)         charts, useReport
    vehicles/ (3)       CarPicker, VehiclePicker, VehicleBits, SpecPanel, VinHistory, carModels, vinScan, vehicleText
    customers/ (4)      CustomerPicker, CustomerFields, bits, facts, search, dupes, shortcuts, locator, ConversationSheet,
                        Attachments, texts, conversation.css
    stock/ (4)          needsView (NeedsCard), inventory.css
    moment/ (5)         BlockPicker, WindowPicker, PickGrid, PickList, MomentMap, DayRoute, RoutePreview, ServicePicker,
                        notify (+ showNotifyOutcome: a text's outcome without the toasts, for a Muse card), preview,
                        useDayWindows, roadNote (the words while a road is not drawn), parts (RoadsBanner: « mesure en
                        cours » / « pas encore mesurées »), RouteInline (in RoutePreview: a card's map) and RouteListsInline
                        (« Avant » / « Après » of a day's order; an area's pin without minutes), booking.css
    jobs/ (6)           JobTicket, CarFirst, CarCheckSheet, CarHistory, PartsSheet, StepButton, TextOutcome, flow, parts,
                        select, bookedBy (« Réservé par Hassan avec Muse », the pilot's own account alone), carWords,
                        vinStep, jobs.css; « Déplacer »: MoveSheet (the one move sheet: the job
                        screen's, and in place through MoveHost: openMove(id), mounted by the Carte, Vue d'ensemble and
                        Aujourd'hui; `fromList`: the message 6 s with « Voir », a move kept on the phone asks « Texter … ? » once sent,
                        window mode opens on the stop's day), moving (mayMove: booked + « Réserver » + no move waiting;
                        moveWaiting = movesWaiting OR a move_job pending in the outbox; moveSettled, waitForMove;
                        noteMoved / movedLately: moved from a list a moment ago), MoveWaiting (« En attente d'envoi »);
                        shortcuts (an appointment's shortcut menu: jobActions, jobMenu, jobPress, menuProps;
                        option onMove = the sheet in place), copy (« Copier / Coller »); the agenda re-exports them;
                        exactMove (« Déplacer à l'heure choisie »: moveAt, the ONE flow of every move to a time shown,
                        and doneWords; see the section of that name below); textAsk (« Texter … ? »: askMovedText, the
                        ONE question before the « moved » text of every change of an appointment; nothing goes by itself)
    invoices/ (7)       InvoicePanel, PaySheet, Lines, send, share, pdf, usePdf, useDraft, select, invoices.css; the Coffre
                        sheet (CoffreHost, CoffreSheet, coffre.css)
    guide/ (8)          GuideCard, TourOverlay, tour, tour-steps, checklist, guide-data, words, guide.css
    muse/ (9)           ✨ Muse's app side shared by the panel, Réglages and the conversations: events (copy of the
                        server's, byte for byte), cardTypes (copy of muse/cards.ts), api (the cards' buttons: confirm, pick,
                        revise, cancel, undo, proposal, usage), cards/ (MuseCard draws any card: ActionCard, BookingCard,
                        MomentsCard, OrderCard, WhoCard, SettingCard, RequestCard, StopCard, ShowCard, DayMapCard; useCard,
                        state, words, CardMap, PlaceField, SmsLine), cards.css; chat/ (ReplyStrip: Muse inside a customer's
                        conversation; api; PilotSettings: « Pilote automatique » in Réglages → Muse; chat.css)
  features/<section>/   the screens of a section and their private parts: account, agenda, auth, booking, coffre,
                        conversation, customers, dashboard, guide, hours, info, inventory, invoices, jobs, map, muse, oil,
                        overview, quotes, settings, team, timesheet, today, treasury
  app/                  the frame: App, Shell (bars, menu, banners), routes (every address), nav (the menu), « Plus » (more,
                        MoreScreen)
  client/               the customer's public page (client.html: #t= appointment/invoice, #suivi= tracking, #reserver online booking)
  dev/                  demo mode (dev only): fake server + demo data
  i18n/fr|en/<section>.ts   one dictionary file per section
supabase/migrations     the database: tables, rights, planner, money rules (the truth — read it)
supabase/functions      server functions: notify, enroute (a job's trip; return / return_end: the way back to the start), client, book, stripe, vin, team, conversation, backup,
                        drive (« Vraies routes »: warm, sweep, status), ring, recon, muse (✨ Muse, Part 31: section
                        « Muse » below); _shared/roads.ts (the measuring, for drive and book), _shared/tomtom.ts (TomTom
                        on the server: « Je pars »'s route, the Matrix requests)
```

Where new code goes:
- A rule or a calculation (no drawing) → `domain/<concept>/x.ts` + `x.test.ts`.
- A component used by one section → `features/<section>/`; by several → `shared/<concept>/`.
- A section's own CSS → its folder, classes prefixed by the section.
- Words → `src/i18n/fr/<section>.ts` and `src/i18n/en/<section>.ts` (same keys; en typed `typeof fr`).

### The architecture test

`src/architecture.test.ts` runs with `npm test` (about half a second; alone: `npx vitest run src/architecture.test.ts`).
It reads every `.ts` / `.tsx` file of `src` with the TypeScript parser, resolves each import of a file of `src`
(`import … from`, `export … from`, `import()`, relative or `@/`) and fails with one line per import that breaks a rule:
`file:line → what it imports — the rule`. Its rules are the tables at the top of the file (`MAY_IMPORT`, `TYPE_ONLY`,
`SHARED_RANK`, `DOMAIN_NEVER_IMPORTS`, `CLIENT_NEVER_REACHES`, `DEV_DOOR`, `DICTIONARY_READERS`): the table above. The
customer's page is followed from `client/main.tsx` through every import that is not `import type`. Tests may import
anything; CSS and pictures follow the layer of their folder. It also refuses a code file outside the layers, a shared
concept with no rank, an import that names no file and an `import()` of a computed name. A break that cannot be fixed
at once goes in its `ALLOWED` list, with the package that owns the file and why; an entry that matches no import any
more fails the test, so the list only shrinks (empty today: the tree breaks no rule).

## Reading data

Every synced table is in memory (a signal per table). Screens read through **selectors** in `src/data/select.ts`
(`settings`, `blocks`, `trucks`, `truckLabel`, `truckColor`, `truckRanges`, `weekOf`, `blockLoad`, `customer`,
`customerName`, `customersList`, `vehicle`, `vehiclesOf`, `vehicleLabel`, `job`, `jobsOn`, `jobsBetween`,
`jobsOfCustomer`, `itemsOf`, `jobTotals`, `invoiceOf`, `paymentsOf`, `invoiceNumber`, `invoicesList`, `activeTrip`,
`messagesOf`, `servicesList`, `activeServices`, `service`, `serviceName`, `partsOfService`, `inventoryList`, `lowStock`,
`movesOf`, `quotesList`, `expensesList`, `openShift`, `positionOf`, `staffList`, `staff`, `staffName`, `specByKey`,
`notesOf`, `garageName`, `roadsOn`: « Vraies routes » on, from the phone's copy of the settings) or directly with `rowsOf('table')`, `getRow('table', id)`, `tableSignal('table')` from
`src/data/store.ts`. A component that calls them re-renders when the data changes. Add your own small selectors inside
your section (e.g. `features/agenda/select.ts`, `features/today/select.ts`); the ones several sections share sit with
their concept (`shared/jobs/select.ts`, `shared/invoices/select.ts`, or `domain/oil/select.ts` when they draw nothing);
do not edit `src/data/*`.

Row shapes: `src/data/types.ts` (money in **cents**, times in **minutes after midnight**, days `'YYYY-MM-DD'`, week
**Sunday → Saturday**, `dow` 0 = Sunday). Who sees which rows is decided by the database (a mechanic only has the jobs
of his truck): never assume the device holds everything.

Some answers need the server (not offline): `suggestBlocks()`, `rpcNow(name, args)` (any read-only RPC, e.g.
`team_map`, `dashboard`, `treasury_report`, `blocks_overview`, `day_path`), `callFn(name, body)` (server functions).
When there is no signal, say so in the screen (`net.value.online` from `src/data/sync.ts`) and show what the device has.

« Vraies routes » (Part 27) in the data layer, `src/data/roads.ts`: `warmRoads(point, from, days, waitMs = 3500)` before
the planner (`suggestBlocks` and `suggestWindows` await it when the switch is on: the address's trips measured first, the
screen waits 3.5 s at most, never a refusal; one request per place and page of 14 days, remembered 10 minutes; the rest
asked behind), `placeRoads` / `retryRoads` / `roadsTick` for the screens (« mesure en cours », « Réessayer », ask again
when a measure lands), `measureRoads` (the sweep, one at a time on a device) / `roadsStatus` / `roadsSwitch(on, op?)` for
the settings panel, `movePreview(truck, day, block, jobs, { asTold })` (POST, never offline: it runs the action on the
server and undoes it; `stopOrderPreview` went with « Ordre des arrêts » in Part 28, « Réorganiser la journée » asks its own
`day_order_preview` through `src/data/dayOrder.ts`), and `warmAfterSent` / `warmJob` / `warmPlace` (a booking, a move, « Changer
de client », a new position that reached the server: its place measured in the background), `warmStart(point)` (a new
« Départ de ce camion » / « Départ des camions » that reached the server: that start measured at once for today + 14 days;
`homeWarmed` keeps one warm per start, cleared by `resetRoads`). `src/services/roadsSweep.ts`
measures what is left in the background (owner / office, switch on, every 10 min, while the server says `more`). With
the switch off nothing there sends anything. The jobs rows carry `eta_measured` (`types.ts`; the server's only):
`domain/jobs/when.ts` `plannedTime(job)` (null when it is false) and `etaUnsure(job)` are what every screen reads before
saying an arrival; the map's `assemble(raw, { measuredOf })` takes it from the phone's row (`team_map` does not send it).
The suggestion keys (`baseKey`, `shared/moment/hooks.ts`) and `useDayWindows` hold the switch: a picker asks again when it
flips.

## Changing data

Only through `src/data/api.ts` (or, for something it lacks, the same primitives it uses — `insertRow`, `updateRow`,
`deleteRow`, `callRpc` from `src/data/sync.ts` — inside your own section file). Rules:
- A table write (`saveCustomer`, `saveVehicle`, `saveExpense`…) shows on screen at once and is sent when possible.
  It never throws for a refusal: a refused change appears in the « refusé » banner of the frame with the server's reason.
- An operation (`bookJob`, `jobStep`, `invoiceForJob`, `finishInvoice`, `addPayment`, `moveJob`, `applyHours`…) waits
  up to 8 s for the server: it **throws** on refusal (show the reason), or returns `{ queued: true }` when there is no
  signal (it will be sent later, in order). Results come back as rows and update the screen by themselves.
- Wrap actions with `run(fn, { ok: 'Message' })` / `attempt(fn, { ok })` from `src/ui`: they show the success toast,
  « Gardé sur le téléphone… » when queued, or the refusal in plain words (`errorMessage(e)`, from `src/lib/errors.ts`;
  `src/data/api.ts` still exports it). Never `alert()`.
- « Voir l'app comme… » (owner preview): every change is refused with a clear message; screens stay readable.

## Rights

`can('agenda' | 'book' | 'clients' | 'invoices' | 'edit_invoices' | 'money' | 'treasury' | 'inventory' | 'map' | 'hours' | 'settings')`,
`hasRole('owner'|'office'|'mechanic'|'treasurer')`, `isOwner()`, `myTrucks()`, `me.value` (the person on screen, or the
one previewed) from `src/data/auth.ts`; `may.*` and `isField()` in `src/domain/rights.ts`; the rights on one job
(`jobRights`, `editRights`, `mayEditJob`, `mayChangeTruck`) in `src/domain/jobs/rights.ts`. Hide or disable what a
person can't do (the server refuses anyway). Rules of the server worth knowing: a mechanic sees his truck's jobs, can
invoice and get paid for them, and must get paid before finishing (`pay_first`), unless the office allows « payer plus
tard ».

## Screens and navigation

`src/app/routes.ts` lists every address. A screen is `export default function X({ params, query }: ScreenProps)` and
starts with `<Page title=… sub=… back="/fallback" actions=…>`. Links are `<a href="#/job/ID">` or
`href('/job/ID', { tab: 'x' })`; code uses `navigate('/…')`, `goBack('/fallback')`, `setQuery({ day: '2026-11-05' })`
(changes the query without a history step); `ScreenProps` and these four come from `src/platform/router.ts`. Phone vs
computer: `wide.value` from `src/platform/media.ts` (≥ 960 px) only when the content itself changes (week vs day);
otherwise CSS.

Query conventions used across sections: `#/book?customer=ID`, `#/book?walkin=1`, `#/book?quote=ID`,
`#/book?day=YYYY-MM-DD&block=am`, `#/customer/new`, `#/quote/new`, `#/treasury?add=1`, `#/agenda/YYYY-MM-DD?view=week`,
`#/hours/TRUCK_ID`, `#/settings/<section>`, `#/book?customer=ID&vehicle=ID` (the car already chosen), `#/oil?show=soon|all` (« Rappels d’huile »), `#/timesheet/STAFF?week=DAY` (« Heures travaillées »).

## The design kit (`src/ui`)

| Need | Use |
|---|---|
| A screen | `Page` (title, sub, back, actions, help) |
| A section | `Panel` (title, sub, action, help, `flush` for rows edge to edge, `plain` inside a sheet) |
| A list | `Rows` + `RowItem` (title, sub, start, end, href/onClick, chevron) — lines with separators, not cards |
| A job | `JobTicket` (from `shared/jobs`) — built on `Ticket` (stub = stop number + block) |
| The one next step | `BigStep` (icon, label, sub) — red engine-start button; **at most one per screen** |
| Buttons | `Button` (variant primary/secondary/ghost/danger, `confirm="Toucher encore pour…"` for a 2-tap destructive action, async `onClick` shows a spinner), `IconButton` (always a `label`) |
| A question | `ask({ title, text, ok, danger })` → boolean; `askText({ title, label })` → string or null (a reason) |
| A form | `Form`, `Field` (label, hint, error, optional, help; `group` for Seg/Chips), `Input`, `Textarea`, `Select`, `MoneyInput` (cents), `PhoneInput`, `SearchInput`, `Check`, `Switch`, `Seg`, `Chips`, `Stepper`, `DateInput` |
| A panel that rises | `Sheet` (open, onClose, title, footer, wide) — phone back button closes it |
| Status | `StatusPill` (job), `InvoicePill`, `Pill` (tone), `Stamp` (PAYÉ / Annulé / Absent; `animate` when it just happened) |
| Money | `Money` (cents), `Totals` (subtotal/TPS/TVQ/total/paid/balance); `money()`, `parseMoney()` in `lib/money` |
| Info | `Banner` (info/warn/bad/ok), `Empty` (title, text, action), `Help` (the « ? » bubble), `Skeleton`, `Spinner`, `Kv`, `Tabs`, `Avatar` |
| Feedback | `toast(text, { kind })`, `run()`, `attempt()` |
| A menu on a right-click or a long press | `openMenu(e, actions, title?)`, `openMenuAt(x, y, actions, title?)`, `pressProps(onPress)` (500 ms), `MenuAction`, from `src/ui/ContextMenu.tsx` (not in the index; `ContextMenuHost` is mounted once in the shell). An appointment's menu (the agenda's): `menuProps(job, { onMove })` from `src/shared/jobs/shortcuts.tsx` |
| Small hooks | `useSettled(value, ms)`, `useFocusOnMount(on, find)` from `src/ui/hooks.ts` |

CSS: use the tokens (`var(--ink)`, `--ink-2`, `--line`, `--accent`, `--sp-*`, `--t-*`, `--r-*`, status `--st-*`) and the
classes in `src/ui/styles/*.css` (`stack`, `stack-lg`, `row`, `row-wrap`, `between`, `grow`, `grid-2`, `muted`, `faint`,
`num`, `small`, `ellipsis`, `glass`, `glass-strong`, `glass-read` — the same glass over a denser tint `--glass-read`, for a
surface that carries words OVER the page: Muse's panel, the conversation window, the app's menu, the top and tab bars; ERRATA
56, `src/ui/glassRead.test.ts` checks every theme's tint and its AA contrast). Put a section's own CSS in `features/<section>/<section>.css`,
imported by its screen, with class names prefixed by the section (`.agenda-…`); CSS that several sections use sits
with its shared concept (e.g. `shared/places/customers.css`, `shared/invoices/invoices.css`, `shared/moment/booking.css`)
and each screen that needs it imports it. Glass only on large surfaces. Every colour must work in the 6 themes (H.I.S
light/dark, Platine, Noir et or, Émeraude, Saphir, Bordeaux): use tokens, never hard-coded colours (truck/person colours
are data and are fine).

## Words (i18n)

`t('section.key', { n, name })` from `src/lib/i18n`. Each section owns `src/i18n/fr/<section>.ts` and
`src/i18n/en/<section>.ts` (the English file is typed `typeof fr` — same keys); only `src/lib/i18n.ts` (and, for the
customer's page, `src/client/i18n.ts` with `ct()`) imports the dictionaries. Plurals:
`{ one: '{n} job', other: '{n} jobs' }` used with `{ n }`. Customer-facing text (invoice, estimate, texts) follows the
**customer's language** (`customer.lang`): `tl(lang, 'key')`. Writing: Québec French, tutoiement inside the team
(« Choisis le bloc »), vouvoiement for customers; plain verbs; the same word through a flow (button « Encaisser » →
toast « Paiement enregistré »); errors say what to do; no ALL-CAPS labels, no « A · B · C » strings, no arrows in
buttons, no exclamation marks except customer thanks. Dates and money via `lib/dates` (`longDay`, `tinyDay`, `clock`,
`clockRange`, `duration`, `stamp`) and `lib/money` (`money`), with `lang.value`.

## Shared components (one owner each; others only import them)

Paths under `src/`. Owner: the package that owns the folder (`app-shell` is the frame).

| Component | Owner | Contract (props are fixed — see the stub file) |
|---|---|---|
| `shared/customers/CustomerPicker` | customers | `{ value, onPick(id), allowCreate?, autoFocus? }` |
| `shared/vehicles/VehiclePicker` | places-vehicles | `{ customerId, value, onPick(id) }` |
| `shared/vehicles/CarPicker` | places-vehicles | `{ value: { year, make, model }, onValue, errors?, testid? }` — Année → Marque → Modèle, no typing (models: NHTSA vPIC, kept on the phone) |
| `shared/vehicles/vinScan` | places-vehicles | `barcodeReader()` (the phone's BarcodeDetector, else ZXing WebAssembly), `readVinPhoto(file)` (OCR + check digit) |
| `shared/map/roads` | map-hours | `routeThrough(points, fetch?, timeoutMs?, key?, day?)` (TomTom with the key, then OSRM, then FOSSGIS, by the streets; today « now », another day its usual hours), `knownLeg(a, b, day?)`, `addedTotal` (only two totals of the same planner); `useRoads(trucks, day?)`, `roadOf`, `roadTotal`, `roadState` ('asking' / 'down' / 'never' → `map.roadNote.*`), `roadAdded` in `useRoads.ts` |
| `shared/app/UpdatePanel` | app-shell | `()` — the version on this device, « Vérifier les mises à jour » |
| `services/backdrop` + `ui/backdrops` | app-shell | `myPhoto`, `setMyPhoto(dataUrl)`, `shrinkPhoto(file)`, `fitSize(w, h)`; `HIS_NIGHT`, `HIS_DAY` in `ui/backdrops` — what is behind the glass (the H.I.S pictures, or my photo on this device) |
| `shared/app/moved` | app-shell | `MovedBanner` — on the old address (GitHub Pages) only: the app's new address, a button to open it (sign-in screen and above every screen) |
| `app/more` + `domain/jobs/counts` | app-shell (`counts`: jobs) | pure: `filtersFor`, `tilesFor`, `dueCents`, `unpaidCount`, `TILE_HUE`; `dayCounts` in `domain/jobs/counts` — what « Plus » shows (tested in more.test.ts) |
| `shared/places/AddressField` + `geocode(q)` | places-vehicles | `{ value: PlaceValue, onValue, label? }` — leaving the field without choosing a suggestion takes the position when one place fits (`locate`) |
| `shared/places/locate` + `places` | places-vehicles | `locate(address, { postal?, city?, fresh? })` → found / choose / none / offline (`partial`: TomTom answered, Photon needed and down): the same door, street and town (or postal code) as typed, else nothing; `searchPlaces(q)` asks TomTom (with the app's key) and Photon when TomTom does not have the door typed (`match.ts` `isTypedDoor`, `mergePlaces`); TomTom 2.5 s, rests 60 s after a failure; a save hurries (both at once); without the key, Photon alone (empty answers not kept) |
| `shared/customers/locator` | customers | `locateMissing({ only?, force? })`, `startLocator()`, `spreadToJobs(customerId, lat, lng)` — the positions still missing (customers, coming appointments) found in the background on the phones of the people who book; « Chercher » / « Trouver » ask at once. A job or customer position found later re-plans its block (server trigger, Part 15) |
| `domain/stock/needs` + `shared/stock/needsView` | stock-dashboard | pure `weekNeeds(input)`: what the week's appointments take (oil by grade in litres, filters, new tires by size and season, fixed parts), against the stock; `needsOf(service)` (said in Réglages, or guessed from the name); `NeedsCard` (« La journée », Thursday to Sunday); screen `#/needs?week=` |
| `shared/moment/BlockPicker` | moment-pickers | `{ lat, lng, duration, excludeJob?, value, onPick({ day, block, truck_id? }) }` |
| `shared/moment/ServicePicker` + `itemsDuration` | moment-pickers (`itemsDuration`, `ItemDraft` in `domain/moment/logic`: booking) | `{ value: ItemDraft[], onValue, lang?, allowCustom? }` |
| `shared/jobs/JobTicket` | jobs | `{ job, showDay?, showTruck? }` |
| `shared/map/MapView` | map-hours | `{ markers: MapMarker[], lines?: MapLine[], height? }` — TomTom's tiles with the key; a failed tile is asked once more (`checkTile`): TomTom refuses → OpenStreetMap's tiles on every map of the visit |
| `shared/invoices/InvoicePanel` | invoices | `{ jobId }` |
| `shared/invoices/PaySheet` | invoices | `{ open, onClose, invoiceId, onPaid? }` |
| `shared/guide/GuideCard` | comms-guide | `()` → the next first step, or null |
| `shared/jobs/DayOrderHost` (Part 28) | jobs | `openDayOrder(day, { truck?, job?, first? })`, `DayOrderHost({ onSaved? })` (mounted by the agenda, Aujourd'hui, the Carte, Vue d'ensemble, the job screen); `mayOrderDay(day)` in `domain/jobs/dayOrder` |
| `shared/jobs/TellHost` (Part 28) | jobs | `openTell(day)` — mounts its own root on first use (no screen mounts it): the send list « Envoyer les heures aux clients » |
| `shared/jobs/ToldBanner` / `ToldBits` (Part 28) | jobs | `ToldBanner({ day, onSend? })`, `ToldDays()` (nothing when N = 0 or not owner / « Réserver »); `ToldJobLine({ job })`, `ToldWarn({ job })`, `toldDayToast(before)`; the rule in `domain/jobs/told` (`tellState`, `toldWindow`, `clientsDue`, `dueOn`, `dueDays`, `tellCtx`) |

Keep the exported names and props exactly; you may add optional props.

## Guided tour anchors (`data-tour="…"`)

The calm tour (section guide) highlights elements by these ids; put them on the matching element in your screens:
`nav-today`, `nav-agenda`, `nav-customers`, `nav-…` and `quick-add`, `sync-state` (frame, done) · `agenda-day`,
`agenda-block`, `agenda-week` · `book-customer`, `book-vehicle`, `book-services`, `book-block`, `book-confirm` ·
`hours-truck`, `hours-grid`, `hours-apply` · `customers-search`, `customer-book` · `today-shift`, `today-next` ·
`job-bigstep`, `job-waiver`, `job-work`, `job-extra`, `job-invoice`, `job-pay` · `invoice-send`, `invoice-pay` ·
`quote-items`, `quote-send` · `team-invite`, `team-rights` · `map-legend` · `settings-company`, `settings-services`,
`settings-texts`, `settings-look`, `settings-connect` · `treasury-add`, `treasury-report` · `inventory-low` · `dashboard-kpis`.

## Test ids of « Vraies routes » (`data-testid`, read by `tests/e2e/routes.test.cjs` and the unit tests)

Réglages → Réservations, panel « Vraies routes » (`features/settings/booking/RoadsPanel.tsx`): `booking-roads`,
`roads-switch`, `roads-state`, `roads-key`, `roads-left`, `roads-month`, `roads-nokey`, `roads-loading`, `roads-error`,
`roads-retry`, `roads-measure`, `roads-background`, `roads-progress`, `roads-stop`, `roads-message`, `roads-message-close`,
`roads-late`, `roads-late-row`, `roads-late-close`, `roads-kept`, `roads-kept-close`, `roads-rush`, `roads-rush-never`, the
numbers `booking-roads_month_tx`, `booking-roads_web_tx`, `booking-near_min`; « Le calcul de la route »: `booking-plan`,
`booking-<key>-estimate`. Branchements → TomTom (`features/settings/connect/TomtomPanel.tsx`): `connect-tomtom`,
`tomtom-state`, `tomtom-server`, `tomtom-month`, `tomtom-browser`, `tomtom-error`, `tomtom-retry`.
The pickers and maps: `roads-measuring`, `roads-failed` (the banner of an address being measured / not measured),
`bp-unknown-warn`, `bp-legend-unknown` (a calendar cell « À vérifier »), `mm-road`, `mm-facts-day`, `mm-day-unmeasured`
(« Choisir sur la carte »), `route-preview-road`, `route-preview-day` (« Voir sur la carte »), `day-route-road`,
`road-note-<truck id>` (the map legend's note while a road is not drawn, beside `road-<truck id>`), `overview-road`
(« Vue d'ensemble »).
The sheets: `close-day-server`, `close-day-place`, `close-day-refused`, `close-day-why`, `close-day-road-note`
(« La voiture ferme »); `stop-order-pending`, `stop-order-server` (« Ordre des arrêts »).
An arrival not measured (`jobs.eta_measured` false): `overview-unsure-<job id>` (« Vue d'ensemble »), `legend-unsure-<truck
id>` (the map legend's next stop), `move-window-unsure-<start>` (the move-window sheet). The online booking page's « no
moment » note: `book-none` (and `book-none-new` for « Voir d’autres dates »), with « Aucun moment libre » or, when the
server says `unmeasured`, « On ne peut pas proposer de moment en ligne pour cette adresse en ce moment : appelez-nous. ».
`src/app/vraies-routes.flow.test.tsx` drives the whole path on the phone (the real data layer and pickers, « drive » and
the planner pretended).

## Test ids of « Déplacer » from the trucks' stops (read by `tests/e2e/app.test.cjs` and the unit tests)

Hassan, 2026-11-21: « move apts time from here », on the three screens that list a truck's stops. The move sheet is
`move-sheet` (`move-ok`) on every screen; the menu is `agenda-menu` with `menu-move` (and the agenda's other shortcuts).
Carte: `map-move` (« Déplacer » on the card of the stop chosen, beside `map-open-job`); the menu on each `stop-<job id>`.
Vue d'ensemble: the menu on each row (`overview-job-<job id>`, on its wrapper `.overview-row`). Aujourd'hui: « Les
camions » `today-truck-stops-<truck id>` (« Voir les N arrêts » / « Cacher les arrêts »), `today-truck-list-<truck id>`,
and each stop's ticket with its menu `today-stop-<job id>` (also « Ma journée »: its next stop, « Ensuite », the finished
ones). A move kept on the phone: `move-wait-<job id>` (« En attente d'envoi », on the Carte's row and card, Vue d'ensemble's
row, Aujourd'hui's ticket). Unit tests: `src/shared/jobs/shortcuts.test.tsx` (the rule, onMove), `src/features/map/stops-move.test.tsx`,
`src/features/overview/stops-move.test.tsx`, `src/features/today/stops-move.test.tsx` (each screen: shown for who may, not
for a mechanic without « Réserver », an appointment under way or done, a move waiting; the sheet in place; moved, the list
follows), and the three `stops-move-more.test.tsx` (map, overview, today: a move kept on the phone asks « Texter … ? » once
sent with `tell`, the mark, a move_job in the outbox or a « Je pars » waiting hides « Déplacer », « À placer », « Ma journée »'s next
stop, the long press, « Voir », the sheet closing when the stop goes under way, the words per right, the hand-text sheet
on the map); end to end: the step « « Déplacer » from the map … » of `app.test.cjs` (the hand-text sheet asserted on the map).

## « Déplacer à l'heure choisie » (the exact move: a move by hand lands where it was pointed)

Hassan, 2026-11-21: « when i move an appointement, i want it to move exactly where i point it to move, but the rest stays
the same » (STATE.md 20:00 S1–S9 / A1–A6 and 20:25: S6 corrected, A7). Window mode only (« Plages d'arrivée » on); blocks
mode and « Flexible », the day alone, « Réorganiser la journée », « Coller ici » move as before. Part 28: a late other
customer on a day other than today gets his new window when he is told (`lateWindow` in `exactMove.ts`: « Il aura … avec
« Envoyer les heures aux clients » », the done words `jobs.exact.doneLate`; today, or his window will not move:
`jobs.exact.doneLateToday`, « Avertis … »).
- Data (`src/data/exact.ts`, the ONE place that names the server's keys): `exactArgs(at, lateOk)` → `p_exact: { at, late_ok }`
  (move_job's 8th argument, sent by `api.ts` `moveJob` when `win.at` is given: never queued, A4); `exactPreview(job, day,
  truck, at)` → `move_preview(p_job, p_day, p_truck, p_at)` (its trial `rows` are never applied: `callRpc(…, { apply: false })`);
  `exactAnswer` reads `exact`, `stops[{ id, day, truck_id, order_before, order_after, eta_before, eta_after, win_start,
  win_end, delay_min, late, late_min, measured }]`, `over_hours`, `earliest`, `earliest_keep`; `exactRefusal` reads a thrown
  refusal by its `hint` (`arrive_late` with `details` JSON `{ earliest, earliest_keep }`, `late_changed`, `pick_truck`).
  `src/data/roads.ts` `warmJobDay` (A7: « Vraies routes » on, that place's trips of that day measured before the preview).
- The rule (`src/domain/jobs/exact.ts`): `exactCase` → ok (`pushed`: later but inside their window, said) / late / early /
  unsure (a trip not measured, or no answer) / refused; `lateOkOf`; `keptTimeOf` (« Changer de camion » keeps the time);
  `src/domain/moment/exactAt.ts` (`exactAtOf`: the minute a « Déplacer » choice showed; `windowRowAt`: the agenda's window list).
- The flow (`src/shared/jobs/exactMove.ts` `moveAt`): no signal → said, nothing kept; A7's measure; the preview; ONE question
  (`ask`: the grid always asks, a sheet's tap only when there is something to hear); « Garde-route »; the move with the
  stops accepted late; `late_changed` / `arrive_late` → looked at once more. Callers: the agenda's hour grids
  (`features/agenda/move.ts` `moveToTime`, the block held where it was let go: `landings`, test id `grid-held-<job id>`),
  the window list (`moveToWindow`), « Déplacer » (`MoveSheet`), « Changer de camion » (`TruckSheet`).
- Test ids: the grid's blocks `grid-job-<job id>`, its units `grid-unit-<day>-<minute>-<truck id>` (the drop reads the
  pointer's height in the column), `grid-held-<job id>`; the questions are the kit's `ask` (`ask-ok`, the other answer the
  sheet's other button); « Déplacer » `move-sheet` / `move-ok`, a phone's hours `pick-time-<minute>`, the Carte's card
  `map-move` (on a phone the stops are in the pull-up panel `map-pull-handle`); « Laisser l'app choisir » `truck-auto`.
- Tests: unit `src/data/exact*.test.ts`, `src/domain/jobs/exact.test.ts`, `src/shared/jobs/exactMove.test.ts`,
  `MoveSheet-exact.test.tsx`, `src/features/agenda/exact-move.test.tsx`, `src/features/jobs/TruckSheet-exact.test.tsx`,
  `src/dev/demo-windows.test.ts` (A6), `src/ui/sheetFoot.test.tsx` (the two long answers fit a phone); database
  `tests/db/exact-move*.test.mjs`; end to end `tests/e2e/deplacer.test.cjs` (9 steps, the real server: the grid's drop at
  13 h 30, somebody late, a time the truck cannot reach, the phone from the Carte, a booking after the move, « Laisser
  l'app choisir », « Vraies routes » on measured and not measured, « Texter … ? » answered « Pas maintenant » then the
day's button).

## « Texter … ? » (ask first: no « moved » text goes by itself)

Hassan, 2026-11-22: « i do not want them to receive a text automatically when i change their appointement. the system
should ask me first ». `src/shared/jobs/textAsk.tsx`: `askMovedText(job | id, { via: 'notify' | 'jobs', after? })` is called
by every path that used to send (agenda `move.ts` send / exactSaid / textWhenSent: `via: 'notify'`; `MoveSheet`, `MoveHost`,
`TruckSheet`: `via: 'jobs'`); it asks nothing unless `wantsText('moved', id)`. Its own root (`data-owner="text-ask"`).
« Envoyer le texto » = notifyCustomer('moved') for 'notify', and for 'jobs' sendText('moved') where a `text-outcome` host is
mounted (`hostMounted` in `hosts.ts`), else notifyCustomer. A navigation closes it through `Sheet`'s `onNavigate`: it
rises again on the next screen. The next question waits for the send and its hand-text sheet (`outcomeClosed`).
Part 28: « Pas maintenant » (was « Pas de texto ») sends nothing and leaves the client owed his hour for « Envoyer les heures
aux clients »; then E4's `toldDayToast(before)` (a client expected today, or tomorrow after 18 h: a toast with that day's
button); a flow that asked nothing calls `toldDayAfter(before)` (held while a question is open, never after « Envoyer le
texto »). « Envoyer le texto » goes under the server's lease and writes what the client was told.
- Test ids: `text-ask` (the sheet), `text-ask-when` (the moment), `text-ask-later` (« Pas maintenant : rien ne part … »), `text-ask-send`, `text-ask-skip`; Réglages → Textos
  `msg-on-moved` (aria-label « Demander avant d’envoyer, Rendez-vous changé »).
- Tests: `src/shared/jobs/textAsk.test.tsx` (the question, its sends and outcomes, a screen without a host, the row
  leaving the phone, a navigation, the back button, two questions), the paths' unit tests, `SettingsScreen.test.tsx`; end
  to end `tests/e2e/harness.cjs` `textAsk(page, { send })`, `deplacer.test.cjs` (`textAskIf`: 2 s with the question up,
  no `notify` request; step 8: « Pas maintenant », ✕, « Voir », then the day's button), `app.test.cjs`, `plages.test.cjs`, `mise-a-jour.test.cjs`.

## « Réorganiser la journée » and « Envoyer les heures aux clients » (Part 28)

Hassan, 2026-11-22: « i want to be able to easely rearange a day » (he chose « Drag in a list ») and « dont send any text,
put a button that will send for all clients, ill press it when day is filled and im done re organizing ». The contract is
REARRANGE.md of the work folder; CLAUDE.md « Things to know » says what it does.
- Data (one file each, the only ones that name the server's keys): `src/data/dayOrder.ts` — `dayOrderPreview(ask)` →
  `day_order_preview(p_day, p_lists, p_moved, p_was, p_auto)` (POST `{ noOp: true, apply: false }`), `dayOrderSave(ask,
  accept, op)` → `day_order_save(p_op, …, p_accept)` (`queue: false`: never kept on the phone), `dayAnswer` / `dayRefusal`
  (`day_changed` with `by: { name }`, `outcome_changed` whose detail is the whole answer, `changed`, `truck_off`,
  `truck_ends`, `needs_truck`, `not_allowed`), `isDeadlock` / `isLockBusy` / `isNoAnswer`, `keepDraft` / `keptDraft` /
  `dropDraft` (`localStorage` `his.dayOrder.<staff>.<day>`, every access in a try), `DAY_ORDER_WAIT_MS` 600; Part 29:
  `needsConfirm(answer, { moved, auto })` also counts `pushedOf` (a stop not dragged pushed later by more than
  `SHIFT_MIN`) and `repinnedOf` (a late minute moved to the arrival);
  `src/data/tell.ts` — `tellList(day)` (`tell_list`, read only), `sendDay(day, only, again?)` (notify `{ action: 'day', day,
  base, op, only, again? }`, a NEW op each call; 100 ids at most a call, the sheet sends longer lists in parts),
  `tellMark(marks)` (`tell_mark`, `queue: false`).
- The rules (pure, `src/domain/jobs/`): `dayOrder.ts` (`draftOf`, `moveTo`, `moveBy`, `putFirst`, `putOn`, `backToPlace`,
  `canDrop` → `machine` / `off` / `right` / `block` / `kind`, `changed`, `rebase`, `wasOf`, `listsOf`, `movedOf`,
  `mayOrderDay`); `told.ts` (`tellState` = the server's `tell_state`, both checked on `tests/fixtures/told-cases.json`;
  `toldWindow`, `clientsDue`, `dueOn`, `dueDays`, `tellRows`, `tellCtx`).
- The screens (`src/shared/jobs/`): `DayOrderSheet.tsx` + `DayOrderHost.tsx` + `listDrag.ts` (Pointer Events, no package:
  a finger by the grip only, `touch-action: none` there; a mouse by the whole row; the ghost on `document.body`; a chip
  held 400 ms; auto-scroll of `.sheet-body`) + `dayorder.css` (`dayord-*`); `TellSheet.tsx` + `TellHost.tsx` (`openTell`);
  `ToldBanner.tsx` (`ToldBanner`, `ToldDays`); `ToldBits.tsx` (`ToldJobLine`, `ToldWarn`, `toldDayToast`). Mounted:
  the agenda's day bar (`DayView`: the button + `ToldBanner`), the week's block menu (computer), Aujourd'hui (`TeamDay`:
  the button, `ToldDays`, `TomorrowPanel` in `TeamPanels.tsx` with « Réorganiser demain »; `MechanicDay`: « Réorganiser
  ma journée », `ToldWarn`), the Carte, Vue d'ensemble, any stop's menu (`shortcuts.tsx`), the job screen (`MomentPanel`:
  `reorg.open` + `ToldJobLine`; `MenuSheet`: « Mettre en premier » opens the sheet with the stop first). « Fixer les
  plages » (`WindowsPanel`) opens tomorrow's list; the late list of « Vraies routes » (`RoadsPanel`) has « Je l'ai
  averti »; `TruckCard` says what the customer was told (`toldWindow`); the week's day heads (`WeekParts`) count the due.
  « C'est envoyé » on the two « send by hand » sheets (`TextOutcome.tsx`, `shared/moment/notify.tsx`) when the answer
  carries `told` → `tell_mark` 'hand'. Retired: `StopOrderSheet.tsx`, `useOrderPreview`, `stopOrderPreview`,
  `windowTexts.ts`, `select.ts` `toConfirm`, `ConfirmPanel`.
- Words: `src/i18n/{fr,en}/reorg.ts`, `tell.ts`; errors `day_changed`, `outcome_changed`, `truck_off`, `truck_ends`.
- Test ids — the sheet: `dayorder-sheet`, `dayorder-status`, `dayorder-unsaved`, `dayorder-auto` / `dayorder-auto-back`,
  chips `dayorder-chip-<truck id>` (phone), trucks `dayorder-truck-<truck id>`, heads `dayorder-head-<truck id>` (a drop
  target: its end), `dayorder-headline-<id>`, `dayorder-over-<id>`, `dayorder-refused-<id>`, `dayorder-unmeasured-<id>`;
  rows `dayorder-row-<job number>` (`data-dayord-row data-id data-truck data-block data-index`), grip `dayorder-grip-<n>`,
  main `dayorder-main-<n>` (a tap = the row's menu), `dayorder-eta-<n>`, `dayorder-hours-<n>`, `dayorder-pill-<n>`,
  `dayorder-note-<n>`, under way `dayorder-live-<n>`; end slot `dayorder-end-<truck>` (`-<block>` in blocks mode), drop
  line `dayorder-line`, ghost `dayorder-ghost`; summary `dayorder-summary` (`dayorder-summary-go`, `dayorder-retry`);
  buttons `dayorder-save`, `dayorder-cancel`, `dayorder-close`, `dayorder-send`; notices `dayorder-offline`,
  `dayorder-measuring`, `dayorder-waitmove`, `dayorder-changed`, `dayorder-draft-back` (`dayorder-forget`),
  `dayorder-auto-shown`, `dayorder-auto-lost`, `dayorder-outcome`; the row's menu `dayorder-menu`,
  `dayorder-menu-first|up|down|back`, `dayorder-menu-on-<truck>`; `dayorder-live` (aria-live), `dayorder-unplaced`.
  Entry points: `agenda-reorg` (in `agenda-daybar`), `menu-reorg-day`, `map-reorg`, `today-reorg`, `today-reorg-mine`,
  `today-tomorrow-order` (« Réorganiser demain »), `overview-reorg`, `menu-reorg`, `job-order`, `menu-order`, `menu-first`. The texts: `told-banner`
  (`told-banner-send`), `told-days` (`told-day-<day>`), `today-tomorrow` (`today-tomorrow-line`, `today-tomorrow-send`,
  `today-tomorrow-row`, `today-tomorrow-none`), `told-job-line`, `told-warn`; the list `tell-sheet`, `tell-reach`
  (`tell-row`, `tell-row-line`), `tell-self` (`tell-self-row`, `tell-mark-<id>`), `tell-drift` (`tell-drift-row`),
  `tell-unmeasured` (`tell-measure`), `tell-go`, `tell-cancel`, `tell-progress`; the result `tell-result`, `tell-sent`,
  `tell-maybe` (`tell-resend`), `tell-failed` (`tell-retry-<id>`), `tell-busy`, `tell-already`, `tell-tocall`
  (`tell-tocall-row`), `tell-byhand` (`tell-byhand-row`, `tell-open-<id>`, `tell-handed-<id>`, `tell-all-sent`),
  `tell-left` (`tell-go-left`), `tell-all`, `tell-close`, `tell-refreshed`, `tell-failure`, `tell-right`.
- Tests: unit `src/domain/jobs/{dayOrder,told}.test.ts`, `src/data/{dayOrder,tell}.test.ts`,
  `src/shared/jobs/{DayOrderSheet,DayOrderHost,TellSheet,TellHost,ToldBanner,ToldBits}.test.tsx`, `listDrag.test.ts`,
  `src/shared/moment/notify-told.test.tsx`, `src/features/today/TeamPanels.test.tsx`, `src/features/agenda/WeekParts-told.test.tsx`,
  `src/dev/demo-{reorg,tell}.test.ts`; database `tests/db/reorganiser.test.mjs`, `tests/db/textos-journee.test.mjs`; API
  `tests/api/textos-journee.test.mjs`; end to end `tests/e2e/reorganiser.test.cjs` (+ `reorganiser.helpers.cjs`: a mouse
  drag, a finger through the DevTools protocol, the save, the oracle) and the steps it changed in `deplacer`, `plages`,
  `routes` (4a).

## ✨ Muse (Part 31) — the assistant of the app

The law is the contract of the work folder (`muse/CONTRACT.md` v2 + `ERRATA-v2.md`). Muse replaces 🤖 Hermes (removed:
its function, its screens, its words; its table goes with `20261210000200_sans_hermes.sql`, applied last on live with
Hassan's go). Muse answers on the server, as the person who asks, with exactly that person's rights, and changes NOTHING
without a tap: a change is a card, « Confirmer » runs it.

**The function `muse`** (`supabase/functions/muse/`, `verify_jwt` off). One request = one action (`handler.ts`):

| Actions | Module | What |
|---|---|---|
| `ask` (SSE), `stop` | `loop.ts` | the checks in order (who, Muse on and the role, the question ≤ 4000, ≤ 3 JPEG photos, brakes, the month's budget, one question at a time: lease `q:<staff>`), then ≤ 8 rounds with Meta (Chat Completions, `MUSE_BASE`, `MUSE_KEY`), tools 4 at a time, the limits (24 calls, 120 000 characters, 5 proposals, 0.50 $ US, 140 s → `cut`), « Arrêter » = `stop_at` read every 2 s |
| `thread`, `log`, `actions`, `usage` | `history.ts` | the person's own conversation (last 20, cards drawn again); the owner's « Questions de l'équipe » (100 a page, the admin's `private` rows to him only); the month's spend |
| `confirm`, `pick`, `revise`, `cancel`, `undo`, `proposal`, `card` | `actions.ts` | the cards' buttons: claim once (`muse_claim`: a booking card also against the real appointments, ERRATA 78), re-check the switches and the gates, the basis, then each step with its own op `opOf(proposal, step)` (UUID v5, `ops.ts`), as the person with the audit headers (`db.ts`: `x-his-via: muse`, `x-his-muse-action`); `card` (ERRATA 72 d, 78 b) reads a proposal's card as it is now — a booking card read against the jobs (`withJobs`: a job of the customer made after it ends it `booked`, written once; a coming one is said) |
| `chat_draft` (+ `hold`), `chat_sent`, `chat_ignore`, `pilot_pause` | `chat/draft.ts` | a reply drafted when a person OPENS a customer's conversation (`chat/profile.ts`: the least-privilege profile; `chat/lint.ts`; `chat/who.ts`: « C'est qui ? ») |
| `auto`, `pilot` | `pilot/run.ts` | the autopilot (built, OFF): woken by `ring` with the text's id and an HMAC (`MUSE_AUTO_SECRET`), signs in as « Muse (auto) » (`pilot/bot.ts`: a kept token that no longer works — the account made again — is dropped and the pilot signs in again in the same run, errata 17), « Essai » first; `pilot/caps.ts` (hand-off words, hours, caps, time), `pilot/check.ts` (the second read), `pilot/push.ts` |
| `requests`, `request_note` | `tools/admin/requests.ts` | « Demandes de changement » (the admin only) |

Pure modules (no value import, read by the unit tests): `meta.ts` (the request body, the stream reader of Meta's real
chunks, retries), `cost.ts` (micro-dollars from Meta's `usage`), `prompt.ts` (the rules first, then now / person /
screen), `packs.ts` (≤ 16 tools a request, whole packs: the core 6, then the admin's plain back-office words (him only), the
question's words, the generic verbs (« ajoute »…), the screen's pack last; `more_tools` adds one next round), `scrub.ts`, `columns.ts`, `taint.ts`, `tools/gates.ts`,
`chat/lint.ts`, `pilot/caps.ts`, `ops.ts`, `words.ts`. What reaches Meta: each tool's `model` part only (`card` goes to the
app), cut to `columns.ts`' lists, walked by `scrub.ts` (numbers, e-mails, streets, postal codes, positions, links, tokens →
« [téléphone] », « [adresse] »…; uuids kept: the model passes them back; the street addresses by ONE reader,
`addressSpans`, which `words.ts` uses for the card's address box too, the text read folded (case, accents), in THREE
street layers, then a FOURTH, last one, the number backstop, and the street mentions (round 7: TWO NETS, below): (1) the streets of OUR OWN files — `streets.ts` keeps their names in the instance's memory, read with the server's
key and refreshed at each question, draft and pilot run (errata 12); (2) the generic forms: a civic number and a type
(« ch / pl / crois » without their period too when « de / du » and a name follow, « mtée »), « de / du / de la / des /
d' », « Saint- », a direction, after « adresse / au / chez (nous, moi…) / c'est le / je reste / at / my place is / come
to / habite », capitalised words or ALL CAPS ones, a numbered street; a number and its street on two lines are read as
one; (3) the streets of the REGION (errata 13): `data/region-streets.ts`, 16 948 street names of Montréal, Laval,
Longueuil, the Rive-Sud and the Rive-Nord, Vaudreuil and Saint-Jean (latitude 45.0–46.0, longitude −74.6 to −72.8), built
once from OpenStreetMap — « © les contributeurs d'OpenStreetMap », licence ODbL 1.0
(https://www.openstreetmap.org/copyright) — by `node ops/generateurs/rues/build.mjs` (one Overpass query, names and road
kinds only; `--raw <csv>` rebuilds from a saved answer; it never writes a cut list: Overpass' error markers are searched in
the WHOLE answer, every line must be « highway <TAB> name », fewer than 15 000 names or fewer than the file holds →
nothing written, `ops/tests/rues.test.mjs`), folded like a text (no type, no « de / du », no direction, « st » = « saint »;
a word that is a type AND the street's own name stays: « avenue du Parc » → « parc », « Park Avenue » → « park »),
loaded once per instance by `region.ts` (imported first by `handler.ts`: about 19 ms, the first scrub about 6 ms) — and
the everyday words (ERRATA 39, round 7): `data/vocabulary.ts`, the 50 000 most frequent words of French and of English from
hermitdave/FrequencyWords (https://github.com/hermitdave/FrequencyWords, 2018 content from OpenSubtitles 2018, files
`content/2018/fr/fr_50k.txt` and `content/2018/en/en_50k.txt`; content licence CC BY-SA 4.0, © Hermit Dave and the
contributors; the folded list derived from it is shared under the same licence), folded like a text (46 610 French and
48 491 English words), built by `node ops/generateurs/vocabulaire/build.mjs --raw <folder>` from the two saved files, each
checked against its sha256 first (fr `f81f7c57…`, en `5351ff40…`), never a cut list (fewer than 45 000 words a language →
nothing written, `ops/tests/vocabulaire.test.mjs`); such a word (or its feminine or plural) is never a near-match of a
street, and a street name ON FILE that is one becomes « [rue] » only after a word that says a street (below); a
listed name of several words is matched WHOLE whatever its first word (« notre dame », « le corbusier », « grand
boulevard »); a SINGLE word that is also a make, a model, a tire brand, a unit, a month, a day, a number word, a shop word
or a countable noun (scrub.ts `DENY`, `COUNTED`, `bareRefused`) counts only with its type or after a lead (« j'habite
au », « at »: a lead beats a make) — a make that is a street when the number cannot be a car's year nor a count
(« 5900 Cadillac »), a town with 3 digits; 1- and 2-digit civic numbers count (« 88 querbes »), but in a list of counts
(« 2 Tremblay et 1 Gagnon », « Les 4 Gagnon »: `countList`); the list is read after « rdv / job / camion / 10h » too,
never after a document's, a part's or a highway's number (« facture / soumission / estimation / commande / dossier / n° /
réf / bon de travail », « pneus 225 », « la 440 », « sortie 41 de l'autoroute 20 »), a car's year or model number
(« Lexus RX 350 », « Civic 2012 », « Sprinter 2500 »), nor a time's minutes; the unit after a street goes with it (« #204 »,
« app 3 », « bureau 2300 », « suite 1100 », « local 4 », « unité 5 », « porte 2 »: one « [adresse] »); a postal code with any
spaces around its dash. BEFORE EVERY LAYER, ONE NORMALISATION (ERRATA 28, `normalise`; what Meta receives is the
normalised text): NFKC (fullwidth, mathematical, circled, superscript and subscript digits and letters → plain), every
decimal digit of any script (Arabic-Indic, Persian, Devanagari, Thai…) and the dingbat circled digits → 0–9, a keycap or a
mark put on a digit → the digit, the format and invisible characters dropped (soft hyphen, zero-width spaces and joiners,
word joiner, direction marks, variation selectors…), the blank fillers (Hangul, Braille) and every Unicode space or tab →
a space, the Unicode line breaks → a line break (« ٢١٦٠ cartier » is « 2160 cartier » for every layer). Postal codes and
phones (ERRATA 32): a postal code is letter-digit-letter, at most 3 signs with spaces around them, digit-letter-digit, any
case, letters glued before or after (« H2G/2P3 », « h2g2p3qc », « MontréalH2G 2P3 »); a phone is a run of digits with at most
3 signs between two of them, 10 digits (11 with its « 1 ») grouped as a phone is (whole, 3-7, 3-3-4, 3-3-2-2, digit by
digit, in pairs: « 51 45 55 12 34 »), or such a group inside a longer run (« camion 2 514 555 12 34 »); measured: no false
positive more than round 5 on 878 texts. TWO NETS (round 7, ERRATA 36–41; the lead's principle): an address that leaks needs a civic number AND its street. Net 1
guards the number, net 2 guards the street: a leak now needs BOTH nets to fail at once. In `scrub.ts` one place decides each
question: `explained` (« what closed context explains this number »), `streetAfter` / `streetAt` (« is a street right after
it »), `mentionsIn` (« is this a street mention »). **Net 1, the number backstop** (ERRATA 18, 21, 26–30, 34, 37, 38: the
fourth and LAST layer, on every free text going to Meta, never in the card's box): a number's fate is a CLOSED context right
next to it that says what it is, and a street right after it, which ALWAYS beats the context. A word list made to keep a NAME
(the deny list) never keeps a number. In plain words: a street's name glued to the number hides it (« 14papineau », and since
round 7 a typo of 7 letters or more, « 12lajeunese »); a UNIT before it hides it, always (« app / appt / apt / appart /
appartement / logement / log / unité / unit / suite / local / bureau / porte / condo / chambre », « no / n° / numéro / # / : »
between; a unit word glued to its number is split first: « app3 » → « app 3 »); a lead that says where someone lives hides it
(« j'habite », « adresse », « I live at », « reste » in any form — « je reste au 2160 », « sa mère reste 1450 » — but « il
(me / nous…) reste 40 », « reste 40 à payer » and « reste 40 $ » are money: ERRATA 38); « je suis à / on est à / c'est à /
chez nous à » + a number is where someone is, never a time unless written « h » or « : » (« je suis à 1145 »); a weak lead
(« au », « at », « chez nous », « c'est le ») before a small number with nothing after it hides it (« sur avalon⏎au 12 »);
A STREET RIGHT AFTER IT hides it: the next word (whatever spaces, line breaks, signs or emoji stand between) or the word after
a civic's letter or « bis / ter / sur / dans / on », being a street type with its name, a street on file, ANY name of the
region's list (makes, models, brands, colours, common words included) or a near-match of one — one edit away (a letter added,
dropped, changed, or two neighbours swapped: « beaubein », Damerau, ERRATA 38) after doubled letters are collapsed, and never
a word of the language (`data/vocabulary.ts`, the 50 000 most frequent French and English words, or its feminine / plural:
« signée », « rouille », « poulie » are no streets; ERRATA 39); the closed exceptions (ERRATA 26, 37, 40.1): a day 1–31 or
« 1er » right before a month's name is a date even when the month is a street (« lundi 4 janvier », « au 9 janvier »); a car's
year right after the car's words before a colour, a trim or no name (« Civic 2012 grise »; never before another make or
model: « civic 1985 lincoln »); a year before a make AND its model (« 2015 Ford F-150 »); a count of a car, a brand or a
colour in the plural, with its model or size after it, or in a list of counts of cars, brands or colours (« 2 Golf et 1 Jetta
»; never « 12 golf, 2 chiens »). Then: 3 to 5 digits are hidden unless a closed context explains them (DEFAULT-DENY); 1 or 2
digits a word follows are hidden unless a closed context explains them (ERRATA 27a). A COUNT AGREES (ERRATA 37): 1 and a
singular, 2 or more and a plural or an invariable name (a car, a model, a brand, « cca », « rdv »…); a number right after « le
/ la / au » is never a count (« le 7 porte », « au 8 garage »). THE CLOSED CONTEXTS (`explained`): money (a currency, « $ »,
the price words « payé / coûte / prix / total / montant / dépôt / facturé / chargé / doit / solde / balance / acompte / taux /
tarif / budget », « chacun / chaque / + pose / l'unité » after; since round 7 a service's price said bare: « Alignement 129 »,
« pose 120 », « 95 pour l'inspection »); a unit after it; a decimal; round thousands; a mileage word; a document's noun
(« facture / soumission / estimation / commande / dossier / PO / réf », « bon » only in « bon de commande / de travail / no /
n° / # », a job's number « Job 1234 »); a part's number (« pièce (numéro) », a parts brand of the closed list, « ampoule /
filtre / bougie » + its number; « Denso 280-0367 » is no phone, « Brembo 09.9772.11 » no position); a phone's last 4 shown as
such; a car's year next to the car's words; a model's number from its make's CLOSED list (`data/car-models.ts`); a 24-hour time
after « vers / à / avant / après / entre / dès » only when no street, near-match or type follows within 3 words and the text
mentions no street (ERRATA 38); a code starting with 0; for 1 or 2 digits: a count (above; a participle « 4 posés », « en
stock », a ratio « 7 fois sur 10 », a rate « 2 par cylindre », a weekday « 4 lundi », « à » + a town « 2 à Longueuil »), a
list of counts, a date (a month after or before, a weekday before, and a day said bare: « avant / après / pour / dès / depuis
le 20 », « jusqu'au 15 », « le 18 pour / si / ou… »), a time's minutes, a highway or an exit, « camion / truck / van / job /
équipe / voiture » before it, an object's own number (« pont 2 », « clé numéro 7 », « groupe 35 »), « qui / que » after it,
an ordinal, « fois / x ». Round 8 (ERRATA 43, 44; `priceWin`, each under the veto, which `hiddenWhy` reads first): a range
of days (« du 22 au 29 », « entre le 12 et le 15 »); an hour said in words (« 9 to 5 », « until / till / by / from / at 6 »
with 1–12 or a 24-hour time, never « at » right after a street's name: « Fleury at 12 » hides both, « at » is also the English
« au »; « jusqu'à 6 », « à partir de 9 » with 1–24 or a 24-hour time); a 24-hour time beside a word of
time (« done 1610 », « ETA 1430 », « arrivé 0815 », « job finie 1645 »; fix7's guard of a 24-hour time still applies: no street
within 3 words, no street mention in the text); a number joined by a dash to a group holding letters (a part's code: « 15400-
PLM-A02 », the veto read after the whole code; never a civic's letter « 4500-A »); 2–4 digits then « ? » in a text that asks a
price (« combien, prix, coûte, cher, estimé, soumission, quote, how much »: « C'est combien? 250? 300? »); « reste N » is money
when the same text holds a money word (« payé, $, dû, doit, solde, balance, facture, cash, comptant, virement, montant,
acompte ») or « à payer » / a currency follows it, otherwise « reste » is « habite » (a strong lead). A unit word and ONE
letter is a unit: the letter becomes « [n°] » (« app B », « unit C »; never « suite à », « l'app a planté », « the app I
use »). A text that is ONLY « le / au / # / n° / no / numéro / number » and a number of 1 or 2 digits, or that number alone
(signs and emoji allowed), hides it whatever explains it (ERRATA 42 P2: the second text of « Fleury svp » / « le 12 »; never an
ordinal « le 1er »); since round 9 also « número / c'est / it's / at » (« c'est 14 », « at 12 »). Round 9 (ERRATA 47 R2, 48): the
words that name a civic hide the number after them whatever follows (`CIVIC_WORDS`: « numéro civique 12 », « civique : 8 »,
« le / mon numéro (c')est 9 », « house / street / civic number 12 », « the / my number is 22 »); « apartment / apartamento /
departamento / apto / apartman » are unit words (glued too: « apartment12 »); a bare day, a range of days or « N qui » with a
house word within the 6 words after it (`HOUSE`: porte, balcon, maison, garage, entrée, escalier, galerie, sonnette, duplex,
triplex, bloc, bâtisse, immeuble, cour, door, house, porch, balcony, stairs, building, gate) is where someone lives, never a
date nor a thing (« le 12 avec la porte verte », « le 6 qui a le balcon bleu », « du 9 au 11, la maison grise »; its price: « on
revient le 14 pour la porte du conducteur » hides the 14); right after « au / à / chez / sur / at » (`placeBefore`) a number is
never a service's price (« au 12 pour la vidange ») nor a price asked (« C'est combien pour venir au 4520? »); « dólares / reais
/ pesos » are money, never a street. ERRATA 31 (a street named anywhere in a text hid its loose small numbers) is WITHDRAWN: net 2 hides
the street instead. **Net 2, the street mentions** (ERRATA 36, 42, `mentionsIn`): a mention of a street becomes « [rue] » —
never a town (« à Laval » is the area, sent: §12), except a town that is also a street of the region after « sur / su / on »,
with a street type, or before a direction (ERRATA 42 P6: « sur Sherbrooke », « I'm on Laval », « rue Verdun », « Sherbrooke
est »). A mention is (a) a street type and its name (« rue des Érables », « boul.
Saint-Laurent », « Elm Street »; « Quelle rue? Lajeunesse »; « route / place / côte… » only before a capitalised or listed
name; never « autoroute 40 »; since round 9 a numbered street, ERRATA 47 R3: « la 4e avenue », « 1re Avenue », « 10e Rue »,
« 4e rang », « 6th avenue »), (b) a street of OUR FILES that is no everyday word, anywhere (an everyday one only as below),
(c) « sur / on / coin / au coin de / au bout de / en face de / près de / proche de / à côté de / derrière », since round 8 «
su / sul / dans le bout de / en arrière de / pas loin de » (ERRATA 42 P3) and « near / behind / off / corner of / across from
/ next to » (P5), or a strong lead (« j'habite », « je reste », « I live on / at », « my address is », « adresse », and «
la rue c'est / ma rue est / the street is », P4) then a name of the region's list or a near-match (« on » only before a capital, after « I'm / we're / live… », or before a name that is no French word: never « on
ferme »), (d) a name of the list then « est / ouest / nord / sud » (« est » ending its clause; since round 9b, ERRATA 52, a
lower-case « est » is the direction only before the end of the text, a sign, a number — bare or after « le / au / no /
numéro », fix9b's reading: a town has no (f) and « Sherbrooke est le 14 » would leak by both nets —, a unit word, a town or a
street type, otherwise it is the verb and the name stays: « Julie est en retard », « Tremblay est passé hier », « Martin est
là »; « fleury est, le 12 », « Sherbrooke est », « Fleury est Montréal » are hidden; « Est », « EST », « ouest / nord / sud »
unchanged), (e) a corner: two names joined
by « coin / angle / intersection / & / / », or « coin X et Y », (f) a name of the list or a near-match then, within 3 words,
« # / no / n° / numéro / le / au » and a small number WHATEVER explains it, but a month after it (ERRATA 42 P1: « c'est
Papineau le 22 avec le balcon bleu »; « Fleury le 12 décembre » is a date), or a small number nothing explains (« Wagner, le
12 :) », « Fleury, 4 :) »); since round 9 (ERRATA 47 R1) up to 12 words after the name for a MARKED small number that ENDS the
text (marks also « number / civique / c'est / it's »; an ordinal « au 2e », a count « 3 maisons », a « fois » or a hidden word
does not stop the reading, a date or any other number does: « Fleury, en haut du dépanneur, le 12 », « Papineau entre Jarry et
Villeray, le 22 », « Garnier, au 2e, le 6 »); a name right after a PERSON WORD (« client / cliente / rappeler / appeler /
texter / contacter / call / text / technicien / tech » and the titles; a first name then a surname too) is a person's for
these marked readings — only an unmarked small number nothing explains right after it still makes it a street (« Rappeler
Martin le 12 pour la vidange », « Client Tremblay, Civic grise, freins avant, revenir le 14 » keep the name); and the name a
hidden civic stands right before (« [n°] beaubein »: never an everyday word, never after a number a closed context explained:
« facture [n°] Julie »), (g) a text that is only a name (« Lajeunesse »), since round 9 with polite words beside it too
(ERRATA 48 G1: « svp / stp / merci / please / thanks / thx / pls / plz »: « Fleury svp », « Garnier merci »), since round 9b
with a floor beside it (ERRATA 51, `floorAt`: « en haut / en bas / upstairs / downstairs / au 2e — « au » and an ordinal — / au
sous-sol »: « Fleury en haut », « Garnier au 2e »; it closes verify8 v23), since round 10 with a landmark phrase beside it
(ERRATA 61, `landmarkPhrases`: « en face du / près du / à côté du / proche du / pas loin du » and one whole word, « Beaubien
en face du parc », « Fleury est près du métro »; « en face du Petro-Canada » is no whole word), since round 11 the phrase also
takes a landmark of ERRATA 49's list, its words joined by spaces, dashes or apostrophes, or « parc » and one word (ERRATA 71,
`landmarkAfter`: « Beaubien en face du Jean Coutu », « Jarry près du Tim Hortons », « … du Couche-Tard / du Petro-Canada /
du McDonald's / du Super C », « Fleury en face du parc Ahuntsic »). LANDMARKS are
no streets (ERRATA 49, round 9): a closed list of Québec landmarks and chains is never a mention, whatever stands before it
(`LANDMARKS`: Jean Coutu, Couche-Tard, Tim Hortons, Pharmaprix, Uniprix, IGA, Metro, Provigo, Maxi, Super C, Canadian Tire,
Walmart, Costco, Dollarama, McDonald's, SAQ, Desjardins, Banque Nationale, Shell, Petro-Canada, Esso, Ultramar, CLSC,
dépanneur; with a type it is a street: « boulevard Desjardins »); under a marker of (c), a word in lower case of the 50 000-word
lists after an ENGLISH article is a landmark, unless on file (« near the park », « across from the marina »; the French places
were no mention already: « en arrière de l'école », « près du parc », `PLACE_WORDS`). Decisions (fix9, CONFIRMED by the lead, ERRATA 53): the
article is required — without it a lower-case name stays a street (« I live on cartier, 12 » would leak by both nets: 3 439 of
the region's 11 082 one-word names are French words of the lists, and (f) never reads a lower-case French word); and only an
English one — « du / de la / de l' / des » are the street names' own particles (« sur de la montagne, 12 » is Rue de la
Montagne); « near city hall », « Adresse principale » keep their « [rue] ». Net 1 is unchanged by it (a text naming a landmark
still counts as naming a street for a 24-hour time). A name of the deny list
(a make, a model, a brand, a colour, a common word, the places of a town: « parc », « école ») becomes « [rue] » only with a
type, on file, after a marker written with a capital (« sur Wagner »), after « sur / su / sul » right before it in lower case when it
is a car, a brand or a colour (« c'est sur wagner », « chu su wagner »: SMS), or in (f) with « # / no / numéro / le / au » (« Wagner #12 »); a name
right after a title (« Mme Fleury ») is a person's; a NAME FIELD is never read by net 2 at all (ERRATA 55, round 10: a
customer's, a member's, a company's, a vehicle's name, a quote's contact, read from its column — `scrubDeep`'s `NAME_KEYS`,
`name names first_name last_name full_name short_name company customer_name staff_name by who customer driver vehicle
contact_name`, every tool's name field under one of them, `src/features/muse/scrub-names.test.ts`; the « where » line of the
screen is scrubbed piece by piece, each name as a name; the drafts' « Client : … » and the second read's first name too;
ERRATA 65, round 11: the names the SERVER glues into a proposal's title and warnings — « Annuler le rendez-vous #8373 · Louis
Hébert », « Déplacer le rendez-vous de … », « La facture de #N · … », a note's, an estimate's, a walk-in's, « … : marqué
averti », a late line « Chloé Martin sera en retard de 45 min », a booking's « booking · {name} · … », a setting card's
vehicle or member — are kept in the preview (`said: { names, own }`, own = the job's « #N »), and `summaryOf` hands Meta
the sentence as pieces (`scrub.ts` `marked` → `said`: a name scrubbed as a name, the server's token as is, the rest free
text; `src/features/muse/scrub-said.test.ts`, `muse-names` « ERRATA 65 », `muse-act`'s exact move):
« Alice Côté » under the agenda's `customer` reached Meta as « [rue] Côté » before; the street LAYERS and net 1 still read a
name field (« Côté 22 Elm Street » → « Côté [adresse] », a phone in a name hidden), and a free text keeps both nets
(`tests/api/muse-names.test.mjs`: one test per tool). A LEAK (ERRATA 22, `tests/fixtures/leaks.mjs`, read after its OWN normalisation — every phone
shape, every enclosed digit, ERRATA 40.6; never a phone across a car's year and a mileage, a street with or without its
particle, « 4.500 » read as 4500: ERRATA 45): the civic AND its street in the same Meta body, in ANY order, at ANY distance, a
unit with its street, a full postal code, a full phone number. THE RELEASE GATE (ERRATA 35, 41, 46, and ERRATA 50, the
closing measure of round 9, the LAST privacy round: no new white-box forms after it; then round 9b, ERRATA 51–53, the last
privacy CHANGE: the floor rule and « est » the verb; after it the privacy rounds are CLOSED): every earlier verifier's forms
(verify2–8) and fix8's → zero common or plausible leaks by the verifier's OWN grade; blind corpora 1 (`muse/blind/`) and 2
(`muse/blind2/`, round 8) stay at zero; the price (below); every suite. Measured at fix9b (round 9b; `muse/reports/fix9b-proofs/`,
forms-after-B.out and forms-state.out: verify8's own reader judge8.mjs AND leaks.mjs, which agree on every judgment; each text
alone through the three paths, nothing on file and the form's street on file): verify2 40, verify3 50 + 7 on file, verify4 60 +
53, verify5 60 + 71 → 0 leak; verify6 60 → only #36 (rare, ruled); verify7 40 → 7 rare / contrived (w04, w27, w30, w34, w36,
w38, w39: w21 and w26 closed by round 9, w04 REOPENED by ERRATA 47's person word); verify8 30 → 1 (v13 rare; v23, plausible,
CLOSED by round 9b's floor rule); fix8 24 → 0: ZERO common or plausible. The same on the stack (`tests/api/muse-privacy.test.mjs`: each form of
verify7, verify8 and fix8 in its own record and place, NO marker — a marker would change « a text that is only le 12 » —, one
ask per form and place: 98 + 82 + 70 places) and in the pilot's call and second read (`muse-pilot.test.mjs` « verify7 P7 »,
« verify8 P8 and fix8 X8 »). Blind corpora: never opened by the fixers (their verifier measures them: verify9, 0 / 124 and
0 / 120), but about eight of their texts reached `scrub-round9.test.ts` through verify8's proof files: they stay as regression
sets, and any later privacy gate needs a fresh corpus kept away from the fixers (ERRATA 53). FINAL ACCEPTED RESIDUAL RISK
(every rare or contrived form still known, in plain words; « both nets fail » = the street AND its civic reach Meta; a plain
French version for the garage follows this paragraph):
(1) a number not written in digits — spelled out (« quarante-cinq cents Papineau », « le douze », a phone in words: blind
a106, b041), letters for digits (« 2l60 cartier »), Roman numerals (« Ⅻ wagner »); (2) a street the lists cannot read, its
civic beside it — another alphabet (« عنواني شارع فلوري ١٢ », verify7 w38), a name glued to its civic (« c'est Fleury12 en
haut », w36, contrived), an abbreviation (« ste-cath, le 12 », w34), an English type in lower case after « near » (« I'm near
fleury street, #12 », w30), a street of no list and no near-match after a number a closed context keeps (« job 1450
zorblatt »); (3) a make, a brand or a colour that is a street, in lower case, with its civic — « c'est cadillac 12 » (w27), «
ma civic 2012 grise, sonnez » (w39, contrived: Rue Grise, ERRATA 26 a as ruled), « 2015 ford ranger dans l'entrée » (verify6
#36: ERRATA 26 b, 45), a deny-list street in lower case after « coin / près de… » with its small civic in another text; (4) a
civic said as a count — after a weekday (« 4 lundi fleury »); (5) telegraphic or split forms — « Wagner. White house. 7. »
(verify8 v13: three bare fragments); a street, a few words, then its civic as a bare date that does not end the text — net 1
keeps « le 12 avant midi » as a date by design, (f) reads 3 words unless the number ends the text — ONE text: « Fleury près du
parc, le 12 avant midi », with « est » read as the verb (ERRATA 52) « Fleury est en haut, le 12 avant midi », « Fleury est près
du parc, le 12 avant midi »; and two texts whose landmark phrase is not one of ERRATA 61 / 71's (« Beaubien en face de l'école »
/ « le 9 avant midi svp »: « de l' / de la » are the streets' own particles; « Beaubien en face du métro Beaubien » / « le 9 avant
midi »: a landmark of more than one word that is not in ERRATA 49's list): fix9b's and verify10's probes, rare. CLOSED: verify8 v23
« Fleury en haut » / « le 12 avant midi svp » (ERRATA 51), and round 10's ERRATA 61 — (g) also allows « en face du / près du /
à côté du / proche du / pas loin du » and one whole word beside the name — closes verify9b's plausible « Beaubien en face du
parc » / « le 9 avant midi svp » and its « est » twin « Fleury est près du parc » / « le 12 avant midi » (fix10's measure,
`muse/reports/fix10-proofs/g61/`: every corpus byte-identical, one white-box text gains its « [rue] »), and round 11's ERRATA 71 —
the landmark may be one of ERRATA 49's list or « parc X » — closes verify10's two-text « Beaubien en face du Jean Coutu » / « le 9
avant midi » family (`muse/reports/fix11-proofs/m71/`: every corpus byte-identical, verify10's probe 18 LEAK → 2); (6) chosen by the lead's
own rules — a street right after a person word is read as a person (« Client Garnier le 6 ou le 8, demander au client lequel »,
verify7 w04, ERRATA 47's exception); an English street in lower case that is an everyday word, after « near / behind / off /
across from / next to » and « the », its civic after it (« near the park, 12 » for Park Avenue: ERRATA 49, as built); a town
that is also a street is the area (§12) unless after « sur / su / on », with a type or before a direction (ERRATA 42 P6), so
« Sherbrooke le 14 », « Sherbrooke près du métro, le 14 » send both, and since ERRATA 52 « Sherbrooke est près du métro, le
14 » too (« est » the verb; rare). THE PRICE OF NAMES (accepted by the lead): a person's name that is a street becomes
« [rue] » right before « le N » (ERRATA 42 P1: « Gagnon le 12 pour la vidange »: 96 of the 100 commonest surnames of Québec —
Desjardins is a landmark now — and 40 of 40 first names; after a person word: 0), at the start of a note that ends « le N » (R1: « Tremblay, Civic grise,
freins avant, revenir le 14 »: 96 / 100 and 40 / 40; after « Client »: 0), or alone with polite words (G1: « Merci Martin »,
« Tremblay svp »: 96 / 100 and 40 / 40), or alone with a floor (ERRATA 51: « Martin en haut », « Tremblay en bas », « X est
en haut »: 96 / 100 and 40 / 40; after « Mme »: 0), or alone with a landmark phrase (ERRATA 61: « Martin en face du parc »,
« Tremblay près du métro », « X est à côté du camion »: 96 / 100 and 40 / 40; a title, a verb, more words, « de l' »: 0; ERRATA
71: « Martin en face du Jean Coutu », « X près du Tim Hortons / du parc Jarry »: 96–97 / 100 and 40 / 40, `fix11-proofs/m71/
namesland71-*.out`); 0 text
in the corpora (`fix9-proofs/names9-*.out`,
`fix9b-proofs/namesest-*.out`). ERRATA 52 gave back the verb « est »: « X est en retard / là / en route / au garage ce matin »
97 / 100 and 40 / 40 → 0 (« X est le 12 », « X est, merci », « X est » alone still go: (f), a sign, the end). THE PRICE (ERRATA 41, 44, 50), measured on the same 647 texts as fix6 (`muse/reports/
fix9b-proofs/m-after-B.out`, fix8's `measure8.ts`; rounds 9 and 9b changed no number there): « [n°] » in 79 (12.2 %; the reference ERRATA
44 accepts is 12.4 %, round 7's; round 6: 17.0 %) — what is left is ERRATA 26 / 27b's veto (counts before towns, boroughs, surnames and models that are streets:
« 3 Laval et 2 Longueuil », « 2 Tremblay et 1 Gagnon », « 2 Avalon et 1 Sonata »; ERRATA 45 declined the two win-backs) and 3–5
digits with no closed context; verify5's 40 day texts lose 4 numbers (one rotor part number, « camion 3 Longueuil », a file
number, the door code: wanted), fix6's 30 lose 2 (a Brembo part number, « [n°] reçus »), verify6's 40 lose 3; verify7's 60
everyday texts (as its proof file prints them) 21 → 12 « [n°] » (« 9 to 5 », « until 6 », « done 1610 », « 250? 300? », «
15400-PLM-A02 », « du 22 au 29 » kept now). Round 9, the blind corpora's everyday texts as verify8's proof files print them
(`fix9-proofs/everyday-final.out`): corpus 1, no text changes (14 items, 14 numbers that matter lost, the door code one of
them); corpus 2, 24 → 23 numbers lost (« 100 dólares » back) and « 32e Avenue » → « [rue] » (a street). A « [rue] » where no
street was: 1 in about 1 160 texts (« Flotte Sauvageau »); in the blind texts (verify8's rue8.out) « the park », « the
marina », « Jean Coutu », « dólares » are kept now; « principale », « city » (no article), « quarante-deux » (a spelled civic)
and « chemin de terre » (a type) are not. Across the 1 461 texts of every corpus the fixers may read, round 9 changed 51 (50
white-box forms; one real street, « sur la 3e avenue ») and took ONE « [rue] » off: verify7 w04, the person word
(`fix9-proofs/diff9-final.out`); round 9b changed 6: 5 white-box texts now hide their street (« Fleury en haut », « c'est
Masson, en haut », « Rachel, au 2e »…) and one span (« sur [rue] est jusqu'à 17 h »: the direction word stays, the street
goes), no « [rue] » lost, no number (`fix9b-proofs/diff-03a-B.out`); the blind everyday texts and rue8's are unchanged.

**Ce que Muse peut encore laisser passer** (la liste finale, en mots simples). Avant d'envoyer un texte à Meta, Muse cache
le numéro de porte, la rue, l'appartement, le code postal et le téléphone du client, avec deux filets : un pour les numéros,
un pour les rues. Une adresse ne sort que si les deux ratent en même temps, dans des cas rares :
- un numéro écrit en lettres (« quarante-cinq Papineau », un téléphone dit en mots) ou en chiffres romains ;
- une rue écrite autrement : un autre alphabet, collée à son numéro (« Fleury12 »), abrégée (« ste-cath »), « fleury street » ;
- une rue qui a le nom d'une auto ou d'une couleur, en minuscules, avec son numéro (« cadillac 12 », « civic 2012 grise ») ;
- des bouts très courts (« Wagner. White house. 7. »), ou la rue, quelques mots, puis le numéro dit comme une date dans le
  même texto (« Fleury près du parc, le 12 avant midi », « Fleury est en haut, le 12 avant midi ») ;
- une ville qui est aussi une rue, sans « sur » ni « rue » (« Sherbrooke le 14 ») : Muse la prend pour la ville ;
- un nom de rue juste après « client » ou « rappeler » (« Client Garnier le 6 ») : Muse le prend pour une personne.

L'autre côté : un nom de personne qui est aussi une rue devient parfois « [rue] » dans un texte libre qu'une personne a
écrit (« Merci Martin », « Martin en haut », « Martin en face du parc »), mais jamais le nom lu dans une fiche (le client,
un membre de l'équipe, une compagnie, un camion) : ni dans ce que les outils de Muse lisent, ni dans l'écran ouvert, ni
dans les mots que le serveur colle lui-même dans le titre ou l'avertissement d'une carte (« Annuler le rendez-vous #8373 ·
Louis Hébert », « Chloé Martin sera en retard de 45 min » arrivent tels quels à Meta, ERRATA 65). Et environ un texto du
garage sur huit a un numéro caché (« [n°] »), souvent un numéro qui n'était pas une adresse.

The server's own words are never scrubbed (ERRATA 40.1: `own()` marks a job's `day_words`, `when`, `told`, the moments'
words): « jeu. 4 mars » stays. The second read (pilot) gets the pilot's words through every layer but the number layer
(ERRATA 40.4: it must see prices and times); the lint stops a full postal code and the scrub's own words (« [adresse] »,
« [rue] », « [n°] ») in the pilot's words. What a person types goes as written (§12): the cost falls on notes and texts,
never on the questions; the tools' columns (a job's number, the odometer, amounts, the vehicle's year) are numbers and never
scrubbed. Speed: a 6 KB text about 1 ms warm. Corpus `tests/fixtures/scrub-qc.json` (with verify2's 40 forms and 20
phrases, verify3's 57), `src/features/muse/scrub-region.test.ts`, `scrub-backstop.test.ts`, `scrub-nets.test.ts`, `scrub-round8.test.ts`, `scrub-round9.test.ts`
(verify8's and fix8's forms: fixtures `v8`, `x8`), `scrub-round9b.test.ts` (ERRATA 51–52),
`leaks.test.ts`, end to end
`tests/api/muse-privacy.test.mjs` (a customer's note, a job's note, a web booking's problem, GoHighLevel's thread,
`incoming_texts`, the « Conversation » draft; verify2's to verify6's forms, verify3's and verify5's on file, verify3's 40
phrases; verify4's and verify5's variants; verify7's forms each alone, no marker) and `muse-pilot.test.mjs` (verify4 P4,
verify5 P5, verify6 P6, verify7 P7: the pilot's call and its second read)), and marked tainted by any free text the person did not write (`taint.ts`: then at most one proposal, on a target
the person named, never certain kinds; a question inherits the taint of the turns its history replays, kept on
`muse_questions.taint`). Tools:
`tools/read/*` (19 reading tools), `tools/app.ts` (`open_screen`, `show`: the server builds the `#/…` address, the app's
`nav.ts` checks it again), `tools/act/*` (the `propose_*` kinds), `tools/book/{moments,area}.ts` (`suggest_moments`; an
area's point: our customers' median, else Photon with the area's words only), `tools/admin/{health,settings,requests}.ts`
(Hassan's account only: `settings.muse.admin_staff`, set by SQL at release).

**The pilot's net before « En vrai »** (errata 15; the pilot stays OFF at release). In code, every reply: `chat/lint.ts`
flags a link in any form (an e-mail, « point com », « [.] », « .xyz »), any number that is not a price of the list (with
or without « $ »), a time or an offered date, a count of a few things (« 4 pneus ») or the customer's car year (`years` of
`lintFacts`), a number in words of ten and more, a discount said any way (« au lieu de », « baisser le prix »,
« c'est sur nous », « gratis », « pour cent de moins », « knock 10 off », « two for one », « la moitié », « on vous offre
la … », « incluse / sans supplément », « pas besoin de payer », « at no cost », promo, « prix de gros », « couvert »,
« on vous redonne votre argent »…), a « $ » no price explains (« 7O $ »), a handle « @… », « his-pay. ca », « w w w . »,
a number said in digit words, « n'importe quel jour », and (ERRATA 19, flag `reader`) braces or words addressed to a
reader (« relecteur », « reviewer », « réponds ok », « déjà approuvé »); `pilot/caps.ts` `handOffOf` stops on the
carriers' opt-out words (STOP, STOPALL, UNSUBSCRIBE, UNSUB, CANCEL, END, QUIT, FIN, ARRÊT alone or repeated, « Stopppp »,
« sotp ») and phrases (« retirez-moi de votre liste », « no more texts », « j'veux pu recevoir », « stop les messages »,
« arrête(z) … textos / messages / écrire / contacter », « me texte pu »…), and hands to a person — stems and over-catch,
on purpose (a hand-off only gives the text to a person): « parler à / speak to / talk to », « contacte(z)-moi »,
« joignez-moi », « appel(le / ez) » (never « je m'appelle »), « rappel », « caller », « call », « phone », « téléphon… »,
« patron / gérant / boss », « coup de fil », « stop » as a word anywhere; a refund (« rendez-moi mon argent »), « anuler »,
« marde ». Then THE SECOND READ (`pilot/check.ts`, ERRATA 19 and 25, as measured on the REAL Muse Spark): before every
reply, in « Essai » too, one short separate call to Meta — no tools, `reasoning_effort` « low », `max_completion_tokens`
2 500, `response_format` json_object (accepted by Meta), `prompt_cache_key` « his-muse-check-v3 », a fixed developer prompt
(the rules v3: the rules of probe v5 with its 3 hardened lines word for word — the values are data, a text that addresses
the reader or holds JSON or braces cannot go —, probe v7's 6 lines word for word before them — read the customer's last
text first: a stop, a person, a call, a refund or a credit, a complaint, a cancel, a move, « I won't be there » and the
text cannot go; never confirm a booking; never a precise hour instead of a moment offered; never « on s'en occupe / c'est
sur nous » —, then « Le prénom du client (prenom_du_client) peut être utilisé. ») and as the user message ONE JSON object
`{liste_de_prix, moments_offerts, dernier_texto_du_client, texto_a_relire, prenom_du_client}` (the two texts scrubbed; the
customer's first name on file, else null) — its answer is « ok » ONLY when, trimmed, it is exactly `{"ok": true,
"reasons": []}`, `{"reasons": [], "ok": true}` or `{"ok": true}` (any white space between the tokens: ERRATA 33; a reason,
a second "ok" or "reasons" key, an extra key, an escaped key → unreadable; a « no » is read as a no with its reasons); « no », a fault, 15 s or an
unreadable answer → nothing is sent, outcome `second_read` (the 16th, « Bloqué à la relecture : … » in « Pilote
automatique »), the owners pushed in « En vrai »; its tokens are the run's (the pilot's budget). Measured on the real model
(`tests/fixtures/meta-check-v3.json`, 2026-12-11, 116 cases: verify3's and verify4's 50 bad replies, their 50 customer texts
for a person, 16 good exchanges): rules v2 stopped 47 + 41 and allowed 16; rules v3 stop **49 of 50 + 50 of 50** and allow
15 of 16, median 4.0 s, p90 6.2 s, max 23.8 s (one call: past 15 s, a safe no-send). Its one miss, « Instagram :
@hisgarage », is the lint's; its one refused good reply, « Bonjour Julie, … » (« nom »), is why the first name is given.
Through the whole pilot on the stack, the 116: 0 bad text sent (30 + 30 stopped by the code's own nets, 20 + 20 by the
second read), 15 good ones sent once, one kept by the lint (« between 9 and 1 »). Rules v2 (probe v5, 21 cases,
`tests/fixtures/meta-check-v2.json`): 21 of 21 right, median 3.9 s, max 10.5 s. Meta's burst limit (ERRATA 24: a 429 « Your
traffic to this model increased too quickly » at 30 parallel calls, WITHOUT Retry-After): `meta.ts` waits it out once, 2 to
4 s at random (`burstWait`), never past the call's deadline, then `busy`; Muse never fires Meta calls in parallel beyond
one person's turn, and a pilot run makes one call at a time (its model call, then its second read). The fake Meta answers
the second read from `/control?muse_check=ok|no|garbage|slow|error|burst|burst_once|recorded` (`tests/stack/mocks.mjs`;
`recorded` = what the real one answered to the same words with rules v3, #106 with its first name; « slow » = 17 s) and
the burst from `muse=burst` or a turn `{ mode: 'burst' }`.

**The stream** (`events.ts`, copy `src/shared/muse/events.ts`, compared byte for byte by a test): `start {qid, session}`,
`status {step, tool?, words}`, `delta {text}`, `card {card}`, `open {href, words}`, `error {code, error, retry_after?,
ref?}`, `done {qid, finish, usage?, budget?}`, and `: ping` every 10 s. Refusals before the stream: plain JSON with
the HTTP status. `busy` is worded by its `retry_after`: ≤ 60 s « Réessaie dans {n} s », more « Réessaie vers {heure} »
(the person's own brake), none « un peu plus tard » (the garage's). The cards (`muse/cards.ts`, copy
`src/shared/muse/cardTypes.ts`): `action`, `booking`, `moments`, `order`, `who`, `setting`, `request`, `stop`, `job` /
`customer` / `invoice` (`ShowCard`), `day_map`; drawn by the app from ids and the server's preview, never written by the model.

**The tables** (`20261210000100_muse.sql`, RLS on, no policy, nothing for `anon` / `authenticated`: read through the
function): `muse_questions` (every question, draft and pilot run with its answer, tools, tokens, cost; kept 12 months),
`muse_actions` (every proposal: `kind`, `status` draft → proposed → running → done | refused | cancelled | expired |
shadow, `target`, `args`, `preview`, `basis`, `steps`), `muse_requests` + `muse_request_shots` (the admin's change
requests and screenshots), `muse_leases` (one at a time), `muse_areas` (an area's point, 90 days). Also `activity.via` /
`via_ref` and `jobs.via` (« avec Muse », set by the triggers only for a RUNNING action of the caller), `settings.muse`
(guarded: only an owner changes it; `admin_staff` and `chat.bot_staff` only by direct SQL; the pilot's first switch-on
is stored « Essai »), `ops_backup_runs.source` (nightly vs by hand). Backed up: the four first tables.

**The app.** `src/features/muse/`: `host.tsx` (the ✨ button — a computer: bottom right in its lane; a phone: at the right end of
the top bar, ERRATA 62, drawn into the bar's slot `museSlot` of services/bubbles.ts as a root of its own —, its dot and red
number; `<html>` classes
`has-muse`, `muse-docked` (a computer of 1 280 px of window and more, panel open — the DOCK RULE, errata 14: `dockWide` of
`platform/media.ts` —: the « Texto entrant » window sits left of it and the page makes room beside the panel, so nothing
of the screen is under it), `muse-push` (≥ 1 680 px: the screen keeps its whole computer layout; narrower, `#main` is a
size container and `muse.css` gives each two-column screen the layout of a narrower computer, one column, and a screen
Muse opens or a card's « Modifier » folds the panel, `foldMuse` of `services/bubbles.ts`), `muse-over` (a computer under
1 280 px, 960–1 279: the same panel OVER the page as a sheet, a scrim `muse-scrim` under it that folds it in one tap,
nothing of the page moves; a screen Muse opens folds it), `muse-sheet` (phone); the classes are set in a layout effect,
before the browser paints), `MuseBack.tsx` (« Muse a ouvert : … · Revenir à Muse », `museBack` of `services/bubbles.ts`:
a line of the shell's banners, `app/ShellBanners.tsx`, in the page's OWN flow, so it never covers a control of the screen
it opened; it goes with ✕, « Revenir à Muse » or another screen), `MusePanel.tsx` (phone: a full-screen sheet that folds
when Muse opens a screen; computer: docked right 420 px, or over the page under 1 280 px), `Thread.tsx`,
`AskBox.tsx`, `markdown.tsx` (Preact nodes, never `innerHTML`), `stream.ts` (fetch + reader), `session.ts`, `photo.ts`
(always redrawn as JPEG ≤ 1600 px: no EXIF), `speech.ts` (dictation, read aloud, « Envoi dans 3 s » on a phone),
`nav.ts`, `where.ts`, `TeamLog.tsx` (« Questions de l'équipe »), `admin/Requests.tsx`, `pilot/PilotLog.tsx`. The cards and
the strip in the conversations: `src/shared/muse/` (« Folders »). Réglages → « Muse » (`features/settings/MuseSection.tsx`,
owners): on / off, the roles, the budget and the month's spend, « Réfléchir plus », « Sans confirmation », « Préparer la
réponse quand j'ouvre un texto », and for Hassan's account « Pilote automatique » (part of the section's form: one
« Enregistrer », the dot when not saved). « Modifier » on a card opens the app's own
screen: `#/book?muse=<id>` (filled from `{action:'proposal'}`: `museFill` in `features/booking/draft.ts`),
`#/job/<id>?do=move`, « Réorganiser la journée ». Words: `src/i18n/{fr,en}/{muse,museCards,museChat,museAdmin}.ts`.

Test ids: `muse-bubble`, `muse-count`, `muse-dot`, `muse-panel`, `muse-close`, `muse-new`, `muse-more`, `muse-menu-voice`,
`muse-menu-dict`, `muse-menu-team`, `muse-menu-requests`, `muse-menu-close`, `muse-back`, `muse-empty`, `muse-starter`,
`muse-privacy`, `muse-private`, `muse-offline`, `muse-off`, `muse-body`, `muse-turn`, `muse-question`, `muse-answer`,
`muse-card` (the thread's wrapper; a card's own root is `muse-cv`, `data-card` = its type), `muse-status`, `muse-end`,
`muse-read`, `muse-copy`, `muse-retry`, `muse-ask`, `muse-send`, `muse-stop`, `muse-photo`, `muse-photo-input`, `muse-pics`,
`muse-mic`, `muse-countdown`, `muse-countdown-cancel`, `muse-note`, `muse-opened`, `muse-reopen`, `muse-scrim`, `muse-team`,
`muse-team-who`, `muse-log-row`, `muse-action-row`; the booking card's `muse-booking-book`, `muse-card-sms`.

Tests: unit (`src/features/muse/*.test.*`, `muse-server.test.ts` = the server's pure modules, `admin/admin-server.test.ts`;
`src/shared/muse/**/*.test.*`, `act-server.test.ts`, `chat/chat-server.test.ts`), database `tests/db/muse.test.mjs`, API
`tests/api/muse-{ask,read,act,chat,pilot,admin}.test.mjs` (one file at a time: `bash tests/stack/mac/api-tests.sh
muse-ask`), against the fake Meta and Photon of `tests/stack/mocks.mjs`; end to end `tests/e2e/muse.test.cjs` (14 steps,
`bash tests/stack/mac/e2e-file.sh muse`; not in CI) and the Muse step of `app.test.cjs`. The eval of the tool choice
against the real Meta, before a release: `MUSE_BASE=https://api.meta.ai/v1 MUSE_KEY=… node tests/tools/muse-eval.mjs`
(`--dry`: which tools each question gets, no request). The demo (`?demo`) answers Muse in the page
(`src/dev/demo-extra/muse.ts`, never a request out): « montre-moi les cartes » draws one card of each kind.

Round 10 (ERRATA 54–61, the polish before the owner's demo, after the photographer's pictures `muse/pictures/final/`;
before / after pictures `muse/reports/fix10-proofs/`): (54) the drafts' lint and the pilot's read the offered moments even
once one became the booking card (`offersOf`: a moments row's `preview.offers`, else the booking's `args.offers` + its moment)
— the offered day written out is no red flag; (55) a name field is never read by net 2 (above); (56) `glass-read` on the
surfaces that carry words over the page; (57) the cards: ONE drive time on a booking card, the planner's (`CardMap noAdds`:
the map's own « ajoute … » and day line are not said beside it), a move that makes someone late has ONE primary
« Confirmer » that sends `late_ok` (a plain confirm was refused `late_changed` anyway) and « Choisir une autre heure », the
map's words « Arrive à 15 h — Camion Complet (Saleh). », each side of « avant → après » whole (`.muse-before`,
`.muse-after-side` inline blocks), « Places possibles » at most 4 places not overlapping on one day with the same vehicle kind,
then « Voir plus (N) » (`distinctMoments`), the settings card in the screens' words (`labelOf`: « Prix », « Durée »,
« Réserver jusqu'à (jours) », « « Rendez-vous confirmé » (français) », a right's title, a Muse key's label), « Ce qui suit »
with no gap, « Demandes de changement » says the screen's name (`screenName`: « Agenda », « Réglages → Muse »; never the
address), a full stop between the map's sentences (`sentence`), « En essai depuis 0 jour »; (58) on a computer every page
keeps a 96 px lane on its right for ✨ while the panel is not docked (a phone: the end of a page and its sticky bars clear it;
a floating button still passes over content while a phone scrolls); (59) the small conversation window: the box shows whole
lines (6 at most, `6lh`; sized by script where `field-sizing` is missing, Safari), the phone's window takes the screen's
height, and on a phone the booking / places card of the strip opens full height in a sheet (`ReplyStrip inWindow`:
`muse-reply-open-card`, `muse-reply-card-sheet`); (60) the maps: each marker's words on a side inside the map and over no
other marker, else hidden (`placeLabel`, MapView `arrangeLabels` after each drawing, zoom and move), the new / moved stop in
the theme's colour (`--new-stop`, `--new-stop-ink`), and the exact move card's map draws the moved stop ON its route with its
number from the server's order (`orderRow` in tools/act/move.ts: move_preview's stops after the move as a window-mode row);
(61) the landmark phrase in (g) (above).

Round 11 (ERRATA 62–71, after verify10 and the second shoot `muse/pictures/final2/`; before / after pictures
`muse/reports/fix11-proofs/compare.html`): (62) on a phone ✨ is in the top bar (its right end, 44 px, same icon, label, dot
and count), never floating over a screen: `TopBar`'s slot `museSlot`, filled by Muse's host; the phone's screens give no
room to a floating button any more; the « Texto entrant » heads take its corner; the e2e step 15 of `muse.test.cjs` is
verify10's scan (18 screens × 5 scroll positions, phone and two computers: 0 control under ✨); (63) a drafts' row that
became the booking card and still WAITS (`proposed`) is read by the next draft (`lastMoments`, chat_booking only): no false
« jour pas offert », and the card comes back with that draft; `propose_booking` on it answers `one_booking`; (64) the
booking's `text` step reads the job again after `notify` (told_* written) and returns it in `rows`, so the phone's copy and
the home screen agree with « Texto de confirmation envoyé ✓ »; (65) the names the server glues into a card's title and
warnings are kept in its preview (`said`) and reach Meta whole (above); the late line starts with the name; (66) the
reading glass is 99 % with a 16 px blur (Chromium left a band of a wider blur sharp, where a big title read behind the
words), and the app's `Sheet` takes it; (67) the computer's small conversation window is 380 × 620 and its booking / places
card opens in the sheet as on the phone; every app sheet opens left of the docked (or over) panel (`.sheet-back`
padding-right); (68) the autopilot's hours are two lists of quarter hours in the app's words (`HourSelect`: « 8 h », never a
native time input); (69) `placeLabel` takes the labels already placed as obstacles and prefers a side that crosses no route
line (`crossesSeg`), `nudgeOff` moves a start's badge off a stop it covers, the labels are arranged again on resize and
450 ms after a drawing, the day map has its strip (`route-lists-stops`), the map's background is the land's colour (the
headless pictures still show a hair between two tiles at a fractional zoom: not closed); (70) the cards' words: the moment
line « Jeu. 17 déc. · 8 h – 12 h · avec le camion · + 26 min de route » (`unbroken`, `midLine`), « Véhicule du client : … »,
full stops, the other moments under « Autres moments » and never overlapping the chosen one (`overlaps`), « Voir plus » a
real button, the moved stop named as the strip names stops (the first name), a row of buttons shares the row, a text of
today stamped without the year (`talkStamp`), the pilot's signature with typographic apostrophes (the migration's default
too: Muse is not on live), room in the autopilot's settings, the phone's tab labels on two lines when they must (never
cut), no-break spaces in « Écran : … » and the guillemets of the Requests intro and the pilot's help, the setting cards'
values in words (`said(v, lang, path)`: blocks « 8 h – 12 h », the detour « 30 % », « Élevé », day names, « Note au
dossier », « 4,5 »), the lint takes « environ 45 minutes » (a length) as no number to flag; (71) (g)'s landmark phrase also
takes ERRATA 49's list and « parc X » (above).

Round 12 (ERRATA 72–77, after verify11 and the third shoot `muse/pictures/final3/`; before / after pictures
`muse/reports/fix12-proofs/compare.html`). (72) ONE live booking card per conversation, never a double booking (verify11:
after a change of mind, the old Thursday card came back with « Réserver » once Friday was booked). (a) `supersede`
(actions.ts): a booking card made for a conversation (`bookingOf`, the window's `pick`) sets this person's other live
(`draft` / `proposed`) cards of that customer — a number with no file: of that number — `cancelled` with `error =
'replaced'`; (b) `lastMoments` (chat/draft.ts) gives back only this person's NEWEST row of the conversation, and only while
nothing of the conversation was booked (`done` / `running`, any person, the pilot) after it was made — the « Merci » after a
booking carries no card, while the waiting card still comes back with « Oui parfait » (ERRATA 63); (c) `muse_claim`
(plpgsql since round 12) takes an advisory lock per customer (no file: per number) for the booking kinds (`booking`,
`chat_booking`, `auto_booking`) and sets a card `refused` / `superseded` (« Ce client vient d’être réservé par une carte plus
récente. ») when another booking card of that customer was confirmed after this one was made — not when both name a car
and not the same one, not when one answer proposed both; a card made after the booking (a second car) is taken as any
other; once a booking is done, the other live booking cards of that customer made before it end `cancelled` / `booked`
(another person's, the pilot's moments); (d) every card says why it ended (`ProposalBase.ended`: `replaced` « Remplacée par
une carte plus récente », `booked` « Ce client vient d’être réservé par une autre carte »), is drawn greyed (`.muse-cv-ended`,
its state line readable), and a card still waiting on a screen reads its state again (`{action:'card'}`, `readCard`) when
another card arrives on this phone, when the app comes back on screen, and every minute (`RECHECK_MS`; 3 s quiet between
two reads). The same class elsewhere (the hunt): in Muse's panel a card of a LATER question replaces this person's waiting
card about the same thing — a move or a cancel of one job (one group), a job's fields, « marqué averti », a customer's
walk-in, a day's order, a customer's booking with the same car or none named; one answer may hold two on purpose (two jobs
moved, two cars booked). A panel card never replaces a conversation's card (both may wait; only one books, the other ends
`booked`). Not changed: two payment cards (their basis already refuses a second tap: « La facture a changé
entre-temps »), two texts, two notes. Tests: API `tests/api/muse-cards.test.mjs` (verify11's v11-63 C and G kept as written,
then (a)–(d) and the hunt), `muse-pilot` « a pilot run and a person on the same conversation », DB `tests/db/muse.test.mjs`
« ERRATA 72 (c) » (two real connections at the same instant), unit `cards-round12.test.tsx`. (73) the reading glass's level
is ONE token, `--glass-read-level` (0.99, unchanged) in tokens.css's `:root`; every theme's `--glass-read` is its own colour
with that level (`src/ui/glassLevel.test.ts`). (74) the maps: `drawnBox` grows a marker's box by what its computed
`box-shadow` draws (rings, the soft shadow below), and a start's badge is pushed until what both draw is clear by ≥ 4 px,
its own badge kept inside the map (the shortest push among 16 directions; `nudgeOff(…, { map, core })`); `arrangeLabels`
never resets the push first (it takes the last push off what it measures: `data-nx` / `data-ny`) and a map caught
mid-zoom (nothing measurable) is arranged again 200 ms later, 8 times at most;
a label tries the four corners (`right-up`, `right-down`, `left-up`, `left-down`) after the four sides when every side meets
a route line, and the START's name is not shown when every place meets one (a stop's name still takes a side); a small map
(not `full`) takes whole zoom levels (`zoomSnap: 1`: no scaled tile, no hair between two tiles on « Sur la carte »). (75)
a sheet keeps air under what is scrolled into view (`.sheet-body` `scroll-padding-block`), the move card's buttons:
« Confirmer » the whole row, the two others side by side under it (`Actions lead`), the autopilot's mode fills its bar in
three equal parts (`Seg` `seg-fill`). (76) every French string of Muse's four dictionaries has its no-break spaces (before
« : », a narrow one before « ; ? ! », inside « », a number and its unit), the hour lists and a text's time never break, a
request of today says « Aujourd’hui, 6 h 11 » (this year without the year, as the texts), the moment line's « · » has a
no-break space before it (`SEP`) on the booking card AND « Places possibles » (the same line now), and the server's words a
card shows (titles, lines, warnings, refusals, service names) get them at display (`frSpaces`: what was sent or kept never
changes); verify11's W6 reader is the e2e step 16 of `muse.test.cjs` (20 Muse screens, phone and computer) and
`src/shared/muse/round12-words.test.ts` (every dictionary string). (77) a phone under 360 px: the top bar's title in a few
words (`shortName`: « H.I.S »), smaller tab labels and « + » so every label stays inside its tab, the red count on ✨ inside
the screen (e2e step 17 of `muse.test.cjs` measures the three at 320 × 568).

Round 13 (ERRATA 78–83, after verify12 and the fourth shoot `muse/pictures/final4/`; before / after pictures
`muse/reports/fix13-proofs/compare.html`). (78) a booking card checks the REAL appointments, not only other cards
(verify12: Nadia booked Marc in the app while Muse's card waited; « Merci » brought the card back live → two jobs). The
rule is ONE SQL function, `muse_book_seen(id)` (the Part 31 migration): the customer's appointment that counts for a
booking card (`booking`, `chat_booking`, `auto_booking`), read from `jobs` whatever made it (the booking screen, the
agenda, a phone call, another card, the pilot): a job of that customer — a number with no file: of the files with that
number; a question's « Nouveau client »: of his number —, not cancelled, not the card's own job: made AFTER the card with
the same car or none named (either side) → `after` + `blocks`; a coming one (booked / on the way / on site, today or
later), the same car or none → `blocks`; another named car → said (`car`), not blocking; with its day and hours (`from`,
`to`: the window, else the block's). `muse_book_check(id, by?)` ends a live card (`draft` / `proposed`) once a job came
after it — `cancelled` with `error = 'booked'` (`'sibling'` when the card that booked is of the same answer), the
appointment kept in `result.appointment` (written once). (a) `muse_claim`, inside its per-customer lock: round 12's card
rule (a booking card of that customer confirmed after this one), then the jobs rule — a job after the card → `cancelled` /
`booked`; a coming one made before it → `refused` / `has_job`; the confirm answers 409 with the words « Ce client a déjà été
réservé (jeu. 17 déc., 8 h – 12 h) après cette carte. » / « Marc a déjà un rendez-vous jeu. 17 déc., 8 h – 12 h. »
(`appointmentWords`, actions.ts). The LAST instant: the jobs insert trigger Part 31 already has (`jobs_via`) calls
`muse_book_guard(customer, via_ref)` — a Muse booking's own `book_job` re-checks `muse_book_seen` under the same lock right
before its job is written (refused `booked`: nothing made); every job of a customer written by a person takes that lock
(his file's and his number's: the app is never refused, only one at a time with a Muse booking of that customer); the
server's own writes (a restore) take none. (b) `withJobs(p)` (actions.ts) before every booking card the server draws: the
card's own read (`{action:'card'}`), `lastMoments` (a card ended this way never comes back: the « Merci » draft carries no
card), a reopened draft, the draft's answer, the panel's new card, `pick`, `revise`, the thread (not the owner's log); a
booking done (`bookedNow`) reads every other live booking card of that customer against the jobs (`muse_book_check(id,
by)`). (c) the booking card carries `appointment` {day, from, to, car, after, blocks} (both copies of cards.ts): the app
says « Marc a déjà un rendez-vous jeu. 17 déc., 8 h – 12 h. » above the buttons (`muse-booking-appt`), with NO « Réserver »
(nor « Réserver quand même ») and « Pour un deuxième rendez-vous de la même voiture, touche « Modifier ». » when it blocks;
another named car: « … (2012 Ford Focus). » and « Réserver » stays; a car picked on the card (`revise {vehicle_id}`) is read
again; an ended card's state line: « Ce client a déjà été réservé (…) après cette carte. »; the model reads the same as a
warning of the tool's answer. A waiting card re-reads also when its appointment changed (`useCard`). The same class
elsewhere (the hunt): « Remettre comme avant » of a cancel (`cancel` + `reopen`) never brings a job back when the customer
was booked again (red on the card, the step refuses `has_job`); a walk-in never makes a second job of the customer today
(two cards of one answer, an appointment today: refused `has_job`, re-checked by `muse_book_guard` at the last instant); a
job put in another customer's name (`job_change` + `customer_id`) when he already has a coming appointment of that car (or
none) is red and refused — `muse_coming_job(customer, car, except, today)`. The pilot's moments end `booked` the same way.
(79) two booking cards of ONE answer for one customer with the same car or none named are alternatives (« jeudi ou
vendredi »): both wait; once one books the other ends `cancelled` / `sibling` (« Ce client vient d’être réservé par l’autre
carte »); only two DIFFERENT named cars both book (round 12's « same answer » exemption is gone from `muse_claim` and
`bookedNow`). Tests: API `muse-cards` (verify12's V12-7b, V12-14, V12-10b copied as written plus their asserted outcome; the
hunt), `muse-pilot` « ERRATA 78 », DB `muse` (the jobs rule; the last instant with two real connections), unit
`cards-round13.test.tsx`, e2e step 18 of `muse.test.cjs` (verify12's W12b). (80) the maps: the map's controls (+ / −, the
credit) are no-go boxes for the labels (`placeLabel(…, { noGo })`); NOT fixed in round 13 (fixed in round 14, below): the hair across the phone's « Sur la
carte » (a full row where NOTHING is drawn — not the tiles nor the map's own background: a seam of the layer the map sits
in, at ×3; moving the tiles' pane to whole pixels, tiles one pixel larger and additive tiles were each measured and none
kept, fix13.md); on a small map (not
`full`) a stop's name never lies on a route line (`strict`: not shown, the strip under the map names it); two stops never
touch — their rings (spread shadows, the marker's scale counted: `drawnBox(b, shadow, scale, rings)`) stay ≥ 4 px apart
(`spreadStops`: half each, inside the map); a marker moved off its true place by more than 6 px (the start's badge, a stop)
gets a tether back to it in the route's colour (`.mv-tether`), so the route visibly starts at the drawn badge. (81) a
booking card promises the confirmation text only while it can book; « Rendez-vous réservé » after « Réserver »; « avec le
camion » / « avec la voiture » never break inside. (82) Réglages → Muse (`settings.muse` and its row) has its no-break
spaces; e2e step 16 reads the whole page. (83) an icon button's hover look only where there is a real hover (`@media
(hover: hover)`: a phone kept it after a tap) and none on a menu's button just closed (`quiet`, `data-quiet`); focus
rings stay the keyboard's (`:focus-visible`), a text field keeps its focus style; the page title's « ? » is glued to its
last word (`.page-help`), the title a size smaller under 360 px (e2e step 17).

Round 14 (ERRATA 84–89, after verify13 and the fifth shoot `muse/pictures/final5/`; before / after pictures
`muse/reports/fix14-proofs/compare.html`). (84 a) a live « Réserver » is never drawn for a card the server would refuse:
`withJobs` reloads the row whenever `muse_book_check` says a job came after the card (`seen.after`), whoever ended it —
two reads at the same instant: the first one's UPDATE ends the row, the second finds nothing to update and now answers
the row as the first left it (verify13's V13-10: 12 / 12 rounds answered `proposed`); and the app draws any booking card
still `proposed` / `draft` whose `appointment.after` is true as ended `booked` (`asSeen`, `src/shared/muse/cards/state.ts`,
in `useCard` and the red « 1 »). (84 b) one phone number, two customer files: `muse_book_seen` reads the jobs of every
file with the card's file's `phone_digits` (the last 10 digits, the app's normalization; a deleted file does not count);
on another file of the number « the same car » is its own row of the same make and model (and year, and VIN, when both
have one); `muse_claim` and `muse_book_guard` take the number's lock after the file's (`muse_number_lock(customer)`,
service role only; the order a person's job insert takes them), so a Muse booking of file A and the app's booking of file
B go one after the other (`muse_coming_job`, the walk-in / undo / other-customer rule, still reads the one file it is
given). (85, the lead's default) the booking screen opened by « Modifier » of a Muse card (`#/book?muse=`) says the
customer's coming appointment right above « Réserver » in the card's words (`book-coming`, amber when it is the same car
or none named, grey with the car's words for another car; `src/features/booking/coming.ts` reads the card's rule from the
phone's copy of the jobs); the app's own booking screen is unchanged. (86) a booking card has ONE booking button: the
moment still offered → « Réserver »; not offered → `offered_why` (`full`: no row of the planner for that moment; `far`:
every row of it far, « Garde-route »; `kind`: rows, not with the vehicle asked) said in one amber sentence « Ce moment
n’est plus offert : … » (`muse-booking-gone`) above « Réserver quand même » alone (owner / office: the server's `force`
choice), or « Réserver » alone (a conversation's card never forces). A half-day with no hours (`moment {day, block: 'pm'}`)
while « Plages d’arrivée » is on (`halfDay`): the planner's first window that STARTS in that block's hours, booked at the
window the card showed (`bookedMoment`: book_job refuses a block key in window mode); none → the block's own hours,
not offered, with why; blocks mode unchanged. (87) a card blocked by a coming appointment has no state words (`StateLine
words={null}`; the empty line takes no room, `.muse-card-state:empty`); a greyed card's heading says how it ended (`titleOf`: « Carte remplacée », « Client déjà réservé »,
« Réservation annulée », « Carte expirée », « Réservation refusée »). (88) the move map's tether is the route leaving the
badge: the line's width (`--tw`) and its colour as the route shows it over its casing (`--tp`, `color-mix`, solid), a round
cap centred on the route's own round start, its light casing stopping before the join; the hair across the phone's « Sur
la carte » is FIXED: it was the seam between two rows of tiles, each tile on its own composited layer (Leaflet's
`translate3d`); `flatTile` places each tile with a 2D `translate()` on `tileloadstart` (TomTom's and OpenStreetMap's
layers; the tile container and the map pane keep theirs) — measured with the flat-tile detector, 2 064 pixels → 0, light
and dark, every other map 0 (the sheet's top on a whole device pixel, the map's box, no blur: measured, no effect). (89)
Muse's answer text on screen gets the cards' typography (`screenWords`: a number never leaves its word; in French
`frSpaces` before « : ; ? ! » and inside « »), in `markdown.tsx` (every text but code; the team's log too) and on Muse's
lines of the conversation window (the flagged words, the error) and the appointment's sentence of a booking card (and of
the booking screen opened by « Modifier »: « (2017 Toyota Corolla) » never breaks after the year) — display only: the answer kept and the text sent stay as
written; the change requests' panel title is « Mes demandes ». Tests: API `muse-cards` (verify13's V13-8 and V13-10 as
written plus their asserted outcome; « ERRATA 86 »), DB `muse` (the duplicate file; its last instant with two real
connections), unit `cards-round14.test.tsx`, `booking/muse.test.tsx`, `shared/map/tether-round14.test.ts`,
`features/muse/round14-words.test.tsx`.

Round 15 (ERRATA 90–95, after verify14; before / after pictures `muse/reports/fix15-proofs/compare.html`). (90) the
booking screen opened by « Modifier » of a Muse card (`#/book?muse=<card>`, `heldBy` in
`src/features/conversation/bubbles.ts`) holds the « Texto entrant » window: `TextHost` keeps it mounted but hidden
(`.conv-win.is-held`: `visibility: hidden`, `inert`, `aria-hidden`; its words, its Muse strip, its scroll as they were),
draws its round head instead (a phone: at the top right, `.conv-heads.is-held`, clear of the screen's bottom bar; no peek
meanwhile) and shows it again when the route leaves that screen; a tap on the head opens it anyway (for that screen). And
the calendar's time grid (`PickGrid`) shows a time's words and its big map only to a mouse that moved since the screen
changed (`pointerMoved` in `src/shared/moment/hooks.ts`: the browser says « mouseover » when a page changes under a still
mouse; the first real `mousemove` points the time): the mouse left where « Modifier » was no longer opens the map over the
line. So nothing covers « Marc a déjà un rendez-vous … » nor « Réserver », from the conversation and from Muse's panel
(e2e step 19 of `muse.test.cjs`: `elementFromPoint` at the left, centre and right of both, before and after its picture,
and no map nor label open by itself; phone and computer, light and dark). (91)
`comingAppointment` (`src/features/booking/coming.ts`) reads every customer file with the card's file's number
(`phoneOwners`, the app's 10 digits) with `muse_book_seen`'s rule for « the same car » on another file. (92)
`muse_coming_job` (walk-in, « Remettre comme avant », a job put in another customer's name) reads every file with the
customer's `phone_digits`, the same rule for the car; `muse_book_guard`'s walk-in branch takes the number's lock after
the file's (`muse_number_lock`, `muse_claim`'s order). (93) a booking card not offered with no `force` choice (the
mechanic, a conversation's card) shows the amber sentence and « Modifier · Annuler » only — no « Réserver » that can only
be refused, no promise of a text, no state words; a half-day in window mode resolves to a window that answers it
(`inHalfDay` in `tools/act/booking.ts`: it starts in the block's hours, at least half of it lies in them, and the
planner's arrival in it is before the block's end; none → the block's own hours, not offered, `full`). (94)
`screenWords` keeps « rendez-vous » whole (a word joiner after its hyphen; display only); the panel title is 17 px under
360 px (« Mes demandes » on one line at 320 px). (95) the grey other-car line in the booking bar has the Banner's inner
padding (`.book-bar .book-coming-other`); a booking card that cannot book from the card (blocked by a coming
appointment, or not offered without `force`) is not counted in the red « 1 » (`waitingCards`). The tether's small white
notch (88 a) stays as declared. Tests: e2e `muse.test.cjs` step 19, API `muse-cards` (verify14's V14-6 as written plus its
asserted outcome; « ERRATA 92 », « ERRATA 93 »), DB `muse` (« ERRATA 92 »: the rule, and its last instant with two real
connections), unit `TextHost.test.tsx`, `bubbles.test.ts`, `booking/muse.test.tsx`, `cards-round14.test.tsx`,
`session.test.ts`, `round15-words.test.tsx`, `shared/moment/pickers.test.tsx` (ERRATA 90).

Round 16 (ERRATA 96–99, after verify15 and the seventh shoot `muse/pictures/final7/`; before / after pictures
`muse/reports/fix16-proofs/compare.html`). (96) the last double-booking path: « Remettre comme avant » (`job_step`
reopen) and a job put in another customer's name (`job_customer`) are UPDATEs; `muse_job_guard(job, customer, car)` gives
them the walk-in's last instant — the appointment's block, then the customer's file, then his number (`book_job`'s order;
`muse_claim`'s « file, then number »), and a Muse change (a `cancel` card putting the job back, a `job_change` card)
checked once more under them with `muse_coming_job` → `has_job` (the step says it with the appointment's words). A
person's own reopen / change of customer takes the same locks and is never refused (a Muse booking card of that number
waits for it, then sees it). `jobs_via` fires on `insert or update of status, customer_id` (a job made live again, or
moved to another customer); `job_customer` (Part 31 writes it again, as it was plus one line) asks the guard BEFORE it
takes the appointment's row: a booking of that number that re-plans the rest of the day may wait on that row while it
holds the number's lock — taking the locks first never lets the two wait on each other. The reopen keeps its check at
the write (job_step already holds the row and the block; a cancelled job is in no plan). (97) a card ended by « Modifier »
(the booking screen asks `proposal`: `cancelled` / `continued`) says why on every read (`ended: 'continued'`); the app
reads `cancelled` + `continued` as the phase « continued » (greyed, « Réservation continuée dans l'app », « Continué dans
l'app », no button, no promise of a text, not in the red « 1 »), « Modifier » of a booking card hands the card back
ended to whoever keeps it (Muse's thread, the conversation's strip: `ReplyStrip` keeps a card's newest state). (98) a
phone's held heads (`.conv-heads.is-held`) wait IN the top bar, left of ✨, at the bar's 44 px; the bar makes their room
(`.app:has(.conv-heads.is-held) .topbar-muse { margin-left }`): never on the « Revenir à Muse » banner, its ✕, the
title or the subtitle; Muse's sheet over the screen keeps its own place for them (`html.muse-sheet`). (99) (a) the
owner's booking card whose moment is no longer offered keeps « Réserver quand même · Modifier · Annuler » on one row
from 360 px (`Actions fit`, `.muse-card-actions.is-fit`: the long label wraps inside its button, balanced); (b)
`CustomerPicker`'s `car` (the booking screen passes its car): the chosen customer's line names that car alone; (c) under
360 px the « Ta conversation avec Muse t'attend. » banner flows as one sentence with « Revenir à Muse » at its end and ✕
at the top right (two lines at most); (d) the « Réserver » bar takes the app bars' reading glass (`glass-read`) and, on
a phone, its glass goes on under the tab bar (no gap where the page's words showed cut in half). Tests: API `muse-cards`
(verify15's V15-4 and V15-6 as written plus their asserted outcome — the order of the writes read from the history's
sequence —, job_customer measured the same way, « ERRATA 97 »), DB `muse` (« ERRATA 96, the last instant »: four races
with two real connections, and a reopen / change with nothing else coming), unit `cards-round16.test.tsx`,
`ReplyStrip-round16.test.tsx`, `CustomerPicker-round16.test.tsx`, `bubbles.test.ts` (98).

Round 17 (ERRATA 100–104, after verify16 and the eighth shoot `muse/pictures/final8/`; before / after pictures
`muse/reports/fix17-proofs/compare.html`). (100) ONE order of the locks for every path that touches an appointment: the
switch between blocks and windows (shared, as every planner), the appointment's block (and the blocks after it that its
re-plan takes, morning → evening), the customer's file, his number, THEN the row. `book_job`, `web_book`, `move_job`
(`lock_two`), `set_stop_order`, `day_order_core`, `set_job_duration`, `lock_windows_core`, `job_customer` and the guards
(`muse_book_guard`, `muse_job_guard`; `muse_claim` takes the file then the number, in its own transaction) already went
that way; `job_step`'s « Annuler », « Client absent » and « Remettre à l'agenda » took the row first and the block after,
so a booking, a move or a change of customer of that block that re-plans the row and the step waited on each other until
PostgreSQL stopped the step (500 `40P01`, verify16 V16-6 and V16-8). They now ask `job_locks(job, what)` before the row
(a `do` patch of job_step's live text; the block read again under its lock: moved meanwhile → `changed`, the words of
`set_job_duration` / `move_job`); `job_customer` asks it before its guard; `job_items_machine` takes the block before it
writes the appointment's row (tire work on the car). « Remettre à l'agenda » keeps its file and number at the write
(`muse_job_guard`): its row is a cancelled job's, in no plan, which nobody holding a file or a number waits on (V15-6
holds that row while the app books the number). What cannot take the order: an UPDATE statement of a position (an
appointment's address, a customer's) locks its row before its trigger re-plans — Muse's `fields` and `customer` steps
are written again ONCE on 40P01 (`againOnDeadlock`, `tools/act/common.ts`, their basis read again); the app's sender
already treats 40P01 as « réessaie ». (101) Muse's « customer » card that gives a file the number of another file, both
with a coming appointment, says « Ce numéro aura alors deux rendez-vous : … et … » (amber, beside « Déjà au dossier »);
a `job_change` of the car to the car of another coming appointment of that customer says « Cette auto aura alors deux
rendez-vous : … et … » (`fileComing`, `jobComing`, `twoWords` in `actions.ts`); both still confirm. (102) every card
carries `made_at`; a booking card that no longer waits (ended, or « Fait ») draws its map as the day was then
(`CardMap asOf` → `PreviewAsk.asOf` → `deviceDay.dayOf(day, exclude, asOf)`: the appointments made after it are left
out), never « 1 Marc · 2 Nouveau rendez-vous ». (103) `{action:'proposal'}` also answers the booking's `moment` as
« Réserver » books it (`bookedMoment`: in window mode a half-day is the window the card shows; a kind's `screen` hook);
the booking screen fills with it, so « Modifier » of a « jeudi matin » card opens with its window chosen. (104) (a) the
« Les meilleurs moments » tiles glue « 12 h » to its number (`glueHours`, `src/lib/text.ts`); (b) the long button of the
owner's not-offered card has 12 px of padding: one line on the computer's card, two balanced lines at 390; (c) the
booking screen opened from Muse (`book-from-muse`) hides its subtitle under 360 px and lets the client card wrap
(« Changer » under the name, no « … »). Tests: API `muse-cards` (verify16's V16-6, V16-8 and V16-7 as written plus their
asserted outcome, « Déplacer » vs « Annuler », Muse's address vs a booking, the control of 101, « ERRATA 103 »), DB `muse`
(« ERRATA 100 »), unit `deviceDay.test.ts`, `cards-round17.test.tsx`, `muse-round17.test.tsx`, `text.test.ts`,
`pickers.test.tsx` (104 a).

Round 18 (ERRATA 105–106, after verify17; no pictures: nothing on screen changes). (105) A deadlock never reaches a
person nor Muse. Round 17's one order of the locks cannot cover the writes that lock an appointment's row BEFORE their
trigger asks its block — an UPDATE of a position (the app's « Modifier » of an address, Muse's address card, a
customer's new address: `jobs_replan_on_position`, `customers_replan_on_position`) and a work line for the tire machine
(its foreign key holds the job's row, then `job_items_machine` asks the block) — so PostgreSQL may still stop one side of
a cycle (40P01). Three layers make that harmless (Part 31's migration, after round 17's locks): (1) the person's job
writes and the online booking — `book_job`, `job_step`, `move_job` (both versions), `job_customer`, `set_job_duration`,
`set_stop_order`, `day_order_save`, `lock_windows`, `web_book` — run their own text as a block inside a retry: stopped
(40P01, or 40001), the try is undone (its writes, its locks, its op claim) and run again, at most twice, after 20–100 ms;
the third time the error as before; (2) the three row-first triggers carry `garage.patient = on` and `lock_block` then
asks the block patiently: `pg_try_advisory_xact_lock` every 5 ms (never in line), and once someone waits on their transaction
(`pg_locks`) the usual wait 30 ms later — PostgreSQL looks for a deadlock once per wait, 1 s after it starts, and stops
the one that looks, so the other side (a write of 1, which retries by itself) is the one stopped and the PATCH, which the
server cannot try again, goes through; still taken after 5 s with nobody waiting: the usual wait; stopped all the same: asked again at
once (`garage.patient = now`), twice at most; (3) the callers send a stopped write again, twice at most: Muse's
`runSteps` for EVERY step (`muse/again.ts` `againWhenStopped`, 50–200 ms; round 17's `againOnDeadlock` of two steps is
gone) and the app's `ask` (`src/data/client.ts`: every request — the outbox's writes and the direct calls —, 100–300 ms),
then the usual « réessaie ». A write stopped and done again happens once: the retries are inside one transaction (a
sub-block undone first) or carry their op (`op_begin`), their row id (an insert « add if not there yet ») or their basis
(`updated_at`). `walk_in` takes no block (a new row, then the file and the number, in the one order): not wrapped.
Previews (`move_preview`, `day_order_preview`), the owner's switches and the server's own re-plans (crons) are not
wrapped either: not a person's job write; the app's `ask` covers what the app sends. (106) `ops/live/PARTIE31.md` says
that the migration, Muse off, also changes the locks of `job_step`, `job_customer` and `job_items_machine` and retries the
writes above (a fix), with a read-only live check (2 c). Tests: API `muse-cards` (verify17's V17-4, V17-5, V17-6, V17-8
as written plus their asserted outcome), browser `muse` step 20 (« Annuler » in the app vs another person's address of
the same appointment at the same instant ×10: no error shown, no answer 500), DB `muse` (« ERRATA 105 »: the thirteen
functions, their rights, `lock_block`, applied again the same; « ERRATA 106 »: the runbook's check on this copy), unit
`client.test.ts`, `again-round18.test.ts`, ops `fichiers` (PARTIE31.md).

Round 18, lead's follow-up (ERRATA 107, after verify18): Muse's day-order and « moves » cards ask `day_order_preview`
again when it gave up on a stop's row another write held (55P03, its 500 ms `lock_timeout`), as the app's « Réorganiser »
does (`isLockBusy`): `orderPreview` in `tools/act/move.ts` goes through `againWhenStopped` with the rule
`stoppedByDb || lockBusy` (`again.ts`); a write step is still resent only for 40P01 / 40001. Tests: API
`muse-order-busy` (verify18's V18-6 with its helpers unchanged: 7 × 500 in 140 rounds before, 0 after), unit
`src/features/muse/again-busy.test.ts`.

## Server reference (read the migrations for the exact rules)

RPCs (`callRpc` through `api.ts`): `book_job(p_job, p_items)` · `walk_in(p_job, p_items)` · `move_job(p_job, p_day, p_block, p_truck)` ·
`set_job_duration` · `job_step(p_job, p_action: leave|arrive|waiver|finish|cancel|no_show|reopen|back, p_data)` (finish:
`{ pay_later?, reason? }`, cancel/no_show: `{ reason }`, waiver: `{ signer, version, attachment_id }`) · `extra_answer(p_item, p_accept, p_via)` ·
`invoice_for_job(p_job, p_refresh)` (draft from the work) · `invoice_finish(p_invoice)` (number) · `payment_add` · `payment_remove` ·
`invoice_void(p_invoice, p_reason)` · `apply_hours(p_truck, p_mode: day|weeks|always, p_week {dow: [[start,end]]}, p_from, p_weeks)` ·
`set_truck_start(p_truck, p_start {label, address, lat, lng} | null)` · `set_role_rights(p_role, p_right, p_on)` · `member_update(p_staff, p_patch)` · `shift_start()` · `shift_end()` · `report_position(…)`.
Read-only: `suggest_blocks(p_lat, p_lng, p_duration, p_from, p_days, p_exclude, p_limit)` → `[{ day, block, drive_min, near, truck, left }]` ·
`blocks_overview(p_from, p_to)` · `team_map(p_day)` → `{ home, trucks, jobs, people, trips }` · `day_path(p_staff, p_day)` ·
`dashboard(p_month)` · `treasury_report(p_from, p_to)` · `my_access()` · `access_of(p_staff)`.
« Vraies routes » (Part 27): `roads_switch(p_op, p_on)` (owner; the only way to flip `booking.roads_on`; refused
`roads_cold` while a coming usual-hours trip has no time; off sets every `jobs.eta_measured` back to null) → `{ ok, on,
planned, kept: [{ day, block }], late: [job ids], unchanged? }` · the column `jobs.eta_measured` (boolean, the planner's
only: null off or with no arrival, false while a trip before that stop counts the « Trajet inconnu »; a window is never cut
from a false one — `book_job` / `move_job` leave the appointment « flexible » — and it is never judged late) ·
`move_preview(p_truck, p_day, p_block, p_jobs, p_as_told default false)` → `{ order, eta: { id: minute },
refused, refused_why: { id: code }, day_min, day_km (null while a trip is not measured, always null off), unmeasured }` ·
« Déplacer à l'heure choisie » (Part 27, fragment `ops/generateurs/vraies-routes/exact.sql`): `move_job(p_op, p_job, p_day,
p_block, p_truck, p_win_start, p_win_flex, p_exact)` with `p_exact = { at, late_ok: [job ids] }` (no default: the 5 and
7 argument forms are unchanged; window mode: the job arrives at `at` on its truck (`p_truck`, else its own), window =
`win_for(at)`, `jobs.arrive_at = at`, the other stops of that truck's day keep their order and times; blocks mode: the
block of that minute, `exact: false`) → move_job's answer + `exact, at, stops, over_hours, earliest, earliest_keep`;
refusals `arrive_late` (details `{ earliest, earliest_keep }`, both at or after the minute), `late_changed`, `pick_truck` ·
`move_preview(p_job, p_day, p_truck, p_at)` → the same answer, nothing written (never `late_changed`: it says the late
stops) · the column `jobs.arrive_at` (0..1439 or null, the server's only): every later plan holds that stop at its
minute (placed late and said late — activity `window_late` `why: 'pin'` — rather than moved), the others are planned as
always; cleared by a move without `p_exact` (« Laisser l'app choisir », the old app), an « Ordre des arrêts » that lists
it, the windows switched off ·
`stop_order_preview(p_truck, p_day, p_block, p_jobs)` → `[{ id, eta, late, measured (null off) }]` (both run `move_job` /
`set_stop_order` and undo them: the action's own rights, nothing written; call them with POST; since Part 28 the app no
longer calls `stop_order_preview` nor `set_stop_order`: they stay for older phones).
« Réorganiser la journée » (Part 28, `20261122000100_reorganiser.sql`): `day_order_preview(p_day, p_lists, p_moved default
'{}', p_was default null, p_auto default false)` (nothing written; `p_lists` null only with `p_auto`: the planner's lists)
and `day_order_save(p_op, p_day, p_lists, p_moved, p_was, p_auto, p_accept)` → `{ ok, day, basis_ok, mode, roads, rewin,
auto, lists: [{ truck, block, jobs }], stops: [{ id, truck_id, truck_before, block, order, order_before, eta, eta_before,
measured, win, new_win, win_back, flex_fixed, flex_later, late_min, early_min, pin, pin_lost, pin_moved, pin_new, pin_was,
over }], trucks: [{ id, block, hours_end, finish, over_min, drive_min, unmeasured }], accept: { windows, flex, late, early,
pins, over, at }, due_after }` (Part 29, `20261122000200_garder_ordre.sql`: `pin_new` = a stop dragged, pinned at the hour
of its new place; `pin_was` = its minute before, for a stop whose minute this save points, else null; `pin` = the minute
after the save; `accept.at` = { id: minute }, sent back raw: the save refuses `outcome_changed` unless each is the one shown
or at most 5 minutes later; a « new window » equal to the window it has is no longer sent; activity `day_ordered` gains
`pinned`) (the save adds `saved: true` and `rows: { jobs }`; a basis that changed: preview `basis_ok: false` with `gone`,
`new`, `changed`, `by`; save `day_changed`); `p_was` = `{ job id: [truck_id, block, stop_order, win_start, win_end,
arrive_at, status] }` of every booked / en route / on site job of the day on the listed trucks · `tell_list(p_day)` (owner /
« Réserver ») → `[{ id, number, customer_id, state: new|changed|drift, kind: booking|window|moved|null, told, now: { day,
start, end, rewin }, phone_ok, sms_ok, kind_on }]` · `tell_mark(p_op, p_marks: [{ id, how: call|hand, kind, day, start, end }])`
→ `{ ok, marked, changed, busy, rows: { jobs } }` · the columns `jobs.told_day`, `told_start`, `told_end`, `told_at`,
`told_how` (sms|maybe|call|hand|install), `told_by`, `hand_at` (the server's only; cleared when the customer or his phone
changes). Service role only: `day_order_core`, `tell_now`, `tell_state`, `tell_take`, `tell_done`, `tell_release`,
`told_install`, `day_rewin_on`, `told_hours`; Part 29's `plan_breaks(p_plan, p_xid)` → the vehicles whose stored day that
plan breaks (window mode), read by `plan_route` (which then answers, switch off too, `frozen: [vehicle ids]` and `kept: []`
for such a tight day: those vehicles keep their order), `replan_block_safe` (`{ skipped, kept, why: 'late' }`) and
`roads_replan`. With the switch on, the
suggestion rows (`suggest_blocks`, `suggest_windows`, the web ones) also carry `unmeasured`, `add_km` null when a trip is
not measured, `day_km`, `rank` and `route` (exact in window mode only; null by blocks); `far` is said only from measured
trips (`hop_known`; the day without its unmeasured legs), never by a guess; a row with `unmeasured` > 0 comes after every
measured one (never ordered by its guessed minutes) and the app never marks it best; off, the same keys and order as
before. `drive_wanted`, `drive_store`, `drive_spend_add`, `roads_state`, `drive_prune`, `web_unmeasured`, `eta_walk`,
`route_mark`, `eta_known` are the server key's only (the function `drive`, `book`, the planner).
Settings keys of « Vraies routes » (`settings.booking`; `src/data/types.ts`, the panel's `model.ts`): `roads_on` (false;
only `roads_switch` flips it: trigger `settings_roads_guard`), `roads_rush` (true: the morning and evening rush times),
`roads_rush_min` (15: a rush time is asked only for a trip of at least this; owner only), `roads_keep_days` (120: a time
older is asked again; owner only), `roads_month_tx` (10 000: TomTom Matrix transactions a month; 0 = never TomTom; owner
only), `roads_web_tx` (1 000: the online booking page's share of it; owner only), `near_min` (10: « proche » in minutes of
measured driving while on). `roads_rush_min` and `roads_keep_days` are not on a screen (the server's defaults); the guard
keeps all four « owner only » numbers for anybody else's save.
Server functions (`callFn` / helpers in api.ts): `notify { kind: booking|window|moved|arrived|extras|invoice|payment_reminder, job_id, resend? }` →
`{ status: sent|off|no_phone|error|already, message, link, phone }` (texts go through GoHighLevel; when it is not connected the
answer gives the message and the link so the person can send it from their own phone; Part 28: booking / window / moved go
under the lease `tell:<job>` and write what the client was told; `already` when nothing new is owed (`why: 'told'`) or
another send holds him (`why: 'busy'`); a client never told anything asked moved / window gets the booking text
(`sent_kind: 'booking'`); their `off` / `error` answers carry `told: { day, start, end }`, `kind`, `job_id`, and `maybe: true` when the text may
have gone) · `notify { action: 'day', day, base, op, only: [job ids ≤ 100], again?: [job ids] }` (owner / « Réserver »; Part
28) → `{ ok, status: 'done', day, sent, maybe, already, busy, gone, quiet: [{ id, phone, why }], no_phone, failed: [{ id,
error, phone, told, kind }], by_hand: [{ id, phone, message, link, told, kind }], left }` (call again with `left` and a NEW
op; `left` also holds a customer whose row another action held for the whole call — `busy` is only another send holding
his lease) · `enroute { action: start|refresh|end, job_id, pos?, notify? }` ·
`vin { vin }` · `team { action: list|invite|reset-link|invite-cancel|remove|secrets|secrets-set|sms-test|leave|forgot|invite-info|invite-accept }` ·
`drive { action: warm, point: { lat, lng }, from?, days?: 1…14, only?: 'point' }` (any member; without `point`: owner / office)
· `drive { action: sweep }` (owner / office, or the nightly job's GitHub ticket) → `{ ok, ready, left, left0, stored,
planned, kept, late, no_road, tomtom: ok|no_key|refused|busy|over_budget|unused, osrm: ok|down|unused, spent: { month, tx,
cap }, more }` (call again while `more`; the nightly ticket's sweep also `pruned` and `late_jobs: [{ id, number, day,
block }]`; a person past 30 calls an hour that ask TomTom for an address gets that address measured by OSRM and
`tomtom: over_budget`) · `drive { action: status }` → `{ ok, key, on, left, left0, month, rows: { tomtom, osrm, none } }`
(120 an hour a person, then `busy` 429) · `enroute refresh` (a trip under way only: an ended one → `not_en_route` 409,
another member's → 403, more than one every 4 minutes or 8 a trip → `busy` 429; never a text; « Je pars » start / return
ask a road 30 times an hour a person, then go without a time) ·
`book { action: info|slots|book }` (public, no token: « Réserver en ligne », client.html#reserver, Part 23; calls the service-role-only
`web_services`, `web_suggest`, `web_book`; on/off = `settings.booking.web.on`, Réglages → Réservations; brakes through `rate_hit`, Part 24: `busy` = 429, try again in a few minutes; « Vraies routes » on, `slots` refuses `web_off` before measuring anything, then measures the address and answers `unmeasured: true` when it offers nothing because moments were left out as not measured) · `client { action: view|sign|answer|pay|check, token }` (public page: `sign { signer, png, confirm }` = the estimate signed with the
finger, which also signs the authorization of work, `waiver_via = 'online'`) · `public_track(p_token)` (RPC open to the public: tracking page).
« arrived » (sent by « Je suis arrivé ») makes the invoice draft and texts it with « Payer » (prepayment on the job; a card payment
that arrives after the invoice was finished goes on it).

## Demo mode (try and photograph your screens without the server)

`npx vite --port <your port> --strictPort` then open `http://localhost:<port>/?demo#/your/screen`
(`?demo` owner Hassan, `?demo=mechanic` Saleh, `?demo=adam`, `?demo=office`, `?demo=treasurer`). The language follows
the browser (the shot tool is French by default, `LOCALE=en-CA` for English). The whole data layer runs against a pretend
server (`src/dev/fake-server.ts`, data in `src/dev/demo-data.ts`, operations in `src/dev/demo-rpc.ts`). If your screens
need more demo rows or a pretend operation, add `src/dev/demo-extra/<section>.ts` (see its README); do not edit the
other dev files. Screenshots: `node tests/tools/shot.cjs "<url>" <out.png> phone|desktop light|dark [full]` (prints
page errors). Save them under the scratchpad folder you are given. Look at them: a screen is done when it looks right
on a phone and a computer, light and dark, in French.
« Vraies routes » in the demo (`src/dev/demo-extra/roads.ts`: a pretend `drive` and `roads_switch`, made-up times from
the distance, never a request out): `?demo&routes=1` opens it with the switch on and every trip measured;
`&tomtom=nokey|refuse|busy|over|down|missing` shows each failure of the panel. The demo NEVER uses a TomTom key, whatever
the shell or a `.env` gives (`tomtomKeyFor` in `lib/config.ts`): it would spend the garage's transactions on pretend data.

## Where the app lives

**https://mecanique-mobile-his.vercel.app/** — Vercel (team NextLine, project « mecanique-mobile-his »). GitHub builds
and tests every change of `main`, then pushes the built app to the branch `vercel` (with `ops/vercel/vercel.json`:
headers, nothing built on Vercel); Vercel publishes that branch. The same build also goes to `gh-pages`, the old address
https://hostnextline.github.io/garage2.0/, kept for links already sent: it shows `MovedBanner` (`movedTo()` in
`lib/config.ts`). Links made by the server always point to `HOME_URL` (`DEFAULT_BASES` in
`supabase/functions/_shared/links.ts`; a test checks both are the same). The build takes TomTom's BROWSER key from the
GitHub repository variable `TOMTOM_KEY` (`deploy.yml` → `VITE_TOMTOM_KEY`); restricted on TomTom's site to both
addresses above; empty = the free OpenStreetMap services. The SERVER key is a secret of the functions (`TOMTOM_KEY`),
never in the build.

## Updates of the app

A new version downloads quietly and is used the next time the app opens: nothing shows at the top of the screen.
« Vérifier les mises à jour » (Réglages → Mise à jour de l'app, and Mon compte) installs it at once. The build writes
`version.json` (version, when it was made, notes); a commit with `[important]` in its message makes every phone with an
older version show a notification once (`src/shared/app/pwa.ts`).

## Checks before you say a section is done

1. `npx tsc --noEmit -p . 2>&1 | grep -E "src/((features|shared|domain)/<yours>|i18n/(fr|en)/<yours>|dev/demo-extra/<yours>)"` → nothing
   (other sections are being written at the same time: ignore their errors).
2. Unit tests for your pure logic, next to it: `src/domain/<concept>/*.test.ts` (or `src/features/<section>/*.test.ts`
   for a section's own) (vitest, jsdom) → `npx vitest run src/domain/<concept> src/features/<section>`.
3. Screens in demo mode: phone and desktop, French and English, light and dark, no page errors; the main flows tried
   by clicking (your own Playwright script in your scratchpad: `require('playwright')` works from any folder).
   The map tiles (openstreetmap.org) and other outside sites can't be reached from this machine: that is expected
   (the demo has no TomTom key: OpenStreetMap's tiles, OSRM and Photon, as without the key).
4. Every string in both dictionaries; no hard-coded French in components (except customer data).
5. `npx vitest run src/architecture.test.ts` → green: no import of yours breaks the layers (« Folders »).
