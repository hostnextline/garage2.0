/* Les cartes de Muse (contrat §3.4, §8, §21, §22) : boutons, états, réservation, ordre de la journée. Tutoiement pour
   l’équipe. Les lignes « avant → après » et les avertissements d’une carte `action` / `setting` sont écrits par le
   serveur ; tout le reste est ici. */
export const museCards = {
  confirm: 'Confirmer',
  modify: 'Modifier',
  otherTime: 'Choisir une autre heure',
  cancel: 'Annuler',
  book: 'Réserver',
  save: 'Enregistrer',
  open: 'Ouvrir',
  undo: 'Remettre comme avant',
  /* les boutons qu’offre l’aperçu du serveur, seulement quand il les offre */
  choice: {
    force: 'Réserver quand même',
    lateMove: 'Déplacer quand même',
    lateSave: 'Enregistrer quand même',
    earliest: 'Mettre à {time}'
  },
  /* la vie d’une carte (§3.4) */
  state: {
    waiting: 'En attente de ta confirmation',
    running: 'J’applique…',
    done: 'Fait ✓',
    refused: 'Refusé\u00a0: {why}',
    changed: 'Ça a changé depuis\u00a0: {what}',
    pending: 'Déjà en cours sur ton autre appareil',
    cancelled: 'Annulé',
    replaced: 'Remplacée par une carte plus récente',
    booked: 'Ce client vient d’être réservé par une autre carte',
    bookedAfter: 'Ce client a déjà été réservé ({when}) après cette carte.',
    sibling: 'Ce client vient d’être réservé par l’autre carte',
    expired: 'Expirée\u00a0: redemande à Muse',
    continued: 'Continué dans l’app',
    shadow: 'Essai\u00a0: rien n’a été fait',
    went: 'Déjà fait avant le refus\u00a0: {steps}',
    offline: 'Pas de réseau\u00a0: rien n’est parti. Réessaie quand tu as du réseau.',
    tellMuse: 'Dis à Muse ce qu’il faut changer.'
  },
  /* les étapes d’une confirmation, quand un refus arrive au milieu (§8.2.4) */
  steps: {
    customer: 'la fiche du client', contact: 'le contact dans les textos', vehicle: 'la voiture', book: 'le rendez-vous', job: 'la job',
    text: 'le texto', move: 'le déplacement', order: 'l’ordre de la journée', cancel: 'l’annulation', fields: 'les changements',
    duration: 'la durée', item: 'une ligne de travail', remove: 'une ligne retirée', price: 'un prix', longer: 'le temps allongé',
    draft: 'la facture', finish: 'la facture finale', reopen: 'la facture rouverte', pay: 'le paiement', told: 'averti',
    note: 'la note', quote: 'l’estimation', buy: 'l’achat', expense: 'la dépense', service: 'le service', request: 'la demande',
    day: 'des textos de la journée'
  },
  taint: {
    read: 'Proposé après lecture d’un message de client ou d’une note d’un autre\u00a0: vérifie bien.',
    chat: 'Proposé à partir d’un message du client'
  },
  /* la carte (§8.3) */
  map: {
    full: 'Plein écran',
    noAccess: 'Carte\u00a0: pas d’accès',
    ownTruck: 'Carte\u00a0: seulement ton camion',
    before: 'Avant',
    after: 'Après',
    area: '{label} (environ)',
    title: 'Sur la carte'
  },
  /* les moments du planificateur (§7.5) */
  moments: {
    title: 'Places possibles',
    best: 'Meilleur',
    withCar: 'Avec la voiture',
    withTruck: 'Avec le camion',
    hours: '{from} – {to}',
    flex: 'Dans la journée',
    road: '+\u00a0{d} de route',
    unmeasured: 'Route pas encore mesurée',
    near: 'près de {label}',
    exactLater: 'l’heure exacte avec l’adresse',
    see: 'Voir sur la carte',
    more: 'Voir plus ({n})',
    taken: 'Ce moment n’est plus libre. Les autres places de ce jour-là\u00a0:',
    none: 'Aucune place libre à proposer.'
  },
  /* la réservation (§7.5, §21.2) */
  booking: {
    title: 'Rendez-vous à réserver',
    titleDone: 'Rendez-vous réservé',
    /* le titre d’une carte grise dit comment elle a fini (ERRATA 87) */
    titleReplaced: 'Carte remplacée',
    titleBooked: 'Client déjà réservé',
    titleCancelled: 'Réservation annulée',
    titleContinued: 'Réservation continuée dans l’app',
    titleExpired: 'Carte expirée',
    titleRefused: 'Réservation refusée',
    newCustomer: 'Nouveau client',
    toCheck: 'à vérifier',
    firstName: 'Prénom',
    lastName: 'Nom',
    company: 'Entreprise',
    phone: 'Cellulaire',
    phoneHint: 'Le numéro du client, tapé par toi.',
    carIs: 'Véhicule du client\u00a0: {car}',
    noCar: 'Pas de voiture choisie',
    byHour: 'à l’heure',
    total: 'Total\u00a0: {total} + tx',
    totalByHour: 'Total\u00a0: selon les heures',
    others: 'Autres moments',
    text: '{name} recevra le texto de confirmation.',
    noText: 'Pas de texto\u00a0: {why}',
    place: 'Adresse du rendez-vous',
    placeNeeded: 'Choisis l’adresse\u00a0: l’heure exacte vient avec elle, puis «\u00a0Réserver\u00a0».',
    dupe: 'Déjà au dossier\u00a0: {name}',
    useDupe: 'Utiliser ce client',
    whoFor: 'Pour qui\u202f?',
    orNew: 'Ou un nouveau client\u00a0:',
    pickCar: 'Quelle voiture\u202f?',
    problemIs: 'Problème\u00a0: {text}',
    notesIs: 'Notes\u00a0: {text}',
    /* le rendez-vous que le client a déjà (ERRATA 78) : la même voiture (ou aucune nommée) = pas de «\u00a0Réserver\u00a0» */
    hasAppt: '{name} a déjà un rendez-vous {when}.',
    hasApptCar: '{name} a déjà un rendez-vous {when} ({car}).',
    hasApptHint: 'Pour un deuxième rendez-vous de la même voiture, touche «\u00a0Modifier\u00a0».',
    when: '{day}, {hours}',
    allDay: 'dans la journée',
    someone: 'Ce client',
    /* le moment n’est plus offert (ERRATA 86) : une phrase, puis UN seul bouton pour réserver */
    notOffered: 'Ce moment n’est plus offert\u00a0: {why}.',
    notOfferedWhy: {
      full: 'il n’y a plus de place à ce moment-là',
      far: 'il ajoute trop de route à cette journée',
      kind: 'pas avec ce véhicule',
      other: 'l’horaire a changé'
    }
  },
  /* pourquoi le texto de confirmation ne partira pas (le code du serveur) */
  noTextWhy: {
    sms_off: 'le client ne veut pas de textos',
    no_phone: 'pas de cellulaire au dossier',
    off: 'les textos de réservation sont éteints',
    quiet: 'le client ne veut pas de textos',
    other: 'le texto ne peut pas partir'
  },
  /* ce qu’est devenu le texto, avec les mots de l’app (§8.5) */
  sms: {
    sent: 'Texto de confirmation envoyé ✓',
    sentText: 'Texto envoyé ✓',
    already: 'Le texto avait déjà été envoyé',
    nothing_new: 'Rien de nouveau à lui dire',
    no_phone: 'Pas de cellulaire au dossier\u00a0: pas de texto',
    quiet: 'Le client ne veut pas de textos',
    by_hand: 'Texto à envoyer à la main',
    show: 'Voir le texto',
    busy: 'Le texto est en train de partir',
    failed: 'Le texto n’est pas parti',
    none: 'Pas de texto envoyé'
  },
  /* un texto que la carte envoie (§7.3 propose_text) */
  message: {
    to: 'À {to}',
    keep: 'Garder ces mots',
    never: 'Un texto envoyé ne se reprend pas.',
    noSms: 'Ce client ne veut pas de textos.'
  },
  /* la journée réorganisée (§7.3 propose_moves, propose_day_order) */
  order: {
    title: 'Nouvel ordre de la journée',
    arrival: '{before} → {after}',
    late: 'en retard de {d}',
    over: '{truck} finit {d} après ses heures',
    unmeasured: 'heure\u00a0: trajets pas encore mesurés',
    stale: 'La journée a changé depuis\u00a0: redemande à Muse.'
  },
  who: {
    title: 'Ce numéro est à plusieurs clients\u00a0: c’est qui\u202f?'
  },
  setting: {
    follows: 'Ce qui suit'
  },
  request: {
    title: 'Demande de changement\u00a0: {title}',
    send: 'Envoyer au développeur',
    words: 'Tes mots',
    summary: 'Le résumé de Muse',
    editSummary: 'Changer le résumé',
    shots: { one: '{n} capture d’écran', other: '{n} captures d’écran' },
    note: 'Note ajoutée à la demande',
    screen: 'Écran\u00a0: {screen}'
  },
  stop: {
    title: '{name} a écrit STOP. Mettre ce client sans textos\u202f?'
  },
  show: {
    call: 'Appeler',
    route: 'Itinéraire',
    gone: 'Pas sur ce téléphone.'
  },
  dayMap: {
    open: 'Ouvrir la carte'
  },
  /* « Modifier » d’une réservation de Muse : l’écran Réserver rempli (§8.4) */
  bookFill: {
    failed: 'Muse n’a pas retrouvé ce rendez-vous à réserver\u00a0: remplis la réservation ici.'
  },
  /* « Réservé par » (§9) */
  booked: {
    phone: '{who} avec Muse, le {when}',
    walkIn: '{who}, sur place, avec Muse, le {when}'
  }
};
