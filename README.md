# Mécanique Mobile H.I.S — l'app du garage (version 2)

L'app de l'équipe : réserver par bloc (matin, après-midi, soir), la journée des mécanos (je pars, je suis arrivé,
signature, facture, paiement), les clients et leurs autos, les estimations, l'équipe et ses droits, la carte,
la trésorerie, l'inventaire et les chiffres du garage. Elle marche sans réseau et s'installe sur le téléphone.

**Les vraies routes** (pas encore en ligne) : quand le propriétaire les allume (Réglages → Réservations → « Vraies
routes »), l'app compte le temps de route sur les vraies rues, avec la circulation habituelle de l'heure, mesurée par
TomTom, au lieu d'une estimation ; un trajet pas encore mesuré est dit « pas encore mesuré », jamais deviné (une heure
d'arrivée qui en dépend dit « heure : trajets pas encore mesurés » ; par plages d'arrivée, le client n'a sa plage
qu'une fois la route mesurée). Les cartes ne tracent jamais de ligne droite entre deux arrêts : une vraie route, ou rien en attendant.
Éteintes, l'app planifie et affiche comme avant (l'estimation).

**Réorganiser la journée et Envoyer les heures aux clients** (Partie 28, en ligne depuis le 22 novembre 2026) : un écran met les arrêts
de chaque camion en liste ; on glisse un arrêt (≡) plus haut, plus bas ou sur l'autre camion, l'app redemande les heures
d'arrivée au serveur et dit qui changerait de plage, rien ne change avant « Enregistrer » et aucun texto ne part. Un seul
bouton, « Envoyer les heures aux clients (N) », texte ensuite les clients qui n'ont pas encore leur heure (jamais deux fois
le même) ; après un déplacement, « Texter … ? » répond « Pas maintenant » et le client attend ce bouton.

**✨ Muse, l'assistant de l'app** (Partie 31, pas encore en ligne ; remplace 🤖 Hermes) : un bouton en bas à droite. On lui
demande n'importe quoi sur le garage (l'agenda, un client, une auto, une facture, une réparation, avec une photo ou la
voix) ; il cherche lui-même dans l'app, avec exactement les droits de la personne. Il peut réserver, déplacer, annuler,
texter, trouver une place « jeudi à Laval »… mais rien ne change avant « Confirmer » sur sa carte. Dans les textos des
clients, il prépare la réponse et la réservation : la personne relit et envoie. Muse ne voit pas les numéros ni les
adresses des clients. Le propriétaire l'allume dans Réglages → Muse.

- L'app : **https://mecanique-mobile-his.vercel.app/** (hébergée sur Vercel, équipe NextLine — voir `ops/vercel/README.md`)
- L'ancienne adresse https://hostnextline.github.io/garage2.0/ marche encore (liens déjà envoyés) et dit à l'équipe
  d'aller à la nouvelle
- La page des clients (lien envoyé par texto) : `client.html`

## Comment c'est fait

| Partie | Où |
|---|---|
| Les écrans (Preact, TypeScript) | `src/` — voir `docs/ARCHITECTURE.md` |
| Le look « vitrine » | `docs/DESIGN.md`, `src/ui/styles/` |
| La base de données et ses règles (droits, planification, taxes, numéros de facture) | `supabase/migrations/` |
| Les fonctions du serveur (textos, suivi en route, page client, paiement par carte, NIV, équipe, sauvegardes, mesure des routes, Muse) | `supabase/functions/` |
| Les données de départ du garage (prix, horaires, camions) | `supabase/seed.sql` |
| Les sauvegardes de nuit (dépôt privé) | `ops/sauvegardes/` |
| Les tests | `src/**/*.test.ts` (calculs), `tests/db` (règles de la base), `tests/api` (fonctions), `tests/e2e` (l'app au complet) |

## Pour les développeurs

```bash
npm ci
npm run dev                 # puis http://localhost:5173/?demo  (démo sans serveur : ?demo=mechanic, ?demo=office…)
npm test                    # calculs
bash tests/stack/start.sh   # copie locale du serveur (Postgres, Auth, API, fonctions), puis :
node --test tests/db/*.test.mjs tests/api/*.test.mjs
```

Chaque changement de la branche `main` est testé puis publié automatiquement (`.github/workflows/deploy.yml`).
