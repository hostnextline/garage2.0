# La Partie 31 (« Muse », l'assistant de l'app ; Hermes retiré), après la 29, sur la version en ligne d'aujourd'hui

> **PAS FAIT.** Rien de ce fichier ne se fait sans le **go de Hassan** (le contrat : `muse/CONTRACT.md` v2 §16 et ses
> errata, dans le dossier de travail). L'étape 9 (le SEUL `DROP` / `DELETE` : Hermes) demande en plus **son go à elle**, à ce
> moment-là.

Hassan, 2026-12-10 : « i want an assistant to the application, access to everything, can do everything, can help, can
book, can edit appointements, can suggest places », « i also want muse to be able to answer the chats and book clients »,
« only my account » (l'arrière-boutique), et sur Hermes : « did nothing helpful ».

**Ce qui tourne en ligne aujourd'hui** (2026-12-10, à vérifier à l'étape 0) : les migrations jusqu'à `20261122000200` (la
Partie 29 : `ops/live/PARTIE29.md`) ; les fonctions notify, book et client à `0b15944d`, drive, enroute et backup à
`5e23639e`, les six autres (dont `hermes`) à `837c89d8` ; une fonction `muse` provisoire (la vérification de la clé de Meta
du 2026-12-10 : aucun code dans le dépôt, elle sera remplacée sous le même nom) ; l'app = `main` `532b47c9`. Ce cahier part
de là. `CUTOVER.md` reste la référence pour la sauvegarde à la main (1.1.3) et les nombres de contrôle (2c).

Dans ce fichier : **C31** = le commit de la branche `muse` poussé sur GitHub qui contient la Partie 31, jamais `main` avant
l'étape 7 ; **le projet** = Supabase `garage2` (`wyxvizxabqgvsiiemvfw`).

Les règles de toujours (CLAUDE.md, « The live database ») : jamais `DELETE`, `DROP` ou `TRUNCATE` (une seule exception,
l'étape 9, voulue par Hassan : rien de Hermes n'est gardé) ; chaque changement d'abord essayé dans un bloc qui finit par
`raise exception` ; une sauvegarde d'abord ; jamais entre 07:30 et 09:00 UTC (2 h 30 à 4 h à Montréal l'hiver) ; hors des
heures de l'équipe ; quelqu'un qui regarde ; on s'arrête au premier écart. Aucune clé (Meta, GoHighLevel, mot de passe du
pilote) n'est jamais écrite dans un fichier, un journal ou une conversation : elles vont seulement dans les secrets des
fonctions de Supabase.

**Ce que ça change** (à dire à Hassan, en ses mots) :
- Le bouton « Muse » (à la place du 🤖) pour toute l'équipe, **une fois que Hassan l'allume** (Réglages → Muse ; éteint en
  arrivant). Muse lit tout ce que la personne a le droit de voir, propose des changements sur des cartes, et rien ne
  change sans « Confirmer » ; une réservation part avec son texto de confirmation, un déplacement demande « Texter … ? ».
- Les textos des clients : Muse prépare la réponse et la carte de réservation quand on ouvre la conversation ; la
  personne relit et envoie. Le pilote automatique est construit mais **éteint** ; son premier allumage est toujours
  « Essai » (il écrit ce qu'il AURAIT envoyé, rien ne part).
- L'arrière-boutique (les réglages par carte, la santé de l'app, les « Demandes de changement ») : **le compte de Hassan
  seulement**, réglé à l'étape 5. Ibrahim garde les écrans de Réglages comme aujourd'hui.
- Muse ne voit pas les numéros de téléphone ni les adresses des clients ; les photos ne sont pas gardées.
- Hermes disparaît (sa fonction, sa table, ses clés) ; les sauvegardes d'avant gardent sa table.

## 0. Avant (rien ne change)

1. Toute la suite au commit C31 sur le Mac (la porte du chef : `npx tsc --noEmit`, `deno check`, `npm test`, chaque fichier
   de la base avec `FRESH=1` — dont `tests/db/muse.test.mjs`, qui essaie aussi `essai-partie31.sql` et `avant.sql` sur la
   copie —, les fichiers de l'API `muse-ask`, `muse-read`, `muse-act`, `muse-chat`, `muse-pilot`, `muse-admin` un par un,
   `backup-restore`, `functions`, `refonte-terrain`, `ops/tests`, le navigateur `muse`), puis le jeu d'essai de Muse
   (`node tests/tools/muse-eval.mjs`) avec la vraie clé. C31 poussé (branche `muse`), pour que GitHub serve les fichiers.
2. Lecture seule : `ops/live/partie31/avant.sql` (UNE réponse JSON) → `migrations` commence par `20261122000200`,
   `partie31_la` et `partie31bis_la` faux, `tables_muse` et `colonnes` vides. Noter `questions_hermes` (combien de questions
   Hermes a gardées : elles restent dans les sauvegardes) et `cles_hermes` (les NOMS des clés de Hermes dans `secrets`).
3. `curl -s "https://wyxvizxabqgvsiiemvfw.supabase.co/functions/v1/muse?version"` : noter la réponse de la fonction `muse`
   provisoire (aucun code dans le dépôt). `POST /functions/v1/hermes` avec la clé publique et `{}` → 401 `signin` (elle est
   encore là).
4. Les secrets des fonctions (Supabase → Edge Functions → Secrets, ou `supabase secrets list --project-ref
   wyxvizxabqgvsiiemvfw` : les NOMS seulement) : `MUSE_KEY` est là (mise le 2026-12-10) ; noter si `HERMES_URL` /
   `HERMES_KEY` existent ; `MUSE_BASE`, `MUSE_MODEL`, `PHOTON_BASE` ne doivent PAS exister.
5. Noter l'id du déploiement Vercel qui sert l'app aujourd'hui (`main` `532b47c9`) : c'est le retour de l'app.

## 1. Une sauvegarde à la main

« Sauvegarde du garage » à la main (CUTOVER 1.1.3 : GitHub → Actions → Run workflow ; la sauvegarde de nuit n'a encore
jamais roulé d'elle-même) : verte ; noter son commit ; vérifier que `donnees/hermes_questions.json` y est (la dernière
copie de Hermes, avec `questions_hermes` lignes).

## 2. La migration 31 (Muse reste éteinte : `settings.muse.on` est faux)

Même Muse éteinte, la migration change aussi trois fonctions de l'app d'aujourd'hui : `job_step` (« Annuler », « Client
absent », « Remettre à l'agenda »), `job_customer` (« Changer de client ») et `job_items_machine` (une ligne de travail pour
la machine à pneus) changent leurs verrous : les deux premières prennent maintenant le verrou du bloc avant celui du
rendez-vous, et la troisième attend son bloc sans bloquer les autres (« patiente »), et ces écritures, comme réserver,
déplacer et la réservation en ligne, sont refaites par le serveur quand PostgreSQL les arrête dans un interblocage — un
correctif : plus de « Le serveur a eu un problème » quand deux personnes touchent le même bloc au même moment.

a. **L'ESSAI** : `ops/live/partie31/essai-partie31.sql` (remplacer `<C>` par C31 et `<SHA256>` par
   `shasum -a 256 supabase/migrations/20261210000100_muse.sql` au commit C31). Il vérifie que la Partie 29 est là et pas la
   31, télécharge le fichier au commit C31, vérifie son empreinte, met `lock_timeout` à 5 s, compte les clients, rendez-vous,
   factures, paiements et l'historique, applique la migration, recompte (elle n'écrit aucune ligne : les MÊMES nombres),
   vérifie les six tables `muse_*` (sécurité par ligne, aucune règle, fermées à l'app et à la clé publique), les trois
   déclencheurs (`activity_via`, `jobs_via`, `settings_muse_guard`), Muse éteinte sans admin ni compte de pilote, les
   opérations du serveur fermées à l'app, et le garde une fois (le pilote « off » → « on » devient « Essai ») — dans UNE
   transaction toujours défaite. Attendu : l'erreur « ESSAI OK : muse (rien n'est gardé) ; 6 tables fermées à l'app, 3
   déclencheurs, Muse éteinte sans admin ni pilote, le pilote passe par « Essai » ; nombres inchangés : {…} ». « ARRÊT : … »
   ou toute autre erreur : on s'arrête, rien n'a changé. Essayé sur le Mac (la copie locale, la Partie 31 retirée dans une
   transaction défaite) : « ESSAI OK : muse ».
b. **POUR VRAI** : le bloc de CLAUDE.md, avec le fichier `20261210000100_muse.sql` au commit C31, son empreinte vérifiée, et
   `lock_timeout` à 5 s avant `execute body` :
   ```sql
   do $do$
   declare r record; body text; sha text;
   begin
     select * into r from extensions.http_get('https://raw.githubusercontent.com/hostnextline/garage2.0/<C31>/supabase/migrations/20261210000100_muse.sql');
     if r.status <> 200 then raise exception 'téléchargement : %', r.status; end if;
     body := r.content;
     sha := encode(extensions.digest(convert_to(body, 'UTF8'), 'sha256'), 'hex');
     if sha <> '<SHA256>' then raise exception 'sha mismatch: %', sha; end if;
     perform set_config('lock_timeout', '5s', true);
     execute body;
     insert into supabase_migrations.schema_migrations (version, name, statements) values ('20261210000100', 'muse', array[body]);
   end $do$;
   ```
c. **CONTRÔLE** (lecture seule) : `avant.sql` de nouveau → `partie31_la` vrai, `tables_muse` = les six, `colonnes` =
   `activity.via`, `activity.via_ref`, `jobs.via`, `ops_backup_runs.source`, `settings.muse` ; les nombres de CUTOVER 2c
   inchangés ; `select muse->>'on', muse->>'admin_staff', muse#>>'{chat,auto,mode}' from public.settings where id = 1` →
   `false`, vide, `off`. L'app d'aujourd'hui marche avec (elle ne lit ni n'écrit rien de neuf). La migration n'envoie aucun
   `DROP`, `DELETE` ni `TRUNCATE` et peut être appliquée deux fois (`tests/db/muse.test.mjs`, « S120 »). Et le correctif des
   verrous, en lecture seule :
   ```sql
   select position('public.job_locks(p_job, p_action)' in s.t) between 1 and position('from public.jobs where id = p_job and deleted_at is null for update' in s.t) as job_step_bloc_d_abord,
          position('public.job_locks(p_job, ''customer'')' in c.t) between 1 and position('public.muse_job_guard(' in c.t) as job_customer_bloc_d_abord,
          position('perform public.lock_block(j.day, j.block)' in m.t) between 1 and position('update public.jobs set needs_machine' in m.t) as machine_bloc_d_abord,
          (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc like '%v_tries_105%') as refaits_si_interblocage
     from (select prosrc t from pg_proc where oid = 'public.job_step(uuid,uuid,text,jsonb)'::regprocedure) s,
          (select prosrc t from pg_proc where oid = 'public.job_customer(uuid,uuid,uuid,uuid)'::regprocedure) c,
          (select prosrc t from pg_proc where oid = 'public.job_items_machine()'::regprocedure) m;
   ```
   → `t`, `t`, `t`, `13` (avant la migration : `f`, `f`, `f`, `0`). Autre chose : on s'arrête et on le dit à Hassan.

## 3. Les secrets des fonctions

- `MUSE_KEY` : déjà là (2026-12-10). Nouveaux, tirés au hasard (`openssl rand -hex 32`, collés directement dans Supabase →
  Edge Functions → Secrets, jamais ailleurs) : `MUSE_SALT`, `MUSE_AUTO_SECRET`.
- `MUSE_BOT_EMAIL`, `MUSE_BOT_PASSWORD` : à l'étape 6.
- **Restent NON mises** : `MUSE_BASE`, `MUSE_MODEL`, `PHOTON_BASE` (elles servent aux tests ; CUTOVER, « Jamais en ligne »).

## 4. Les fonctions du serveur, au commit C31, dans cet ordre : `muse`, `backup`, `notify`, `ring`

Chacune depuis les fichiers bruts de GitHub au commit C31 (`index.ts`, `handler.ts`, chaque fichier de son dossier —
pour `muse` : tout `supabase/functions/muse/`, ses sous-dossiers compris — et chaque fichier de `_shared/` qu'elle importe,
au même commit), `verify_jwt` coupé (`supabase/config.toml` : `[functions.muse]`). Contrôle de chacune :
`curl -s "https://wyxvizxabqgvsiiemvfw.supabase.co/functions/v1/<nom>?version"` → `{"ok":true,"commit":"<C31>"}`.

1. `muse` (remplace la fonction provisoire du même nom). `POST {}` avec la clé publique → 400 `action`.
2. `backup` : les quatre tables de Muse sont sauvegardées (`muse_leases`, `muse_areas` non) ; `hermes_questions` ne l'est
   plus ; `done` garde `source` (le `event_name` du ticket de GitHub) : dès la nuit suivante, Muse distingue la sauvegarde
   de nuit (`schedule`) de celle faite à la main (`workflow_dispatch`). `POST {}` → 401 `signin`.
3. `notify` : l'aperçu en lecture seule (`preview`) des cartes de textos. `POST {}` → 400 `kind`.
4. `ring` : rend l'id du texto noté ; ne réveille le pilote que si son mode n'est pas `off` (il l'est). `POST {}` → 401
   `signin`.

Les autres fonctions ne changent pas.

## 5. L'admin de Muse : le compte de Hassan, et lui seul

1. Lecture seule, **au moment de la mise en ligne** (jamais un id recopié d'avant) :
   ```sql
   select s.id, s.full_name, u.email from public.staff s join auth.users u on u.id = s.id
    where 'owner' = any(s.roles) and s.active and s.deleted_at is null;
   ```
   → Hassan dit quelle ligne est la sienne (Ibrahim, propriétaire et trésorier, n'est PAS l'admin).
2. En administrateur de la base (la console SQL de Supabase, ou le MCP `supabase-garage`) — le garde
   `settings_muse_guard` ne laisse passer QUE ce chemin (l'app et la clé du serveur ne peuvent pas changer `admin_staff`) :
   ```sql
   update public.settings set muse = jsonb_set(muse, '{admin_staff}', to_jsonb('<id>'::text)) where id = 1
   returning muse->>'admin_staff';
   ```
   → l'id de Hassan.

## 6. Le compte du pilote (le pilote reste ÉTEINT)

1. Supabase → Authentication → Add user : `muse-auto@<le domaine du garage>`, un mot de passe généré, « Auto Confirm User ».
   Noter son id.
2. En administrateur de la base :
   ```sql
   insert into public.staff (id, full_name, short_name, roles, rights, email)
   values ('<id du compte>', 'Muse (réponses automatiques)', 'Muse (auto)', '{office}',
     '{"agenda":true,"book":true,"clients":true,"invoices":false,"edit_invoices":false,"money":false,"treasury":false,"inventory":false,"map":false,"hours":false,"settings":false}',
     'muse-auto@<le domaine du garage>')
   returning id;
   update public.settings set muse = jsonb_set(muse, '{chat,bot_staff}', to_jsonb('<id du compte>'::text)) where id = 1
   returning muse#>>'{chat,bot_staff}', muse#>>'{chat,auto,mode}';
   ```
   → l'id, et `off`.
3. Secrets des fonctions : `MUSE_BOT_EMAIL` (le courriel ci-dessus), `MUSE_BOT_PASSWORD` (le mot de passe généré, collé là
   seulement). `chat.auto.mode` reste `off` : seul Hassan l'allume, dans Réglages, et c'est d'abord « Essai ».
4. Le frein d'urgence, à dire à Hassan : « Bloquer » le compte « Muse (auto) » dans Équipe arrête le pilote dans la base,
   quoi que fasse le code.

## 7. L'app (main)

Fusionner C31 dans `main` avec `[important]` dans la première ligne, pousser `main`, puis
`git push origin main:construction-v2`. L'id du déploiement d'avant est noté (0.5). Contrôle : un vrai chargement de l'app
(Chromium) propre ; le bouton « Muse » est là, Muse dit qu'elle est éteinte.

## 8. Hassan allume Muse

Réglages → Muse → « Muse pour l'équipe ». Il pose une question ; il vérifie que ses outils de réglages existent (une carte
« Avant → Après », annulée) et que la Muse d'Ibrahim n'en a pas (« Seul le compte de Hassan… »).

## 9. Hermes retiré (avec le go de Hassan POUR CETTE ÉTAPE)

1. Effacer la fonction `hermes` : Supabase → Edge Functions → `hermes` → Delete (ou `supabase functions delete hermes
   --project-ref wyxvizxabqgvsiiemvfw` ; le MCP n'a pas d'outil pour effacer). Contrôle : `POST /functions/v1/hermes` → 404.
2. Retirer les secrets `HERMES_URL` / `HERMES_KEY` des fonctions s'ils existent (0.4).
3. **Le go de Hassan, à ce moment-là** (sa décision 9 : la seule exception à « jamais de DROP / DELETE en ligne ») :
   `20261210000200_sans_hermes.sql` (la table `hermes_questions`, les clés `hermes_*` de `secrets`, les freins `hermes:*`
   de `rate_limits`), avec le bloc de 2 b (le fichier au commit C31, son empreinte, `lock_timeout`), et la ligne
   `('20261210000200', 'sans_hermes', array[body])` dans `schema_migrations`. Seulement APRÈS 9.1 et APRÈS le `backup` de
   l'étape 4 (sinon la sauvegarde de nuit chercherait une table partie).
4. Contrôle : `avant.sql` → `partie31bis_la` vrai, `questions_hermes` vide (null), `cles_hermes` = `[]`.

## 10. Les vérifications en ligne, avec Hassan

- Des questions de lecture comme propriétaire (et comme mécanicien si quelqu'un est libre).
- Une proposition annulée ; une vraie action seulement à sa demande, remise comme avant.
- Un vrai texto de client → la réponse préparée, qu'il lit (rien n'est envoyé sans lui).
- « La sauvegarde a roulé ? » : les deux lignes (de nuit, à la main) jamais mélangées.
- « Arrêter » une fois : noter si la plateforme coupe la demande à Meta quand le téléphone se déconnecte (§18 du contrat).
- Dire ce qui n'a PAS été essayé en ligne (le pilote, `EdgeRuntime.waitUntil` sur la plateforme, la connexion du compte du
  pilote).

## 11. Plus tard, à part

- Sur 142.93.150.240 : retirer SEULEMENT le profil `garage` de la passerelle de Hermes (jamais les profils de NextLine, jamais
  le serveur).
- Les documents : `CLAUDE.md` (Hermes → Muse), `docs/ARCHITECTURE.md`, la note du haut de `CUTOVER.md`.

## Le retour, dans l'ordre (chaque pièce seule ; jamais de DROP)

1. L'app : Vercel → promouvoir le déploiement noté en 0.5 (ou un `git revert` sur `main` avec `[important]`).
2. Les fonctions : `muse` reste inutilisée (Muse éteinte dans Réglages) ou revient à la fonction provisoire ; `backup`,
   `notify`, `ring` reviennent à leur commit d'avant (`5e23639e`, `0b15944d`, `837c89d8`) si l'une gêne.
3. La migration 31 est additive : on la laisse (jamais de DROP). Muse éteinte (`settings.muse.on` faux), il n'en reste
   que le correctif des verrous (2, plus haut), qu'on garde.
4. Le pilote : Réglages → « Pilote automatique » → Éteint, ou « Bloquer » le compte « Muse (auto) » dans Équipe.
5. Après l'étape 9, Hermes ne revient pas (sa table est dans les sauvegardes d'avant) : c'est la volonté de Hassan.
