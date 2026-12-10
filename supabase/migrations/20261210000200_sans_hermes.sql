-- Part 31 bis — Hermes is gone (Hassan, 2026-12-10: « hermes … did nothing helpful »; Muse, Part 31, replaces it and
-- nothing of Hermes is kept: no file, no table, no key, no word, no test).
--
-- The ONE exception to « never DROP / DELETE on live » (the owner's decision 9 of muse/CONTRACT.md §17): applied on live
-- only after the function « hermes » is deleted and the new « backup » (without hermes_questions) is deployed, with
-- Hassan's explicit go AT THAT STEP (ops/live/PARTIE31.md, step 9). The nightly backups made before keep the table.
-- 20261110000100_hermes_questions.sql stays as it is (a migration applied is never edited). Applied twice: the same.
drop table if exists public.hermes_questions;
delete from public.secrets where key in ('hermes_url', 'hermes_key', 'hermes_pair');
delete from public.rate_limits where key like 'hermes:%';
