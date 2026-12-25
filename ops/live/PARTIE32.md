# La Partie 32 (« N'importe quelle date »), sur la version en ligne d'aujourd'hui

Hassan, 2026-12-25 : « make it able to take an apt any date (including past dates) », puis « yes publish it » (12 h 37).

**Ce que ça ajoute** : la fonction `book_past` et « Réserver jusqu'à » à 365 jours. Aucune fonction d'avant n'est changée,
aucune fonction serveur n'est à redéployer.

## 1. La migration (avant l'app)

`20261225000100_date_passee.sql`, au commit `5cc9d76e4b23ba57b6959748fdbc6d6c393ccd9a`, sha256
`f80c814227afb4caebd62275efc629b08c13097ea1204619e275256558302819`, avec le bloc de CLAUDE.md (« The live database »).
C'est Hassan qui la lance dans l'éditeur SQL. Vérifier (lecture seulement) :

```sql
select to_regprocedure('public.book_past(uuid,jsonb,jsonb)') is not null as pret, booking->>'horizon_days' as jours from public.settings;
```

Attendu : `pret` = true, `jours` = 365.

## 2. L'app

Pousser `main`, puis `construction-v2`. Si l'app arrive avant la migration : seule la réservation à une date passée est
refusée ; tout le reste marche comme avant.

## 3. Le retour

L'app : un commit qui défait celui de la Partie 32, poussé sur `main`. La fonction `book_past` peut rester (rien d'autre ne
l'appelle). « Réserver jusqu'à » se remet à 120 dans Réglages → Réservations. Les rendez-vous déjà notés restent.
