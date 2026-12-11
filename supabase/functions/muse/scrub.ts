// What reaches Meta (contract §7.0, §12): every string of every tool result (`model` part, walked deep, `activity.data`
// included) and every conversation body is scrubbed here first. A customer's or a team member's number, e-mail, street
// address, postal code, position, link and secret token NEVER leave; « 5W-30 », « P0420 », a 17-character VIN, years,
// prices, names, cities, the 3-character postal area and the ids the model needs to call a tool stay.
// Corpus: tests/fixtures/scrub-qc.json (real texts the app sends, Québec forms, the street forms customers type), read by
// src/features/muse/muse-server.test.ts. The streets of our own files come from the server (streets.ts → setKnownStreets).
// Owner: E1. No import: the app's unit tests read this file.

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
   (ERRATA 18, then 21: default-deny for 3–5 digits, `backstopSpans`, below: not the card's box) (review-server F1, build-verify: « 4500 papineau », « 4500 de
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
  'janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre janv fevr avr juil sept oct nov dec ' +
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
  'janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre janv fevr avr juil sept oct nov dec ' +
  'january february march april may june july august september october november december jan feb mar apr jun jul aug sep ' +
  'h hr hrs heure heures hour hours min mins minute minutes sec secondes seconds am pm ' +
  'dollars dollar bucks piasses piasse piastres piastre balles cents cennes cad usd tx taxes comptant cash ' +
  'km kms kilometres kilometers kmh mph mi miles mile l litres litre liters liter gallons gallon v volts volt a amp amps amperes ' +
  'cca ah psi mm cm po pouces pouce inch inches pieds pied pi feet ft kg lb lbs livres w watts ch hp cv nm rpm tr');
/** the months: a number of 1 or 2 digits before or after one is a date (« le 22 février », « Dec 18 ») */
const MONTHS = set('janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre janv fevr avr juil sept oct nov dec ' +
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
  'bebe bebes enfant bouchon bouchons saison saisons');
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
  'additional used full hiver ete winter summer');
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
interface Text { f: string; T: Tok[] }
function read(text: string): Text {
  const f = fold(text);
  const T: Tok[] = [];
  for (const m of f.matchAll(/[\p{L}\p{N}]+/gu)) {
    const s = m.index!, two = text.slice(s, s + 2), whole = text.slice(s, s + m[0].length);
    T.push({ w: m[0], s, e: s + m[0].length, cap: /^\p{Lu}\p{Ll}/u.test(two), up: /^\p{Lu}/u.test(two), caps: !/\p{Ll}/u.test(whole) && /\p{Lu}.*\p{Lu}/u.test(whole) });
  }
  return { f, T };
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
  if ((w(1) === 'reste' || w(1) === 'restons') && ['je', 'j', 'on', 'nous'].includes(w(2))) return { lead: true, en: false, strong: true };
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
  knownCount++;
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
  KNOWN.clear(); knownCount = 0;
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
  REGION.clear(); regionCount = 0;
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

/** an apartment alone (« app 3 », « apt. 12B », « Unit 1204 ») and a unit-civic alone (« #3-1401 ») */
const UNIT = /(?<![\wÀ-ÿ])(?:appartement|appt|app|apt|unité|unite|unit|logement|suite)\.?[ \t]*#?[ \t]*\d{1,5}[A-Za-z]?(?![\wÀ-ÿ])/gi;
const UNIT_CIVIC = /#\d{1,5}[ \t]?[-–][ \t]?\d{1,6}(?![\w])/g;

/** the patterns before the addresses, in their order: a link before anything inside it, a phone before a coordinate reads
    « 555.1234 », a position before its decimals read as digits, a postal code (any spacing, any case) */
const BEFORE: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(?:https?:\/\/|www\.)\S+/gi, '[lien]'],
  [/\S*(?:client\.html|#(?:t|suivi|invite)=)\S*/gi, '[lien]'],
  // a JWT (its middle part may be short)
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[lien]'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[courriel]'],
  // « 514 555-1234 », « (514) 555-1234 », « 514.555.1234 poste 22 », « +1 438 555 1234 », « 1-514-555-1234 », « 5145551234 »,
  // any dash (« 514–555–1234 », copied from a web page), the last four in pairs (« 514 555 12 34 »); ERRATA 21: in any
  // spacing, a line break or a comma between its groups (« 514⏎555-1234 », « 514,555-1234 », « 514, 555 1234 »)
  [/(?<![\w+])(?:\+?1[\s.,\-–—‒]{0,3})?(?:\(\d{3}\)|\d{3})[\s.,\-–—‒]{0,3}\d{3}[\s.,\-–—‒]{0,3}(?:\d{4}|\d{2}[ .\-–—‒]\d{2})(?:[ ]*(?:poste|post\.|ext\.?|x|#)[ ]*\d{1,6})?(?!\w)/gi, '[téléphone]'],
  // a coordinate; a time's seconds (« 14:02:33.1234 ») stay
  [/(?<![\d:])-?\d{2,3}\.\d{4,}/g, '[position]'],
  // « H2X 1Y4 », « h2x1y4 », « H2X-1Y4 », « h2x  1y4 », « H7N  -  5H9 » (any spaces around the dash: ERRATA 18, A6); ERRATA
  // 21: any spacing between the halves (a line break, 4 spaces), a comma (« h4c,2b8 »), glued to « QC » (« QCH3N1T5 »)
  [/(?:(?<![A-Za-z0-9])|(?<=(?<![A-Za-z0-9])qc))[ABCEGHJ-NPRSTVXY] ?\d ?[ABCEGHJ-NPRSTV-Z][\s.,\-–—]*\d ?[ABCEGHJ-NPRSTV-Z] ?\d(?![A-Za-z0-9])/gi, '[code postal]']
];
/** a local number « 555-1234 », « 555 1234 »: never a model's number then its year (« Lexus RX 350 2015 », « Ford F-250
    2017 », « Transit 250 2019 »: ERRATA 18, A8) */
const LOCAL = /(?<![\w.,])\d{3}[ \t.\-–—‒]\d{4}(?!\w)/g;
function localPhone(s: string): string {
  return s.replace(LOCAL, (m: string, at: number) => {
    if (!yearLike(m.slice(-4)) || !/^\d{3} \d{4}$/.test(m)) return '[téléphone]';
    const before = s.slice(Math.max(0, at - 40), at);
    if (/(?:^|[^\p{L}])[A-Za-z]{1,3}-$/u.test(before)) return m;
    const word = /(?:^|[^\p{L}\p{N}])([\p{L}][\p{L}\p{N}]*) $/u.exec(before)?.[1] ?? '';
    const f = fold(word);
    return /^[A-Z]{1,3}\d?$/.test(word) || MAKES.has(f) || MODELS.has(f) || MORE_MODELS.has(f) ? m : '[téléphone]';
  });
}
/** after the addresses: the apartments and unit-civics left, a local number (`localPhone`), any long run of digits (7 and
    more) */
const AFTER: ReadonlyArray<readonly [RegExp, string]> = [
  [UNIT_CIVIC, '[adresse]'],
  [UNIT, '[adresse]'],
  [/(?<!\w)\d{7,}(?!\w)/g, '[téléphone]']
];
/** the unit right after a street (« 4501 rue Ontario Est #204 », « … Ouest bureau 2300 », « McGill College Ave., Suite
    1100 », « local 4 », « unité 5 », « porte 2 »), read in the folded text: it goes with the street (fix3 A5) */
const UNIT_TAIL = /^(?:[ \t]*,)?[ \t]*(?:#[ \t]?\d{1,5}[a-z]?|(?:appartement|apartment|appt|app|apt|unite|unit|suite|ste|bureau|bur|local|logement|porte|door)\.?[ \t]*(?:#|no\.?|n°)?[ \t]*\d{1,5}[a-z]?)(?![\p{L}\p{N}])/u;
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

/* ———————————— the FOURTH layer (ERRATA 18, then 21: the lead's decision of round 5): the number backstop ————————————
   Recognising every street will always miss some (a name that starts like a common word, a make that is a street, a
   street of no list, the street said in another sentence). An address needs its civic number. So, LAST, on every free text
   going to Meta, after the three street layers:
   - a number of 3 to 5 digits (« 4500 », « 4500A », « 3-2150 », « 12 340 », glued to ANY sign: « ok,3515 », « …6790 »,
     « @2280 ») becomes « [n°] » (DEFAULT-DENY) unless a context RIGHT NEXT to it says what it is (`explained`): a currency
     after it (« 1250 $ », « 800 dollars », « + tx », « 150 de pièces ») or « $ » before; a price word before (« payé 600 »,
     « total 1250 »); a unit after (km, mi, L, V, A, W, CCA, %, lb, po, pi, cc, tr/min, hp, psi, kg…); a time (« 10:30 »,
     « 14:02:33 »), a date in figures (« 2026-12-17 »), a tire size (« 225/65R17 »), a code (« FL-910S », « 2026-0142 »),
     a decimal (« 129,99 »), round thousands (« 98 000 »), a mileage word (« odomètre 134500 », « 187000 au compteur »); a
     year 1950–2039 right after the words of a car (« Silverado 2500 HD 2019 ») or before a make or a model, or after
     « année / modèle / un / une / ma / mon / sa / son / en / depuis » or a month; a model's number after a make or a model
     that has numbers (« F-150 », « RX 350 », « Silverado 1500 », « un 1500 Silverado »); a document's number after
     « facture / soumission / estimation / commande / dossier / bon / PO / réf » (« no / n° / # » between allowed); a
     phone's last 4 shown as such (« (…1234) », « cell …1234 », « finit par 1234 »). Even explained, the number is hidden
     when a street follows it (`streetNear`). NOTHING else keeps it: not « sur / dans / numéro / no » alone, not « en
     route », not the end of a sentence, not a list.
   - a number of 1 or 2 digits becomes « [n°] » when a street follows it, even right after a time (« 9h 12 rue
     villeray ») or in a list of counts (« 2 Tremblay et 1 Gagnon »); after « camion / truck / van / job / équipe /
     voiture / unité » it stays when no street TYPE follows (« camion 2 Denis »).
   - « a street follows » (`streetNear`, ERRATA 21's « within 2 words, across one line break »): a street type with its
     name, or a listed / on-file street, right after the number or after ONE word that can stand between a civic number
     and its street (a letter « 4550 b », « bis », « de / du / des / la / le », « sur / dans / on / in »); never after a
     word that says what the number counts or measures (« 4 pneus d'hiver », « 650 CCA », « 16 h Laval »).
   - a lead that says where someone lives (« j'habite », « adresse », « je reste », « I live at ») before a number → « [n°] »
     whatever follows (but a unit, a currency or a month said right after it when no « au / at / adresse » stands right
     before the number: « j'habite à 4500 km d'ici »); after a weaker lead (« au », « at », « chez nous », « c'est le ») a
     make or a shop word may be a street (« au 12 ranger »), a date or a measure may not (« au 25 décembre »).
   Its words stay (a street name alone is information, like the postal area, §12). The card's address box (words.ts) is not
   this layer: it reads the card's own words from the person's raw texts (§12). */

/** a currency after a number (« 1250 $ », « 800 dollars », « 40 piasses », « 350 tx ») */
const CURRENCY = set('dollars dollar piasses piasse piastres piastre balles bucks cad usd cennes tx taxes tax');
/** after « de » right after a number, money (« 150 de pièces », « 120 de main-d'oeuvre », « 300 de rabais », « 100 de plus ») */
const MONEY_DE = set('pieces piece main rabais reduction plus moins depot acompte pourboire taxes taxe frais credit travail labour labor');
/** a unit after a number (ERRATA 21's list, and what the shop measures: hp, psi, Ah, N·m, kg, mm, cm, ml, gal, hours,
    minutes; never « ch », which is also a street's type: « 400 ch du Coteau ») */
const UNITS = set(
  'km kms kilometres kilometre kilometers kilometer kmh mi miles mile l litres litre liters liter v volts volt a amp amps ampere amperes ' +
  'w watts watt cca lb lbs livres livre po pouces pouce pi pieds pied cc tr rpm hp psi ah nm kg mm cm ml gal gallons gallon ft inch inches ' +
  'h hr hrs heure heures hour hours min mins minute minutes sec secondes seconde seconds');
/** a single letter glued to a number that is a unit (« 1500w », « 12v », « 5l », « 4500h »), never a civic's letter */
const GLUED_UNIT = set('v l w h k');
/** said right before a price (ERRATA 21: payé, coûte, prix, total, montant, dépôt, facturé, chargé; and in English) */
const PRICE_WORDS = set(
  'paye payee payes payees payer coute coutent coutera couterait cout prix total montant depot facture facturee factures chargé charge chargee ' +
  'price cost costs paid deposit fee charged');
/** a document's noun (ERRATA 21: facture, soumission, estimation, commande, dossier, bon, PO, réf; and in English) */
const DOC_NOUNS = set('facture factures soumission soumissions estimation estimations commande commandes dossier dossiers bon po ref reference invoice invoices quote quotes estimate estimates order');
/** between a document's noun and its number (« facture no 1234 », « Réf. n° 7781 ») */
const DOC_NO = set('no n nº num');
/** before a year (« une 2018 Ford », « ma 2012 », « modèle 2019 », « en 2019 », « depuis 2019 ») */
const YEAR_WORDS = set('annee an modele model une un ma mon sa son my en depuis since');
/** makes, models and trims that carry a number (« F-150 », « RX 350 », « Silverado 1500 », « Ram 2500 », « GLC 300 »,
    « Transit 250 », « Mazda 3 », « Model 3 »): a number right after one of them is its model's (never « Corolla 455 »,
    « c 4500 ») */
const NUMBERED_CARS = set(
  'f e silverado sierra ram express savana transit sprinter promaster econoline rx nx gx lx gs ls ux rc glc gle gla gls glk cla cls ml gl ' +
  'slk sl clk qx xc cx mx mkx mkz bmw peugeot volvo saab porsche fiat mercedes benz international hino isuzu ioniq mazda model');
/** a car's trim or version between its model and its year (« Silverado 2500 HD 2019 », « Civic Si 2012 ») */
const TRIMS = set('hd si gt gti xle sle slt lt ltz xlt xl awd fwd rwd quattro xdrive 4matic cross sport limited touring fe phev ev hybride');
/** models sold here that are in none of the lists above (the cars' words around a year) */
const MODELS_MORE = set(
  'niro ioniq bolt volt enclave encore envision trailblazer rio stinger qashqai rvr wrx taos gladiator renegade bronco maverick suburban ' +
  'aviator nautilus corsair camaro corvette challenger veloster passport echo tercel celica mazda3 mazda6 4runner chr crv hrv cooper');
/** a number after these stays when no street type follows (ERRATA 21: « camion 2 Denis », « job 14 Lavoie ») */
const VEHICLE_WORDS = set('camion truck van job equipe voiture unite');
/** what may stand between a civic number and its street (« 4550 b somerled », « 2160 sur cartier », « 12 bis rue … ») */
const BETWEEN = set('bis ter sur dans on in');
/** the mileage's words (« odomètre 134500 », « compteur : 98 750 ») */
const MILEAGE = set('odometre odo compteur kilometrage mileage odometer');
/** the cars' words around a year or a model's number */
const CAR_WORDS: ReadonlySet<string> = new Set([...MAKES, ...MODELS, ...MORE_MODELS, ...MODELS_MORE, ...NUMBERED_CARS]);
/** a model's code (« X5 », « Q50 », « C300 », « XC90 », « RAV4 »), never a postal area (« H2X ») */
const CAR_CODE = (w: string) => /^[a-z]{1,3}\d{1,3}[a-z]?$/.test(w) && !/^[a-z]\d[a-z]$/.test(w);
/** a year (ERRATA 21: 1950–2039) */
const YEAR = /^(?:19[5-9]\d|20[0-3]\d)$/;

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
  // a code (« 10h30 », « 65r17 », « 5w30 »), a leading zero (« 0142 »), glued to letters by a dash (« FL-910S », « F-150 »,
  // « GSi-6 »): never a civic number
  if (!m || m[1][0] === '0' || (i > 0 && raw(x, i - 1) === '-' && /\p{L}$/u.test(x.T[i - 1].w))) return { n: null, skip: i };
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
    if (/^[.,]$/.test(raw(x, last)) && /^\d+$/.test(x.T[last + 1]?.w ?? '')) { last++; decimal = true; }
  }
  return { n: { i, last, start: t.s, end: x.T[last].e, digits, value, decimal, tail, round }, skip: last };
}
/** the word right after the number on the same line (glued, or after spaces: its first token), or a sign (« $ », « % »);
    « tx » for « + tx », « nm » for « N·m » */
function rightAfter(x: Text, n: Num): string {
  if (n.tail.length >= 2 || GLUED_UNIT.has(n.tail)) return n.tail;
  const rest = x.f.slice(n.end, n.end + 16);
  const sign = /^[ ]*([$€%¢+])/.exec(rest);
  if (sign) return /^[ ]*\+[ ]*(?:tx|taxes|tax|tps|tvq)\b/.test(rest) ? 'tx' : sign[1];
  if (/^[ ]*n[·.-]?m\b/.test(rest)) return 'nm';
  if (gap(x, n.last) !== 'space' || !x.T[n.last + 1]) return '';
  const w = x.T[n.last + 1].w;
  // « 150 de pièces », « 120 de main-d'oeuvre », « 300 de rabais »
  if (w === 'de' && gap(x, n.last + 1) === 'space' && MONEY_DE.has(x.T[n.last + 2]?.w ?? '')) return 'de-money';
  // « 187000 au compteur », « 98 750 à l'odomètre »
  if (/^[ ]+(?:au|a|sur le|sur l'|a l')[ ]?(?:compteur|odometre|odo)\b/.test(rest)) return 'mileage';
  return w;
}
/** the token right before the number on the same line (spaces, « : », « - » or « # » between), or -1 */
function before(x: Text, n: Num, signs = /^[ :#-]*$/): number {
  const p = n.i - 1;
  return p >= 0 && signs.test(x.f.slice(x.T[p].e, n.start)) ? p : -1;
}
/** a street type at k with its name after it (« rue Fleury », « ch. du Coteau », « route 132 »; never « 1 place libre »,
    « 3 h 30 de route », « 400 ch de puissance ») */
function typedAt(x: Text, k0: number): boolean {
  let k = skipPrefix(x, k0);
  if (ARTICLE.has(x.T[k]?.w ?? '') && gap(x, k) === 'space') k++;
  const t = x.T[k];
  if (!t || !FR_TYPE.has(t.w) || k + 1 >= x.T.length) return false;
  const g = gap(x, k), dotted = x.f[t.e] === '.';
  if (g !== 'space' && g !== 'line' && !(g === 'join' && dotted)) return false;
  if (NEEDS_DOT.has(t.w) && !dotted) return shortTyped(x, k + 1);
  const p = skipPrefix(x, k + 1), nn = x.T[p];
  if (!nn) return false;
  // « route 132 » after a civic number (« 245 route 132 »), never « 41 de l'autoroute 20 », « 2 km de la route 132 »
  if (/^\d/.test(nn.w)) return NUMBERED.has(t.w) && k === k0;
  return nameTok(nn) && letters(nn.w) >= 2 && !FIRST_NOT.has(nn.w) && !DE_NOT.has(nn.w);
}
/** a listed street of the region or of our files starts at k (« beaubien », « de lorimier », « notre dame », « ste
    catherine »), refused when it is a single word of the deny list (a make, a model, a brand, a shop word, a unit, a
    month, a countable noun, a state) or a name made only of small words — a lead lets any name but a date's or a measure's
    word count (« au 12 ranger ») */
function listedAt(x: Text, k: number, lead: boolean): boolean {
  if (!x.T[k] || !/^\p{L}/u.test(x.T[k].w)) return false;
  const p = skipPrefix(x, k), pre = p > k;
  const m = Math.max(matchIn(REGION, x, p), matchIn(KNOWN, x, p));
  if (m < 0 || gap(x, m) === 'join') return false;
  const words = x.T.slice(p, m + 1).map((t) => saint(t.w)), name = words.join(' '), first = words[0];
  if (pre && (DE_NOT.has(first) || DE_NOT.has(name))) return false;
  if (lead) return !(words.length === 1 && SAID.has(name));
  if (words.length > 1) return !words.every((w) => COMMON.has(w) || DENY.has(w) || ADJ.has(w) || ARTICLE.has(w));
  if (pre) return !CARS.has(name);
  return !(STOP.has(first) || FIRST_NOT.has(first) || DENY.has(name) || COUNTED.has(name) || DONE.has(name) || SAID.has(name));
}
/** a street follows the number (ERRATA 21: within 2 words, across one line break; after a comma only a typed one):
    `typed` when a street TYPE is there (see the layer's head) */
function streetNear(x: Text, n: Num, lead: boolean): { street: boolean; typed: boolean } {
  if (/^[ ]*[$€%¢]/.test(x.f.slice(n.end, n.end + 4))) return { street: false, typed: false };
  let k = n.last, lines = 0, comma = false;
  for (let w = 0; w < 2; w++) {
    const g = gap(x, k);
    if (g === 'line') lines++;
    if (g === 'comma') comma = true;
    if (!(g === 'space' || (g === 'comma' && w === 0) || (g === 'line' && lines <= 1))) break;
    k++;
    const t = x.T[k];
    if (/^\d/.test(t.w)) break;
    if (typedAt(x, k)) return { street: true, typed: true };
    // « 55 elm st », « 12 Oak Drive »: a name then its English type
    if (w === 0 && nameTok(t) && gap(x, k) === 'space' && EN_TYPE.has(x.T[k + 1]?.w ?? '') && !EN_LOOSE.has(x.T[k + 1].w) && gap(x, k + 1) !== 'join') return { street: true, typed: true };
    if (!comma && listedAt(x, k, lead)) return { street: true, typed: false };
    // one word between a civic number and its street at most, and only such a word (a civic's letter « 4550 b », « 4500 A »,
    // « sur », « dans »; « de / du / la » are read with the street above); never « à », « 16 h », « 3,0 L »
    const letter = /^[b-g]$/.test(t.w) || (t.w === 'a' && n.digits >= 3);
    if (!(letter || BETWEEN.has(t.w))) break;
    k = runEnd(x, k);
  }
  return { street: false, typed: false };
}
/** the words of a car right before token k (« Silverado 2500 HD », « Jeep Grand Cherokee », « Mazda 3 », « BMW X5 »): a
    make or a model among them, nothing else between (spaces or dashes) */
function carBefore(x: Text, k: number): boolean {
  for (let j = k, n = 0; j >= 0 && n < 4; n++) {
    let r = j;
    while (r > 0 && gap(x, r - 1) === 'join') r--;
    const w = runText(x, r, j).replace(/[-' .]/g, '');
    if (CAR_WORDS.has(w) || CAR_CODE(w)) return true;
    if (!(TRIMS.has(w) || BRANDS.has(w) || (/^\d{1,4}[a-z]{0,2}$/.test(w) && carModelNum(x, r)))) return false;
    if (r === 0 || !/^[ ]+$/.test(raw(x, r - 1))) return false;
    j = r - 1;
  }
  return false;
}
/** the context right next to a number of 3 to 5 digits that says what it is (ERRATA 21), or null */
function explained(x: Text, n: Num): string | null {
  const a = rightAfter(x, n);
  if (a === '$' || a === '€' || a === '¢' || CURRENCY.has(a) || a === 'de-money') return 'price';
  // « a » and « w » written apart may be a civic's letter or « West » (« 450 A Zorblatt », « 450 W Sherbrooke »): a unit only
  // glued, or when no name follows them (« alternateur 140 A, 13,8 V », « 140 A remplacé », « 120 A au ralenti »)
  if (a === '%' || (UNITS.has(a) && !((a === 'a' || a === 'w') && n.tail !== a && nameAfterLetter(x, n))) || a === 'mileage') return 'unit';
  if (n.decimal) return 'decimal';
  if (n.round) return 'round';
  if (/\$[ ]?$/.test(x.f.slice(Math.max(0, n.start - 2), n.start))) return 'price';
  const p = before(x, n), pw = p >= 0 ? x.T[p].w : '';
  if (p >= 0 && PRICE_WORDS.has(pw)) return 'price';
  // « prix de 1250 », « odomètre à 98 750 »
  if (p >= 1 && /^[ ]+$/.test(raw(x, p - 1)) && ((pw === 'de' && PRICE_WORDS.has(x.T[p - 1].w)) || ((pw === 'a' || pw === 'de') && MILEAGE.has(x.T[p - 1].w)))) return pw === 'de' && PRICE_WORDS.has(x.T[p - 1].w) ? 'price' : 'unit';
  if (p >= 0 && MILEAGE.has(pw)) return 'unit';
  // a document's number: « facture 1234 », « Soumission no 2231 », « Réf. 7781 », « facture #2287 », « bon de travail 4512 »,
  // « work order 88 »
  const docSigns = /^[ .°º:#]*$/;
  let d = n.i - 1;
  if (d >= 0 && docSigns.test(x.f.slice(x.T[d].e, n.start))) {
    if (DOC_NO.has(x.T[d].w) && d > 0 && docSigns.test(raw(x, d - 1))) d--;
    const dw = x.T[d].w;
    if (DOC_NOUNS.has(dw) || ((dw === 'travail' || dw === 'commande') && x.T[d - 1]?.w === 'de' && x.T[d - 2]?.w === 'bon') || (dw === 'order' && /^(?:work|purchase)$/.test(x.T[d - 1]?.w ?? ''))) return 'document';
  }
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
  // a model's number: « RX 350 », « Silverado 1500 », « un 1500 Silverado », « 4500 Express »
  if (n.digits <= 4 && n.last === n.i && carModelNum(x, n.i)) return 'model';
  if (n.digits === 4 && MODEL_NUM.test(n.value) && gap(x, n.last) === 'space' && TRUCKS.has(x.T[n.last + 1]?.w ?? '')) return 'model';
  return null;
}
/** a name follows the letter written apart after the number (« 450 A Zorblatt »): a word that is no small word, measure,
    state, countable noun nor shop word */
function nameAfterLetter(x: Text, n: Num): boolean {
  const k = n.last + 1;
  if (gap(x, k) !== 'space' || !x.T[k + 1]) return false;
  const w = x.T[k + 1].w;
  return /^\p{L}/u.test(w) && !(STOP.has(w) || COMMON.has(w) || SAID.has(w) || DONE.has(w) || COUNTED.has(w) || SHOP.has(w));
}
/** the number at token k is a model's: right after a make or a model that has numbers, a space or a dash between (« F 150 »
    only in capitals) */
function carModelNum(x: Text, k: number): boolean {
  const p = k - 1;
  return p >= 0 && NUMBERED_CARS.has(x.T[p].w) && /^[ -]$/.test(raw(x, p)) && (x.T[p].w.length > 1 || raw(x, p) === '-' || x.T[p].up);
}
/** is the number one to hide (« [n°] ») */
function hidden(x: Text, n: Num): boolean {
  if (n.digits > 5) return streetNear(x, n, false).street;
  const pg = n.i > 0 ? x.f.slice(x.T[n.i - 1].e, n.start) : '';
  const lb = n.i > 0 && /^[\s:–-]*$/.test(pg) ? leadBefore(x, n.i) : { lead: false, en: false, strong: false };
  const at = n.i > 0 && /^[ :]+$/.test(pg) && /^(?:au|at|chez|adresse|address|addr)$/.test(x.T[n.i - 1].w);
  if (lb.strong) {
    const a = rightAfter(x, n);
    return at || !(a === '$' || a === '%' || CURRENCY.has(a) || UNITS.has(a) || (MONTHS.has(a) && n.digits <= 2));
  }
  if (n.digits >= 3) {
    const why = explained(x, n);
    // a document's number never takes a lead (« Bon de travail 4512 … »: « travail » is also a lead's word)
    return !why || streetNear(x, n, lb.lead && why !== 'document').street;
  }
  const near = streetNear(x, n, lb.lead);
  if (!near.street) return false;
  const p = before(x, n, /^[ ]+$/);
  return !(p >= 0 && VEHICLE_WORDS.has(x.T[p].w) && !near.typed);
}
/** the numbers the backstop hides, in order */
export function backstopSpans(text: string): Span[] {
  const x = read(String(text ?? ''));
  const out: Span[] = [];
  for (let i = 0; i < x.T.length; i++) {
    if (!/^\d/.test(x.T[i].w)) continue;
    const { n, skip } = numAt(x, i);
    if (n && hidden(x, n)) out.push({ start: n.start, end: n.end });
    i = skip;
  }
  return out;
}

/* ———— ERRATA 28: ONE normalisation, before every layer; Meta receives the normalised text ———— */
/** the dingbat circled digits NFKC leaves alone: [first, last, value of the first] (« ❶ », « ➀ », « ⓫ », « ⓿ ») */
const DINGBAT_DIGITS: readonly (readonly [number, number, number])[] = [[0x2776, 0x277f, 1], [0x2780, 0x2789, 1], [0x278a, 0x2793, 1], [0x24eb, 0x24f4, 11], [0x24ff, 0x24ff, 0], [0x1f10b, 0x1f10c, 0]];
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
    .replace(/\r\n?|[\u2028\u2029\u0085\v\f]/g, '\n');
}

/** a string with every number, e-mail, street address (`addressSpans`: the generic forms, the streets of our own files
    and of the region, with their unit), postal code, position, link and token replaced by its word, then (the fourth and
    last layer, ERRATA 21) every number of 3 to 5 digits no context right next to it explains, and every number a street
    follows (« [n°] »); the text is normalised first (`normalise`, ERRATA 28); the uuids are set aside (« 94889266-adaa-… »
    would read as a phone number) and put back after */
export function scrubText(s: string): string {
  const ids: string[] = [];
  let out = normalise(s).replace(UUID_IN, (id) => (ids.length < 0x17ff ? `${String.fromCharCode(0xe100 + ids.push(id) - 1)}` : id));
  for (const [re, word] of BEFORE) out = out.replace(re, word);
  out = replaceSpans(out, withUnits(out, addressSpans(out)), '[adresse]');
  for (const [re, word] of AFTER) out = out.replace(re, word);
  out = localPhone(out);
  // the fourth and last layer (ERRATA 21): default-deny for 3–5 digits, a street after 1–2 digits
  out = replaceSpans(out, backstopSpans(out), '[n°]');
  out = out.replace(TOKEN, token);
  return ids.length ? out.replace(KEPT, (_m, c: string) => ids[c.charCodeAt(0) - 0xe100]) : out;
}

/** one line of at most `max` characters (a quote on a card, a conversation's message): scrubbed, spaces folded, clipped
    with « … » */
export function scrubLine(s: string, max = 140): string {
  const one = scrubText(s).replace(/\s+/g, ' ').trim();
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

/** a tool's `model` part as it may reach Meta: walked deep, the deny keys dropped, every string scrubbed, the files of a
    text named « [photo] » / « [document] », a position-like number replaced; the input is not changed */
export function scrubDeep(v: unknown): unknown {
  if (typeof v === 'string') return scrubText(v);
  if (typeof v === 'number') return looksLikePosition(v) ? '[position]' : v;
  if (Array.isArray(v)) return v.map(scrubDeep);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (DENY_KEYS.has(k)) continue;
      // a customer's last 4 digits (§7.0: computed on the server from the card part, 4 digits and nothing else): shown as such
      if (k === 'last4' && typeof x === 'string' && /^\d{4}$/.test(x)) { out[k] = x; continue; }
      out[k] = (k === 'files' || k === 'attachments') && Array.isArray(x)
        ? x.map((f) => (typeof f === 'string' ? fileWord(f) : '[document]'))
        : scrubDeep(x);
    }
    return out;
  }
  return v;
}
