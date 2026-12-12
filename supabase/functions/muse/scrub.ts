// What reaches Meta (contract §7.0, §12): every string of every tool result (`model` part, walked deep, `activity.data`
// included) and every conversation body is scrubbed here first. A customer's or a team member's number, e-mail, street
// address, postal code, position, link and secret token NEVER leave; « 5W-30 », « P0420 », a 17-character VIN, years,
// prices, names, cities, the 3-character postal area and the ids the model needs to call a tool stay.
// Corpus: tests/fixtures/scrub-qc.json (real texts the app sends, Québec forms, the street forms customers type), read by
// src/features/muse/muse-server.test.ts. The streets of our own files come from the server (streets.ts → setKnownStreets).
// Owner: E1. One import, plain data (the closed lists of the cars' numbers, ERRATA 29): the app's unit tests read this file.
// @ts-ignore TS5097: Deno needs the « .ts » ending, the app's type check does not take it
import { MODEL_NUMBERS, MAKE_MODELS, BRAND_LINES } from './data/car-models.ts';
// @ts-ignore TS5097: the same (ERRATA 39: the 50 000 most frequent French and English words, hermitdave/FrequencyWords 2018,
// CC BY-SA 4.0, built by ops/generateurs/vocabulaire/build.mjs)
import { VOCABULARY_FR, VOCABULARY_EN } from './data/vocabulary.ts';

/** keys dropped at ANY depth of a `model` part whatever their value (§7.0 second guard; no result uses these names for
    anything else): a stock item's unit of measure must be sent under another name (`measure`) */
export const DENY_KEYS: ReadonlySet<string> = new Set([
  'address', 'unit', 'postal_code', 'lat', 'lng', 'web_contact', 'phone', 'phone_digits', 'email', 'to_addr', 'route',
  'dest_lat', 'dest_lng', 'home', 'return_phone',
  // stricter than §7.0 (decision): a quote's contact number, a trip's secret and its place's words, a card payment's
  // session, GoHighLevel's message id, the pictures of a receipt, a signature or an answer
  'contact_phone', 'token_hash', 'dest_label', 'stripe_session', 'provider_ref', 'receipt_id', 'waiver_attachment',
  'estimate_attachment', 'answer_attachment'
]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* ———————————— street addresses (§12): ONE reader, for the scrub and for the card's address box (words.ts) ————————————
   Read in any case, accents or not, in three street layers, then the scrub's fourth and last layer, the number backstop
   (ERRATA 18, 21, 26–30, 34, 37–41: a number's fate, `backstopReasons`; and net 2, the street mentions, `mentionsIn`: not the card's box) (review-server F1, build-verify: « 4500 papineau », « 4500 de
   lorimier », « au 5555 du Parc », « 10 Place Ville Marie » went to Meta; verify2: « 2875 beaubien », « 8770 LANGELIER »,
   « 3456 ch du coteau-rouge », a number and its street on two lines):
   1. the streets of OUR OWN files (the customers' and the jobs' addresses, the trucks' starts: `streets.ts` loads them on
      the server, `setKnownStreets`): « <civic number> [type] [de / du / de la / des / d'] <a street on file> [English
      type] [direction] », whatever stands before it (« Marc 4500 Papineau », « 4500 PAPINEAU AVE »);
   2. the generic forms: a civic number (1–5 digits, « 4500A », « 4500-A », « 3-1401 », « #3-1401 ») then a street type
      (« 12 av. du parc », « 55 elm st », « 15 Oak Drive », « 144 58e Avenue »), or « de / du / de la / des / d' » and a
      name (« 4500 de lorimier »), or « Saint- » (« 1234 st-denis »), or a name and a direction (« 1234 sherbrooke est »),
      or after « adresse / au / chez (nous) / c'est le / at / habite / my place is / come to… » (« adresse: 4500 papineau »),
      or capitalised words (« 4500 Papineau », « 8770 LANGELIER »);
   3. the streets of the REGION (errata 13: Montréal, Laval, Longueuil, the Rive-Sud and the Rive-Nord, Vaudreuil,
      Saint-Jean), a list read once from OpenStreetMap (data/region-streets.ts, `setRegionStreets`, loaded by region.ts):
      « <civic number> [type] [de / du / de la / des / d'] <the longest listed name> [direction] », in any case, across one
      line break, the name matched WHOLE whatever its first word (« notre dame », « le corbusier », « grand boulevard »:
      ERRATA 18, A1); a SINGLE word that is also a make, a model, a brand, a unit, a month, a day, a number word or a shop
      word (`DENY`) counts only with its type or a lead — a make when the number cannot be a car's year nor a count
      (« 5900 Cadillac »), a town with 3 digits (`bareRefused`); 1- and 2-digit civic numbers too (A4), but in a list of
      counts (« 2 Tremblay et 1 Gagnon »: `countList`); after « rdv / job / camion / 10h » too (A3), never after a document's,
      a part's or a highway's number, a car's year or model number, a time's minutes.
   A number and its street on two lines are read as one (« 3200⏎rue Hochelaga »: one line break, for the layers that have
   a type, a « de », a street on file or of the region). The unit right after a street goes with it in the scrub
   (« #204 », « app 3 », « bureau 2300 », « suite 1100 », « local 4 », « unité 5 », « porte 2 »: `withUnits`).
   Never an address (the « keep: » cases of tests/fixtures/scrub-qc.json): a year before a car (« 2012 Honda Civic »), a
   model's number (« Ram 1500 Laramie », « F-150 »), a time (« 3 h 30 de route »), an amount (« 40 $ », « 150 de
   pièces »), a mileage (« 120 000 km »), a count (« 4 pneus », « 1 place libre »), a date (« le 15 de chaque mois », « au
   25 décembre »), a document's number (« facture 1234 Julie », « Soumission 2231 Bouchard », « Réf. 7781 Gagnon »), a
   highway's (« la 440 Laval », « Sortie 41 de l'autoroute 20 »). The text is read FOLDED, one character for one, so a span
   found in the folded text is the same span in the text. */

const set = (s: string): ReadonlySet<string> => new Set(s.split(/\s+/).filter(Boolean));
/** street types, French order (the type first: « rue Fleury ») */
const FR_TYPE = set('rue boulevard boul blvd bd avenue av ave chemin ch rang montee mtee croissant crois terrasse place pl allee cote carre promenade route rte autoroute impasse square sentier ruelle esplanade');
/** a short type that is also a word (« 400 ch » is horsepower, « pl » is « plus »): with its period, or followed by « de /
    du / des / de la / d' » and a name of 4 letters or more, or a capitalised name, or a street on file or of the region
    (« 3456 ch du coteau-rouge », « 10 pl Ville-Marie »: `shortTyped`, fix3 A1) */
const NEEDS_DOT = set('ch pl crois');
/** English order (the type last: « Elm St ») */
const EN_TYPE = set('street st road rd avenue ave boulevard blvd drive dr lane ln court ct way crescent cres place pl terrace circle parkway pkwy highway hwy');
/** English types that are words too (« my 2 kids drive »): only after names that start with a capital (« 15 Oak Drive ») */
const EN_LOOSE = set('drive dr lane ln court ct way crescent cres place pl terrace circle');
/** a number may be the name after these (« route 132 ») */
const NUMBERED = set('route rte autoroute rang highway hwy');
/** words whose period is theirs (« boul. », « St. », « O. ») */
const ABBR = set('boul blvd bd av ave ch crois pl rte mtee st ste rd dr ln ct cres pkwy hwy o e n s w');
const DIRECTION = set('est ouest nord sud east west north south');
const DIR_LETTER = set('o e n s w');
const ARTICLE = set('le la les');
/** words that end a street's name (« 55 rue des Érables jeudi matin » keeps « jeudi matin ») and never begin one */
const STOP = set(
  'et a au aux pour par sur sous dans avec sans chez svp stp merci bonjour salut allo oui non ok okay pis puis donc alors ' +
  'demain aujourd hui hier lundi mardi mercredi jeudi vendredi samedi dimanche matin soir midi minuit ' +
  'je j tu on nous vous il elle ils elles me m te se y en ne pas tres bien deja encore aussi sinon ou mais si quand car ' +
  'vers entre avant apres depuis pendant jusqu c ca ce cet cette ces mon ma mes ton ta tes son sa ses notre nos votre vos ' +
  'leur leurs un une le la les qui que quoi dont ici sonner sonnez sonne appelez appelle appeler texte textez laisser laissez ' +
  'laisse coin pres proche ' +
  'the an and or but for at to from of in on by with without near please thanks thank hi hello yes no then so if when is ' +
  'are was be i you he she we they it my your his her our their this that these those here there call text leave drop ' +
  'corner monday tuesday wednesday thursday friday saturday sunday tomorrow today tonight yesterday until till ' +
  'even ever still also both each every all any some such very much many few');
/** what follows a count, a measure or a date: never a street's name (any case), and it ends one */
const NOT_STREET = set(
  'janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre janv fevr avr juil juill sept oct nov dec ' +
  'january february march april may june july august september october november december jan feb mar apr jun jul aug sep ' +
  'km kms kilometres kilometers kmh mph miles mile h hr hrs heure heures hour hours min mins minute minutes seconde secondes ' +
  'seconds sec jour jours day days semaine semaines week weeks mois month months an ans annee annees year years fois times ' +
  'litre litres liter liters l volt volts amp amps amperes ah watts dollars dollar bucks piasses piastres cents sous percent tr ' +
  'pourcent places place personnes gens people clients client pneus pneu tires tire roues wheels pieds feet pouces inches ' +
  'lb lbs livres kg psi ch hp cv am pm noon degres degrees etage etages floor floors chambres chambre rooms room portes ' +
  'doors coins tiers quart quarts endroits locations spots stops shops stores garages amis autos voitures chars camions ' +
  'trucks cars kids enfants guys gars jobs rendez rdv factures invoices pieces parts distance o\'clock clock appointments ' +
  'appointment bookings booking customers calls visit visits visite visites appel appels texto textos text texts message ' +
  'messages cost costs ' +
  'app appt apt appartement apartment suite unite unit logement local bureau porte door');
/** never the first word of a street's name */
const FIRST_NOT = set(
  'plus moins trop ici loin libre libres dispo dispos disponible disponibles available free left open vide vides restante ' +
  'restantes different differents differente differentes other others more less same autre autres meme seul seule seuls ' +
  'seules premier premiere dernier derniere first last next prochain prochaine nouveau nouvelle new old ancien ancienne ' +
  'right just only about environ small big large little great good bad long short high low heavy light petit petite petits ' +
  'petites gros grosse grosses bon bonne bons bonnes');
/** after « de / du / des » with no street type, these say an amount, a share or a time, not a street (« 150 de pièces »,
    « 100 de plus », « le 15 de chaque mois ») */
const DE_NOT = set(
  'chaque tout tous toute toutes rien personne eux ceux celles celle celui moi toi lui rabais reduction retard avance ' +
  'temps suite abord heure large haut long longueur largeur diametre jante depot pourboire taxe taxes piece main oeuvre ' +
  'travail travaux reparation reparations difference credit frais extra surplus mieux base depart retour garantie compte ' +
  'facture liste semaine jour annee gang job serie fin debut pneus huile pieces puissance couple force plus moins');
/** makes and models: « 2015 de Toyota », and never a street of our files (« 2012 Honda ») */
const MAKES = set(
  'honda toyota ford mazda nissan hyundai kia chevrolet chevy dodge ram jeep gmc bmw audi volkswagen vw subaru mitsubishi ' +
  'lexus acura infiniti tesla volvo buick cadillac chrysler lincoln mercedes benz porsche fiat mini jaguar genesis pontiac ' +
  'saturn suzuki civic corolla camry accord');
/** an address follows these (« adresse: 4500 papineau », « au 4500 papineau », « I live at 55 elm »), in any case */
const LEADS = set('adresse address addr au chez at habite habites habitez habitons habitent habitais habitait demeure demeurent live lives living reside resides domicile travail bureau maison home situe situee situes situees located livraison delivery');
/** between the lead and the number (« mon adresse est 4500 », « c'est », « my address is ») */
const LEAD_SKIP = set('est is c');
/** « chez nous 7070 », « chez moi », « chez lui »… (fix3 A3) */
const PRONOUN = set('nous moi lui eux elle elles toi vous');
/** the leads that say WHERE someone lives (« j'habite », « adresse », « I live at »…): after them, whatever follows the number
    is a street (ERRATA 18: « [n°] » whatever follows; the deny list never applies); « au », « at », « chez »… are weaker
    leads (« au 25 décembre », « at 8 appointments a day ») */
const STRONG_LEADS = set('adresse address addr habite habites habitez habitons habitent habitais habitait demeure demeurent live lives living reside resides domicile situe situee situes situees located');
/** a document's number follows these (ERRATA 18, A8: « facture 1234 Julie », « Soumission 2231 Bouchard », « n° 5521 »,
    « Réf. 7781 Gagnon »): never a civic number, whatever follows (« bon de travail », « work order »: `docBefore`) */
const DOC_LEADS = set('facture factures invoice invoices soumission soumissions estimation estimations estimate estimates quote quotes commande commandes order orders dossier dossiers n no nos numero num number ref reference refs ticket tickets bt po');
/** a size, a part's or a door's number follows these (« pneus 225 Michelin », « jantes 18 Pirelli », « code 4 », « porte 2 »,
    « sortie 76 »): never a civic number */
const SPEC_LEADS = set('code codes poste ext piece pieces part parts model modele pneu pneus tire tires jante jantes rim rims batterie battery huile oil filtre filter porte door chambre room vol sortie sorties exit exits');
/** a highway's number follows these (« autoroute 40 », « sortie 76 », « la 20 », « hwy 401 ») */
const HIGHWAY_LEADS = set('autoroute autoroutes route rte highway hwy sortie sorties exit exits');
/** the words of a phone's end (« finit par 1234 », « se terminant par 1234 », « ending in 1234 »): its last 4 digits, shown as
    such (§12) */
const PHONE_TAIL = set('finit finissant fini finis termine terminant ending ends end');
/** a year after these is a car's or a date's (« ma 2012 de Toyota », « depuis 2019 ») */
const YEAR_LEADS = set('en depuis annee an since in model modele ma mon sa son une un la le the my a of de du');
/** the same for a street of the region written bare (« la 2012 » may be « le 2012 Champlain »: not these) */
const YEAR_BARE = set('en depuis annee an since in model modele ma mon sa son une un my');

/* ———— the deny list of the region's streets (fix3 A5, built from tests/fixtures/shop-talk.json): a listed name that is
   also one of these words counts only with its street type (« 1500 Silverado », « 2 Ranger », « jantes 18 Pirelli »,
   « 2 Golf et 1 Jetta », « 4 Cooper ») ———— */
/** car models and trims (several are streets of the region: Ranger, Liberty, Patriot, Atlas, Eclipse, Malibu, Acadia,
    Sonata, Avalon, Forester, Golf, Murano, Quest, Traverse, Canyon, Express, Montana, Cavalier, Sport, Sahara) */
const MODELS = set(
  'civic corolla silverado sierra accord camry elantra rogue scorpion ranger explorer escape edge pilot odyssey element insight ' +
  'fit accent venue soul forte journey compass liberty patriot charger terrain legacy ascent atlas matrix eclipse malibu impala ' +
  'colorado tahoe yukon acadia sedona optima tucson sonata santa fusion focus mustang taurus avalon sienna venza highlander ' +
  'outback forester golf jetta passat beetle wrangler cherokee durango dakota caravan versa sentra altima maxima murano ' +
  'frontier titan leaf cube juke kicks pathfinder armada quest tiguan cruze equinox traverse trax blazer spark sonic cobalt ' +
  'canyon express envoy montana vibe cavalier sunfire neon caliber dart nitro magnum savana uplander ridgeline prius yaris ' +
  'tacoma tundra sequoia mirage lancer outlander impreza crosstrek miata protege tribute sorento sportage telluride seltos ' +
  'carnival kona palisade pacifica voyager stratus intrepid avenger grand laramie denali lariat rubicon sahara overland ' +
  'latitude limited sport touring platinum hybride hybrid hemi duramax ecoboost vortec cummins powerstroke tdi turbo model');
/** tire, part and shop brands (« 4 Cooper », « 2 General Altimax », « 2 Dunlop », « 3 Canadian Tire ») */
const BRANDS = set(
  'michelin pirelli bridgestone goodyear continental general firestone cooper toyo nokian hankook dunlop yokohama falken kumho ' +
  'bfgoodrich uniroyal nexen motomaster bosch motorcraft acdelco ngk denso champion mobil castrol pennzoil valvoline shell ' +
  'quaker interstate napa monroe moog timken raybestos wagner akebono brembo canadian costco walmart royal purple');
/** what follows a count in the shop's words: units of the work, parts, money, a place in a building */
const SHOP = set(
  'pneu pneus roue roues jante jantes rim rims tire tires wheel wheels litre litres huile oil filtre filtres filter filters frein ' +
  'freins brake brakes plaquette plaquettes pads disque disques rotor rotors etrier etriers bougie bougies plug plugs batterie ' +
  'batteries battery alternateur alternateurs demarreur demarreurs alternator starter ampoule ampoules bulb bulbs courroie belt amortisseur amortisseurs ressort ressorts cylindre cylindres ' +
  'vitesse vitesses rapport rapports turbos cylinder cylinders gear gears cca psi mm cm job jobs auto autos char chars camion ' +
  'camions voiture voitures sortie sorties exit exits voyage voyages trajet trajets tour tours vidange vidanges rotation ' +
  'rotations inspection inspections cle cles boite boites jeu jeux set sets code codes comptant cash carte card cheque ' +
  'virement depot total service services station stations garage magasin store lavage essence diesel gaz ' +
  'app appt apt appartement apartment suite unite unit logement bureau local porte door etage floor ' +
  'place places route routes rang rangs rue rues street streets road roads pin pins broche broches connecteur connecteurs ' +
  'un une deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize vingt trente quarante ' +
  'cinquante soixante cent cents mille one two three four five six seven eight nine ten eleven twelve twenty thirty forty ' +
  'fifty hundred thousand premier premiere deuxieme troisieme second third ' +
  'lundi mardi mercredi jeudi vendredi samedi dimanche monday tuesday wednesday thursday friday saturday sunday');
/** a car's colour (« Civic 2012 grise », « la 2015 rouge »): several are streets of the region (Grise, Rouge, Blanc, Bleu),
    never without their type */
const COLORS = set('gris grise grises blanc blanche blancs noir noire noirs rouge rouges bleu bleue bleus vert verte argent argente beige brun brune jaune orange mauve marine bourgogne');
/** the towns of the region: a street of the region too (« rue Laval »), but « 3 Laval et 2 Longueuil » is a count of jobs:
    a town's name counts with its type, its « de », or a civic number of 3 digits or more */
const TOWNS = set(
  'montreal laval longueuil brossard terrebonne boucherville sherbrooke chambly granby repentigny blainville mirabel ' +
  'chateauguay candiac laprairie lasalle lachine verdun anjou outremont westmount dorval pierrefonds kirkland beaconsfield ' +
  'varennes vaudreuil mascouche boisbriand rosemere lorraine joliette quebec ottawa toronto gatineau levis drummondville ' +
  'bromont magog valleyfield beloeil carignan contrecoeur sorel tracy mercier delson');
/** a car, a model, a brand: never a street's name without its type, in any layer */
const CARS: ReadonlySet<string> = new Set([...MAKES, ...MODELS, ...BRANDS]);
/** a listed name of the region that counts only with its street type */
const DENY: ReadonlySet<string> = new Set([...CARS, ...SHOP, ...NOT_STREET, ...DIRECTION, ...COLORS]);
/** a car's model year (« 2012 Honda », « Lincoln Navigator 2018 »): ERRATA 18, A2 — a number that cannot be one beats a make
    (« 5900 Cadillac » is a street) */
const yearLike = (w: string) => /^(?:19[2-9]\d|20[0-3]\d)$/.test(w);
/** a pickup's or a van's model number (« 1500 Silverado », « Sprinter 2500 », « Transit 250 », « Ram 3500 ») */
const MODEL_NUM = /^[1-5](?:50|500)$/;
const TRUCKS = set('silverado sierra ram express savana transit sprinter promaster f e');
/** models that are no street and not in `MODELS` (the car's words around a year or a model number) */
const MORE_MODELS = set('transit sprinter promaster navigator escalade expedition mdx rdx tlx ilx tsx crv hrv rav4 cx mx xc60 xc90');
/** a date, a time, a price or a measure said right after a number (ERRATA 18): never a civic number, even after a lead */
const SAID = set(
  'janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre janv fevr avr juil juill sept oct nov dec ' +
  'january february march april may june july august september october november december jan feb mar apr jun jul aug sep ' +
  'h hr hrs heure heures hour hours min mins minute minutes sec secondes seconds am pm ' +
  'dollars dollar bucks piasses piasse piastres piastre balles cents cennes cad usd tx taxes comptant cash ' +
  'km kms kilometres kilometers kmh mph mi miles mile l litres litre liters liter gallons gallon v volts volt a amp amps amperes ' +
  'cca ah psi mm cm po pouces pouce inch inches pieds pied pi feet ft kg lb lbs livres w watts ch hp cv nm rpm tr');
/** the months: a number of 1 or 2 digits before or after one is a date (« le 22 février », « Dec 18 ») */
const MONTHS = set('janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre janv fevr avr juil juill sept oct nov dec ' +
  'january february march april may june july august september october november december jan feb mar apr jun jul aug sep');
/** what may follow a count (« 3 rendez-vous », « 12 lignes », « 6 bougies », « 2 clients »), on top of `SHOP` and `NOT_STREET` */
const COUNTED = set(
  'bougies injecteur injecteurs capteur capteurs sonde sondes lumiere lumieres phare phares feu feux essuie balai balais boulon boulons ' +
  'ecrou ecrous goujon goujons valve valves enjoliveur enjoliveurs roulement roulements joint joints durite durites boyau boyaux ' +
  'fusible fusibles relais siege sieges vitre vitres vehicule vehicules camionnette camionnettes van vans pickup pickups suv suvs ' +
  'mecano mecanos mecanicien mecaniciens technicien techniciens employe employes personne personnes cliente clientes rendez ' +
  'reservation reservations estimation estimations soumission soumissions facture factures paiement paiements ligne lignes item ' +
  'items article articles produit produits commande commandes texto sms courriel courriels photo photos video videos document ' +
  'documents note notes tache taches etape etapes question questions reponse reponses journee journees soirs nuit nuits matins ' +
  'essai essais arret arrets adresse adresses maison maisons bloc blocs plage plages creneau creneaux moment moments option options ' +
  'choix points point etoile etoiles avis fois tables table migrations migration sauvegardes sauvegarde copies copie fichiers fichier ' +
  'customer customers appointment line lines bolts nuts sensors spots slots tables files backups rows lignes rangees ' +
  'quarts quart demi tiers tours tour coups coup cric crics pare-brise pare-brises pare-choc pare-chocs chien chiens chat chats ' +
  'bebe bebes enfant bouchon bouchons saison saisons passager passagers trou trous annulation annulations tournee tournees bidon bidons');
/** a state after a number (« Job 1234 terminée », « 350 $ payée »): never a street's name */
const DONE = set(
  'termine terminee terminees termines fait faite faites faits paye payee payees payes envoye envoyee envoyees envoyes ' +
  'accepte acceptee acceptees refuse refusee annule annulee annulees reporte reportee confirme confirmee confirmees livre ' +
  'livree regle reglee ferme fermee ouvert ouverte fini finie finies recu recue recues pret prete prets pretes commandee ' +
  'installe installee installes change changee changes repare reparee verifie verifiee done paid sent booked cancelled ' +
  'canceled confirmed finished fixed installed ready remplace remplacee remplaces remplacees replaced');
/** an adjective between a count and its noun (« 3 derniers jours », « 2 gros camions », « 4 pneus neufs ») */
const ADJ = set(
  'dernier derniere derniers dernieres premier premiere premiers premieres prochain prochaine prochains prochaines autre autres ' +
  'nouveau nouvel nouvelle nouveaux nouvelles gros grosse grosses petit petite petits petites grand grande grands grandes bon bonne ' +
  'bons bonnes vieux vieille vieilles beau bel belle beaux belles vrai vraie vrais vraies seul seule seuls seules meme memes plein ' +
  'pleine pleins pleines usage usagee usages usagees neuf neuve neufs neuves new old big small last next other extra more few ' +
  'additional used full hiver ete winter summer different differents differente differentes');
/** the small words that never begin a street right after a number (« entre 13 et 17 », « 2 ou 3 », « 4 x 4 », « at 8 a day ») */
const LINK = set('et ou a au aux en pour par sur sous dans avec sans contre vers entre x fois ni puis donc mais and or to by for of in on at per vs with without from into the an');
/** never a street's first word after a number: the small words, the words of `FIRST_NOT` that are no adjective, `DE_NOT` */
const COMMON: ReadonlySet<string> = new Set([...STOP, ...FIRST_NOT, ...DE_NOT, ...LINK].filter((w) => !ARTICLE.has(w) && w !== 'notre' && !ADJ.has(w)));

/** a string folded for reading, ONE character for one: lower case, no accent, ’ → ', every dash → -, a non-breaking space
    → a space (so a match's place in it is its place in the text) */
export function fold(s: string): string {
  let o = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i], n = c.charCodeAt(0);
    if (n < 0x80) o += c.toLowerCase();
    else if (n >= 0xd800 && n <= 0xdfff) o += c;
    else if ('’‘ʼ´'.includes(c)) o += "'";
    else if ('‐‑‒–—―−'.includes(c)) o += '-';
    else if (c === ' ' || c === ' ' || c === ' ' || c === ' ') o += ' ';
    else {
      const d = c.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      o += d.length === 1 ? d : c;
    }
  }
  return o;
}

/** a run of letters / digits of the folded text; `cap` = written « Papineau » (a capital, then a small letter); `up` = it
    starts with a capital (« PAPINEAU » too); `caps` = all its letters capitals, two at least (« LANGELIER ») */
interface Tok { w: string; s: number; e: number; cap: boolean; up: boolean; caps: boolean }
/** `o`: the text itself (« à » / « a », « côté » / « côte » are read with their accents) */
interface Text { f: string; T: Tok[]; o: string }
function read(text: string): Text {
  const f = fold(text);
  const T: Tok[] = [];
  for (const m of f.matchAll(/[\p{L}\p{N}]+/gu)) {
    const s = m.index!, two = text.slice(s, s + 2), whole = text.slice(s, s + m[0].length);
    T.push({ w: m[0], s, e: s + m[0].length, cap: /^\p{Lu}\p{Ll}/u.test(two), up: /^\p{Lu}/u.test(two), caps: !/\p{Ll}/u.test(whole) && /\p{Lu}.*\p{Lu}/u.test(whole) });
  }
  return { f, T, o: text };
}
/** `line`: spaces around ONE line break (« 3200⏎rue Hochelaga »): crossed by the layers that have a type, a « de », a street
    on file or of the region (`after(…, true)`), a stop for the others */
type Gap = 'join' | 'space' | 'comma' | 'line' | 'hard' | 'end';
/** what ends a street's words */
const ENDS: ReadonlySet<Gap> = new Set(['end', 'comma', 'line', 'hard']);
/** what lies between token i and the next: « - », « ' » or « . » inside a name (« Saint-Laurent », « d'Youville »,
    « St.Laurent »), spaces, a comma, anything else (a sentence's end, a bracket, a line), or the end. An abbreviation's
    own period is not a sentence's end (« boul. Saint-Laurent ») */
function gap(x: Text, i: number): Gap {
  const t = x.T[i], n = x.T[i + 1];
  let g = x.f.slice(t.e, n ? n.s : x.f.length);
  if (ABBR.has(t.w) && g.startsWith('.')) g = g.slice(1);
  if (!n) return 'end';
  if (g === '' || g === '-' || g === "'" || g === '.') return 'join';
  if (/^[ \t]+$/.test(g)) return 'space';
  if (/^[ \t]*,[ \t]*$/.test(g)) return 'comma';
  if (/^[ \t]*\r?\n[ \t]*$/.test(g)) return 'line';
  return 'hard';
}
const raw = (x: Text, i: number) => x.f.slice(x.T[i].e, x.T[i + 1]?.s ?? x.f.length);
const letters = (w: string) => (w.match(/\p{L}/gu) ?? []).length;
const saint = (w: string) => (w === 'st' ? 'saint' : w === 'ste' ? 'sainte' : w);
/** the last token of the word that starts at k (« saint-laurent », « cote-des-neiges ») */
function runEnd(x: Text, k: number): number {
  let j = k;
  while (j + 1 < x.T.length && gap(x, j) === 'join') j++;
  return j;
}
const runText = (x: Text, k: number, q: number) => x.f.slice(x.T[k].s, x.T[q].e);
/** past « de la / de l' / du / des / de / d' / l' » at k (none: k) */
function skipPrefix(x: Text, k: number): number {
  const t = x.T[k];
  if (!t || k + 1 >= x.T.length) return k;
  if ((t.w === 'd' || t.w === 'l') && raw(x, k) === "'") return k + 1;
  if (t.w === 'de' && gap(x, k) === 'space') {
    const n = x.T[k + 1];
    if (n.w === 'la' && k + 2 < x.T.length && gap(x, k + 1) === 'space') return k + 2;
    if (n.w === 'l' && k + 2 < x.T.length && raw(x, k + 1) === "'") return k + 2;
    return k + 1;
  }
  if ((t.w === 'du' || t.w === 'des') && gap(x, k) === 'space') return k + 1;
  return k;
}
/** a direction at k: a word (« Est », « West ») or a letter with its period or at the end (« O. », « jean-talon o ») */
function isDirection(x: Text, k: number): boolean {
  const t = x.T[k];
  if (!t) return false;
  if (DIRECTION.has(t.w)) return gap(x, k) !== 'join';
  return DIR_LETTER.has(t.w) && (x.f[t.e] === '.' || ENDS.has(gap(x, k)));
}
/** where a token ends, its abbreviation's period included */
const endOf = (x: Text, k: number) => x.T[k].e + (ABBR.has(x.T[k].w) && x.f[x.T[k].e] === '.' ? 1 : 0);
/** a word that may be part of a street's name */
const nameTok = (t: Tok, numOk = false) => (numOk ? /^[\p{L}\p{N}]/u : /^\p{L}/u).test(t.w) && !STOP.has(t.w) && !NOT_STREET.has(t.w);

const END_WORDS = set('tout tous toute toutes chaque rien');
/** the end of a street's name that starts at k: « de / du / de la / des / d' » first, then up to `max` words (a word =
    joined runs), closed by a direction or (`en`) an English type; `first` decides on its first word; -1 = no name */
function nameFrom(x: Text, k: number, max: number, first: (run: string, t: Tok) => boolean, o: { numOk?: boolean; en?: boolean } = {}): number {
  let p = skipPrefix(x, k);
  // « boul. Le Corbusier », « rue La Fontaine »: an article that starts a name (never « 1 place le matin »: the word after
  // it must be a name too)
  if (ARTICLE.has(x.T[p]?.w ?? '') && p === k && gap(x, p) === 'space' && x.T[p + 1] && nameTok(x.T[p + 1]) && !FIRST_NOT.has(x.T[p + 1].w)) p++;
  const t = x.T[p];
  if (!t || !nameTok(t, o.numOk)) return -1;
  let q = runEnd(x, p);
  const run = runText(x, p, q);
  if (NOT_STREET.has(run) || !first(run, t)) return -1;
  let end = endOf(x, q), words = 1;
  while (gap(x, q) === 'space' && q + 1 < x.T.length) {
    const n = q + 1, w = x.T[n].w;
    if (isDirection(x, n) && (w !== 'est' || ENDS.has(gap(x, n)) || STOP.has(x.T[n + 1]?.w ?? ''))) { end = endOf(x, n); break; }
    // « rue Hochelaga est fermée »: the verb ends the name
    if (w === 'est') break;
    if (o.en && EN_TYPE.has(w) && gap(x, n) !== 'join') {
      end = endOf(x, n);
      if (gap(x, n) === 'space' && isDirection(x, n + 1)) end = endOf(x, n + 1);
      break;
    }
    if (words >= max) break;
    const p2 = skipPrefix(x, n);
    if (p2 > n && !nameTok(x.T[p2])) break;
    // « 8150 rue Saint-Denis toute la journée », « tous les jours »: the street ends there
    if (!nameTok(x.T[p2], o.numOk) || END_WORDS.has(x.T[p2].w)) break;
    q = runEnd(x, p2); end = endOf(x, q); words++;
  }
  return end;
}

/** a civic number at token i and what stands right before it */
interface Civic {
  /** its first and last tokens (« 3-1401 », « 4500-A »: two), where its span starts (« #3-1401 »: at « # ») */
  i: number; last: number; start: number;
  /** the number as written (folded: « 4500 », « 4500a »), its digits, a year 19xx / 20xx */
  num: string; digits: number; year: boolean;
  /** after « adresse / au / chez (nous) / c'est le / at / habite / my place is / come to… »; `en`: an English lead (« at »,
      « place is », « come to »: the name then starts with a capital, « at 8 appointments a day »); `strong`: a lead that
      says where someone lives (« j'habite », « adresse », « c'est le », « chez nous », « I live at », « my place is »:
      `STRONG_LEADS`) */
  lead: boolean; en: boolean; strong: boolean;
  /** « au / at / chez / adresse » right before it (spaces or a colon between) */
  at: boolean;
  /** the word before it (folded, joined), and whether it starts with a capital */
  prev: string | null; prevUp: boolean;
  /** after « 9 h » / « 10h » (`time`), and then a number of 1 or 2 digits up to 59: its minutes (« 10 h 30 Julie ») */
  time: boolean; minutes: boolean;
  /** a document's number (« facture 1234 », « Soumission 2231 », « n° 5521 », « Réf. 7781 », « bon de travail 4512 »), a
      phone's last 4 digits (« finit par 1234 »): `doc`; a size, a part's or a door's number (« pneus 225 », « jantes 18 »,
      « code 4 »): `spec`; a car's year or model number (« Lexus RX 350 », « Civic 2012 », « Ram 2500 »): `car`; a highway
      (« la 440 », « autoroute 40 », « sortie 76 »): `highway` */
  doc: boolean; spec: boolean; car: boolean; highway: boolean;
  /** `doc`, `spec` or `car`: never a civic number without a lead (« rdv », « job », « camion », « 10h » are NOT these:
      errata 18, A3 — the street list still reads what follows them) */
  numLead: boolean;
}
const CIVIC = /^[1-9]\d{0,4}[a-d]?$/;
function civicAt(x: Text, i: number): Civic | null {
  const t = x.T[i];
  if (!CIVIC.test(t.w)) return null;
  const before = x.f[t.s - 1] ?? '';
  let start = t.s, last = i;
  const n = x.T[i + 1];
  if (n && raw(x, i) === '-' && CIVIC.test(n.w)) { last = i + 1; if (before === '#') start = t.s - 1; }
  else if (n && raw(x, i) === '-' && /^[a-d]$/.test(n.w) && gap(x, i + 1) !== 'join') last = i + 1;
  if (start === t.s) {
    // « F-150 », « 1,234 », « #1234 », « $40 », « 14:30 »
    if (/[\p{L}\p{N}$#.,/_+*%=&@-]/u.test(before)) return null;
    if (before === ':' && /\d/.test(x.f[t.s - 2] ?? '')) return null;
  }
  const p = i > 0 ? x.T[i - 1] : null;
  const pg = p ? x.f.slice(p.e, t.s) : '';
  // a group of thousands (« 120 000 km », « 1 234,56 $ »)
  if (p && /^\d+$/.test(p.w) && /^[ \t]$/.test(pg)) return null;
  // the word before: its whole run (« rendez-vous »)
  let prev: string | null = null, prevUp = false;
  if (p && /^[ \t]+$/.test(pg)) {
    let k = i - 1;
    while (k > 0 && gap(x, k - 1) === 'join') k--;
    prev = runText(x, k, i - 1); prevUp = x.T[k].up;
  }
  const w = x.T[last].w, digits = w.replace(/\D/g, '').length;
  const time = !!prev && (prev === 'h' || /^\d{1,2}h$/.test(prev));
  const minutes = time && last === i && digits <= 2 && Number(w) <= 59;
  const year = last === i && /^(?:19|20)\d\d$/.test(w);
  const doc = docBefore(x, i);
  // a document's number is never a civic number, even after « travail » (« Bon de travail 4512 Tremblay »)
  const { lead, en, strong } = p && !doc && /^[\s:–-]*$/.test(pg) ? leadBefore(x, i) : { lead: false, en: false, strong: false };
  const spec = !!prev && SPEC_LEADS.has(prev);
  // « Ram 1500 Laramie », « le Malibu 2018 de Julie », « Lexus RX 350 2015 », « Acura MDX 2014 », « Mazda 3 »: a car's year
  // (a make within 3 words before), a model's number of 1 to 3 digits (a make or a model within 2), a pickup's or a van's
  // « 1500 / 2500 / 3500 » (« Sprinter 2500 », « Silverado 1500 »)
  const car = (yearLike(w) && carNear(x, i, 3)) || (digits <= 3 && carNear(x, i, 2)) || (MODEL_NUM.test(w) && carNear(x, i, 2, TRUCKS));
  const highway = !!prev && (HIGHWAY_LEADS.has(prev) || (prev === 'la' && digits <= 3 && !year));
  const at = !!p && /^[ \t:]+$/.test(pg) && /^(?:au|at|chez|adresse|address|addr)$/.test(p.w);
  return { i, last, start, num: w, digits, year, lead, en, strong, at, prev, prevUp, time, minutes, doc, spec, car, highway, numLead: doc || spec || car };
}
/** a document's number or a phone's end before token i: « facture 1234 », « Soumission 2231 », « n° 5521 », « No. 5521 »,
    « Réf. 7781 », « # 5521 », « bon de travail 4512 », « work order 88 », « finit par 1234 », « …1234 » (ERRATA 18, A8) */
function docBefore(x: Text, i: number): boolean {
  const t = x.T[i];
  if (/[…•]$/.test(x.f.slice(Math.max(0, t.s - 1), t.s))) return true;
  const k = i - 1;
  if (k < 0) return false;
  const g = x.f.slice(x.T[k].e, t.s);
  if (!/^[ \t.:#°º-]*$/.test(g)) return false;
  const w = x.T[k].w;
  if (DOC_LEADS.has(w)) return true;
  if (w === 'travail' && x.T[k - 1]?.w === 'de' && x.T[k - 2]?.w === 'bon') return true;
  if (w === 'order' && x.T[k - 1]?.w === 'work') return true;
  // « finit par 1234 », « se terminant par 1234 », « ending in 1234 »
  if ((w === 'par' || w === 'in' || w === 'with' || w === 'en') && PHONE_TAIL.has(x.T[k - 1]?.w ?? '')) return true;
  return false;
}
/** a make or a model within the `back` words before token i, on the same line, spaces or dashes between (« Lexus RX 350 »,
    « Mercedes Sprinter 2500 », « Jeep Grand Cherokee 2016 », « Ford Transit 250 »); `only`: those words only */
function carNear(x: Text, i: number, back: number, only?: ReadonlySet<string>): boolean {
  for (let k = i - 1, n = 1; k >= 0 && n <= back; k--, n++) {
    if (!/^[ \t-]*$/.test(x.f.slice(x.T[k].e, x.T[k + 1].s))) return false;
    const w = x.T[k].w;
    if (only ? only.has(w) : MAKES.has(w) || MODELS.has(w) || MORE_MODELS.has(w) || BRANDS.has(w)) return true;
  }
  return false;
}
/** the words right before the number at i say an address follows: « adresse: 4500 », « mon adresse est 4500 », « je suis
    au 4500 », « chez nous 7070 », « c'est le 3456 », « je reste 1270 », « my place is 4-300 », « come to 55 » (up to 3
    words, inside one sentence; never « jusqu'au 15 », « il reste 2 »); `strong` when they say where someone lives */
/** « reste » and its forms (ERRATA 38) and the pronouns of « il me reste » */
const RESTE = set('reste restes restent restons restez restait restaient restais');
const IL_PRON = set('me m te t lui nous vous leur en');
/** ERRATA 43: the money words that make « reste N » money anywhere in the same text (« Payé 450 en cash, reste 120 »): payé,
    dû, doit, solde, balance, facture, cash, comptant, virement, montant, acompte, and « $ » (with its spelled forms) */
const MONEY_WORDS = set('paye payee payes payees payer doit dois doivent solde balance facture factures facturee cash comptant virement virements montant acompte acomptes ' +
  'dollars dollar piasses piasse piastres piastre bucks');
/** the text holds a money word (ERRATA 43: « dû » with its accent — « du » is an article) */
function moneyText(x: Text): boolean {
  if (/[$€]/.test(x.f)) return true;
  return x.T.some((t) => MONEY_WORDS.has(t.w) || (t.w === 'du' && /^d[ûÛ]$/.test(x.o.slice(t.s, t.e))));
}
function leadBefore(x: Text, i: number): { lead: boolean; en: boolean; strong: boolean } {
  const ks: number[] = [];
  for (let k = i - 1; k >= 0 && ks.length < 4; k--) {
    ks.unshift(k);
    if (k === 0 || !/^[\s:'–-]*$/.test(raw(x, k - 1))) break;
  }
  const w = (n: number) => x.T[ks[ks.length - n]]?.w ?? '';
  // « j'habite (au) », « mon adresse (est / c'est le) », « adresse de facturation : », « I live at », « situé au »: where
  // someone lives, whatever follows the number (ERRATA 18); « au », « at », « chez nous », « c'est le » alone are weaker
  // (« c'est le 3 qui est brisé », « Déjà venu chez nous : 1 visite »)
  const strong = ks.some((q) => STRONG_LEADS.has(x.T[q].w));
  if (w(1) === 'le' && w(2) === 'est' && w(3) === 'c') return { lead: true, en: false, strong };
  if (PRONOUN.has(w(1)) && w(2) === 'chez') return { lead: true, en: false, strong };
  // ERRATA 38: « reste » is « lives » (« je reste au 2160 », « sa mère reste 1450 »), but in « il (me / nous…) reste N »
  // (ERRATA 43: in a text that holds a money word, « reste N » is money: `explained`)
  if (RESTE.has(w(1)) && !(w(2) === 'il' || (IL_PRON.has(w(2)) && w(3) === 'il')) && !moneyText(x)) return { lead: true, en: false, strong: true };
  if (w(1) === 'is' && w(2) === 'place') return { lead: true, en: true, strong: true };
  if (w(1) === 'to' && (w(2) === 'come' || w(2) === 'over')) return { lead: true, en: true, strong };
  let n = ks.length - 1;
  for (let skip = 0; skip < 2 && n > 0 && LEAD_SKIP.has(x.T[ks[n]].w); skip++) n--;
  const k = ks[n];
  const lead = strong || (LEADS.has(x.T[k].w) && !(x.T[k].w === 'au' && k > 0 && raw(x, k - 1) === "'") && !LEAD_SKIP.has(x.T[k].w));
  return { lead, en: lead && x.T[k].w === 'at', strong };
}
/** the token right after the civic number: after spaces, or after a comma (« 4500, boul. … »), or (`line`) after one line
    break (« 3200⏎rue Hochelaga », fix3 A2) */
function after(x: Text, c: Civic, line = false): { j: number; comma: boolean; line: boolean } | null {
  const g = gap(x, c.last);
  return g === 'space' || g === 'comma' || (line && g === 'line') ? { j: c.last + 1, comma: g === 'comma', line: g === 'line' } : null;
}
/** the gap between a type and its name: spaces, or one line break when the number did not use it */
const typeGap = (g: Gap, a: { line: boolean }) => g === 'space' || (g === 'line' && !a.line);
/** a short type written without its period (« ch », « pl », « crois ») at k − 1 is a type: « de / du / des / de la / d' »
    and a name of 4 letters or more, or a capitalised name, follow (« 3456 ch du coteau-rouge », « 10 pl Ville-Marie »;
    never « 400 ch de puissance », « 2 pl de libre ») */
function shortTyped(x: Text, k: number): boolean {
  const p = skipPrefix(x, k), t = x.T[p];
  if (!t || !nameTok(t) || FIRST_NOT.has(t.w) || DENY.has(t.w)) return false;
  const run = runText(x, p, runEnd(x, p));
  if (letters(run) < 4) return false;
  return p > k ? !DE_NOT.has(t.w) && !DE_NOT.has(run) : t.cap || t.caps;
}

/** the longest listed street (on file: `KNOWN`; of the region: `REGION`) after the civic number: right after it (« 4500 st
    laurent », « 5000 cote-des-neiges »: words that are also a type), else after its type (« ch » without its period too: the
    listed name is the proof), « de / du / de la / des / d' » and an article (« 1000 rue De La Gauchetière »), across one
    line break; `how` it was written */
function listed(x: Text, c: Civic, list: ReadonlyMap<string, string[][]>): { p: number; m: number; how: 'bare' | 'prefixed' | 'typed'; words: string[]; enTyped: boolean } | null {
  const a = after(x, c, true);
  if (!a) return null;
  let p = a.j, how: 'bare' | 'prefixed' | 'typed' = 'bare';
  let m = matchIn(list, x, p);
  if (m < 0) {
    let k = a.j;
    const t = x.T[k];
    if ((FR_TYPE.has(t.w) || EN_TYPE.has(t.w)) && k + 1 < x.T.length && (gap(x, k) === 'join' || typeGap(gap(x, k), a))) { k++; how = 'typed'; }
    p = skipPrefix(x, k);
    if (p > k && how === 'bare') how = 'prefixed';
    m = how !== 'bare' ? matchIn(list, x, p) : -1;
    if (m < 0 && ARTICLE.has(x.T[p]?.w ?? '') && gap(x, p) === 'space') { m = matchIn(list, x, p + 1); if (m >= 0) p++; }
  }
  if (m < 0 || gap(x, m) === 'join') return null;
  // « 4500 grand boulevard », « 300 park avenue », « 55 maple st »: the name then its English type is a typed street
  const enTyped = gap(x, m) === 'space' && EN_TYPE.has(x.T[m + 1]?.w ?? '') && gap(x, m + 1) !== 'join';
  return { p, m, how, words: x.T.slice(p, m + 1).map((t) => saint(t.w)), enTyped };
}
/** where a listed street ends: its English type (« Victoria Ave », « lakeshore rd ») and its direction (« jarry est »;
    « est » only at the end of the words, never « … est loin ») */
function listedEnd(x: Text, m: number): number {
  let q = m, end = x.T[m].e;
  if (gap(x, q) === 'space' && EN_TYPE.has(x.T[q + 1]?.w ?? '') && gap(x, q + 1) !== 'join') { q++; end = endOf(x, q); }
  const d = q + 1;
  if (gap(x, q) === 'space' && isDirection(x, d) && (x.T[d].w !== 'est' || ENDS.has(gap(x, d)) || STOP.has(x.T[d + 1]?.w ?? ''))) end = endOf(x, d);
  return end;
}
/** a listed name written without its type (« 4500 papineau », « 4500 de lorimier »), as a street of `how` it was written:
    refused when it is a count, a car, a date or a shop word rather than a street (ERRATA 18, A1–A4). The deny list is for
    a SINGLE word written bare; a name of several words is matched whole, whatever its first word (« notre dame », « le
    corbusier », « grand boulevard », « general vanier »: A1). A lead beats the deny list (A2: « j'habite au 2000 Lincoln »),
    but a date, a time, a price or a measure said right after (« au 25 décembre »). A make that is a street counts when the
    number cannot be a model year nor a count (« 5900 Cadillac »; never « 2012 Ford », « 3 Ford »); a model that is a street
    the same, and never a pickup's « 1500 Express »; a tire brand never after 1 or 2 digits nor a tire's width (« 4 Cooper »,
    « 225 Michelin »); a town needs 3 digits (« 3 Laval et 2 Longueuil »). 1- and 2-digit civic numbers count (A4: « 88
    querbes », « 45 ste catherine »; ERRATA 13 says 1–5 digits) */
function bareRefused(c: Civic, words: readonly string[], how: 'bare' | 'prefixed'): boolean {
  const name = words.join(' '), first = words[0];
  if (how === 'prefixed' && (DE_NOT.has(first) || DE_NOT.has(name))) return true;
  if (c.lead) return words.length === 1 && SAID.has(name);
  if (c.year && YEAR_BARE.has(c.prev ?? '')) return true;
  if (words.length > 1) return c.digits <= 2 && words.every((x) => COMMON.has(x) || DENY.has(x) || ADJ.has(x) || ARTICLE.has(x));
  if (how === 'prefixed') return CARS.has(name);
  if (STOP.has(first) || FIRST_NOT.has(first) || NOT_STREET.has(first) || SHOP.has(name) || DIRECTION.has(name)) return true;
  if (MAKES.has(name)) return yearLike(c.num) || c.digits <= 2;
  if (MODELS.has(name)) return yearLike(c.num) || c.digits <= 2 || (MODEL_NUM.test(c.num) && TRUCKS.has(name));
  if (BRANDS.has(name)) return c.digits <= 3;
  if (TOWNS.has(name) && c.digits < 3) return true;
  // the backstop's countable nouns and states too (« 1 phare brûlé », « 2 cric »); « 4500 phare » still gets its « [n°] »
  return DENY.has(name) || COUNTED.has(name) || DONE.has(name);
}
/** a list of counts (« 2 Tremblay et 1 Gagnon », « 1 Pierre, 2 Julie et 3 Marc », « J'ai fait 2 Saint-Laurent et 1 Anjou »,
    « Les 4 Gagnon »): a number of 1 or 2 digits, no lead, whose name (tokens up to m) is followed by « et / ou / , » and
    another such count, or follows one, or comes after « les / des / mes / nos / ces… » — people or places counted, never
    two civic numbers (fix4: what A4 would otherwise turn into « [adresse] ») */
const LIST_LINK = set('et ou and or');
const PLURAL_DET = set('les des mes nos vos ces leurs tes ses');
function countList(x: Text, c: Civic, m: number): boolean {
  if (c.lead || c.digits > 2 || c.last !== c.i) return false;
  const spaces = (a: number, b: number) => /^[ \t]+$/.test(x.f.slice(x.T[a].e, x.T[b].s));
  const small = (k: number) => !!x.T[k] && /^\d{1,2}$/.test(x.T[k].w);
  const p = c.i - 1;
  if (p >= 0 && spaces(p, c.i) && PLURAL_DET.has(x.T[p].w)) return true;
  // after the name: « , 1 Gagnon », « et 1 Gagnon »
  const e = runEnd(x, m);
  if (e + 1 < x.T.length) {
    const g = x.f.slice(x.T[e].e, x.T[e + 1].s);
    let n = -1;
    if (/^[ \t]*,[ \t]*$/.test(g)) n = e + 1;
    else if (/^[ \t]+$/.test(g) && LIST_LINK.has(x.T[e + 1].w) && x.T[e + 2] && spaces(e + 1, e + 2)) n = e + 2;
    if (n > 0 && small(n) && x.T[n + 1] && spaces(n, n + 1) && /^\p{L}/u.test(x.T[n + 1].w)) return true;
  }
  // before the number: « 2 Tremblay et », « 1 Pierre, »
  if (p >= 0) {
    const g = x.f.slice(x.T[p].e, x.T[c.i].s);
    let q = -1;
    if (/^[ \t]*,[ \t]*$/.test(g)) q = p;
    else if (/^[ \t]+$/.test(g) && LIST_LINK.has(x.T[p].w) && p > 0 && spaces(p - 1, p)) q = p - 1;
    if (q >= 0 && /^\p{L}/u.test(x.T[q].w)) {
      let r = q;
      while (r > 0 && gap(x, r - 1) === 'join') r--;
      if (r > 0 && small(r - 1) && spaces(r - 1, r)) return true;
    }
  }
  return false;
}
/** 1 a street on file */
function onFile(x: Text, c: Civic): number {
  if (!KNOWN.size || c.minutes || (!c.lead && (c.numLead || c.highway))) return -1;
  const l = listed(x, c, KNOWN);
  if (!l) return -1;
  // after a comma, a typed street only (« app. 3, Greenfield Park »); « connecteur 4 pins » with « avenue des Pins » on file:
  // the deny list as for the region
  if (l.how !== 'typed' && !l.enTyped && (gap(x, c.last) === 'comma' || bareRefused(c, l.words, l.how) || (l.how === 'bare' && countList(x, c, l.m)))) return -1;
  return listedEnd(x, l.m);
}
/** 3 a street of the region (errata 13): « 2875 beaubien », « 8770 LANGELIER », « 1850 ch de Chambly », « 3550 notre-dame
    ouest », « 1600 le corbusier », « 88 querbes » — the longest listed name, whole (`bareRefused`); never a time's minutes
    (« 10 h 30 Julie »), a document's, a part's or a highway's number, nor a car's year or model number (« Malibu 2018 de
    Julie », « la 440 Laval »), unless a lead says an address follows; after « rdv », « job », « camion », « 10h » it IS read
    (ERRATA 18, A3: « rdv demain 10h 2250 rachel ») */
function region(x: Text, c: Civic): number {
  if (!REGION.size || c.minutes || (!c.lead && (c.numLead || c.highway))) return -1;
  const l = listed(x, c, REGION);
  // « app. 3, Greenfield Park »: after a comma, only a typed street (« 5400, boul. des Rossignols »)
  if (!l || (l.how !== 'typed' && !l.enTyped && (gap(x, c.last) === 'comma' || bareRefused(c, l.words, l.how) || (l.how === 'bare' && countList(x, c, l.m))))) return -1;
  return listedEnd(x, l.m);
}
/** 2a a French type, then the name (« 12 av. du Parc », « 99 de la rue Fleury », « 7 place Ville-Marie », « 1600⏎boul.
    Saint-Martin », « 3456 ch du coteau-rouge ») */
function frenchTyped(x: Text, c: Civic): number {
  const a = after(x, c, true);
  // « Sortie 41 de l'autoroute 20 », « la 15 … »: a highway's exit, not a civic number (A8); after a time, a typed street is
  // one (ERRATA 21: « 9h 12 rue villeray »)
  if (!a || (!c.lead && c.highway)) return -1;
  const p = skipPrefix(x, a.j);
  const k = FR_TYPE.has(x.T[a.j].w) ? a.j : p > a.j && FR_TYPE.has(x.T[p]?.w ?? '') ? p : -1;
  if (k < 0 || k + 1 >= x.T.length) return -1;
  const ty = x.T[k].w, dotted = x.f[x.T[k].e] === '.';
  // « 41 de l'autoroute 20 », « 2 km de la route 132 »: never an address (one says « 245 route 132 »)
  if (k === p && p > a.j && NUMBERED.has(ty)) return -1;
  const g = gap(x, k);
  if (!typeGap(g, a) && !(g === 'join' && dotted)) return -1;
  if (NEEDS_DOT.has(ty) && !dotted && !shortTyped(x, k + 1)) return -1;
  return nameFrom(x, k + 1, 4, (run, t) => !FIRST_NOT.has(t.w) && !FIRST_NOT.has(run), { numOk: NUMBERED.has(ty) });
}
/** 2b names, then an English type (« 55 elm st », « 1401 Saint-Denis Street West », « 15 Oak Drive ») */
function englishTyped(x: Text, c: Civic): number {
  const a = after(x, c);
  if (!a) return -1;
  let k = a.j, words = 0, up = true;
  while (k < x.T.length && words < 3 && !(words > 0 && EN_TYPE.has(x.T[k].w))) {
    const t = x.T[k];
    if (!nameTok(t) || FIRST_NOT.has(t.w) || t.w === 'de' || t.w === 'du' || t.w === 'des') return -1;
    up &&= t.up;
    const q = runEnd(x, k);
    words++;
    if (gap(x, q) !== 'space') return -1;
    k = q + 1;
  }
  const ty = x.T[k];
  if (!words || !ty || !EN_TYPE.has(ty.w) || gap(x, k) === 'join' || (EN_LOOSE.has(ty.w) && !up)) return -1;
  return gap(x, k) === 'space' && isDirection(x, k + 1) ? endOf(x, k + 1) : endOf(x, k);
}
/** 2c « de / du / de la / des / d' » and a name, no type (« 4500 de lorimier », « 5555 du Parc », « 1234 de la Montagne ») */
function prefixed(x: Text, c: Civic): number {
  const a = after(x, c, true);
  if (!a || a.comma || c.minutes) return -1;
  const p = skipPrefix(x, a.j);
  if (p === a.j || !x.T[p]) return -1;
  if (!c.lead && ((c.digits < 3 && !x.T[p].cap) || c.numLead || c.highway || (c.year && YEAR_LEADS.has(c.prev ?? '')))) return -1;
  return nameFrom(x, p, 3, (run, t) => letters(run) >= 3 && !DE_NOT.has(t.w) && !DE_NOT.has(run) && !FIRST_NOT.has(t.w) && !CARS.has(t.w) && !FR_TYPE.has(t.w));
}
/** 2d « Saint- » / « St- » (« 4500 St-Laurent », « 1234 saint denis ») */
function saintName(x: Text, c: Civic): number {
  const a = after(x, c, true);
  // « J'ai fait 2 Saint-Laurent »: a count (fix3, shop talk)
  if (!a || a.comma || c.minutes || (!c.lead && (c.numLead || c.highway || c.digits < 2))) return -1;
  const t = x.T[a.j], g = gap(x, a.j);
  const ok = t.w === 'saint' || t.w === 'sainte' ? g === 'join' || (g === 'space' && !!x.T[a.j + 1] && nameTok(x.T[a.j + 1]) && letters(x.T[a.j + 1].w) >= 3)
    : (t.w === 'st' || t.w === 'ste') && g === 'join';
  return ok ? nameFrom(x, a.j, 3, () => true) : -1;
}
/** 2e after « adresse / au / chez / at / habite / live at… » (« adresse: 4500 papineau », « at 55 elm st ») */
function afterLead(x: Text, c: Civic): number {
  if (!c.lead) return -1;
  const a = after(x, c);
  if (!a || a.comma) return -1;
  // English « at » is everywhere (« at 8 appointments a day »): there the name starts with a capital (a typed one, « at 55
  // elm st », is rule 2b's)
  // a lead beats a make (ERRATA 18, A2: « I'm at 2000 Lincoln », « adresse: 7781 Ford »); a lead that says where someone
  // lives (« j'habite au 4500 old orchard ») takes any name but a date's, a time's, a price's or a measure's word
  return nameFrom(x, a.j, 3, (run, t) => letters(run) >= 3 && !SAID.has(t.w) && (c.strong || (!FIRST_NOT.has(t.w) && !SHOP.has(t.w))) && (!c.en || t.up), { en: true });
}
/** 2h a numbered street (« 144 58e Avenue », « 300 8e Rue », « 55 3rd Street ») */
function numbered(x: Text, c: Civic): number {
  const a = after(x, c);
  if (!a || c.minutes) return -1;
  const t = x.T[a.j], ty = x.T[a.j + 1];
  if (!/^\d{1,3}(?:e|er|re|eme|ieme|nd|rd|th|st)$/.test(t.w) || gap(x, a.j) !== 'space' || !ty) return -1;
  if (!(FR_TYPE.has(ty.w) || EN_TYPE.has(ty.w)) || (NEEDS_DOT.has(ty.w) && x.f[ty.e] !== '.') || gap(x, a.j + 1) === 'join') return -1;
  return gap(x, a.j + 1) === 'space' && isDirection(x, a.j + 2) ? endOf(x, a.j + 2) : endOf(x, a.j + 1);
}
/** 2f a name and a direction (« 1234 sherbrooke est, montréal »); « est » only at the end of the words (not « … est loin ») */
function directed(x: Text, c: Civic): number {
  const a = after(x, c);
  if (!a || a.comma || c.minutes || c.digits < 2 || (!c.lead && (c.numLead || c.highway || (c.year && YEAR_LEADS.has(c.prev ?? ''))))) return -1;
  let k = a.j, words = 0;
  for (;;) {
    const t = x.T[k];
    if (!t) return -1;
    if (words > 0 && isDirection(x, k)) {
      const g = gap(x, k);
      return t.w !== 'est' || ENDS.has(g) || STOP.has(x.T[k + 1]?.w ?? '') ? endOf(x, k) : -1;
    }
    if (words >= 2 || !nameTok(t) || FIRST_NOT.has(t.w) || CARS.has(t.w) || letters(t.w) < 3 || t.w === 'de' || t.w === 'du' || t.w === 'des') return -1;
    const q = runEnd(x, k);
    words++;
    if (gap(x, q) !== 'space') return -1;
    k = q + 1;
  }
}
/** 2g capitalised words, Montréal's usual way (« 4500 Papineau », « 3455 Masson, Montréal », « 8770 LANGELIER »: all
    capitals, 4 letters at least, fix3 A4): not a year, not after a capitalised word (« Ram 1500 Laramie »: a street on file
    goes by rule 1), not after « facture », « pneus », « 9 h », never a make, a model, a brand or a shop word (« 12 Civic »,
    « 1500 SILVERADO », « 18 Pirelli ») */
function capitalised(x: Text, c: Civic): number {
  const a = after(x, c);
  if (!a || a.comma || c.digits < 2 || c.minutes) return -1;
  if (!c.lead && (c.year || c.numLead || c.highway || (c.prevUp && !!c.prev && !LEADS.has(c.prev)))) return -1;
  let k = a.j, words = 0, end = -1;
  while (k < x.T.length && words < 3) {
    const t = x.T[k];
    if (words > 0 && isDirection(x, k)) { end = endOf(x, k); break; }
    // « la 40 Est » is a highway's direction, no street
    if (!(t.cap || (t.caps && letters(t.w) >= 4)) || NOT_STREET.has(t.w) || STOP.has(t.w) || (!words && (DIRECTION.has(t.w) || (!c.lead && CARS.has(t.w)) || SHOP.has(t.w)))) break;
    const q = runEnd(x, k);
    words++; end = endOf(x, q);
    if (gap(x, q) !== 'space') break;
    k = q + 1;
  }
  return end;
}

/** a street address's place in a text */
export interface Span { start: number; end: number }
/** every street address of a text (civic number, street, direction; not the apartment nor the town), in order, joined
    when they touch. The scrub replaces them by « [adresse] »; the card's address box (words.ts) starts from them */
export function addressSpans(text: string): Span[] {
  const x = read(String(text ?? ''));
  const found: Span[] = [];
  for (let i = 0; i < x.T.length; i++) {
    const c = civicAt(x, i);
    if (!c) continue;
    // after « camion / truck / van / job / équipe / voiture / unité », a number of 1 or 2 digits is that vehicle's or that
    // job's unless a street TYPE follows (ERRATA 21: « camion 2 Denis », « job 14 Lavoie »; « camion 2 rue Fleury » is one)
    const end = c.digits <= 2 && !c.lead && VEHICLE_WORDS.has(c.prev ?? '') ? Math.max(frenchTyped(x, c), englishTyped(x, c), numbered(x, c))
      : Math.max(onFile(x, c), region(x, c), frenchTyped(x, c), englishTyped(x, c), prefixed(x, c), saintName(x, c), afterLead(x, c), directed(x, c), capitalised(x, c), numbered(x, c));
    if (end > c.start) found.push({ start: c.start, end });
  }
  return merged(found);
}
/** spans in order, joined when they touch */
function merged(found: readonly Span[]): Span[] {
  const out: Span[] = [];
  for (const s of [...found].sort((a, b) => a.start - b.start)) {
    const l = out[out.length - 1];
    if (l && s.start <= l.end) l.end = Math.max(l.end, s.end);
    else out.push({ ...s });
  }
  return out;
}

/* ———— the streets of our own files (rule 1): their names only, kept by the server's instance (streets.ts) ———— */

/** street names on file: first word → names (each a list of words, longest first) */
const KNOWN = new Map<string, string[][]>();
let knownCount = 0;
/** more than this many street names is no garage's: the rest is not kept */
const KNOWN_MAX = 20_000;
const UNIT_WORDS = set('app appt apt appartement suite unite unit logement bureau');

/** the street of an address of our files, as words (folded, « St » = « Saint »): no civic number, type, « de / du / de la
    / des / d' », direction, apartment nor town; null when it holds no street (a town alone, « route 132 », a word too
    short, a month or a make) */
export function streetCore(address: string | null | undefined): string[] | null {
  const x = read(String(address ?? ''));
  let k = 0, civic = false, typed = false;
  while (k < x.T.length && /^\d/.test(x.T[k].w)) { k++; civic = true; }
  if (civic && x.T[k] && /^[a-d]$/.test(x.T[k].w) && raw(x, k - 1) === '-') k++;
  if (x.T[k] && (FR_TYPE.has(x.T[k].w) || EN_TYPE.has(x.T[k].w)) && x.T[k + 1] && gap(x, k) !== 'comma') { k++; typed = true; }
  const p = skipPrefix(x, k);
  k = p;
  const words: string[] = [];
  for (; k < x.T.length; k++) {
    const w = x.T[k].w;
    if (UNIT_WORDS.has(w) || /^\d/.test(w)) break;
    if (words.length && (DIRECTION.has(w) || DIR_LETTER.has(w) || (EN_TYPE.has(w) && civic))) break;
    words.push(saint(w));
    const g = gap(x, k);
    if (g !== 'join' && g !== 'space') break;
  }
  if (!(civic || typed) || !words.length || letters(words.join('')) < 3) return null;
  const w0 = words[0];
  if (w0 === 'de' || w0 === 'du' || w0 === 'des') return null;
  // one word: never a small word, a month, a unit nor a type alone; a make that is a street on our files counts (« avenue
  // Lincoln »: the bare reading still takes « 2012 Lincoln », « 3 Lincoln » for a car, `bareRefused`). Several words: the
  // name whole, whatever its first word (« rue Notre-Dame », « boulevard Le Corbusier »: ERRATA 18, A1)
  if (words.length === 1 && (STOP.has(w0) || NOT_STREET.has(w0) || FIRST_NOT.has(w0) || FR_TYPE.has(w0) || EN_TYPE.has(w0))) return null;
  if (words.length > 1 && words.every((x) => COMMON.has(x) || DENY.has(x) || ADJ.has(x) || ARTICLE.has(x))) return null;
  return words;
}
function addCore(words: string[]): boolean {
  const list = KNOWN.get(words[0]) ?? [];
  if (list.some((l) => l.length === words.length && l.every((w, i) => w === words[i]))) return false;
  list.push(words);
  list.sort((a, b) => b.length - a.length);
  KNOWN.set(words[0], list);
  knownCount++; knownNear = null;
  return true;
}
/** adds the streets of these addresses (customers', jobs', trucks' starts); « De Lorimier » is also « Delorimier »;
    returns how many new names */
export function addKnownStreets(addresses: Iterable<string | null | undefined>): number {
  let added = 0;
  for (const a of addresses) {
    if (knownCount >= KNOWN_MAX) break;
    const core = streetCore(a);
    if (!core) continue;
    if (addCore(core)) added++;
    // « avenue De Lorimier » is written « 2100 delorimier » too
    const f = fold(String(a ?? ''));
    if (core.length === 1 && new RegExp(String.raw`(?:^|[^\p{L}])(?:de|du)[ \t]+${core[0]}(?![\p{L}])`, 'u').test(f)) {
      const glued = (/(?:^|[^\p{L}])du[ \t]+/u.test(f) ? 'du' : 'de') + core[0];
      if (addCore([glued])) added++;
    }
  }
  return added;
}
/** the streets of our files are exactly these from now on (the tests; streets.ts starts from an empty set); returns how
    many names */
export function setKnownStreets(addresses: Iterable<string | null | undefined>): number {
  KNOWN.clear(); knownCount = 0; knownNear = null;
  addKnownStreets(addresses);
  return knownCount;
}
/** how many street names are known */
export const knownStreets = (): number => knownCount;
/** the longest street of a list (on file, of the region) that starts at token k: the index of its last token, or -1; its
    words joined by spaces or dashes only (« saint-laurent », « cote des neiges ») */
function matchIn(list: ReadonlyMap<string, string[][]>, x: Text, k: number): number {
  const t = x.T[k];
  if (!t) return -1;
  for (const core of list.get(saint(t.w)) ?? []) {
    let j = k, ok = true;
    for (let n = 0; n < core.length; n++, j++) {
      if (!x.T[j] || saint(x.T[j].w) !== core[n] || (n > 0 && !['space', 'join'].includes(gap(x, j - 1)))) { ok = false; break; }
    }
    if (ok) return j - 1;
  }
  return -1;
}

/* ———— the streets of the region (rule 3, errata 13): data/region-streets.ts, loaded once per instance by region.ts ———— */

/** the region's street names: first word → names (each a list of words, longest first) */
const REGION = new Map<string, string[][]>();
let regionCount = 0;
/** the region's streets are exactly these from now on: one folded name a line (data/region-streets.ts `REGION_STREETS`;
    a line read again the way a text is read, so a hand-made list works too); returns how many names */
export function setRegionStreets(lines: string): number {
  REGION.clear(); regionCount = 0; regionNear = null;
  for (const line of String(lines ?? '').split('\n')) {
    const w = (fold(line).match(/[\p{L}\p{N}]+/gu) ?? []).map(saint);
    if (!w.length) continue;
    const list = REGION.get(w[0]);
    if (list) list.push(w); else REGION.set(w[0], [w]);
    regionCount++;
  }
  for (const list of REGION.values()) if (list.length > 1) list.sort((a, b) => b.length - a.length);
  return regionCount;
}
/** how many street names of the region are known */
export const regionStreets = (): number => regionCount;

/** a unit-civic alone (« #3-1401 »); an apartment alone (« app 3 ») is the fourth layer's (ERRATA 30: « app [n°] ») */
const UNIT_CIVIC = /#\d{1,5}[ \t]?[-–][ \t]?\d{1,6}(?![\w])/g;

/** the patterns before the addresses, in their order: a link before anything inside it, a phone before a coordinate reads
    « 555.1234 », a position before its decimals read as digits, a postal code (any spacing, any case) */
const BEFORE: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(?:https?:\/\/|www\.)\S+/gi, '[lien]'],
  [/\S*(?:client\.html|#(?:t|suivi|invite)=)\S*/gi, '[lien]'],
  // a JWT (its middle part may be short)
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[lien]'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[courriel]']
];
/** ERRATA 32: a phone number in any spelling — a run of digits with at most 3 signs (neither letters nor digits) between two
    of them, holding exactly 10 digits, or 11 starting with 1 (« 514 555-1234 », « (514) 555-1234 », « 51 45 55 12 34 », « 5 1 4 5
    5 5 1 2 3 4 », « 514//555 1234 », « 514⏎555-1234 », « 514, 555 1234 »); in a longer run, the groups in a row that make one; a
    « + » or « ( » before it and its extension after it (« poste 22 », « x22 ») go with it; its groups a phone's (`phoneShape`);
    never starting inside a code (« z33 », « P0420 »).
    Never a run with a time's « : » in it (« 17/12/2026 9:30 ») */
/** the ways a phone's 10 digits are grouped (after its « 1 »): whole, 3-7, 3-3-4, 3-3-2-2, 6-4, or dictated digit by digit or
    in pairs (never a list of days or counts joined by commas: « 12, 13, 14, 15, 16 »); never a model, a year and a mileage
    in a row (« Sprinter 2500 2018, 3,0 L », « Civic 2014, 187000 km »: groups 4-4-1-1, 4-6) */
function phoneShape(groups: readonly string[], run: string): boolean {
  const g = groups.length > 1 && groups[0] === '1' && groups.join('').length === 11 ? groups.slice(1) : groups;
  const shape = g.map((x) => x.length).join('-');
  if (['10', '3-7', '3-3-4', '3-3-2-2', '6-4', '11', '4-3-4'].includes(shape)) return true;
  return g.every((x) => x.length <= 2) && !(groups.length > 2 && /,/.test(run));
}
const PHONE_RUN = /((?:\+[ ]?|\()?(?<![\p{L}\p{N}])\d(?:[^\p{L}\p{N}]{0,3}\d)*\)?)((?:[ ]*(?:poste|post\.|ext\.?|x|#)[ ]*\d{1,6})?)/giu;
/** is this piece of a run (its groups of digits) a phone: 10 digits, or 11 starting with 1, grouped as a phone, no time in it */
const isPhone = (piece: string, groups: readonly string[]) => {
  const digits = groups.join('');
  return (digits.length === 10 || (digits.length === 11 && digits[0] === '1')) && !piece.includes(':') && phoneShape(groups, piece);
};
function phones(s: string): string {
  return s.replace(PHONE_RUN, (all: string, run: string, ext: string) => {
    const groups = run.match(/\d+/g) ?? [];
    if (isPhone(run, groups)) return '[téléphone]';
    // a longer run (« camion 2 514 555 12 34 », « (z33) 514 555 12 34 »): the groups in a row that make one
    const at = [...run.matchAll(/\d+/g)].map((m) => ({ s: m.index!, e: m.index! + m[0].length, g: m[0] }));
    let out = '', from = 0;
    for (let i = 0; i < at.length; i++) {
      for (let j = i; j < at.length; j++) {
        const piece = run.slice(at[i].s, at[j].e), gs = at.slice(i, j + 1).map((x) => x.g);
        if (gs.join('').length > 11) break;
        if (isPhone(piece, gs)) { out += run.slice(from, at[i].s) + '[téléphone]'; from = at[j].e; i = j; break; }
      }
    }
    return from ? out + run.slice(from) + ext : all;
  });
}
/** after the phones: a coordinate (a time's seconds « 14:02:33.1234 » stay); a postal code (ERRATA 32: letter-digit-letter,
    then at most 3 signs with any spaces around them, then digit-letter-digit, any case, letters glued before or after:
    « H2X 1Y4 », « h2x1y4 », « H7N  -  5H9 », « H2G/2P3 », « H2G_2P3 », « h2g2p3qc », « MontréalH2G 2P3 », « QCH3N1T5 »; its first
    half spaced (« H 2 G ») only when no letter is glued before it: « app 4 h2l3c7 » is « app 4 » then the code) */
const BEFORE_AFTER_PHONES: ReadonlyArray<readonly [RegExp, string]> = [
  // (40 to 180 in absolute value, as `looksLikePosition`: « Brembo 09.9772.11 » is a part number, round 7)
  [/(?<![\d:.])-?(?:[4-9]\d|1[0-7]\d|180)\.\d{4,}/g, '[position]'],
  [/(?:(?<![\p{L}\p{N}])[ABCEGHJ-NPRSTVXY] ?\d ?[ABCEGHJ-NPRSTV-Z]|(?<!\p{N})[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z])(?:\s*[^\p{L}\p{N}\s]){0,3}\s*\d ?[ABCEGHJ-NPRSTV-Z] ?\d(?!\p{N})/giu, '[code postal]'],
  // ERRATA 37: a lone local half (digit-letter-digit, « 2P3 »): never « 4x4 », « 2x4 »
  [/(?<![\p{L}\p{N}])\d[ABCEGHJ-NPRSTVWYZ]\d(?![\p{L}\p{N}])/giu, '[code]']
];
/** a local number « 555-1234 », « 555 1234 »: never a model's number then its year (« Lexus RX 350 2015 », « Ford F-250
    2017 », « Transit 250 2019 »: ERRATA 18, A8) */
const LOCAL = /(?<![\w.,])\d{3}[ \t.\-–—‒]\d{4}(?!\w)/g;
function localPhone(s: string): string {
  return s.replace(LOCAL, (m: string, at: number) => {
    const before = s.slice(Math.max(0, at - 40), at);
    const word = /(?:^|[^\p{L}\p{N}])([\p{L}][\p{L}\p{N}]*)[ #:]+$/u.exec(before)?.[1] ?? '';
    const f = fold(word);
    // a part's number after a parts brand or a part word (« Denso 280-0367 », « pièce # 280-0367 »: round 7)
    if (PART_BRANDS.has(f) || PART_WORDS.has(f)) return m;
    if (!yearLike(m.slice(-4)) || !/^\d{3} \d{4}$/.test(m)) return '[téléphone]';
    if (/(?:^|[^\p{L}])[A-Za-z]{1,3}-$/u.test(before)) return m;
    return /^[A-Z]{1,3}\d?$/.test(word) || MAKES.has(f) || MODELS.has(f) || MORE_MODELS.has(f) ? m : '[téléphone]';
  });
}
/** after the addresses: the unit-civics left, a local number (`localPhone`), any long run of digits (7 and more) */
const AFTER: ReadonlyArray<readonly [RegExp, string]> = [
  [UNIT_CIVIC, '[adresse]'],
  [/(?<!\w)\d{7,}(?!\w)/g, '[téléphone]']
];
/** the unit right after a street (« 4501 rue Ontario Est #204 », « … Ouest bureau 2300 », « McGill College Ave., Suite
    1100 », « local 4 », « unité 5 », « porte 2 »), read in the folded text: it goes with the street (fix3 A5) */
const UNIT_TAIL = /^(?:[ \t]*,)?[ \t]*(?:#[ \t]?\d{1,5}[a-z]?|(?:appartement|apartment|appt|app|apt|unite|unit|suite|ste|bureau|bur|local|logement|porte|door|condo|chambre)\.?[ \t]*(?:#|no\.?|n°)?[ \t]*\d{1,5}[a-z]?)(?![\p{L}\p{N}])/u;
/** each span with the unit that follows it */
export function withUnits(text: string, spans: readonly Span[]): Span[] {
  const f = fold(text);
  return merged(spans.map((sp) => {
    const m = UNIT_TAIL.exec(f.slice(sp.end));
    return m ? { start: sp.start, end: sp.end + m[0].length } : { ...sp };
  }));
}

/** the text with each span replaced by a word */
function replaceSpans(s: string, spans: readonly Span[], word: string): string {
  let out = '', at = 0;
  for (const sp of spans) { out += s.slice(at, sp.start) + word; at = sp.end; }
  return out + s.slice(at);
}

/** a run of 20+ `[A-Za-z0-9_-]` is a link's token or a secret (base64, hex, a JWT's parts) when it holds a digit, an
    underscore or a lower case letter right before an upper case one; a long hyphenated name stays (« Saint-Jean-sur-
    Richelieu »), and so does a uuid (the ids the model passes back to the tools: reading one needs the person's rights) */
const TOKEN = /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])/g;
function token(run: string): string {
  if (UUID.test(run)) return run;
  return /\d|_|[a-z][A-Z]/.test(run) ? '[lien]' : run;
}

/** a uuid standing alone (not glued to a longer run): the ids the model passes back to the tools */
const UUID_IN = /(?<![A-Za-z0-9_-])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![A-Za-z0-9_-])/gi;
/** a uuid's stand-in while the rules run: private-use characters no rule reads as a digit, a letter or a space (a link's
    `\S*` still swallows it, so a uuid inside a link goes with the link) */
const KEPT = /([-])/g;

/* ———————————— the FOURTH layer, NET 1 (ERRATA 18, 21, the lead's principle of round 6: ERRATA 26–30, 34; round 7: 37–41) ————
   Recognising every street will always miss some (a name that starts like a common word, a make or a colour that is a
   street, a misspelled street, a street of no list, the street said in another sentence). An address needs its civic
   number AND its street: net 1 (here) guards the number, net 2 (`mentionsIn`, below) the street — a leak needs both nets
   to fail. LAST, on every free text going to Meta, after the three street layers, a number's fate depends on:
   (1) a CLOSED context right next to it that says what it is (`explained`, the one place that decides « explained »);
   (2) a street right after it (`streetAfter`, the one place that decides « a street is near »): the next word, or the word
       after ONE word that may stand between a civic number and its street, whatever spaces, line breaks, signs or emoji
       stand between: a street type with its name, a street on file, ANY name of the region's list — makes, models, brands,
       colours and common words included —, or a near-match of one (one edit, Damerau, never a word of the language:
       `nearStreet`). It ALWAYS beats (1), but for closed exceptions (`spared`: a day before a month, a car's year, a count
       of cars, brands or colours).
   ERRATA 31 (a street named in the text hid its loose small numbers) is WITHDRAWN (round 7): net 2 hides the street.
   The rules (`hiddenWhy`):
   - a street's name glued to the number (« 14papineau », a typo of 7 letters and more) → « [n°] »;
   - a unit before a number (« app / appt / apt / appart / appartement / logement / log / unité / unit / suite / local /
     bureau / porte / condo / chambre », « no / n° / numéro / num / # / : » between allowed) → « [n°] », always (ERRATA 30;
     a glued unit word is split by `normalise`, ERRATA 37);
   - a lead that says where someone lives (« j'habite », « adresse », « reste » in any form but « il reste N », « I live at »)
     → « [n°] » whatever follows (but a measure, a currency, a month that is no street, « à payer »); « je suis à / on est à /
     c'est à / chez nous à » + a number → « [n°] » unless money, a unit, a date or a count (ERRATA 38);
   - a street right after it → « [n°] », but `spared`;
   - 3 to 5 digits: « [n°] » unless (1) explains it (ERRATA 21: DEFAULT-DENY); a 24-hour time only with no street within 3
     words after it and no street mention in the text (ERRATA 38);
   - 1 or 2 digits: « [n°] » when a word follows it (on the same line or after line breaks) and nothing in (1) explains it
     (ERRATA 27a; a count agrees, ERRATA 37); a weak lead (« au », « c'est le ») before it with nothing after → « [n°] »; a
     text that is ONLY « le / au / # / n° / no / numéro / number » and that number, or the number alone → « [n°] » whatever
     explains it (ERRATA 42 P2, round 8).
   Round 8 (ERRATA 43, 44): « reste N » is money only in a text holding a money word; a unit word and ONE letter hides the
   letter (« app B »); `priceWin`'s closed contexts (a range of days, an hour said in words, a 24-hour time beside a word of
   time, a part's code, a price asked), each under the veto.
   Round 9 (ERRATA 47 R2, 48): the words that name a civic hide the number after them (`CIVIC_WORDS`); « apartment /
   apartamento / departamento / apto / apartman » are units; a bare day, a range of days or « N qui » before a house word
   (`HOUSE`, within 6 words) is where someone lives; after « au / à / chez / sur / at » (`placeBefore`) no service's price and
   no price asked; « dólares / reais / pesos » are money; a lone text « número / c'est / it's / at » + N hides N.
   A word list made to keep a NAME (the deny list) never keeps a number. The card's address box (words.ts) is not this
   layer: it reads the card's own words from the person's raw texts (§12). */

/** a currency after a number (« 1250 $ », « 800 dollars », « 40 piasses », « 350 tx ») */
const CURRENCY = set('dollars dollar piasses piasse piastres piastre balles bucks cad usd cennes tx taxes tax ' +
  // ERRATA 48 (round 9): Spanish and Portuguese money words (« ¿80 o 100 dólares? »), never a street
  'dolares reais pesos');
/** after « de » right after a number, money (« 150 de pièces », « 120 de main-d'oeuvre », « 300 de rabais », « 100 de plus ») */
const MONEY_DE = set('pieces piece main rabais reduction plus moins depot acompte pourboire taxes taxe frais credit travail labour labor');
/** a unit after a number (ERRATA 21's list, and what the shop measures: hp, psi, Ah, N·m, kg, mm, cm, ml, gal, hours,
    minutes; never « ch », which is also a street's type: « 400 ch du Coteau ») */
const UNITS = set(
  'km kms kilometres kilometre kilometers kilometer kmh mi miles mile l litres litre liters liter v volts volt a amp amps ampere amperes ' +
  'w watts watt cca lb lbs livres livre po pouces pouce pi pieds pied cc tr rpm hp psi ah nm kg mm cm ml gal gallons gallon ft inch inches ' +
  'h hr hrs heure heures hour hours min mins minute minutes sec secondes seconde seconds am pm kwh kw deg');
/** a single letter glued to a number that is a unit (« 1500w », « 12v », « 5l », « 4500h »), never a civic's letter */
const GLUED_UNIT = set('v l w h k');
/** said right before a price (ERRATA 21: payé, coûte, prix, total, montant, dépôt, facturé, chargé; ERRATA 34: what is owed,
    a balance, a deposit, a rate: reste, doit, dois, solde, balance, acompte, taux, tarif; and in English) */
const PRICE_WORDS = set(
  'paye payee payes payees payer coute coutent coutera couterait cout prix total montant depot facture facturee factures chargé charge chargee budget ' +
  'doit dois solde balance acompte taux tarif price cost costs paid deposit fee charged');
/** two words right before a price (ERRATA 34: « doit encore 240 », « taux horaire 125 ») */
const PRICE_PAIRS = set('doit:encore dois:encore taux:horaire');
/** said right after a price (ERRATA 34: « à 189 chacun », « 189 chaque », « 210 + pose », « 189 l'unité »; « unité » BEFORE a
    number is a unit, ERRATA 30) */
const PRICE_AFTER = set('chacun chacune chaque each pose l-unite');
/** a part's number follows these (ERRATA 34: « pièce / part / réf », « # » between allowed) */
const PART_WORDS = set('piece pieces part parts ref');
/** parts the shop names by their own number (round 7: « ampoule 9005 », « filtre 3614 », « bougie 3951 ») */
const PART_NOUNS = set('ampoule ampoules bulb bulbs filtre filtres filter filters bougie bougies plug plugs');
/** plurals of the shop's countable nouns that a 3-digit count may come before (« 120 jobs », « 300 clients ») */
const COUNTED_PLURAL = set('jobs clients clientes rendez-vous rdv factures soumissions estimations pneus vidanges inspections appels textos visites autos voitures camions');
/** the parts brands of ERRATA 34 (none is a street of the region: checked in scrub-backstop.test.ts) */
const PART_BRANDS = set('napa ngk bosch denso motorcraft acdelco mopar monroe moog raybestos akebono wix fram purolator champion autolite dayco gates');
/** a 24-hour time (« 1430 ») follows these (ERRATA 34: « vers / à / avant / après / entre / dès »; « à » with its accent) */
const TIME_BEFORE = set('vers avant apres entre des');
/** the units before a number, always hidden (ERRATA 30), and what may stand between (« no / n° / nº / numéro / num »);
    round 9 (ERRATA 47 R2): « apartment », and the Spanish, Portuguese and Turkish words (« apartamento », « departamento »,
    « apto », « apartman ») */
const UNIT_BEFORE = set('app appt apt appart appartement logement log unite unit suite local bureau porte condo chambre apartment apartamento departamento apto apartman apatman');
const UNIT_NO = set('no n numero num');
/** a document's noun (ERRATA 21: facture, soumission, estimation, commande, dossier, PO, réf; « bon » only in « bon de commande
    / bon de travail / bon no / bon n° / bon # »: ERRATA 29, « bon » alone is SMS for « ok ») */
const DOC_NOUNS = set('facture factures soumission soumissions estimation estimations commande commandes dossier dossiers po ref reference invoice invoices quote quotes estimate estimates order');
/** between a document's noun and its number (« facture no 1234 », « Réf. n° 7781 ») */
const DOC_NO = set('no n num');
/** before a year (« une 2018 Ford », « ma 2012 », « modèle 2019 », « en 2019 », « depuis 2019 ») */
const YEAR_WORDS = set('annee an modele model une un ma mon sa son my en depuis since');
/** a car's trim or version between its model and its year (« Silverado 2500 HD 2019 », « Civic Si 2012 ») */
const TRIMS = set('hd si gt gti xle sle slt lt ltz xlt xl awd fwd rwd quattro xdrive 4matic cross sport limited touring fe phev ev hybride');
/** models sold here that are in none of the lists above (the cars' words around a year) */
const MODELS_MORE = set(
  'niro ioniq bolt volt enclave encore envision trailblazer rio stinger qashqai rvr wrx taos gladiator renegade bronco maverick suburban ' +
  'aviator nautilus corsair camaro corvette challenger veloster passport echo tercel celica mazda3 mazda6 4runner chr crv hrv cooper ' +
  'mkx mkz isuzu');
/** a number after these is that vehicle's or that job's (« camion 2 Denis », « job 14 Lavoie »); « unité » is a unit
    (ERRATA 30) */
const VEHICLE_WORDS = set('camion truck van job equipe voiture');
/** what may stand between a civic number and its street (« 4550 b somerled », « 2160 sur cartier », « 12 bis rue … »; never
    English « in »: « December 17, in the afternoon ») */
const BETWEEN = set('bis ter sur dans on');
/** the mileage's words (« odomètre 134500 », « compteur : 98 750 ») */
const MILEAGE = set('odometre odo compteur kilometrage mileage odometer');
/** the cars' words around a year or a model's number: the makes, the models, the words whose numbers are listed (« rx »,
    « glc », « bmw »; of the single letters only Ford's « F » and « E ») */
const CAR_WORDS: ReadonlySet<string> = new Set([...MAKES, ...MODELS, ...MORE_MODELS, ...MODELS_MORE, 'f', 'e', ...Object.keys(MODEL_NUMBERS).filter((k) => k.length > 1)]);
/** a model's code (« X5 », « Q50 », « C300 », « XC90 », « RAV4 »), never a postal area (« H2X ») */
const CAR_CODE = (w: string) => /^[a-z]{1,3}\d{1,3}[a-z]?$/.test(w) && !/^[a-z]\d[a-z]$/.test(w) && !/^(?:app|appt|apt|log|unit)\d/.test(w);
/** a year (ERRATA 21: 1950–2039) */
const YEAR = /^(?:19[5-9]\d|20[0-3]\d)$/;
/** the words that count things after a number of 1 or 2 digits (ERRATA 18, 27a: « 4 pneus », « 3 rendez-vous », « 2 Toyota »):
    the shop's nouns, units, people, the cars' and the brands' names; an adjective may stand between (« 3 derniers jours ») */
const COUNT_NOUNS: ReadonlySet<string> = new Set([...COUNTED, ...SHOP, ...NOT_STREET, ...CARS, ...MODELS_MORE, ...MORE_MODELS]);
/** a list of counts: the words that join two of them (« 2 Golf et 1 Jetta », « 2 ou 3 jours »; ERRATA 26: « et », « , »,
    « + », « / », and their English and « ou / or ») */
const JOIN = set('et ou and or');
/** a date: a weekday before the day (« samedi 4 », « lundi le 12 ») */
const WEEKDAYS = set('lundi mardi mercredi jeudi vendredi samedi dimanche monday tuesday wednesday thursday friday saturday sunday mon tue wed thu fri sat sun');
/** a number that is referred to as a thing (« c'est le 3 qui est brisé »: ERRATA 20's weak-lead exception) */
const THING_AFTER = set('qui que qu dont');
/** ERRATA 47 R2 (round 9): the words of a house — a bare day or « N qui » that one follows within 6 words is where someone
    lives, never a date nor a thing (« le 12 avec la porte verte », « le 6 qui a le balcon bleu », « the 9 with the green
    door ») */
const HOUSE = set('porte portes balcon balcons maison garage entree escalier escaliers galerie sonnette duplex triplex bloc batisse immeuble cour ' +
  'door house porch balcony stairs building gate');
const houseAfter = (x: Text, n: Num) => x.T.slice(n.last + 1, n.last + 7).some((t) => HOUSE.has(t.w));
/** ERRATA 47 R2: the words that name a civic number right before it (« numéro civique 12 », « civique : 8 », « le numéro c'est
    9 », « mon numéro est 45 », « house number 12 », « street number 7 », « the number is 22 »): that number is the civic,
    hidden whatever follows (read in the folded text) */
const CIVIC_WORDS = /(?:^|[^\p{L}])(?:numero civique|no civique|civique|civic number|house number|street number|(?:le|mon) numero (?:c'? ?est|est)|(?:the|my) number is)[ \t:]*$/u;

/** a number as the backstop reads it: its tokens, its span, its digits (thousands joined), whether it is a decimal, its
    glued letters, round thousands */
interface Num { i: number; last: number; start: number; end: number; digits: number; value: string; decimal: boolean; tail: string; round: boolean }
/** what a number written in a code, a date, a time or a tire size is never: skipped whole */
const SKIP_AT: readonly RegExp[] = [
  // an ISO date, a moment (« 2026-12-17 », « 2026-12-10T14:02:00.123456+00:00 »)
  /^\d{4}-\d{2}-\d{2}(?:[t ]\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?:z|[+-]\d{2}(?::?\d{2})?)?)?(?![\p{L}\p{N}])/u,
  // a date in figures (« 17/12/2026 », « 2026/12/17 », « 17-12-2026 »)
  /^(?:\d{1,2}[/.-]\d{1,2}[/.-](?:19|20)\d{2}|(?:19|20)\d{2}\/\d{1,2}\/\d{1,2})(?![\p{L}\p{N}])/u,
  // a time (« 10:30 », « 14:02:33.1234 »)
  /^\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?![\p{N}])/u,
  // a tire size (« 225/65R17 », « 225/65 R17 », « 235/55ZR20 », « 225/65/17 »)
  /^\d{3}(?:\/\d{2}[ ]?(?:z?r|\/|-)?[ ]?| \d{2} (?:z?r ?)?)\d{2}(?![\p{N}])/u,
  // a number with a part starting with 0 (« 2026-0142 », « 2023-0412 »): a code, no civic number starts with 0
  /^\d{1,5}-0\d+(?![\p{L}\p{N}])/u
];
/** the number that starts at token i (null: no number to read there; `skip`: the last token passed) */
function numAt(x: Text, i: number): { n: Num | null; skip: number } {
  const t = x.T[i];
  const at = x.f.slice(t.s);
  for (const re of SKIP_AT) {
    const m = re.exec(at);
    if (m) {
      let j = i;
      while (j + 1 < x.T.length && x.T[j + 1].s < t.s + m[0].length) j++;
      return { n: null, skip: j };
    }
  }
  const m = /^(\d+)(\p{L}*)$/u.exec(t.w);
  // a code (« 10h30 », « 65r17 », « 5w30 »), glued to letters by a dash (« FL-910S », « F-150 », « GSi-6 »): never a civic
  // number
  if (!m || (i > 0 && raw(x, i - 1) === '-' && /\p{L}$/u.test(x.T[i - 1].w))) return { n: null, skip: i };
  let last = i, digits = m[1].length, value = m[1], decimal = false, tail = m[2], round = false;
  const nx = x.T[i + 1];
  if (!tail && nx) {
    const g = raw(x, i);
    if (g === '-' && /^\d{1,5}\p{L}?$/u.test(nx.w) && raw(x, i + 1) !== '-') {
      // « 3-2150 » (an apartment and its civic), « 1000-1500 $ » (a range): the second number decides, read whole
      last = i + 1; const mm = /^(\d+)(\p{L}?)$/u.exec(nx.w)!; value = mm[1]; digits = mm[1].length; tail = mm[2];
    } else if (g === '-' && /^[a-d]$/.test(nx.w) && gap(x, i + 1) !== 'join') {
      last = i + 1; tail = nx.w; // « 4500-A »
    } else if (g === ' ' && digits <= 3) {
      // a group of thousands (« 120 000 km », « 12 340 cavendish », « 1 234,56 $ »): one number (never the start of a tire
      // size, a time or a code: « 6 205/60R16 »)
      while (raw(x, last) === ' ' && /^\d{3}$/.test(x.T[last + 1]?.w ?? '') && !/^[/:-]/.test(raw(x, last + 1))) {
        last++; value += x.T[last].w; digits += 3; round = x.T[last].w === '000';
      }
    }
    while (/^[.,]$/.test(raw(x, last)) && /^\d+\p{L}{0,2}$/u.test(x.T[last + 1]?.w ?? '')) { last++; decimal = true; }
  }
  return { n: { i, last, start: t.s, end: x.T[last].e, digits, value, decimal, tail, round }, skip: last };
}
/** the word right after the number on the same line (glued, or after spaces: its first token), or a sign (« $ », « % »);
    « tx » for « + tx », « pose » for « + pose », « l-unite » for « l'unité », « nm » for « N·m » */
function rightAfter(x: Text, n: Num): string {
  if (n.tail.length >= 2 || GLUED_UNIT.has(n.tail)) return n.tail;
  const rest = x.f.slice(n.end, n.end + 16);
  const sign = /^[ ]*([$€%¢+])/.exec(rest);
  if (sign) return /^[ ]*\+[ ]*(?:tx|taxes|tax|tps|tvq)\b/.test(rest) ? 'tx' : /^[ ]*\+[ ]*pose\b/.test(rest) ? 'pose' : sign[1];
  if (/^[ ]*n[·.-]?m\b/.test(rest)) return 'nm';
  if (/^[ ]*[ap]\.m\./.test(rest)) return 'pm';
  if (/^[ ]*°/.test(rest)) return 'deg';
  if (gap(x, n.last) !== 'space' || !x.T[n.last + 1]) return '';
  const w = x.T[n.last + 1].w;
  // « 150 de pièces », « 120 de main-d'oeuvre », « 300 de rabais »
  if (w === 'de' && gap(x, n.last + 1) === 'space' && MONEY_DE.has(x.T[n.last + 2]?.w ?? '')) return 'de-money';
  // « 187000 au compteur », « 98 750 à l'odomètre »
  if (/^[ ]+(?:au|a|sur le|sur l'|a l')[ ]?(?:compteur|odometre|odo)\b/.test(rest)) return 'mileage';
  // « 189 l'unité »
  if (w === 'l' && raw(x, n.last + 1) === "'" && x.T[n.last + 2]?.w === 'unite') return 'l-unite';
  return w;
}
/** the token right before the number on the same line (spaces, « : », « - » or « # » between), or -1 */
function before(x: Text, n: Num, signs = /^[ :#-]*$/): number {
  const p = n.i - 1;
  return p >= 0 && signs.test(x.f.slice(x.T[p].e, n.start)) ? p : -1;
}
/** the token at k is the accented « à » (not « a », the verb « avoir ») */
const accentedA = (x: Text, k: number) => x.T[k]?.w === 'a' && /^[àÀ]$/.test(x.o.slice(x.T[k].s, x.T[k].e));
/** a street type at k with its name after it (« rue Fleury », « ch. du Coteau », « route 132 »; never « 1 place libre »,
    « 3 h 30 de route », « 400 ch de puissance », « la rue est bloquée », « à côté de la maison ») */
function typedAt(x: Text, k0: number): boolean {
  let k = skipPrefix(x, k0);
  if (ARTICLE.has(x.T[k]?.w ?? '') && gap(x, k) === 'space') k++;
  const t = x.T[k];
  if (!t || !FR_TYPE.has(t.w) || k + 1 >= x.T.length || sideNotHill(x, k)) return false;
  const g = gap(x, k), dotted = x.f[t.e] === '.';
  if (g !== 'space' && g !== 'line' && !(g === 'join' && dotted)) return false;
  if (NEEDS_DOT.has(t.w) && !dotted) return shortTyped(x, k + 1);
  const p = skipPrefix(x, k + 1), nn = x.T[p];
  if (!nn) return false;
  // « route 132 » after a civic number (« 245 route 132 »), never « 41 de l'autoroute 20 », « 2 km de la route 132 »
  if (/^\d/.test(nn.w)) return NUMBERED.has(t.w) && k === k0;
  return nameTok(nn) && letters(nn.w) >= 2 && !FIRST_NOT.has(nn.w) && !DE_NOT.has(nn.w) && !DIRECTION.has(nn.w);
}
/** « côté » (a side) folds to « cote » (a street type, a street of the region: « Côte-des-Neiges »): written with its last
    accent it is no street */
const sideNotHill = (x: Text, k: number) => x.T[k].w === 'cote' && /[éÉ]$/.test(x.o.slice(x.T[k].s, x.T[k].e));

/* ———— (2) « a street is near » ———— */

/** a street that starts at token k, for the number decisions: `typed` (a type and its name, French or English), `onFile`
    (a street of our files), `deny` (the name is ONE word of the deny list: what kind), `near` (one letter off: ERRATA 27b);
    `k` its first token, `end` its last */
interface Street { k: number; end: number; typed: boolean; onFile: boolean; near: boolean; deny: 'car' | 'brand' | 'colour' | 'other' | null }
/** the deny list's kind of a name of ONE word: a make or a model, a tire or a parts brand, a colour, another word (a shop
    word, a unit, a month, a direction); null: not in the deny list */
function denyKind(name: string): Street['deny'] {
  if (MAKES.has(name) || MODELS.has(name) || MORE_MODELS.has(name) || MODELS_MORE.has(name)) return 'car';
  if (BRANDS.has(name)) return 'brand';
  if (COLORS.has(name)) return 'colour';
  return DENY.has(name) ? 'other' : null;
}
/** is there a street at token k (ERRATA 26, 27b): a street type and its name (« rue Fleury », « elm st »); else, past « de / du
    / des / d' / de la / l' », a street of our files or ANY name of the region's list, whole (deny list included); else a
    near-match of one */
function streetAt(x: Text, k: number): Street | null {
  const t = x.T[k];
  if (!t || !/^\p{L}/u.test(t.w)) return null;
  if (typedAt(x, k)) return { k, end: k, typed: true, onFile: false, near: false, deny: null };
  // « 55 elm st », « 12 Oak Drive »: a name then its English type
  if (nameTok(t) && gap(x, k) === 'space' && EN_TYPE.has(x.T[k + 1]?.w ?? '') && !EN_LOOSE.has(x.T[k + 1].w) && gap(x, k + 1) !== 'join') {
    return { k, end: k + 1, typed: true, onFile: false, near: false, deny: null };
  }
  const p = skipPrefix(x, k);
  if (!x.T[p] || sideNotHill(x, p)) return null;
  const mk = matchIn(KNOWN, x, p), mr = matchIn(REGION, x, p), m = Math.max(mk, mr);
  if (m >= 0 && gap(x, m) !== 'join') {
    const words = x.T.slice(p, m + 1).map((w) => saint(w.w));
    return { k: p, end: m, typed: false, onFile: mk >= 0 && mk >= mr, near: false, deny: words.length === 1 ? denyKind(words[0]) : null };
  }
  return nearStreet(x, p) ? { k: p, end: runEnd(x, p), typed: false, onFile: false, near: true, deny: null } : null;
}
/** the street within 2 words after token `last` (ERRATA 26): the next word, whatever spaces, line breaks, signs or emoji
    stand between, or the word after ONE word that may stand between a civic number and its street (a civic's letter « 4550
    b », « 4500 A », « bis / ter », « sur / dans / on / in »; « de / du / la » are read with the street) */
function streetAfter(x: Text, last: number, digits: number): Street | null {
  if (/^[ ]*[$€¢%°]/.test(raw(x, last))) return null;
  let k = last;
  for (let w = 0; w < 2; w++) {
    k++;
    const t = x.T[k];
    if (!t || /^\d/.test(t.w)) return null;
    const s = streetAt(x, k);
    if (s) return s;
    const letter = /^[b-g]$/.test(t.w) || (t.w === 'a' && digits >= 3 && !accentedA(x, k));
    if (!(letter || BETWEEN.has(t.w))) return null;
    k = runEnd(x, k);
  }
  return null;
}

/* ———— near-matches (ERRATA 27b): one letter off a street's name, for the number decisions only (never to scrub a name) ———— */

/** a name squeezed for the near-match: « st / ste / saint / sainte » alike, no space, dash or apostrophe, doubled letters
    collapsed (« Bellechasse » = « belechase », « Sainte-Catherine » = « stcatherine ») */
const squeeze = (words: readonly string[]) => words.map((w) => (/^(?:saint|sainte|st|ste)$/.test(w) ? 'st' : w)).join('').replace(/[^\p{L}\p{N}]/gu, '').replace(/(\p{L})\1+/gu, '$1');
/** the names of a list squeezed, by length and first two letters, and by length and last two letters: a name one edit away
    from a word keeps either its first two or its last two letters */
type NearIndex = Map<string, string[]>;
function nearIndex(list: ReadonlyMap<string, string[][]>): NearIndex {
  const idx: NearIndex = new Map();
  const add = (key: string, s: string) => { const l = idx.get(key); if (l) l.push(s); else idx.set(key, [s]); };
  for (const names of list.values()) {
    for (const words of names) {
      const s = squeeze(words);
      if (s.length < 4) continue;
      add(`${s.length}<${s.slice(0, 2)}`, s);
      add(`${s.length}>${s.slice(-2)}`, s);
    }
  }
  return idx;
}
/** at most one edit (a letter added, dropped or changed, or two neighbours swapped) between a and b */
function oneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  // ERRATA 38: two neighbouring letters swapped count as one edit (Damerau: « beaubein »)
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}
let regionNear: NearIndex | null = null, knownNear: NearIndex | null = null;
/** the words the scrub knows by their spelling (its own closed lists: small words, units, months and days, money, counts,
    states, the shop's nouns, makes, models, brands, colours, towns…): a word written exactly as one of them is that word,
    never a misspelled street (« place » is no « plage », « matin » no « Martin », « Laramie » no « Laramée ») — an exact
    street of the region still counts (« rouge », « golf »: `streetAt`) */
/** everyday words of the garage's texts that are in none of the lists above (verbs and their participles, nouns of the work,
    of a place in a car, of time; English's small words): never a near-match either (« à faire » is no « Faite », « à poser »
    no « Poste », « 18-2271 arrivée » no « Larivée ») */
const EVERYDAY = set(
  'faire fait faits faite faites fera ferait poser pose posee posees poses payer paye payee payes payees changer change changee changes ' +
  'verifier verifie verifiee commander commande commandee commandees commandes prevoir prevu prevue prevus arriver arrive arrivee ' +
  'arrivees arrives passer passe passee passes venir vient viens venu venue aller va vont alle allee appeler appelle appele rappeler ' +
  'rappel rappels rappelle texter livrer livre livree reparer repare reparee installer installe installee remplacer remplace nettoyer ' +
  'nettoye rouler roule freiner freine demarrer demarre suffire suffit vendre vendu vendue vendus decaler decale decalee etre etait ' +
  'etaient sera serait ete avoir avait ont eu fermer ferme fermee ouvrir ouvert ouverte finir fini finie mettre mis mise prendre pris ' +
  'prise prises donner donne donnee laisser laisse rester reste dire dit voir vu attendre attend attente pouvoir peut peux savoir sais ' +
  'sait vouloir veut veux devoir faut sonner sonne sortir sorti entrer entre tourner tourne tournant tournee tournees regarder recu ' +
  'recus recue recues manque manquant marche marcher coute couter garder garde ramasser ramasse chercher cherche ' +
  'date dates fuite fuites flotte flottes taille tailles rangee rangees trou trous bidon bidons visa recall stock delai delais priorite ' +
  'gauche droite droit milieu fond devant derriere dessus dessous interieur exterieur bruit bruits voyant voyants moteur moteurs ' +
  'transmission essieu suspension direction alignement diagnostic diag garantie chose choses journee aujourd ' +
  // the car's parts the 50 000 words miss (ERRATA 39, measured on verify6's near6.out: « Pièce 18-2271 cardan »)
  'cardan cardans biellette biellettes hayon hayons rotule rotules moyeu moyeux corrode corrodee corrodes etrier silencieux catalyseur freon ' +
  'est elle il ils sont have has had was were will would could should does did done about after before again your what which who ' +
  'where why how there their them then than been being into over under also only just very');
const VOCABULARY: ReadonlySet<string> = new Set([...EVERYDAY, ...STOP, ...NOT_STREET, ...FIRST_NOT, ...DE_NOT, ...CARS, ...SHOP, ...COLORS, ...TOWNS,
  ...SAID, ...COUNTED, ...DONE, ...ADJ, ...LINK, ...DIRECTION, ...UNITS, ...CURRENCY, ...MONEY_DE, ...PRICE_WORDS, ...DOC_NOUNS, ...TRIMS,
  ...MODELS_MORE, ...MORE_MODELS, ...WEEKDAYS, ...MILEAGE, ...VEHICLE_WORDS, ...LEADS, ...SPEC_LEADS, ...HIGHWAY_LEADS, ...UNIT_BEFORE,
  ...PART_WORDS, ...PART_BRANDS, ...PRICE_AFTER, ...THING_AFTER, ...JOIN]);
/** ERRATA 39: the 50 000 most frequent words of French and of English (data/vocabulary.ts, folded as `fold` reads them) */
const FRENCH: ReadonlySet<string> = new Set(VOCABULARY_FR.split('\n').filter(Boolean));
const ENGLISH: ReadonlySet<string> = new Set(VOCABULARY_EN.split('\n').filter(Boolean));
/** a word of the language (folded): one of the 50 000 most frequent French or English words, or one of the scrub's own
    lists — never a near-match of a street (ERRATA 39; an exact street still counts) */
const inLists = (w: string): boolean => FRENCH.has(w) || ENGLISH.has(w) || VOCABULARY.has(w);
/** … or the feminine or the plural of one (« stationnée », « rouillées » — the list holds « stationné », « rouillé »: measured
    on verify6's near6.out) */
export const everyday = (w: string): boolean => inLists(w) || (w.length >= 5 && ((/[esx]$/.test(w) && inLists(w.slice(0, -1))) || (/es$/.test(w) && inLists(w.slice(0, -2)))));
/** the word (a run of joined tokens; « saint / st » with the next word) at k is a near-match of a street of the region or of
    our files (ERRATA 27b): squeezed, at most one edit from a name, the longer of the two of 5 letters or more (« cartie »,
    « belechasse », « viaux », « sommerled », « normanvile »), and no word of the scrub's own vocabulary */
function nearStreet(x: Text, k: number): boolean {
  let e = runEnd(x, k);
  const words = x.T.slice(k, e + 1).map((t) => t.w);
  if (everyday(runText(x, k, e)) || (everyday(words[0]) && !/^(?:saint|sainte|st|ste)$/.test(words[0]))) return false;
  if (/^(?:saint|sainte|st|ste)$/.test(words[0]) && words.length === 1 && gap(x, e) === 'space' && x.T[e + 1] && /^\p{L}/u.test(x.T[e + 1].w)) {
    e = runEnd(x, e + 1);
    words.push(...x.T.slice(k + 1, e + 1).map((t) => t.w));
  }
  return nearName(words);
}
/** the words (squeezed) are one edit from a street of the region or of our files, the longer of the two of 5 letters or more */
function nearName(words: readonly string[]): boolean {
  const q = squeeze(words);
  if (q.length < 4 || !/^\p{L}+$/u.test(q)) return false;
  if (!regionNear && REGION.size) regionNear = nearIndex(REGION);
  if (!knownNear && KNOWN.size) knownNear = nearIndex(KNOWN);
  for (const idx of [regionNear, knownNear]) {
    if (!idx) continue;
    for (let n = q.length - 1; n <= q.length + 1; n++) {
      if (Math.max(n, q.length) < 5) continue;
      for (const key of [`${n}<${q.slice(0, 2)}`, `${n}>${q.slice(-2)}`]) {
        if ((idx.get(key) ?? []).some((s) => oneEdit(q, s))) return true;
      }
    }
  }
  return false;
}

/* ———— NET 2 (ERRATA 36, round 7): a street MENTION becomes « [rue] » — `mentionsIn`, the ONE place that decides « is this
   a street mention » ————
   A leak needs a civic AND its street. Net 1 (the number rules, below) guards the number; net 2 guards the street: a
   mention of a street is hidden, so a leak needs both nets to fail at once. Towns never (a town is the area, §12, sent). A
   mention is, a closed list:
   (a) a street type and its name, as the street layers read them (« rue des Érables », « boul. Saint-Laurent », « Elm
       Street », « Oak Drive »; « Quelle rue? Lajeunesse »: a type, « ? » or « : », a capitalised name); with its civic or its
       unit attached it was « [adresse] » already;
   (b) a street name ON FILE that is no everyday word (`everyday`, ERRATA 39), anywhere; an everyday one only under (c)–(f);
   (c) a marker or a strong lead, then a name of the region's list, a street on file or a near-match: « sur / on / coin / au
       coin de / au bout de / en face de / près de / proche de / à côté de / derrière », « j'habite / je reste / I live on|at
       / my address is / adresse / mon adresse c'est »;
   (d) a name of the region's list then « est / ouest / nord / sud / east / west / north / south » (« est » ending its
       clause: « … est loin » is the verb; round 9b: a lower-case « est » only before the end, a sign, a number, a unit
       word, a town or a street type, ERRATA 52);
   (e) two names of the list joined by « coin / angle / intersection / & / / » (a corner), or « coin / angle /
       intersection » + a name « et » a name;
   (f) a name of the list or a near-match, then within 3 words « # / no / n° / numéro / le / au » and a number of 1 or 2
       digits WHATEVER explains it but a month after it (ERRATA 42 P1, round 8: « c'est Papineau le 22 avec le balcon bleu »),
       or a number of 1 or 2 digits nothing explains (« Wagner, le 12 :) », « Wagner #12 »); and the name a hidden civic
       stands right before (« [n°] beaubein »);
   (g) a text that is ONLY a name of the list or a near-match (with at most a street type, a direction, « c'est », signs or
       emoji).
   Round 8 (ERRATA 42): (c) also after « su / sul / dans le bout de / en arrière de / pas loin de » (P3), « near / behind /
   off / corner of / across from / next to » (P5) and « la rue c'est / ma rue est / the street is » (P4); a town that is
   also a street of the region after « sur / su / on », or before a direction (P6: « sur Sherbrooke », « Sherbrooke est »;
   with a type it was (a) already).
   Round 9 (ERRATA 47–49, the last privacy round): (a) also a numbered street (« la 4e avenue », R3); (f) reads up to 12 words
   for a marked small number that ends the text (R1, `numberAfterName`), but a name right after a person word (« client,
   rappeler, call… », a title) is a person's for those marked readings; (g) allows polite words (G1: « Fleury svp »); a
   landmark is never a mention (`LANDMARKS`; « near the park »: `landmarkWord`).
   Round 9b (ERRATA 51, the last privacy change): (g) also allows a floor beside the name (« Fleury en haut », « Masson en
   bas », « Garnier au 2e », « au sous-sol », « upstairs / downstairs »: `floorAt`; verify8 v23 closed; « Martin en haut »
   becomes « [rue] en haut »: accepted). ERRATA 52: in (d), a lower-case « est » after a name is the direction only before
   the end of the text, a sign, a number (bare or after « le / au / no / numéro »), a unit word, a town or a street type;
   otherwise it is the verb and the name stays (« Julie est en retard », « Tremblay est passé hier »: `estDirection`);
   « Est », « EST », « ouest / nord / sud » unchanged.
   Round 10 (ERRATA 61, the one privacy change of the polish round, measured: no cost on any corpus): (g) also allows a
   landmark phrase and its word beside the name (« Beaubien en face du parc », « Fleury est près du métro »: « en face du /
   près du / à côté du / proche du / pas loin du » + one word, `landmarkPhrases`; verify9b's plausible two-text form
   closed; « Martin en face du parc » becomes « [rue] en face du parc », the floor's price).
   A deny-list name (make, model, brand, colour, common word: `DENY`) becomes « [rue] » only under (a), (b), or (c) and (f)
   written with a capital (« sur Wagner », « Wagner #12 »; never « sur wagner », « 12 golf »). A name right after a title
   (« Mme Fleury », « M. Garnier ») is a person's. A name field (`names`: a customer's, a member's, a company's or a
   vehicle's name, read from its column) is never read by net 2 (ERRATA 55, round 10; before it: (a), (c), (d), (e) only,
   which turned « Alice Côté » into « [rue] Côté » under a key that was not a name key). Net 1 stays as it is, minus
   ERRATA 31 (withdrawn: the street net hides the street). */

/** the words before a street's name that say it is one (ERRATA 36 c): each the last folded token of the marker (« au coin
    de », « au bout de », « en face de », « près de », « proche de », « à côté de »: the « de » is read with the name, as
    `streetAt` reads « de / du / des / d' / de la »); « on » apart */
const MARKERS = set('sur coin angle intersection derriere pres proche ' +
  // ERRATA 42 P3: Québécois « su » / « sul » (« chu su Fleury »); P5: English « near / behind / off » (« just off Papineau »)
  'su sul near behind off');
/** a marker of two words (its last word: the word before it); ERRATA 42 P3 « dans le bout (boute) de », « en arrière de »,
    « pas loin de »; P5 « corner of », « across from », « next to » */
const MARKER_PAIRS = set('au:bout en:face a:cote le:bout le:boute en:arriere pas:loin corner:of across:from next:to');
/** the strong leads before a name (ERRATA 36 c): « j'habite », « adresse », « my address is », « I live on / at », « je reste » */
const NAME_LEADS = set('habite habites habitez habitons habitent habitais habitait demeure demeurent adresse address addr');
/** English words right before « on » that make it a street's (« I'm on Wagner », « we're on fleury », « I live on cartier ») */
const ON_BEFORE = set('im m am we re were are is live lives living located stay stays staying house home apartment');
/** a corner's joiners (ERRATA 36 e; ERRATA 42 P5 « corner (of) ») */
const CORNER = set('coin angle intersection corner');
/** the markers after which a TOWN that is also a street of the region is a street (ERRATA 42 P6: « sur Sherbrooke », « su
    Verdun », « I'm on Sherbrooke »; never « à Laval », « dans le coin de Laval »: the area) */
const TOWN_MARKERS = set('sur su sul on');
/** a town at token k that is also a street of the region, ONE word (« Sherbrooke », « Laval », « Verdun »: ERRATA 42 P6) */
const townStreet = (x: Text, k: number): boolean => !!x.T[k] && TOWNS.has(x.T[k].w) && gap(x, k) !== 'join' && !inMask(x, k) && matchIn(REGION, x, k) === k;
/** a person's title: the name after it is a person's (« Mme Fleury le 14 ») */
const TITLES = set('m mme mmes mlle mr mrs ms monsieur madame mademoiselle messieurs dr docteur docteure me');
/** ERRATA 47 (round 9): the words right before a person's name — a name after one is a person's, never a street for (f)
    (« Client Fleury, revenir le 14 », « Rappeler Martin le 12 pour la vidange », « call Wagner at 12 »); the titles
    (`TITLES`: M., Mme, Mlle, monsieur, madame, Mr, Mrs, Ms, Dr) are person words for every rule already */
const PERSON_WORDS = set('client cliente rappeler appeler texter contacter call text technicien tech');
/** before a small number after a name (ERRATA 36 f) */
const F_MARK = set('no n numero num le au');
/** net 2's deny list beyond `DENY` (ERRATA 36: « common word »): the places of a town that are streets of the region too
    (« en face du parc », « près de l'école », « coin de l'église »: Avenue du Parc, Rue de l'École…) — a « [rue] » only
    with a type, on file, or written with a capital after a marker */
const PLACE_WORDS = set('parc parcs ecole ecoles eglise metro gare depanneur dep marche centre hopital pont riviere lac bois foret jardin jardins plage ' +
  'piscine aeroport station college cegep universite mairie hotel restaurant epicerie pharmacie banque caisse poste bureau maison cour ' +
  'ruelle stationnement entree allee garage coin fond bout haut bas cote face milieu terrain chalet ete hiver main ferme page');
/** the types that are common nouns too (« 2 heures de route », « une place », « la côte »): a mention only with a capitalised
    or a listed name after them */
const LOOSE_TYPES = set('route rte place pl cote carre allee terrasse promenade square ruelle sentier impasse croissant crois esplanade montee mtee rang');
/** the words that say what the number after them is (a code, an extension, a document, a part, a vehicle, a unit, an exit):
    never a street's name for (f) (« poste 22 », « groupe 35 », « ligne 3 ») */
const NUMBER_NOUNS: ReadonlySet<string> = new Set([...SPEC_LEADS, ...DOC_LEADS, ...DOC_NOUNS, ...VEHICLE_WORDS, ...UNIT_BEFORE, ...HIGHWAY_LEADS, ...PART_WORDS,
  ...MILEAGE, ...set('groupe ligne niveau zone classe chapitre article etape option numero page quai porte local etage')]);
/** the types that never make a mention: nobody lives on a highway's number (« autoroute 40 », « hwy 401 ») */
const NO_MENTION_TYPES = set('autoroute autoroutes highway hwy');
/** ERRATA 49 (round 9): the Québec landmarks and chains that are never a street mention, whatever stands before them (« en
    arrière du Jean Coutu », « à côté du Couche-Tard », « derrière le Tim Hortons »; a type still makes a street: « boulevard
    Desjardins »), as folded tokens; net 1 is unchanged (a number before one still meets the street veto) */
const LANDMARKS: readonly string[][] = ['jean coutu', 'couche tard', 'tim hortons', 'tim horton', 'pharmaprix', 'uniprix', 'iga', 'metro', 'provigo', 'maxi',
  'super c', 'canadian tire', 'walmart', 'costco', 'dollarama', 'mcdonald', 'mcdonalds', 'saq', 'desjardins', 'banque nationale', 'shell', 'petro canada',
  'esso', 'ultramar', 'clsc', 'depanneur'].map((l) => l.split(' '));
/** a landmark of the list starts at token k (its words joined by spaces, dashes or apostrophes) */
const landmarkAt = (x: Text, k: number): boolean => LANDMARKS.some((l) => l.every((w, i) => x.T[k + i]?.w === w && (i === 0 || /^[ \t'’-]+$/.test(raw(x, k + i - 1)))));
/** the articles between a marker and a common noun (« near THE park », « across from THE marina »): English only — the French
    ones after « près de / en face de / à côté de » (« du », « de la », « de l' », « des ») are the street names' own particles
    too (« sur de la montagne, 12 » is Rue de la Montagne); the French places are `PLACE_WORDS` (« l'école », « le parc ») */
const ARTICLES = set('the a an');
/** ERRATA 49: after the marker at token k, a name in lower case that is ONE word of the 50 000-word vocabulary (`FRENCH`,
    `ENGLISH`) with an article before it (« near the park », « across from the marina ») and no street on file is a landmark,
    no mention. Decision (fix9, for the lead): the article is required — a bare lower-case
    name after a marker stays a street (« I live on cartier, 12 », fix6's own form, would leak by both nets: 3 439 of the
    region's 11 082 one-word names are French words of the list, and (f) never reads a lower-case French word). A
    deny-list name keeps its own rule (`surBare`) */
const landmarkWord = (x: Text, k: number, s: Street): boolean => s.k === s.end && !s.deny && !s.onFile && !s.near && !x.T[s.k].up
  && (FRENCH.has(x.T[s.k].w) || ENGLISH.has(x.T[s.k].w)) && x.T.slice(k + 1, s.k).some((t) => ARTICLES.has(t.w));
/** an ordinal written with its number (« 2e », « 1re », « 3rd », « 6th »): a floor, a street's name (R3), never a civic */
const ORDINAL = /^\d{1,2}(?:e|re|er|eme|ieme|nd|rd|th|st)$/;
/** the types after an ordinal that make it a numbered street (ERRATA 47 R3: « 4e avenue », « 10e Rue », « 4e rang », « 6th
    avenue »; never « 2e étage ») */
const NUMBERED_STREET = set('avenue av ave rue rang boulevard boul street st');
/** how a text is read by net 2: `names` = a name field (never read by net 2: ERRATA 55) */
export interface ScrubAs { numbers?: boolean; names?: boolean }
/** a street mention's place in the folded text, and why (the price measures read it) */
export interface Mention extends Span { why: 'typed' | 'file' | 'marker' | 'direction' | 'corner' | 'number' | 'alone' | 'civic' }

/** the token at k sits inside one of the scrub's own words (« [adresse] », « [n°] », « [rue] »…): never a street */
function inMask(x: Text, k: number): boolean {
  const s = x.T[k].s, before = x.f.slice(Math.max(0, s - 16), s);
  return before.lastIndexOf('[') > before.lastIndexOf(']') && /^[^[]*\]/.test(x.f.slice(s, s + 16));
}
/** the token at k comes right after a person's title (« Mme Fleury », « M. Garnier ») */
function afterTitle(x: Text, k: number): boolean {
  const p = k - 1;
  return p >= 0 && TITLES.has(x.T[p].w) && /^\.?[ \t]+$/.test(raw(x, p)) && (x.T[p].up || x.T[p].w.length > 3);
}
/** the token at k is a person's name after a person word or a title (ERRATA 47: « Client Fleury », « rappeler Martin »,
    « Mme Fleury »), or the surname right after such a first name (« Rappeler Julie Tremblay le 12 »: a capital, a space) */
function afterPersonWord(x: Text, k: number): boolean {
  const word = (q: number) => q >= 0 && ((PERSON_WORDS.has(x.T[q].w) && /^[ \t]*:?[ \t]+$/.test(raw(x, q))) || afterTitle(x, q + 1));
  return word(k - 1) || (k > 1 && x.T[k].up && x.T[k - 1].up && /^[ \t]+$/.test(raw(x, k - 1)) && word(k - 2));
}
/** a name of the region's list, a street on file or a near-match at token k (past « de / du / des / d' / de la / l' »), as
    net 2 may hide it: never a town, never a type alone; `deny` its kind when it is ONE word of the deny list */
function nameAt(x: Text, k: number): Street | null {
  const t = x.T[k];
  if (!t || inMask(x, k)) return null;
  const s = streetAt(x, k);
  if (!s || s.typed || landmarkAt(x, s.k)) return null;
  const words = x.T.slice(s.k, s.end + 1).map((w) => saint(w.w));
  if (words.length === 1 && (TOWNS.has(words[0]) || FR_TYPE.has(words[0]) || EN_TYPE.has(words[0]) || STOP.has(words[0]))) return null;
  if (s.near && TOWNS.has(runText(x, s.k, s.end))) return null;
  return words.length === 1 && !s.deny && PLACE_WORDS.has(words[0]) ? { ...s, deny: 'other' } : s;
}
/** the « est » at token d, after a name, is the direction, not the verb (ERRATA 52, round 9b): a lower-case « est » only when
    what follows it is the end of the text, a sign (a comma, a line break, « . ! ? ( : » or an emoji: `ENDS`), a number, a
    unit word, a town or a street type (« fleury est, le 12 », « Sherbrooke est », « Fleury est 12 », « Fleury est app 4 »,
    « Fleury est Montréal »); otherwise it is the verb and the name stays (« Julie est en retard », « Tremblay est passé
    hier », « Martin est là »). A capitalised « Est » / « EST » is read as before (the end of its clause, or a small word
    after it); « ouest / nord / sud » are never a verb. « A number » is read as (f) reads a civic: bare, or a number of 1 or 2
    digits right after « le / au / no / n° / numéro » (`F_MARK`), not a day before its month (fix9b's reading, for the lead:
    a town that is also a street has no (f), so « Sherbrooke est le 14 » would leak by both nets) */
function estDirection(x: Text, d: number): boolean {
  const g = gap(x, d), n = x.T[d + 1]?.w ?? '';
  if (x.T[d].up) return ENDS.has(g) || STOP.has(n);
  const civic = F_MARK.has(n) && gap(x, d + 1) !== 'join' && /^\d{1,2}$/.test(x.T[d + 2]?.w ?? '') && !(gap(x, d + 2) === 'space' && MONTHS.has(x.T[d + 3]?.w ?? ''));
  return ENDS.has(g) || /^\d/.test(n) || civic || UNIT_BEFORE.has(n) || UNIT_WORDS.has(n) || TOWNS.has(n) || FR_TYPE.has(n) || EN_TYPE.has(n);
}
/** where a name of the list ends, with its direction (« Fleury est » at the end of a clause, « Jean-Talon ouest ») */
function withDirection(x: Text, end: number): number {
  const d = end + 1;
  if (gap(x, end) === 'space' && isDirection(x, d) && (x.T[d].w !== 'est' || estDirection(x, d))) return d;
  return end;
}
/** a street type at k and the end of its name (ERRATA 36 a), or -1: « rue des Érables », « boul. Saint-Laurent », « Elm
    Street », « Oak Drive », « Quelle rue? Lajeunesse » (then `nameOnly`: the name alone is the mention) */
function typedMention(x: Text, k: number): { start: number; end: number } | null {
  const t = x.T[k];
  if (FR_TYPE.has(t.w) && !NO_MENTION_TYPES.has(t.w) && !sideNotHill(x, k) && typedAt(x, k)) {
    const p = skipPrefix(x, k + 1);
    if (!x.T[p] || /^\d/.test(x.T[p].w)) return null;
    if (LOOSE_TYPES.has(t.w) && !x.T[p].up && matchIn(REGION, x, p) < 0 && matchIn(KNOWN, x, p) < 0) return null;
    const e = nameFrom(x, k + 1, 4, (run, w) => !FIRST_NOT.has(w.w) && !FIRST_NOT.has(run));
    return e > t.e ? { start: k, end: e } : null;
  }
  // « Quelle rue? Lajeunesse », « Rue : Fleury »: a type of a word or more, « ? » or « : », then a capitalised name
  if (FR_TYPE.has(t.w) && !NEEDS_DOT.has(t.w) && !NO_MENTION_TYPES.has(t.w) && x.T[k + 1] && /^[ \t]*[?:][ \t]*$/.test(raw(x, k))) {
    const n = x.T[k + 1];
    if (n.cap && nameTok(n) && !FIRST_NOT.has(n.w) && !COMMON.has(n.w) && letters(n.w) >= 3) {
      const e = nameFrom(x, k + 1, 3, () => true);
      return e > n.s ? { start: k + 1, end: e } : null;
    }
  }
  // ERRATA 47 R3 (round 9): a numbered street (« la 4e avenue », « 1re Avenue », « 10e Rue », « 4e rang », « 6th avenue »):
  // the ordinal is its name (its civic before it made it « [adresse] » already)
  if (ORDINAL.test(t.w) && gap(x, k) === 'space' && NUMBERED_STREET.has(x.T[k + 1]?.w ?? '')) return { start: k, end: endOf(x, withDirection(x, k + 1)) };
  // « 55 Elm Street », « Oak Drive »: names then an English type (a loose one after capitalised names)
  if (nameTok(t) && !inMask(x, k) && gap(x, k) === 'space' && EN_TYPE.has(x.T[k + 1]?.w ?? '') && gap(x, k + 1) !== 'join' && (!EN_LOOSE.has(x.T[k + 1].w) || t.cap) && t.up && !COMMON.has(t.w)) {
    const e = gap(x, k + 1) === 'space' && isDirection(x, k + 2) ? k + 2 : k + 1;
    return { start: k, end: endOf(x, e) };
  }
  return null;
}
/** the number at token j, of 1 or 2 digits, that nothing explains (`marked`: after « # / no / n° / numéro / le / au », a
    count may explain it too) */
function looseSmall(x: Text, j: number, marked: boolean): boolean {
  if (!x.T[j] || !/^\d{1,2}$/.test(x.T[j].w)) return false;
  const { n } = numAt(x, j);
  if (!n || n.digits > 2 || n.last !== n.i) return false;
  const why = explained(x, n);
  return !why || (marked && why === 'count');
}
/** the small number at token j is MARKED for (f): right after « # / no / n° / numéro / le / au » (ERRATA 36 f), or « number /
    civique / c'est / it's » (ERRATA 47 R1) — one word at least between the name ending at token e and the mark */
function markedAt(x: Text, j: number, e: number): boolean {
  if (/#[ \t]*$/.test(x.f.slice(x.T[j - 1].e, x.T[j].s))) return true;
  if (j <= e + 1) return false;
  const pw = x.T[j - 1].w, ppw = j - 2 > e ? x.T[j - 2].w : '';
  return F_MARK.has(pw) || pw === 'number' || pw === 'civique' || (pw === 'est' && ppw === 'c') || (pw === 's' && ppw === 'it');
}
/** (f): after the name ending at token e, within 3 words, « # / no / n° / numéro / le / au » and a small number, or a small
    number nothing explains; beyond 3 words and up to 12 (ERRATA 47 R1, round 9), a MARKED small number that ENDS the text
    (nothing but signs or emoji after it: « Fleury, en haut du dépanneur, le 12 », « Garnier, au 2e, le 6 », « Beaubien, 3
    maisons après le coin, le 9 »; never « Martin a appelé, il confirme le 12 pour les pneus »). An ordinal, a count, a
    « fois » and the scrub's own words (« [adresse] ») do not stop the reading; a date does (« fermé le 1er juillet, ouvert
    le 2 décembre »), and any other number. `person`: the name is right after a person word (ERRATA 47's exception) */
function numberAfterName(x: Text, e: number, markedOnly = false, person = false): boolean {
  for (let j = e + 1, w = 0; j < x.T.length && w <= 12; j++, w++) {
    if (inMask(x, j)) continue;
    const t = x.T[j];
    if (!/^\d/.test(t.w)) continue;
    const marked = markedAt(x, j, e);
    // a person's name (ERRATA 47's exception, for P1 and R1): only (f)'s first reading, an unmarked small number nothing
    // explains within 3 words (« Client Fleury 12 »)
    if (person) return w <= 3 && !marked && !markedOnly && looseSmall(x, j, false);
    // ERRATA 42 P1 — (f) as written: after « le / au / # / n° / numéro » a number of 1 or 2 digits makes the name a mention
    // WHATEVER explains the number (« c'est Papineau le 22 avec le balcon bleu », « Wagner le 7 qui a… »), but a month
    // after it (« Fleury le 12 décembre »: a date); a surname that is a street before « le N » goes too (accepted, but a
    // name right after a person's word: ERRATA 47, `afterPersonWord`)
    if (marked && /^\d{1,2}$/.test(t.w) && (w <= 3 || /^[^\p{L}\p{N}]*$/u.test(x.o.slice(t.e)))) {
      const nx = gap(x, j) === 'space' ? x.T[j + 1] : undefined;
      if (!(nx && MONTHS.has(nx.w))) return true;
    }
    if (w <= 3 && (marked || !markedOnly) && looseSmall(x, j, marked)) return true;
    // (a date stops the reading; an ordinal, a count or a « fois » does not: « au 2e », « 3 maisons », « 2 fois »)
    if (gap(x, j) === 'space' && MONTHS.has(x.T[j + 1]?.w ?? '')) return false;
    if (ORDINAL.test(t.w)) continue;
    const { n } = numAt(x, j);
    const why = n ? explained(x, n) : null;
    if (n && (why === 'count' || why === 'ordinal' || why === 'fois')) { j = n.last; continue; }
    return false;
  }
  return false;
}
/** the polite words a name may have beside it in a text that is only that name (ERRATA 48 G1, round 9: « Fleury svp »,
    « Garnier merci », « Fleury please ») */
const POLITE = set('svp stp merci please thanks thx pls plz');
/** the token at j is a word of a floor (ERRATA 51, round 9b: « en haut », « en bas », « upstairs », « downstairs », « au 2e »
    — « au » and an ordinal —, « au sous-sol »): a name with only a floor beside it is a street for (g) (« Fleury en haut »,
    verify8 v23) */
function floorAt(x: Text, j: number): boolean {
  const w = (q: number) => x.T[q]?.w ?? '';
  const t = w(j);
  if (t === 'upstairs' || t === 'downstairs') return true;
  if (t === 'en') return w(j + 1) === 'haut' || w(j + 1) === 'bas';
  if (t === 'haut' || t === 'bas') return w(j - 1) === 'en';
  if (t === 'au') return ORDINAL.test(w(j + 1)) || (w(j + 1) === 'sous' && w(j + 2) === 'sol');
  if (ORDINAL.test(t)) return w(j - 1) === 'au';
  if (t === 'sous') return w(j - 1) === 'au' && w(j + 1) === 'sol';
  return t === 'sol' && w(j - 1) === 'sous' && w(j - 2) === 'au';
}
/** ERRATA 61 (round 10): the landmark phrases a name may have beside it in a text that is only that name (« Beaubien en face
    du parc », « Fleury est près du métro »): « en face du / près du / à côté du / proche du / pas loin du » and ONE word
    (letters, whole: not joined to the next by « - » or « ' ») after « du », as folded tokens; ERRATA 71 (round 11): or a
    landmark of ERRATA 49's list, its words joined by spaces, dashes or apostrophes (« Jean Coutu », « Couche-Tard »,
    « Petro-Canada », « McDonald's »), or « parc » and its one word (« parc Jarry ») */
const LANDMARK_PHRASES: readonly string[][] = ['en face du', 'pres du', 'a cote du', 'proche du', 'pas loin du'].map((p) => p.split(' '));
/** how many tokens make the landmark after a phrase at token k (ERRATA 61, 71): 0 = none */
function landmarkAfter(x: Text, k: number): number {
  const l = LANDMARKS.find((m) => m.every((w, i) => x.T[k + i]?.w === w && (i === 0 || /^[ 	'’-]+$/.test(raw(x, k + i - 1)))));
  if (l) return l.length + (x.T[k + l.length]?.w === 's' && /^['’]$/.test(raw(x, k + l.length - 1)) ? 1 : 0);
  const word = (j: number) => !!x.T[j] && /^\p{L}+$/u.test(x.T[j].w) && gap(x, j) !== 'join';
  if (x.T[k]?.w === 'parc' && gap(x, k) === 'space' && word(k + 1)) return 2;
  return word(k) ? 1 : 0;
}
/** the tokens of the text that are a landmark phrase and its word (ERRATA 61, 71) */
function landmarkPhrases(x: Text): Set<number> {
  const out = new Set<number>();
  for (let j = 0; j < x.T.length; j++) {
    for (const p of LANDMARK_PHRASES) {
      // the phrase in plain words, and its word WHOLE (« en face du Petro-Canada » is a landmark of the list, not « du » + one word)
      if (!p.every((w, i) => x.T[j + i]?.w === w && gap(x, j + i) === 'space')) continue;
      const n = landmarkAfter(x, j + p.length);
      for (let i = 0; n && i < p.length + n; i++) out.add(j + i);
    }
  }
  return out;
}
/** the text holds only this name (with at most a street type, a direction, « c'est », polite words, a floor, a landmark
    phrase and its word, signs or emoji): (g) */
function onlyName(x: Text, s: Street, end: number): boolean {
  const near = landmarkPhrases(x);
  // the name is never a word of the landmark itself (« en face du Petro-Canada »: « Canada » is the landmark's, ERRATA 71)
  for (let j = s.k; j <= end; j++) if (near.has(j)) return false;
  for (let j = 0; j < x.T.length; j++) {
    if (j >= s.k && j <= end) continue;
    const w = x.T[j].w;
    if (!(FR_TYPE.has(w) || EN_TYPE.has(w) || DIRECTION.has(w) || POLITE.has(w) || floorAt(x, j) || near.has(j) || (w === 'c' && x.T[j + 1]?.w === 'est') || (w === 'est' && x.T[j - 1]?.w === 'c'))) return false;
  }
  return true;
}
/** every street mention of the text (ERRATA 36), in order, as net 2 reads it (`hiddenCivics`: the streets a hidden civic
    stands right before, from net 1) */
function mentionsIn(x: Text, as: ScrubAs = {}, hiddenCivics: readonly Street[] = [], anyCase = false): Mention[] {
  // ERRATA 55 (round 10): a name taken from a NAME FIELD (a customer's, a member's, a company's, a vehicle's) is a name,
  // never a street mention — « Alice Côté », « Louis Hébert », « Fleury & Masson » reach Meta as they are (§12: names are
  // allowed); the street layers (a civic and its street → « [adresse] ») and net 1 still read it
  if (as.names) return [];
  const out: Mention[] = [];
  const add = (k: number, endTok: number, why: Mention['why']) => out.push({ start: x.T[k].s, end: endOf(x, endTok), why });
  const addSpan = (start: number, end: number, why: Mention['why']) => out.push({ start, end, why });
  for (let k = 0; k < x.T.length; k++) {
    if (inMask(x, k)) continue;
    const w = x.T[k].w;
    // (a) a type and its name
    const ty = typedMention(x, k);
    if (ty) {
      addSpan(x.T[ty.start].s, ty.end, 'typed');
      while (k + 1 < x.T.length && x.T[k + 1].s < ty.end) k++;
      continue;
    }
    // (c) a marker or a strong lead, then a name
    const pair = k > 0 && MARKER_PAIRS.has(`${x.T[k - 1].w}:${w}`);
    const onOk = w === 'on' && !!x.T[k + 1] && (x.T[k + 1].up || ON_BEFORE.has(x.T[k - 1]?.w ?? '') || !FRENCH.has(x.T[k + 1].w));
    const lead = NAME_LEADS.has(w) || ((w === 'reste' || w === 'restons') && ['je', 'j', 'on', 'nous'].includes(x.T[k - 1]?.w ?? '')) || ((w === 'live' || w === 'lives' || w === 'living') && ['on', 'at'].includes(x.T[k + 1]?.w ?? ''))
      // ERRATA 42 P4: « la rue c'est X », « ma rue (c')est X », « the street is X », « my street is X »
      || (w === 'rue' && ['c', 'est'].includes(x.T[k + 1]?.w ?? '')) || (w === 'street' && x.T[k + 1]?.w === 'is');
    if ((MARKERS.has(w) || pair || onOk || lead) && /^[ \t]*:?[ \t]*$|^[ \t]*\n[ \t]*$/.test(raw(x, k)) && raw(x, k) !== '') {
      let j = k + 1;
      // « I live on / at », « mon adresse est / c'est », « adresse : »
      if (lead) while (x.T[j] && (['on', 'at', 'is', 'est', 'c'].includes(x.T[j].w)) && j < k + 3) j++;
      // « at the corner of the… »: the article after an English marker
      if (/^(?:near|behind|off|of|from|to)$/.test(w) && x.T[j]?.w === 'the' && gap(x, j) === 'space') j++;
      // ERRATA 42 P6: a town that is also a street of the region, after « sur / su / on » (« sur Sherbrooke », « I'm on
      // Laval »: its civic may follow, as for any street)
      if ((TOWN_MARKERS.has(w) || (lead && x.T[j - 1]?.w === 'on')) && townStreet(x, j)) {
        const e = withDirection(x, j);
        add(j, e, 'marker');
        k = e;
        continue;
      }
      const s = nameAt(x, j);
      // (« sur » right before a car, a brand or a colour that is a street, in lower case — « c'est sur wagner », « on est sur
      // avalon »: SMS writes streets in lower case; fix7's own forms: the street said, its small civic in the next text)
      // (round 8: Québécois « su / sul » are « sur », ERRATA 42 P3)
      const surBare = (w === 'sur' || w === 'su' || w === 'sul') && s && s.k === k + 1 && (s.deny === 'car' || s.deny === 'brand' || s.deny === 'colour');
      // (ERRATA 49, round 9: a lower-case word of the vocabulary after an article there is a landmark, « near the park »:
      // no mention, unless on file; `anyCase`, net 1's « does the text mention a street », still reads it)
      if (s && !(s.near && w === 'on' && !x.T[j].up) && (!s.deny || x.T[s.k].up || anyCase || surBare) && (anyCase || !landmarkWord(x, k, s))) {
        const e = withDirection(x, s.end);
        add(s.k, e, 'marker');
        // (e) « coin Beaubien et Lajeunesse »: the second street of a corner
        if ((CORNER.has(w) || (w === 'of' && x.T[k - 1]?.w === 'corner')) && gap(x, e) === 'space' && ['et', 'and'].includes(x.T[e + 1]?.w ?? '') && gap(x, e + 1) === 'space') {
          const s2 = nameAt(x, e + 2);
          if (s2 && !s2.deny) { const e2 = withDirection(x, s2.end); add(s2.k, e2, 'corner'); k = e2; continue; }
        }
        k = e;
        continue;
      }
    }
    // ERRATA 42 P6: a town that is also a street of the region, then a direction (« Sherbrooke est, le 14 »)
    if (townStreet(x, k) && !afterTitle(x, k) && withDirection(x, k) > k) { const e = withDirection(x, k); add(k, e, 'direction'); k = e; continue; }
    const s = nameAt(x, k);
    if (!s || s.k !== k) continue;
    const person = afterTitle(x, k);
    const e = withDirection(x, s.end);
    // (b) a street on file that is no everyday word
    if (s.onFile && !as.names && !person) {
      const words = x.T.slice(s.k, s.end + 1).map((q) => q.w);
      if (words.length > 1 || !everyday(words[0])) { add(k, e, 'file'); k = e; continue; }
    }
    if (s.deny && !x.T[k].up) continue;
    // (d) a name then a direction
    if (e > s.end && !s.deny && !person) { add(k, e, 'direction'); k = e; continue; }
    // (e) a corner: « Fleury/Lajeunesse », « Beaubien coin Lajeunesse », « Fleury & Garnier »
    const g = raw(x, e);
    let j2 = -1;
    if (/^[ \t]*[/&][ \t]*$/.test(g)) j2 = e + 1;
    else if (gap(x, e) === 'space' && CORNER.has(x.T[e + 1]?.w ?? '') && gap(x, e + 1) === 'space') j2 = e + 2;
    if (j2 > 0 && !s.deny) {
      const s2 = nameAt(x, j2);
      if (s2 && !s2.deny) { add(k, e, 'corner'); const e2 = withDirection(x, s2.end); add(s2.k, e2, 'corner'); k = e2; continue; }
    }
    if (as.names || person) continue;
    // (f), (g): a name written with a capital, or that is no French word (« il a été payé, encore 2 »: Rue de l'Été), never a
    // word that says what the number after it is (« poste 22 »)
    const one = s.end === s.k ? x.T[k].w : '';
    if ((!x.T[k].up && one && FRENCH.has(one)) || NUMBER_NOUNS.has(one)) continue;
    // (f) a name then a small number nothing explains
    // (a deny-list name — « Wagner, le 12 :) », « Wagner #12 » — only with « # / no / n° / numéro / le / au » before the number:
    // « Michelin Defender, 4 posés » is a brand)
    // (and a French word — a first name, « Marc 4 » — only with them too)
    // (ERRATA 47, round 9: a name right after a person word — « Client Fleury, revenir le 14 », « Rappeler Martin le 12 » — is
    // a person's for P1 and R1; only a small number nothing explains, unmarked, right after it still makes it a street)
    if (numberAfterName(x, e, !!s.deny || (!!one && FRENCH.has(one)), afterPersonWord(x, k))) { add(k, e, 'number'); k = e; continue; }
    // (g) a text that is only a name
    if (!s.deny && onlyName(x, s, e)) { add(k, e, 'alone'); k = e; continue; }
  }
  // (f) the name a hidden civic stands right before (« [n°] beaubein »): never a deny-list name, never a town
  for (const s of hiddenCivics) {
    // an everyday word or a name after an explained number is a person or a thing more often than a street (« facture [n°]
    // Julie Tremblay », « 10 h [n°] Jean », « [n°] de main d'oeuvre »): only a name of no list (« [n°] beaubein »)
    const name = runText(x, s.k, s.end);
    if (s.deny || s.typed || TOWNS.has(name) || PLACE_WORDS.has(name) || landmarkAt(x, s.k) || (s.k === s.end && everyday(name)) || out.some((m) => m.start <= x.T[s.k].s && m.end > x.T[s.k].s)) continue;
    add(s.k, withDirection(x, s.end), 'civic');
  }
  return merged(out.sort((a, b) => a.start - b.start)) as Mention[];
}
/** the street mentions of a text after the street layers (the price measures and the tests read them) */
export function streetMentions(text: string, as: ScrubAs = {}): (Mention & { name: string })[] {
  const t = normalise(String(text ?? ''));
  const x = read(t);
  return mentionsIn(x, as).map((m) => ({ ...m, name: t.slice(m.start, m.end) }));
}

/* ———— (1) « explained »: the closed contexts ———— */

/** the words of a car right before token k (« Silverado 2500 HD », « Jeep Grand Cherokee », « Mazda 3 », « BMW X5 »): a
    make or a model among them, nothing else between (spaces or dashes) */
function carBefore(x: Text, k: number): boolean {
  for (let j = k, n = 0; j >= 0 && n < 4; n++) {
    let r = j;
    while (r > 0 && gap(x, r - 1) === 'join') r--;
    const w = runText(x, r, j).replace(/[-' .]/g, '');
    if (CAR_WORDS.has(w) || CAR_CODE(w)) return true;
    if (!(TRIMS.has(w) || BRANDS.has(w) || (/^\d{1,4}[a-z]{0,2}$/.test(w) && modelNumber(x, r)))) return false;
    if (r === 0 || !/^[ ]+$/.test(raw(x, r - 1))) return false;
    j = r - 1;
  }
  return false;
}
/** the number at token k is a model's number (ERRATA 29): right after a make or a model whose CLOSED list holds it
    (data/car-models.ts: « Mazda 3 », « RX 350 », « Silverado 1500 », « C 300 », « BMW 328i »; a single letter, « es », « is »
    only in capitals or with a dash), or right before a pickup or a van whose list holds it (« un 1500 Silverado ») */
function modelNumber(x: Text, k: number): boolean {
  const v = /^(\d+)/.exec(x.T[k].w)?.[1];
  if (!v) return false;
  const has = (key: string) => !!MODEL_NUMBERS[key] && MODEL_NUMBERS[key].split(' ').includes(v);
  const p = k - 1;
  if (p >= 0 && /^[ -]$/.test(raw(x, p)) && has(x.T[p].w)) {
    const w = x.T[p].w;
    if ((w.length > 1 && w !== 'es' && w !== 'is') || raw(x, p) === '-' || x.T[p].caps || (w.length === 1 && x.T[p].up)) return true;
  }
  const nx = x.T[k + 1];
  return !!nx && gap(x, k) === 'space' && TRUCKS.has(nx.w) && nx.w.length > 1 && has(nx.w);
}
/** the other number of a list of counts the number is in (ERRATA 20, 26): a number of 1 or 2 digits joined to it by « et /
    ou / and / or », « , », « + » or « / », right away (« 2 ou 3 jours », « entre 9 et 12 ») or after the words it counts (« 2
    Golf et 1 Jetta », « 1 Pierre, 2 Julie »), on the same line; -1: none */
function listPartner(x: Text, n: Num): number {
  if (n.digits > 2 || n.last !== n.i) return -1;
  const small = (k: number) => !!x.T[k] && /^\d{1,2}$/.test(x.T[k].w);
  /** the token joined to token a by a joiner (a sign « , + / » between: a + 1; a word « et / ou / and / or »: a + 2), or -1 */
  const joinedTo = (a: number): number => {
    if (!x.T[a + 1]) return -1;
    const g = raw(x, a);
    let b = /^[ \t]*[,+/][ \t]*$/.test(g) ? a + 1 : /^[ \t]+$/.test(g) && JOIN.has(x.T[a + 1].w) && x.T[a + 2] && /^[ \t]+$/.test(raw(x, a + 1)) ? a + 2 : -1;
    // « le 9 ou le 10 », « the 3rd and the 4th »
    if (b >= 0 && /^(?:le|la|les|the)$/.test(x.T[b]?.w ?? '') && /^[ \t]+$/.test(raw(x, b)) && x.T[b + 1]) b++;
    return b;
  };
  /** tokens a and a + 1 are words of one phrase (spaces, a dash or an apostrophe between) */
  const inWords = (a: number) => /^[ \t]+$|^[-']$/.test(raw(x, a));
  // after it: up to 3 words, then a joiner, then a number
  for (let a = n.i, w = 0; w <= 3; w++) {
    const b = joinedTo(a);
    if (b >= 0) return small(b) ? b : -1;
    if (!x.T[a + 1] || !/^\p{L}/u.test(x.T[a + 1].w) || !inWords(a)) break;
    a++;
  }
  // before it: a joiner right before, then up to 3 words, then a number
  for (const c of [n.i - 1, n.i - 2, n.i - 3]) {
    if (c < 0 || joinedTo(c) !== n.i) continue;
    for (let k = c, w = 0; k >= 0 && w <= 3; k--, w++) {
      if (small(k)) return k;
      if (!/^\p{L}/u.test(x.T[k].w) || k === 0 || !inWords(k - 1)) break;
    }
    return -1;
  }
  return -1;
}
/** a count right after a number of 1 or 2 digits (ERRATA 18, 27a): a count noun, an adjective then one (« 3 derniers jours
    », « 2 gros camions »), on the same line, spaces only between; 10 and more of a thing are said in the plural (« 12 lignes
    », never « 12 porte »), but a car's or a brand's name (« 12 Civic ») */
function countAfter(x: Text, n: Num): boolean {
  let k = n.last + 1;
  if (!x.T[k] || gap(x, n.last) !== 'space') return false;
  // ERRATA 37 (H): a number right after « le / la / au » is no count (« le 7 porte », « au 8 garage »: one says « les 2 portes »)
  const p = before(x, n, /^[ ]+$/);
  if (p >= 0 && /^(?:le|la|au)$/.test(x.T[p].w)) return false;
  if (ADJ.has(x.T[k].w) && gap(x, k) === 'space' && x.T[k + 1]) k++;
  const e = runEnd(x, k), w = x.T[k].w, run = runText(x, k, e);
  const one = Number(n.value) <= 1;
  if (pluralOfCar(w)) return !one;
  if (!(COUNT_NOUNS.has(w) || COUNT_NOUNS.has(run))) return false;
  // ERRATA 37 (H): a count agrees — 1 and a singular (or any form), 2 or more and a plural (« 4 pneus », « 2 rendez-vous ») or
  // an invariable noun of the closed lists (a car, a model or a brand: « 2 Civic », « 3 RAV4 »; « 2 cca »)
  return one || /[sxz]$/.test(e > k ? run : w) || CARS.has(w) || MODELS_MORE.has(w) || MORE_MODELS.has(w) || INVARIABLE.has(w) || INVARIABLE.has(run) || run === 'rendez-vous';
}
/** what keeps its form after 2 or more (ERRATA 37: the closed invariable nouns of the shop, beside the cars, models and brands) */
const INVARIABLE = set("cca psi mm cm km kg lb sms suv rdv hp cv ch watts clock o'clock");
/** a date (ERRATA 18, 27a): the month right after or right before (« le 22 février », « Dec 18 »), the weekday before
    (« samedi 4 », « lundi le 12 »), « de chaque mois / du mois / of the month » after */
function dateAround(x: Text, n: Num): boolean {
  const v = Number(n.value);
  if (n.digits > 2 || v < 1 || v > 31) return false;
  const a = gap(x, n.last) === 'space' ? x.T[n.last + 1] : undefined;
  if (a && MONTHS.has(a.w)) return true;
  // « du 24 au 27 décembre », « le 25 et le 26 décembre », « 9-10 janvier »
  const range = /^[ \t]*(?:-|,|(?:et|ou|au|a|to|and|or)[ \t]+)(?:(?:le|the)[ \t]+)?(\d{1,2})(?:e|er)?[ \t]+(\p{L}+)/u.exec(x.f.slice(x.T[n.last].e, x.T[n.last].e + 24));
  if (range && Number(range[1]) <= 31 && MONTHS.has(range[2])) return true;
  if (a && /^(?:de chaque mois|du mois|of the month|of each month)\b/.test(x.f.slice(a.s, a.s + 20))) return true;
  const p = before(x, n, /^[ ,]+$/);
  if (p < 0) return false;
  if (MONTHS.has(x.T[p].w) || WEEKDAYS.has(x.T[p].w)) return true;
  return x.T[p].w === 'le' && p > 0 && /^[ ,]+$/.test(raw(x, p - 1)) && WEEKDAYS.has(x.T[p - 1].w);
}
/** the context right next to a number that says what it is (ERRATA 18, 20, 21, 27a, 29, 31, 34), or null: the ONE place
    that decides « explained » */
function explained(x: Text, n: Num): string | null {
  const small = n.digits <= 2;
  const a = rightAfter(x, n);
  if (a === '$' || a === '€' || a === '¢' || CURRENCY.has(a) || a === 'de-money' || PRICE_AFTER.has(a)) return 'price';
  // « a » and « w » written apart may be a civic's letter or « West » (« 450 A Zorblatt », « 450 W Sherbrooke »): a unit only
  // glued, or when no name follows them (« alternateur 140 A, 13,8 V », « 140 A remplacé », « 120 A au ralenti »)
  if (a === '%' || (UNITS.has(a) && !((a === 'a' || a === 'w') && n.tail !== a && nameAfterLetter(x, n))) || a === 'mileage') return 'unit';
  if (n.decimal) return 'decimal';
  if (n.round) return 'round';
  if (/\$[ ]?$/.test(x.f.slice(Math.max(0, n.start - 2), n.start))) return 'price';
  const p = before(x, n), pw = p >= 0 ? x.T[p].w : '';
  if (p >= 0 && PRICE_WORDS.has(pw)) return 'price';
  // round 7 (ERRATA 41's price, each under the veto): a service's price said bare — the service right before (« Alignement 129,
  // rotation 39 », « pose 120 ») or « pour le / la / l' » and the service right after (« 95 pour l'inspection »); « budget
  // (environ) 800 »
  if (p >= 0 && (SERVICE_WORDS.has(pw) || (pw === 'environ' && p > 0 && PRICE_WORDS.has(x.T[p - 1].w)))) return 'price';
  // (never right after « au / at / chez / sur / à »: « au 12 pour la vidange » is where, ERRATA 47 R2)
  if (servicePriceAfter(x, n) && !placeBefore(x, p)) return 'price';
  // ERRATA 38: « il reste 40 », « il me reste 120 », « reste 40 à payer » (« reste » alone is « lives »: a lead); ERRATA 43:
  // « reste 120 » in a text that holds a money word (« Payé 450 en cash, reste 120 »)
  if (p >= 0 && RESTE.has(pw) && (x.T[p - 1]?.w === 'il' || (IL_PRON.has(x.T[p - 1]?.w ?? '') && x.T[p - 2]?.w === 'il') || payAfter(x, n) || moneyText(x))) return 'price';
  if (p >= 1 && /^[ ]+$/.test(raw(x, p - 1)) && PRICE_PAIRS.has(`${x.T[p - 1].w}:${pw}`)) return 'price';
  // « prix de 1250 », « odomètre à 98 750 »
  if (p >= 1 && /^[ ]+$/.test(raw(x, p - 1)) && ((pw === 'de' && PRICE_WORDS.has(x.T[p - 1].w)) || ((pw === 'a' || pw === 'de') && MILEAGE.has(x.T[p - 1].w)))) return pw === 'de' && PRICE_WORDS.has(x.T[p - 1].w) ? 'price' : 'unit';
  if (p >= 0 && MILEAGE.has(pw)) return 'unit';
  // a document's number: « facture 1234 », « Soumission no 2231 », « Réf. 7781 », « facture #2287 », « bon de travail 4512 »,
  // « bon no 4512 », « work order 88 »
  const docSigns = /^[ .°º:#]*$/;
  let d = n.i - 1;
  if (d >= 0 && docSigns.test(x.f.slice(x.T[d].e, n.start))) {
    const hash = x.f.slice(x.T[d].e, n.start).includes('#');
    let no = false;
    if (DOC_NO.has(x.T[d].w) && d > 0 && docSigns.test(raw(x, d - 1))) { d--; no = true; }
    const dw = x.T[d].w;
    if (DOC_NOUNS.has(dw) || (dw === 'bon' && (no || hash)) || ((dw === 'travail' || dw === 'commande') && x.T[d - 1]?.w === 'de' && x.T[d - 2]?.w === 'bon') || (dw === 'order' && /^(?:work|purchase)$/.test(x.T[d - 1]?.w ?? ''))) return 'document';
  }
  // a part's number: « pièce 52-1145 », « Napa #4502 », « NGK 6619 » (ERRATA 34)
  if (p >= 0 && (PART_WORDS.has(pw) || PART_BRANDS.has(pw))) return 'part';
  // round 7: « pièce numéro 52-4471 », and the parts named by their own number (« ampoule 9005 », « 2 ampoules 7443 »,
  // « filtre 3614 », « bougie 3951 »)
  if (p > 0 && UNIT_NO.has(pw) && PART_WORDS.has(x.T[p - 1].w)) return 'part';
  if (p >= 0 && PART_NOUNS.has(pw) && !n.tail && n.digits >= 3) return 'part';
  // a job's number (« Job 1234 terminée », « la facture de la job 1234 »)
  if (p >= 0 && (pw === 'job' || pw === 'jobs') && n.digits >= 3 && /^[ #:]+$/.test(x.f.slice(x.T[p].e, n.start))) return 'document';
  // 3 digits and a plural of the shop's countable nouns (« 120 jobs en novembre », « 300 clients »): a count
  if (n.digits === 3 && !n.tail && gap(x, n.last) === 'space' && /[sx]$/.test(x.T[n.last + 1]?.w ?? '') && COUNTED_PLURAL.has(x.T[n.last + 1].w)) return 'count';
  // a phone's last 4: « (…1234) », « cell …1234 »; the end of a number said as such: « finit par 1234 », « le VIN se
  // termine par 48213 », « ending in 1234 »
  if (n.last === n.i) {
    const b = x.f.slice(Math.max(0, n.start - 24), n.start);
    if (n.digits === 4 && /\(\s*(?:…|\.\.\.)$/.test(b) && x.f[n.end] === ')') return 'phone';
    if (n.digits === 4 && /(?:^|[^\p{L}])(?:cell|cellulaire|tel|telephone|phone|mobile|numero)[ :]*(?:…|\.\.\.)$/u.test(b)) return 'phone';
    if (/(?:^|[^\p{L}])(?:finit|finissant|termine|terminant|ending|ends|end)[ ]+(?:par|in|with|en)[ ]+$/u.test(b)) return 'phone';
  }
  // a year: after the words of a car (« Silverado 2500 HD 2019 »), before a make or a model (« 2012 Honda », « une 2015 de
  // Toyota »), after « une / ma / modèle / en / depuis » or a month (« décembre 2026 »)
  if (n.digits === 4 && !n.tail && n.last === n.i && YEAR.test(n.value)) {
    const nx = gap(x, n.last) === 'space' ? x.T[n.last + 1] : undefined;
    const nx2 = nx?.w === 'de' && gap(x, n.last + 1) === 'space' ? x.T[n.last + 2] : undefined;
    if (p >= 0 && (YEAR_WORDS.has(pw) || MONTHS.has(pw) || (/^[ -]+$/.test(raw(x, p)) && carBefore(x, p)))) return 'year';
    if (nx && (CAR_WORDS.has(nx.w) || CAR_CODE(nx.w))) return 'year';
    if (nx2 && CAR_WORDS.has(nx2.w)) return 'year';
  }
  // a model's number, from its make's closed list (ERRATA 29)
  if (n.digits <= 4 && n.last === n.i && modelNumber(x, n.i)) return 'model';
  // ERRATA 44 (round 8, the price; each under the veto, `hiddenWhy`): a date range, an hour said in words, a 24-hour time
  // beside a word of time, a part's code, a price asked
  const win = priceWin(x, n, p, pw);
  if (win) return win;
  // a 24-hour time (« vers 1430 », « à 0730 »: ERRATA 34)
  const time24 = (w: string) => /^(?:[01]\d|2[0-3])[0-5]\d$/.test(w);
  if (n.digits === 4 && n.last === n.i && !n.tail && time24(n.value) && p >= 0 && (TIME_BEFORE.has(pw) || accentedA(x, p)
    // « entre 1300 et 1500 »
    || (pw === 'et' && p >= 2 && time24(x.T[p - 1].w) && x.T[p - 2].w === 'entre'))) return 'time24';
  // a code: no civic number starts with 0 (« 0142 »)
  if (!small && n.value[0] === '0') return 'code';
  if (!small) return null;
  // 1 or 2 digits (ERRATA 18, 20, 27a, 31); a code glued to letters (« 62TE », « 4MATIC »; a civic's letter is one, « 4500A »)
  if (n.tail.length >= 2 && !/^(?:er|re|e|eme|ieme|nd|rd|th|st)$/.test(n.tail)) return 'code';
  if (n.tail && /^(?:er|re|e|eme|ieme|nd|rd|th|st)$/.test(n.tail)) return 'ordinal';
  if (a === 'fois' || a === 'x' || (p >= 0 && pw === 'x' && /^[ ]+$/.test(raw(x, p)))) return 'fois';
  // a time's minutes (« 10 h 30 », « 9h 15 »)
  if (p >= 0 && /^[ ]+$/.test(raw(x, p)) && (pw === 'h' || /^\d{1,2}h$/.test(pw)) && Number(n.value) <= 59) return 'time';
  // (a bare day before a house word is where someone lives: ERRATA 47 R2, « le 12 avec la porte verte »)
  if (dateAround(x, n) || (bareDate(x, n) && !houseAfter(x, n))) return 'date';
  if (countAfter(x, n) || countMore(x, n)) return 'count';
  // an object's own number (« pont 2 », « clé numéro 7 », « bobine 2 », « casier 4 »: round 7)
  if (p >= 0 && (THING_NUMBERED.has(pw) || (UNIT_NO.has(pw) && p > 0 && THING_NUMBERED.has(x.T[p - 1].w)))) return 'thing';
  // « la 20 », « autoroute 40 », « sortie 76 », a way after it (« Take the 40 East », « 30 Nord »; « est » is the verb too)
  if ((p >= 0 && (HIGHWAY_LEADS.has(pw) || pw === 'la')) || (DIRECTION.has(a) && a !== 'est' && a !== 'e' && a !== 's' && a !== 'n' && a !== 'o' && a !== 'w')) return 'highway';
  if (listPartner(x, n) >= 0 || (p >= 0 && /^[ ]+$/.test(raw(x, p)) && PLURAL_DET.has(pw))) return 'list';
  if (p >= 0 && /^[ ]+$/.test(raw(x, p)) && VEHICLE_WORDS.has(pw)) return 'vehicle';
  if (gap(x, n.last) === 'space' && THING_AFTER.has(x.T[n.last + 1]?.w ?? '') && !houseAfter(x, n)) return 'thing';
  return null;
}
/** ERRATA 44: the words of time a 24-hour time stands beside (« done 1610 », « ETA 1430 », « arrivé 0815 », « job finie
    1645 ») */
const TIME_WORDS = set('fini finie finis finies termine terminee termines terminees arrive arrivee arrives arrivees parti partie partis parties commence commencee ' +
  'done started finished left arrived eta');
/** ERRATA 44: the English words before an hour (« until 6 », « till 5 », « by 3 », « from 9 », « at 7 ») */
const HOUR_BEFORE = set('until till til by from at');
/** ERRATA 44: a text that asks a price (« combien », « prix », « coûte », « cher », « estimé », « soumission », « quote », « how
    much ») */
const PRICE_ASK = set('combien prix coute coutent coutera couterait cher chere estime estimee soumission quote');
const priceAsked = (x: Text) => x.T.some((t, k) => PRICE_ASK.has(t.w) || (t.w === 'much' && x.T[k - 1]?.w === 'how'));
/** a 24-hour time (« 1430 », « 0730 ») */
const time24 = (w: string) => /^(?:[01]\d|2[0-3])[0-5]\d$/.test(w);
/** « at » right after a street's name, as net 2's (f) reads a name (a name of the region's list, on file or a near-match,
    written with a capital or no French word: « can you come at 7 » is an hour): « Fleury at 12 » is the English « Fleury au
    12 », never an hour (round 8: ERRATA 44's « at N » under the veto, read before it too) */
function streetBeforeAt(x: Text, p: number): boolean {
  let k = p - 1;
  if (k < 0 || !/^[ \t,]+$/.test(raw(x, k)) || !/^\p{L}/u.test(x.T[k].w)) return false;
  while (k > 0 && gap(x, k - 1) === 'join') k--;
  const s = nameAt(x, k);
  return !!s && s.end === p - 1 && (x.T[k].up || !FRENCH.has(runText(x, s.k, s.end)));
}
/** ERRATA 44's closed contexts (round 8), or null: `date` (« du 22 au 29 », « entre le 12 et le 15 », days 1–31), `time`
    (« 9 to 5 », « until / till / by / from / at N » with N of 1–12 or a 24-hour time; « jusqu'à N », « à partir de N » with N
    of 1–24 or a 24-hour time), `time24` (a 24-hour time beside a word of time: « done 1610 », « ETA 1430 »), `code` (a number
    joined by a dash to a group holding letters: « 15400-PLM-A02 »; never a civic's letter « 4500-A »), `price` (in a text that
    asks a price, 2–4 digits then « ? »: « C'est combien? 250? 300? ») */
function priceWin(x: Text, n: Num, p: number, pw: string): string | null {
  if (n.last !== n.i || n.decimal || n.tail) return null;
  const v = Number(n.value), bef = x.f.slice(Math.max(0, n.start - 24), n.start), rest = x.f.slice(n.end, n.end + 24);
  const day = (s: string) => Number(s) >= 1 && Number(s) <= 31;
  const hour12 = (s: string) => /^\d{1,2}$/.test(s) && Number(s) >= 1 && Number(s) <= 12;
  // a date range of days: « du 22 au 29 », « entre le 12 et le 15 » (both numbers); a house word after it makes it where
  // someone lives, as for a bare day (ERRATA 47 R2: « Beaubien du 9 au 11, la maison grise »)
  if (n.digits <= 2 && day(n.value) && !houseAfter(x, n)) {
    let m = /^[ \t]+au[ \t]+(\d{1,2})(?![\p{L}\p{N}])/u.exec(rest);
    if (m && day(m[1]) && /(?:^|[^\p{L}\p{N}])du[ \t]+$/u.test(bef)) return 'date';
    m = /(?:^|[^\p{L}\p{N}])du[ \t]+(\d{1,2})[ \t]+au[ \t]+$/u.exec(bef);
    if (m && day(m[1])) return 'date';
    m = /^[ \t]+et[ \t]+le[ \t]+(\d{1,2})(?![\p{L}\p{N}])/u.exec(rest);
    if (m && day(m[1]) && /(?:^|[^\p{L}\p{N}])entre[ \t]+le[ \t]+$/u.test(bef)) return 'date';
    m = /(?:^|[^\p{L}\p{N}])entre[ \t]+le[ \t]+(\d{1,2})[ \t]+et[ \t]+le[ \t]+$/u.exec(bef);
    if (m && day(m[1])) return 'date';
  }
  const hourOr24 = hour12(n.value) || (n.digits === 4 && time24(n.value));
  // English: « 9 to 5 » (each side an hour of 1–12 or a 24-hour time), « until / till / by / from / at N »
  if (hourOr24) {
    const m = /^[ \t]+to[ \t]+(\d{1,4})(?![\p{L}\p{N}])/u.exec(rest);
    if (m && (hour12(m[1]) || (m[1].length === 4 && time24(m[1])))) return n.digits === 4 ? 'time24' : 'time';
    const b = /(?:^|[^\p{L}\p{N}])(\d{1,4})[ \t]+to[ \t]+$/u.exec(bef);
    if (b && (hour12(b[1]) || (b[1].length === 4 && time24(b[1])))) return n.digits === 4 ? 'time24' : 'time';
    // (« at » is also the English « au »: never an hour right after a street's name, « Fleury at 12 »: `streetBeforeAt`)
    if (p >= 0 && /^[ \t]+$/.test(raw(x, p)) && HOUR_BEFORE.has(pw) && !(pw === 'at' && streetBeforeAt(x, p))) return n.digits === 4 ? 'time24' : 'time';
  }
  // French: « jusqu'à 6 », « à partir de 9 » (an hour of 1–24 or a 24-hour time)
  if ((n.digits <= 2 && v >= 1 && v <= 24) || (n.digits === 4 && time24(n.value))) {
    const kind = n.digits === 4 ? 'time24' : 'time';
    if (p >= 1 && pw === 'a' && x.T[p - 1].w === 'jusqu' && raw(x, p - 1) === "'" && /^[ \t]+$/.test(raw(x, p))) return kind;
    if (p >= 2 && pw === 'de' && x.T[p - 1].w === 'partir' && accentedA(x, p - 2) && /^[ \t]+$/.test(raw(x, p))) return kind;
  }
  // a 24-hour time right beside a word of time (« done 1610 », « ETA: 1430 », « 1610 done »)
  if (n.digits === 4 && time24(n.value)) {
    const bp = before(x, n, /^[ \t:]+$/);
    if ((bp >= 0 && TIME_WORDS.has(x.T[bp].w)) || (gap(x, n.last) === 'space' && TIME_WORDS.has(x.T[n.last + 1]?.w ?? ''))) return 'time24';
  }
  // a part's code: the number, a dash, a group holding letters (« 15400-PLM-A02 », « 15400-RTA-003 »)
  // (the veto read after the whole code: « 15400-PLM papineau » is no part)
  if (raw(x, n.last) === '-' && x.T[n.last + 1] && /\p{L}/u.test(x.T[n.last + 1].w) && (x.T[n.last + 1].w.length >= 2 || gap(x, n.last + 1) === 'join')) {
    return streetAfter(x, runEnd(x, n.last), n.digits) ? null : 'code';
  }
  // a price asked: 2–4 digits then « ? » in a text that asks a price, never right after « au / à / chez / sur / at » (ERRATA
  // 48, round 9: « C'est combien pour venir au 4520? » is where)
  if (n.digits >= 2 && n.digits <= 4 && /^[ \t]*\?/.test(rest) && priceAsked(x) && !placeBefore(x, p)) return 'price';
  return null;
}
/** the shop's services: a price said right after one (« Alignement 129 », « pose 120 ») or « pour » one after it (round 7) */
const SERVICE_WORDS = set('alignement rotation inspection vidange diagnostic diag pose balancement installation montage changement remplacement main-d-oeuvre mo');
/** the token p before a number is « au / à / chez / sur / at »: the number is a place's (round 9: ERRATA 47 R2, « au 12 pour la
    vidange » is no price; ERRATA 48, « C'est combien pour venir au 4520? » is no price asked) */
const placeBefore = (x: Text, p: number) => p >= 0 && (['au', 'chez', 'sur', 'at'].includes(x.T[p].w) || accentedA(x, p));
/** « 95 pour l'inspection », « 129 pour l'alignement », « 2 pour 24 $ » is the money's: a service (or a sign of money) after « pour (le / la / l') » */
function servicePriceAfter(x: Text, n: Num): boolean {
  if (gap(x, n.last) !== 'space' || x.T[n.last + 1]?.w !== 'pour') return false;
  let k = n.last + 2;
  if (/^(?:le|la|les|l|un|une)$/.test(x.T[k]?.w ?? '')) k++;
  return SERVICE_WORDS.has(x.T[k]?.w ?? '') || SERVICE_WORDS.has(runText(x, k, runEnd(x, k)));
}
/** before « le » + a day: a time's prepositions (« avant le 20 », « pour le 22 », « dès le 3 »); « jusqu'au 15 » */
const DATE_PREP = set('avant apres pour des depuis partir dici ici');
/** what follows a bare day said as a date (« revenir le 18 pour les pneus », « le 22 si possible », « le 9 ou le 10 ») */
const AFTER_DATE = set('pour si ou et avec sans entre vers apres avant prochain matin soir midi am pm car parce sinon');
/** a day 1–31 said bare as a date (round 7, ERRATA 41's price; ERRATA 31 withdrawn): « avant le 20, priorité », « jusqu'au 15,
    il revient », « revenir le 18 pour les pneus », « pour le 22 si possible » */
function bareDate(x: Text, n: Num): boolean {
  const v = Number(n.value);
  if (n.digits > 2 || n.tail || v < 1 || v > 31) return false;
  const p = before(x, n, /^[ ]+$/);
  if (p < 0) return false;
  const pw = x.T[p].w;
  if (pw === 'au' && x.T[p - 1]?.w === 'jusqu') return true;
  if (pw !== 'le') return false;
  // (never before « sur / dans / on » and a name: « pour le 12 sur Zorblatt » is where)
  if (gap(x, n.last) === 'space' && BETWEEN.has(x.T[n.last + 1]?.w ?? '')) return false;
  if (p > 0 && /^[ ']+$/.test(raw(x, p - 1)) && DATE_PREP.has(x.T[p - 1].w)) return true;
  return gap(x, n.last) === 'space' && AFTER_DATE.has(x.T[n.last + 1]?.w ?? '');
}
/** a past participle of the shop after a count (« 4 posés », « 2 changés »), « en stock », a ratio (« 7 fois sur 10 », « 4 sur
    5 »: both numbers), a rate (« 2 par cylindre »), a weekday (« 4 lundi »), « à » and a town (« 2 à Longueuil »): what they count (round 7) */
const DONE_PLURAL = set('poses posees installes installees changes changees montes montees balances faits faites commandes commandees vendus vendues livres livrees repares reparees remplaces remplacees');
function countMore(x: Text, n: Num): boolean {
  if (n.digits > 2 || n.last !== n.i) return false;
  const p0 = n.i - 1;
  if (p0 > 0 && x.T[p0].w === 'sur' && /^[ ]+$/.test(raw(x, p0)) && /^[ ]+$/.test(raw(x, p0 - 1)) && (/^\d{1,3}$/.test(x.T[p0 - 1].w) || x.T[p0 - 1].w === 'fois')) return true;
  if (gap(x, n.last) !== 'space') return false;
  const a = x.T[n.last + 1]?.w ?? '', b = x.T[n.last + 2]?.w ?? '';
  if (DONE_PLURAL.has(a) || (DONE.has(a) && Number(n.value) <= 1) || WEEKDAYS.has(a)) return true;
  if (a === 'en' && (b === 'stock' || b === 'inventaire')) return true;
  if (a === 'sur' && /^\d{1,3}$/.test(b)) return true;
  if (a === 'par' && /^\p{L}/u.test(b) && !streetAt(x, n.last + 2)) return true;
  return accentedA(x, n.last + 1) && TOWNS.has(b);
}
/** things that carry a number of their own in a shop (« pont 2 », « clé numéro 7 », « bobine 2 ») */
const THING_NUMBERED = set('pont cle cles bobine bobines cylindre cylindres injecteur injecteurs baie casier tiroir etagere tablette bac groupe');
/** « à payer » right after the number (« reste 40 à payer ») */
const payAfter = (x: Text, n: Num) => gap(x, n.last) === 'space' && x.T[n.last + 1]?.w === 'a' && x.T[n.last + 2]?.w === 'payer';
/** a name follows the letter written apart after the number (« 450 A Zorblatt »): a word that is no small word, measure,
    state, countable noun nor shop word */
function nameAfterLetter(x: Text, n: Num): boolean {
  const k = n.last + 1;
  if (gap(x, k) !== 'space' || !x.T[k + 1]) return false;
  const w = x.T[k + 1].w;
  return /^\p{L}/u.test(w) && !(STOP.has(w) || COMMON.has(w) || SAID.has(w) || DONE.has(w) || COUNTED.has(w) || SHOP.has(w));
}

/* ———— the rules ———— */

/** a unit stands right before the number (« app numéro 3 », « local 12 », « porte 2 », « suite #1100 », « logement: 4 ») */
function unitBefore(x: Text, n: Num): boolean {
  const signs = /^[ \t.#:°-]*$/;
  let k = n.i - 1;
  if (k < 0 || !signs.test(x.f.slice(x.T[k].e, n.start))) return false;
  if (UNIT_NO.has(x.T[k].w) && k > 0 && signs.test(raw(x, k - 1))) k--;
  return UNIT_BEFORE.has(x.T[k].w);
}
/** the plural of a car, a brand or a colour of the deny list (« grises », « Golfs »): one letter off its street */
const pluralOfCar = (w: string) => /[sx]$/.test(w) && ['car', 'brand', 'colour'].includes(denyKind(w.slice(0, -1)) ?? '');
/** ERRATA 26's closed exceptions to the street veto: a car's year (1950–2039) (a) right after the car's words, a deny-list
    name after it (« Civic 2012 grise », « Honda Civic 2018 Sport »), (b) right before a make AND that make's model (« 2015
    Ford F-150 », « 2012 Mercedes C300 »); a count of 1 or 2 digits right before a car, a brand or a colour that is a street:
    in the plural (« 2 grises »), in a list of counts one of whose things is no street (« 2 Golf et 1 Jetta »; never « 12
    traverse et 8 canyon », a list of addresses), or with that car's or brand's model or size after it (« 4 Cooper CS5 ») */
function spared(x: Text, n: Num, s: Street): boolean {
  if (s.typed || s.onFile) return false;
  const w = x.T[s.k].w, right = s.k === n.last + 1;
  // ERRATA 40.1: a day 1–31 (or « 1er ») right before a month's name is a date, even when the month is a street of the
  // region (« lundi 4 janvier », « au 9 janvier », « sam. 4 sept. »: Rue Janvier, Chemin des Sept); a unit word or a strong
  // lead before it was read first (`hiddenWhy`)
  if (right && s.k === s.end && MONTHS.has(w) && n.digits <= 2 && n.last === n.i && (!n.tail || n.tail === 'er') && Number(n.value) >= 1 && Number(n.value) <= 31) return true;
  const after = right && /^[ \t]+$|^-$/.test(raw(x, s.k)) ? x.T[s.k + 1] : undefined;
  /** the token is one of the list's models (a code glued to its number counts by its letters: « C300 », « F150 ») */
  const oneOf = (list: string | undefined, t?: Tok) => !!t && !!list && (list.split(' ').includes(t.w) || (/^\p{L}+\d/u.test(t.w) && list.split(' ').includes(t.w.replace(/\d.*$/, ''))));
  if (n.digits === 4 && !n.tail && n.last === n.i && YEAR.test(n.value)) {
    if (s.near || !s.deny) return false;
    const p = before(x, n, /^[ -]+$/);
    // (a) after the car's words, never before another make or model (« civic 1985 lincoln », « mazda 2001 pontiac », « ford
    // escape 1999 malibu »: verify6 #35, #37, #38): a colour, a trim or a common word only
    return (p >= 0 && carBefore(x, p) && !(right && otherCar(w))) || (right && oneOf(MAKE_MODELS[w], after));
  }
  if (n.digits > 2 || !right) return false;
  if (pluralOfCar(w)) return true;
  if (s.near || !s.deny || s.deny === 'other') return false;
  /** the token after the car, the brand or the colour at k is its model or its size (« Cooper CS5 », « General Altimax »,
      « Grand Cherokee », « Express 2500 », « Michelin 225/65R17 ») */
  const modelAfter = (k: number) => {
    const t = /^[ \t]+$|^-$/.test(raw(x, k)) ? x.T[k + 1] : undefined;
    return !!t && (oneOf(BRAND_LINES[x.T[k].w], t) || CAR_WORDS.has(t.w) || CAR_CODE(t.w) || modelNumber(x, k + 1) || /^\d{3}\/\d{2}/.test(x.f.slice(t.s, t.s + 6)));
  };
  const partner = listPartner(x, n);
  if (partner >= 0) {
    // a list of counts of cars, brands or colours (« 2 Golf et 1 Jetta »), the other one no street or with its model: never a
    // count of something else (« 12 golf, 2 chiens », « 9 royal et 2 autos »: verify6 #30–34, round 7)
    const t = x.T[partner + 1];
    const same = !!t && (['car', 'brand', 'colour'].includes(denyKind(t.w) ?? '') || pluralOfCar(t.w) || CAR_WORDS.has(t.w));
    if (same && (!streetAt(x, partner + 1) || modelAfter(partner + 1))) return true;
  }
  return !!after && modelAfter(s.k);
}
/** a make or a model (not a trim: « Lariat », « Sport », « Limited » are words of a car's name after its year) */
const TRIM_WORDS = set('laramie denali lariat rubicon sahara overland latitude limited sport touring platinum hybride hybrid hemi duramax ecoboost vortec cummins powerstroke tdi turbo grand model');
const otherCar = (w: string) => !TRIM_WORDS.has(w) && !TRIMS.has(w) && (MAKES.has(w) || MODELS.has(w) || MORE_MODELS.has(w) || MODELS_MORE.has(w));
/** « je suis à », « j'suis à », « jsuis à », « chu à », « on est à », « c'est à », « nous sommes à », « chez nous / moi à »
    right before the number (« à » or « a ») */
function presenceBefore(x: Text, n: Num): boolean {
  const k = n.i - 1;
  if (k < 1 || x.T[k].w !== 'a' || !/^[ \t]+$/.test(raw(x, k)) || !/^[ \t]+$/.test(raw(x, k - 1))) return false;
  const v = x.T[k - 1].w, u = x.T[k - 2]?.w ?? '';
  return PRESENCE_VERBS.has(v) || (v === 'est' && (u === 'on' || u === 'c')) || ((v === 'nous' || v === 'moi') && u === 'chez');
}
const PRESENCE_VERBS = set('suis jsuis chu chui chuis sommes');
/** what still explains a number after « je suis à »: money, a unit (« à 5 minutes », « à 15 km », « à 10 h »), a date, a count */
const PRESENCE_OK = set('price unit date count decimal round ordinal fois');
/** a street, a near-match or a street type within the `words` words after token `last` (ERRATA 38: what a 24-hour time
    must not have after it), whatever stands between */
function streetWithin(x: Text, last: number, words: number): boolean {
  for (let k = last + 1, w = 0; k < x.T.length && w < words; k++, w++) {
    if (inMask(x, k)) return false;
    if (/^\p{L}/u.test(x.T[k].w) && streetAt(x, k)) return true;
  }
  return false;
}
/** why the number is hidden (the rules of the layer's head), or '' when it stays: `unit` (ERRATA 30), `lead` (a lead that
    says where someone lives), `street:typed / file / region / deny / near` (ERRATA 26, 27b: the kind of street near it),
    `street:glued` (a street's name glued to the number: « 14papineau »),
    `deny` (3–5 digits nothing explains: ERRATA 21), `time-street` (a 24-hour time a street follows within 3 words, ERRATA
    38, or in a text that mentions a street), `word` (1–2 digits a word follows: ERRATA 27a); `street` the street near it */
function hidden(x: Text, n: Num, mentioned: boolean): { why: string; street: Street | null } {
  const r = hiddenWhy(x, n, mentioned);
  // the street a hidden CIVIC stands before (ERRATA 36 f): a number nothing explains, or one a lead says is where someone is
  // (« je suis à [n°] beaubein »; never « facture [n°] Julie »: a document's number the veto hid is no civic)
  const civic = (r.startsWith('street:') && r !== 'street:glued' && !explained(x, n)) || r === 'lead';
  return { why: r, street: civic ? streetAfter(x, n.last, n.digits) : null };
}
function hiddenWhy(x: Text, n: Num, mentioned: boolean): string {
  // a number glued to a street's name (« jsuis au 14papineau », a missed space): the letters are the word after it
  const w = saint(n.tail);
  if (n.tail.length >= 3 && !VOCABULARY.has(w) && ((KNOWN.get(w) ?? []).some((c) => c.length === 1) || (REGION.get(w) ?? []).some((c) => c.length === 1))) return 'street:glued';
  // … or a near-match of one (« 12lajeunese », verify6 #58: a typo glued; 7 letters at least — « 4MATIC » stays —, no everyday word)
  if (n.tail.length >= 7 && !everyday(w) && nearName([w])) return 'street:glued';
  const near = streetAfter(x, n.last, n.digits);
  const nearWhy = near ? `street:${near.typed ? 'typed' : near.onFile ? 'file' : near.near ? 'near' : near.deny ? 'deny' : 'region'}` : '';
  if (n.digits > 5) return nearWhy;
  if (unitBefore(x, n)) return 'unit';
  // ERRATA 47 R2 (round 9): the words that name a civic (« numéro civique 12 », « le numéro c'est 9 », « house number 12 »)
  if (CIVIC_WORDS.test(x.f.slice(Math.max(0, n.start - 40), n.start))) return 'lead';
  const pg = n.i > 0 ? x.f.slice(x.T[n.i - 1].e, n.start) : '';
  if (n.i > 0 && /^[\s:–-]*$/.test(pg) && leadBefore(x, n.i).strong) {
    const at = /^[ :]+$/.test(pg) && /^(?:au|at|chez|adresse|address|addr)$/.test(x.T[n.i - 1].w);
    const a = rightAfter(x, n);
    // (a month that is a street of the region after a strong lead: ERRATA 40.1, « j'habite 9 janvier » is no date)
    const monthStreet = MONTHS.has(a) && gap(x, n.last) === 'space' && !!streetAt(x, n.last + 1);
    return at || !(a === '$' || a === '%' || CURRENCY.has(a) || UNITS.has(a) || (MONTHS.has(a) && n.digits <= 2 && !monthStreet) || payAfter(x, n)) ? 'lead' : '';
  }
  // ERRATA 38: « je suis à / on est à / c'est à / chez nous à » + a number: where someone is, never a time unless written
  // « h » or « : » (« je suis à 1145 juste à côté de Fleury »)
  if (presenceBefore(x, n)) {
    const why = explained(x, n);
    if (!why || !PRESENCE_OK.has(why)) return 'lead';
  }
  if (near && !spared(x, n, near)) return nearWhy;
  const why = explained(x, n);
  // a 24-hour time (ERRATA 34) stays only when no street, near-match or street type follows within 3 words (ERRATA 38), and
  // (decision, fix7) in a text that mentions no street (« on est sur wagner, à 1430 »: the deny-list name in lower case is
  // no « [rue] », so the time must go)
  if (n.digits >= 3) return !why ? 'deny' : why === 'time24' && (mentioned || streetWithin(x, n.last, 3)) ? 'time-street' : '';
  // ERRATA 42 P2: a text that is ONLY « le / au / # / n° / no / numéro / number » and a number of 1 or 2 digits (or that
  // number alone; signs and emoji allowed) → « [n°] », whatever explains it: the second text of a thread (« Fleury svp » /
  // « le 12 »); never an ordinal (« le 1er »); round 9: « número », « c'est », « it's » (ERRATA 47 R2: « c'est 14 ») and
  // « at » (ERRATA 48: « Fleury please » / « at 12 ») too
  if (n.last === n.i && !n.decimal && (!n.tail || /^[a-d]$/.test(n.tail)) && /^[^\p{L}\p{N}]*$/u.test(x.o.slice(n.end))
    && /^[^\p{L}\p{N}]*(?:(?:le|au|at|no|n°|numero|numéro|número|number|num|c[’']? ?est|it[’']?s)[^\p{L}\p{N}]*)?$/iu.test(x.o.slice(0, n.start))) return 'lead';
  if (!why && !!x.T[n.last + 1] && /^\p{L}/u.test(x.T[n.last + 1].w)) return 'word';
  // ERRATA 18, 20: a weak lead (« au », « at », « chez nous », « c'est le ») before a number of 1 or 2 digits nothing explains
  // and nothing follows on its line (« sur avalon⏎au 12 », « c'est le 7 ») → « [n°] »
  if (!why && /^[^\p{L}\p{N}\n]*(?:\n|$)/u.test(x.f.slice(n.end)) && /^[ \t:]*$/.test(pg) && n.i > 0 && leadBefore(x, n.i).lead) return 'lead';
  return '';
}
/** ERRATA 43: a unit word then ONE letter (« app B », « unit C », « logement no D ») — a unit, the letter hidden; never a
    one-letter word of French or English (« suite à », « l'app a planté », « app y est », « the app I use »), never a code
    (« app B12 », « B-12 ») */
function unitLetter(x: Text, i: number): boolean {
  const t = x.T[i];
  if (t.w.length !== 1 || !/^[A-Za-z]$/.test(x.o.slice(t.s, t.e)) || /^[ayiI]$/.test(x.o.slice(t.s, t.e)) || (x.T[i + 1] && gap(x, i) === 'join')) return false;
  const signs = /^[ \t.#:°-]*$/;
  let k = i - 1;
  if (k < 0 || !signs.test(x.f.slice(x.T[k].e, t.s)) || x.f.slice(x.T[k].e, t.s) === '') return false;
  if (UNIT_NO.has(x.T[k].w) && k > 0 && signs.test(raw(x, k - 1))) k--;
  return UNIT_BEFORE.has(x.T[k].w);
}
/** the numbers the backstop hides in a text already read, in order, each with why (`hidden`) and the street near it */
function backstopIn(x: Text, mentioned: boolean): (Span & { why: string; street: Street | null })[] {
  const out: (Span & { why: string; street: Street | null })[] = [];
  for (let i = 0; i < x.T.length; i++) {
    if (unitLetter(x, i)) { out.push({ start: x.T[i].s, end: x.T[i].e, why: 'unit', street: null }); continue; }
    if (!/^\d/.test(x.T[i].w)) continue;
    const { n, skip } = numAt(x, i);
    const h = n ? hidden(x, n, mentioned) : null;
    if (n && h && h.why) out.push({ start: n.start, end: n.end, why: h.why, street: h.street });
    i = skip;
  }
  return out;
}
/** the numbers the backstop hides, in order, each with why (`hidden`) */
export function backstopReasons(text: string): (Span & { why: string })[] {
  const x = read(String(text ?? ''));
  return backstopIn(x, mentionsIn(x, {}, [], true).length > 0).map(({ start, end, why }) => ({ start, end, why }));
}
/** the numbers the backstop hides, in order */
export const backstopSpans = (text: string): Span[] => backstopReasons(text).map(({ start, end }) => ({ start, end }));

/* ———— ERRATA 28: ONE normalisation, before every layer; Meta receives the normalised text ———— */
/** the dingbat and double-circled digits NFKC leaves alone: [first, last, value of the first] (« ❶ », « ➀ », « ⓫ », « ⓵ »,
    « ⓿ »: ERRATA 28, 37) */
const DINGBAT_DIGITS: readonly (readonly [number, number, number])[] = [[0x2776, 0x277f, 1], [0x2780, 0x2789, 1], [0x278a, 0x2793, 1], [0x24eb, 0x24f4, 11], [0x24f5, 0x24fe, 1], [0x24ff, 0x24ff, 0], [0x1f10b, 0x1f10c, 0]];
/** a decimal digit of any script → its ASCII digit: Unicode puts each script's ten digits in a row from its 0 (checked on
    every code point: each run of digits is whole tens, starting at a 0) */
function asciiDigit(d: string): string {
  const cp = d.codePointAt(0)!;
  let z = cp;
  while (/\p{Nd}/u.test(String.fromCodePoint(z - 1))) z--;
  return String((cp - z) % 10);
}
/** ERRATA 28, before every layer: NFKC (fullwidth, mathematical, circled, superscript and subscript digits and letters →
    ASCII); every decimal digit of any script (Arabic-Indic, Persian, Devanagari, Thai…) and the dingbat circled digits →
    ASCII; a keycap (« 4️⃣ ») or a mark on a digit → the digit; format and invisible characters dropped (\p{Cf}: soft hyphen,
    zero-width spaces and joiners, word joiner, BOM, direction marks…; variation selectors; the combining grapheme joiner;
    the Mongolian vowel separator); the blank fillers (Hangul, Braille) and every Unicode space or tab → a plain space; the
    Unicode line breaks (U+2028, U+2029, U+0085, vertical tab, form feed, a carriage return) → a line break. What the scrub
    returns is this text: Meta receives it normalised */
export function normalise(s: string): string {
  return String(s ?? '').normalize('NFKC')
    .replace(/[^\x00-\x7f]/gu, (c) => {
      if (/\p{Nd}/u.test(c)) return asciiDigit(c);
      const cp = c.codePointAt(0)!, d = DINGBAT_DIGITS.find(([a, b]) => cp >= a && cp <= b);
      return d ? String(d[2] + cp - d[0]) : c;
    })
    .replace(/([0-9])\p{M}+/gu, '$1')
    .replace(/[\p{Cf}\u034f\u180e\ufe00-\ufe0f\u{e0100}-\u{e01ef}]/gu, '')
    .replace(/[\u115f\u1160\u3164\uffa0\u2800\p{Zs}\t]/gu, ' ')
    .replace(/\r\n?|[\u2028\u2029\u0085\v\f]/g, '\n')
    // ERRATA 37 (U): a unit word glued to its number is two words (« app3 » → « app 3 », « unité3 », « apt2 », « log4 »)
    .replace(GLUED_UNIT_WORD, '$1 ');
}
/** a unit word glued to the number after it (ERRATA 37 U; the closed list of ERRATA 30, with « condo » and « chambre »;
    ERRATA 47 R2's words) */
const GLUED_UNIT_WORD = /(?<![\p{L}\p{N}])(app|appt|apt|appart|appartement|apartment|apartamento|departamento|apto|apartman|apatman|logement|log|unit[eé]|unit|suite|local|bureau|porte|condo|chambre)(?=[0-9])/giu;

/** a string with every number, e-mail, street address (`addressSpans`: the generic forms, the streets of our own files
    and of the region, with their unit), postal code, position, link and token replaced by its word, then (the fourth and
    last layer, ERRATA 21, 26–31) every number whose fate is to be hidden (« [n°] »: a unit before it, a street near it,
    3–5 digits nothing closed explains, 1–2 digits a word follows or in a text that names a street); the text is normalised first (`normalise`, ERRATA 28); the uuids are set aside (« 94889266-adaa-… »
    would read as a phone number) and put back after */
export function scrubText(s: string, as: ScrubAs = {}): string {
  return scrubExplained(s, as).text;
}
/** the same, with the numbers the fourth layer hid and the street mentions net 2 hid, and why: what the price measures
    read (fix6-proofs, fix7-proofs); `as.numbers === false`: every layer but the number layer (the second read's words,
    ERRATA 40.4: Meta wrote those numbers); `as.names`: a name field (net 2 never reads it: ERRATA 55) */
export function scrubExplained(s: string, as: ScrubAs = {}): { text: string; hidden: { number: string; why: string }[]; streets: { name: string; why: string }[] } {
  const ids: string[] = [];
  let out = normalise(s).replace(UUID_IN, (id) => (ids.length < 0x17ff ? `\ue000${String.fromCharCode(0xe100 + ids.push(id) - 1)}\ue001` : id));
  for (const [re, word] of BEFORE) out = out.replace(re, word);
  out = phones(out);
  for (const [re, word] of BEFORE_AFTER_PHONES) out = out.replace(re, word);
  out = replaceSpans(out, withUnits(out, addressSpans(out)), '[adresse]');
  for (const [re, word] of AFTER) out = out.replace(re, word);
  out = localPhone(out);
  // the two nets (ERRATA 36): the number layer (ERRATA 21, 26–30, 34, 37, 38: a number's fate) and the street mentions
  const x = read(out);
  const nums = as.numbers === false ? [] : backstopIn(x, mentionsIn(x, as, [], true).length > 0);
  const civics = nums.flatMap((h) => (h.street && /^(?:street:(?:region|near|file)|lead)$/.test(h.why) ? [h.street] : []));
  const streets = mentionsIn(x, as, civics);
  const hidden = nums.map((sp) => ({ number: out.slice(sp.start, sp.end), why: sp.why }));
  const named = streets.map((m) => ({ name: out.slice(m.start, m.end), why: m.why }));
  const all = [...nums.filter((h) => !streets.some((m) => h.start < m.end && h.end > m.start)).map((h) => ({ start: h.start, end: h.end, word: '[n°]' })),
    ...streets.map((m) => ({ start: m.start, end: m.end, word: '[rue]' }))].sort((a, b) => a.start - b.start);
  let o2 = '', at = 0;
  for (const sp of all) { o2 += out.slice(at, sp.start) + sp.word; at = sp.end; }
  out = (o2 + out.slice(at)).replace(TOKEN, token);
  return { text: ids.length ? out.replace(KEPT, (_m, c: string) => ids[c.charCodeAt(0) - 0xe100]) : out, hidden, streets: named };
}

/** one line of at most `max` characters (a quote on a card, a conversation's message): scrubbed, spaces folded, clipped
    with « … » */
export function scrubLine(s: string, max = 140, as: ScrubAs = {}): string {
  const one = scrubText(s, as).replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one;
}

/** a picture or a document that came with a text (GoHighLevel's `files`): its word, never its address */
export function fileWord(name: string): '[photo]' | '[document]' {
  return /\.(?:jpe?g|png|gif|heic|heif|webp|bmp)(?:[?#]|$)/i.test(name) ? '[photo]' : '[document]';
}

/** a number that reads as a Québec latitude or longitude (4 decimals and more, 40 to 80 in absolute value): the guard of
    a position that a tool would put under a name the deny list does not know */
function looksLikePosition(n: number): boolean {
  const a = Math.abs(n);
  if (!Number.isFinite(n) || a < 40 || a > 80) return false;
  const dec = String(n).split('.')[1] || '';
  return dec.length >= 4;
}

/** a tool result as Meta reads it, at most `max` characters of JSON (§5.3.5: 12 000): too long, its longest lists are
    shortened (the first rows kept) and it says `"truncated": true` with `next` (ask something narrower); a result that
    still does not fit keeps only its words, clipped. Always valid JSON */
export function clipJson(v: unknown, max = 12_000): string {
  const whole = JSON.stringify(v ?? null);
  if (whole.length <= max) return whole;
  const next = 'Résultat coupé : demande une période, une recherche ou un client plus précis.';
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const o: Record<string, unknown> = { ...(v as Record<string, unknown>), truncated: true, next };
    for (let guard = 0; guard < 40; guard++) {
      const s = JSON.stringify(o);
      if (s.length <= max) return s;
      const lists = Object.entries(o).filter(([, x]) => Array.isArray(x) && x.length > 0) as [string, unknown[]][];
      if (!lists.length) break;
      const [k, list] = lists.reduce((a, b) => (JSON.stringify(b[1]).length > JSON.stringify(a[1]).length ? b : a));
      o[k] = list.slice(0, Math.floor(list.length / 2));
    }
  } else if (Array.isArray(v)) {
    return clipJson({ rows: v }, max);
  }
  return JSON.stringify({ truncated: true, next, text: whole.slice(0, Math.max(0, max - 300)) });
}

/** the keys whose value is a name read from a name column (a customer's, a member's, a company's, a vehicle's): never read
    by net 2 (ERRATA 36: « Marc Gagnon » is no street even when « rue Gagnon » is on file; ERRATA 55: « Alice Côté » under the
    agenda's `customer`, a driver, a vehicle's name, a quote's contact) — every tool's name field is under one of them
    (src/features/muse/scrub-names.test.ts lists them); an object under one is walked with its own keys */
export const NAME_KEYS: ReadonlySet<string> = set('name names first_name last_name full_name short_name company customer_name staff_name by who ' +
  'customer driver vehicle contact_name');
/** the mark of the server's own words (ERRATA 40.1) */
const OWN = Symbol('own');
/** words our code built from a date or a moment (« jeu. 17 déc. · 13 h – 17 h », « samedi 4 janvier »): never scrubbed
    (ERRATA 40.1); typed as a string, it is one everywhere (JSON writes it as one) */
export function own(words: string): string {
  return Object.assign(new String(words), { [OWN]: true }) as unknown as string;
}
/** the mark of words the server glued from pieces (ERRATA 65) */
const GLUED = Symbol('glued');
/** one piece of words the server glued (ERRATA 65): free text (a string), a name read from a NAME FIELD (`name`: scrubbed as
    a name, never by net 2, as ERRATA 55), or the server's own words (`own`: a job's « #8373 », never scrubbed) */
export type SaidPart = string | { name: string } | { own: string };
/** a sentence the server built from pieces (a card's title « Annuler le rendez-vous #8373 · Louis Hébert », a late line
    « Chloé Martin sera en retard de 45 min »): each piece reaches Meta as what it is; typed as a string, it is one
    everywhere (JSON writes it as one) */
export function said(parts: readonly SaidPart[]): string {
  const text = parts.map((p) => (typeof p === 'string' ? p : 'name' in p ? p.name : p.own)).join('');
  return Object.assign(new String(text), { [GLUED]: parts }) as unknown as string;
}
/** what a preview's title and warnings hold that is no free text (ERRATA 65): the names read from NAME FIELDS (a customer's,
    the late stops' customers) and the server's own tokens (a job's « #8373 »); kept in the preview (`said`), read by
    `summaryOf` */
export interface Said { names?: string[]; own?: string[] }
/** a preview's title or warning as pieces (`scrub.said`): each name and own token found in it marked, the rest free text */
export function marked(words: string, s: Said | null | undefined): string {
  const toks = [...(s?.names ?? []).map((t) => ({ t: String(t ?? '').trim(), name: true })), ...(s?.own ?? []).map((t) => ({ t: String(t ?? '').trim(), name: false }))]
    .filter((x) => x.t.length > 0).sort((a, b) => b.t.length - a.t.length);
  if (!toks.length || !words) return words;
  const parts: SaidPart[] = [];
  let rest = words;
  for (;;) {
    let best: { at: number; t: string; name: boolean } | null = null;
    for (const x of toks) { const at = rest.indexOf(x.t); if (at >= 0 && (!best || at < best.at)) best = { at, ...x }; }
    if (!best) break;
    if (best.at > 0) parts.push(rest.slice(0, best.at));
    parts.push(best.name ? { name: best.t } : { own: best.t });
    rest = rest.slice(best.at + best.t.length);
  }
  if (rest) parts.push(rest);
  return parts.some((p) => typeof p !== 'string') ? said(parts) : words;
}
/** words glued one after the other, each keeping its pieces (a `said` sentence) or being free text (a plain string) */
export function glue(...xs: readonly string[]): string {
  const parts: SaidPart[] = xs.flatMap((x) => ((x as unknown) instanceof String && (x as unknown as { [GLUED]?: readonly SaidPart[] })[GLUED]) || [String(x)]);
  return said(parts);
}
/** free words between the pieces: scrubbed, their spaces at both ends kept as they were */
function scrubPiece(s: string, as: ScrubAs): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s)!;
  return m[1] + (m[2] ? scrubText(m[2], as) : '') + m[3];
}
/** a tool's `model` part as it may reach Meta: walked deep, the deny keys dropped, every string scrubbed, the files of a
    text named « [photo] » / « [document] », a position-like number replaced; the input is not changed */
export function scrubDeep(v: unknown, as: ScrubAs = {}): unknown {
  if (typeof v === 'string') return scrubText(v, as);
  // the server's own words (ERRATA 40.1: a day, a moment, built from a date by our code: `own`) are no free text
  if (v instanceof String && (v as String & { [OWN]?: boolean })[OWN]) return String(v);
  // a sentence glued from pieces (ERRATA 65): a name field's name stays a name, the server's own words stay, the rest is free text
  const parts = v instanceof String ? (v as String & { [GLUED]?: readonly SaidPart[] })[GLUED] : undefined;
  if (parts) return parts.map((p) => (typeof p === 'string' ? scrubPiece(p, as) : 'name' in p ? scrubPiece(p.name, { ...as, names: true }) : p.own)).join('');
  if (typeof v === 'number') return looksLikePosition(v) ? '[position]' : v;
  if (Array.isArray(v)) return v.map((y) => scrubDeep(y, as));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (DENY_KEYS.has(k)) continue;
      // a customer's last 4 digits (§7.0: computed on the server from the card part, 4 digits and nothing else): shown as such
      if (k === 'last4' && typeof x === 'string' && /^\d{4}$/.test(x)) { out[k] = x; continue; }
      out[k] = (k === 'files' || k === 'attachments') && Array.isArray(x)
        ? x.map((f) => (typeof f === 'string' ? fileWord(f) : '[document]'))
        : scrubDeep(x, NAME_KEYS.has(k) ? { names: true } : {});
    }
    return out;
  }
  return v;
}
